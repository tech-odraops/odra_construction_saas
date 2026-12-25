/*
 * One-off, idempotent: rewrites saved task, PO, GRN, ADV and PAM numbers from six digits to three
 * (GRN000001 -> GRN001, PO-2026-27-000005 -> PO-2026-27-005, PAY000001 -> PAM001, TSK000001 -> TSK001).
 *   node scripts/shortenDocumentNumbers.js            lists the changes, saves nothing
 *   node scripts/shortenDocumentNumbers.js --confirm  saves them (take a database backup first)
 * Every change is printed with its document id, so the output of --confirm can be used to undo it.
 * PO IDs typed by a user are left alone, and so is any number whose short form is already taken.
 */
const mongoose = require("mongoose");
const path = require("path");

const shortenNumber = (value) => {
  const match = /^(PO-\d{4}-\d{2}-|TSK|GRN|ADV|PAM|PAY)(\d{6})$/.exec(value || "");
  if (!match) return value;
  const prefix = match[1] === "PAY" ? "PAM" : match[1];
  return `${prefix}${String(Number(match[2])).padStart(3, "0")}`;
};

const shortenField = async (collection, field, save) => {
  const docs = await collection.find({}, { projection: { organizationId: 1, [field]: 1 } }).toArray();
  const keyOf = (doc, value) => `${doc.organizationId}:${value}`;
  const taken = new Set(docs.map((doc) => keyOf(doc, doc[field])));
  let count = 0;
  for (const doc of docs) {
    const next = shortenNumber(doc[field]);
    if (next === doc[field]) continue;
    if (taken.has(keyOf(doc, next))) {
      console.warn(`WARN ${doc[field]} kept: ${next} is already used`);
      continue;
    }
    taken.add(keyOf(doc, next));
    console.log(`${doc.organizationId} ${doc._id} ${doc[field]} -> ${next}`);
    if (save) await collection.updateOne({ _id: doc._id, [field]: doc[field] }, { $set: { [field]: next } });
    count += 1;
  }
  return count;
};

const shortenPayments = async (collection, save) => {
  const docs = await collection.find({ "advances.0": { $exists: true } }, { projection: { organizationId: 1, advances: 1 } }).toArray();
  let count = 0;
  for (const doc of docs) {
    for (const { _id, paymentNumber } of doc.advances) {
      const next = shortenNumber(paymentNumber);
      if (next === paymentNumber) continue;
      console.log(`${doc.organizationId} ${doc._id}/${_id} ${paymentNumber} -> ${next}`);
      if (save) await collection.updateOne({ _id: doc._id, "advances._id": _id }, { $set: { "advances.$.paymentNumber": next } });
      count += 1;
    }
  }
  return count;
};

// PO PDFs saved in Assets are tagged with their PO number; downloading the PO again replaces them by it.
const shortenAssetTags = async (collection, save) => {
  const docs = await collection.find({ tags: "purchase-order" }, { projection: { organizationId: 1, tags: 1 } }).toArray();
  let count = 0;
  for (const doc of docs) {
    const tags = doc.tags.map(shortenNumber);
    if (tags.every((tag, index) => tag === doc.tags[index])) continue;
    console.log(`${doc.organizationId} ${doc._id} tags ${doc.tags.join(",")} -> ${tags.join(",")}`);
    if (save) await collection.updateOne({ _id: doc._id }, { $set: { tags } });
    count += 1;
  }
  return count;
};

const main = async () => {
  require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing from Backend/.env");
  mongoose.set("autoIndex", false);
  const Asset = require("../models/Asset");
  const Task = require("../models/Task");
  const InventoryGoodsReceipt = require("../models/InventoryGoodsReceipt");
  const InventoryPurchaseOrder = require("../models/InventoryPurchaseOrder");
  const save = process.argv.includes("--confirm");
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    console.log(`Database: ${mongoose.connection.name}`);
    const tasks = await shortenField(Task.collection, "taskNumber", save);
    const orders = await shortenField(InventoryPurchaseOrder.collection, "poNumber", save);
    const receipts = await shortenField(InventoryGoodsReceipt.collection, "grnNumber", save);
    const payments = await shortenPayments(InventoryGoodsReceipt.collection, save);
    const assets = await shortenAssetTags(Asset.collection, save);
    console.log(`${save ? "Changed" : "Would change"}: ${orders} PO, ${receipts} GRN, ${payments} payments, ${tasks} tasks, ${assets} saved PO files.`);
    if (!save) console.log("Nothing was saved. Take a backup, then add --confirm to save.");
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { shortenAssetTags, shortenField, shortenNumber, shortenPayments };
