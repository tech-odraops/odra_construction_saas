/*
 * One-off, idempotent migration to the inventory workflow model.
 * Take a database backup first, then run on each environment before deploying:
 *   node scripts/migrateInventoryWorkflow.js --confirm
 * Re-running only touches records that still have the old shape.
 * The legacy inventoryusages / inventorypurchases collections are left in place;
 * drop them by hand once the numbers have been checked on a real project.
 */
const mongoose = require("mongoose");
const path = require("path");

require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

// New unique indexes are built at the end, after duplicates are merged and numbers assigned.
mongoose.set("autoIndex", false);

const Project = require("../models/project");
const Organization = require("../models/Organization");
const InventoryCounter = require("../models/InventoryCounter");
const InventoryGoodsReceipt = require("../models/InventoryGoodsReceipt");
const InventoryIndent = require("../models/InventoryIndent");
const InventoryItem = require("../models/inventoryItem");
const InventoryLocation = require("../models/InventoryLocation");
const InventoryMaterial = require("../models/InventoryMaterial");
const InventoryPurchaseOrder = require("../models/InventoryPurchaseOrder");
const InventoryStockMovement = require("../models/InventoryStockMovement");
const InventoryTransfer = require("../models/InventoryTransfer");
const {
  applyIndentStatuses,
  formatGrnNumber,
  formatIndentNumber,
  formatPoNumber,
  getFinancialYear,
  getIndentPrefix
} = require("../utils/inventoryWorkflowRules");

const EPSILON = 1e-9;
const GST_RATES = [0, 5, 12, 18, 28];
const OLD_INDENT_STATUSES = { submitted: "open", sourcing: "open", partially_fulfilled: "open", fulfilled: "closed", rejected: "closed", cancelled: "deleted" };
const OLD_PO_STATUSES = {
  issued: { status: "open", deliveryStatus: "not_delivered" },
  partially_received: { status: "open", deliveryStatus: "partially_delivered" },
  received: { status: "closed", deliveryStatus: "delivered", closeReason: "auto" }
};

const log = (...args) => console.log(...args);
const warn = (...args) => console.warn("WARN", ...args);
const raw = (name) => mongoose.connection.db.collection(name);
const legacy = {
  items: () => InventoryItem.collection,
  purchases: () => raw("inventorypurchases"),
  usages: () => raw("inventoryusages")
};

const ownerByOrg = new Map();
const ownerOf = async (organizationId) => {
  const key = String(organizationId);
  if (!ownerByOrg.has(key)) {
    const organization = await Organization.collection.findOne({ _id: organizationId }, { projection: { ownerId: 1, name: 1 } });
    ownerByOrg.set(key, organization);
  }
  return ownerByOrg.get(key);
};

// Step 1: every project has a project_site location.
const migrateSiteLocations = async () => {
  const projects = await Project.collection.find({}, { projection: { title: 1, organizationId: 1, contractor: 1 } }).toArray();
  let created = 0;
  for (const project of projects) {
    const result = await InventoryLocation.collection.updateOne(
      { organizationId: project.organizationId, projectId: project._id, type: "project_site" },
      {
        $setOnInsert: {
          organizationId: project.organizationId,
          projectId: project._id,
          type: "project_site",
          name: project.title,
          code: "",
          address: "",
          isActive: true,
          createdBy: project.contractor,
          createdAt: new Date(),
          updatedAt: new Date()
        }
      },
      { upsert: true }
    );
    if (result.upsertedCount) created += 1;
  }
  log(`1. Site locations: ${created} created for ${projects.length} projects`);
};

// Step 2: link stock rows to org materials and site locations.
const migrateStockRowMaterials = async () => {
  const rows = await legacy.items().find({
    $or: [{ materialId: null }, { materialId: { $exists: false } }, { locationId: null }, { locationId: { $exists: false } }]
  }).toArray();
  let linked = 0;
  let createdMaterials = 0;
  for (const row of rows) {
    const update = {};
    if (!row.locationId) {
      if (!row.projectId) {
        warn(`stock row ${row._id} has no project or location; skipped`);
        continue;
      }
      const location = await InventoryLocation.collection.findOne({
        organizationId: row.organizationId,
        projectId: row.projectId,
        type: "project_site"
      });
      if (!location) {
        warn(`stock row ${row._id}: project ${row.projectId} has no site location; skipped`);
        continue;
      }
      update.locationId = location._id;
    }
    if (!row.materialId) {
      const name = String(row.name || "").trim();
      const unit = String(row.unit || "nos").trim() || "nos";
      if (!name) {
        warn(`stock row ${row._id} has no name; skipped`);
        continue;
      }
      const owner = await ownerOf(row.organizationId);
      const result = await InventoryMaterial.collection.findOneAndUpdate(
        { organizationId: row.organizationId, normalizedName: name.toLowerCase(), normalizedUnit: unit.toLowerCase() },
        {
          $setOnInsert: {
            organizationId: row.organizationId,
            name,
            normalizedName: name.toLowerCase(),
            unit,
            normalizedUnit: unit.toLowerCase(),
            category: "",
            brand: "",
            color: "",
            size: "",
            specNotes: "",
            hsnCode: "",
            defaultUnitPrice: null,
            defaultGstRate: null,
            specifications: {},
            isActive: true,
            createdBy: row.createdBy || owner?.ownerId,
            createdAt: new Date(),
            updatedAt: new Date()
          }
        },
        { upsert: true, returnDocument: "after", includeResultMetadata: true }
      );
      if (result.lastErrorObject?.upserted) createdMaterials += 1;
      update.materialId = result.value._id;
    }
    await legacy.items().updateOne({ _id: row._id }, { $set: update });
    linked += 1;
  }
  log(`2. Materials: ${linked} stock rows linked, ${createdMaterials} materials created`);
};

// Step 3: one stock row per location + material.
const mergeDuplicateStockRows = async () => {
  const groups = await legacy.items().aggregate([
    { $match: { locationId: { $type: "objectId" }, materialId: { $type: "objectId" } } },
    { $sort: { createdAt: 1, _id: 1 } },
    {
      $group: {
        _id: { organizationId: "$organizationId", locationId: "$locationId", materialId: "$materialId" },
        rows: { $push: "$$ROOT" },
        count: { $sum: 1 }
      }
    },
    { $match: { count: { $gt: 1 } } }
  ]).toArray();
  for (const group of groups) {
    const [keep, ...rest] = group.rows;
    const available = group.rows.reduce((total, row) => total + (row.availableQuantity || 0), 0);
    const total = group.rows.reduce((sum, row) => sum + (row.totalQuantity || 0), 0);
    const weightBase = available > EPSILON ? "availableQuantity" : "totalQuantity";
    const weight = group.rows.reduce((sum, row) => sum + (row[weightBase] || 0), 0);
    const price = weight > EPSILON
      ? group.rows.reduce((sum, row) => sum + (row[weightBase] || 0) * (row.pricePerUnit || 0), 0) / weight
      : keep.pricePerUnit || 0;
    const restIds = rest.map((row) => row._id);
    await legacy.items().updateOne(
      { _id: keep._id },
      { $set: { availableQuantity: available, totalQuantity: total, pricePerUnit: price } }
    );
    await legacy.purchases().updateMany({ inventoryItemId: { $in: restIds } }, { $set: { inventoryItemId: keep._id } });
    await legacy.usages().updateMany({ inventoryItemId: { $in: restIds } }, { $set: { inventoryItemId: keep._id } });
    await legacy.items().deleteMany({ _id: { $in: restIds } });
    log(`3. Merged ${group.rows.length} stock rows into ${keep._id} (available ${available})`);
  }
  log(`3. Duplicates: ${groups.length} groups merged`);
};

const nextFreeNumber = async ({ organizationId, key, format, collection, field }) => {
  const counter = await InventoryCounter.collection.findOneAndUpdate(
    { organizationId, key },
    {
      $inc: { value: 1 },
      $setOnInsert: { createdAt: new Date() },
      $set: { updatedAt: new Date() }
    },
    { upsert: true, returnDocument: "after" }
  );
  const candidate = format(counter.value);
  const taken = await collection.findOne({ organizationId, [field]: candidate }, { projection: { _id: 1 } });
  return taken ? nextFreeNumber({ organizationId, key, format, collection, field }) : candidate;
};

// Step 5: numbers in creation order; counters end at the last value used.
const assignNumbers = async () => {
  const indents = await InventoryIndent.collection.find({ indentNumber: { $exists: false } }).sort({ createdAt: 1, _id: 1 }).toArray();
  for (const indent of indents) {
    const organization = await ownerOf(indent.organizationId);
    const prefix = getIndentPrefix(organization?.name);
    const indentNumber = await nextFreeNumber({
      organizationId: indent.organizationId,
      key: "INDENT",
      format: (sequence) => formatIndentNumber(prefix, sequence),
      collection: InventoryIndent.collection,
      field: "indentNumber"
    });
    await InventoryIndent.collection.updateOne({ _id: indent._id }, { $set: { indentNumber } });
  }
  const orders = await InventoryPurchaseOrder.collection.find({ poNumber: { $exists: false } }).sort({ createdAt: 1, _id: 1 }).toArray();
  for (const order of orders) {
    const financialYear = getFinancialYear(order.createdAt || new Date());
    const poNumber = await nextFreeNumber({
      organizationId: order.organizationId,
      key: `PO-${financialYear}`,
      format: (sequence) => formatPoNumber(financialYear, sequence),
      collection: InventoryPurchaseOrder.collection,
      field: "poNumber"
    });
    await InventoryPurchaseOrder.collection.updateOne({ _id: order._id }, { $set: { poNumber, financialYear } });
  }
  const receipts = await InventoryGoodsReceipt.collection.find({ grnNumber: { $exists: false } }).sort({ createdAt: 1, _id: 1 }).toArray();
  for (const receipt of receipts) {
    const grnNumber = await nextFreeNumber({
      organizationId: receipt.organizationId,
      key: "GRN",
      format: formatGrnNumber,
      collection: InventoryGoodsReceipt.collection,
      field: "grnNumber"
    });
    await InventoryGoodsReceipt.collection.updateOne({ _id: receipt._id }, { $set: { grnNumber } });
  }
  log(`5. Numbers: ${indents.length} indents, ${orders.length} POs, ${receipts.length} GRNs`);
};

// Step 6a: purchase order statuses and GST fields.
const migratePurchaseOrders = async () => {
  const orders = await InventoryPurchaseOrder.collection.find({ status: { $in: [...Object.keys(OLD_PO_STATUSES), "cancelled"] }, vendorStatus: { $exists: false } }).toArray();
  for (const order of orders) {
    const mapped = OLD_PO_STATUSES[order.status] || { status: "cancelled", deliveryStatus: "not_delivered" };
    const items = (order.items || []).map((item) => {
      const taxRate = Number(item.taxRate || 0);
      const gstRate = GST_RATES.includes(taxRate) ? taxRate : 0;
      if (!GST_RATES.includes(taxRate)) warn(`PO ${order._id}: tax rate ${taxRate}% is not a GST slab; stored as gstRate 0 (taxRate kept)`);
      const taxableValue = (item.orderedQuantity || 0) * (item.unitPrice || 0);
      const tax = Number(item.taxAmount || 0);
      return {
        ...item,
        returnedQuantity: item.returnedQuantity || 0,
        discountPercent: 0,
        discountAmount: 0,
        taxableValue,
        gstRate,
        cgstAmount: tax / 2,
        sgstAmount: tax / 2
      };
    });
    const tax = Number(order.taxAmount || 0);
    await InventoryPurchaseOrder.collection.updateOne({ _id: order._id }, {
      $set: {
        status: mapped.status,
        deliveryStatus: mapped.deliveryStatus,
        closeReason: mapped.closeReason || null,
        vendorStatus: "not_sent",
        paymentStatus: "payable_pending",
        financialYear: order.financialYear || getFinancialYear(order.createdAt || new Date()),
        deliverTo: "site",
        items,
        totalDiscount: 0,
        totalTaxableValue: order.subtotal || 0,
        totalCgst: tax / 2,
        totalSgst: tax / 2,
        additionalDiscount: 0,
        roundOff: false,
        roundOffAmount: 0,
        issuedBy: order.createdBy,
        issuedAt: order.createdAt
      }
    });
  }
  log(`6. Purchase orders: ${orders.length} mapped to the new statuses`);
};

// Step 6b: goods receipt fields.
const migrateGoodsReceipts = async () => {
  const receipts = await InventoryGoodsReceipt.collection.find({ "items.unitCost": { $exists: false } }).toArray();
  for (const receipt of receipts) {
    const order = await InventoryPurchaseOrder.collection.findOne({ _id: receipt.purchaseOrderId });
    await InventoryGoodsReceipt.collection.updateOne({ _id: receipt._id }, {
      $set: {
        type: "purchase_order",
        vendorId: order?.vendorId,
        vendorSnapshot: order?.vendorSnapshot || {},
        createdBy: receipt.createdBy || receipt.receivedBy,
        payableStatus: "not_recorded",
        returns: receipt.returns || [],
        attachments: receipt.attachments || [],
        items: (receipt.items || []).map(({ unitPrice, ...item }) => ({
          ...item,
          unitCost: item.unitCost ?? unitPrice ?? 0,
          returnedQuantity: item.returnedQuantity || 0
        }))
      }
    });
  }
  log(`6. GRNs: ${receipts.length} updated`);
};

// Step 6c: transfers are all pull requests today.
const migrateTransfers = async () => {
  const result = await InventoryTransfer.collection.updateMany({ kind: { $exists: false } }, { $set: { kind: "request" } });
  log(`6. Transfers: ${result.modifiedCount} marked kind=request`);
};

// Step 6d: indent statuses, delivered/approved quantities, assignee.
const migrateIndents = async () => {
  const indents = await InventoryIndent.collection.find({
    $or: [{ status: { $in: Object.keys(OLD_INDENT_STATUSES) } }, { "items.fulfilledQuantity": { $exists: true } }]
  }).toArray();
  for (const indent of indents) {
    const approved = new Map();
    const addApproved = (materialId, quantity) => {
      if (quantity <= EPSILON) return;
      approved.set(String(materialId), (approved.get(String(materialId)) || 0) + quantity);
    };
    const orders = await InventoryPurchaseOrder.collection.find({ indentId: indent._id, status: "open" }).toArray();
    for (const order of orders) {
      for (const item of order.items) addApproved(item.materialId, item.orderedQuantity - (item.receivedQuantity || 0));
    }
    const transfers = await InventoryTransfer.collection.find({
      indentId: indent._id,
      status: { $in: ["approved", "in_transit", "partially_received"] }
    }).toArray();
    for (const transfer of transfers) {
      for (const item of transfer.items) addApproved(item.materialId, item.requestedQuantity - (item.receivedQuantity || 0));
    }
    const doc = {
      items: (indent.items || []).map(({ fulfilledQuantity, ...item }) => ({
        ...item,
        deliveredQuantity: item.deliveredQuantity ?? fulfilledQuantity ?? 0,
        allocatedQuantity: item.allocatedQuantity || 0,
        approvedQuantity: approved.get(String(item.materialId)) || 0,
        remarks: item.remarks || ""
      }))
    };
    applyIndentStatuses(doc);
    const status = OLD_INDENT_STATUSES[indent.status] || indent.status;
    const fields = {
        items: doc.items,
        status,
        closeReason: status === "closed" ? (indent.status === "fulfilled" ? "auto" : "manual") : null,
        closedAt: status === "closed" ? indent.updatedAt : undefined,
        deletedAt: status === "deleted" ? indent.updatedAt : undefined,
        fulfilmentStatus: doc.fulfilmentStatus,
        deliveryStatus: doc.deliveryStatus,
        assignedTo: indent.assignedTo || indent.requestedBy,
        attachments: indent.attachments || [],
        revision: indent.revision || 0,
        revisions: indent.revisions || [],
        __v: indent.__v || 0
    };
    await InventoryIndent.collection.updateOne({ _id: indent._id }, {
      $set: Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
    });
  }
  log(`6. Indents: ${indents.length} mapped to the new statuses`);
};

// Step 4: ledger from history; an opening adjustment covers any gap to the live balance.
const buildLedger = async () => {
  const rows = await legacy.items().find({ locationId: { $type: "objectId" }, materialId: { $type: "objectId" } }).toArray();
  let built = 0;
  let adjusted = 0;
  for (const row of rows) {
    const existing = await InventoryStockMovement.collection.findOne({ stockItemId: row._id }, { projection: { _id: 1 } });
    if (existing) continue;
    const location = await InventoryLocation.collection.findOne({ _id: row.locationId });
    if (!location) {
      warn(`stock row ${row._id}: location ${row.locationId} missing; ledger skipped`);
      continue;
    }
    const owner = await ownerOf(row.organizationId);
    const fallbackUser = row.createdBy || owner?.ownerId;
    const entries = [];
    const push = (entry) => entries.push({
      organizationId: row.organizationId,
      locationId: row.locationId,
      projectId: location.projectId || null,
      materialId: row.materialId,
      stockItemId: row._id,
      counterpartyLocationId: null,
      sourceId: null,
      comment: "",
      ...entry,
      createdBy: entry.createdBy || fallbackUser,
      value: entry.quantity * entry.unitCost
    });

    const purchases = await legacy.purchases().find({ inventoryItemId: row._id }).toArray();
    for (const purchase of purchases) {
      if (!(purchase.quantity > 0)) continue;
      push({
        type: purchase.purchaseOrderId ? "grn_in" : "manual_add",
        direction: "in",
        quantity: purchase.quantity,
        unitCost: purchase.pricePerUnit || 0,
        sourceType: purchase.goodsReceiptId ? "goods_receipt" : "manual",
        sourceId: purchase.goodsReceiptId || null,
        comment: purchase.comment || "",
        createdBy: purchase.createdBy,
        createdAt: purchase.purchaseDate || purchase.createdAt
      });
    }
    const usages = await legacy.usages().find({ inventoryItemId: row._id }).toArray();
    for (const usage of usages) {
      if (!(usage.usedQty > 0)) continue;
      push({
        type: "used",
        direction: "out",
        quantity: usage.usedQty,
        unitCost: (usage.costAtThatTime || 0) / usage.usedQty,
        sourceType: "manual",
        comment: usage.comment || "",
        createdBy: usage.usedBy,
        createdAt: usage.createdAt
      });
    }
    const outgoing = await InventoryTransfer.collection.find({ sourceLocationId: row.locationId, "dispatches.items.materialId": row.materialId }).toArray();
    for (const transfer of outgoing) {
      for (const dispatch of transfer.dispatches || []) {
        for (const item of dispatch.items || []) {
          if (String(item.materialId) !== String(row.materialId)) continue;
          push({
            type: "transfer_out", direction: "out", quantity: item.quantity, unitCost: item.unitCost || 0,
            sourceType: "transfer", sourceId: transfer._id, counterpartyLocationId: transfer.destinationLocationId,
            createdBy: dispatch.dispatchedBy, createdAt: dispatch.dispatchedAt
          });
        }
      }
    }
    const incoming = await InventoryTransfer.collection.find({ destinationLocationId: row.locationId, "receipts.items.materialId": row.materialId }).toArray();
    for (const transfer of incoming) {
      for (const receipt of transfer.receipts || []) {
        for (const item of receipt.items || []) {
          if (String(item.materialId) !== String(row.materialId)) continue;
          push({
            type: "transfer_in", direction: "in", quantity: item.quantity, unitCost: item.unitCost || 0,
            sourceType: "transfer", sourceId: transfer._id, counterpartyLocationId: transfer.sourceLocationId,
            createdBy: receipt.receivedBy, createdAt: receipt.receivedAt
          });
        }
      }
    }

    entries.forEach((entry) => { entry.createdAt = new Date(entry.createdAt || row.createdAt || Date.now()); });
    entries.sort((a, b) => a.createdAt - b.createdAt);
    const ledgerBalance = entries.reduce((total, entry) => total + (entry.direction === "in" ? entry.quantity : -entry.quantity), 0);
    const gap = (row.availableQuantity || 0) - ledgerBalance;
    if (Math.abs(gap) > EPSILON) {
      const first = entries[0]?.createdAt || row.createdAt || new Date();
      const opening = {
        organizationId: row.organizationId,
        locationId: row.locationId,
        projectId: location.projectId || null,
        materialId: row.materialId,
        stockItemId: row._id,
        type: "opening",
        direction: gap > 0 ? "in" : "out",
        quantity: Math.abs(gap),
        unitCost: row.pricePerUnit || 0,
        value: Math.abs(gap) * (row.pricePerUnit || 0),
        sourceType: "migration",
        sourceId: null,
        counterpartyLocationId: null,
        comment: "Migration adjustment to match the live balance",
        createdBy: fallbackUser,
        createdAt: gap > 0 ? new Date(new Date(first).getTime() - 1000) : new Date()
      };
      if (gap > 0) entries.unshift(opening);
      else entries.push(opening);
      adjusted += 1;
      log(`4. Opening adjustment ${gap > 0 ? "+" : ""}${gap} for stock row ${row._id} (${row.name || row.materialId})`);
    }
    if (!entries.length) continue;
    let balance = 0;
    for (const entry of entries) {
      balance += entry.direction === "in" ? entry.quantity : -entry.quantity;
      entry.balanceAfter = balance;
    }
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await InventoryStockMovement.collection.insertMany(entries, { session });
      });
    } finally {
      await session.endSession();
    }
    built += 1;
  }
  log(`4. Ledger: built for ${built} stock rows, ${adjusted} needed an opening adjustment`);
};

const buildIndexes = async () => {
  for (const model of [
    InventoryCounter,
    InventoryStockMovement,
    InventoryMaterial,
    InventoryLocation,
    InventoryItem,
    InventoryIndent,
    InventoryPurchaseOrder,
    InventoryGoodsReceipt,
    InventoryTransfer
  ]) {
    try {
      await model.createIndexes();
      log(`Indexes ready: ${model.modelName}`);
    } catch (error) {
      warn(`Index build failed for ${model.modelName}: ${error.message}`);
    }
  }
};

const run = async () => {
  if (!process.argv.includes("--confirm")) {
    console.error("Take a database backup, then run: node scripts/migrateInventoryWorkflow.js --confirm");
    process.exitCode = 1;
    return;
  }
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing from Backend/.env");
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    await migrateSiteLocations();
    await migrateStockRowMaterials();
    await mergeDuplicateStockRows();
    await assignNumbers();
    await migratePurchaseOrders();
    await migrateGoodsReceipts();
    await migrateTransfers();
    await migrateIndents();
    await buildLedger();
    await buildIndexes();
    log("Done. Check the numbers on one real project before dropping inventoryusages and inventorypurchases.");
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
