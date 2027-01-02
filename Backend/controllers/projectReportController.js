const mongoose = require("mongoose");
const sharp = require("sharp");
const Organization = require("../models/Organization");
const ProjectReport = require("../models/ProjectReport");
const { getAuthorizedProject } = require("../utils/inventoryWorkflow");
const { indiaDate, isDateKey } = require("../utils/labourLedger");
const { buildProjectReport } = require("../services/projectReportBuilder");
const { uploadImage, deleteImage, getImageUrl, getImageBuffer } = require("../services/s3Service");
const { MAX_PHOTO_SIZE } = require("../middleware/reportPhotoUpload");

const { REPORT_TYPES, REPORT_PARTS } = ProjectReport;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 92;
const MAX_NOTE_LENGTH = 5000;
// Sharp enough in print, small enough to keep the PDF light.
const MAX_LOGO_EDGE = 600;

class ReportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fail = (status, message) => {
  throw new ReportError(status, message);
};

const handle = (fallback, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof ReportError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error(fallback, error);
    return res.status(500).json({ success: false, message: fallback });
  }
};

const loadProject = async (projectId, user) => {
  const { project, error } = await getAuthorizedProject(projectId, user);
  if (error) fail(error.status, error.message);
  return project;
};

// The project comes from the stored report, never from the request.
const loadReport = async (reportId, user) => {
  if (!mongoose.isValidObjectId(reportId)) fail(400, "Invalid report ID");
  const report = await ProjectReport.findOne({ _id: reportId, organizationId: user.organizationId })
    .populate("createdBy", "name role")
    .lean();
  if (!report) fail(404, "Report not found");
  await loadProject(report.projectId, user);
  return report;
};

const readNote = (value, label) => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") fail(400, `${label} must be text`);
  const note = value.trim();
  if (note.length > MAX_NOTE_LENGTH) fail(400, `${label} can be at most ${MAX_NOTE_LENGTH} characters`);
  return note;
};

const readInput = (body) => {
  const { type, from, to } = body;
  if (!REPORT_TYPES.includes(type)) fail(400, `Report type must be one of: ${REPORT_TYPES.join(", ")}`);
  if (!isDateKey(from)) fail(400, "From date must be a valid date (YYYY-MM-DD)");
  if (!isDateKey(to)) fail(400, "To date must be a valid date (YYYY-MM-DD)");
  if (from > to) fail(400, "From date can't be after the to date");
  if (to > indiaDate()) fail(400, "To date can't be in the future");
  if ((new Date(to) - new Date(from)) / DAY_MS >= MAX_RANGE_DAYS) {
    fail(400, `Choose a duration of at most ${MAX_RANGE_DAYS} days`);
  }

  // JSON sends an array; a form sends repeated fields or one comma-separated field.
  const selected = typeof body.parts === "string" ? body.parts.split(",").map((part) => part.trim()) : body.parts;
  if (!Array.isArray(selected) || !selected.length) fail(400, "Select at least one part for the report");
  if (!selected.every((part) => REPORT_PARTS.includes(part))) {
    fail(400, `Report parts must be from: ${REPORT_PARTS.join(", ")}`);
  }
  return {
    type,
    from,
    to,
    parts: REPORT_PARTS.filter((part) => selected.includes(part)),
    issuesNote: readNote(body.issuesNote, "Issues"),
    workDownNote: readNote(body.workDownNote, "Work Down")
  };
};

const deletePhotos = (keys = []) =>
  Promise.all(keys.map((key) =>
    deleteImage(key).catch((error) => console.error("Report photo cleanup failed", key, error.message))
  ));

// Uploads every photo, or none: a failure removes the ones already stored.
const uploadPhotos = async (files, project) => {
  const folder = `organizations/${project.organizationId}/projects/${project._id}/reports`;
  const results = await Promise.allSettled(files.map((file) =>
    uploadImage({ file, folder, maxFileSize: MAX_PHOTO_SIZE })
  ));
  const keys = results.filter((result) => result.status === "fulfilled").map((result) => result.value.key);
  const failure = results.find((result) => result.status === "rejected");
  if (failure) {
    await deletePhotos(keys);
    throw failure.reason;
  }
  return keys;
};

const reportHeader = (report) => ({
  _id: report._id,
  projectId: report.projectId,
  type: report.type,
  from: report.from,
  to: report.to,
  parts: report.parts,
  createdBy: report.createdBy ? { _id: report.createdBy._id, name: report.createdBy.name, role: report.createdBy.role } : null,
  createdAt: report.createdAt
});

// Photos are stored as S3 keys and sent as short-lived links; a key is never sent.
const reportView = async (report) => {
  const data = { ...report.data };
  if (data.photos) {
    data.photos = {
      ...data.photos,
      items: await Promise.all(data.photos.items.map(async ({ key, ...photo }) => ({
        ...photo,
        url: await getImageUrl(key).catch(() => null)
      })))
    };
  }
  return { ...reportHeader(report), data };
};

// POST /project-reports/projects/:projectId
exports.createReport = handle("Failed to create report", async (req, res) => {
  const project = await loadProject(req.params.projectId, req.user);
  const { type, from, to, parts, issuesNote, workDownNote } = readInput(req.body || {});
  const data = await buildProjectReport({ project, type, from, to, parts, issuesNote, workDownNote });

  const files = parts.includes("photos") ? req.files || [] : [];
  const uploadedPhotoKeys = await uploadPhotos(files, project);
  if (uploadedPhotoKeys.length) {
    const at = new Date();
    data.photos.items.unshift(...uploadedPhotoKeys.map((key, index) => ({
      source: "report", key, name: files[index].originalname || "", taskId: null, at
    })));
    data.photos.total += uploadedPhotoKeys.length;
  }

  let created;
  try {
    created = await ProjectReport.create({
      organizationId: project.organizationId,
      projectId: project._id,
      type,
      from,
      to,
      parts,
      data,
      uploadedPhotoKeys,
      createdBy: req.user.User_id
    });
  } catch (error) {
    await deletePhotos(uploadedPhotoKeys);
    throw error;
  }
  const report = await loadReport(created._id, req.user);
  return res.status(201).json({ success: true, report: await reportView(report) });
});

// GET /project-reports/projects/:projectId?page=&limit= — newest first, without the report content.
exports.listReports = handle("Failed to load reports", async (req, res) => {
  const project = await loadProject(req.params.projectId, req.user);
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const filter = { organizationId: project.organizationId, projectId: project._id };
  const [reports, total] = await Promise.all([
    ProjectReport.find(filter)
      .select("-data -uploadedPhotoKeys")
      .populate("createdBy", "name role")
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ProjectReport.countDocuments(filter)
  ]);
  return res.status(200).json({
    success: true,
    reports: reports.map(reportHeader),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) }
  });
});

// GET /project-reports/organization-logo — the logo from the Organization Profile, for the report PDF.
// Sent as image data so that the PDF doesn't depend on the storage bucket allowing cross-origin reads.
exports.getOrganizationLogo = handle("Failed to load the organization logo", async (req, res) => {
  const organization = await Organization.findById(req.user.organizationId).select("logoKey").lean();
  if (!organization?.logoKey) return res.status(200).json({ success: true, logo: null });
  const { buffer } = await getImageBuffer(organization.logoKey);
  const png = await sharp(buffer)
    .rotate()
    .resize(MAX_LOGO_EDGE, MAX_LOGO_EDGE, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  return res.status(200).json({ success: true, logo: `data:image/png;base64,${png.toString("base64")}` });
});

// GET /project-reports/:reportId
exports.getReport = handle("Failed to load report", async (req, res) => {
  const report = await loadReport(req.params.reportId, req.user);
  return res.status(200).json({ success: true, report: await reportView(report) });
});

// DELETE /project-reports/:reportId — the Founder, or whoever created it.
exports.deleteReport = handle("Failed to delete report", async (req, res) => {
  const report = await loadReport(req.params.reportId, req.user);
  if (req.user.role !== "Founder" && String(report.createdBy?._id) !== String(req.user.User_id)) {
    fail(403, "You can delete only the reports you created");
  }
  await ProjectReport.deleteOne({ _id: report._id, organizationId: req.user.organizationId });
  await deletePhotos(report.uploadedPhotoKeys);
  return res.status(200).json({ success: true, message: "Report deleted" });
});
