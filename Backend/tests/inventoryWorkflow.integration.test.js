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
  const controller = require("../controllers/inventoryWorkflowController");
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

  await t.test("the last GRN closes the PO and the indent", async () => {
    const res = await call("createGoodsReceipt", {
      body: { purchaseOrderId, receivedDate: "2026-12-05", items: [{ materialId: String(material._id), receivedQuantity: 4 }] }
    });
    assert.equal(res.statusCode, 201, JSON.stringify(res.body));
    const order = await InventoryPurchaseOrder.findById(purchaseOrderId);
    assert.equal(order.status, "closed");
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
    assert.deepEqual(receipt.advances.map((advance) => [advance.kind, advance.paymentNumber]), [["advance", "ADV000001"], ["payment", "PAY000001"]]);
    assert.equal(receipt.advances[1].paidByType, "company");
    assert.equal(receipt.advances[1].paidBy, undefined);

    // A zero invoice amount means it isn't known yet, so it is no limit.
    assert.equal((await setTotal("0")).statusCode, 200);
    assert.equal((await pay({ amount: "500" })).statusCode, 201);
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
});
