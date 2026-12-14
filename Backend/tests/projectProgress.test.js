const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const Project = require("../models/project");
const Task = require("../models/Task");
const { taskProgressPercent, summarizeProjectProgress } = require("../utils/projectProgress");
const { getProjectSE, getProject } = require("../controllers/projectController");

const id = () => new mongoose.Types.ObjectId().toString();

const chain = (result) => {
  const query = {};
  for (const method of ["select", "populate", "sort", "skip", "limit", "lean"]) query[method] = () => query;
  query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return query;
};

const run = async (req, handler = getProjectSE) => {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  await handler(req, res);
  return res;
};

test("taskProgressPercent follows the dashboard rule", () => {
  assert.equal(taskProgressPercent({ status: "Completed", progressQuantity: 0, totalQuantity: 10 }), 100);
  assert.equal(taskProgressPercent({ status: "In Progress", progressQuantity: 3, totalQuantity: 5 }), 60);
  assert.equal(taskProgressPercent({ status: "In Progress", progressQuantity: 9, totalQuantity: 5 }), 100);
  assert.equal(taskProgressPercent({ status: "Pending", progressQuantity: 0, totalQuantity: null }), 0);
});

test("summarizeProjectProgress averages task progress", () => {
  assert.deepEqual(summarizeProjectProgress([]), { completionPercent: 0, completedTasks: 0, totalTasks: 0 });
  assert.deepEqual(summarizeProjectProgress([
    { status: "Completed" },
    { status: "In Progress", progressQuantity: 1, totalQuantity: 2 }
  ]), { completionPercent: 75, completedTasks: 1, totalTasks: 2 });
});

test("my-projects adds progress per project, scoped to the caller's organization", async () => {
  const ORG = id();
  const ENGINEER = id();
  const projectA = { _id: id(), title: "Tower A", status: "Ongoing" };
  const projectB = { _id: id(), title: "Tower B", status: "Completed" };
  let projectFilter;
  let taskFilter;
  Project.find = (filter) => { projectFilter = filter; return chain([projectA, projectB]); };
  Task.find = (filter) => {
    taskFilter = filter;
    return chain([
      { projectId: projectA._id, status: "Completed" },
      { projectId: projectA._id, status: "In Progress", progressQuantity: 1, totalQuantity: 4 }
    ]);
  };

  const res = await run({ user: { User_id: ENGINEER, organizationId: ORG, role: "Site Engineer" }, query: {} });

  assert.equal(res.statusCode, 200);
  assert.equal(String(projectFilter.organizationId), ORG);
  assert.equal(String(projectFilter.siteEngineers), ENGINEER);
  assert.equal(String(taskFilter.organizationId), ORG);
  assert.deepEqual(taskFilter.projectId.$in.map(String), [projectA._id, projectB._id]);
  // (100 + 25) / 2 = 62.5, rounded up
  assert.deepEqual(res.body.projects[0].progress, { completionPercent: 63, completedTasks: 1, totalTasks: 2 });
  assert.deepEqual(res.body.projects[1].progress, { completionPercent: 0, completedTasks: 0, totalTasks: 0 });
  assert.equal(res.body.projects[0].title, "Tower A");
});

test("the founder project list adds progress per project", async () => {
  const ORG = id();
  const project = { _id: id(), title: "Mall", status: "Ongoing" };
  let taskFilter;
  Project.find = () => chain([project]);
  Project.countDocuments = () => Promise.resolve(1);
  Task.find = (filter) => {
    taskFilter = filter;
    return chain([{ projectId: project._id, status: "In Progress", progressQuantity: 1, totalQuantity: 2 }]);
  };

  const res = await run({ user: { User_id: id(), organizationId: ORG, role: "Founder" }, query: {} }, getProject);

  assert.equal(res.statusCode, 200);
  assert.equal(String(taskFilter.organizationId), ORG);
  assert.deepEqual(res.body.projects[0].progress, { completionPercent: 50, completedTasks: 0, totalTasks: 1 });
  assert.equal(res.body.total, 1);
});
