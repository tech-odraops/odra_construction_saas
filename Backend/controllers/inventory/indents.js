const Organization = require("../../models/Organization");
const InventoryIndent = require("../../models/InventoryIndent");
const InventoryPurchaseOrder = require("../../models/InventoryPurchaseOrder");
const InventoryTransfer = require("../../models/InventoryTransfer");
const {
  assignDocumentNumber,
  fail,
  getAccessibleLocation,
  getLocationScope,
  previewDocumentNumber,
  requireLocation,
  requireProjectMember,
  runInTransaction
} = require("../../utils/inventoryWorkflow");
const {
  applyIndentStatuses,
  formatIndentNumber,
  getIndentPrefix,
  isDateOnly,
  validateIndentRevision
} = require("../../utils/inventoryWorkflowRules");
const {
  accessibleIndent,
  emitIndentUpdate,
  handleError,
  idOf,
  loadMaterialLines,
  notifyIndentAssignee,
  optionalString,
  parseJsonField,
  parseRemovedAttachmentIds,
  removeAttachmentFiles,
  sendError,
  updateIndentProgress,
  uploadAttachments,
  withAttachmentUrls
} = require("./shared");
const { createPurchaseOrderInternal, notifyPurchaseOrderCreated } = require("./purchaseOrders");
const { OPEN_TRANSFER_STATUSES, createTransferInternal, notifyTransferCreated } = require("./transfers");

const INDENT_COUNTER_KEY = "INDENT";
const ORDERED_PO_STATUSES = ["open", "closed"];

const indentNumberFormat = async (organizationId, session) => {
  const organization = await Organization.findOne({ _id: organizationId }).select("name").session(session || null);
  const prefix = getIndentPrefix(organization?.name);
  return (sequence) => formatIndentNumber(prefix, sequence);
};

const parseIndentLines = (items) => {
  const lines = parseJsonField(items, "items");
  if (!Array.isArray(lines)) fail(400, "At least one material is required");
  return lines.map((line) => ({
    materialId: line?.materialId,
    quantity: line?.quantity,
    remarks: optionalString(line?.remarks, "Material remark", { max: 1000 }) || ""
  }));
};

const parseRequiredDate = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (!isDateOnly(value)) fail(400, "Delivery date must be YYYY-MM-DD");
  return value;
};

// Tags shown on cards: "ordered" while an issued PO is linked, "transfer_requested" while a transfer is open.
const loadTags = async (indentIds, organizationId) => {
  const [ordered, transferring] = await Promise.all([
    InventoryPurchaseOrder.distinct("indentId", {
      organizationId,
      indentId: { $in: indentIds },
      status: { $in: ORDERED_PO_STATUSES }
    }),
    InventoryTransfer.distinct("indentId", {
      organizationId,
      indentId: { $in: indentIds },
      status: { $in: OPEN_TRANSFER_STATUSES }
    })
  ]);
  const orderedSet = new Set(ordered.map(String));
  const transferSet = new Set(transferring.map(String));
  return (indentId) => [
    ...(orderedSet.has(String(indentId)) ? ["ordered"] : []),
    ...(transferSet.has(String(indentId)) ? ["transfer_requested"] : [])
  ];
};

const snapshotIndent = (indent) => ({
  items: indent.items.map((item) => ({
    materialId: item.materialId,
    materialName: item.materialName,
    unit: item.unit,
    requestedQuantity: item.requestedQuantity,
    remarks: item.remarks
  })),
  assignedTo: indent.assignedTo,
  requiredDate: indent.requiredDate || null,
  notes: indent.notes,
  attachments: indent.attachments.map((item) => ({ key: item.key, name: item.name }))
});

exports.nextIndentNumber = async (req, res) => {
  try {
    const indentNumber = await previewDocumentNumber({
      organizationId: req.user.organizationId,
      key: INDENT_COUNTER_KEY,
      format: await indentNumberFormat(req.user.organizationId),
      model: InventoryIndent,
      field: "indentNumber"
    });
    return res.status(200).json({ success: true, indentNumber });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.createIndent = async (req, res) => {
  let attachments = [];
  try {
    const rawLines = parseIndentLines(req.body.items);
    const requiredDate = parseRequiredDate(req.body.requiredDate);
    const notes = optionalString(req.body.notes, "Remarks", { max: 5000 }) || "";
    const providedNumber = optionalString(req.body.indentNumber, "Indent ID", { max: 30 });

    // Access is checked before uploading so a rejected request stores nothing.
    const preCheck = await getAccessibleLocation(req.body.locationId, req.user);
    if (preCheck.error) return sendError(res, preCheck.error.status, preCheck.error.message);
    if (preCheck.location.type !== "project_site") return sendError(res, 400, "Indents must be created for a project site");

    attachments = await uploadAttachments(req.files, {
      organizationId: req.user.organizationId,
      kind: "indents",
      userId: req.user.User_id
    });

    const result = await runInTransaction(async (session) => {
      const { location, project } = await requireLocation(req.body.locationId, req.user, { session });
      if (project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
      const lines = await loadMaterialLines(rawLines, req.user.organizationId, { session });
      const assignee = req.body.assignedTo
        ? await requireProjectMember(req.body.assignedTo, project, req.user.organizationId, "Assigned to", { session })
        : { _id: req.user.User_id };
      const indentNumber = await assignDocumentNumber({
        provided: providedNumber,
        organizationId: req.user.organizationId,
        key: INDENT_COUNTER_KEY,
        format: await indentNumberFormat(req.user.organizationId, session),
        model: InventoryIndent,
        field: "indentNumber",
        session
      });
      const indent = new InventoryIndent({
        organizationId: req.user.organizationId,
        indentNumber,
        locationId: location._id,
        requestedBy: req.user.User_id,
        assignedTo: assignee._id,
        items: lines.map((line) => ({
          materialId: line.material._id,
          materialName: line.material.name,
          unit: line.material.unit,
          requestedQuantity: Number(line.quantity),
          remarks: line.remarks
        })),
        requiredDate: requiredDate || undefined,
        notes,
        attachments
      });
      applyIndentStatuses(indent);
      await indent.save({ session });
      return { indent, location };
    });

    emitIndentUpdate(req, result.location, result.indent, "created");
    notifyIndentAssignee(req, result.indent, result.location, "created");
    return res.status(201).json({ success: true, indent: result.indent });
  } catch (error) {
    await removeAttachmentFiles(attachments.map((item) => item.key));
    return handleError(res, error);
  }
};

exports.listIndents = async (req, res) => {
  try {
    const filter = { organizationId: req.user.organizationId, status: { $ne: "deleted" } };
    if (req.query.status) {
      if (!["open", "closed"].includes(req.query.status)) return sendError(res, 400, "Invalid indent status");
      filter.status = req.query.status;
    }
    for (const [field, values] of [
      ["deliveryStatus", ["not_delivered", "partially_delivered", "delivered"]],
      ["fulfilmentStatus", ["not_fulfilled", "partially_fulfilled", "fulfilled"]]
    ]) {
      if (!req.query[field]) continue;
      if (!values.includes(req.query[field])) return sendError(res, 400, `Invalid ${field}`);
      filter[field] = req.query[field];
    }
    if (req.query.locationId) {
      const access = await getAccessibleLocation(req.query.locationId, req.user, { includeInactive: true });
      if (access.error) return sendError(res, access.error.status, access.error.message);
      filter.locationId = access.location._id;
    } else {
      const scope = await getLocationScope(req.user);
      if (scope) filter.locationId = { $in: scope };
    }
    const indents = await InventoryIndent.find(filter)
      .select("-revisions -attachments")
      .populate("locationId", "name type projectId address")
      .populate("requestedBy", "name")
      .populate("assignedTo", "name")
      .sort({ createdAt: -1 });
    const tagsFor = await loadTags(indents.map((indent) => indent._id), req.user.organizationId);
    return res.status(200).json({
      success: true,
      indents: indents.map((indent) => ({ ...indent.toObject(), tags: tagsFor(indent._id) }))
    });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getIndent = async (req, res) => {
  try {
    const { indent } = await accessibleIndent(req.params.indentId, req.user);
    await indent.populate([
      { path: "locationId", select: "name type projectId address" },
      { path: "requestedBy assignedTo closedBy", select: "name" },
      { path: "revisions.revisedBy", select: "name" }
    ]);
    const [purchaseOrders, transfers, tagsFor] = await Promise.all([
      InventoryPurchaseOrder.find({ organizationId: req.user.organizationId, indentId: indent._id })
        .select("poNumber status deliveryStatus vendorStatus vendorSnapshot.name totalAmount deliveryDate createdAt")
        .sort({ createdAt: -1 }),
      InventoryTransfer.find({ organizationId: req.user.organizationId, indentId: indent._id })
        .select("kind status sourceLocationId destinationLocationId items createdAt")
        .populate("sourceLocationId destinationLocationId", "name type")
        .sort({ createdAt: -1 }),
      loadTags([indent._id], req.user.organizationId)
    ]);
    return res.status(200).json({
      success: true,
      indent: {
        ...indent.toObject(),
        attachments: await withAttachmentUrls(indent.attachments),
        tags: tagsFor(indent._id)
      },
      purchaseOrders,
      transfers
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// Edit and create revision: snapshot the current state, then apply the change.
exports.updateIndent = async (req, res) => {
  let added = [];
  let removedKeys = [];
  try {
    const rawLines = req.body.items === undefined ? undefined : parseIndentLines(req.body.items);
    const requiredDate = parseRequiredDate(req.body.requiredDate);
    const notes = optionalString(req.body.notes, "Remarks", { max: 5000 });
    const removeIds = parseRemovedAttachmentIds(req.body.removeAttachmentIds);
    added = await uploadAttachments(req.files, {
      organizationId: req.user.organizationId,
      kind: "indents",
      userId: req.user.User_id
    });

    const result = await runInTransaction(async (session) => {
      const { indent, location, project } = await accessibleIndent(req.params.indentId, req.user, { session });
      if (indent.status !== "open") fail(400, "Only open indents can be edited");
      if (project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
      const previousAssignee = String(indent.assignedTo);
      const snapshot = snapshotIndent(indent);

      if (rawLines) {
        const lines = await loadMaterialLines(rawLines, req.user.organizationId, { session });
        const error = validateIndentRevision(indent.items, lines.map((line) => ({
          materialId: line.material._id,
          quantity: Number(line.quantity)
        })));
        if (error) fail(400, error);
        indent.items = lines.map((line) => {
          const existing = indent.items.find((item) => idOf(item.materialId) === idOf(line.material._id));
          if (existing) {
            existing.requestedQuantity = Number(line.quantity);
            existing.remarks = line.remarks;
            return existing;
          }
          return {
            materialId: line.material._id,
            materialName: line.material.name,
            unit: line.material.unit,
            requestedQuantity: Number(line.quantity),
            remarks: line.remarks
          };
        });
      }
      if (req.body.assignedTo !== undefined) {
        const assignee = await requireProjectMember(req.body.assignedTo, project, req.user.organizationId, "Assigned to", { session });
        indent.assignedTo = assignee._id;
      }
      if (requiredDate !== undefined) indent.requiredDate = requiredDate || undefined;
      if (notes !== undefined) indent.notes = notes;

      const keep = indent.attachments.filter((item) => !removeIds.includes(String(item._id)));
      removedKeys = indent.attachments.filter((item) => removeIds.includes(String(item._id))).map((item) => item.key);
      if (keep.length + added.length > 10) fail(400, "Up to 10 attachments are allowed");
      indent.attachments = [...keep, ...added];

      indent.revisions.push({
        revision: indent.revision,
        snapshot,
        revisedBy: req.user.User_id,
        revisedAt: new Date()
      });
      indent.revision += 1;
      updateIndentProgress(indent, [], {}, req.user.User_id);
      await indent.save({ session });
      return { indent, location, reassigned: previousAssignee !== String(indent.assignedTo) };
    });

    await removeAttachmentFiles(removedKeys);
    emitIndentUpdate(req, result.location, result.indent, "revised");
    if (result.reassigned) notifyIndentAssignee(req, result.indent, result.location, "assigned");
    return res.status(200).json({ success: true, indent: result.indent });
  } catch (error) {
    await removeAttachmentFiles(added.map((item) => item.key));
    return handleError(res, error);
  }
};

// Work already in progress (issued POs, transfers) continues; nothing new can be started.
exports.closeIndent = async (req, res) => {
  try {
    const { indent, location } = await accessibleIndent(req.params.indentId, req.user);
    if (indent.status !== "open") return sendError(res, 400, "Only open indents can be closed");
    indent.status = "closed";
    indent.closeReason = "manual";
    indent.closedBy = req.user.User_id;
    indent.closedAt = new Date();
    await indent.save();
    emitIndentUpdate(req, location, indent, "closed");
    return res.status(200).json({ success: true, indent });
  } catch (error) {
    return handleError(res, error);
  }
};

// Soft delete; linked drafts are removed with it.
exports.deleteIndent = async (req, res) => {
  try {
    const result = await runInTransaction(async (session) => {
      const { indent, location } = await accessibleIndent(req.params.indentId, req.user, { session });
      if (indent.status !== "open") fail(400, "Only open indents can be deleted");
      const [activeOrder, activeTransfer] = await Promise.all([
        InventoryPurchaseOrder.exists({
          organizationId: req.user.organizationId,
          indentId: indent._id,
          status: { $nin: ["draft", "cancelled"] }
        }).session(session),
        InventoryTransfer.exists({
          organizationId: req.user.organizationId,
          indentId: indent._id,
          status: { $nin: ["rejected", "cancelled"] }
        }).session(session)
      ]);
      if (activeOrder || activeTransfer) {
        fail(409, "This indent has purchase orders or transfers in progress and can't be deleted. Close it instead.");
      }
      const drafts = await InventoryPurchaseOrder.find({
        organizationId: req.user.organizationId,
        indentId: indent._id,
        status: "draft"
      }).select("attachments").session(session);
      await InventoryPurchaseOrder.deleteMany({
        organizationId: req.user.organizationId,
        indentId: indent._id,
        status: "draft"
      }, { session });
      indent.purchaseOrderIds = indent.purchaseOrderIds.filter(
        (id) => !drafts.some((draft) => idOf(draft._id) === idOf(id))
      );
      indent.status = "deleted";
      indent.deletedBy = req.user.User_id;
      indent.deletedAt = new Date();
      await indent.save({ session });
      return {
        indent,
        location,
        keys: drafts.flatMap((draft) => draft.attachments.map((item) => item.key))
      };
    });
    await removeAttachmentFiles(result.keys);
    emitIndentUpdate(req, result.location, result.indent, "deleted");
    return res.status(200).json({ success: true });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.fulfillIndent = async (req, res) => {
  try {
    const { method } = req.body;
    if (method === "purchase") {
      const result = await runInTransaction((session) => createPurchaseOrderInternal({
        user: req.user,
        body: { ...req.body },
        indentId: req.params.indentId,
        session
      }));
      emitIndentUpdate(req, result.location, result.indent, "purchase_order_created");
      notifyPurchaseOrderCreated(req, result.location, result.purchaseOrder);
      return res.status(201).json({ success: true, purchaseOrder: result.purchaseOrder });
    }
    if (method !== "transfer") return sendError(res, 400, "method must be purchase or transfer");

    const result = await runInTransaction(async (session) => {
      const { indent, location } = await accessibleIndent(req.params.indentId, req.user, { session });
      return createTransferInternal({
        user: req.user,
        kind: "request",
        sourceLocationId: req.body.sourceLocationId,
        destinationLocationId: location._id,
        indentId: indent._id,
        items: req.body.items,
        notes: req.body.notes,
        session
      });
    });
    emitIndentUpdate(req, result.destinationLocation, result.indent, "transfer_requested");
    notifyTransferCreated(req, result);
    return res.status(201).json({ success: true, transfer: result.transfer });
  } catch (error) {
    return handleError(res, error);
  }
};

