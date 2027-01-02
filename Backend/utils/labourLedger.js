// Labour wage and balance rules. Pure functions: no database access.
// Dates are "YYYY-MM-DD" strings, so they compare correctly as text.
const TIME_ZONE = "Asia/Kolkata";
const WAGE_TYPES = ["daily", "monthly"];
const ATTENDANCE_STATUSES = ["present", "halfDay", "absent"];
const PAYMENT_TYPES = ["daily", "monthly", "overtime", "advance"];

const indiaDate = (value = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date(value));

const isDateKey = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

// Money is added up in whole paise to avoid floating point drift.
const toPaise = (rupees) => Math.round((Number(rupees) || 0) * 100);
const toRupees = (paise) => paise / 100;

const currentWage = (labour) => labour.wageHistory[labour.wageHistory.length - 1];

// The wage in force on a day: the latest change made on or before it.
const wageOn = (labour, date) => {
  let match = labour.wageHistory[0];
  for (const entry of labour.wageHistory) {
    if (entry.effectiveFrom <= date) match = entry;
  }
  return match;
};

const isActiveOn = (labour, date) =>
  labour.activePeriods.some((period) => period.from <= date && (!period.to || date <= period.to));

// Daily wage earned on one marked day. Monthly labour earns by month, not by day.
const dayEarningPaise = (labour, { date, status }) => {
  const wage = wageOn(labour, date);
  if (wage.wageType !== "daily") return 0;
  if (status === "present") return toPaise(wage.wage);
  if (status === "halfDay") return Math.round(toPaise(wage.wage) / 2);
  return 0;
};

const overtimePaise = (payment) =>
  payment.type === "overtime" ? Math.round(toPaise(payment.overtimeRate) * (payment.overtimeHours || 0)) : 0;

/*
 * Monthly wages that have fallen due. A month falls due on its last day.
 * Absent days are not deducted; days before joining, while inactive, or after
 * the project closed are not paid (wage × paid days ÷ days in the month).
 */
const monthlyEarningPaise = (labour, { today, closedOn = null }) => {
  if (!labour.wageHistory.some((entry) => entry.wageType === "monthly")) return 0;

  let total = 0;
  let [year, month] = labour.activePeriods[0].from.split("-").map(Number);
  for (;;) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const prefix = `${year}-${String(month).padStart(2, "0")}`;
    if (`${prefix}-${daysInMonth}` > today) return total;
    if (closedOn && `${prefix}-01` > closedOn) return total;

    let sum = 0;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${prefix}-${String(day).padStart(2, "0")}`;
      if ((closedOn && date > closedOn) || !isActiveOn(labour, date)) continue;
      const wage = wageOn(labour, date);
      if (wage.wageType === "monthly") sum += toPaise(wage.wage);
    }
    total += Math.round(sum / daysInMonth);

    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
};

// One running balance: earned − paid. Positive is due, negative is advance left.
const labourBalance = (labour, attendance, payments, { today, closedOn = null }) => {
  const earned =
    attendance.reduce((sum, record) => sum + dayEarningPaise(labour, record), 0) +
    payments.reduce((sum, payment) => sum + overtimePaise(payment), 0) +
    monthlyEarningPaise(labour, { today, closedOn });
  const paid = payments.reduce((sum, payment) => sum + toPaise(payment.amount), 0);
  const balance = earned - paid;
  return {
    totalEarned: toRupees(earned),
    totalPaid: toRupees(paid),
    totalDue: toRupees(Math.max(balance, 0)),
    advanceLeft: toRupees(Math.max(-balance, 0))
  };
};

module.exports = {
  WAGE_TYPES,
  ATTENDANCE_STATUSES,
  PAYMENT_TYPES,
  indiaDate,
  isDateKey,
  toRupees,
  currentWage,
  wageOn,
  isActiveOn,
  dayEarningPaise,
  labourBalance
};
