/*
 * One-off, idempotent: item codes no longer have to be unique per organization
 * (they are often HSN codes, which many materials share). Mongoose does not drop
 * the old unique index by itself, so run this once on each environment:
 *   node scripts/dropMaterialItemCodeUniqueIndex.js --confirm
 */
const mongoose = require("mongoose");
const path = require("path");

require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

mongoose.set("autoIndex", false);
const InventoryMaterial = require("../models/InventoryMaterial");

const isItemCodeIndex = (index) =>
  Object.keys(index.key).join(",") === "organizationId,itemCode";

(async () => {
  if (!process.argv.includes("--confirm")) {
    console.log("Dry run. Pass --confirm to drop the unique item code index.");
  }
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing from Backend/.env");
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const indexes = await InventoryMaterial.collection.indexes();
    const unique = indexes.filter((index) => isItemCodeIndex(index) && index.unique);
    if (!unique.length) {
      console.log("No unique item code index found; nothing to do.");
    } else if (process.argv.includes("--confirm")) {
      for (const index of unique) {
        await InventoryMaterial.collection.dropIndex(index.name);
        console.log(`Dropped ${index.name}.`);
      }
      // Builds the plain (non-unique) item code index from the schema.
      await InventoryMaterial.createIndexes();
      console.log("Item code index rebuilt without the unique rule.");
    } else {
      console.log(`Would drop: ${unique.map((index) => index.name).join(", ")}`);
    }
  } finally {
    await mongoose.disconnect();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
