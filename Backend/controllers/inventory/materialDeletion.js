const mongoose = require("mongoose");
const InventoryMaterial = require("../../models/InventoryMaterial");
const InventoryIndent = require("../../models/InventoryIndent");
const InventoryPurchaseOrder = require("../../models/InventoryPurchaseOrder");
const InventoryGoodsReceipt = require("../../models/InventoryGoodsReceipt");
const InventoryTransfer = require("../../models/InventoryTransfer");
const InventoryUsage = require("../../models/InventoryUsage");
const InventoryItem = require("../../models/inventoryItem");
const InventoryStockMovement = require("../../models/InventoryStockMovement");
const InventoryLocation = require("../../models/InventoryLocation");
const Organization = require("../../models/Organization");
const User = require("../../models/user");
const { fail, runInTransaction } = require("../../utils/inventoryWorkflow");
const { notifyUsers, projectUrlForRole } = require("../../services/notification.service");
const { handleError } = require("./shared");

const MAX_NAMED = 5;

const namedList = (numbers, word) => {
  const shown = numbers.slice(0, MAX_NAMED).join(", ");
  const extra = numbers.length > MAX_NAMED ? ` and ${numbers.length - MAX_NAMED} more` : "";
  return `${word}${numbers.length === 1 ? "" : "s"} ${shown}${extra}`;
};

// Loads a material of the signed-in user's organization.
const loadMaterial = async (req) => {
  if (!mongoose.isValidObjectId(req.params.materialId)) fail(400, "Invalid material ID");
  const material = await InventoryMaterial.findOne({
    _id: req.params.materialId,
    organizationId: req.user.organizationId
  });
  if (!material) fail(404, "Material not found");
  return material;
};

const requireFounder = async (req) => {
  if (req.user.role !== "Founder") fail(403, "Only the Founder can delete materials. Send a delete request instead.");
  const organization = await Organization.findOne({
    _id: req.user.organizationId,
    status: "active"
  }).select("ownerId");
  if (!organization || String(organization.ownerId) !== String(req.user.User_id)) {
    fail(403, "Only the organization's Founder can delete materials.");
  }
  return organization;
};

// A material can be deleted only if nothing has been raised against it.
// Throws 409 with a message that names the indents and POs using it.
const assertMaterialUnused = async (material, organizationId, session) => {
  const filter = { organizationId, "items.materialId": material._id };
  const [indents, orders, receipts, transfers, usage] = await Promise.all([
    InventoryIndent.find({ ...filter, status: { $ne: "deleted" } }).select("indentNumber").session(session).lean(),
    InventoryPurchaseOrder.find(filter).select("poNumber").session(session).lean(),
    InventoryGoodsReceipt.exists(filter).session(session),
    InventoryTransfer.exists(filter).session(session),
    InventoryUsage.exists({ organizationId, materialId: material._id }).session(session)
  ]);

  const used = [];
  if (indents.length) used.push(namedList(indents.map((indent) => indent.indentNumber || "without a number"), "indent"));
  if (orders.length) used.push(namedList(orders.map((order) => order.poNumber || "without a number"), "PO"));
  if (used.length) {
    fail(409, `Can't delete ${material.name}: it is used by ${used.join(" and ")}.`);
  }
  if (receipts || transfers || usage) {
    fail(409, `Can't delete ${material.name}: it has goods receipts, transfers or usage recorded against it.`);
  }
};

// Removes the material with its stock rows and stock history.
const removeMaterial = async (material, organizationId) => runInTransaction(async (session) => {
  const current = await InventoryMaterial.findOne({ _id: material._id, organizationId }).session(session);
  if (!current) fail(404, "Material not found");
  await assertMaterialUnused(current, organizationId, session);
  await InventoryItem.deleteMany({ organizationId, materialId: current._id }, { session });
  await InventoryStockMovement.deleteMany({ organizationId, materialId: current._id }, { session });
  await InventoryMaterial.deleteOne({ _id: current._id, organizationId }, { session });
  return current;
});

// Material notifications open the project's Material tab. With a material and
// location they open that material too. Without a project (a central store or
// an older request) they open the project list.
const projectIdForLocation = async (locationId, organizationId) => {
  if (!locationId) return null;
  const location = await InventoryLocation.findOne({ _id: locationId, organizationId }).select("projectId").lean();
  return location?.projectId ? String(location.projectId) : null;
};

// "review" also opens the Reject/Approve dialog, for the Founder's request link.
const materialUrl = ({ projectId, materialId, locationId, review = false }) => (role) => {
  if (!projectId) return role === "Site Engineer" ? "/site-engineer/projects" : "/founder/project";
  return projectUrlForRole(role, projectId, {
    tab: "Material",
    materialId: materialId ? String(materialId) : undefined,
    locationId: materialId && locationId ? String(locationId) : undefined,
    review: materialId && review ? "1" : undefined
  });
};

// DELETE /inventory/materials/:materialId (Founder)
exports.deleteMaterial = async (req, res) => {
  try {
    await requireFounder(req);
    const material = await loadMaterial(req);
    const requesterId = material.deletionRequest?.requestedBy;
    const projectId = await projectIdForLocation(material.deletionRequest?.locationId, req.user.organizationId);
    await removeMaterial(material, req.user.organizationId);

    if (requesterId) {
      notifyUsers({
        io: req.app.get("io"),
        organizationId: req.user.organizationId,
        userIds: [requesterId],
        excludeUserId: req.user.User_id,
        type: "material_delete_approved",
        title: "Material deleted",
        body: `${material.name} was deleted.`,
        url: materialUrl({ projectId })
      });
    }

    return res.status(200).json({ success: true, message: `${material.name} was deleted.`, materialId: material._id });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /inventory/materials/:materialId/deletion-request (Site Engineer)
exports.requestMaterialDeletion = async (req, res) => {
  try {
    if (req.user.role !== "Site Engineer") fail(403, "Only Site Engineers send delete requests. Founders can delete the material directly.");
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (!reason) fail(400, "Add a reason for deleting this material");
    if (reason.length > 500) fail(400, "Reason cannot exceed 500 characters");

    const material = await loadMaterial(req);
    if (material.deletionRequest?.requestedAt) fail(409, "A delete request is already waiting for the Founder.");

    // Optional: the location the request came from, for the notification link.
    // It must be a stock row of this material in the same organization.
    let linkLocationId = null;
    const requestedLocationId = req.body?.locationId;
    if (requestedLocationId !== undefined && requestedLocationId !== null && requestedLocationId !== "") {
      if (!mongoose.isValidObjectId(requestedLocationId)) fail(400, "Invalid location ID");
      const stockRow = await InventoryItem.exists({
        organizationId: req.user.organizationId,
        locationId: requestedLocationId,
        materialId: material._id
      });
      if (stockRow) linkLocationId = requestedLocationId;
    }
    // Tell the Site Engineer now if the Founder couldn't delete it anyway.
    await assertMaterialUnused(material, req.user.organizationId, null);

    const updated = await InventoryMaterial.findOneAndUpdate(
      {
        _id: material._id,
        organizationId: req.user.organizationId,
        "deletionRequest.requestedAt": { $exists: false }
      },
      { $set: { deletionRequest: { requestedBy: req.user.User_id, reason, requestedAt: new Date(), ...(linkLocationId ? { locationId: linkLocationId } : {}) } } },
      { new: true }
    );
    if (!updated) fail(409, "A delete request is already waiting for the Founder.");

    const [organization, requester, projectId] = await Promise.all([
      Organization.findById(req.user.organizationId).select("ownerId").lean(),
      User.findOne({ _id: req.user.User_id, organizationId: req.user.organizationId }).select("name").lean(),
      projectIdForLocation(linkLocationId, req.user.organizationId)
    ]);
    notifyUsers({
      io: req.app.get("io"),
      organizationId: req.user.organizationId,
      userIds: [organization?.ownerId],
      excludeUserId: req.user.User_id,
      type: "material_delete_requested",
      title: "Material delete requested",
      body: `${requester?.name || "A Site Engineer"} asked to delete ${material.name}: ${reason}`,
      url: materialUrl({ projectId, materialId: material._id, locationId: linkLocationId, review: true }),
      data: { materialId: String(material._id) }
    });

    return res.status(200).json({ success: true, message: "Delete request sent to the Founder.", material: updated });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /inventory/materials/:materialId/deletion-request/approve|reject (Founder)
const reviewMaterialDeletion = (approve) => async (req, res) => {
  try {
    await requireFounder(req);
    const material = await loadMaterial(req);
    const request = material.deletionRequest;
    if (!request?.requestedAt) fail(409, "This material has no delete request to review.");
    const projectId = await projectIdForLocation(request.locationId, req.user.organizationId);

    if (approve) {
      await removeMaterial(material, req.user.organizationId);
    } else {
      await InventoryMaterial.updateOne(
        { _id: material._id, organizationId: req.user.organizationId },
        { $unset: { deletionRequest: "" } }
      );
    }

    notifyUsers({
      io: req.app.get("io"),
      organizationId: req.user.organizationId,
      userIds: [request.requestedBy],
      excludeUserId: req.user.User_id,
      type: approve ? "material_delete_approved" : "material_delete_rejected",
      title: approve ? "Delete request approved" : "Delete request rejected",
      body: approve ? `${material.name} was deleted.` : `The Founder kept ${material.name}.`,
      url: materialUrl({ projectId, materialId: approve ? null : material._id, locationId: request.locationId })
    });

    if (approve) {
      return res.status(200).json({ success: true, message: `Delete request approved. ${material.name} was deleted.`, materialId: material._id });
    }
    const updated = await InventoryMaterial.findById(material._id);
    return res.status(200).json({ success: true, message: "Delete request rejected.", material: updated });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.approveMaterialDeletion = reviewMaterialDeletion(true);
exports.rejectMaterialDeletion = reviewMaterialDeletion(false);
