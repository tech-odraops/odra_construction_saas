// Runs against a real in-memory replica set (transactions need one).
// Skipped unless the dev dependency is installed: npm install --save-dev mongodb-memory-server
const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

let MongoMemoryReplSet;
try {
  ({ MongoMemoryReplSet } = require("mongodb-memory-server"));
} catch {
  MongoMemoryReplSet = null;
}

const skip = MongoMemoryReplSet ? false : "mongodb-memory-server is not installed";

const response = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  }
});

test("inventory workflow against a real replica set", { skip, timeout: 120000 }, async (t) => {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(replSet.getUri());
  t.after(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  const Organization = require("../models/Organization");
  const User = require("../models/user");
  const Project = require("../models/project");
  const InventoryIndent = require("../models/InventoryIndent");
  const InventoryItem = require("../models/inventoryItem");
  const InventoryMaterial = require("../models/InventoryMaterial");
  const InventoryPurchaseOrder = require("../models/InventoryPurchaseOrder");
  const InventoryStockMovement = require("../models/InventoryStockMovement");
  const InventoryVendor = require("../models/InventoryVendor");
  const { ensureProjectLocation } = require("../utils/inventoryWorkflow");
  const controller = {
    ...require("../controllers/inventoryWorkflowController"),
    ...require("../controllers/inventory/materialDeletion")
  };
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));

  const ownerId = new mongoose.Types.ObjectId();
  const organization = await Organization.create({
    name: "ABC Construction",
    ownerId,
    billingAddresses: [{ label: "HQ", address: "1 Main Road", gstin: "" }]
  });
  const founder = await User.create({
    _id: ownerId,
    name: "Founder",
    email: "founder@example.test",
    password: "test-only-password",
    role: "Founder",
    organizationId: organization._id
  });
  const project = await Project.create({
    title: "Tower A",
    description: "Test",
    status: "Ongoing",
    startDate: new Date(),
    contractor: founder._id,
    organizationId: organization._id
  });
  const site = await ensureProjectLocation(project, { userId: founder._id });
  site.address = "Plot 7";
  await site.save();
  const material = await InventoryMaterial.create({
    organizationId: organization._id,
    name: "Sand",
    normalizedName: "sand",
    unit: "bag",
    normalizedUnit: "bag",
    createdBy: founder._id
  });
  const vendor = await InventoryVendor.create({ organizationId: organization._id, name: "Vendor", createdBy: founder._id });
  const user = { User_id: String(founder._id), organizationId: String(organization._id), role: "Founder" };
  const call = async (name, input) => {
    const res = response();
    await controller[name]({ user, params: {}, query: {}, body: {}, is: () => false, app: { get: () => null }, ...input }, res);
    return res;
  };

  const indentRes = await call("createIndent", {
    body: { locationId: String(site._id), items: [{ materialId: String(material._id), quantity: 10 }] }
  });
  assert.equal(indentRes.statusCode, 201, JSON.stringify(indentRes.body));
  assert.equal(indentRes.body.indent.indentNumber, "AB001");
  const indentId = String(indentRes.body.indent._id);

  const poRes = await call("fulfillIndent", {
    params: { indentId },
    body: {
      method: "purchase",
      vendorId: String(vendor._id),
      deliveryDate: "2026-12-20",
      billingAddressId: String(organization.billingAddresses[0]._id),
      termsAccepted: true,
      items: [{ materialId: String(material._id), orderedQuantity: 10, unitPrice: 100, discountPercent: 10, gstRate: 18 }]
    }
  });
  assert.equal(poRes.statusCode, 201, JSON.stringify(poRes.body));
  const purchaseOrderId = String(poRes.body.purchaseOrder._id);
  assert.equal(poRes.body.purchaseOrder.totalAmount, 1062);

  const editOrder = (body) => call("updatePurchaseOrder", { params: { purchaseOrderId }, body });

  await t.test("an open PO without a GRN can change its dates and remarks", async () => {
    const res = await editOrder({ deliveryDate: "2026-12-22", expectedPaymentDate: "2027-01-05", notes: "Call before delivery" });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const order = await InventoryPurchaseOrder.findById(purchaseOrderId);
    assert.equal(order.deliveryDate.toISOString().slice(0, 10), "2026-12-22");
    assert.equal(order.expectedPaymentDate.toISOString().slice(0, 10), "2027-01-05");
    assert.equal(order.notes, "Call before delivery");
    assert.equal(order.totalAmount, 1062);
    assert.equal((await editOrder({ items: [] })).statusCode, 400);
  });

  await t.test("changing the vendor of an open PO marks it as not sent again", async () => {
    const second = await InventoryVendor.create({ organizationId: organization._id, name: "Second Vendor", phone: "9000000000", createdBy: founder._id });
    const outsider = await InventoryVendor.create({ organizationId: new mongoose.Types.ObjectId(), name: "Outsider", createdBy: founder._id });
    assert.equal((await call("markPurchaseOrderSent", { params: { purchaseOrderId } })).statusCode, 200);

    assert.equal((await editOrder({ vendorId: String(vendor._id) })).body.purchaseOrder.vendorStatus, "sent");
    assert.equal((await editOrder({ vendorId: "" })).statusCode, 400);
    assert.equal((await editOrder({ vendorId: String(outsider._id) })).statusCode, 404);

    const res = await editOrder({ vendorId: String(second._id) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const order = await InventoryPurchaseOrder.findById(purchaseOrderId);
    assert.equal(String(order.vendorId), String(second._id));
    assert.equal(order.vendorSnapshot.name, "Second Vendor");
    assert.equal(order.vendorSnapshot.phone, "9000000000");
    assert.equal(order.vendorStatus, "not_sent");
    assert.equal(order.sentAt, undefined);
    assert.equal(order.totalAmount, 1062);
  });

  await t.test("quantity and price of an open PO can change within what the indent needs", async () => {
    const line = (orderedQuantity, unitPrice, more = {}) => ({ items: [{ materialId: String(material._id), orderedQuantity, unitPrice, ...more }] });
    await call("markPurchaseOrderSent", { params: { purchaseOrderId } });

    const res = await editOrder(line(4, 50));
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.purchaseOrder.totalAmount, 212.4);
    assert.equal(res.body.purchaseOrder.vendorStatus, "not_sent");
    let indent = await InventoryIndent.findById(indentId);
    assert.equal(indent.items[0].allocatedQuantity, 4);
    assert.equal(indent.items[0].approvedQuantity, 4);
    assert.equal(indent.fulfilmentStatus, "partially_fulfilled");

    for (const body of [line(11, 50), line(0, 50), line(4, ""), line(4, 50, { gstRate: 7 }), { items: [{ materialId: String(new mongoose.Types.ObjectId()), orderedQuantity: 4, unitPrice: 50 }] }]) {
      assert.equal((await editOrder(body)).statusCode, 400, JSON.stringify(body));
    }
    indent = await InventoryIndent.findById(indentId);
    assert.equal(indent.items[0].allocatedQuantity, 4);

    await InventoryIndent.updateOne({ _id: indentId }, { status: "closed", closeReason: "manual" });
    assert.equal((await editOrder(line(5, 50))).statusCode, 400);
    await InventoryIndent.updateOne({ _id: indentId }, { status: "open", closeReason: null });

    // As multipart text, and back to the full quantity.
    const back = await editOrder({ items: JSON.stringify(line(10, 100).items) });
    assert.equal(back.statusCode, 200, JSON.stringify(back.body));
    assert.equal(back.body.purchaseOrder.totalAmount, 1062);
    indent = await InventoryIndent.findById(indentId);
    assert.equal(indent.items[0].allocatedQuantity, 10);
    assert.equal(indent.fulfilmentStatus, "fulfilled");
  });

  await t.test("discount, GST, addresses, charges and number of an open PO can change", async () => {
    const billing = await Organization.findByIdAndUpdate(organization._id, { $push: { billingAddresses: { label: "Branch", address: "2 Side Road", gstin: "" } } }, { new: true });
    const original = await InventoryPurchaseOrder.findById(purchaseOrderId);
    await call("markPurchaseOrderSent", { params: { purchaseOrderId } });
    const res = await editOrder({
      items: JSON.stringify([{ materialId: String(material._id), orderedQuantity: 10, unitPrice: 100, discountPercent: 0, gstRate: 5 }]),
      additionalDiscount: "50.5", roundOff: "true", deliveryAddress: "Gate 2", billingAddressId: String(billing.billingAddresses[1]._id), poNumber: "MY-PO-1"
    });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const order = res.body.purchaseOrder;
    assert.equal(order.totalAmount, 1000); // 1050 - 50.5 = 999.5
    assert.equal(order.deliveryAddress, "Gate 2");
    assert.equal(order.billingAddress.address, "2 Side Road");
    assert.equal(order.poNumber, "MY-PO-1");
    assert.equal(order.vendorStatus, "not_sent");

    const other = await InventoryPurchaseOrder.create({ organizationId: organization._id, poNumber: "TAKEN", financialYear: original.financialYear, locationId: site._id, createdBy: founder._id });
    assert.equal((await editOrder({ poNumber: "TAKEN" })).statusCode, 409);
    await other.deleteOne();
    for (const body of [{ poNumber: " " }, { deliveryDate: "" }, { billingAddressId: "" }, { additionalDiscount: 5000 }]) {
      assert.equal((await editOrder(body)).statusCode, 400, JSON.stringify(body));
    }
    // Dates and remarks alone don't ask for the PO to be sent again.
    await call("markPurchaseOrderSent", { params: { purchaseOrderId } });
    assert.equal((await editOrder({ notes: "Ring first" })).body.purchaseOrder.vendorStatus, "sent");

    const back = await editOrder({ items: [{ materialId: String(material._id), orderedQuantity: 10, unitPrice: 100, discountPercent: 10, gstRate: 18 }], additionalDiscount: 0, roundOff: false });
    assert.equal(back.body.purchaseOrder.totalAmount, 1062);
  });

  await t.test("two GRNs saved in parallel can't exceed the PO quantity", async () => {
    const grn = () => call("createGoodsReceipt", {
      body: {
        purchaseOrderId,
        receivedDate: "2026-12-04",
        items: [{ materialId: String(material._id), receivedQuantity: 6 }]
      }
    });
    const results = await Promise.all([grn(), grn()]);
    const statuses = results.map((res) => res.statusCode).sort();
    assert.deepEqual(statuses, [201, 409], JSON.stringify(results.map((res) => res.body)));

    const stock = await InventoryItem.findOne({ organizationId: organization._id, locationId: site._id, materialId: material._id });
    assert.equal(stock.availableQuantity, 6);
    assert.equal(stock.pricePerUnit, 90);
    const order = await InventoryPurchaseOrder.findById(purchaseOrderId);
    assert.equal(order.items[0].receivedQuantity, 6);
    assert.equal(order.deliveryStatus, "partially_delivered");
    const movements = await InventoryStockMovement.find({ organizationId: organization._id, type: "grn_in" });
    assert.equal(movements.length, 1);
  });

  await t.test("an open PO with a GRN can't be edited, but files can still be added", async () => {
    assert.equal((await InventoryPurchaseOrder.findById(purchaseOrderId)).status, "open");
    assert.equal((await editOrder({ notes: "Too late" })).statusCode, 409);
    assert.equal((await editOrder({ vendorId: String(vendor._id) })).statusCode, 409);
    assert.equal((await editOrder({ items: [{ materialId: String(material._id), orderedQuantity: 8, unitPrice: 1 }] })).statusCode, 409);
    assert.equal((await editOrder({ removeAttachmentIds: [String(new mongoose.Types.ObjectId())] })).statusCode, 409);
    assert.equal((await editOrder({})).statusCode, 200);
  });

  await t.test("the last GRN closes the PO and the indent", async () => {
    const res = await call("createGoodsReceipt", {
      body: { purchaseOrderId, receivedDate: "2026-12-05", items: [{ materialId: String(material._id), receivedQuantity: 4 }] }
    });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    const order = await InventoryPurchaseOrder.findById(purchaseOrderId);
    assert.equal(order.status, "closed");
    assert.equal((await editOrder({ notes: "Too late" })).statusCode, 400);
    const indent = await InventoryIndent.findById(indentId);
    assert.equal(indent.status, "closed");
    assert.equal(indent.items[0].deliveredQuantity, 10);
    assert.equal(indent.items[0].allocatedQuantity, 0);
    assert.equal(indent.items[0].approvedQuantity, 0);
  });

  await t.test("Return Material reopens the auto-closed PO and indent", async () => {
    const receiptId = String((await call("listGoodsReceipts", { query: { purchaseOrderId } })).body.receipts[0]._id);
    const res = await call("returnGoodsReceipt", {
      params: { receiptId },
      body: { items: [{ materialId: String(material._id), quantity: 2 }], reason: "Damaged" }
    });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const order = await InventoryPurchaseOrder.findById(purchaseOrderId);
    assert.equal(order.status, "open");
    assert.equal(order.items[0].receivedQuantity, 8);
    assert.equal((await editOrder({ notes: "Too late" })).statusCode, 409);
    const indent = await InventoryIndent.findById(indentId);
    assert.equal(indent.status, "open");
    assert.equal(indent.items[0].deliveredQuantity, 8);
    assert.equal(indent.items[0].allocatedQuantity, 2);
    const stock = await InventoryItem.findOne({ locationId: site._id, materialId: material._id });
    assert.equal(stock.availableQuantity, 8);
  });

  await t.test("GRN payments are validated, numbered and can't exceed the invoice amount", async () => {
    const receiptId = String((await call("listGoodsReceipts", { query: { purchaseOrderId } })).body.receipts[0]._id);
    const valid = { amount: "60.10", mode: "upi", paidBy: String(founder._id), paidOn: "2026-01-05", transactionId: " T1 " };
    const pay = (body) => call("addGoodsReceiptAdvance", { params: { receiptId }, body: { ...valid, ...body } });
    for (const bad of [{ amount: "0" }, { amount: "-5" }, { amount: "" }, { amount: "1.234" }, { mode: "gold" }, { paidOn: "2999-01-01" }, { paidOn: "" }, { kind: "gift" }, { paidByType: "vendor" }, { paidBy: "" }, { paidBy: String(new mongoose.Types.ObjectId()) }]) {
      const res = await pay(bad);
      assert.equal(res.statusCode, 400, JSON.stringify([bad, res.body]));
    }
    const setTotal = (totalInvoiceAmount) => call("updateGoodsReceipt", { params: { receiptId }, body: { totalInvoiceAmount } });
    assert.equal((await setTotal("100.10")).statusCode, 200);

    const results = await Promise.all([pay({}), pay({})]);
    assert.deepEqual(results.map((res) => res.statusCode).sort(), [201, 409], JSON.stringify(results.map((res) => res.body)));
    assert.equal((await pay({ amount: "40.01" })).statusCode, 409);
    assert.equal((await pay({ amount: "40", kind: "payment", paidByType: "company", paidBy: "" })).statusCode, 201);
    assert.equal((await setTotal("100")).statusCode, 400);

    const { receipt } = (await call("getGoodsReceipt", { params: { receiptId } })).body;
    assert.deepEqual(receipt.advances.map((advance) => advance.amount), [60.1, 40]);
    assert.equal(receipt.advances[0].paidBy.name, "Founder");
    assert.equal(receipt.advances[0].transactionId, "T1");
    assert.deepEqual(receipt.advances.map((advance) => [advance.kind, advance.paymentNumber]), [["advance", "ADV001"], ["payment", "PAM001"]]);
    assert.equal(receipt.advances[1].paidByType, "company");
    assert.equal(receipt.advances[1].paidBy, undefined);

    // A zero invoice amount means it isn't known yet, so it is no limit.
    assert.equal((await setTotal("0")).statusCode, 200);
    assert.equal((await pay({ amount: "500" })).statusCode, 201);
  });

  await t.test("each site has its own material list, sharing one material", async () => {
    const otherProject = await Project.create({
      title: "Tower B", description: "Test", status: "Ongoing", startDate: new Date(),
      contractor: founder._id, organizationId: organization._id
    });
    const siteB = await ensureProjectLocation(otherProject, { userId: founder._id });
    const add = (location, body) => call("createMaterial", {
      body: { name: "Cement", unit: "bag", ...body, stock: { locationId: String(location._id), ...body.stock } }
    });
    const list = async (location) => (await call("getLocationInventory", {
      params: { locationId: String(location._id) }, query: { stockedOnly: "true" }
    })).body.items.filter((item) => item.materialId.name === "Cement");

    const first = await add(site, { brand: "UltraTech", stock: { openingQuantity: 20, unitPrice: 400, minStockLevel: 5 } });
    assert.equal(first.statusCode, 201, JSON.stringify(first.body));
    assert.equal(first.body.existingMaterial, false);
    assert.equal((await list(siteB)).length, 0);

    const second = await add(siteB, { name: " cement", unit: "Bag", brand: "Other", stock: { openingQuantity: 3, unitPrice: 450, minStockLevel: 1 } });
    assert.equal(second.statusCode, 201, JSON.stringify(second.body));
    assert.equal(second.body.existingMaterial, true);
    assert.equal(String(second.body.material._id), String(first.body.material._id));
    assert.equal(second.body.material.brand, "UltraTech");

    const pick = ([row]) => [row.availableQuantity, row.pricePerUnit, row.minStockLevel];
    assert.deepEqual(pick(await list(site)), [20, 400, 5]);
    assert.deepEqual(pick(await list(siteB)), [3, 450, 1]);

    const repeat = await add(siteB, { stock: { openingQuantity: 9, unitPrice: 1 } });
    assert.equal(repeat.statusCode, 409);
    assert.match(repeat.body.message, /already in this inventory/);
    assert.deepEqual(pick(await list(siteB)), [3, 450, 1]);

    // Without a location this only adds to the company's materials, so a duplicate is still refused.
    assert.equal((await call("createMaterial", { body: { name: "Cement", unit: "bag" } })).statusCode, 409);

    // Deleting is per site: the other site keeps its stock and history.
    const materialId = String(first.body.material._id);
    const remove = (location) => call("deleteMaterial", { params: { materialId }, query: { locationId: String(location._id) } });
    const movements = (location) => InventoryStockMovement.countDocuments({ locationId: location._id, materialId });
    assert.equal((await call("deleteMaterial", { params: { materialId } })).statusCode, 400);
    const engineer = await User.create({
      name: "Engineer", email: "engineer@example.test", password: "test-only-password",
      role: "Site Engineer", organizationId: organization._id
    });
    await Project.updateOne({ _id: project._id }, { $set: { siteEngineers: [engineer._id] } });
    const requestDelete = (location) => call("requestMaterialDeletion", {
      user: { ...user, User_id: String(engineer._id), role: "Site Engineer" },
      params: { materialId }, body: { reason: "Added by mistake", locationId: String(location._id) }
    });
    assert.equal((await requestDelete(siteB)).statusCode, 403);
    const requested = await requestDelete(site);
    assert.equal(requested.statusCode, 200, JSON.stringify(requested.body));
    assert.equal(String(requested.body.material.deletionRequest.locationId), String(site._id));
    assert.equal((await remove(siteB)).statusCode, 200);
    assert.equal((await list(siteB)).length, 0);
    assert.equal(await movements(siteB), 0);
    assert.deepEqual(pick(await list(site)), [20, 400, 5]);
    assert.equal(await movements(site), 1);
    // The other site's pending request is still waiting.
    assert.ok((await InventoryMaterial.findById(materialId)).deletionRequest?.requestedAt);
    assert.equal((await remove(siteB)).statusCode, 404);

    // An indent at one site blocks deleting there, not at the other.
    assert.equal((await add(siteB, { stock: {} })).statusCode, 201);
    const indent = await call("createIndent", { body: { locationId: String(siteB._id), items: [{ materialId, quantity: 1 }] } });
    assert.equal(indent.statusCode, 201, JSON.stringify(indent.body));
    assert.equal((await remove(siteB)).statusCode, 409);
    const approved = await call("approveMaterialDeletion", { params: { materialId } });
    assert.equal(approved.statusCode, 200, JSON.stringify(approved.body));
    assert.equal((await list(site)).length, 0);
    assert.equal((await list(siteB)).length, 1);
    assert.equal((await InventoryMaterial.findById(materialId)).deletionRequest?.requestedAt, undefined);

    // The shared material goes once no site holds or uses it.
    const mistake = await add(site, { name: "Cemnt", stock: {} });
    const mistakeId = String(mistake.body.material._id);
    assert.equal((await call("deleteMaterial", { params: { materialId: mistakeId }, query: { locationId: String(site._id) } })).statusCode, 200);
    assert.equal(await InventoryMaterial.findById(mistakeId), null);

    // Indents still offer materials the site has never held.
    const all = await call("getLocationInventory", { params: { locationId: String(siteB._id) } });
    assert.ok(all.body.items.some((item) => item.materialId.name === "Sand"));
  });

  await t.test("transfer actions return the site and people names", async () => {
    const sender = await Project.create({
      title: "Tower C",
      description: "Test",
      status: "Ongoing",
      startDate: new Date(),
      contractor: founder._id,
      organizationId: organization._id
    });
    const source = await ensureProjectLocation(sender, { userId: founder._id });
    const added = await call("createMaterial", {
      body: { name: "Bricks", unit: "nos", stock: { locationId: String(source._id), openingQuantity: 20, unitPrice: 8 } }
    });
    assert.equal(added.statusCode, 201, JSON.stringify(added.body));
    const items = [{ materialId: String(added.body.material._id), quantity: 5 }];
    const request = async () => {
      const res = await call("createTransfer", {
        body: { kind: "request", sourceLocationId: String(source._id), destinationLocationId: String(site._id), items }
      });
      assert.equal(res.statusCode, 201, JSON.stringify(res.body));
      return String(res.body.transfer._id);
    };
    const run = async (action, transferId, body = {}) => {
      const res = await call(action, { params: { transferId }, body });
      assert.equal(res.statusCode, 200, `${action}: ${JSON.stringify(res.body)}`);
      const transfer = JSON.parse(JSON.stringify(res.body.transfer));
      assert.equal(transfer.sourceLocationId.name, source.name, action);
      assert.equal(transfer.destinationLocationId.name, site.name, action);
      assert.equal(transfer.requestedBy.name, "Founder", action);
      return transfer;
    };

    const transferId = await request();
    assert.equal((await run("approveTransfer", transferId)).status, "approved");
    assert.equal((await run("dispatchTransfer", transferId)).status, "in_transit");
    const received = await run("receiveTransfer", transferId, { items });
    assert.equal(received.status, "received");
    assert.equal(received.receivedBy.name, "Founder");
    assert.equal((await run("rejectTransfer", await request())).status, "rejected");
    assert.equal((await run("cancelTransfer", await request())).status, "cancelled");
  });

  await t.test("each transfer step tells the other site's members, and nobody else", async () => {
    const Notification = require("../models/Notification");
    const addSite = async (title) => {
      const engineer = await User.create({
        name: `${title} engineer`, email: `${title.toLowerCase()}@example.test`, password: "test-only-password",
        role: "Site Engineer", organizationId: organization._id
      });
      const siteProject = await Project.create({
        title, description: "Test", status: "Ongoing", startDate: new Date(),
        contractor: founder._id, siteEngineers: [engineer._id], organizationId: organization._id
      });
      return {
        id: String(engineer._id),
        user: { User_id: String(engineer._id), organizationId: String(organization._id), role: "Site Engineer" },
        location: await ensureProjectLocation(siteProject, { userId: founder._id })
      };
    };
    const sender = await addSite("North");
    const receiver = await addSite("South");
    const added = await call("createMaterial", {
      user: sender.user,
      body: { name: "Tiles", unit: "box", stock: { locationId: String(sender.location._id), openingQuantity: 50, unitPrice: 8 } }
    });
    const items = [{ materialId: String(added.body.material._id), quantity: 5 }];
    await Notification.deleteMany({});

    // Notifications are saved after the response, so wait for the expected ones.
    const told = async (title, userIds) => {
      let saved = [];
      for (let attempt = 0; attempt < 40 && saved.length < userIds.length; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        saved = await Notification.find({ title }).lean();
      }
      assert.deepEqual(saved.map((entry) => String(entry.userId)).sort(), [...userIds].sort(), title);
      assert.ok(saved.every((entry) => entry.body.includes("5 box of Tiles") && entry.url.includes("tab=Material")), title);
      await Notification.deleteMany({});
    };
    const run = async (action, by, input) => {
      const res = await call(action, { user: by.user, ...input });
      assert.ok(res.statusCode < 300, `${action}: ${JSON.stringify(res.body)}`);
      return res;
    };
    const request = async () => {
      const res = await run("createTransfer", receiver, {
        body: { kind: "request", sourceLocationId: String(sender.location._id), destinationLocationId: String(receiver.location._id), items }
      });
      await told("Stock requested from your site", [sender.id, String(founder._id)]);
      return { params: { transferId: String(res.body.transfer._id) } };
    };

    const transfer = await request();
    await run("approveTransfer", sender, transfer);
    await told("Transfer request approved", [receiver.id, String(founder._id)]);
    await run("dispatchTransfer", sender, transfer);
    await told("Stock dispatched to your site", [receiver.id, String(founder._id)]);
    await run("receiveTransfer", receiver, transfer);
    await told("Transferred stock received", [sender.id, String(founder._id)]);

    await run("rejectTransfer", sender, await request());
    await told("Transfer request rejected", [receiver.id, String(founder._id)]);
    await run("cancelTransfer", receiver, await request());
    await told("Stock transfer cancelled", [sender.id, String(founder._id)]);

    // "Fulfill From Stock" on an indent is how the app creates a request.
    const indent = await run("createIndent", receiver, { body: { locationId: String(receiver.location._id), items } });
    await run("fulfillIndent", receiver, {
      params: { indentId: String(indent.body.indent._id) },
      body: { method: "transfer", sourceLocationId: String(sender.location._id), items }
    });
    await told("Stock requested from your site", [sender.id, String(founder._id)]);
  });

  await t.test("two parallel stock uses can't take more than is available", async () => {
    const use = () => call("useStock", {
      params: { locationId: String(site._id) },
      body: { materialId: String(material._id), quantity: 5 }
    });
    const statuses = (await Promise.all([use(), use()])).map((res) => res.statusCode).sort();
    assert.deepEqual(statuses, [200, 409]);
    const stock = await InventoryItem.findOne({ locationId: site._id, materialId: material._id });
    assert.equal(stock.availableQuantity, 3);
  });

  await t.test("a PO without a GRN is deleted by the Founder, or by a Site Engineer's approved request", async () => {
    const materialId = String(material._id);
    const engineer = await User.create({
      name: "PO Engineer", email: "po-engineer@example.test", password: "test-only-password",
      role: "Site Engineer", organizationId: organization._id
    });
    await Project.updateOne({ _id: project._id }, { $addToSet: { siteEngineers: engineer._id } });
    const engineerUser = { ...user, User_id: String(engineer._id), role: "Site Engineer" };
    const indent = await call("createIndent", { body: { locationId: String(site._id), items: [{ materialId, quantity: 10 }] } });
    assert.equal(indent.statusCode, 201, JSON.stringify(indent.body));
    const deletionIndentId = String(indent.body.indent._id);
    const order = async () => {
      const res = await call("fulfillIndent", {
        params: { indentId: deletionIndentId },
        body: {
          method: "purchase", vendorId: String(vendor._id), deliveryDate: "2026-12-20", termsAccepted: true,
          billingAddressId: String(organization.billingAddresses[0]._id),
          items: [{ materialId, orderedQuantity: 10, unitPrice: 100 }]
        }
      });
      assert.equal(res.statusCode, 201, JSON.stringify(res.body));
      return String(res.body.purchaseOrder._id);
    };
    const run = async (name, id, input = {}) => (await call(name, { params: { purchaseOrderId: id }, ...input })).statusCode;
    const ask = (id, reason = "Wrong vendor") => run("requestPurchaseOrderDeletion", id, { user: engineerUser, body: { reason } });
    const receive = (id, quantity) => call("createGoodsReceipt", {
      body: { purchaseOrderId: id, receivedDate: "2026-12-20", items: [{ materialId, receivedQuantity: quantity }] }
    });
    const assertReleased = async (id) => {
      assert.equal(await InventoryPurchaseOrder.findById(id), null);
      const saved = await InventoryIndent.findById(deletionIndentId);
      assert.equal(saved.items[0].allocatedQuantity, 0);
      assert.equal(saved.purchaseOrderIds.length, 0);
      assert.equal(saved.status, "open");
    };

    // The Founder deletes directly.
    const direct = await order();
    assert.equal(await run("deletePurchaseOrder", direct), 200);
    await assertReleased(direct);

    // A Site Engineer can only ask, and can't review.
    const requested = await order();
    assert.equal(await run("deletePurchaseOrder", requested, { user: engineerUser }), 403);
    assert.equal(await run("approvePurchaseOrderDeletion", requested), 409);
    assert.equal(await ask(requested, " "), 400);
    assert.equal(await run("requestPurchaseOrderDeletion", requested, { body: { reason: "x" } }), 403);
    assert.equal(await ask(requested), 200);
    assert.equal(await ask(requested), 409);
    assert.equal(await run("approvePurchaseOrderDeletion", requested, { user: engineerUser }), 403);
    assert.equal(await run("rejectPurchaseOrderDeletion", requested, { user: engineerUser }), 403);
    const shown = await call("getPurchaseOrder", { params: { purchaseOrderId: requested } });
    assert.equal(shown.body.purchaseOrder.deletionRequest.requestedBy.name, "PO Engineer");
    assert.equal(await run("rejectPurchaseOrderDeletion", requested), 200);
    assert.equal((await InventoryPurchaseOrder.findById(requested)).deletionRequest?.requestedAt, undefined);
    assert.equal(await ask(requested), 200);
    assert.equal(await run("approvePurchaseOrderDeletion", requested), 200);
    await assertReleased(requested);

    // A GRN blocks both ways and settles a waiting request.
    const received = await order();
    assert.equal(await ask(received), 200);
    const receipt = await receive(received, 4);
    assert.equal(receipt.statusCode, 201, JSON.stringify(receipt.body));
    assert.equal((await InventoryPurchaseOrder.findById(received)).deletionRequest?.requestedAt, undefined);
    assert.equal(await run("deletePurchaseOrder", received), 409);
    assert.equal(await ask(received), 409);
    assert.equal(await run("approvePurchaseOrderDeletion", received), 409);
    await InventoryPurchaseOrder.updateOne({ _id: received }, { $set: { deletionRequest: { requestedBy: engineer._id, reason: "x", requestedAt: new Date() } } });
    assert.equal(await run("approvePurchaseOrderDeletion", received), 409);
    assert.equal((await call("closePurchaseOrder", { params: { purchaseOrderId: received } })).statusCode, 200);

    // Deleting and receiving at the same moment: only one goes through.
    const indentTwo = await call("createIndent", { body: { locationId: String(site._id), items: [{ materialId, quantity: 10 }] } });
    const raced = await call("fulfillIndent", {
      params: { indentId: String(indentTwo.body.indent._id) },
      body: {
        method: "purchase", vendorId: String(vendor._id), deliveryDate: "2026-12-20", termsAccepted: true,
        billingAddressId: String(organization.billingAddresses[0]._id),
        items: [{ materialId, orderedQuantity: 10, unitPrice: 100 }]
      }
    });
    const racedId = String(raced.body.purchaseOrder._id);
    const [deleted, arrived] = await Promise.all([run("deletePurchaseOrder", racedId), receive(racedId, 1)]);
    assert.equal([deleted === 200, arrived.statusCode === 201].filter(Boolean).length, 1, `${deleted} ${arrived.statusCode}`);
  });
});
