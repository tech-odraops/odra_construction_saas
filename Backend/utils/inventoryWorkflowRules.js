const EPSILON = 1e-9;

const isDateOnly = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const isPositiveNumber = (value) =>
  value !== null && value !== "" && typeof value !== "boolean" && Number.isFinite(Number(value)) && Number(value) > 0;
const isNonNegativeNumber = (value) =>
  value !== null && value !== "" && typeof value !== "boolean" && Number.isFinite(Number(value)) && Number(value) >= 0;

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const gte = (a, b) => a >= b - EPSILON;

const allocateTransferReceiptCosts = (transfer, lines) => {
  const stagedReceived = new Map();
  const allocated = [];

  for (const line of lines) {
    let remaining = line.quantity;
    let totalCost = 0;
    const allocations = [];
    for (let dispatchIndex = 0; dispatchIndex < transfer.dispatches.length && remaining > 0; dispatchIndex += 1) {
      const dispatch = transfer.dispatches[dispatchIndex];
      for (let itemIndex = 0; itemIndex < dispatch.items.length && remaining > 0; itemIndex += 1) {
        const dispatchItem = dispatch.items[itemIndex];
        if (String(dispatchItem.materialId) !== String(line.materialId)) continue;
        const key = `${dispatchIndex}:${itemIndex}`;
        const alreadyAllocated = stagedReceived.get(key) || 0;
        const pending = dispatchItem.quantity - dispatchItem.receivedQuantity - alreadyAllocated;
        if (pending <= 0) continue;
        const quantity = Math.min(pending, remaining);
        stagedReceived.set(key, alreadyAllocated + quantity);
        allocations.push({ dispatchIndex, itemIndex, quantity });
        totalCost += quantity * dispatchItem.unitCost;
        remaining -= quantity;
      }
    }
    if (remaining > EPSILON) return { error: "Received quantity exceeds the dispatched quantity" };
    allocated.push({
      ...line,
      unitCost: totalCost / line.quantity,
      allocations
    });
  }
  return allocated;
};

// Indian financial year (1 April to 31 March), evaluated in IST.
const getFinancialYear = (date = new Date()) => {
  const ist = new Date(date.getTime() + 330 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const startYear = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
};

const formatPoNumber = (financialYear, sequence) =>
  `PO-${financialYear}-${String(sequence).padStart(3, "0")}`;
const formatGrnNumber = (sequence) => `GRN${String(sequence).padStart(3, "0")}`;
const formatPaymentNumber = (kind, sequence) => `${kind === "advance" ? "ADV" : "PAM"}${String(sequence).padStart(3, "0")}`;

// First two letters of the organization name, upper-cased ("ABC Construction" -> "AB").
const getIndentPrefix = (organizationName) => {
  const letters = String(organizationName || "").replace(/[^a-zA-Z]/g, "").toUpperCase();
  return letters.slice(0, 2).padEnd(2, "X");
};
const formatIndentNumber = (prefix, sequence) => `${prefix}${String(sequence).padStart(3, "0")}`;

const computePurchaseOrderLine = (line) => {
  const quantity = Number(line.orderedQuantity);
  const unitPrice = line.unitPrice == null ? 0 : Number(line.unitPrice);
  const discountPercent = Number(line.discountPercent || 0);
  const gstRate = Number(line.gstRate || 0);
  const gross = quantity * unitPrice;
  const discountAmount = round2(gross * discountPercent / 100);
  const taxableValue = round2(gross - discountAmount);
  const cgstAmount = round2(taxableValue * gstRate / 2 / 100);
  const sgstAmount = cgstAmount;
  return {
    gross: round2(gross),
    discountAmount,
    taxableValue,
    cgstAmount,
    sgstAmount,
    lineTotal: round2(taxableValue + cgstAmount + sgstAmount)
  };
};

const computePurchaseOrderTotals = (lines, { additionalDiscount = 0, shippingCost = 0, roundOff = false } = {}) => {
  const items = lines.map((line) => ({ ...line, ...computePurchaseOrderLine(line) }));
  const sum = (field) => round2(items.reduce((total, item) => total + item[field], 0));
  const subtotal = sum("gross");
  const totalDiscount = sum("discountAmount");
  const totalTaxableValue = sum("taxableValue");
  const totalCgst = sum("cgstAmount");
  const totalSgst = sum("sgstAmount");
  const lineTotals = sum("lineTotal");
  const unrounded = round2(lineTotals - Number(additionalDiscount || 0) + Number(shippingCost || 0));
  const totalAmount = roundOff ? Math.round(unrounded) : unrounded;
  return {
    items: items.map(({ gross, ...item }) => item),
    subtotal,
    totalDiscount,
    totalTaxableValue,
    totalCgst,
    totalSgst,
    taxAmount: round2(totalCgst + totalSgst),
    lineTotals,
    roundOffAmount: roundOff ? round2(totalAmount - unrounded) : 0,
    totalAmount
  };
};

// Stock cost of one received unit: taxable unit price after line discount, before GST.
const purchaseOrderUnitCost = (line) => {
  const unitPrice = Number(line.unitPrice || 0);
  return unitPrice * (1 - Number(line.discountPercent || 0) / 100);
};

const progressStatus = (done, total, [none, partial, full]) => {
  if (gte(done, total)) return full;
  return done > EPSILON ? partial : none;
};

// Recomputes line and header fulfilment / delivery statuses in place.
const applyIndentStatuses = (indent) => {
  const fulfilment = ["not_fulfilled", "partially_fulfilled", "fulfilled"];
  const delivery = ["not_delivered", "partially_delivered", "delivered"];
  let requested = 0;
  let covered = 0;
  let delivered = 0;
  for (const item of indent.items) {
    const lineCovered = Number(item.approvedQuantity || 0) + Number(item.deliveredQuantity || 0);
    item.fulfilmentStatus = progressStatus(lineCovered, item.requestedQuantity, fulfilment);
    item.deliveryStatus = progressStatus(item.deliveredQuantity || 0, item.requestedQuantity, delivery);
    requested += item.requestedQuantity;
    covered += Math.min(lineCovered, item.requestedQuantity);
    delivered += Math.min(item.deliveredQuantity || 0, item.requestedQuantity);
  }
  const allFulfilled = indent.items.every((item) => item.fulfilmentStatus === "fulfilled");
  const allDelivered = indent.items.every((item) => item.deliveryStatus === "delivered");
  indent.fulfilmentStatus = allFulfilled ? "fulfilled" : covered > EPSILON ? "partially_fulfilled" : "not_fulfilled";
  indent.deliveryStatus = allDelivered ? "delivered" : delivered > EPSILON ? "partially_delivered" : "not_delivered";
  return indent;
};

const isIndentFullyDelivered = (indent) =>
  indent.items.length > 0 && indent.items.every((item) => gte(item.deliveredQuantity || 0, item.requestedQuantity));

const remainingIndentQuantity = (item) =>
  item.requestedQuantity - (item.allocatedQuantity || 0) - (item.deliveredQuantity || 0);

// A revision may not drop a line below what is already allocated or delivered, nor remove such a line.
const validateIndentRevision = (currentItems, nextItems) => {
  const nextById = new Map(nextItems.map((item) => [String(item.materialId), item]));
  for (const item of currentItems) {
    const committed = (item.allocatedQuantity || 0) + (item.deliveredQuantity || 0);
    const next = nextById.get(String(item.materialId));
    if (!next) {
      if (committed > EPSILON) {
        return `${item.materialName} has allocated or delivered quantity and cannot be removed`;
      }
      continue;
    }
    if (!gte(next.quantity, committed)) {
      return `${item.materialName} cannot go below ${committed} ${item.unit} (allocated + delivered)`;
    }
  }
  return null;
};

const purchaseOrderDeliveryStatus = (purchaseOrder) => {
  const received = purchaseOrder.items.reduce((total, item) => total + Math.min(item.receivedQuantity, item.orderedQuantity), 0);
  const fully = purchaseOrder.items.every((item) => gte(item.receivedQuantity, item.orderedQuantity));
  if (fully) return "delivered";
  return received > EPSILON ? "partially_delivered" : "not_delivered";
};

// Material detail summary buckets from ledger sums keyed by movement type.
// `received` is the part of `added` that came from another location (site transfer, or a site's issue to a holder).
const summarizeMovementTotals = (totals) => {
  const get = (type, direction) => totals[`${type}:${direction}`] || 0;
  return {
    added:
      get("opening", "in") - get("opening", "out") + get("manual_add", "in") + get("grn_in", "in") +
      get("transfer_in", "in") + get("issue_in", "in") - get("return_to_vendor", "out"),
    received: get("transfer_in", "in") + get("issue_in", "in"),
    used: get("used", "out"),
    transferred: get("transfer_out", "out") + get("return_to_project", "out"),
    issued: get("issued", "out") - get("issue_return", "in")
  };
};

const stockAlertState = (row) => {
  if (!row || row.minStockLevel == null) return "none";
  return row.availableQuantity < row.minStockLevel ? "below" : "above";
};

module.exports = {
  EPSILON,
  allocateTransferReceiptCosts,
  applyIndentStatuses,
  computePurchaseOrderLine,
  computePurchaseOrderTotals,
  formatGrnNumber,
  formatPaymentNumber,
  formatIndentNumber,
  formatPoNumber,
  getFinancialYear,
  getIndentPrefix,
  gte,
  isDateOnly,
  isIndentFullyDelivered,
  isNonNegativeNumber,
  isPositiveNumber,
  purchaseOrderDeliveryStatus,
  purchaseOrderUnitCost,
  remainingIndentQuantity,
  round2,
  stockAlertState,
  summarizeMovementTotals,
  validateIndentRevision
};
