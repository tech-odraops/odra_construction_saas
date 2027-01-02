const InventoryGoodsReceipt = require("../../models/InventoryGoodsReceipt");
const InventoryPurchaseOrder = require("../../models/InventoryPurchaseOrder");
const Organization = require("../../models/Organization");
const User = require("../../models/user");
const { fail, runInTransaction } = require("../../utils/inventoryWorkflow");
const { notifyUsers, projectUrlForRole } = require("../../services/notification.service");
const {
  emitIndentUpdate,
  handleError,
  idOf,
  removeAttachmentFiles,
  requireFounderToDelete,
  updateIndentProgress
} = require("./shared");
const { loadLinkedIndent, loadPurchaseOrder } = require("./purchaseOrders");

// Applies to everyone, the Founder included.
const assertNoGoodsReceipt = async (purchaseOrder, organizationId, session) => {
  const hasReceipt = await InventoryGoodsReceipt.exists({
    organizationId,
    purchaseOrderId: purchaseOrder._id
  }).session(session);
  if (hasReceipt) fail(409, `${purchaseOrder.poNumber} has a GRN, so it can't be deleted`);
};

// Deletes the PO and gives an open PO's quantity back to its indent.
// A GRN saved at the same moment conflicts on the PO, so one of the two is retried and re-checked.
const removePurchaseOrder = (req, { needsRequest = false } = {}) => runInTransaction(async (session) => {
  const { user } = req;
  const { purchaseOrder, location } = await loadPurchaseOrder(req.params.purchaseOrderId, user, session);
  const request = purchaseOrder.deletionRequest?.requestedAt ? purchaseOrder.deletionRequest : null;
  if (needsRequest && !request) fail(409, "This purchase order has no delete request to review.");
  await assertNoGoodsReceipt(purchaseOrder, user.organizationId, session);

  const indent = await loadLinkedIndent(purchaseOrder, user, session);
  if (indent) {
    indent.purchaseOrderIds = indent.purchaseOrderIds.filter((id) => idOf(id) !== idOf(purchaseOrder._id));
    // Drafts never reserved quantity, and cancelled POs have already released it.
    if (purchaseOrder.status === "open") {
      updateIndentProgress(
        indent,
        purchaseOrder.items.map((line) => ({ materialId: line.materialId, quantity: line.orderedQuantity })),
        { allocated: -1, approved: -1 },
        user.User_id
      );
    }
    await indent.save({ session });
  }
  await InventoryPurchaseOrder.deleteOne({ _id: purchaseOrder._id, organizationId: user.organizationId }, { session });
  return { purchaseOrder, location, indent, request };
});

// With a PO, the link opens it in the project's Deliveries tab; without one, the Material tab.
const notifyAboutDeletion = (req, location, { userIds, type, title, body, purchaseOrderId }) => {
  const projectId = location.projectId ? String(location.projectId) : null;
  return notifyUsers({
    io: req.app.get("io"),
    organizationId: req.user.organizationId,
    userIds,
    excludeUserId: req.user.User_id,
    type,
    title,
    body,
    url: (role) => {
      if (!projectId) return role === "Site Engineer" ? "/site-engineer/projects" : "/founder/project";
      return projectUrlForRole(role, projectId, {
        tab: "Material",
        purchaseOrderId: purchaseOrderId ? String(purchaseOrderId) : undefined
      });
    },
    data: projectId ? { projectId } : {}
  });
};

const finishDeletion = async (req, { purchaseOrder, location, indent, request }) => {
  await removeAttachmentFiles(purchaseOrder.attachments.map((item) => item.key));
  if (indent) emitIndentUpdate(req, location, indent, "purchase_order_deleted");
  if (request) {
    notifyAboutDeletion(req, location, {
      userIds: [request.requestedBy],
      type: "purchase_order_delete_approved",
      title: "Delete request approved",
      body: `${purchaseOrder.poNumber} was deleted from ${location.name}.`
    });
  }
};

// DELETE /inventory/purchase-orders/:purchaseOrderId (Founder). Also settles a waiting request.
exports.deletePurchaseOrder = async (req, res) => {
  try {
    await requireFounderToDelete(req, "purchase orders");
    const result = await removePurchaseOrder(req);
    await finishDeletion(req, result);
    return res.status(200).json({ success: true, message: `${result.purchaseOrder.poNumber} was deleted.` });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /inventory/purchase-orders/:purchaseOrderId/deletion-request (Site Engineer)
exports.requestPurchaseOrderDeletion = async (req, res) => {
  try {
    if (req.user.role !== "Site Engineer") fail(403, "Only Site Engineers send delete requests. Founders can delete the purchase order directly.");
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (!reason) fail(400, "Add a reason for deleting this purchase order");
    if (reason.length > 500) fail(400, "Reason cannot exceed 500 characters");

    const { purchaseOrder, location } = await runInTransaction(async (session) => {
      const loaded = await loadPurchaseOrder(req.params.purchaseOrderId, req.user, session);
      if (loaded.purchaseOrder.deletionRequest?.requestedAt) fail(409, "A delete request is already waiting for the Founder.");
      await assertNoGoodsReceipt(loaded.purchaseOrder, req.user.organizationId, session);
      loaded.purchaseOrder.deletionRequest = { requestedBy: req.user.User_id, reason, requestedAt: new Date() };
      await loaded.purchaseOrder.save({ session });
      return loaded;
    });

    const [organization, requester] = await Promise.all([
      Organization.findById(req.user.organizationId).select("ownerId").lean(),
      User.findOne({ _id: req.user.User_id, organizationId: req.user.organizationId }).select("name").lean()
    ]);
    notifyAboutDeletion(req, location, {
      userIds: [organization?.ownerId],
      type: "purchase_order_delete_requested",
      title: "Purchase order delete requested",
      body: `${requester?.name || "A Site Engineer"} asked to delete ${purchaseOrder.poNumber} from ${location.name}: ${reason}`,
      purchaseOrderId: purchaseOrder._id
    });
    return res.status(200).json({ success: true, message: "Delete request sent to the Founder." });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /inventory/purchase-orders/:purchaseOrderId/deletion-request/approve (Founder)
exports.approvePurchaseOrderDeletion = async (req, res) => {
  try {
    await requireFounderToDelete(req, "purchase orders");
    const result = await removePurchaseOrder(req, { needsRequest: true });
    await finishDeletion(req, result);
    return res.status(200).json({ success: true, message: `Delete request approved. ${result.purchaseOrder.poNumber} was deleted.` });
  } catch (error) {
    return handleError(res, error);
  }
};

// POST /inventory/purchase-orders/:purchaseOrderId/deletion-request/reject (Founder)
exports.rejectPurchaseOrderDeletion = async (req, res) => {
  try {
    await requireFounderToDelete(req, "purchase orders");
    const { purchaseOrder, location, requestedBy } = await runInTransaction(async (session) => {
      const loaded = await loadPurchaseOrder(req.params.purchaseOrderId, req.user, session);
      const request = loaded.purchaseOrder.deletionRequest;
      if (!request?.requestedAt) fail(409, "This purchase order has no delete request to review.");
      const requester = request.requestedBy;
      loaded.purchaseOrder.deletionRequest = undefined;
      await loaded.purchaseOrder.save({ session });
      return { ...loaded, requestedBy: requester };
    });
    notifyAboutDeletion(req, location, {
      userIds: [requestedBy],
      type: "purchase_order_delete_rejected",
      title: "Delete request rejected",
      body: `The Founder kept ${purchaseOrder.poNumber}.`,
      purchaseOrderId: purchaseOrder._id
    });
    return res.status(200).json({ success: true, message: "Delete request rejected." });
  } catch (error) {
    return handleError(res, error);
  }
};
