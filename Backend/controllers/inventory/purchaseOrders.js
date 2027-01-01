const mongoose = require("mongoose");
const Organization = require("../../models/Organization");
const InventoryGoodsReceipt = require("../../models/InventoryGoodsReceipt");
const InventoryIndent = require("../../models/InventoryIndent");
const InventoryPurchaseOrder = require("../../models/InventoryPurchaseOrder");
const InventoryVendor = require("../../models/InventoryVendor");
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
  EPSILON,
  computePurchaseOrderTotals,
  formatPoNumber,
  getFinancialYear,
  isDateOnly,
  remainingIndentQuantity
} = require("../../utils/inventoryWorkflowRules");
const {
  accessibleIndent,
  emitIndentUpdate,
  notifyProjectMembers,
  handleError,
  idOf,
  loadMaterialLines,
  optionalNumber,
  optionalString,
  parseBoolean,
  parseJsonField,
  parseRemovedAttachmentIds,
  removeAttachmentFiles,
  sendError,
  updateIndentProgress,
  uploadAttachments,
  withAttachmentUrls
} = require("./shared");

const HEADER_FIELDS = ["termsAndConditions", "paymentTerms", "sitePOC", "officePOC", "notes", "deliveryDate", "expectedPaymentDate"];
const EDITABLE_FIELDS = [
  ...HEADER_FIELDS,
  "items", "vendorId", "deliverTo", "deliveryAddress", "billingAddressId",
  "shippingCost", "additionalDiscount", "roundOff", "poNumber"
];

const counterKey = (financialYear) => `PO-${financialYear}`;

const parseLines = (items) => {
  const lines = parseJsonField(items, "items");
  if (!Array.isArray(lines) || !lines.length) fail(400, "At least one purchase order line is required");
  return lines.map((line) => {
    const orderedQuantity = Number(line?.orderedQuantity ?? line?.quantity);
    const unitPrice = optionalNumber(line?.unitPrice, "Unit price");
    const discountPercent = optionalNumber(line?.discountPercent, "Discount %", { max: 100 }) ?? 0;
    const gstRate = line?.gstRate === undefined || line?.gstRate === "" || line?.gstRate === null
      ? undefined
      : Number(line.gstRate);
    if (gstRate !== undefined && !InventoryPurchaseOrder.GST_RATES.includes(gstRate)) {
      fail(400, "GST rate must be 0, 5, 12, 18 or 28");
    }
    return { materialId: line?.materialId, quantity: orderedQuantity, unitPrice: unitPrice ?? null, discountPercent, gstRate };
  });
};

// Turns client lines into PO lines; indent-linked lines must be on the indent.
const buildLines = async ({ rawLines, indent, organizationId, session }) => {
  const loaded = await loadMaterialLines(rawLines, organizationId, { session });
  return loaded.map((line) => {
    if (indent && !indent.items.some((item) => idOf(item.materialId) === idOf(line.material._id))) {
      fail(400, `${line.material.name} is not on this indent`);
    }
    return {
      materialId: line.material._id,
      materialName: line.material.name,
      unit: line.material.unit,
      orderedQuantity: Number(line.quantity),
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      gstRate: line.gstRate ?? line.material.defaultGstRate ?? 0
    };
  });
};

const resolveVendor = async (vendorId, organizationId, session) => {
  if (!mongoose.isValidObjectId(vendorId)) fail(400, "A valid vendor is required");
  const vendor = await InventoryVendor.findOne({ _id: vendorId, organizationId, isActive: true }).session(session);
  if (!vendor) fail(404, "Vendor not found or inactive");
  return vendor;
};

const vendorSnapshot = (vendor) => ({
  name: vendor.name,
  contactName: vendor.contactName,
  email: vendor.email,
  phone: vendor.phone,
  taxId: vendor.taxId,
  address: vendor.address
});

const resolveBillingAddress = async (billingAddressId, organizationId, session) => {
  if (!mongoose.isValidObjectId(billingAddressId)) fail(400, "A valid billing address is required");
  const organization = await Organization.findOne({ _id: organizationId }).select("billingAddresses").session(session);
  const address = organization?.billingAddresses?.id(billingAddressId);
  if (!address) fail(404, "Billing address not found");
  return { billingAddressId: address._id, label: address.label, address: address.address, gstin: address.gstin };
};

const applyTotals = (purchaseOrder) => {
  const totals = computePurchaseOrderTotals(
    purchaseOrder.items.map((item) => ({
      orderedQuantity: item.orderedQuantity,
      unitPrice: item.unitPrice,
      discountPercent: item.discountPercent,
      gstRate: item.gstRate
    })),
    {
      additionalDiscount: purchaseOrder.additionalDiscount,
      shippingCost: purchaseOrder.shippingCost,
      roundOff: purchaseOrder.roundOff
    }
  );
  if (purchaseOrder.additionalDiscount > totals.lineTotals + purchaseOrder.shippingCost + EPSILON) {
    fail(400, "Additional discount cannot exceed the order value");
  }
  totals.items.forEach((computed, index) => {
    const item = purchaseOrder.items[index];
    item.discountAmount = computed.discountAmount;
    item.taxableValue = computed.taxableValue;
    item.cgstAmount = computed.cgstAmount;
    item.sgstAmount = computed.sgstAmount;
    item.lineTotal = computed.lineTotal;
  });
  for (const field of ["subtotal", "totalDiscount", "totalTaxableValue", "totalCgst", "totalSgst", "taxAmount", "roundOffAmount", "totalAmount"]) {
    purchaseOrder[field] = totals[field];
  }
};

// Applies body fields to a PO document without reserving quantity.
const applyDraftFields = async ({ purchaseOrder, body, indent, location, user, project, session }) => {
  if (body.items !== undefined) {
    purchaseOrder.items = await buildLines({
      rawLines: parseLines(body.items),
      indent,
      organizationId: user.organizationId,
      session
    });
  }
  if (body.vendorId !== undefined) {
    if (body.vendorId === null || body.vendorId === "") {
      purchaseOrder.vendorId = undefined;
      purchaseOrder.vendorSnapshot = {};
    } else {
      const vendor = await resolveVendor(body.vendorId, user.organizationId, session);
      purchaseOrder.vendorId = vendor._id;
      purchaseOrder.vendorSnapshot = vendorSnapshot(vendor);
    }
  }
  if (body.deliverTo !== undefined) {
    // Every purchase order is delivered to the site. "vendor_address" stays in the
    // model only so older purchase orders still load.
    if (body.deliverTo !== "site") fail(400, "Purchase orders can only be delivered to the site");
    purchaseOrder.deliverTo = body.deliverTo;
  }
  const deliveryAddress = optionalString(body.deliveryAddress, "Delivery address", { max: 1000 });
  if (deliveryAddress !== undefined) purchaseOrder.deliveryAddress = deliveryAddress;
  if (!purchaseOrder.deliveryAddress) {
    purchaseOrder.deliveryAddress = purchaseOrder.deliverTo === "vendor_address"
      ? purchaseOrder.vendorSnapshot?.address || ""
      : location.address || "";
  }
  if (body.billingAddressId !== undefined) {
    purchaseOrder.billingAddress = body.billingAddressId
      ? await resolveBillingAddress(body.billingAddressId, user.organizationId, session)
      : {};
  }
  for (const field of ["shippingCost", "additionalDiscount"]) {
    const value = optionalNumber(body[field], field === "shippingCost" ? "Shipping cost" : "Additional discount");
    if (value !== undefined) purchaseOrder[field] = value || 0;
  }
  if (body.roundOff !== undefined) purchaseOrder.roundOff = parseBoolean(body.roundOff);
  await applyHeaderFields({ purchaseOrder, body, user, project, session });
  applyTotals(purchaseOrder);
};

// Header text fields.
const applyHeaderFields = async ({ purchaseOrder, body, user, project, session }) => {
  for (const [field, label, max] of [
    ["termsAndConditions", "Terms & conditions", 10000],
    ["paymentTerms", "Payment terms", 5000],
    ["notes", "Remarks", 5000]
  ]) {
    const value = optionalString(body[field], label, { max });
    if (value !== undefined) purchaseOrder[field] = value;
  }
  if (body.deliveryDate !== undefined) {
    if (body.deliveryDate === null || body.deliveryDate === "") purchaseOrder.deliveryDate = undefined;
    else if (!isDateOnly(body.deliveryDate)) fail(400, "Expected delivery must be a valid YYYY-MM-DD date");
    else purchaseOrder.deliveryDate = body.deliveryDate;
  }
  if (body.expectedPaymentDate !== undefined) {
    const previous = purchaseOrder.expectedPaymentDate ? purchaseOrder.expectedPaymentDate.toISOString().slice(0, 10) : "";
    if (body.expectedPaymentDate === null || body.expectedPaymentDate === "") purchaseOrder.expectedPaymentDate = undefined;
    else if (!isDateOnly(body.expectedPaymentDate)) fail(400, "Expected payment date must be a valid YYYY-MM-DD date");
    else purchaseOrder.expectedPaymentDate = body.expectedPaymentDate;
    // A new date gets its own reminder.
    if ((body.expectedPaymentDate || "") !== previous) purchaseOrder.paymentReminderSentAt = null;
  }
  for (const [field, label] of [["sitePOC", "Site POC"], ["officePOC", "Office POC"]]) {
    if (body[field] === undefined) continue;
    if (body[field] === null || body[field] === "") {
      purchaseOrder[field] = undefined;
    } else {
      const member = await requireProjectMember(body[field], project, user.organizationId, label, { session });
      purchaseOrder[field] = member._id;
    }
  }
};

/*
 * Changes the quantity, price, discount and GST of an open PO's lines; the materials stay. The caller updates the totals.
 * The indent already reserves the old quantity, so only the difference is applied to it.
 * Returns true when the indent changed; the caller saves it.
 */
const changeOpenLines = ({ purchaseOrder, items, indent, project, userId }) => {
  if (items === undefined) return false;
  if (project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
  const rawLines = parseJsonField(items, "items");
  const lines = parseLines(rawLines);
  const byMaterial = new Map(lines.map((line, index) => [
    idOf(line.materialId),
    { ...line, discountPercent: rawLines[index].discountPercent === undefined ? undefined : line.discountPercent }
  ]));
  if (lines.length !== purchaseOrder.items.length || purchaseOrder.items.some((item) => !byMaterial.has(idOf(item.materialId)))) {
    fail(400, "The materials of a purchase order can't change once it is created");
  }

  const indentChanges = [];
  for (const item of purchaseOrder.items) {
    const { quantity, unitPrice, discountPercent, gstRate } = byMaterial.get(idOf(item.materialId));
    if (!Number.isFinite(quantity) || quantity <= EPSILON) fail(400, `${item.materialName}: enter a quantity above 0`);
    if (unitPrice === null) fail(400, "Every line needs a unit price");
    const difference = quantity - item.orderedQuantity;
    if (purchaseOrder.indentId && Math.abs(difference) > EPSILON) {
      const indentItem = indent?.items.find((candidate) => idOf(candidate.materialId) === idOf(item.materialId));
      const spare = indentItem && indent.status === "open" ? Math.max(0, remainingIndentQuantity(indentItem)) : 0;
      if (difference > spare + EPSILON) {
        fail(400, `${item.materialName}: quantity can't be more than ${item.orderedQuantity + spare} ${item.unit}, which is what the indent still needs`);
      }
      indentChanges.push({ materialId: item.materialId, quantity: difference });
    }
    item.orderedQuantity = quantity;
    item.unitPrice = unitPrice;
    if (discountPercent !== undefined) item.discountPercent = discountPercent;
    if (gstRate !== undefined) item.gstRate = gstRate;
  }
  if (!indent || !indentChanges.length) return false;
  updateIndentProgress(indent, indentChanges, { allocated: 1, approved: 1 }, userId);
  return true;
};

// What the vendor was sent, apart from dates, remarks and attachments.
const sentTerms = (purchaseOrder) => JSON.stringify([
  purchaseOrder.poNumber, purchaseOrder.vendorId, purchaseOrder.deliveryAddress,
  purchaseOrder.billingAddress?.address, purchaseOrder.billingAddress?.gstin, purchaseOrder.totalAmount,
  purchaseOrder.items.map((item) => [item.orderedQuantity, item.unitPrice, item.discountPercent, item.gstRate])
]);

const changePoNumber = async ({ purchaseOrder, value, organizationId, session }) => {
  if (value === undefined || value === purchaseOrder.poNumber) return;
  const provided = optionalString(value, "Purchase order ID", { max: 40 });
  if (!provided) fail(400, "Purchase order ID is required");
  if (provided === purchaseOrder.poNumber) return;
  purchaseOrder.poNumber = await assignDocumentNumber({
    provided,
    organizationId,
    key: counterKey(purchaseOrder.financialYear),
    format: (sequence) => formatPoNumber(purchaseOrder.financialYear, sequence),
    model: InventoryPurchaseOrder,
    field: "poNumber",
    session
  });
};

const assertReadyToIssue = (purchaseOrder) => {
  if (!purchaseOrder.vendorId) fail(400, "Choose a vendor before creating the purchase order");
  if (!purchaseOrder.deliveryDate) fail(400, "Expected delivery date is required");
  if (!purchaseOrder.deliveryAddress) fail(400, "Delivery address is required");
  if (!purchaseOrder.billingAddress?.address) fail(400, "Billing address is required");
  if (!purchaseOrder.items.length) fail(400, "At least one purchase order line is required");
  if (purchaseOrder.items.some((item) => item.unitPrice == null)) fail(400, "Every line needs a unit price");
};

// Draft -> open: re-checks indent quantities, then reserves them. The caller saves the indent.
const issuePurchaseOrder = async ({ purchaseOrder, indent, user, body, session }) => {
  assertReadyToIssue(purchaseOrder);
  if (!parseBoolean(body.termsAccepted)) fail(400, "Accept the terms & conditions to create the purchase order");
  if (indent) {
    if (indent.status !== "open") fail(400, "Only open indents can be ordered against");
    for (const line of purchaseOrder.items) {
      const item = indent.items.find((candidate) => idOf(candidate.materialId) === idOf(line.materialId));
      if (!item) fail(400, `${line.materialName} is no longer on this indent`);
      if (line.orderedQuantity > remainingIndentQuantity(item) + EPSILON) {
        fail(400, `${line.materialName}: quantity exceeds the ${Math.max(0, remainingIndentQuantity(item))} ${line.unit} still to fulfil`);
      }
    }
    updateIndentProgress(
      indent,
      purchaseOrder.items.map((line) => ({ materialId: line.materialId, quantity: line.orderedQuantity })),
      { allocated: 1, approved: 1 },
      user.User_id
    );
  }
  const now = new Date();
  purchaseOrder.status = "open";
  purchaseOrder.issuedBy = user.User_id;
  purchaseOrder.issuedAt = now;
  purchaseOrder.termsAcceptedBy = user.User_id;
  purchaseOrder.termsAcceptedAt = now;
  purchaseOrder.vendorStatus = "not_sent";
  purchaseOrder.deliveryStatus = "not_delivered";
  purchaseOrder.paymentStatus = "payable_pending";
};

/*
 * Creates a PO inside the caller's transaction, from an indent or directly for a project site.
 * status "draft" saves without reserving quantity; otherwise the PO is issued at once.
 */
const createPurchaseOrderInternal = async ({ user, body, attachments = [], indentId, session }) => {
  const status = body.status || "open";
  if (!["draft", "open"].includes(status)) fail(400, "status must be draft or open");

  let indent = null;
  let location;
  let project;
  if (indentId) {
    const access = await accessibleIndent(indentId, user, { session });
    if (access.indent.status !== "open") fail(400, "Only open indents can be ordered against");
    ({ indent, location, project } = access);
  } else {
    ({ location, project } = await requireLocation(body.locationId, user, { session }));
    if (location.type !== "project_site") fail(400, "Purchase orders are delivered to a project site");
  }
  if (project?.status === "Completed") fail(400, "Inventory is locked for completed projects");

  const financialYear = getFinancialYear();
  const providedNumber = optionalString(body.poNumber, "Purchase order ID", { max: 40 });
  const poNumber = await assignDocumentNumber({
    provided: providedNumber,
    organizationId: user.organizationId,
    key: counterKey(financialYear),
    format: (sequence) => formatPoNumber(financialYear, sequence),
    model: InventoryPurchaseOrder,
    field: "poNumber",
    session
  });

  const purchaseOrder = new InventoryPurchaseOrder({
    organizationId: user.organizationId,
    poNumber,
    financialYear,
    indentId: indent?._id,
    locationId: location._id,
    status: "draft",
    attachments,
    createdBy: user.User_id
  });
  if (body.items === undefined && indent) {
    body.items = indent.items
      .map((item) => ({ materialId: item.materialId, orderedQuantity: remainingIndentQuantity(item) }))
      .filter((item) => item.orderedQuantity > EPSILON);
  }
  await applyDraftFields({ purchaseOrder, body, indent, location, user, project, session });
  if (!purchaseOrder.items.length) fail(400, "At least one purchase order line is required");
  if (status === "open") await issuePurchaseOrder({ purchaseOrder, indent, user, body, session });
  await purchaseOrder.save({ session });

  if (indent) {
    if (!indent.purchaseOrderIds.some((id) => idOf(id) === idOf(purchaseOrder._id))) {
      indent.purchaseOrderIds.push(purchaseOrder._id);
    }
    await indent.save({ session });
  }
  return { purchaseOrder, indent, location };
};

const loadPurchaseOrder = async (purchaseOrderId, user, session) => {
  if (!mongoose.isValidObjectId(purchaseOrderId)) fail(400, "Invalid purchase order ID");
  const purchaseOrder = await InventoryPurchaseOrder.findOne({
    _id: purchaseOrderId,
    organizationId: user.organizationId
  }).session(session || null);
  if (!purchaseOrder) fail(404, "Purchase order not found");
  const access = await getAccessibleLocation(purchaseOrder.locationId, user, { session, includeInactive: true });
  if (access.error) fail(access.error.status, access.error.message);
  return { purchaseOrder, location: access.location, project: access.project };
};

const loadLinkedIndent = async (purchaseOrder, user, session) => {
  if (!purchaseOrder.indentId) return null;
  return InventoryIndent.findOne({
    _id: purchaseOrder.indentId,
    organizationId: user.organizationId,
    status: { $ne: "deleted" }
  }).session(session);
};

const emitPurchaseOrderIndent = (req, location, indent, action) => {
  if (indent) emitIndentUpdate(req, location, indent, action);
};

// Drafts are not announced; a PO is announced when it is created open or issued.
const notifyPurchaseOrderCreated = (req, location, purchaseOrder) => {
  if (!purchaseOrder || purchaseOrder.status === "draft") return;
  notifyProjectMembers(req, location, {
    type: "purchase_order_created",
    title: "Purchase order created",
    body: `${purchaseOrder.poNumber} for ${location?.name || "project site"}`,
    data: { purchaseOrderId: String(purchaseOrder._id) }
  });
};

exports.notifyPurchaseOrderCreated = notifyPurchaseOrderCreated;

exports.createPurchaseOrderInternal = createPurchaseOrderInternal;

exports.nextPurchaseOrderNumber = async (req, res) => {
  try {
    const financialYear = getFinancialYear();
    const poNumber = await previewDocumentNumber({
      organizationId: req.user.organizationId,
      key: counterKey(financialYear),
      format: (sequence) => formatPoNumber(financialYear, sequence),
      model: InventoryPurchaseOrder,
      field: "poNumber"
    });
    return res.status(200).json({ success: true, poNumber, financialYear });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.createPurchaseOrder = async (req, res) => {
  let attachments = [];
  try {
    if (req.body.status !== undefined && !["draft", "open"].includes(req.body.status)) {
      return sendError(res, 400, "status must be draft or open");
    }
    attachments = await uploadAttachments(req.files, {
      organizationId: req.user.organizationId,
      kind: "purchase-orders",
      userId: req.user.User_id
    });
    const result = await runInTransaction((session) => createPurchaseOrderInternal({
      user: req.user,
      body: { ...req.body },
      attachments,
      indentId: req.body.indentId || undefined,
      session
    }));
    emitPurchaseOrderIndent(req, result.location, result.indent, "purchase_order_created");
    notifyPurchaseOrderCreated(req, result.location, result.purchaseOrder);
    return res.status(201).json({ success: true, purchaseOrder: result.purchaseOrder });
  } catch (error) {
    await removeAttachmentFiles(attachments.map((item) => item.key));
    return handleError(res, error);
  }
};

exports.listPurchaseOrders = async (req, res) => {
  try {
    const filter = { organizationId: req.user.organizationId };
    for (const [field, values] of [
      ["status", InventoryPurchaseOrder.STATUSES],
      ["deliveryStatus", ["not_delivered", "partially_delivered", "delivered"]],
      ["vendorStatus", ["not_sent", "sent"]]
    ]) {
      if (!req.query[field]) continue;
      const requested = String(req.query[field]).split(",");
      if (!requested.every((value) => values.includes(value))) return sendError(res, 400, `Invalid ${field}`);
      filter[field] = { $in: requested };
    }
    for (const field of ["indentId", "vendorId"]) {
      if (!req.query[field]) continue;
      if (!mongoose.isValidObjectId(req.query[field])) return sendError(res, 400, `Invalid ${field}`);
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
    const purchaseOrders = await InventoryPurchaseOrder.find(filter)
      .select("-attachments")
      .populate("locationId", "name type projectId")
      .populate("indentId", "indentNumber status")
      .populate("createdBy", "name")
      .sort({ createdAt: -1 });
    return res.status(200).json({ success: true, purchaseOrders });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getPurchaseOrder = async (req, res) => {
  try {
    const { purchaseOrder } = await loadPurchaseOrder(req.params.purchaseOrderId, req.user);
    await purchaseOrder.populate([
      { path: "locationId", select: "name type projectId address" },
      { path: "vendorId", select: "name contactName email phone taxId address" },
      { path: "indentId", select: "indentNumber status deliveryStatus items.materialId items.requestedQuantity items.allocatedQuantity items.deliveredQuantity" },
      { path: "createdBy issuedBy sentBy closedBy cancelledBy termsAcceptedBy", select: "name" },
      { path: "sitePOC officePOC", select: "name email phone role" },
      { path: "items.materialId", select: "name brand itemCode unit" }
    ]);
    const goodsReceipts = await InventoryGoodsReceipt.find({
      organizationId: req.user.organizationId,
      purchaseOrderId: purchaseOrder._id
    })
      .select("grnNumber receivedDate createdAt items invoiceNumber totalInvoiceAmount")
      .sort({ createdAt: -1 });
    // The profile endpoint is Founder only, but every role here can share the PO as a PDF.
    const organization = await Organization.findOne({ _id: req.user.organizationId }).select("brandColor");
    return res.status(200).json({
      success: true,
      purchaseOrder: {
        ...purchaseOrder.toObject(),
        attachments: await withAttachmentUrls(purchaseOrder.attachments)
      },
      goodsReceipts,
      brandColor: organization?.brandColor || null
    });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.updatePurchaseOrder = async (req, res) => {
  let added = [];
  let removedKeys = [];
  try {
    const removeIds = parseRemovedAttachmentIds(req.body.removeAttachmentIds);
    added = await uploadAttachments(req.files, {
      organizationId: req.user.organizationId,
      kind: "purchase-orders",
      userId: req.user.User_id
    });
    const result = await runInTransaction(async (session) => {
      const { purchaseOrder, location, project } = await loadPurchaseOrder(req.params.purchaseOrderId, req.user, session);
      if (!["draft", "open"].includes(purchaseOrder.status)) fail(400, "Only draft or open purchase orders can be edited");
      if (req.body.locationId !== undefined || req.body.indentId !== undefined) {
        fail(400, "The project site and indent of a purchase order can't change");
      }
      // Once goods have arrived the PO is locked, even if a return reopened it. New attachments can still be added.
      const fieldsChange = EDITABLE_FIELDS.some((field) => req.body[field] !== undefined);
      if (removeIds.length || fieldsChange) {
        const hasReceipt = await InventoryGoodsReceipt.exists({
          organizationId: req.user.organizationId,
          purchaseOrderId: purchaseOrder._id
        }).session(session);
        if (hasReceipt) fail(409, "This purchase order has a GRN, so it can't be edited");
      }

      let changedIndent = null;
      if (purchaseOrder.status === "draft") {
        const indent = await loadLinkedIndent(purchaseOrder, req.user, session);
        await changePoNumber({ purchaseOrder, value: req.body.poNumber, organizationId: req.user.organizationId, session });
        await applyDraftFields({ purchaseOrder, body: req.body, indent, location, user: req.user, project, session });
      } else if (fieldsChange) {
        const before = sentTerms(purchaseOrder);
        const indent = req.body.items === undefined ? null : await loadLinkedIndent(purchaseOrder, req.user, session);
        if (changeOpenLines({ purchaseOrder, items: req.body.items, indent, project, userId: req.user.User_id })) changedIndent = indent;
        await changePoNumber({ purchaseOrder, value: req.body.poNumber, organizationId: req.user.organizationId, session });
        // The lines are done above. The same vendor is skipped, because it may be inactive by now.
        const sameVendor = idOf(req.body.vendorId) === idOf(purchaseOrder.vendorId);
        const body = { ...req.body, items: undefined, vendorId: sameVendor ? undefined : req.body.vendorId };
        await applyDraftFields({ purchaseOrder, body, indent, location, user: req.user, project, session });
        assertReadyToIssue(purchaseOrder);
        if (sentTerms(purchaseOrder) !== before) {
          // The vendor hasn't received this version of the PO.
          purchaseOrder.vendorStatus = "not_sent";
          purchaseOrder.sentBy = undefined;
          purchaseOrder.sentAt = undefined;
        }
      }

      const keep = purchaseOrder.attachments.filter((item) => !removeIds.includes(String(item._id)));
      removedKeys = purchaseOrder.attachments.filter((item) => removeIds.includes(String(item._id))).map((item) => item.key);
      if (keep.length + added.length > 10) fail(400, "Up to 10 attachments are allowed");
      purchaseOrder.attachments = [...keep, ...added];
      await purchaseOrder.save({ session });
      if (changedIndent) await changedIndent.save({ session });
      return { purchaseOrder, indent: changedIndent, location };
    });
    await removeAttachmentFiles(removedKeys);
    emitPurchaseOrderIndent(req, result.location, result.indent, "purchase_order_updated");
    return res.status(200).json({ success: true, purchaseOrder: result.purchaseOrder });
  } catch (error) {
    await removeAttachmentFiles(added.map((item) => item.key));
    return handleError(res, error);
  }
};

exports.issuePurchaseOrder = async (req, res) => {
  try {
    const result = await runInTransaction(async (session) => {
      const { purchaseOrder, location, project } = await loadPurchaseOrder(req.params.purchaseOrderId, req.user, session);
      if (purchaseOrder.status !== "draft") fail(400, "Only drafts can be issued");
      if (project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
      const indent = await loadLinkedIndent(purchaseOrder, req.user, session);
      if (purchaseOrder.indentId && !indent) fail(409, "The purchase order's indent no longer exists");
      await issuePurchaseOrder({ purchaseOrder, indent, user: req.user, body: req.body, session });
      await purchaseOrder.save({ session });
      if (indent) await indent.save({ session });
      return { purchaseOrder, indent, location };
    });
    emitPurchaseOrderIndent(req, result.location, result.indent, "purchase_order_created");
    notifyPurchaseOrderCreated(req, result.location, result.purchaseOrder);
    return res.status(200).json({ success: true, purchaseOrder: result.purchaseOrder });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.markPurchaseOrderSent = async (req, res) => {
  try {
    const { purchaseOrder } = await loadPurchaseOrder(req.params.purchaseOrderId, req.user);
    // A PO can be fulfilled before its PDF is shared, so closed ones can be marked too.
    if (!["open", "closed"].includes(purchaseOrder.status)) return sendError(res, 400, "Only open or closed purchase orders can be marked as sent");
    purchaseOrder.vendorStatus = "sent";
    purchaseOrder.sentBy = req.user.User_id;
    purchaseOrder.sentAt = new Date();
    await purchaseOrder.save();
    return res.status(200).json({ success: true, purchaseOrder });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.cancelPurchaseOrder = async (req, res) => {
  try {
    const result = await runInTransaction(async (session) => {
      const { purchaseOrder, location } = await loadPurchaseOrder(req.params.purchaseOrderId, req.user, session);
      if (purchaseOrder.status !== "open") fail(400, "Only open purchase orders can be cancelled");
      const hasReceipt = await InventoryGoodsReceipt.exists({
        organizationId: req.user.organizationId,
        purchaseOrderId: purchaseOrder._id
      }).session(session);
      if (hasReceipt) fail(409, "This purchase order has a GRN; close it instead");
      purchaseOrder.status = "cancelled";
      purchaseOrder.cancelledBy = req.user.User_id;
      purchaseOrder.cancelledAt = new Date();
      await purchaseOrder.save({ session });
      const indent = await loadLinkedIndent(purchaseOrder, req.user, session);
      if (indent) {
        updateIndentProgress(
          indent,
          purchaseOrder.items.map((line) => ({ materialId: line.materialId, quantity: line.orderedQuantity })),
          { allocated: -1, approved: -1 },
          req.user.User_id
        );
        await indent.save({ session });
      }
      return { purchaseOrder, indent, location };
    });
    emitPurchaseOrderIndent(req, result.location, result.indent, "purchase_order_cancelled");
    return res.status(200).json({ success: true, purchaseOrder: result.purchaseOrder });
  } catch (error) {
    return handleError(res, error);
  }
};

// Short close: undelivered quantity goes back to the indent.
exports.closePurchaseOrder = async (req, res) => {
  try {
    const result = await runInTransaction(async (session) => {
      const { purchaseOrder, location } = await loadPurchaseOrder(req.params.purchaseOrderId, req.user, session);
      if (purchaseOrder.status !== "open") fail(400, "Only open purchase orders can be closed");
      const hasReceipt = await InventoryGoodsReceipt.exists({
        organizationId: req.user.organizationId,
        purchaseOrderId: purchaseOrder._id
      }).session(session);
      if (!hasReceipt) fail(409, "A purchase order with no GRN should be cancelled instead");
      const undelivered = purchaseOrder.items
        .map((line) => ({ materialId: line.materialId, quantity: Math.max(0, line.orderedQuantity - line.receivedQuantity) }))
        .filter((line) => line.quantity > EPSILON);
      purchaseOrder.status = "closed";
      purchaseOrder.closeReason = "short";
      purchaseOrder.closedBy = req.user.User_id;
      purchaseOrder.closedAt = new Date();
      await purchaseOrder.save({ session });
      const indent = await loadLinkedIndent(purchaseOrder, req.user, session);
      if (indent && undelivered.length) {
        updateIndentProgress(indent, undelivered, { allocated: -1, approved: -1 }, req.user.User_id);
        await indent.save({ session });
      }
      return { purchaseOrder, indent, location };
    });
    emitPurchaseOrderIndent(req, result.location, result.indent, "purchase_order_closed");
    return res.status(200).json({ success: true, purchaseOrder: result.purchaseOrder });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.deletePurchaseOrder = async (req, res) => {
  try {
    const keys = await runInTransaction(async (session) => {
      const { purchaseOrder } = await loadPurchaseOrder(req.params.purchaseOrderId, req.user, session);
      if (purchaseOrder.status !== "draft") fail(400, "Only drafts can be deleted");
      const indent = await loadLinkedIndent(purchaseOrder, req.user, session);
      if (indent) {
        indent.purchaseOrderIds = indent.purchaseOrderIds.filter((id) => idOf(id) !== idOf(purchaseOrder._id));
        await indent.save({ session });
      }
      await InventoryPurchaseOrder.deleteOne({ _id: purchaseOrder._id, organizationId: req.user.organizationId }, { session });
      return purchaseOrder.attachments.map((item) => item.key);
    });
    await removeAttachmentFiles(keys);
    return res.status(200).json({ success: true });
  } catch (error) {
    return handleError(res, error);
  }
};
