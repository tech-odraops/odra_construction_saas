const mongoose = require("mongoose");

const MOVEMENT_TYPES = [
  "opening",
  "manual_add",
  "grn_in",
  "transfer_in",
  "issue_in",
  "issue_return",
  "used",
  "transfer_out",
  "issued",
  "return_to_project",
  "return_to_vendor"
];
const SOURCE_TYPES = ["manual", "indent", "purchase_order", "goods_receipt", "transfer", "issue", "migration"];

// Append-only stock ledger: one entry per balance change.
const inventoryStockMovementSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryLocation", required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null },
    materialId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryMaterial", required: true },
    stockItemId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryItem", required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    quantity: { type: Number, required: true, min: 0.000001 },
    direction: { type: String, enum: ["in", "out"], required: true },
    unitCost: { type: Number, required: true, min: 0 },
    value: { type: Number, required: true, min: 0 },
    balanceAfter: { type: Number, required: true },
    sourceType: { type: String, enum: SOURCE_TYPES, required: true },
    sourceId: { type: mongoose.Schema.Types.ObjectId, default: null },
    counterpartyLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryLocation", default: null },
    comment: { type: String, trim: true, maxlength: 1000, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

inventoryStockMovementSchema.index({ organizationId: 1, locationId: 1, materialId: 1, createdAt: -1 });
inventoryStockMovementSchema.index({ organizationId: 1, sourceType: 1, sourceId: 1 });

const InventoryStockMovement = mongoose.model("InventoryStockMovement", inventoryStockMovementSchema);
InventoryStockMovement.MOVEMENT_TYPES = MOVEMENT_TYPES;
module.exports = InventoryStockMovement;
