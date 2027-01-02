const mongoose = require("mongoose");
const { WAGE_TYPES } = require("../utils/labourLedger");

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

// Dates are "YYYY-MM-DD" days in India time.
const wageSchema = new mongoose.Schema(
  {
    effectiveFrom: { type: String, required: true, match: DATE_KEY },
    wageType: { type: String, enum: WAGE_TYPES, required: true },
    wage: { type: Number, required: true, min: 0 },
    overtimeWage: { type: Number, default: 0, min: 0 },
    workingHours: { type: Number, required: true, min: 0, max: 24 }
  },
  { _id: false }
);

const activePeriodSchema = new mongoose.Schema(
  {
    from: { type: String, required: true, match: DATE_KEY },
    to: { type: String, default: null }
  },
  { _id: false }
);

const labourSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    labourType: { type: String, trim: true, maxlength: 60, default: "" },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    // Oldest first. The last entry is the current wage; earlier days keep theirs.
    wageHistory: { type: [wageSchema], required: true },
    // Oldest first. The first `from` is the joining date; `to` is the last active day.
    activePeriods: { type: [activePeriodSchema], required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true, optimisticConcurrency: true }
);

labourSchema.index({ organizationId: 1, projectId: 1, name: 1 });

module.exports = mongoose.model("Labour", labourSchema);
