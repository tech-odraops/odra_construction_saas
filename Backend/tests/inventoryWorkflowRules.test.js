const assert = require("node:assert/strict");
const test = require("node:test");
const {
  allocateTransferReceiptCosts,
  applyIndentStatuses,
  computePurchaseOrderTotals,
  formatGrnNumber,
  formatIndentNumber,
  formatPoNumber,
  getFinancialYear,
  getIndentPrefix,
  isDateOnly,
  isNonNegativeNumber,
  isPositiveNumber,
  purchaseOrderDeliveryStatus,
  purchaseOrderUnitCost,
  stockAlertState,
  summarizeMovementTotals,
  validateIndentRevision
} = require("../utils/inventoryWorkflowRules");

test("validates date-only values without accepting normalized invalid dates", () => {
  assert.equal(isDateOnly("2024-02-29"), true);
  assert.equal(isDateOnly("2025-02-29"), false);
  assert.equal(isDateOnly("2025-13-01"), false);
  assert.equal(isDateOnly("2025-1-01"), false);
});

test("validates stock quantities and costs", () => {
  assert.equal(isPositiveNumber(1), true);
  assert.equal(isPositiveNumber("0.5"), true);
  assert.equal(isPositiveNumber(0), false);
  assert.equal(isPositiveNumber(-1), false);
  assert.equal(isPositiveNumber("nope"), false);
  assert.equal(isNonNegativeNumber(0), true);
  assert.equal(isNonNegativeNumber(-0.01), false);
});

test("allocates partial transfer receipts against dispatch cost snapshots", () => {
  const transfer = {
    dispatches: [
      { items: [{ materialId: "cement", quantity: 4, receivedQuantity: 2, unitCost: 10 }] },
      { items: [{ materialId: "cement", quantity: 5, receivedQuantity: 0, unitCost: 14 }] }
    ]
  };

  const [receipt] = allocateTransferReceiptCosts(transfer, [
    { materialId: "cement", quantity: 4 }
  ]);
  assert.equal(receipt.unitCost, 12);
  assert.deepEqual(receipt.allocations, [
    { dispatchIndex: 0, itemIndex: 0, quantity: 2 },
    { dispatchIndex: 1, itemIndex: 0, quantity: 2 }
  ]);
  assert.equal(transfer.dispatches[0].items[0].receivedQuantity, 2);
});

test("rejects transfer receipts exceeding dispatched quantities", () => {
  const result = allocateTransferReceiptCosts({
    dispatches: [{ items: [{ materialId: "steel", quantity: 2, receivedQuantity: 1, unitCost: 8 }] }]
  }, [{ materialId: "steel", quantity: 2 }]);
  assert.deepEqual(result, { error: "Received quantity exceeds the dispatched quantity" });
});

test("PO tax maths: line discount, CGST/SGST split, additional discount and round off", () => {
  const totals = computePurchaseOrderTotals(
    [
      { orderedQuantity: 10, unitPrice: 100, discountPercent: 10, gstRate: 18 },
      { orderedQuantity: 3, unitPrice: 33.33, discountPercent: 0, gstRate: 5 }
    ],
    { additionalDiscount: 50, shippingCost: 20, roundOff: true }
  );
  const [first, second] = totals.items;
  assert.equal(first.discountAmount, 100);
  assert.equal(first.taxableValue, 900);
  assert.equal(first.cgstAmount, 81);
  assert.equal(first.sgstAmount, 81);
  assert.equal(first.lineTotal, 1062);
  assert.equal(second.taxableValue, 99.99);
  assert.equal(second.cgstAmount, 2.5);
  assert.equal(second.lineTotal, 104.99);
  assert.equal(totals.totalTaxableValue, 999.99);
  assert.equal(totals.totalCgst, 83.5);
  assert.equal(totals.totalSgst, 83.5);
  // 1062 + 104.99 - 50 + 20 = 1136.99, rounded to 1137.
  assert.equal(totals.totalAmount, 1137);
  assert.equal(totals.roundOffAmount, 0.01);
});

test("PO totals without round off keep paise and a zero round-off amount", () => {
  const totals = computePurchaseOrderTotals([{ orderedQuantity: 1, unitPrice: 10.4, gstRate: 0 }]);
  assert.equal(totals.totalAmount, 10.4);
  assert.equal(totals.roundOffAmount, 0);
});

test("stock cost of a received unit is the taxable unit price after line discount", () => {
  assert.equal(purchaseOrderUnitCost({ unitPrice: 200, discountPercent: 15, gstRate: 28 }), 170);
});

test("PO numbers roll over to the next financial year at midnight IST on 1 April", () => {
  assert.equal(getFinancialYear(new Date("2027-03-31T18:29:59Z")), "2026-27");
  assert.equal(getFinancialYear(new Date("2027-03-31T18:30:00Z")), "2027-28");
  assert.equal(getFinancialYear(new Date("2026-01-15T00:00:00Z")), "2025-26");
  assert.equal(formatPoNumber("2026-27", 7), "PO-2026-27-007");
  assert.equal(formatPoNumber("2026-27", 1234), "PO-2026-27-1234");
});

test("indent and GRN numbers", () => {
  assert.equal(getIndentPrefix("ABC Construction"), "AB");
  assert.equal(getIndentPrefix("MT Construction"), "MT");
  assert.equal(getIndentPrefix("1 & Co"), "CO");
  assert.equal(getIndentPrefix("9"), "XX");
  assert.equal(formatIndentNumber("AB", 12), "AB012");
  assert.equal(formatIndentNumber("AB", 1234), "AB1234");
  assert.equal(formatGrnNumber(4), "GRN004");
});

test("indent revision can't drop a line below allocated + delivered or remove a committed line", () => {
  const current = [
    { materialId: "a", materialName: "Sand", unit: "bag", requestedQuantity: 10, allocatedQuantity: 4, deliveredQuantity: 3 },
    { materialId: "b", materialName: "Cement", unit: "bag", requestedQuantity: 5, allocatedQuantity: 0, deliveredQuantity: 0 }
  ];
  assert.match(validateIndentRevision(current, [{ materialId: "a", quantity: 6 }]), /Sand cannot go below 7/);
  assert.match(validateIndentRevision(current, [{ materialId: "b", quantity: 5 }]), /Sand .*cannot be removed/);
  assert.equal(validateIndentRevision(current, [{ materialId: "a", quantity: 7 }]), null);
  assert.equal(validateIndentRevision(current, [{ materialId: "a", quantity: 12 }, { materialId: "c", quantity: 1 }]), null);
});

test("indent statuses come from approved + delivered and delivered quantities", () => {
  const indent = {
    items: [
      { requestedQuantity: 10, approvedQuantity: 6, deliveredQuantity: 4 },
      { requestedQuantity: 5, approvedQuantity: 0, deliveredQuantity: 0 }
    ]
  };
  applyIndentStatuses(indent);
  assert.equal(indent.items[0].fulfilmentStatus, "fulfilled");
  assert.equal(indent.items[0].deliveryStatus, "partially_delivered");
  assert.equal(indent.items[1].fulfilmentStatus, "not_fulfilled");
  assert.equal(indent.fulfilmentStatus, "partially_fulfilled");
  assert.equal(indent.deliveryStatus, "partially_delivered");
});

test("PO delivery status from received vs ordered", () => {
  assert.equal(purchaseOrderDeliveryStatus({ items: [{ orderedQuantity: 5, receivedQuantity: 0 }] }), "not_delivered");
  assert.equal(purchaseOrderDeliveryStatus({ items: [{ orderedQuantity: 5, receivedQuantity: 2 }] }), "partially_delivered");
  assert.equal(
    purchaseOrderDeliveryStatus({ items: [{ orderedQuantity: 5, receivedQuantity: 5 }, { orderedQuantity: 1, receivedQuantity: 1 }] }),
    "delivered"
  );
});

test("material summary buckets from ledger totals", () => {
  const summary = summarizeMovementTotals({
    "opening:in": 5,
    "manual_add:in": 10,
    "grn_in:in": 20,
    "transfer_in:in": 3,
    "return_to_vendor:out": 2,
    "used:out": 7,
    "transfer_out:out": 4,
    "issued:out": 6,
    "issue_return:in": 1
  });
  assert.deepEqual(summary, { added: 36, received: 3, used: 7, transferred: 4, issued: 5 });
});

test("material summary counts only stock from other locations as received", () => {
  const site = summarizeMovementTotals({ "manual_add:in": 50, "transfer_in:in": 20 });
  assert.equal(site.received, 20);
  assert.equal(site.added - site.received, 50);
  assert.equal(summarizeMovementTotals({ "issue_in:in": 4 }).received, 4);
  assert.equal(summarizeMovementTotals({ "grn_in:in": 8, "issue_return:in": 2 }).received, 0);
});

test("stock alert uses minStockLevel and is off when it isn't set", () => {
  assert.equal(stockAlertState({ availableQuantity: 5, minStockLevel: 10 }), "below");
  assert.equal(stockAlertState({ availableQuantity: 10, minStockLevel: 10 }), "above");
  assert.equal(stockAlertState({ availableQuantity: 0, minStockLevel: null }), "none");
  assert.equal(stockAlertState(undefined), "none");
});
