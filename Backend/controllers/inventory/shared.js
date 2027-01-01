const mongoose = require("mongoose");
const InventoryIndent = require("../../models/InventoryIndent");
const InventoryMaterial = require("../../models/InventoryMaterial");
const Organization = require("../../models/Organization");
const User = require("../../models/user");
const { uploadAttachment, deleteImage, getImageUrl } = require("../../services/s3Service");
const { sendToUser, notifyUsers, projectUrlForRole } = require("../../services/notification.service");
const { saveInboxNotifications } = require("../../services/notificationInbox.service");
const Project = require("../../models/project");
const { InventoryError, fail, getAccessibleLocation } = require("../../utils/inventoryWorkflow");
const {
  applyIndentStatuses,
  isIndentFullyDelivered,
  isPositiveNumber,
  stockAlertState
} = require("../../utils/inventoryWorkflowRules");

const sendError = (res, status, message) =>
  res.status(status).json({ success: false, message });

const handleError = (res, error, fallback = "Something went wrong. Please try again.") => {
  if (error instanceof InventoryError) return sendError(res, error.status, error.message);
  if (error?.name === "VersionError") {
    return sendError(res, 409, "This record was changed by someone else. Reload and try again.");
  }
  if (error?.code === 11000) {
    const field = Object.keys(error.keyPattern || {}).find((key) => key !== "organizationId");
    const labels = {
      indentNumber: "This indent ID is already in use",
      poNumber: "This purchase order ID is already in use",
      grnNumber: "This GRN number is already in use",
      itemCode: "This item code is already in use",
      normalizedName: "A material with this name and unit already exists"
    };
    return sendError(res, 409, labels[field] || "This record already exists");
  }
  if (error?.name === "ValidationError" || error?.name === "CastError") {
    return sendError(res, 400, error.message);
  }
  console.error(error);
  return sendError(res, 500, fallback);
};

// label is the plural shown in the message, such as "materials".
const requireFounderToDelete = async (req, label) => {
  if (req.user.role !== "Founder") fail(403, `Only the Founder can delete ${label}. Send a delete request instead.`);
  const organization = await Organization.findOne({
    _id: req.user.organizationId,
    status: "active"
  }).select("ownerId");
  if (!organization || String(organization.ownerId) !== String(req.user.User_id)) {
    fail(403, `Only the organization's Founder can delete ${label}.`);
  }
};

const idOf = (value) => String(value?._id || value);

// Multipart bodies send arrays and objects as JSON strings.
const parseJsonField = (value, label) => {
  if (typeof value !== "string") return value;
  if (!value.trim()) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return fail(400, `${label} must be valid JSON`);
  }
};

const parseBoolean = (value) => value === true || value === "true";

const optionalString = (value, label, { max = 5000 } = {}) => {
  if (value === undefined) return undefined;
  if (value === null) return "";
  if (typeof value !== "string") fail(400, `${label} must be text`);
  if (value.length > max) fail(400, `${label} is too long`);
  return value.trim();
};

const optionalNumber = (value, label, { min = 0, max = Infinity, allowNull = true } = {}) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") {
    if (allowNull) return null;
    return fail(400, `${label} is required`);
  }
  const number = Number(value);
  if (typeof value === "boolean" || !Number.isFinite(number) || number < min || number > max) {
    fail(400, `${label} must be a number between ${min} and ${max === Infinity ? "any value" : max}`);
  }
  return number;
};

// Loads the materials named by client lines, scoped to the org; rejects duplicates and bad quantities.
const loadMaterialLines = async (lines, organizationId, { session, quantityField = "quantity" } = {}) => {
  if (!Array.isArray(lines) || lines.length === 0) fail(400, "At least one material is required");
  const seen = new Set();
  for (const line of lines) {
    if (
      !mongoose.isValidObjectId(line?.materialId) ||
      !isPositiveNumber(line?.[quantityField]) ||
      seen.has(String(line.materialId))
    ) {
      fail(400, "Each material must be valid, unique, and have a positive quantity");
    }
    seen.add(String(line.materialId));
  }
  const materials = await InventoryMaterial.find({
    _id: { $in: lines.map((line) => line.materialId) },
    organizationId,
    isActive: true
  }).session(session || null);
  if (materials.length !== lines.length) fail(400, "One or more materials were not found or are inactive");
  const byId = new Map(materials.map((material) => [String(material._id), material]));
  return lines.map((line) => ({ ...line, material: byId.get(String(line.materialId)) }));
};

const loadMaterialsById = async (materialIds, organizationId, session) => {
  const materials = await InventoryMaterial.find({
    _id: { $in: materialIds },
    organizationId
  }).session(session || null);
  return new Map(materials.map((material) => [String(material._id), material]));
};

const accessibleIndent = async (indentId, user, { session } = {}) => {
  if (!mongoose.isValidObjectId(indentId)) fail(400, "Invalid indent ID");
  const indent = await InventoryIndent.findOne({
    _id: indentId,
    organizationId: user.organizationId,
    status: { $ne: "deleted" }
  }).session(session || null);
  if (!indent) fail(404, "Indent not found");
  const access = await getAccessibleLocation(indent.locationId, user, { session, includeInactive: true });
  if (access.error) fail(access.error.status, access.error.message);
  return { indent, location: access.location, project: access.project };
};

/*
 * Applies quantity changes to indent lines and refreshes statuses.
 * deltas: multipliers per field, e.g. { delivered: 1, allocated: -1, approved: -1 }.
 * Auto-closes when every line is delivered; reopens an auto-closed indent when delivery drops.
 */
const updateIndentProgress = (indent, lines, deltas, userId) => {
  const fields = { allocated: "allocatedQuantity", approved: "approvedQuantity", delivered: "deliveredQuantity" };
  for (const line of lines) {
    const target = indent.items.find((item) => idOf(item.materialId) === idOf(line.materialId));
    if (!target) continue;
    for (const [key, multiplier] of Object.entries(deltas)) {
      const field = fields[key];
      target[field] = Math.max(0, (target[field] || 0) + multiplier * line.quantity);
    }
  }
  applyIndentStatuses(indent);
  const fullyDelivered = isIndentFullyDelivered(indent);
  if (indent.status === "open" && fullyDelivered) {
    indent.status = "closed";
    indent.closeReason = "auto";
    indent.closedAt = new Date();
    indent.closedBy = userId;
  } else if (indent.status === "closed" && indent.closeReason === "auto" && !fullyDelivered) {
    indent.status = "open";
    indent.closeReason = null;
    indent.closedAt = undefined;
    indent.closedBy = undefined;
  }
};

const attachmentFolder = (organizationId, kind) => `inventory/${organizationId}/${kind}`;

// Uploads before the DB write; the caller removes the keys if the write fails.
const uploadAttachments = async (files, { organizationId, kind, userId, existingCount = 0 }) => {
  if (!files?.length) return [];
  if (existingCount + files.length > 10) fail(400, "Up to 10 attachments are allowed");
  const uploaded = [];
  try {
    for (const file of files) {
      const { key } = await uploadAttachment({ file, folder: attachmentFolder(organizationId, kind) });
      uploaded.push({
        key,
        name: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        uploadedBy: userId
      });
    }
  } catch (error) {
    await removeAttachmentFiles(uploaded.map((item) => item.key));
    console.error(error);
    fail(502, "Attachments could not be uploaded. Please try again.");
  }
  return uploaded;
};

const removeAttachmentFiles = async (keys) => {
  await Promise.all(keys.map((key) => deleteImage(key).catch((error) => {
    console.error("Attachment cleanup failed", key, error.message);
  })));
};

const parseRemovedAttachmentIds = (value) => {
  const ids = parseJsonField(value, "removeAttachmentIds");
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || !ids.every((id) => mongoose.isValidObjectId(id))) {
    fail(400, "removeAttachmentIds must be a list of attachment IDs");
  }
  return ids.map(String);
};

// Signed URLs are only produced after the parent document passed the access checks.
const withAttachmentUrls = async (attachments = []) =>
  Promise.all(attachments.map(async (attachment) => {
    const plain = attachment.toObject ? attachment.toObject() : attachment;
    try {
      return { ...plain, url: await getImageUrl(plain.key) };
    } catch {
      return { ...plain, url: null };
    }
  }));

const emitToProject = (req, projectId, event, payload) => {
  const io = req.app?.get?.("io");
  if (!io || !projectId) return;
  io.to(`project-${projectId}`).emit(event, payload);
};

const emitIndentUpdate = (req, location, indent, action) => {
  emitToProject(req, location?.projectId, "inventory:indent-updated", {
    projectId: String(location.projectId),
    locationId: String(location._id),
    indentId: String(indent._id),
    actorId: String(req.user.User_id),
    action
  });
};

// "added" also sends inventory:item-added, which screens use to refresh a row that received stock.
const emitStockUpdate = (req, location, rows, { added = false } = {}) => {
  for (const row of rows) {
    if (added) {
      const plain = row.toObject ? row.toObject() : row;
      emitToProject(req, location?.projectId, "inventory:item-added", {
        item: { ...plain, alertState: stockAlertState(plain), isLowStock: stockAlertState(plain) === "below" }
      });
    }
    emitToProject(req, location?.projectId, "inventory:updated", {
      locationId: String(location._id),
      inventoryItemId: String(row._id),
      materialId: String(row.materialId),
      availableQuantity: row.availableQuantity,
      updatedBy: req.user.User_id,
      alertState: stockAlertState(row),
      isLowStock: stockAlertState(row) === "below"
    });
  }
};

const notifyIndentAssignee = async (req, indent, location, action) => {
  try {
    if (String(indent.assignedTo) === String(req.user.User_id)) return;
    const assignee = await User.findOne({
      _id: indent.assignedTo,
      organizationId: req.user.organizationId,
      status: "active"
    }).select("_id role fcmToken");
    if (!assignee) return;
    const title = action === "assigned" ? "Indent assigned to you" : "New indent assigned to you";
    const body = `Indent ${indent.indentNumber} at ${location.name}`;
    // Indents live in the project's Material tab. Central-store indents have no project.
    const url = location.projectId
      ? projectUrlForRole(assignee.role, String(location.projectId), { tab: "Material" })
      : (assignee.role === "Site Engineer" ? "/site-engineer/home" : "/founder/project");
    await saveInboxNotifications({
      io: req.app.get("io"),
      organizationId: req.user.organizationId,
      entries: [{ userId: assignee._id, url }],
      type: "inventory",
      title,
      body,
      projectId: location.projectId
    });
    if (!assignee.fcmToken) return;
    await sendToUser({
      token: assignee.fcmToken,
      title,
      body,
      data: {
        type: "inventory",
        projectId: String(location.projectId || ""),
        indentId: String(indent._id),
        url
      }
    });
  } catch (error) {
    console.error("Indent notification failed", error.message);
  }
};

// Push + in-app toast to the project's Founder and Site Engineers (not the actor).
// Members come from the project in the actor's own organization, never from the request.
const notifyProjectMembers = async (req, location, { type, title, body, data = {} }) => {
  try {
    if (!location?.projectId) return;
    const project = await Project.findOne({
      _id: location.projectId,
      organizationId: req.user.organizationId
    }).select("_id contractor siteEngineers").lean();
    if (!project) return;
    const projectId = String(project._id);
    await notifyUsers({
      io: req.app.get("io"),
      organizationId: req.user.organizationId,
      userIds: [project.contractor, ...(project.siteEngineers || [])],
      excludeUserId: req.user.User_id,
      type,
      title,
      body,
      url: (role) => projectUrlForRole(role, projectId, { tab: "Material" }),
      data: { ...data, projectId }
    });
  } catch (error) {
    console.error(`${type} notification failed`, error.message);
  }
};

module.exports = {
  accessibleIndent,
  notifyProjectMembers,
  emitIndentUpdate,
  emitStockUpdate,
  emitToProject,
  handleError,
  idOf,
  loadMaterialLines,
  loadMaterialsById,
  notifyIndentAssignee,
  optionalNumber,
  optionalString,
  parseBoolean,
  parseJsonField,
  parseRemovedAttachmentIds,
  removeAttachmentFiles,
  requireFounderToDelete,
  sendError,
  updateIndentProgress,
  uploadAttachments,
  withAttachmentUrls
};
