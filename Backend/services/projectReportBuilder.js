// Builds the content of a project report from saved records. Read-only.
const Task = require("../models/Task");
const TaskProgress = require("../models/TaskProgress");
const TaskIssue = require("../models/TaskIssue");
const TaskActivity = require("../models/TaskActivity");
const Asset = require("../models/Asset");
const InventoryItem = require("../models/inventoryItem");
const InventoryStockMovement = require("../models/InventoryStockMovement");
const { getProjectLocation } = require("../utils/inventoryWorkflow");
const { EPSILON, round2, stockAlertState, summarizeMovementTotals } = require("../utils/inventoryWorkflowRules");
const { indiaDate } = require("../utils/labourLedger");
const { taskProgressPercent } = require("../utils/projectProgress");

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PHOTOS = 200;
const FINISHED_ISSUE_STATUSES = ["Resolved", "Closed"];

// India-time days as a [start, end) range of instants.
const periodOf = (from, to) => ({
  start: new Date(`${from}T00:00:00.000+05:30`),
  end: new Date(new Date(`${to}T00:00:00.000+05:30`).getTime() + DAY_MS)
});

const inPeriod = ({ start, end }) => ({ $gte: start, $lt: end });
const quantity = (value) => Number(value.toFixed(6));
const person = (user) => (user ? { _id: user._id, name: user.name } : null);

// Groups entries (oldest first) under their India-time day.
const groupByDay = (entries) => {
  const days = new Map();
  entries.forEach((entry) => {
    const date = indiaDate(entry.at);
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(entry);
  });
  return [...days].map(([date, items]) => ({ date, items }));
};

const fetchProgress = (scope, period) =>
  TaskProgress.find({ ...scope, createdAt: inPeriod(period) })
    .populate("updatedBy", "name")
    .sort({ createdAt: 1 })
    .lean();

// Each task as it stood at the end of the period.
const buildTaskUpdate = async ({ scope, period, now, progress }) => {
  const [tasks, laterProgress] = await Promise.all([
    Task.find({ ...scope, createdAt: { $lt: period.end } })
      .select("taskNumber title status progressQuantity totalQuantity progressUnitId startDate endDate completedAt")
      .populate("progressUnitId", "name abbreviation")
      .sort({ startDate: 1, createdAt: 1 })
      .lean(),
    TaskProgress.find({ ...scope, createdAt: { $gte: period.end }, noProgress: { $ne: true } })
      .select("taskId completedQuantity")
      .lean()
  ]);
  const totalByTask = (entries) => entries.reduce((totals, entry) => {
    const key = String(entry.taskId);
    return totals.set(key, (totals.get(key) || 0) + entry.completedQuantity);
  }, new Map());
  const doneInPeriod = totalByTask(progress);
  const doneLater = totalByTask(laterProgress);
  const asOf = now < period.end ? now : period.end;

  const summary = { total: tasks.length, completed: 0, inProgress: 0, pending: 0, delayed: 0, completedInPeriod: 0 };
  let percentTotal = 0;
  const items = tasks.map((task) => {
    const key = String(task._id);
    const progressQuantity = quantity(Math.max(0, (task.progressQuantity || 0) - (doneLater.get(key) || 0)));
    const status = doneLater.has(key) ? (progressQuantity > 0 ? "In Progress" : "Pending") : task.status;
    const progressPercent = taskProgressPercent({ status, progressQuantity, totalQuantity: task.totalQuantity });
    const isDelayed = Boolean(task.endDate) && task.endDate < asOf && status !== "Completed";

    percentTotal += progressPercent;
    if (status === "Completed") summary.completed += 1;
    else if (status === "In Progress") summary.inProgress += 1;
    else summary.pending += 1;
    if (isDelayed) summary.delayed += 1;
    if (status === "Completed" && task.completedAt && task.completedAt >= period.start) summary.completedInPeriod += 1;

    return {
      _id: task._id,
      taskNumber: task.taskNumber,
      title: task.title,
      status,
      progressPercent,
      isDelayed,
      doneInPeriod: quantity(doneInPeriod.get(key) || 0),
      progressQuantity,
      totalQuantity: task.totalQuantity ?? null,
      unit: task.progressUnitId
        ? { name: task.progressUnitId.name, abbreviation: task.progressUnitId.abbreviation }
        : null,
      startDate: task.startDate,
      endDate: task.endDate
    };
  });
  return {
    summary: { ...summary, completionPercent: tasks.length ? Math.round(percentTotal / tasks.length) : 0 },
    items
  };
};

// The typed note plus the progress updates submitted in the period.
const buildWorkDown = async ({ scope, progress, note, detailed }) => {
  const taskIds = [...new Set(progress.map((entry) => String(entry.taskId)))];
  const tasks = await Task.find({ ...scope, _id: { $in: taskIds } })
    .select("taskNumber title progressUnitId")
    .populate("progressUnitId", "name abbreviation")
    .lean();
  const taskById = new Map(tasks.map((task) => [String(task._id), task]));
  const entries = progress.filter((entry) => taskById.has(String(entry.taskId))).map((entry) => {
    const task = taskById.get(String(entry.taskId));
    return {
      at: entry.createdAt,
      task: { _id: task._id, taskNumber: task.taskNumber, title: task.title },
      completedQuantity: entry.completedQuantity,
      unit: task.progressUnitId?.abbreviation || task.progressUnitId?.name || "",
      noProgress: Boolean(entry.noProgress),
      description: entry.description || "",
      updatedBy: person(entry.updatedBy)
    };
  });
  return {
    note,
    summary: {
      updates: entries.filter((entry) => !entry.noProgress).length,
      noProgressUpdates: entries.filter((entry) => entry.noProgress).length,
      tasksWorkedOn: new Set(entries.filter((entry) => !entry.noProgress).map((entry) => String(entry.task._id))).size
    },
    ...(detailed ? { days: groupByDay(entries) } : {})
  };
};

// Status of an issue just before `at`, read from its status changes (oldest first).
const issueStatusAt = (issue, changes, at) => {
  const before = changes.filter((change) => change.createdAt < at).pop();
  if (before) return before.metadata.newStatus;
  return changes.length ? changes[0].metadata.previousStatus : issue.status;
};

const buildIssues = async ({ scope, period, now, note, detailed }) => {
  const [issues, activity] = await Promise.all([
    TaskIssue.find({ ...scope, createdAt: { $lt: period.end } })
      .select("title description status tags dueDate createdAt raisedBy assignedTo taskId")
      .populate("raisedBy assignedTo", "name")
      .populate("taskId", "taskNumber title")
      .sort({ createdAt: 1 })
      .lean(),
    TaskActivity.find({ ...scope, action: "ISSUE_STATUS_UPDATED" })
      .select("metadata createdAt")
      .sort({ createdAt: 1 })
      .lean()
  ]);
  const changesByIssue = new Map();
  activity.forEach((change) => {
    const key = String(change.metadata?.issueId);
    if (!changesByIssue.has(key)) changesByIssue.set(key, []);
    changesByIssue.get(key).push(change);
  });
  const asOf = now < period.end ? now : period.end;

  const summary = { raised: 0, resolved: 0, open: 0, overdue: 0 };
  const items = [];
  issues.forEach((issue) => {
    const changes = changesByIssue.get(String(issue._id)) || [];
    const status = issueStatusAt(issue, changes, period.end);
    const finished = FINISHED_ISSUE_STATUSES.includes(status);
    const raisedInPeriod = issue.createdAt >= period.start;
    const wasFinished = !raisedInPeriod &&
      FINISHED_ISSUE_STATUSES.includes(issueStatusAt(issue, changes, period.start));
    if (finished && wasFinished) return;

    const isOverdue = !finished && Boolean(issue.dueDate) && issue.dueDate < asOf;
    if (raisedInPeriod) summary.raised += 1;
    if (finished) summary.resolved += 1;
    else summary.open += 1;
    if (isOverdue) summary.overdue += 1;
    items.push({
      _id: issue._id,
      title: issue.title,
      ...(detailed ? { description: issue.description } : {}),
      status,
      tags: issue.tags || [],
      raisedInPeriod,
      isOverdue,
      createdAt: issue.createdAt,
      dueDate: issue.dueDate,
      raisedBy: person(issue.raisedBy),
      assignedTo: person(issue.assignedTo),
      task: issue.taskId
        ? { _id: issue.taskId._id, taskNumber: issue.taskId.taskNumber, title: issue.taskId.title }
        : null
    });
  });
  return { note, summary, items };
};

// Project gallery images and progress photos from the period, newest first.
const buildPhotos = async ({ scope, period, progress }) => {
  const assets = await Asset.find({ ...scope, assetType: "image", uploadedOn: inPeriod(period) })
    .select("imageKey originalName uploadedOn taskId")
    .lean();
  const photos = [
    ...assets.map((asset) => ({
      source: "gallery",
      key: asset.imageKey,
      name: asset.originalName || "",
      taskId: asset.taskId || null,
      at: asset.uploadedOn
    })),
    ...progress.flatMap((entry) => (entry.attachments || [])
      .filter((file) => file.mimeType?.startsWith("image/"))
      .map((file) => ({
        source: "progress",
        key: file.key,
        name: file.originalName || "",
        taskId: entry.taskId,
        at: entry.createdAt
      })))
  ];
  const unique = [...new Map(photos.map((photo) => [photo.key, photo])).values()]
    .sort((a, b) => b.at - a.at);
  return { total: unique.length, items: unique.slice(0, MAX_PHOTOS) };
};

/*
 * Stock at the project site. Closing and opening quantities are worked back
 * from the live balance, so opening + movements always equals closing.
 */
const buildInventory = async ({ project, period, detailed }) => {
  const empty = {
    summary: { materials: 0, lowStock: 0, addedValue: 0, usedValue: 0 },
    items: [],
    ...(detailed ? { days: [] } : {})
  };
  const location = await getProjectLocation(project);
  if (!location) return empty;

  const scope = { organizationId: project.organizationId, locationId: location._id };
  const [rows, movements] = await Promise.all([
    InventoryItem.find(scope)
      .select("materialId name unit availableQuantity minStockLevel")
      .populate("materialId", "name unit category")
      .lean(),
    InventoryStockMovement.find({ ...scope, createdAt: { $gte: period.start } })
      .select("materialId type direction quantity value comment createdBy createdAt")
      .populate("materialId", "name unit")
      .populate("createdBy", "name")
      .sort({ createdAt: 1, _id: 1 })
      .lean()
  ]);

  const statsByMaterial = new Map();
  const statsOf = (materialId) => {
    const key = String(materialId?._id || materialId);
    if (!statsByMaterial.has(key)) statsByMaterial.set(key, { later: 0, net: 0, quantities: {}, values: {}, moved: false });
    return statsByMaterial.get(key);
  };
  const periodMovements = [];
  movements.forEach((movement) => {
    const stats = statsOf(movement.materialId);
    const signed = movement.direction === "in" ? movement.quantity : -movement.quantity;
    if (movement.createdAt >= period.end) {
      stats.later += signed;
      return;
    }
    const key = `${movement.type}:${movement.direction}`;
    stats.moved = true;
    stats.net += signed;
    stats.quantities[key] = (stats.quantities[key] || 0) + movement.quantity;
    stats.values[key] = (stats.values[key] || 0) + movement.value;
    periodMovements.push(movement);
  });

  let addedValue = 0;
  let usedValue = 0;
  const items = rows.map((row) => {
    const stats = statsOf(row.materialId);
    const closing = quantity(row.availableQuantity - stats.later);
    const opening = quantity(closing - stats.net);
    const moved = summarizeMovementTotals(stats.quantities);
    const values = summarizeMovementTotals(stats.values);
    addedValue += values.added;
    usedValue += values.used;
    return {
      materialId: row.materialId?._id || null,
      name: row.materialId?.name || row.name || "",
      category: row.materialId?.category || "",
      unit: row.materialId?.unit || row.unit || "",
      opening,
      added: quantity(moved.added),
      used: quantity(moved.used),
      transferred: quantity(moved.transferred),
      issued: quantity(moved.issued),
      closing,
      usedValue: round2(values.used),
      minStockLevel: row.minStockLevel ?? null,
      isLowStock: stockAlertState({ availableQuantity: closing, minStockLevel: row.minStockLevel }) === "below",
      moved: stats.moved
    };
  })
    .filter((item) => item.moved || item.isLowStock || Math.abs(item.closing) > EPSILON)
    .map(({ moved, ...item }) => item)
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    summary: {
      materials: items.length,
      lowStock: items.filter((item) => item.isLowStock).length,
      addedValue: round2(addedValue),
      usedValue: round2(usedValue)
    },
    items,
    ...(detailed ? {
      days: groupByDay(periodMovements.map((movement) => ({
        at: movement.createdAt,
        material: movement.materialId?.name || "",
        unit: movement.materialId?.unit || "",
        type: movement.type,
        direction: movement.direction,
        quantity: movement.quantity,
        comment: movement.comment || "",
        createdBy: person(movement.createdBy)
      })))
    } : {})
  };
};

/*
 * `project` must already be authorized for the caller. Returns the project
 * details plus one entry per selected part.
 */
const buildProjectReport = async ({ project, type, from, to, parts, issuesNote = "", workDownNote = "", now = new Date() }) => {
  const scope = { organizationId: project.organizationId, projectId: project._id };
  const period = periodOf(from, to);
  const usesProgress = ["taskUpdate", "workDown", "photos"].some((part) => parts.includes(part));
  const progress = usesProgress ? await fetchProgress(scope, period) : [];
  const context = { project, scope, period, now, progress, detailed: type === "detailed" };
  const builders = {
    taskUpdate: () => buildTaskUpdate(context),
    photos: () => buildPhotos(context),
    issues: () => buildIssues({ ...context, note: issuesNote }),
    workDown: () => buildWorkDown({ ...context, note: workDownNote }),
    inventory: () => buildInventory(context)
  };
  const sections = await Promise.all(parts.map(async (part) => [part, await builders[part]()]));
  return {
    project: {
      title: project.title,
      status: project.status,
      startDate: project.startDate,
      endDate: project.endDate
    },
    ...Object.fromEntries(sections)
  };
};

module.exports = { buildProjectReport };
