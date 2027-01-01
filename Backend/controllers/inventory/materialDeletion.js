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
const { fail, requireLocation, runInTransaction } = require("../../utils/inventoryWorkflow");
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

// The locations that make up the site a material is deleted from: a project's site with its team
// members' inventories (their stock was issued from the site), or a single warehouse.
// Checks that the user may access the location.
const loadSite = async (locationId, user, session) => {
  const { location } = await requireLocation(locationId, user, { session, includeInactive: true });
  if (!location.projectId) return { location, locationIds: [location._id] };
  const locations = await InventoryLocation.find({
    organizationId: user.organizationId,
    projectId: location.projectId
  }).select("_id").session(session || null).lean();
  return { location, locationIds: locations.map((entry) => entry._id) };
};

const includesLocation = (locationIds, locationId) =>
  locationIds.some((entry) => String(entry) === String(locationId));

// What has been raised against a material, at the given locations or (without them) in the whole organization.
const findMaterialUse = async (material, organizationId, { session = null, locationIds } = {}) => {
  const filter = { organizationId, "items.materialId": material._id };
  const at = locationIds ? { locationId: { $in: locationIds } } : {};
  const transferAt = locationIds
    ? { $or: [{ sourceLocationId: { $in: locationIds } }, { destinationLocationId: { $in: locationIds } }] }
    : {};
  const [indents, orders, receipts, transfers, usage] = await Promise.all([
    InventoryIndent.find({ ...filter, ...at, status: { $ne: "deleted" } }).select("indentNumber").session(session).lean(),
    InventoryPurchaseOrder.find({ ...filter, ...at }).select("poNumber").session(session).lean(),
    InventoryGoodsReceipt.exists({ ...filter, ...at }).session(session),
    InventoryTransfer.exists({ ...filter, ...transferAt }).session(session),
    InventoryUsage.exists({ organizationId, materialId: material._id, ...at }).session(session)
  ]);
  return { indents, orders, other: Boolean(receipts || transfers || usage) };
};

// A material can be deleted from a site only if nothing has been raised against it there.
// Throws 409 with a message that names the indents and POs using it.
const assertMaterialUnused = async (material, organizationId, options) => {
  const { indents, orders, other } = await findMaterialUse(material, organizationId, options);
  const used = [];
  if (indents.length) used.push(namedList(indents.map((indent) => indent.indentNumber || "without a number"), "indent"));
  if (orders.length) used.push(namedList(orders.map((order) => order.poNumber || "without a number"), "PO"));
  if (used.length) {
    fail(409, `Can't delete ${material.name}: it is used by ${used.join(" and ")}.`);
  }
  if (other) {
    fail(409, `Can't delete ${material.name}: it has goods receipts, transfers or usage recorded against it.`);
  }
};

// Removes the material's stock rows and stock history from one site; other sites keep theirs.
// The shared material itself goes only when no site holds it and nothing was raised against it.
const removeMaterialFromSite = async (material, locationId, user) => runInTransaction(async (session) => {
  const { organizationId } = user;
  const current = await InventoryMaterial.findOne({ _id: material._id, organizationId }).session(session);
  if (!current) fail(404, "Material not found");
  const { location, locationIds } = await loadSite(locationId, user, session);
  const siteFilter = { organizationId, materialId: current._id, locationId: { $in: locationIds } };
  if (!await InventoryItem.exists(siteFilter).session(session)) fail(404, `${current.name} isn't in this inventory`);
  await assertMaterialUnused(current, organizationId, { session, locationIds });

  await InventoryItem.deleteMany(siteFilter, { session });
  await InventoryStockMovement.deleteMany(siteFilter, { session });

  const request = current.deletionRequest?.requestedAt ? current.deletionRequest : null;
  // An older request may have no location; deleting from any site settles it.
  const settledRequest = request && (!request.locationId || includesLocation(locationIds, request.locationId)) ? request : null;

  const heldElsewhere = await InventoryItem.exists({ organizationId, materialId: current._id }).session(session);
  const use = heldElsewhere ? null : await findMaterialUse(current, organizationId, { session });
  if (use && !use.indents.length && !use.orders.length && !use.other) {
    await InventoryMaterial.deleteOne({ _id: current._id, organizationId }, { session });
  } else if (settledRequest) {
    await InventoryMaterial.updateOne({ _id: current._id, organizationId }, { $unset: { deletionRequest: "" } }, { session });
  }
  return { location, settledRequest };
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

// DELETE /inventory/materials/:materialId?locationId= (Founder). Deletes it from that site only.
exports.deleteMaterial = async (req, res) => {
  try {
    await requireFounder(req);
    const material = await loadMaterial(req);
    const { location, settledRequest } = await removeMaterialFromSite(material, req.query?.locationId, req.user);

    if (settledRequest) {
      notifyUsers({
        io: req.app.get("io"),
        organizationId: req.user.organizationId,
        userIds: [settledRequest.requestedBy],
        excludeUserId: req.user.User_id,
        type: "material_delete_approved",
        title: "Material deleted",
        body: `${material.name} was deleted from ${location.name}.`,
        url: materialUrl({ projectId: location.projectId ? String(location.projectId) : null })
      });
    }

    return res.status(200).json({ success: true, message: `${material.name} was deleted from ${location.name}.`, materialId: material._id });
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

    // The site to delete it from. It must hold the material.
    const { location, locationIds } = await loadSite(req.body?.locationId, req.user);
    const inSite = await InventoryItem.exists({
      organizationId: req.user.organizationId,
      locationId: location._id,
      materialId: material._id
    });
    if (!inSite) fail(404, `${material.name} isn't in this inventory`);
    // Tell the Site Engineer now if the Founder couldn't delete it anyway.
    await assertMaterialUnused(material, req.user.organizationId, { locationIds });

    const updated = await InventoryMaterial.findOneAndUpdate(
      {
        _id: material._id,
        organizationId: req.user.organizationId,
        "deletionRequest.requestedAt": { $exists: false }
      },
      { $set: { deletionRequest: { requestedBy: req.user.User_id, reason, requestedAt: new Date(), locationId: location._id } } },
      { new: true }
    );
    if (!updated) fail(409, "A delete request is already waiting for the Founder.");

    const projectId = location.projectId ? String(location.projectId) : null;
    const [organization, requester] = await Promise.all([
      Organization.findById(req.user.organizationId).select("ownerId").lean(),
      User.findOne({ _id: req.user.User_id, organizationId: req.user.organizationId }).select("name").lean()
    ]);
    notifyUsers({
      io: req.app.get("io"),
      organizationId: req.user.organizationId,
      userIds: [organization?.ownerId],
      excludeUserId: req.user.User_id,
      type: "material_delete_requested",
      title: "Material delete requested",
      body: `${requester?.name || "A Site Engineer"} asked to delete ${material.name} from ${location.name}: ${reason}`,
      url: materialUrl({ projectId, materialId: material._id, locationId: location._id, review: true }),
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
      // Older requests may not name a location; then the Founder's current one is used.
      await removeMaterialFromSite(material, request.locationId || req.body?.locationId, req.user);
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
