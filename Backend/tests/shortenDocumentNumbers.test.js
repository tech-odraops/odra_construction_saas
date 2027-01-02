const assert = require("node:assert/strict");
const test = require("node:test");

const { shortenField, shortenNumber, shortenPayments } = require("../scripts/shortenDocumentNumbers");

test("only automatic six-digit numbers are shortened", () => {
  const cases = {
    GRN000001: "GRN001", "PO-2026-27-000005": "PO-2026-27-005", ADV000012: "ADV012",
    PAY000003: "PAM003", TSK000004: "TSK004", GRN001234: "GRN1234", GRN001: "GRN001", "MY-PO-000001": "MY-PO-000001", "": ""
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(shortenNumber(from), to);
  assert.equal(shortenNumber(undefined), undefined);
});

test("a preview saves nothing and a taken number is kept", async (t) => {
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  const updates = [];
  const collection = (docs) => ({
    find: () => ({ toArray: async () => docs }),
    updateOne: async (filter, update) => updates.push([filter._id, update.$set])
  });
  const receipts = collection([
    { _id: 1, organizationId: "a", grnNumber: "GRN000001" },
    { _id: 2, organizationId: "b", grnNumber: "GRN000001" },
    { _id: 3, organizationId: "a", grnNumber: "GRN000002" },
    { _id: 4, organizationId: "a", grnNumber: "GRN002" }
  ]);
  const payments = collection([{ _id: 5, advances: [{ _id: 6, paymentNumber: "ADV000001" }, { _id: 7, paymentNumber: "" }] }]);

  assert.equal(await shortenField(receipts, "grnNumber", false), 2);
  assert.equal(await shortenPayments(payments, false), 1);
  assert.deepEqual(updates, []);
  await shortenField(receipts, "grnNumber", true);
  await shortenPayments(payments, true);
  assert.deepEqual(updates, [[1, { grnNumber: "GRN001" }], [2, { grnNumber: "GRN001" }], [5, { "advances.$.paymentNumber": "ADV001" }]]);
});
