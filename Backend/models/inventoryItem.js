const mongoose = require("mongoose");

// Live stock balance: one row per location + material.
const inventoryItemSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      default: null
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InventoryLocation",
      default: null
    },
    materialId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InventoryMaterial",
      default: null
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    name: { type: String, default: "" },
    supplierName: { type: String, default: "" },
    companyName: { type: String, default: "" },
    unit: { type: String, default: "" },
    // Running (weighted average) unit price.
    pricePerUnit: { type: Number, required: true, default: 0, min: 0 },
    // Kept for compatibility; nothing new depends on it.
    totalQuantity: { type: Number, required: true, default: 0 },
    availableQuantity: { type: Number, required: true, default: 0, min: 0 },
    minStockLevel: { type: Number, min: 0, default: null },
    estimatedQuantity: { type: Number, min: 0, default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    }
  },
  { timestamps: true }
);

inventoryItemSchema.index(
  { organizationId: 1, locationId: 1, materialId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      locationId: { $type: "objectId" },
      materialId: { $type: "objectId" }
    }
  }
);

module.exports = mongoose.model("InventoryItem", inventoryItemSchema);
