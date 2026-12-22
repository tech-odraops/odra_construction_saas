const mongoose = require("mongoose");
const { PAYMENT_TYPES } = require("../utils/labourLedger");

const labourPaymentSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
    labourId: { type: mongoose.Schema.Types.ObjectId, ref: "Labour", required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    type: { type: String, enum: PAYMENT_TYPES, required: true },
    amount: { type: Number, required: true, min: 0 },
    // Overtime only: hours × rate is added to what the labourer has earned.
    overtimeHours: { type: Number, min: 0, default: null },
    overtimeRate: { type: Number, min: 0, default: null },
    remark: { type: String, trim: true, maxlength: 500, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

labourPaymentSchema.index({ labourId: 1, date: -1, createdAt: -1 });
labourPaymentSchema.index({ organizationId: 1, projectId: 1 });

module.exports = mongoose.model("LabourPayment", labourPaymentSchema);
