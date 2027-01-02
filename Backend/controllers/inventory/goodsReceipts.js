const mongoose = require("mongoose");
const InventoryGoodsReceipt = require("../../models/InventoryGoodsReceipt");
const InventoryIndent = require("../../models/InventoryIndent");
const InventoryPurchaseOrder = require("../../models/InventoryPurchaseOrder");
const {
  fail,
  generateDocumentNumber,
  getAccessibleLocation,
  getLocationScope,
  nextCounterValue,
  previewDocumentNumber,
  requireProjectMember,
  runInTransaction,
  stockIn,
  stockOut
} = require("../../utils/inventoryWorkflow");
const {
  EPSILON,
  formatGrnNumber,
  formatPaymentNumber,
  isDateOnly,
  isPositiveNumber,
  purchaseOrderDeliveryStatus,
  purchaseOrderUnitCost
} = require("../../utils/inventoryWorkflowRules");
const {
  emitIndentUpdate,
  emitStockUpdate,
  notifyProjectMembers,
  handleError,
  idOf,
  loadMaterialsById,
  optionalNumber,
  optionalString,
  parseJsonField,
  parseRemovedAttachmentIds,
  removeAttachmentFiles,
  sendError,
  updateIndentProgress,
  uploadAttachments,
  withAttachmentUrls
} = require("./shared");

const HEADER_FIELDS = [
  "invoiceNumber", "invoiceDate", "deliveryChallanNumber", "totalInvoiceAmount",
  "receivedBy", "receivedDate", "notes"
];

// Rupee amounts are compared in paise so float sums don't drift.
const toPaise = (value) => Math.round(Number(value || 0) * 100);
const advancesInPaise = (receipt) => (receipt.advances || []).reduce((total, advance) => total + toPaise(advance.amount), 0);

const parseQuantityLines = (items, field) => {
  const lines = parseJsonField(items, "items");
  if (!Array.isArray(lines) || !lines.length) fail(400, "At least one material quantity is required");
  const seen = new Set();
  return lines.map((line) => {
    const materialId = String(line?.materialId);
    const quantity = line?.[field] ?? line?.quantity;
    if (!mongoose.isValidObjectId(line?.materialId) || seen.has(materialId) || !isPositiveNumber(quantity)) {
      fail(400, "Each material must be valid, unique, and have a positive quantity");
    }
    seen.add(materialId);
    return { materialId, quantity: Number(quantity) };
  });
};

const parseDateField = (value, label) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (!isDateOnly(value)) fail(400, `${label} must be YYYY-MM-DD`);
  return value;
};

// Header fields shared by create and edit.
const applyHeader = async ({ receipt, body, project, user, session }) => {
  for (const [field, label] of [
    ["invoiceNumber", "Invoice number"],
    ["deliveryChallanNumber", "Delivery challan number"],
    ["notes", "Notes"]
  ]) {
    const value = optionalString(body[field], label, { max: field === "notes" ? 5000 : 100 });
    if (value !== undefined) receipt[field] = value;
  }
  const invoiceDate = parseDateField(body.invoiceDate, "Invoice date");
  if (invoiceDate !== undefined) receipt.invoiceDate = invoiceDate || undefined;
  const receivedDate = parseDateField(body.receivedDate, "Received date");
  if (receivedDate === null) fail(400, "Received date is required");
  if (receivedDate !== undefined) receipt.receivedDate = receivedDate;
  const totalInvoiceAmount = optionalNumber(body.totalInvoiceAmount, "Total invoice amount");
  if (totalInvoiceAmount !== undefined) receipt.totalInvoiceAmount = totalInvoiceAmount;
  if (body.receivedBy !== undefined && body.receivedBy !== "" && body.receivedBy !== null) {
    const member = await requireProjectMember(body.receivedBy, project, user.organizationId, "Received by", { session });
    receipt.receivedBy = member._id;
  }
};

const loadOpenPurchaseOrder = async (purchaseOrderId, user, session) => {
  if (!mongoose.isValidObjectId(purchaseOrderId)) fail(400, "A valid purchase order is required");
  const purchaseOrder = await InventoryPurchaseOrder.findOne({
    _id: purchaseOrderId,
    organizationId: user.organizationId
  }).session(session);
  if (!purchaseOrder) fail(404, "Purchase order not found");
  const access = await getAccessibleLocation(purchaseOrder.locationId, user, { session, includeInactive: true });
  if (access.error) fail(access.error.status, access.error.message);
  if (purchaseOrder.status !== "open") fail(400, "GRNs can only be created against an open purchase order");
  if (access.project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
  return { purchaseOrder, location: access.location, project: access.project };
};

const loadReceipt = async (receiptId, user, session) => {
  if (!mongoose.isValidObjectId(receiptId)) fail(400, "Invalid goods receipt ID");
  const receipt = await InventoryGoodsReceipt.findOne({
    _id: receiptId,
    organizationId: user.organizationId
  }).session(session || null);
  if (!receipt) fail(404, "Goods receipt not found");
  const access = await getAccessibleLocation(receipt.locationId, user, { session, includeInactive: true });
  if (access.error) fail(access.error.status, access.error.message);
  return { receipt, location: access.location, project: access.project };
};

const loadIndent = (indentId, organizationId, session) => (
  indentId
    ? InventoryIndent.findOne({ _id: indentId, organizationId, status: { $ne: "deleted" } }).session(session)
    : null
);

// Preview of the next GRN number; the final one is assigned on save.
exports.nextGoodsReceiptNumber = async (req, res) => {
  try {
    const grnNumber = await previewDocumentNumber({
      organizationId: req.user.organizationId,
      key: "GRN",
      format: formatGrnNumber,
      model: InventoryGoodsReceipt,
      field: "grnNumber"
    });
    return res.status(200).json({ success: true, grnNumber });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.createGoodsReceipt = async (req, res) => {
  let attachments = [];
  try {
    const lines = parseQuantityLines(req.body.items, "receivedQuantity");
    if (!isDateOnly(req.body.receivedDate)) return sendError(res, 400, "Received date must be YYYY-MM-DD");
    attachments = await uploadAttachments(req.files, {
      organizationId: req.user.organizationId,
      kind: "goods-receipts",
      userId: req.user.User_id
    });

    // Runs as one transaction: two quick submits conflict on the PO and the second re-checks the quantities.
    const result = await runInTransaction(async (session) => {
      const { purchaseOrder, location, project } = await loadOpenPurchaseOrder(req.body.purchaseOrderId, req.user, session);
      const receiptId = new mongoose.Types.ObjectId();
      const receiptItems = lines.map((line) => {
        const orderLine = purchaseOrder.items.find((item) => idOf(item.materialId) === line.materialId);
        if (!orderLine) fail(400, "Every received material must be on the purchase order");
        const pending = orderLine.orderedQuantity - orderLine.receivedQuantity;
        if (line.quantity > pending + EPSILON) {
          fail(409, `${orderLine.materialName}: only ${Math.max(0, pending)} ${orderLine.unit} is still to be received`);
        }
        return {
          orderLine,
          materialId: orderLine.materialId,
          materialName: orderLine.materialName,
          unit: orderLine.unit,
          receivedQuantity: line.quantity,
          unitCost: purchaseOrderUnitCost(orderLine)
        };
      });

      const materials = await loadMaterialsById(receiptItems.map((item) => item.materialId), req.user.organizationId, session);
      const rows = [];
      for (const item of receiptItems) {
        const material = materials.get(idOf(item.materialId));
        if (!material) fail(409, "A purchase order material no longer exists");
        rows.push(await stockIn({
          location,
          material,
          quantity: item.receivedQuantity,
          unitCost: item.unitCost,
          type: "grn_in",
          sourceType: "goods_receipt",
          sourceId: receiptId,
          comment: `PO ${purchaseOrder.poNumber}`,
          userId: req.user.User_id,
          session
        }));
        item.orderLine.receivedQuantity += item.receivedQuantity;
      }

      purchaseOrder.deliveryStatus = purchaseOrderDeliveryStatus(purchaseOrder);
      if (purchaseOrder.deliveryStatus === "delivered") {
        purchaseOrder.status = "closed";
        purchaseOrder.closeReason = "auto";
        purchaseOrder.closedAt = new Date();
        purchaseOrder.closedBy = req.user.User_id;
      }
      // A PO with a GRN can't be deleted, so a waiting delete request no longer applies.
      purchaseOrder.deletionRequest = undefined;
      await purchaseOrder.save({ session });

      const receipt = new InventoryGoodsReceipt({
        _id: receiptId,
        organizationId: req.user.organizationId,
        grnNumber: await generateDocumentNumber({
          organizationId: req.user.organizationId,
          key: "GRN",
          format: formatGrnNumber,
          model: InventoryGoodsReceipt,
          field: "grnNumber",
          session
        }),
        purchaseOrderId: purchaseOrder._id,
        locationId: location._id,
        vendorId: purchaseOrder.vendorId,
        vendorSnapshot: purchaseOrder.vendorSnapshot,
        receivedBy: req.user.User_id,
        createdBy: req.user.User_id,
        receivedDate: req.body.receivedDate,
        attachments,
        items: receiptItems.map(({ orderLine, ...item }) => item)
      });
      await applyHeader({ receipt, body: req.body, project, user: req.user, session });
      await receipt.save({ session });

      const indent = await loadIndent(purchaseOrder.indentId, req.user.organizationId, session);
      if (indent) {
        updateIndentProgress(
          indent,
          receiptItems.map((item) => ({ materialId: item.materialId, quantity: item.receivedQuantity })),
          { delivered: 1, allocated: -1, approved: -1 },
          req.user.User_id
        );
        await indent.save({ session });
      }
      return { receipt, purchaseOrder, location, rows, indent };
    });

    if (result.indent) emitIndentUpdate(req, result.location, result.indent, "goods_received");
    emitStockUpdate(req, result.location, result.rows, { added: true });
    notifyProjectMembers(req, result.location, {
      type: "goods_receipt_created",
      title: "Goods received",
      body: `${result.receipt.grnNumber || "GRN"} against ${result.purchaseOrder.poNumber} at ${result.location?.name || "project site"}`,
      data: { goodsReceiptId: String(result.receipt._id), purchaseOrderId: String(result.purchaseOrder._id) }
    });
    return res.status(201).json({ success: true, receipt: result.receipt, purchaseOrder: result.purchaseOrder });
  } catch (error) {
    await removeAttachmentFiles(attachments.map((item) => item.key));
    return handleError(res, error);
  }
};

exports.listGoodsReceipts = async (req, res) => {
  try {
    const filter = { organizationId: req.user.organizationId };
    if (req.query.purchaseOrderId) {
      if (!mongoose.isValidObjectId(req.query.purchaseOrderId)) return sendError(res, 400, "Invalid purchase order ID");
      filter.purchaseOrderId = req.query.purchaseOrderId;
    }
    if (req.query.locationId) {
      const access = await getAccessibleLocation(req.query.locationId, req.user, { includeInactive: true });
      if (access.error) return sendError(res, access.error.status, access.error.message);
      filter.locationId = access.location._id;
    } else {
      const scope = await getLocationScope(req.user);
      if (scope) filter.locationId = { $in: scope };
    }
    const receipts = await InventoryGoodsReceipt.find(filter)
      .select("-attachments -returns -advances")
      .populate("purchaseOrderId", "poNumber status deliveryStatus vendorStatus deliveryDate totalAmount")
      .populate("locationId", "name type projectId")
      .populate("receivedBy createdBy", "name")
      .sort({ createdAt: -1 });
    return res.status(200).json({ success: true, receipts });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getGoodsReceipt = async (req, res) => {
  try {
    const { receipt } = await loadReceipt(req.params.receiptId, req.user);
    await receipt.populate([
      {
        path: "purchaseOrderId",
        select: "poNumber status deliveryStatus vendorStatus paymentStatus deliveryDate totalAmount vendorSnapshot indentId"
      },
      { path: "locationId", select: "name type projectId address", populate: { path: "projectId", select: "title" } },
      { path: "receivedBy createdBy returns.returnedBy advances.paidBy advances.recordedBy", select: "name" }
    ]);
    const plain = receipt.toObject();
    const advances = await Promise.all((plain.advances || []).map(async (advance) => ({
      ...advance,
      // Older paid amounts were saved as PAY000001.
      paymentNumber: (advance.paymentNumber || "").replace(/^PAY/, "PAM"),
      attachments: await withAttachmentUrls(advance.attachments)
    })));
    return res.status(200).json({
      success: true,
      receipt: { ...plain, attachments: await withAttachmentUrls(receipt.attachments), advances }
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// Header fields only; wrong quantities are fixed with Return Material.
exports.updateGoodsReceipt = async (req, res) => {
  let added = [];
  let removedKeys = [];
  try {
    if (req.body.items !== undefined) {
      return sendError(res, 400, "Received quantities can't be edited; use Return Material instead");
    }
    const removeIds = parseRemovedAttachmentIds(req.body.removeAttachmentIds);
    added = await uploadAttachments(req.files, {
      organizationId: req.user.organizationId,
      kind: "goods-receipts",
      userId: req.user.User_id
    });
    const receipt = await runInTransaction(async (session) => {
      const { receipt: current, project } = await loadReceipt(req.params.receiptId, req.user, session);
      const body = Object.fromEntries(HEADER_FIELDS.filter((field) => req.body[field] !== undefined).map((field) => [field, req.body[field]]));
      await applyHeader({ receipt: current, body, project, user: req.user, session });
      if (body.totalInvoiceAmount !== undefined && current.totalInvoiceAmount > 0 &&
        toPaise(current.totalInvoiceAmount) < advancesInPaise(current)) {
        fail(400, `Total invoice amount can't be less than the ${advancesInPaise(current) / 100} already paid`);
      }
      const keep = current.attachments.filter((item) => !removeIds.includes(String(item._id)));
      removedKeys = current.attachments.filter((item) => removeIds.includes(String(item._id))).map((item) => item.key);
      if (keep.length + added.length > 10) fail(400, "Up to 10 attachments are allowed");
      current.attachments = [...keep, ...added];
      await current.save({ session });
      return current;
    });
    await removeAttachmentFiles(removedKeys);
    return res.status(200).json({ success: true, receipt });
  } catch (error) {
    await removeAttachmentFiles(added.map((item) => item.key));
    return handleError(res, error);
  }
};

// Records an advance or a paid amount. Together they can't exceed the GRN's invoice amount; an empty or zero one is no limit.
exports.addGoodsReceiptAdvance = async (req, res) => {
  let attachments = [];
  try {
    const { mode, paidOn, kind = "advance", paidByType = "member" } = req.body;
    if (!InventoryGoodsReceipt.PAYMENT_KINDS.includes(kind)) fail(400, "Select a valid payment type");
    if (!InventoryGoodsReceipt.PAID_BY_TYPES.includes(paidByType)) fail(400, "Select who paid");
    const amount = optionalNumber(req.body.amount, "Paid amount", { allowNull: false });
    if (amount === undefined || toPaise(amount) <= 0) fail(400, "Paid amount must be greater than zero");
    if (Math.abs(amount * 100 - toPaise(amount)) > 1e-4) fail(400, "Paid amount can have at most 2 decimal places");
    if (!InventoryGoodsReceipt.PAYMENT_MODES.includes(mode)) fail(400, "Select a valid mode of payment");
    if (!isDateOnly(paidOn)) fail(400, "Paid on must be YYYY-MM-DD");
    // One day of slack, because the user's date can be ahead of UTC.
    if (new Date(paidOn).getTime() > Date.now() + 24 * 60 * 60 * 1000) fail(400, "Paid on can't be in the future");
    const transactionId = optionalString(req.body.transactionId, "Transaction ID", { max: 100 }) || "";
    const remarks = optionalString(req.body.remarks, "Remarks", { max: 1000 }) || "";
    // Check access before uploading anything.
    await loadReceipt(req.params.receiptId, req.user);
    attachments = await uploadAttachments(req.files, {
      organizationId: req.user.organizationId,
      kind: "goods-receipts",
      userId: req.user.User_id
    });

    // Two parallel saves conflict on the GRN and the second re-checks the total.
    const advance = await runInTransaction(async (session) => {
      const { receipt, project } = await loadReceipt(req.params.receiptId, req.user, session);
      const member = paidByType === "member"
        ? await requireProjectMember(req.body.paidBy, project, req.user.organizationId, "Paid by", { session })
        : null;
      if (receipt.totalInvoiceAmount > 0) {
        const remaining = toPaise(receipt.totalInvoiceAmount) - advancesInPaise(receipt);
        if (toPaise(amount) > remaining) {
          fail(409, `Only ${Math.max(0, remaining) / 100} of this GRN's amount is left to pay`);
        }
      }
      // The counter key stays "PAY" so PAM numbers continue from the older PAY ones.
      const sequence = await nextCounterValue(req.user.organizationId, kind === "advance" ? "ADV" : "PAY", session);
      receipt.advances.push({
        kind,
        paymentNumber: formatPaymentNumber(kind, sequence),
        paidByType,
        amount: toPaise(amount) / 100,
        mode,
        paidBy: member?._id,
        paidOn,
        transactionId,
        remarks,
        attachments,
        recordedBy: req.user.User_id
      });
      await receipt.save({ session });
      return receipt.advances[receipt.advances.length - 1];
    });
    return res.status(201).json({ success: true, advance });
  } catch (error) {
    await removeAttachmentFiles(attachments.map((item) => item.key));
    return handleError(res, error);
  }
};

// Return Material: stock goes back to the vendor; the PO can be re-delivered.
exports.returnGoodsReceipt = async (req, res) => {
  try {
    const lines = parseQuantityLines(req.body.items, "quantity");
    const reason = optionalString(req.body.reason, "Reason", { max: 1000 }) || "";

    const result = await runInTransaction(async (session) => {
      const { receipt, location, project } = await loadReceipt(req.params.receiptId, req.user, session);
      if (project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
      const purchaseOrder = await InventoryPurchaseOrder.findOne({
        _id: receipt.purchaseOrderId,
        organizationId: req.user.organizationId
      }).session(session);
      if (!purchaseOrder) fail(409, "The GRN's purchase order no longer exists");

      const materials = await loadMaterialsById(lines.map((line) => line.materialId), req.user.organizationId, session);
      const returned = [];
      const rows = [];
      for (const line of lines) {
        const receiptLine = receipt.items.find((item) => idOf(item.materialId) === line.materialId);
        if (!receiptLine) fail(400, "Every returned material must be on this GRN");
        const returnable = receiptLine.receivedQuantity - receiptLine.returnedQuantity;
        if (line.quantity > returnable + EPSILON) {
          fail(400, `${receiptLine.materialName}: only ${Math.max(0, returnable)} ${receiptLine.unit} can be returned`);
        }
        const material = materials.get(line.materialId);
        if (!material) fail(409, "A GRN material no longer exists");
        const out = await stockOut({
          location,
          material,
          quantity: line.quantity,
          unitCost: receiptLine.unitCost,
          type: "return_to_vendor",
          sourceType: "goods_receipt",
          sourceId: receipt._id,
          comment: reason,
          userId: req.user.User_id,
          session
        });
        rows.push(out.row);
        receiptLine.returnedQuantity += line.quantity;
        const orderLine = purchaseOrder.items.find((item) => idOf(item.materialId) === line.materialId);
        if (orderLine) {
          orderLine.receivedQuantity = Math.max(0, orderLine.receivedQuantity - line.quantity);
          orderLine.returnedQuantity += line.quantity;
        }
        returned.push({ materialId: receiptLine.materialId, quantity: line.quantity, unitCost: receiptLine.unitCost });
      }
      receipt.returns.push({ items: returned, reason, returnedBy: req.user.User_id, returnedAt: new Date() });
      await receipt.save({ session });

      if (purchaseOrder.status === "closed" && purchaseOrder.closeReason === "auto") {
        purchaseOrder.status = "open";
        purchaseOrder.closeReason = null;
        purchaseOrder.closedAt = undefined;
        purchaseOrder.closedBy = undefined;
      }
      purchaseOrder.deliveryStatus = purchaseOrderDeliveryStatus(purchaseOrder);
      await purchaseOrder.save({ session });

      const indent = await loadIndent(purchaseOrder.indentId, req.user.organizationId, session);
      if (indent) {
        // An open PO reserves the returned quantity again, because the vendor can re-deliver it.
        const deltas = purchaseOrder.status === "open"
          ? { delivered: -1, allocated: 1, approved: 1 }
          : { delivered: -1 };
        updateIndentProgress(indent, returned, deltas, req.user.User_id);
        await indent.save({ session });
      }
      return { receipt, purchaseOrder, location, rows, indent };
    });

    if (result.indent) emitIndentUpdate(req, result.location, result.indent, "goods_returned");
    emitStockUpdate(req, result.location, result.rows);
    return res.status(200).json({ success: true, receipt: result.receipt, purchaseOrder: result.purchaseOrder });
  } catch (error) {
    return handleError(res, error);
  }
};
