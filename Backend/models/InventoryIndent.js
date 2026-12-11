const mongoose = require("mongoose");
const attachmentSchema = require("./inventoryAttachmentSchema");

const INDENT_STATUSES = ["open", "closed", "deleted"];
const FULFILMENT_STATUSES = ["not_fulfilled", "partially_fulfilled", "fulfilled"];
const DELIVERY_STATUSES = ["not_delivered", "partially_delivered", "delivered"];

const indentLineSchema = new mongoose.Schema({
  materialId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "InventoryMaterial",
    required: true
  },
  materialName: { type: String, required: true },
  unit: { type: String, required: true },
  requestedQuantity: { type: Number, required: true, min: 0.000001 },
  // Reserved by issued POs and open transfers, not yet delivered.
  allocatedQuantity: { type: Number, default: 0, min: 0 },
  // Covered by issued POs and approved/dispatched transfers, not yet delivered.
  approvedQuantity: { type: Number, default: 0, min: 0 },
  deliveredQuantity: { type: Number, default: 0, min: 0 },
  remarks: { type: String, trim: true, maxlength: 1000, default: "" },
  fulfilmentStatus: { type: String, enum: FULFILMENT_STATUSES, default: "not_fulfilled" },
  deliveryStatus: { type: String, enum: DELIVERY_STATUSES, default: "not_delivered" }
});

const inventoryIndentSchema = new mongoose.Schema(
  {
    indentId: { type: String, trim: true, default: "" },
    assignedToName: { type: String, trim: true, default: "" },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    indentNumber: { type: String, required: true, trim: true },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InventoryLocation",
      required: true
    },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    items: [indentLineSchema],
    transferIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "InventoryTransfer" }],
    purchaseOrderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "InventoryPurchaseOrder" }],
    requiredDate: { type: Date },
    notes: { type: String, trim: true, default: "" },
    attachments: [attachmentSchema],
    revision: { type: Number, default: 0, min: 0 },
    revisions: [{
      revision: { type: Number, required: true },
      snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
      revisedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      revisedAt: { type: Date, default: Date.now }
    }],
    status: { type: String, enum: INDENT_STATUSES, default: "open" },
    // auto = every line delivered; manual = "Mark as Closed".
    closeReason: { type: String, enum: ["auto", "manual", null], default: null },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    closedAt: { type: Date },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    deletedAt: { type: Date },
    fulfilmentStatus: { type: String, enum: FULFILMENT_STATUSES, default: "not_fulfilled" },
    deliveryStatus: { type: String, enum: DELIVERY_STATUSES, default: "not_delivered" }
  },
  { timestamps: true, optimisticConcurrency: true }
);

inventoryIndentSchema.index({ organizationId: 1, locationId: 1, createdAt: -1 });
inventoryIndentSchema.index({ organizationId: 1, indentNumber: 1 }, { unique: true });

const InventoryIndent = mongoose.model("InventoryIndent", inventoryIndentSchema);
InventoryIndent.STATUSES = INDENT_STATUSES;
module.exports = InventoryIndent;
