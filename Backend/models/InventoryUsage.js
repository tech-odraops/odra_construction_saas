const mongoose = require("mongoose");

// Consumption ledger entries are read by the location inventory valuation view.
const inventoryUsageSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null },
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryLocation", required: true },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    materialId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryMaterial" },
    inventoryItemId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryItem", required: true },
    quantity: { type: Number, min: 0 },
    costAtThatTime: { type: Number, min: 0, default: 0 },
    usedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    notes: { type: String, default: "" }
  },
  { timestamps: true }
);

inventoryUsageSchema.index({ organizationId: 1, locationId: 1, createdAt: -1 });

module.exports = mongoose.model("InventoryUsage", inventoryUsageSchema);
