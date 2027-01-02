const mongoose = require("mongoose");
const attachmentSchema = require("./inventoryAttachmentSchema");

const PAYMENT_MODES = [
  "cash", "bank_transfer", "cheque", "online_banking", "upi", "wallet", "neft", "rtgs", "imps", "other"
];
const PAYMENT_KINDS = ["advance", "payment"];
const PAID_BY_TYPES = ["company", "member"];

const inventoryGoodsReceiptSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true
    },
    grnNumber: { type: String, required: true, trim: true },
    type: { type: String, enum: ["purchase_order"], default: "purchase_order" },
    purchaseOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InventoryPurchaseOrder",
      required: true
    },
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
    // The person who physically received the goods (defaults to the creator).
    receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    receivedDate: { type: Date, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    invoiceNumber: { type: String, trim: true, default: "" },
    invoiceDate: { type: Date },
    deliveryChallanNumber: { type: String, trim: true, default: "" },
    // Incl. GST, as entered; not used for stock cost.
    totalInvoiceAmount: { type: Number, min: 0, default: null },
    attachments: [attachmentSchema],
    items: [{
      materialId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "InventoryMaterial",
        required: true
      },
      materialName: { type: String, required: true },
      unit: { type: String, required: true },
      receivedQuantity: { type: Number, required: true, min: 0.000001 },
      returnedQuantity: { type: Number, default: 0, min: 0 },
      // PO line taxable unit price (after line discount, before GST).
      unitCost: { type: Number, required: true, min: 0 }
    }],
    returns: [{
      items: [{
        materialId: { type: mongoose.Schema.Types.ObjectId, ref: "InventoryMaterial", required: true },
        quantity: { type: Number, required: true, min: 0.000001 },
        unitCost: { type: Number, required: true, min: 0 }
      }],
      reason: { type: String, trim: true, maxlength: 1000, default: "" },
      returnedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      returnedAt: { type: Date, default: Date.now }
    }],
    // Payments made to the vendor for this GRN: advances and paid amounts.
    advances: [{
      kind: { type: String, enum: PAYMENT_KINDS, default: "advance" },
      // ADV001 or PAM001 (PAY000001 on older paid amounts); empty on payments recorded before numbering.
      paymentNumber: { type: String, trim: true, default: "" },
      amount: { type: Number, required: true, min: 0.01 },
      mode: { type: String, enum: PAYMENT_MODES, required: true },
      paidByType: { type: String, enum: PAID_BY_TYPES, default: "member" },
      // The team member who paid; empty when the company paid.
      paidBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required() { return this.paidByType !== "company"; }
      },
      paidOn: { type: Date, required: true },
      transactionId: { type: String, trim: true, maxlength: 100, default: "" },
      remarks: { type: String, trim: true, maxlength: 1000, default: "" },
      attachments: [attachmentSchema],
      recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
      recordedAt: { type: Date, default: Date.now }
    }],
    payableStatus: { type: String, enum: ["not_recorded"], default: "not_recorded" },
    notes: { type: String, trim: true, default: "" }
  },
  { timestamps: true }
);

inventoryGoodsReceiptSchema.index({ organizationId: 1, purchaseOrderId: 1, createdAt: -1 });
inventoryGoodsReceiptSchema.index({ organizationId: 1, locationId: 1, createdAt: -1 });
inventoryGoodsReceiptSchema.index({ organizationId: 1, grnNumber: 1 }, { unique: true });

const InventoryGoodsReceipt = mongoose.model("InventoryGoodsReceipt", inventoryGoodsReceiptSchema);
InventoryGoodsReceipt.PAYMENT_MODES = PAYMENT_MODES;
InventoryGoodsReceipt.PAYMENT_KINDS = PAYMENT_KINDS;
InventoryGoodsReceipt.PAID_BY_TYPES = PAID_BY_TYPES;
module.exports = InventoryGoodsReceipt;
