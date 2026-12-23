const mongoose = require("mongoose");
const { ATTENDANCE_STATUSES } = require("../utils/labourLedger");

// One document per labourer per day. The wage comes from Labour.wageHistory.
const labourAttendanceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
    labourId: { type: mongoose.Schema.Types.ObjectId, ref: "Labour", required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    status: { type: String, enum: ATTENDANCE_STATUSES, required: true },
    markedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

labourAttendanceSchema.index({ labourId: 1, date: 1 }, { unique: true });
labourAttendanceSchema.index({ organizationId: 1, projectId: 1, date: 1 });

module.exports = mongoose.model("LabourAttendance", labourAttendanceSchema);
