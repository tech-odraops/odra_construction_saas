const mongoose = require("mongoose");
const Project = require("../../models/project");
const InventoryIndent = require("../../models/InventoryIndent");
const InventoryLocation = require("../../models/InventoryLocation");
const InventoryTransfer = require("../../models/InventoryTransfer");
const {
  fail,
  getAccessibleLocation,
  getLocationScope,
  requireLocation,
  runInTransaction,
  stockIn,
  stockOut
} = require("../../utils/inventoryWorkflow");
const {
  EPSILON,
  allocateTransferReceiptCosts,
  isPositiveNumber,
  remainingIndentQuantity
} = require("../../utils/inventoryWorkflowRules");
const {
  accessibleIndent,
  emitIndentUpdate,
  emitStockUpdate,
  handleError,
  idOf,
  loadMaterialLines,
  loadMaterialsById,
  notifyProjectMembers,
  optionalString,
  sendError,
  updateIndentProgress
} = require("./shared");

const OPEN_TRANSFER_STATUSES = ["requested", "approved", "in_transit", "partially_received"];

const findTransferLocation = async (locationId, organizationId, label, session) => {
  if (!mongoose.isValidObjectId(locationId)) fail(400, `A valid ${label} location is required`);
  const location = await InventoryLocation.findOne({
    _id: locationId,
    organizationId,
    isActive: true,
    type: { $in: ["project_site", "warehouse"] }
  }).session(session);
  if (!location) fail(404, `${label[0].toUpperCase()}${label.slice(1)} location not found`);
  return location;
};

const assertLocationsOpen = async (locations, organizationId, session) => {
  const projectIds = locations.filter((location) => location.type === "project_site").map((location) => location.projectId);
  if (!projectIds.length) return;
  const completed = await Project.exists({
    _id: { $in: projectIds },
    organizationId,
    status: "Completed"
  }).session(session);
  if (completed) fail(400, "Inventory is locked for completed projects");
};

// Quantities for an indent-linked transfer: chosen items, or everything not yet allocated or delivered.
const resolveIndentLines = (indent, items) => {
  if (items === undefined || items === null) {
    const lines = indent.items
      .map((item) => ({ item, quantity: remainingIndentQuantity(item) }))
      .filter((line) => line.quantity > EPSILON);
    if (!lines.length) fail(400, "This indent has no quantity left to fulfil");
    return lines;
  }
  if (!Array.isArray(items) || !items.length) fail(400, "At least one material is required");
  const seen = new Set();
  return items.map((line) => {
    const materialId = String(line?.materialId);
    const item = indent.items.find((candidate) => idOf(candidate.materialId) === materialId);
    if (!item || seen.has(materialId) || !isPositiveNumber(line?.quantity)) {
      fail(400, "Each material must be on the indent, unique, and have a positive quantity");
    }
    seen.add(materialId);
    const quantity = Number(line.quantity);
    if (quantity > remainingIndentQuantity(item) + EPSILON) {
      fail(400, `${item.materialName}: quantity exceeds the ${remainingIndentQuantity(item)} ${item.unit} still to fulfil`);
    }
    return { item, quantity };
  });
};

/*
 * Creates a transfer inside the caller's transaction.
 * request: caller needs destination access, starts "requested".
 * order: caller needs source access, starts "approved".
 */
const createTransferInternal = async ({ user, kind, sourceLocationId, destinationLocationId, indentId, items, notes, session }) => {
  if (!["request", "order"].includes(kind)) fail(400, "kind must be request or order");
  if (String(sourceLocationId) === String(destinationLocationId)) {
    fail(400, "Source and destination must be different locations");
  }
  const parsedNotes = optionalString(notes, "Notes", { max: 2000 }) || "";

  let sourceLocation;
  let destinationLocation;
  if (kind === "request") {
    destinationLocation = (await requireLocation(destinationLocationId, user, { session })).location;
    sourceLocation = await findTransferLocation(sourceLocationId, user.organizationId, "source", session);
  } else {
    sourceLocation = (await requireLocation(sourceLocationId, user, { session })).location;
    destinationLocation = await findTransferLocation(destinationLocationId, user.organizationId, "destination", session);
  }
  if ([sourceLocation, destinationLocation].some((location) => location.type === "holder")) {
    fail(400, "Use issue and return to move stock to or from a team member");
  }
  await assertLocationsOpen([sourceLocation, destinationLocation], user.organizationId, session);

  let indent = null;
  let lines;
  if (indentId) {
    indent = (await accessibleIndent(indentId, user, { session })).indent;
    if (indent.status !== "open") fail(400, "Only open indents can be fulfilled");
    if (idOf(indent.locationId) !== idOf(destinationLocation._id)) {
      fail(400, "Transfer destination must match the indent location");
    }
    lines = resolveIndentLines(indent, items).map(({ item, quantity }) => ({
      materialId: item.materialId,
      materialName: item.materialName,
      unit: item.unit,
      quantity
    }));
  } else {
    lines = (await loadMaterialLines(items, user.organizationId, { session })).map((line) => ({
      materialId: line.material._id,
      materialName: line.material.name,
      unit: line.material.unit,
      quantity: Number(line.quantity)
    }));
  }

  const now = new Date();
  const [transfer] = await InventoryTransfer.create([{
    organizationId: user.organizationId,
    kind,
    indentId: indent?._id,
    sourceLocationId: sourceLocation._id,
    destinationLocationId: destinationLocation._id,
    requestedBy: user.User_id,
    status: kind === "order" ? "approved" : "requested",
    approvedBy: kind === "order" ? user.User_id : undefined,
    approvedAt: kind === "order" ? now : undefined,
    items: lines.map((line) => ({
      materialId: line.materialId,
      materialName: line.materialName,
      unit: line.unit,
      requestedQuantity: line.quantity
    })),
    notes: parsedNotes
  }], { session });

  if (indent) {
    indent.transferIds.push(transfer._id);
    updateIndentProgress(indent, lines, kind === "order" ? { allocated: 1, approved: 1 } : { allocated: 1 }, user.User_id);
    await indent.save({ session });
  }
  return { transfer, indent, sourceLocation, destinationLocation };
};

const loadTransfer = async (transferId, user, session) => {
  if (!mongoose.isValidObjectId(transferId)) fail(400, "Invalid transfer ID");
  const transfer = await InventoryTransfer.findOne({
    _id: transferId,
    organizationId: user.organizationId
  }).session(session || null);
  if (!transfer) fail(404, "Transfer not found");
  return transfer;
};

// The transfer was already authorised; the indent moves with it even if this side can't open the indent.
const loadTransferIndent = (transfer, user, session) => {
  if (!transfer.indentId) return null;
  return InventoryIndent.findOne({
    _id: transfer.indentId,
    organizationId: user.organizationId,
    status: { $ne: "deleted" }
  }).session(session);
};

const transferLines = (transfer) =>
  transfer.items.map((item) => ({ materialId: item.materialId, quantity: item.requestedQuantity }));

// Site and people names for the transfer screen. Call it last: it replaces the ids on the document.
const populateTransfer = (transfer) => transfer.populate([
  { path: "sourceLocationId", select: "name type projectId" },
  { path: "destinationLocationId", select: "name type projectId" },
  { path: "requestedBy approvedBy rejectedBy cancelledBy dispatchedBy receivedBy", select: "name" },
  { path: "indentId", select: "indentNumber status" }
]);

const emitTransferIndent = async (req, transfer, indent, action) => {
  if (!indent) return;
  const destination = await InventoryLocation.findOne({
    _id: transfer.destinationLocationId,
    organizationId: req.user.organizationId
  });
  if (destination) emitIndentUpdate(req, destination, indent, action);
};

const describeTransfer = (transfer) => {
  const [first, ...rest] = transfer.items;
  const more = rest.length ? ` and ${rest.length} more` : "";
  return `${first.requestedQuantity} ${first.unit} of ${first.materialName}${more}`;
};

// Tells the members of one side's project. `location` needs projectId; warehouses have no members.
const notifyTransferSide = (req, transfer, location, title, body) =>
  notifyProjectMembers(req, location, {
    type: "inventory",
    title,
    body,
    data: { transferId: String(transfer._id) }
  });

// `result` is what createTransferInternal returns.
const notifyTransferCreated = (req, { transfer, sourceLocation, destinationLocation }) => {
  if (transfer.kind === "order") {
    return notifyTransferSide(req, transfer, destinationLocation, "Stock transfer created",
      `${sourceLocation.name} will send ${describeTransfer(transfer)} to ${destinationLocation.name}`);
  }
  return notifyTransferSide(req, transfer, sourceLocation, "Stock requested from your site",
    `${destinationLocation.name} asked ${sourceLocation.name} for ${describeTransfer(transfer)}`);
};

exports.notifyTransferCreated = notifyTransferCreated;
exports.createTransferInternal = createTransferInternal;
exports.OPEN_TRANSFER_STATUSES = OPEN_TRANSFER_STATUSES;

exports.createTransfer = async (req, res) => {
  try {
    const result = await runInTransaction((session) => createTransferInternal({
      user: req.user,
      kind: req.body.kind || "request",
      sourceLocationId: req.body.sourceLocationId,
      destinationLocationId: req.body.destinationLocationId,
      indentId: req.body.indentId,
      items: req.body.items,
      notes: req.body.notes,
      session
    }));
    if (result.indent) {
      emitIndentUpdate(req, result.destinationLocation, result.indent, result.transfer.kind === "order" ? "transfer_ordered" : "transfer_requested");
    }
    notifyTransferCreated(req, result);
    return res.status(201).json({ success: true, transfer: result.transfer });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.listTransfers = async (req, res) => {
  try {
    const filter = { organizationId: req.user.organizationId };
    if (req.query.status) {
      const statuses = String(req.query.status).split(",");
      if (!statuses.every((status) => InventoryTransfer.STATUSES.includes(status))) {
        return sendError(res, 400, "Invalid transfer status");
      }
      filter.status = { $in: statuses };
    }
    if (req.query.kind) {
      if (!["request", "order"].includes(req.query.kind)) return sendError(res, 400, "kind must be request or order");
      filter.kind = req.query.kind;
    }
    if (req.query.indentId) {
      if (!mongoose.isValidObjectId(req.query.indentId)) return sendError(res, 400, "Invalid indent ID");
      filter.indentId = req.query.indentId;
    }

    let locationId = null;
    if (req.query.locationId) {
      const access = await getAccessibleLocation(req.query.locationId, req.user, { includeInactive: true });
      if (access.error) return sendError(res, access.error.status, access.error.message);
      locationId = access.location._id;
      filter.$or = [{ sourceLocationId: locationId }, { destinationLocationId: locationId }];
    } else {
      const scope = await getLocationScope(req.user);
      if (scope) filter.$or = [{ sourceLocationId: { $in: scope } }, { destinationLocationId: { $in: scope } }];
    }

    const transfers = await InventoryTransfer.find(filter)
      .populate("sourceLocationId", "name type projectId")
      .populate("destinationLocationId", "name type projectId")
      .populate("requestedBy", "name")
      .populate("indentId", "indentNumber")
      .sort({ createdAt: -1 });

    // Requests: incoming = asked of this location (it is the source). Orders: incoming = stock coming to it.
    const result = transfers.map((transfer) => {
      let direction = null;
      if (locationId) {
        const isSource = idOf(transfer.sourceLocationId) === String(locationId);
        direction = transfer.kind === "request"
          ? (isSource ? "incoming" : "outgoing")
          : (isSource ? "outgoing" : "incoming");
      }
      return { ...transfer.toObject(), direction };
    });
    const directionFilter = req.query.direction;
    const filtered = directionFilter ? result.filter((transfer) => transfer.direction === directionFilter) : result;
    return res.status(200).json({ success: true, transfers: filtered });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getTransfer = async (req, res) => {
  try {
    const transfer = await loadTransfer(req.params.transferId, req.user);
    const [sourceAccess, destinationAccess] = await Promise.all([
      getAccessibleLocation(transfer.sourceLocationId, req.user, { includeInactive: true }),
      getAccessibleLocation(transfer.destinationLocationId, req.user, { includeInactive: true })
    ]);
    if (sourceAccess.error && destinationAccess.error) {
      return sendError(res, 403, "You are not authorized to access this transfer");
    }
    await populateTransfer(transfer);
    return res.status(200).json({
      success: true,
      transfer,
      permissions: { source: !sourceAccess.error, destination: !destinationAccess.error }
    });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.approveTransfer = async (req, res) => {
  try {
    const { transfer, indent } = await runInTransaction(async (session) => {
      const current = await loadTransfer(req.params.transferId, req.user, session);
      const source = await requireLocation(current.sourceLocationId, req.user, { session, includeInactive: true });
      if (source.project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
      if (current.status !== "requested") fail(400, "Only requested transfers can be approved");
      current.status = "approved";
      current.approvedBy = req.user.User_id;
      current.approvedAt = new Date();
      await current.save({ session });
      const linkedIndent = await loadTransferIndent(current, req.user, session);
      if (linkedIndent) {
        updateIndentProgress(linkedIndent, transferLines(current), { approved: 1 }, req.user.User_id);
        await linkedIndent.save({ session });
      }
      return { transfer: current, indent: linkedIndent };
    });
    await emitTransferIndent(req, transfer, indent, "transfer_approved");
    await populateTransfer(transfer);
    notifyTransferSide(req, transfer, transfer.destinationLocationId, "Transfer request approved",
      `${transfer.sourceLocationId.name} approved ${describeTransfer(transfer)} for ${transfer.destinationLocationId.name}`);
    return res.status(200).json({ success: true, transfer });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.rejectTransfer = async (req, res) => {
  try {
    const { transfer, indent } = await runInTransaction(async (session) => {
      const current = await loadTransfer(req.params.transferId, req.user, session);
      await requireLocation(current.sourceLocationId, req.user, { session, includeInactive: true });
      if (current.status !== "requested") fail(400, "Only requested transfers can be rejected");
      current.status = "rejected";
      current.rejectedBy = req.user.User_id;
      current.rejectedAt = new Date();
      await current.save({ session });
      const linkedIndent = await loadTransferIndent(current, req.user, session);
      if (linkedIndent) {
        updateIndentProgress(linkedIndent, transferLines(current), { allocated: -1 }, req.user.User_id);
        await linkedIndent.save({ session });
      }
      return { transfer: current, indent: linkedIndent };
    });
    await emitTransferIndent(req, transfer, indent, "transfer_rejected");
    await populateTransfer(transfer);
    notifyTransferSide(req, transfer, transfer.destinationLocationId, "Transfer request rejected",
      `${transfer.sourceLocationId.name} rejected ${describeTransfer(transfer)} for ${transfer.destinationLocationId.name}`);
    return res.status(200).json({ success: true, transfer });
  } catch (error) {
    return handleError(res, error);
  }
};

// Either side may cancel, but only before anything was dispatched.
exports.cancelTransfer = async (req, res) => {
  try {
    const { transfer, indent, canOpenSource, canOpenDestination } = await runInTransaction(async (session) => {
      const current = await loadTransfer(req.params.transferId, req.user, session);
      const [sourceAccess, destinationAccess] = await Promise.all([
        getAccessibleLocation(current.sourceLocationId, req.user, { session, includeInactive: true }),
        getAccessibleLocation(current.destinationLocationId, req.user, { session, includeInactive: true })
      ]);
      if (sourceAccess.error && destinationAccess.error) fail(403, "You are not authorized to cancel this transfer");
      if (!["requested", "approved"].includes(current.status) || current.items.some((item) => item.dispatchedQuantity > 0)) {
        fail(400, "Only transfers that have not been dispatched can be cancelled");
      }
      const wasApproved = current.status === "approved";
      current.status = "cancelled";
      current.cancelledBy = req.user.User_id;
      current.cancelledAt = new Date();
      await current.save({ session });
      const linkedIndent = await loadTransferIndent(current, req.user, session);
      if (linkedIndent) {
        updateIndentProgress(
          linkedIndent,
          transferLines(current),
          wasApproved ? { allocated: -1, approved: -1 } : { allocated: -1 },
          req.user.User_id
        );
        await linkedIndent.save({ session });
      }
      return {
        transfer: current,
        indent: linkedIndent,
        canOpenSource: !sourceAccess.error,
        canOpenDestination: !destinationAccess.error
      };
    });
    await emitTransferIndent(req, transfer, indent, "transfer_cancelled");
    await populateTransfer(transfer);
    // Only the side that did not cancel needs to know; someone with both sites tells both.
    const cancelledBody = `${describeTransfer(transfer)} from ${transfer.sourceLocationId.name} to ${transfer.destinationLocationId.name}`;
    if (canOpenDestination) notifyTransferSide(req, transfer, transfer.sourceLocationId, "Stock transfer cancelled", cancelledBody);
    if (canOpenSource) notifyTransferSide(req, transfer, transfer.destinationLocationId, "Stock transfer cancelled", cancelledBody);
    return res.status(200).json({ success: true, transfer });
  } catch (error) {
    return handleError(res, error);
  }
};

const resolveDispatchLines = (transfer, lines) => {
  if (!Array.isArray(lines) || lines.length === 0) {
    const all = transfer.items
      .map((item) => ({ materialId: item.materialId, quantity: item.requestedQuantity - item.dispatchedQuantity }))
      .filter((item) => item.quantity > EPSILON);
    if (!all.length) fail(400, "No transfer quantities remain to dispatch");
    return all;
  }
  const seen = new Set();
  return lines.map((line) => {
    const materialId = String(line?.materialId);
    const item = transfer.items.find((candidate) => idOf(candidate.materialId) === materialId);
    if (!item || seen.has(materialId) || !isPositiveNumber(line?.quantity)) {
      fail(400, "Each material must be on the transfer, unique, and have a positive quantity");
    }
    seen.add(materialId);
    if (Number(line.quantity) > item.requestedQuantity - item.dispatchedQuantity + EPSILON) {
      fail(400, "Dispatched quantity exceeds the pending transfer quantity");
    }
    return { materialId: item.materialId, quantity: Number(line.quantity) };
  });
};

const resolveReceiptLines = (transfer, lines) => {
  if (!Array.isArray(lines) || lines.length === 0) {
    const all = transfer.items
      .map((item) => ({ materialId: item.materialId, quantity: item.dispatchedQuantity - item.receivedQuantity }))
      .filter((item) => item.quantity > EPSILON);
    if (!all.length) fail(400, "Nothing is waiting to be received");
    return all;
  }
  const seen = new Set();
  return lines.map((line) => {
    const materialId = String(line?.materialId);
    const item = transfer.items.find((candidate) => idOf(candidate.materialId) === materialId);
    if (!item || seen.has(materialId) || !isPositiveNumber(line?.quantity)) {
      fail(400, "Each material must be on the transfer, unique, and have a positive quantity");
    }
    seen.add(materialId);
    if (Number(line.quantity) > item.dispatchedQuantity - item.receivedQuantity + EPSILON) {
      fail(400, "Received quantity exceeds the dispatched quantity");
    }
    return { materialId: item.materialId, quantity: Number(line.quantity) };
  });
};

exports.dispatchTransfer = async (req, res) => {
  try {
    const result = await runInTransaction(async (session) => {
      const transfer = await loadTransfer(req.params.transferId, req.user, session);
      const source = await requireLocation(transfer.sourceLocationId, req.user, { session, includeInactive: true });
      if (source.project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
      if (!["approved", "in_transit", "partially_received"].includes(transfer.status)) {
        fail(400, "Only approved transfers can be dispatched");
      }
      const lines = resolveDispatchLines(transfer, req.body.items);
      const materials = await loadMaterialsById(lines.map((line) => line.materialId), req.user.organizationId, session);
      const rows = [];
      const dispatchItems = [];
      for (const line of lines) {
        const material = materials.get(idOf(line.materialId));
        if (!material) fail(409, "A transfer material no longer exists");
        const out = await stockOut({
          location: source.location,
          material,
          quantity: line.quantity,
          type: "transfer_out",
          sourceType: "transfer",
          sourceId: transfer._id,
          counterpartyLocationId: transfer.destinationLocationId,
          userId: req.user.User_id,
          session
        });
        rows.push(out.row);
        const item = transfer.items.find((candidate) => idOf(candidate.materialId) === idOf(line.materialId));
        const totalDispatched = item.dispatchedQuantity + line.quantity;
        item.unitCost = (item.dispatchedQuantity * item.unitCost + line.quantity * out.unitCost) / totalDispatched;
        item.dispatchedQuantity = totalDispatched;
        dispatchItems.push({ materialId: line.materialId, quantity: line.quantity, unitCost: out.unitCost });
      }
      transfer.dispatches.push({ dispatchedBy: req.user.User_id, items: dispatchItems });
      transfer.dispatchedBy = req.user.User_id;
      transfer.status = transfer.items.some((item) => item.receivedQuantity > 0) ? "partially_received" : "in_transit";
      await transfer.save({ session });
      return { transfer, location: source.location, rows };
    });
    emitStockUpdate(req, result.location, result.rows);
    await populateTransfer(result.transfer);
    notifyTransferSide(req, result.transfer, result.transfer.destinationLocationId, "Stock dispatched to your site",
      `${result.transfer.sourceLocationId.name} sent stock to ${result.transfer.destinationLocationId.name}: ${describeTransfer(result.transfer)} requested`);
    return res.status(200).json({ success: true, transfer: result.transfer });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.receiveTransfer = async (req, res) => {
  try {
    const notes = optionalString(req.body.notes, "Notes", { max: 2000 }) || "";
    const result = await runInTransaction(async (session) => {
      const transfer = await loadTransfer(req.params.transferId, req.user, session);
      const destination = await requireLocation(transfer.destinationLocationId, req.user, { session, includeInactive: true });
      if (destination.project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
      if (!["in_transit", "partially_received"].includes(transfer.status)) {
        fail(400, "Only dispatched transfers can be received");
      }
      const allocated = allocateTransferReceiptCosts(transfer, resolveReceiptLines(transfer, req.body.items));
      if (allocated.error) fail(400, allocated.error);
      const materials = await loadMaterialsById(allocated.map((line) => line.materialId), req.user.organizationId, session);
      const rows = [];
      for (const line of allocated) {
        const material = materials.get(idOf(line.materialId));
        if (!material) fail(409, "A transfer material no longer exists");
        rows.push(await stockIn({
          location: destination.location,
          material,
          quantity: line.quantity,
          unitCost: line.unitCost,
          type: "transfer_in",
          sourceType: "transfer",
          sourceId: transfer._id,
          counterpartyLocationId: transfer.sourceLocationId,
          userId: req.user.User_id,
          session
        }));
        const item = transfer.items.find((candidate) => idOf(candidate.materialId) === idOf(line.materialId));
        item.receivedQuantity += line.quantity;
        for (const allocation of line.allocations) {
          transfer.dispatches[allocation.dispatchIndex].items[allocation.itemIndex].receivedQuantity += allocation.quantity;
        }
      }
      transfer.receipts.push({
        receivedBy: req.user.User_id,
        items: allocated.map((line, index) => ({
          materialId: line.materialId,
          inventoryItemId: rows[index]._id,
          quantity: line.quantity,
          unitCost: line.unitCost
        })),
        notes
      });
      transfer.receivedBy = req.user.User_id;
      const fullyReceived = transfer.items.every((item) => item.receivedQuantity >= item.requestedQuantity - EPSILON);
      transfer.status = fullyReceived ? "received" : "partially_received";
      await transfer.save({ session });

      const indent = await loadTransferIndent(transfer, req.user, session);
      if (indent) {
        updateIndentProgress(indent, allocated, { delivered: 1, allocated: -1, approved: -1 }, req.user.User_id);
        await indent.save({ session });
      }
      return { transfer, location: destination.location, rows, indent };
    });
    if (result.indent) emitIndentUpdate(req, result.location, result.indent, "transfer_received");
    emitStockUpdate(req, result.location, result.rows, { added: true });
    await populateTransfer(result.transfer);
    notifyTransferSide(req, result.transfer, result.transfer.sourceLocationId, "Transferred stock received",
      `${result.transfer.destinationLocationId.name} received stock from ${result.transfer.sourceLocationId.name}: ${describeTransfer(result.transfer)} requested`);
    return res.status(200).json({ success: true, transfer: result.transfer });
  } catch (error) {
    return handleError(res, error);
  }
};
