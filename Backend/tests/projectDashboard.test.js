const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const Project = require("../models/project");
const Task = require("../models/Task");
const TaskIssue = require("../models/TaskIssue");
const InventoryItem = require("../models/inventoryItem");
const InventoryLocation = require("../models/InventoryLocation");
const dashboard = require("../controllers/projectDashboardController");
const { getProjectDashboard } = dashboard;

const id = () => new mongoose.Types.ObjectId().toString();
const ORG = id();
const PROJECT = id();
const FOUNDER = id();
const ENGINEER = id();
const OUTSIDER = id();
const LOCATION = id();
const DAY = 24 * 60 * 60 * 1000;

// Chainable query stub: every builder method returns itself; awaiting it gives the result.
const chain = (result) => {
  const query = {};
  for (const method of ["select", "populate", "sort", "lean", "session"]) query[method] = () => query;
  query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return query;
};

const project = {
  _id: PROJECT, organizationId: ORG, title: "Tower A", status: "Ongoing",
  startDate: new Date(Date.now() - 30 * DAY), endDate: new Date(Date.now() + 12 * DAY),
  contractor: FOUNDER, siteEngineers: [ENGINEER]
};

const tasks = [
  { _id: id(), taskNumber: "T1", title: "Excavation", status: "Completed", progressQuantity: 10, totalQuantity: 10 },
  { _id: id(), taskNumber: "T2", title: "Brickwork", status: "In Progress", progressQuantity: 85, totalQuantity: 100 },
  { _id: id(), taskNumber: "T3", title: "Plumbing", status: "In Progress", progressQuantity: 3, totalQuantity: 5, endDate: new Date(Date.now() - DAY) },
  { _id: id(), taskNumber: "T4", title: "Painting", status: "Pending", progressQuantity: 0, totalQuantity: null }
];

const issues = [
  { _id: id(), title: "Pump failure", status: "Open", dueDate: new Date(Date.now() - DAY), assignedTo: { _id: ENGINEER, name: "Jitu" }, taskId: { _id: tasks[1]._id, title: "Brickwork", taskNumber: "T2" } },
  { _id: id(), title: "Delivery delay", status: "In Progress", dueDate: null, assignedTo: null, taskId: null }
];

const stock = [
  { _id: id(), materialId: { _id: id(), name: "Aggregate", unit: "cu.m" }, availableQuantity: 15, minStockLevel: 5 },
  { _id: id(), materialId: { _id: id(), name: "Sand", unit: "doz" }, availableQuantity: 0.5, minStockLevel: 1 },
  { _id: id(), materialId: { _id: id(), name: "Cement", unit: "Bags" }, availableQuantity: 45, minStockLevel: 200 },
  { _id: id(), materialId: { _id: id(), name: "Rebar", unit: "Tons" }, availableQuantity: 2.4, minStockLevel: null }
];

let calls;
test.beforeEach(() => {
  calls = {};
  Project.findOne = (filter) => {
    calls.project = filter;
    return chain(String(filter._id) === PROJECT && String(filter.organizationId) === ORG ? project : null);
  };
  InventoryLocation.findOne = () => chain({ _id: LOCATION, type: "project_site", projectId: PROJECT });
  Task.find = (filter) => { calls.task = filter; return chain(tasks); };
  TaskIssue.find = (filter) => { calls.issue = filter; return chain(issues); };
  InventoryItem.find = (filter) => { calls.stock = filter; return chain(stock); };
});

const run = async ({ user, params = { projectId: PROJECT }, query = {}, handler = getProjectDashboard }) => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  await handler({ user, params, query }, res);
  return res;
};

const founder = { User_id: FOUNDER, organizationId: ORG, role: "Founder" };

test("builds every dashboard section for the project owner", async () => {
  const res = await run({ user: founder });
  assert.equal(res.statusCode, 200);
  const body = res.body;

  // (100 + 85 + 60 + 0) / 4 = 61.25
  assert.deepEqual(body.overallCompletion, {
    completionPercent: 61, completedTasks: 1, totalTasks: 4, daysLeft: 12, isOverdue: false
  });
  assert.deepEqual(body.taskProgress.summary, { total: 4, completed: 1, inProgress: 2, pending: 1, delayed: 1 });
  assert.deepEqual(body.taskProgress.items.map((t) => [t.title, t.progressPercent, t.isDelayed]), [
    ["Excavation", 100, false], ["Brickwork", 85, false], ["Plumbing", 60, true], ["Painting", 0, false]
  ]);

  assert.deepEqual(body.stockAlerts.summary, {
    totalMaterials: 4, lowStockCount: 2, outOfStockCount: 0, lowStockNames: ["Cement", "Sand"]
  });
  assert.deepEqual(body.stockAlerts.items.map((s) => [s.name, s.alertState]), [
    ["Cement", "below"], ["Sand", "below"], ["Aggregate", "above"], ["Rebar", "none"]
  ]);

  assert.deepEqual(body.activeIssues.summary, { total: 2, open: 1, inProgress: 1, overdue: 1 });
  assert.equal(body.activeIssues.items[0].assignedTo.name, "Jitu");
  assert.equal(body.activeIssues.items[1].task, null);

  // Every query is scoped to the caller's organization and this project.
  assert.equal(String(calls.project.organizationId), ORG);
  assert.equal(String(calls.task.organizationId), ORG);
  assert.equal(String(calls.issue.organizationId), ORG);
  assert.deepEqual(calls.issue.status, { $in: ["Open", "In Progress"] });
  assert.equal(String(calls.stock.locationId), LOCATION);
});

test("an assigned site engineer can view it", async () => {
  const res = await run({ user: { User_id: ENGINEER, organizationId: ORG, role: "Site Engineer" } });
  assert.equal(res.statusCode, 200);
});

test("limit cuts the lists but not the summaries", async () => {
  const res = await run({ user: founder, query: { limit: "1" } });
  assert.equal(res.body.taskProgress.items.length, 1);
  assert.equal(res.body.taskProgress.summary.total, 4);
  assert.equal(res.body.stockAlerts.items.length, 1);
  assert.equal(res.body.activeIssues.items.length, 1);
});

test("rejects users outside the project and other organizations", async () => {
  const unassigned = await run({ user: { User_id: OUTSIDER, organizationId: ORG, role: "Site Engineer" } });
  assert.equal(unassigned.statusCode, 403);
  const otherFounder = await run({ user: { User_id: OUTSIDER, organizationId: ORG, role: "Founder" } });
  assert.equal(otherFounder.statusCode, 403);
  const otherOrg = await run({ user: { ...founder, organizationId: id() } });
  assert.equal(otherOrg.statusCode, 404);
});

test("validates the project ID and limit", async () => {
  assert.equal((await run({ user: founder, params: { projectId: "nope" } })).statusCode, 400);
  for (const limit of ["0", "21", "2.5", "abc"]) {
    assert.equal((await run({ user: founder, query: { limit } })).statusCode, 400, `limit=${limit}`);
  }
});

test("each card endpoint returns only its own section, matching the full dashboard", async () => {
  const full = (await run({ user: founder })).body;
  const cards = {
    getOverallCompletion: "overallCompletion",
    getTaskProgress: "taskProgress",
    getStockAlerts: "stockAlerts",
    getActiveIssues: "activeIssues"
  };
  for (const [handler, key] of Object.entries(cards)) {
    const res = await run({ user: founder, handler: dashboard[handler] });
    assert.equal(res.statusCode, 200, handler);
    assert.deepEqual(Object.keys(res.body).sort(), ["generatedAt", key, "project", "success"].sort(), handler);
    assert.deepEqual(res.body[key], full[key], handler);
  }
});

test("card endpoints enforce the same access and validation", async () => {
  for (const handler of ["getOverallCompletion", "getTaskProgress", "getStockAlerts", "getActiveIssues"]) {
    const outsider = { User_id: OUTSIDER, organizationId: ORG, role: "Site Engineer" };
    assert.equal((await run({ user: outsider, handler: dashboard[handler] })).statusCode, 403, handler);
    assert.equal((await run({ user: founder, params: { projectId: "nope" }, handler: dashboard[handler] })).statusCode, 400, handler);
  }
});

test("returns 500 without leaking details when a query fails", async () => {
  Task.find = () => chain(Promise.reject(new Error("db down")));
  const res = await run({ user: founder, handler: dashboard.getTaskProgress });
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Could not load the project task progress.");
});

test("handles a project with no tasks, issues, or site location", async () => {
  Task.find = () => chain([]);
  TaskIssue.find = () => chain([]);
  InventoryLocation.findOne = () => chain(null);
  const res = await run({ user: founder });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.overallCompletion.completionPercent, 0);
  assert.deepEqual(res.body.stockAlerts.items, []);
  assert.equal(res.body.activeIssues.summary.total, 0);
});
