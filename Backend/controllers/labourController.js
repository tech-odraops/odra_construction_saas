const mongoose = require("mongoose");
const Labour = require("../models/Labour");
const LabourAttendance = require("../models/LabourAttendance");
const LabourPayment = require("../models/LabourPayment");
const { getAuthorizedProject } = require("../utils/inventoryWorkflow");
const { emitToRooms } = require("../utils/socketRooms");
const {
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
} = require("../utils/labourLedger");

const MAX_AMOUNT = 100000000;
const MAX_RECORDS = 500;
const MAX_RANGE_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

class LabourError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fail = (status, message) => {
  throw new LabourError(status, message);
};

// Wraps a handler so every failure gets the same JSON shape.
const handle = (fallback, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof LabourError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error?.name === "VersionError" || error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This record was changed by someone else. Reload and try again."
      });
    }
    if (error?.name === "ValidationError" || error?.name === "CastError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error(fallback, error);
    return res.status(500).json({ success: false, message: fallback });
  }
};

// ---------- access ----------

const loadProject = async (projectId, user) => {
  const { project, error } = await getAuthorizedProject(projectId, user);
  if (error) fail(error.status, error.message);
  return project;
};

// The project always comes from the stored labour record, never from the request.
const loadLabour = async (labourId, user) => {
  if (!mongoose.isValidObjectId(labourId)) fail(400, "Invalid labour ID");
  const labour = await Labour.findOne({ _id: labourId, organizationId: user.organizationId });
  if (!labour) fail(404, "Labour not found");
  const project = await loadProject(labour.projectId, user);
  return { labour, project };
};

const requireOpenProject = (project) => {
  if (project.status === "Completed") fail(400, "Project is completed");
};

const ledgerDates = (project) => ({
  today: indiaDate(),
  closedOn: project.status === "Completed" && project.endDate ? indiaDate(project.endDate) : null
});

// ---------- input ----------

const readText = (value, label, max, { required = false } = {}) => {
  if (value !== undefined && value !== null && typeof value !== "string") fail(400, `${label} must be text`);
  const text = (value || "").trim();
  if (required && !text) fail(400, `${label} is required`);
  if (text.length > max) fail(400, `${label} can be at most ${max} characters`);
  return text;
};

// A number with at most 2 decimals; accepts numeric strings from form fields.
const readNumber = (value, label, { min = 0, above = false, max = MAX_AMOUNT } = {}) => {
  const isNumeric = typeof value === "number" || (typeof value === "string" && value.trim() !== "");
  const number = isNumeric ? Number(value) : NaN;
  if (!Number.isFinite(number)) fail(400, `${label} must be a number`);
  if (above ? number <= min : number < min) {
    fail(400, `${label} must be ${above ? "more than" : "at least"} ${min}`);
  }
  if (number > max) fail(400, `${label} can be at most ${max}`);
  if (Math.abs(number * 100 - Math.round(number * 100)) > 1e-4) {
    fail(400, `${label} can have at most 2 decimal places`);
  }
  return number;
};

const readChoice = (value, label, choices) => {
  if (!choices.includes(value)) fail(400, `${label} must be one of: ${choices.join(", ")}`);
  return value;
};

// A real calendar day that is not in the future (India time).
const readPastDate = (value, label) => {
  if (!isDateKey(value)) fail(400, `${label} must be a valid date (YYYY-MM-DD)`);
  if (value > indiaDate()) fail(400, `${label} can't be in the future`);
  return value;
};

const isEmpty = (value) => value === undefined || value === null || value === "";

// Fields missing from an update keep their current value.
const readWage = (body, current = {}) => {
  const pick = (key, fallback) => (body[key] === undefined ? current[key] ?? fallback : body[key]);
  const overtimeWage = pick("overtimeWage", 0);
  return {
    wageType: readChoice(pick("wageType"), "Wage type", WAGE_TYPES),
    wage: readNumber(pick("wage"), "Labour wage", { above: true }),
    workingHours: readNumber(pick("workingHours", 8), "Working hours", { above: true, max: 24 }),
    overtimeWage: isEmpty(overtimeWage) ? 0 : readNumber(overtimeWage, "Overtime wage")
  };
};

const readListFilters = (query, user) => {
  const search = readText(query.search, "Search", 100).toLowerCase();
  const wageType = isEmpty(query.wageType) ? null : readChoice(query.wageType, "Wage type", WAGE_TYPES);
  const mine = query.mine === "true";
  return (labour) =>
    (!search || labour.name.toLowerCase().includes(search) || (labour.labourType || "").toLowerCase().includes(search)) &&
    (!wageType || currentWage(labour).wageType === wageType) &&
    (!mine || String(labour.createdBy) === String(user.User_id));
};

// ---------- output ----------

const labourView = (labour) => {
  const wage = currentWage(labour);
  return {
    _id: labour._id,
    projectId: labour.projectId,
    name: labour.name,
    labourType: labour.labourType || "",
    status: labour.status,
    wageType: wage.wageType,
    wage: wage.wage,
    overtimeWage: wage.overtimeWage,
    workingHours: wage.workingHours,
    joiningDate: labour.activePeriods[0].from,
    createdBy: labour.createdBy
  };
};

const paymentView = (payment) => ({
  _id: payment._id,
  labourId: payment.labourId,
  date: payment.date,
  type: payment.type,
  amount: payment.amount,
  overtimeHours: payment.overtimeHours ?? null,
  overtimeRate: payment.overtimeRate ?? null,
  remark: payment.remark || "",
  createdBy: payment.createdBy,
  createdAt: payment.createdAt
});

const countStatuses = (records) => {
  const counts = { present: 0, halfDay: 0, absent: 0 };
  records.forEach((record) => {
    counts[record.status] += 1;
  });
  return counts;
};

const countOnSite = (project, date) =>
  LabourAttendance.countDocuments({
    organizationId: project.organizationId,
    projectId: project._id,
    date,
    status: { $in: ["present", "halfDay"] }
  });

const groupByLabour = (docs) => {
  const groups = new Map();
  docs.forEach((doc) => {
    const key = String(doc.labourId);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(doc);
  });
  return groups;
};

// Balances and last payment for labour of one project, keyed by labour ID.
const loadBalances = async (project, labourList) => {
  const filter = {
    organizationId: project.organizationId,
    projectId: project._id,
    labourId: { $in: labourList.map((labour) => labour._id) }
  };
  const [attendance, payments] = await Promise.all([
    LabourAttendance.find({ ...filter, status: { $ne: "absent" } }).select("labourId date status").lean(),
    LabourPayment.find(filter).sort({ date: -1, createdAt: -1 }).lean()
  ]);
  const attendanceByLabour = groupByLabour(attendance);
  const paymentsByLabour = groupByLabour(payments);
  const dates = ledgerDates(project);

  return new Map(labourList.map((labour) => {
    const key = String(labour._id);
    const own = paymentsByLabour.get(key) || [];
    const last = own.find((payment) => payment.amount > 0);
    return [key, {
      ...labourBalance(labour, attendanceByLabour.get(key) || [], own, dates),
      lastPaidAmount: last ? last.amount : 0,
      lastPaidDate: last ? last.date : null
    }];
  }));
};

const balanceOf = async (project, labour) =>
  (await loadBalances(project, [labour])).get(String(labour._id));

const emitLabourUpdated = (req, labour) =>
  emitToRooms(req.app.get("io"), "labour:updated", {
    projectId: labour.projectId,
    labourId: labour._id
  }, { projectId: labour.projectId });

// ---------- labour ----------

// POST /labour/projects/:projectId
exports.createLabour = handle("Failed to add labour", async (req, res) => {
  const body = req.body || {};
  const project = await loadProject(req.params.projectId, req.user);
  requireOpenProject(project);

  const name = readText(body.name, "Name", 100, { required: true });
  const labourType = readText(body.labourType, "Labour type", 60);
  const wage = readWage(body);
  const joiningDate = isEmpty(body.joiningDate) ? indiaDate() : readPastDate(body.joiningDate, "Joining date");

  const labour = await Labour.create({
    organizationId: project.organizationId,
    projectId: project._id,
    name,
    labourType,
    wageHistory: [{ ...wage, effectiveFrom: joiningDate }],
    activePeriods: [{ from: joiningDate, to: null }],
    createdBy: req.user.User_id
  });

  emitLabourUpdated(req, labour);
  return res.status(201).json({ success: true, labour: labourView(labour) });
});

// GET /labour/:labourId
exports.getLabour = handle("Failed to load labour details", async (req, res) => {
  const { labour, project } = await loadLabour(req.params.labourId, req.user);
  return res.status(200).json({
    success: true,
    labour: labourView(labour),
    summary: await balanceOf(project, labour)
  });
});

// PATCH /labour/:labourId — a wage change applies from today; earlier days keep the old wage.
exports.updateLabour = handle("Failed to update labour", async (req, res) => {
  const body = req.body || {};
  const { labour, project } = await loadLabour(req.params.labourId, req.user);
  requireOpenProject(project);

  if (body.name !== undefined) labour.name = readText(body.name, "Name", 100, { required: true });
  if (body.labourType !== undefined) labour.labourType = readText(body.labourType, "Labour type", 60);

  if (!isEmpty(body.joiningDate) && body.joiningDate !== labour.activePeriods[0].from) {
    const joiningDate = readPastDate(body.joiningDate, "Joining date");
    const firstPeriod = labour.activePeriods[0];
    if (firstPeriod.to && joiningDate > firstPeriod.to) {
      fail(400, "Joining date can't be after the labour was marked inactive");
    }
    const hasEarlierAttendance = await LabourAttendance.exists({
      labourId: labour._id,
      organizationId: labour.organizationId,
      date: { $lt: joiningDate }
    });
    if (hasEarlierAttendance) fail(400, "Attendance is already marked before this joining date");
    firstPeriod.from = joiningDate;
  }

  const current = currentWage(labour);
  const next = readWage(body, current);
  if (Object.keys(next).some((key) => next[key] !== current[key])) {
    const today = indiaDate();
    // Fixing the wage on the day it was entered replaces it instead of adding a change.
    const enteredToday = current.effectiveFrom === today || indiaDate(labour.createdAt) === today;
    if (enteredToday) Object.assign(current, next);
    else labour.wageHistory.push({ ...next, effectiveFrom: today });
  }

  labour.updatedBy = req.user.User_id;
  await labour.save();

  emitLabourUpdated(req, labour);
  return res.status(200).json({
    success: true,
    labour: labourView(labour),
    summary: await balanceOf(project, labour)
  });
});

// PATCH /labour/:labourId/status — inactive from tomorrow; today still counts.
exports.updateLabourStatus = handle("Failed to update labour status", async (req, res) => {
  const { labour, project } = await loadLabour(req.params.labourId, req.user);
  const status = readChoice(req.body?.status, "Status", ["active", "inactive"]);
  requireOpenProject(project);

  if (labour.status !== status) {
    const today = indiaDate();
    const lastPeriod = labour.activePeriods[labour.activePeriods.length - 1];
    if (status === "inactive") lastPeriod.to = today;
    else if (lastPeriod.to === today) lastPeriod.to = null;
    else labour.activePeriods.push({ from: today, to: null });
    labour.status = status;
    labour.updatedBy = req.user.User_id;
    await labour.save();
    emitLabourUpdated(req, labour);
  }

  return res.status(200).json({ success: true, labour: labourView(labour) });
});

// ---------- attendance ----------

// GET /labour/projects/:projectId/attendance?date=
exports.getDailyAttendance = handle("Failed to load attendance", async (req, res) => {
  const project = await loadProject(req.params.projectId, req.user);
  const today = indiaDate();
  const date = isEmpty(req.query.date) ? today : readPastDate(req.query.date, "Date");
  const matches = readListFilters(req.query, req.user);
  const wanted = isEmpty(req.query.attendanceStatus)
    ? null
    : readChoice(req.query.attendanceStatus, "Attendance status", [...ATTENDANCE_STATUSES, "unmarked"]);

  const filter = { organizationId: project.organizationId, projectId: project._id };
  const [labourList, records] = await Promise.all([
    Labour.find(filter).sort({ name: 1, _id: 1 }).lean(),
    LabourAttendance.find({ ...filter, date }).select("labourId status").lean()
  ]);
  const statusByLabour = new Map(records.map((record) => [String(record.labourId), record.status]));

  // Labour marked inactive leaves today's list at once, unless already marked today.
  const labour = labourList
    .filter((item) =>
      statusByLabour.has(String(item._id)) ||
      (isActiveOn(item, date) && (date !== today || item.status === "active")))
    .filter(matches)
    .map((item) => ({ ...labourView(item), attendanceStatus: statusByLabour.get(String(item._id)) || null }))
    .filter((item) => !wanted || (item.attendanceStatus || "unmarked") === wanted);

  const counts = countStatuses(records);
  return res.status(200).json({
    success: true,
    date,
    labourOnSite: counts.present + counts.halfDay,
    counts,
    labour
  });
});

// PUT /labour/projects/:projectId/attendance  { date, records: [{ labourId, status }] }
// Only the labour in `records` is changed. Marking again corrects the day.
exports.markAttendance = handle("Failed to mark attendance", async (req, res) => {
  const body = req.body || {};
  const project = await loadProject(req.params.projectId, req.user);
  requireOpenProject(project);
  const date = readPastDate(body.date, "Date");

  const { records } = body;
  if (!Array.isArray(records) || !records.length) fail(400, "Choose at least one labour to mark");
  if (records.length > MAX_RECORDS) fail(400, `Mark at most ${MAX_RECORDS} labour at a time`);
  records.forEach((record) => {
    if (typeof record?.labourId !== "string" || !mongoose.isValidObjectId(record.labourId)) {
      fail(400, "Invalid labour ID");
    }
    readChoice(record.status, "Attendance status", ATTENDANCE_STATUSES);
  });
  const ids = [...new Set(records.map((record) => record.labourId))];
  if (ids.length !== records.length) fail(400, "Each labour can be marked only once per request");

  const labourList = await Labour.find({
    _id: { $in: ids },
    organizationId: project.organizationId,
    projectId: project._id
  }).lean();
  if (labourList.length !== ids.length) fail(404, "Labour not found in this project");

  const unavailable = labourList.find((labour) => !isActiveOn(labour, date));
  if (unavailable) {
    const joined = unavailable.activePeriods[0].from;
    fail(400, date < joined
      ? `${unavailable.name} joined on ${joined}. Change the joining date to mark an earlier day`
      : `${unavailable.name} was inactive on ${date}`);
  }

  await LabourAttendance.bulkWrite(records.map(({ labourId, status }) => ({
    updateOne: {
      filter: { labourId, date },
      update: {
        $set: { status, markedBy: req.user.User_id },
        $setOnInsert: { organizationId: project.organizationId, projectId: project._id }
      },
      upsert: true
    }
  })));

  emitToRooms(req.app.get("io"), "attendance:updated", { projectId: project._id, date }, { projectId: project._id });
  return res.status(200).json({
    success: true,
    date,
    labourOnSite: await countOnSite(project, date),
    records: records.map(({ labourId, status }) => ({ labourId, status }))
  });
});

// GET /labour/:labourId/attendance?from=&to= — defaults to this month so far.
exports.getLabourAttendance = handle("Failed to load labour attendance", async (req, res) => {
  const { labour } = await loadLabour(req.params.labourId, req.user);
  const to = isEmpty(req.query.to) ? indiaDate() : req.query.to;
  if (!isDateKey(to)) fail(400, "To date must be a valid date (YYYY-MM-DD)");
  const from = isEmpty(req.query.from) ? `${to.slice(0, 8)}01` : req.query.from;
  if (!isDateKey(from)) fail(400, "From date must be a valid date (YYYY-MM-DD)");
  if (from > to) fail(400, "From date can't be after the to date");
  if ((new Date(to) - new Date(from)) / DAY_MS >= MAX_RANGE_DAYS) {
    fail(400, `Choose a duration of at most ${MAX_RANGE_DAYS} days`);
  }

  const records = await LabourAttendance.find({
    labourId: labour._id,
    organizationId: labour.organizationId,
    date: { $gte: from, $lte: to }
  }).sort({ date: -1 }).lean();

  return res.status(200).json({
    success: true,
    from,
    to,
    counts: countStatuses(records),
    records: records.map((record) => {
      const wage = wageOn(labour, record.date);
      return {
        _id: record._id,
        date: record.date,
        status: record.status,
        wageType: wage.wageType,
        wage: wage.wage,
        // Monthly labour earns by month, so a single day has no amount.
        earned: wage.wageType === "daily" ? toRupees(dayEarningPaise(labour, record)) : null
      };
    })
  });
});

// ---------- payables ----------

// GET /labour/projects/:projectId/payables — inactive labour stays listed so dues can be cleared.
exports.getPayables = handle("Failed to load payables", async (req, res) => {
  const project = await loadProject(req.params.projectId, req.user);
  const matches = readListFilters(req.query, req.user);
  const filter = { organizationId: project.organizationId, projectId: project._id };
  if (!isEmpty(req.query.status)) {
    filter.status = readChoice(req.query.status, "Status", ["active", "inactive"]);
  }

  const labourList = (await Labour.find(filter).sort({ name: 1, _id: 1 }).lean()).filter(matches);
  const [balances, labourOnSite] = await Promise.all([
    loadBalances(project, labourList),
    countOnSite(project, indiaDate())
  ]);

  return res.status(200).json({
    success: true,
    labourOnSite,
    labour: labourList.map((labour) => ({ ...labourView(labour), ...balances.get(String(labour._id)) }))
  });
});

// GET /labour/:labourId/payments?type=advance
exports.getPayments = handle("Failed to load payments", async (req, res) => {
  const { labour } = await loadLabour(req.params.labourId, req.user);
  const filter = { labourId: labour._id, organizationId: labour.organizationId };
  if (!isEmpty(req.query.type)) filter.type = readChoice(req.query.type, "Type", PAYMENT_TYPES);
  const payments = await LabourPayment.find(filter).sort({ date: -1, createdAt: -1 }).lean();
  return res.status(200).json({ success: true, payments: payments.map(paymentView) });
});

// POST /labour/:labourId/payments  { date, type, amount, overtimeHours?, remark? }
// Allowed for inactive labour and completed projects, so dues can still be cleared.
exports.addPayment = handle("Failed to save payment", async (req, res) => {
  const body = req.body || {};
  const { labour, project } = await loadLabour(req.params.labourId, req.user);

  const date = readPastDate(body.date, "Payment date");
  const type = readChoice(body.type, "Type", PAYMENT_TYPES);
  // Wages can't be paid for days before joining; an advance can be given earlier.
  const joiningDate = labour.activePeriods[0].from;
  if (type !== "advance" && date < joiningDate) {
    fail(400, `${labour.name} joined on ${joiningDate}. Only an advance can be dated earlier`);
  }
  const isOvertime = type === "overtime";
  // Overtime can be recorded now and paid later, so its amount may be 0.
  const amount = readNumber(body.amount, "Paid amount", { above: !isOvertime });
  const remark = readText(body.remark, "Remark", 500);

  let overtimeHours = null;
  let overtimeRate = null;
  if (isOvertime) {
    overtimeHours = readNumber(body.overtimeHours, "Overtime hours", { above: true, max: 1000 });
    overtimeRate = wageOn(labour, date).overtimeWage;
    if (!overtimeRate) fail(400, `Set an overtime wage for ${labour.name} first`);
  } else if (!isEmpty(body.overtimeHours)) {
    fail(400, "Overtime hours can be entered only for an overtime payment");
  }

  const payment = await LabourPayment.create({
    organizationId: labour.organizationId,
    projectId: labour.projectId,
    labourId: labour._id,
    date,
    type,
    amount,
    overtimeHours,
    overtimeRate,
    remark,
    createdBy: req.user.User_id
  });

  emitLabourUpdated(req, labour);
  return res.status(201).json({
    success: true,
    payment: paymentView(payment),
    summary: await balanceOf(project, labour)
  });
});

// Everything earned so far per labourer, for GET /projects/:projectId/wages.
exports.getProjectLabourWages = async (project) => {
  const labourList = await Labour.find({
    organizationId: project.organizationId,
    projectId: project._id
  }).sort({ name: 1, _id: 1 }).lean();
  const balances = await loadBalances(project, labourList);
  return labourList.map((labour) => ({
    workerId: labour._id,
    name: labour.name,
    payoutType: currentWage(labour).wageType,
    totalWage: balances.get(String(labour._id)).totalEarned
  }));
};
