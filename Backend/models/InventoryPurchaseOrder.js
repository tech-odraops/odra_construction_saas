const mongoose = require("mongoose");
const attachmentSchema = require("./inventoryAttachmentSchema");

const PO_STATUSES = ["draft", "open", "closed", "cancelled"];
const GST_RATES = [0, 5, 12, 18, 28];

const purchaseOrderLineSchema = new mongoose.Schema({
  materialId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "InventoryMaterial",
    required: true
  },
  materialName: { type: String, required: true },
  unit: { type: String, required: true },
  orderedQuantity: { type: Number, required: true, min: 0.000001 },
  receivedQuantity: { type: Number, default: 0, min: 0 },
  returnedQuantity: { type: Number, default: 0, min: 0 },
  // Null only on drafts where the price was not entered yet.
  unitPrice: { type: Number, min: 0, default: null },
  discountPercent: { type: Number, min: 0, max: 100, default: 0 },
  discountAmount: { type: Number, min: 0, default: 0 },
  taxableValue: { type: Number, min: 0, default: 0 },
  gstRate: { type: Number, enum: GST_RATES, default: 0 },
  cgstAmount: { type: Number, min: 0, default: 0 },
  sgstAmount: { type: Number, min: 0, default: 0 },
  lineTotal: { type: Number, min: 0, default: 0 }
});

const inventoryPurchaseOrderSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    poNumber: { type: String, required: true, trim: true },
    financialYear: { type: String, required: true },
    indentId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryIndent" },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InventoryLocation",
      required: true
    },
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryVendor" },
    vendorSnapshot: {
      name: { type: String, default: "" },
      contactName: { type: String, default: "" },
      email: { type: String, default: "" },
      phone: { type: String, default: "" },
      taxId: { type: String, default: "" },
      address: { type: String, default: "" }
    },
    items: [purchaseOrderLineSchema],
    deliverTo: { type: String, enum: ["site", "vendor_address"], default: "site" },
    deliveryDate: { type: Date },
    deliveryAddress: { type: String, trim: true, default: "" },
    billingAddress: {
      billingAddressId: { type: mongoose.Schema.Types.ObjectId },
      label: { type: String, default: "" },
      address: { type: String, default: "" },
      gstin: { type: String, default: "" }
    },
    attachments: [attachmentSchema],
    termsAndConditions: { type: String, trim: true, maxlength: 10000, default: "" },
    paymentTerms: { type: String, trim: true, maxlength: 5000, default: "" },
    termsAcceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    termsAcceptedAt: { type: Date },
    sitePOC: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    officePOC: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    shippingCost: { type: Number, default: 0, min: 0 },
    additionalDiscount: { type: Number, default: 0, min: 0 },
    roundOff: { type: Boolean, default: false },
    roundOffAmount: { type: Number, default: 0 },
    subtotal: { type: Number, default: 0, min: 0 },
    totalDiscount: { type: Number, default: 0, min: 0 },
    totalTaxableValue: { type: Number, default: 0, min: 0 },
    totalCgst: { type: Number, default: 0, min: 0 },
    totalSgst: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, default: 0, min: 0 },
    notes: { type: String, trim: true, default: "" },
    status: { type: String, enum: PO_STATUSES, default: "draft" },
    // auto = fully delivered; short = closed by a user with undelivered quantity.
    closeReason: { type: String, enum: ["auto", "short", null], default: null },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    closedAt: { type: Date },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    cancelledAt: { type: Date },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    issuedAt: { type: Date },
    vendorStatus: { type: String, enum: ["not_sent", "sent"], default: "not_sent" },
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    sentAt: { type: Date },
    deliveryStatus: {
      type: String,
      enum: ["not_delivered", "partially_delivered", "delivered"],
      default: "not_delivered"
    },
    paymentStatus: { type: String, enum: ["payable_pending"], default: "payable_pending" },
    // Date the vendor is expected to be paid. The Founder gets a reminder
    // 3 days before (jobs/paymentReminderJob.js).
    expectedPaymentDate: { type: Date },
    // Set when that reminder is sent; cleared when the date changes.
    paymentReminderSentAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Set while a Site Engineer's request to delete this PO waits for the Founder.
    // Approving deletes the PO; rejecting, or receiving goods against it, removes this.
    deletionRequest: {
      type: new mongoose.Schema(
        {
          requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
          reason: { type: String, trim: true, required: true, maxlength: 500 },
          requestedAt: { type: Date, required: true }
        },
        { _id: false }
      ),
      default: undefined
    }
  },
  { timestamps: true, optimisticConcurrency: true }
);

inventoryPurchaseOrderSchema.index({ organizationId: 1, locationId: 1, createdAt: -1 });
inventoryPurchaseOrderSchema.index({ organizationId: 1, poNumber: 1 }, { unique: true });
inventoryPurchaseOrderSchema.index({ organizationId: 1, "items.materialId": 1, createdAt: -1 });
inventoryPurchaseOrderSchema.index({ organizationId: 1, expectedPaymentDate: 1, paymentReminderSentAt: 1 });

const InventoryPurchaseOrder = mongoose.model("InventoryPurchaseOrder", inventoryPurchaseOrderSchema);
InventoryPurchaseOrder.STATUSES = PO_STATUSES;
InventoryPurchaseOrder.GST_RATES = GST_RATES;
module.exports = InventoryPurchaseOrder;
