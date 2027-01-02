const assert = require("node:assert/strict");
const test = require("node:test");
const { indiaDate, isDateKey, isActiveOn, labourBalance, wageOn } = require("../utils/labourLedger");

const labour = ({ wages, periods = [{ from: "2026-12-01", to: null }] }) => ({
  wageHistory: wages.map((wage) => ({ overtimeWage: 0, workingHours: 8, effectiveFrom: periods[0].from, ...wage })),
  activePeriods: periods
});
const daily = labour({ wages: [{ wageType: "daily", wage: 500 }] });
const mark = (date, status) => ({ date, status });
const pay = (amount, extra = {}) => ({ type: "daily", amount, ...extra });
const earned = (item, today, extra = {}) => labourBalance(item, [], [], { today, ...extra }).totalEarned;

test("follows the day by day example agreed with the client", () => {
  const today = "2026-12-31";
  const days = [mark("2026-12-07", "present"), mark("2026-12-08", "present"), mark("2026-12-09", "halfDay")];
  const payments = [];
  const check = (totalDue, advanceLeft) => {
    const balance = labourBalance(daily, days, payments, { today });
    assert.deepEqual([balance.totalDue, balance.advanceLeft], [totalDue, advanceLeft]);
  };
  check(1250, 0);
  payments.push(pay(1000));
  check(250, 0);
  days.push(mark("2026-12-10", "absent"));
  check(250, 0);
  payments.push(pay(1250, { type: "advance" }));
  check(0, 1000);
  days.push(mark("2026-12-12", "present"));
  check(0, 500);
  days.push(mark("2026-12-14", "present"));
  check(0, 0);
  days.push(mark("2026-12-15", "present"));
  check(500, 0);
});

test("old days keep the old wage after a change", () => {
  const item = labour({ wages: [
    { wageType: "daily", wage: 500 },
    { wageType: "daily", wage: 600, effectiveFrom: "2026-12-10" }
  ] });
  assert.equal(wageOn(item, "2026-12-09").wage, 500);
  assert.equal(wageOn(item, "2026-12-10").wage, 600);
  const days = [mark("2026-12-09", "present"), mark("2026-12-10", "present")];
  assert.equal(labourBalance(item, days, [], { today: "2026-12-10" }).totalEarned, 1100);
});

test("overtime adds hours × rate, and unpaid overtime stays due", () => {
  const overtime = pay(200, { type: "overtime", overtimeHours: 3, overtimeRate: 75 });
  assert.equal(labourBalance(daily, [], [overtime], { today: "2026-12-10" }).totalDue, 25);
});

test("a monthly wage falls due on the last day of the month, without absent deductions", () => {
  const item = labour({ wages: [{ wageType: "monthly", wage: 15000 }] });
  assert.equal(earned(item, "2026-12-30"), 0);
  assert.equal(earned(item, "2026-12-31"), 15000);
  assert.equal(earned(item, "2027-01-30"), 15000);
  assert.equal(earned(item, "2027-02-28"), 45000);
  const absent = labourBalance(item, [mark("2026-12-05", "absent")], [], { today: "2026-12-31" });
  assert.equal(absent.totalEarned, 15000);
});

test("a mid-month joiner is paid only for the days since joining", () => {
  const item = labour({
    wages: [{ wageType: "monthly", wage: 15500 }],
    periods: [{ from: "2026-12-22", to: null }]
  });
  assert.equal(earned(item, "2026-12-31"), 5000);
});

test("a monthly wage skips inactive days and stops when the project closes", () => {
  const wages = [{ wageType: "monthly", wage: 31000 }];
  const paused = labour({ wages, periods: [{ from: "2026-12-01", to: "2026-12-10" }, { from: "2026-12-21", to: null }] });
  assert.equal(isActiveOn(paused, "2026-12-10"), true);
  assert.equal(isActiveOn(paused, "2026-12-11"), false);
  assert.equal(earned(paused, "2026-12-31"), 21000);
  assert.equal(earned(labour({ wages }), "2027-03-31", { closedOn: "2026-12-15" }), 15000);
});

test("a monthly wage changed mid-month pays each rate for its own days", () => {
  const item = labour({ wages: [
    { wageType: "monthly", wage: 31000 },
    { wageType: "monthly", wage: 62000, effectiveFrom: "2026-12-31" }
  ] });
  assert.equal(earned(item, "2026-12-31"), 32000);
});

test("adds money without floating point drift", () => {
  const days = Array.from({ length: 3 }, (_, index) => mark(`2026-12-0${index + 1}`, "present"));
  const item = labour({ wages: [{ wageType: "daily", wage: 0.1 }] });
  assert.equal(labourBalance(item, days, [], { today: "2026-12-31" }).totalEarned, 0.3);
});

test("dates use India time and must be real days", () => {
  assert.equal(indiaDate("2026-12-21T18:30:00.000Z"), "2026-12-22");
  assert.equal(indiaDate("2026-12-21T18:29:59.000Z"), "2026-12-21");
  assert.equal(isDateKey("2026-02-30"), false);
  assert.equal(isDateKey("2026-02-28"), true);
});
