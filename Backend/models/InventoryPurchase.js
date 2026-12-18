const mongoose = require("mongoose");

// A receipt-backed record used to calculate the value of stock purchases.
const inventoryPurchaseSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null },
    locationId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryLocation", required: true },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    materialId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryMaterial", required: true },
    inventoryItemId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryItem", required: true },
    purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryPurchaseOrder", required: true },
    goodsReceiptId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryGoodsReceipt", required: true },
    purchaseDate: { type: Date, required: true },
    quantity: { type: Number, required: true, min: 0 },
    pricePerUnit: { type: Number, required: true, min: 0 },
    supplierName: { type: String, default: "" },
    companyName: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
  },
  { timestamps: true }
);

inventoryPurchaseSchema.index({ organizationId: 1, locationId: 1, purchaseDate: -1 });
inventoryPurchaseSchema.index({ goodsReceiptId: 1 });

module.exports = mongoose.model("InventoryPurchase", inventoryPurchaseSchema);
