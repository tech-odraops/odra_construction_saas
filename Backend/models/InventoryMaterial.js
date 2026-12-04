const mongoose = require("mongoose");

const GST_RATES = [0, 5, 12, 18, 28];

const inventoryMaterialSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    name: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, trim: true, lowercase: true },
    category: { type: String, trim: true, default: "" },
    unit: { type: String, required: true, trim: true, default: "nos" },
    normalizedUnit: { type: String, required: true, trim: true, lowercase: true },
    itemCode: { type: String, trim: true },
    brand: { type: String, trim: true, default: "" },
    color: { type: String, trim: true, default: "" },
    size: { type: String, trim: true, default: "" },
    specNotes: { type: String, trim: true, maxlength: 2000, default: "" },
    defaultUnitPrice: { type: Number, min: 0, default: null },
    defaultGstRate: { type: Number, enum: [...GST_RATES, null], default: null },
    hsnCode: { type: String, trim: true, default: "" },
    // Kept for materials created before the structured fields existed.
    specifications: { type: mongoose.Schema.Types.Mixed, default: {} },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

inventoryMaterialSchema.index(
  { organizationId: 1, normalizedName: 1, normalizedUnit: 1 },
  { unique: true }
);
inventoryMaterialSchema.index(
  { organizationId: 1, itemCode: 1 },
  { unique: true, partialFilterExpression: { itemCode: { $type: "string", $gt: "" } } }
);

const InventoryMaterial = mongoose.model("InventoryMaterial", inventoryMaterialSchema);
InventoryMaterial.GST_RATES = GST_RATES;
module.exports = InventoryMaterial;
