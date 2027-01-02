const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const Project = require("../models/project");
const User = require("../models/user");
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
const InventoryVendor = require("../models/InventoryVendor");
const controller = {
  ...require("../controllers/inventoryWorkflowController"),
  ...require("../controllers/inventory/materialDeletion")
};

const id = () => new mongoose.Types.ObjectId().toString();

const ORG = id();
const OTHER_ORG = id();
const founder = { User_id: id(), organizationId: ORG, role: "Founder" };
const engineer = { User_id: id(), organizationId: ORG, role: "Site Engineer" };

const MODELS = {
  Project,
  User,
  Organization,
  InventoryCounter,
  InventoryGoodsReceipt,
  InventoryIndent,
  InventoryItem,
  InventoryLocation,
  InventoryMaterial,
  InventoryPurchaseOrder,
  InventoryStockMovement,
  InventoryTransfer,
  InventoryVendor
};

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

const request = (user, { params = {}, body = {}, query = {} } = {}) => ({
  user,
  params,
  body,
  query,
  files: undefined,
  is: () => false,
  app: { get: () => null }
});

const same = (a, b) => String(a?._id || a) === String(b?._id || b);

// Minimal Mongo-style matcher: equality, $in, $nin, $ne, $or and array membership.
const matches = (doc, filter = {}) => Object.entries(filter).every(([key, expected]) => {
  if (key === "$or") return expected.some((sub) => matches(doc, sub));
  if (key.startsWith("$") || key.includes(".")) return true;
  const actual = doc[key];
  const equal = (value) => (Array.isArray(actual) ? actual.some((item) => same(item, value)) : same(actual, value));
  if (expected && typeof expected === "object" && !(expected instanceof mongoose.Types.ObjectId) && !Array.isArray(expected)) {
    if ("$in" in expected) return expected.$in.some(equal);
    if ("$nin" in expected) return !expected.$nin.some(equal);
    if ("$ne" in expected) return !equal(expected.$ne);
    if ("$exists" in expected || "$type" in expected || "$gte" in expected || "$gt" in expected) return true;
  }
  if (typeof expected === "boolean") return actual === expected;
  return equal(expected);
});

const query = (result) => {
  const chain = {
    select: () => chain,
    session: () => chain,
    populate: () => chain,
    sort: () => chain,
    skip: () => chain,
    limit: () => chain,
    lean: () => chain,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
  };
  return chain;
};

const withToObject = (source) => {
  const doc = { ...source };
  Object.defineProperty(doc, "toObject", { value: () => ({ ...doc }), enumerable: false });
  Object.defineProperty(doc, "populate", { value: async () => doc, enumerable: false });
  return doc;
};

/*
 * Replaces every model read and write with an in-memory store and records any
 * query that isn't scoped to an organization (Organization itself is looked up by _id).
 */
const installFakeDb = (t, seed) => {
  const store = Object.fromEntries(Object.keys(MODELS).map((name) => [name, (seed[name] || []).map(withToObject)]));
  const unscoped = [];
  const writes = [];
  const scoped = (name, filter) => {
    const ok = name === "Organization"
      ? filter && (filter._id || filter.organizationId)
      : filter && "organizationId" in filter;
    if (!ok) unscoped.push({ name, filter });
  };

  for (const [name, Model] of Object.entries(MODELS)) {
    const docs = () => store[name];
    t.mock.method(Model, "findOne", (filter) => {
      scoped(name, filter);
      return query(docs().find((doc) => matches(doc, filter)) || null);
    });
    t.mock.method(Model, "find", (filter) => {
      scoped(name, filter);
      return query(docs().filter((doc) => matches(doc, filter)));
    });
    t.mock.method(Model, "exists", (filter) => {
      scoped(name, filter);
      const doc = docs().find((candidate) => matches(candidate, filter));
      return query(doc ? { _id: doc._id } : null);
    });
    t.mock.method(Model, "countDocuments", (filter) => {
      scoped(name, filter);
      return query(docs().filter((doc) => matches(doc, filter)).length);
    });
    t.mock.method(Model, "distinct", (field, filter) => {
      scoped(name, filter);
      return query([]);
    });
    t.mock.method(Model, "aggregate", (pipeline) => {
      scoped(name, pipeline?.[0]?.$match);
      return query([]);
    });
    for (const method of ["findOneAndUpdate", "updateOne", "updateMany", "deleteOne", "deleteMany"]) {
      t.mock.method(Model, method, (filter) => {
        scoped(name, filter);
        writes.push({ name, method, filter });
        return query(method === "updateOne" ? { matchedCount: 0, modifiedCount: 0 } : null);
      });
    }
    t.mock.method(Model, "create", async (docsToCreate) => {
      const list = Array.isArray(docsToCreate) ? docsToCreate : [docsToCreate];
      writes.push({ name, method: "create", docs: list });
      const created = list.map((doc) => withToObject({ _id: id(), ...doc }));
      return Array.isArray(docsToCreate) ? created : created[0];
    });
  }
  t.mock.method(mongoose, "startSession", async () => ({
    withTransaction: async (fn) => fn(),
    endSession: async () => {}
  }));
  return { store, unscoped, writes };
};

// Every inventory document type, all belonging to another organization.
const foreign = (() => {
  const project = { _id: id(), organizationId: OTHER_ORG, title: "Other", contractor: id(), siteEngineers: [engineer.User_id], status: "Ongoing" };
  const location = { _id: id(), organizationId: OTHER_ORG, type: "project_site", projectId: project._id, name: "Other site", isActive: true };
  const holder = { _id: id(), organizationId: OTHER_ORG, type: "holder", projectId: project._id, name: "Holder", isActive: true };
  const material = { _id: id(), organizationId: OTHER_ORG, name: "Sand", unit: "bag", isActive: true };
  const vendor = { _id: id(), organizationId: OTHER_ORG, name: "Vendor", isActive: true };
  const user = { _id: id(), organizationId: OTHER_ORG, name: "Outsider", role: "Site Engineer", status: "active" };
  const indent = {
    _id: id(), organizationId: OTHER_ORG, locationId: location._id, status: "open", indentNumber: "OT001",
    items: [{ materialId: material._id, materialName: "Sand", unit: "bag", requestedQuantity: 5, allocatedQuantity: 0, deliveredQuantity: 0 }]
  };
  const purchaseOrder = { _id: id(), organizationId: OTHER_ORG, locationId: location._id, status: "open", items: [], attachments: [] };
  const receipt = { _id: id(), organizationId: OTHER_ORG, locationId: location._id, purchaseOrderId: purchaseOrder._id, items: [], attachments: [] };
  const transfer = {
    _id: id(), organizationId: OTHER_ORG, kind: "request", status: "requested",
    sourceLocationId: location._id, destinationLocationId: location._id, items: []
  };
  return { project, location, holder, material, vendor, user, indent, purchaseOrder, receipt, transfer };
})();

const ownOrganization = {
  _id: ORG,
  name: "ABC Construction",
  billingAddresses: Object.assign([], { id: () => null })
};

const foreignSeed = () => ({
  Project: [foreign.project],
  User: [foreign.user],
  Organization: [ownOrganization],
  InventoryLocation: [foreign.location, foreign.holder],
  InventoryMaterial: [foreign.material],
  InventoryVendor: [foreign.vendor],
  InventoryIndent: [foreign.indent],
  InventoryPurchaseOrder: [foreign.purchaseOrder],
  InventoryGoodsReceipt: [foreign.receipt],
  InventoryTransfer: [foreign.transfer]
});

const quantityLine = { materialId: foreign.material._id, quantity: 1 };

const crossOrgCalls = [
  ["getMaterial", { params: { materialId: foreign.material._id } }],
  ["updateMaterial", { params: { materialId: foreign.material._id }, body: { name: "x" } }],
  ["deleteMaterial", { params: { materialId: foreign.material._id }, query: { locationId: foreign.location._id } }],
  ["requestMaterialDeletion", { params: { materialId: foreign.material._id }, body: { reason: "x", locationId: foreign.location._id } }],
  ["getPriceHistory", { params: { materialId: foreign.material._id } }, [200]],
  ["createMaterial", { body: { name: "Brick", stock: { locationId: foreign.location._id, openingQuantity: 1, unitPrice: 1 } } }],
  ["getLocation", { params: { locationId: foreign.location._id } }],
  ["updateLocation", { params: { locationId: foreign.holder._id }, body: { name: "x" } }],
  ["getLocationInventory", { params: { locationId: foreign.location._id } }],
  ["listMovements", { params: { locationId: foreign.location._id } }],
  ["updateStockSettings", { params: { locationId: foreign.location._id, materialId: foreign.material._id }, body: { minStockLevel: 1 } }],
  ["addStock", { params: { locationId: foreign.location._id }, body: { materialId: foreign.material._id, quantity: 1, unitPrice: 1 } }],
  ["useStock", { params: { locationId: foreign.location._id }, body: { materialId: foreign.material._id, quantity: 1 } }],
  ["issueStock", { params: { locationId: foreign.location._id }, body: { materialId: foreign.material._id, quantity: 1, holderUserId: foreign.user._id } }],
  ["returnStock", { params: { locationId: foreign.holder._id }, body: { materialId: foreign.material._id, quantity: 1 } }],
  ["createLocation", { body: { type: "holder", projectId: foreign.project._id, holderUserId: foreign.user._id } }],
  ["listLocations", { query: { projectId: foreign.project._id } }],
  ["createIndent", { body: { locationId: foreign.location._id, items: [quantityLine] } }],
  ["listIndents", { query: { locationId: foreign.location._id } }],
  ["getIndent", { params: { indentId: foreign.indent._id } }],
  ["updateIndent", { params: { indentId: foreign.indent._id }, body: { notes: "x" } }],
  ["closeIndent", { params: { indentId: foreign.indent._id } }],
  ["deleteIndent", { params: { indentId: foreign.indent._id } }],
  ["fulfillIndent", { params: { indentId: foreign.indent._id }, body: { method: "transfer", sourceLocationId: foreign.location._id } }],
  ["fulfillIndent", { params: { indentId: foreign.indent._id }, body: { method: "purchase", vendorId: foreign.vendor._id } }],
  ["createTransfer", { body: { kind: "request", sourceLocationId: id(), destinationLocationId: foreign.location._id, items: [quantityLine] } }],
  ["createTransfer", { body: { kind: "order", sourceLocationId: foreign.location._id, destinationLocationId: id(), items: [quantityLine] } }],
  ["listTransfers", { query: { locationId: foreign.location._id } }],
  ["getTransfer", { params: { transferId: foreign.transfer._id } }],
  ["approveTransfer", { params: { transferId: foreign.transfer._id } }],
  ["rejectTransfer", { params: { transferId: foreign.transfer._id } }],
  ["cancelTransfer", { params: { transferId: foreign.transfer._id } }],
  ["dispatchTransfer", { params: { transferId: foreign.transfer._id } }],
  ["receiveTransfer", { params: { transferId: foreign.transfer._id } }],
  ["getVendor", { params: { vendorId: foreign.vendor._id } }],
  ["updateVendor", { params: { vendorId: foreign.vendor._id }, body: { name: "x" } }],
  ["updateBillingAddress", { params: { addressId: id() }, body: { label: "x" } }],
  ["deleteBillingAddress", { params: { addressId: id() } }],
  ["createPurchaseOrder", { body: { indentId: foreign.indent._id, vendorId: foreign.vendor._id } }],
  ["createPurchaseOrder", { body: { locationId: foreign.location._id, items: [quantityLine] } }],
  ["listPurchaseOrders", { query: { locationId: foreign.location._id } }],
  ["getPurchaseOrder", { params: { purchaseOrderId: foreign.purchaseOrder._id } }],
  ["updatePurchaseOrder", { params: { purchaseOrderId: foreign.purchaseOrder._id }, body: { notes: "x" } }],
  ["deletePurchaseOrder", { params: { purchaseOrderId: foreign.purchaseOrder._id } }],
  ["requestPurchaseOrderDeletion", { params: { purchaseOrderId: foreign.purchaseOrder._id }, body: { reason: "x" } }],
  ["approvePurchaseOrderDeletion", { params: { purchaseOrderId: foreign.purchaseOrder._id } }],
  ["rejectPurchaseOrderDeletion", { params: { purchaseOrderId: foreign.purchaseOrder._id } }],
  ["issuePurchaseOrder", { params: { purchaseOrderId: foreign.purchaseOrder._id }, body: { termsAccepted: true } }],
  ["markPurchaseOrderSent", { params: { purchaseOrderId: foreign.purchaseOrder._id } }],
  ["cancelPurchaseOrder", { params: { purchaseOrderId: foreign.purchaseOrder._id } }],
  ["closePurchaseOrder", { params: { purchaseOrderId: foreign.purchaseOrder._id } }],
  ["createGoodsReceipt", { body: { purchaseOrderId: foreign.purchaseOrder._id, receivedDate: "2026-12-01", items: [{ materialId: foreign.material._id, receivedQuantity: 1 }] } }],
  ["listGoodsReceipts", { query: { locationId: foreign.location._id } }],
  ["getGoodsReceipt", { params: { receiptId: foreign.receipt._id } }],
  ["updateGoodsReceipt", { params: { receiptId: foreign.receipt._id }, body: { invoiceNumber: "1" } }],
  ["returnGoodsReceipt", { params: { receiptId: foreign.receipt._id }, body: { items: [quantityLine] } }],
  ["addGoodsReceiptAdvance", { params: { receiptId: foreign.receipt._id }, body: { amount: "1", mode: "cash", paidBy: founder.User_id, paidOn: "2026-01-01" } }]
];

for (const [name, input, allowed = [400, 403, 404]] of crossOrgCalls) {
  for (const user of [founder, engineer]) {
    test(`${name} rejects IDs from another organization (${user.role}${input.body?.method ? `, ${input.body.method}` : ""}${input.body?.kind ? `, ${input.body.kind}` : ""})`, async (t) => {
      const { unscoped, writes } = installFakeDb(t, foreignSeed());
      const res = response();
      await controller[name](request(user, structuredClone(input)), res);
      assert.ok(allowed.includes(res.statusCode), `${name} returned ${res.statusCode}: ${JSON.stringify(res.body)}`);
      assert.deepEqual(unscoped, [], `${name} ran a query without an organization filter`);
      const stockWrites = writes.filter((write) => ["InventoryItem", "InventoryStockMovement"].includes(write.name));
      assert.deepEqual(stockWrites, [], `${name} touched stock`);
      if (res.statusCode === 200) {
        // Org-scoped reads may succeed but must return nothing from the other organization.
        assert.ok(!JSON.stringify(res.body).includes(String(foreign.purchaseOrder._id)));
      }
    });
  }
}

// A Site Engineer's own-org setup: one assigned project, one that isn't theirs.
const ownSeed = () => {
  const mine = { _id: id(), organizationId: ORG, title: "Mine", contractor: founder.User_id, siteEngineers: [engineer.User_id], status: "Ongoing" };
  const notMine = { _id: id(), organizationId: ORG, title: "Not mine", contractor: founder.User_id, siteEngineers: [], status: "Ongoing" };
  const mySite = { _id: id(), organizationId: ORG, type: "project_site", projectId: mine._id, name: "Mine", isActive: true };
  const otherSite = { _id: id(), organizationId: ORG, type: "project_site", projectId: notMine._id, name: "Not mine", isActive: true };
  const warehouse = { _id: id(), organizationId: ORG, type: "warehouse", name: "Central", isActive: true };
  const material = { _id: id(), organizationId: ORG, name: "Cement", unit: "bag", isActive: true };
  const myIndent = { _id: id(), organizationId: ORG, locationId: mySite._id, status: "open", indentNumber: "AB001", items: [] };
  const otherIndent = { _id: id(), organizationId: ORG, locationId: otherSite._id, status: "open", indentNumber: "AB002", items: [] };
  return {
    ids: { mine, notMine, mySite, otherSite, warehouse, material, myIndent, otherIndent },
    seed: {
      Project: [mine, notMine],
      Organization: [ownOrganization],
      InventoryLocation: [mySite, otherSite, warehouse],
      InventoryMaterial: [material],
      InventoryIndent: [myIndent, otherIndent]
    }
  };
};

test("Site Engineer is blocked from another project's location", async (t) => {
  const { ids, seed } = ownSeed();
  installFakeDb(t, seed);
  const calls = [
    ["getLocationInventory", { params: { locationId: ids.otherSite._id } }],
    ["addStock", { params: { locationId: ids.otherSite._id }, body: { materialId: ids.material._id, quantity: 1, unitPrice: 1 } }],
    ["useStock", { params: { locationId: ids.otherSite._id }, body: { materialId: ids.material._id, quantity: 1 } }],
    ["createIndent", { body: { locationId: ids.otherSite._id, items: [{ materialId: ids.material._id, quantity: 1 }] } }],
    ["listIndents", { query: { locationId: ids.otherSite._id } }],
    ["getIndent", { params: { indentId: ids.otherIndent._id } }]
  ];
  for (const [name, input] of calls) {
    const res = response();
    await controller[name](request(engineer, input), res);
    assert.equal(res.statusCode, 403, `${name} returned ${res.statusCode}`);
  }
});

test("Site Engineer lists are limited to their projects and warehouses without a locationId", async (t) => {
  const { ids, seed } = ownSeed();
  installFakeDb(t, seed);
  const res = response();
  await controller.listIndents(request(engineer), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.indents.map((indent) => indent.indentNumber), ["AB001"]);

  const locations = response();
  await controller.listLocations(request(engineer), locations);
  assert.deepEqual(
    locations.body.locations.map((location) => location.name).sort(),
    [ids.warehouse.name, ids.mySite.name].sort()
  );
});

test("Founder reaches every project site in the organization, not only ones they contract", async (t) => {
  const { ids, seed } = ownSeed();
  seed.Project[1].contractor = id();
  installFakeDb(t, seed);
  const res = response();
  await controller.getLocation(request(founder, { params: { locationId: ids.otherSite._id } }), res);
  assert.equal(res.statusCode, 200);
});

test("Founder lists include every location in the organization", async (t) => {
  const { seed } = ownSeed();
  installFakeDb(t, seed);
  const res = response();
  await controller.listIndents(request(founder), res);
  assert.deepEqual(res.body.indents.map((indent) => indent.indentNumber).sort(), ["AB001", "AB002"]);
});

test("an indent can't be assigned to a user from another organization", async (t) => {
  const { ids, seed } = ownSeed();
  seed.User = [foreign.user];
  installFakeDb(t, seed);
  const res = response();
  await controller.createIndent(request(engineer, {
    body: { locationId: ids.mySite._id, assignedTo: foreign.user._id, items: [{ materialId: ids.material._id, quantity: 1 }] }
  }), res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /Assigned to/);
});

test("stock use is refused when the conditional decrement finds too little stock", async (t) => {
  const { ids, seed } = ownSeed();
  const { writes } = installFakeDb(t, seed);
  const res = response();
  await controller.useStock(request(engineer, {
    params: { locationId: ids.mySite._id },
    body: { materialId: ids.material._id, quantity: 5 }
  }), res);
  assert.equal(res.statusCode, 409);
  const decrement = writes.find((write) => write.name === "InventoryItem" && write.method === "findOneAndUpdate");
  assert.ok(decrement.filter.availableQuantity.$gte > 4.99, "the decrement must be conditional on available stock");
  assert.ok(!writes.some((write) => write.name === "InventoryStockMovement"), "no ledger entry without a stock change");
});

test("manual add requires a unit price and a positive quantity", async (t) => {
  const { ids, seed } = ownSeed();
  installFakeDb(t, seed);
  for (const body of [
    { materialId: ids.material._id, quantity: 1 },
    { materialId: ids.material._id, quantity: 0, unitPrice: 1 },
    { materialId: ids.material._id, quantity: 1, unitPrice: -1 }
  ]) {
    const res = response();
    await controller.addStock(request(engineer, { params: { locationId: ids.mySite._id }, body }), res);
    assert.equal(res.statusCode, 400, JSON.stringify(body));
  }
});
