const mongoose = require("mongoose");

const REPORT_TYPES = ["detailed", "summary"];
const REPORT_PARTS = ["taskUpdate", "photos", "issues", "workDown", "inventory"];
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

// A report generated from project records for a date range. `data` is a
// snapshot: later changes to tasks, issues or stock do not alter a saved report.
// (models/report.js is the older daily report typed by a Site Engineer.)
const projectReportSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true },
    type: { type: String, enum: REPORT_TYPES, required: true },
    // "YYYY-MM-DD" days in India time, both included.
    from: { type: String, required: true, match: DATE_KEY },
    to: { type: String, required: true, match: DATE_KEY },
    parts: { type: [{ type: String, enum: REPORT_PARTS }], required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    // S3 keys of photos uploaded for this report only; removed with the report.
    uploadedPhotoKeys: { type: [String], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

projectReportSchema.index({ organizationId: 1, projectId: 1, createdAt: -1 });

const ProjectReport = mongoose.model("ProjectReport", projectReportSchema);
ProjectReport.REPORT_TYPES = REPORT_TYPES;
ProjectReport.REPORT_PARTS = REPORT_PARTS;
module.exports = ProjectReport;
