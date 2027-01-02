// Runs the real routes against an in-memory replica set.
// Skipped unless the dev dependency is installed: npm install --save-dev mongodb-memory-server
const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const sharp = require("sharp");

let MongoMemoryReplSet;
try {
  ({ MongoMemoryReplSet } = require("mongodb-memory-server"));
} catch {
  MongoMemoryReplSet = null;
}
const skip = MongoMemoryReplSet ? false : "mongodb-memory-server is not installed";

test("project reports over HTTP", { skip, timeout: 120000 }, async (t) => {
  process.env.secret_key = "test-secret";
  process.env.RESEND_API_KEY ||= "re_test";
  // Storage is replaced before anything loads it: no real S3 calls.
  const s3 = require("../services/s3Service");
  const stored = new Set();
  let failUploadNamed = null;
  let readLogo = null;
  s3.uploadImage = async ({ file, folder }) => {
    if (file.originalname === failUploadNamed) throw new Error("S3 is down");
    const key = `${folder}/${file.originalname}`;
    stored.add(key);
    return { key };
  };
  s3.deleteImage = async (key) => stored.delete(key);
  s3.getImageBuffer = async (key) => readLogo(key);
  s3.getImageUrl = async (key) => `https://signed.test/${key}`;

  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(replSet.getUri());
  const { AUTH_COOKIE_NAME } = require("../utils/authCookie");
  const { indiaDate } = require("../utils/labourLedger");
  const models = Object.fromEntries([
    "Organization", "user", "project", "Task", "TaskProgress", "TaskIssue", "TaskActivity", "TaskUnit", "Asset",
    "InventoryMaterial", "InventoryLocation", "inventoryItem", "InventoryStockMovement", "ProjectReport"
  ].map((name) => [name, require(`../models/${name}`)]));

  const app = express();
  app.use(express.json(), cookieParser());
  app.use("/project-reports", require("../routes/projectReportRoutes"));
  app.use("/projects", require("../routes/projectRoutes"));
  app.use("/site-members", require("../routes/siteMemberRoutes"));
  const server = app.listen(0);
  t.after(async () => {
    server.close();
    await mongoose.disconnect();
    await replSet.stop();
  });
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));

  const id = () => new mongoose.Types.ObjectId();
  const makeUser = (organizationId, role, _id = id()) => models.user.create({
    _id, name: `${role} name`, email: `${_id}@example.test`, role, organizationId, status: "active", password: "x"
  });
  const makeOrg = async (name) => {
    const ownerId = id();
    const org = await models.Organization.create({ name, ownerId });
    return { org, founder: await makeUser(org._id, "Founder", ownerId) };
  };
  const { org, founder } = await makeOrg("ABC");
  const other = await makeOrg("Other");
  const engineer = await makeUser(org._id, "Site Engineer");
  const second = await makeUser(org._id, "Site Engineer");
  const outsider = await makeUser(org._id, "Site Engineer");
  const project = await models.project.create({
    title: "Tower", description: "x", status: "Ongoing", startDate: new Date("2026-01-01"),
    contractor: founder._id, siteEngineers: [engineer._id, second._id], organizationId: org._id
  });
  const scope = { organizationId: org._id, projectId: project._id };

  const call = async (user, method, path, body) => {
    const token = jwt.sign({
      User_id: user._id, role: user.role, organizationId: user.organizationId, isLoggedIn: true
    }, process.env.secret_key);
    const isForm = body instanceof FormData;
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { cookie: `${AUTH_COOKIE_NAME}=${token}`, ...(isForm ? {} : { "content-type": "application/json" }) },
      body: isForm ? body : body && JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  };

  const DAY = 24 * 60 * 60 * 1000;
  const daysAgo = (days) => indiaDate(Date.now() - days * DAY);
  // An instant on that India-time day.
  const at = (days, time = "10:00:00") => new Date(`${daysAgo(days)}T${time}+05:30`);
  // The period under test is 5 to 3 days ago.
  const from = daysAgo(5);
  const to = daysAgo(3);
  const base = `/project-reports/projects/${project._id}`;
  const allParts = ["taskUpdate", "photos", "issues", "workDown", "inventory"];
  const create = (user, body) => call(user, "POST", base, { type: "detailed", from, to, parts: allParts, ...body });

  // Timestamps are set by hand, so records can be placed inside and around the period.
  const insert = (Model, doc) => new Model(doc).save({ timestamps: false }).then((saved) => saved.toObject());
  const stamp = (date) => ({ createdAt: date, updatedAt: date });

  // ---- tasks ----
  const unit = id();
  await models.TaskUnit.collection.insertOne({ _id: unit, name: "Cubic metre", abbreviation: "Cu.m", organizationId: org._id });
  const task = (taskNumber, created, extra) => insert(models.Task, {
    ...scope, taskNumber, title: taskNumber, createdBy: founder._id, createdByRole: "Founder",
    progressUnitId: unit, totalQuantity: 100, ...stamp(created), ...extra
  });
  // 30 before, 20 inside, 50 after the period: complete today, half done at its end.
  const slab = await task("TSK1", at(9), { status: "Completed", progressQuantity: 100, completedAt: at(1), endDate: at(4) });
  await task("TSK2", at(9), { status: "Pending" });
  await task("TSK3", at(1), { status: "Pending" });
  const progress = (created, completedQuantity, extra) => insert(models.TaskProgress, {
    ...scope, taskId: slab._id, updatedBy: engineer._id, updatedByRole: "Site Engineer", completedQuantity, ...stamp(created), ...extra
  });
  await progress(at(8), 30);
  // First and last minutes of the period, India time.
  await progress(at(5, "00:01:00"), 5, {
    description: "Shuttering", attachments: [
      { key: "progress/a.jpg", mimeType: "image/jpeg" }, { key: "progress/v.mp4", mimeType: "video/mp4" }
    ]
  });
  await progress(at(4), 0, { noProgress: true, description: "Rain" });
  await progress(at(3, "23:59:00"), 15, { description: "Concrete" });
  await progress(at(2, "00:01:00"), 50);

  // ---- issues ----
  const issue = (title, created, status, extra) => insert(models.TaskIssue, {
    ...scope, taskId: slab._id, raisedBy: engineer._id, raisedByRole: "Site Engineer", assignedTo: engineer._id,
    title, description: `${title} text`, status, ...stamp(created), ...extra
  });
  const change = (target, when, previousStatus, newStatus) => insert(models.TaskActivity, {
    ...scope, taskId: slab._id, performedBy: founder._id, performedByRole: "Founder", action: "ISSUE_STATUS_UPDATED",
    description: "x", metadata: { issueId: target._id, previousStatus, newStatus }, ...stamp(when)
  });
  const old = await issue("Finished before", at(9), "Closed");
  await change(old, at(8), "Open", "Closed");
  const fixed = await issue("Finished inside", at(9), "Closed");
  await change(fixed, at(4), "Open", "Resolved");
  await change(fixed, at(1), "Resolved", "Closed");
  const later = await issue("Finished after", at(4), "Resolved", { dueDate: at(4, "12:00:00") });
  await change(later, at(1), "Open", "Resolved");
  await issue("Raised after", at(1), "Open");

  // ---- photos ----
  const asset = (imageKey, uploadedOn, extra) => insert(models.Asset, {
    ...scope, assetType: "image", imageKey, sizeMB: 1, uploadedOn, uploaderId: engineer._id,
    projectFounderId: founder._id, ...stamp(uploadedOn), ...extra
  });
  await asset("gallery/in.jpg", at(4));
  await asset("gallery/out.jpg", at(1));
  await asset("gallery/other-org.jpg", at(4), { organizationId: other.org._id });

  // ---- stock: 100 opening, +50, -30 inside, -20 after ----
  const cement = await models.InventoryMaterial.create({
    organizationId: org._id, name: "Cement", normalizedName: "cement", unit: "Bags", normalizedUnit: "bags", createdBy: founder._id
  });
  const site = await models.InventoryLocation.create({
    organizationId: org._id, projectId: project._id, type: "project_site", name: "Tower", createdBy: founder._id
  });
  const stock = await models.inventoryItem.create({
    organizationId: org._id, projectId: project._id, locationId: site._id, materialId: cement._id,
    availableQuantity: 100, pricePerUnit: 10, minStockLevel: 125
  });
  const move = (when, type, direction, quantity) => insert(models.InventoryStockMovement, {
    ...scope, locationId: site._id, materialId: cement._id, stockItemId: stock._id, type, direction, quantity,
    unitCost: 10, value: quantity * 10, balanceAfter: 0, sourceType: "manual", createdBy: engineer._id, createdAt: when
  });
  await move(at(9), "manual_add", "in", 100);
  await move(at(5), "grn_in", "in", 50);
  await move(at(4), "used", "out", 30);
  await move(at(2), "used", "out", 20);

  let saved;
  await t.test("reports each part as it stood at the end of the period", async () => {
    const res = await create(engineer, { issuesNote: " Water shortage ", workDownNote: "Slab half done" });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    saved = res.body.report;
    assert.deepEqual([saved.from, saved.to, saved.type, saved.createdBy.name], [from, to, "detailed", "Site Engineer name"]);
    const { taskUpdate, issues, workDown, photos, inventory } = saved.data;

    assert.deepEqual(taskUpdate.summary, {
      total: 2, completed: 0, inProgress: 1, pending: 1, delayed: 1, completedInPeriod: 0, completionPercent: 25
    });
    const row = taskUpdate.items.find((item) => item.taskNumber === "TSK1");
    assert.deepEqual([row.status, row.progressQuantity, row.doneInPeriod, row.progressPercent, row.unit.abbreviation],
      ["In Progress", 50, 20, 50, "Cu.m"]);

    assert.equal(workDown.note, "Slab half done");
    assert.deepEqual(workDown.summary, { updates: 2, noProgressUpdates: 1, tasksWorkedOn: 1 });
    assert.deepEqual(workDown.days.map((day) => [day.date, day.items[0].description]),
      [[from, "Shuttering"], [daysAgo(4), "Rain"], [to, "Concrete"]]);

    assert.equal(issues.note, "Water shortage");
    assert.deepEqual(issues.summary, { raised: 1, resolved: 1, open: 1, overdue: 1 });
    assert.deepEqual(issues.items.map((item) => [item.title, item.status]), [["Finished inside", "Resolved"], ["Finished after", "Open"]]);

    assert.deepEqual(photos.items.map((photo) => photo.url), ["https://signed.test/gallery/in.jpg", "https://signed.test/progress/a.jpg"]);
    assert.ok(photos.items.every((photo) => !("key" in photo)));

    assert.deepEqual(inventory.summary, { materials: 1, lowStock: 1, addedValue: 500, usedValue: 300 });
    const [stockRow] = inventory.items;
    assert.deepEqual([stockRow.opening, stockRow.added, stockRow.used, stockRow.closing], [100, 50, 30, 120]);
    assert.equal(inventory.days.length, 2);
  });

  await t.test("counts a task completed inside the period, and today's report shows live figures", async () => {
    const { data } = (await create(founder, { from: daysAgo(2), to: daysAgo(0), parts: ["taskUpdate", "inventory"] })).body.report;
    assert.deepEqual([data.taskUpdate.summary.completed, data.taskUpdate.summary.completedInPeriod, data.taskUpdate.summary.total], [1, 1, 3]);
    assert.equal(data.inventory.items[0].closing, 100);
  });

  await t.test("a summary has no day-wise logs and only the selected parts", async () => {
    const { data } = (await create(founder, { type: "summary", parts: ["workDown", "inventory"], issuesNote: "ignored" })).body.report;
    assert.deepEqual(Object.keys(data).sort(), ["inventory", "project", "workDown"]);
    assert.equal(data.workDown.days, undefined);
    assert.equal(data.inventory.days, undefined);
  });

  await t.test("rejects bad input", async () => {
    for (const bad of [
      { type: "weekly" }, { from: "2026-02-30" }, { from: to, to: from }, { to: "2999-01-01" }, { from: daysAgo(95) },
      { parts: [] }, { parts: ["attendance"] }, { parts: { $ne: 1 } }, { issuesNote: { $ne: 1 } }, { workDownNote: "x".repeat(5001) }
    ]) assert.equal((await create(founder, bad)).status, 400, JSON.stringify(bad).slice(0, 80));
    assert.equal((await create(founder, { from: daysAgo(91), to: daysAgo(0), parts: ["issues"] })).status, 201);
  });

  await t.test("keeps other companies and unassigned engineers out", async () => {
    const one = `/project-reports/${saved._id}`;
    for (const [user, status] of [[other.founder, 404], [outsider, 403]]) {
      assert.equal((await create(user)).status, status);
      assert.equal((await call(user, "GET", base)).status, status);
      assert.equal((await call(user, "GET", one)).status, status);
      assert.equal((await call(user, "DELETE", one)).status, status);
    }
    assert.equal((await call(founder, "GET", "/project-reports/nope")).status, 400);
  });

  await t.test("a saved report does not change when the records do", async () => {
    await models.Task.updateOne({ _id: slab._id }, { title: "Renamed" });
    const { report } = (await call(founder, "GET", `/project-reports/${saved._id}`)).body;
    assert.equal(report.data.taskUpdate.items.find((item) => item.taskNumber === "TSK1").title, "TSK1");
    const list = (await call(engineer, "GET", `${base}?limit=2`)).body;
    assert.equal(list.reports.length, 2);
    assert.equal(list.pagination.total, 4);
    assert.equal(list.reports[0].data, undefined);
  });

  const formWith = (names, type = "image/jpeg") => {
    const form = new FormData();
    Object.entries({ type: "summary", from, to, parts: "photos,issues" }).forEach(([key, value]) => form.append(key, value));
    names.forEach((name) => form.append("photos", new Blob(["x"], { type }), name));
    return form;
  };

  await t.test("stores uploaded photos and removes them with the report", async () => {
    const res = await call(engineer, "POST", base, formWith(["one.jpg", "two.jpg"]));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { photos } = res.body.report.data;
    assert.deepEqual([photos.total, photos.items[0].source, photos.items[0].name], [4, "report", "one.jpg"]);
    assert.equal(stored.size, 2);

    const one = `/project-reports/${res.body.report._id}`;
    assert.equal((await call(second, "DELETE", one)).status, 403);
    assert.equal((await call(engineer, "DELETE", one)).status, 200);
    assert.equal(stored.size, 0);
    assert.equal((await call(engineer, "GET", one)).status, 404);
  });

  await t.test("sends each company only its own logo", async () => {
    assert.deepEqual((await call(engineer, "GET", "/project-reports/organization-logo")).body, { success: true, logo: null });

    await models.Organization.updateOne({ _id: org._id }, { logoKey: "abc-logo" });
    const requested = [];
    readLogo = async (key) => {
      requested.push(key);
      return { buffer: await sharp({ create: { width: 1200, height: 300, channels: 3, background: "red" } }).jpeg().toBuffer() };
    };
    for (const user of [founder, engineer]) {
      const { status, body } = await call(user, "GET", "/project-reports/organization-logo");
      assert.equal(status, 200);
      const image = await sharp(Buffer.from(body.logo.replace("data:image/png;base64,", ""), "base64")).metadata();
      assert.deepEqual([image.format, image.width, image.height], ["png", 600, 150]);
    }
    assert.equal((await call(other.founder, "GET", "/project-reports/organization-logo")).body.logo, null);
    assert.deepEqual(requested, ["abc-logo", "abc-logo"]);
  });

  await t.test("saves nothing when a photo is refused or fails to upload", async () => {
    const before = await models.ProjectReport.countDocuments();
    assert.equal((await call(engineer, "POST", base, formWith(["a.gif"], "image/gif"))).status, 400);
    assert.equal((await call(engineer, "POST", base, formWith(Array.from({ length: 11 }, (_, i) => `${i}.jpg`)))).status, 400);
    failUploadNamed = "bad.jpg";
    assert.equal((await call(engineer, "POST", base, formWith(["ok.jpg", "bad.jpg"]))).status, 500);
    failUploadNamed = null;
    assert.equal(stored.size, 0);
    assert.equal(await models.ProjectReport.countDocuments(), before);
  });

  await t.test("deleting the project deletes its reports and their photos", async () => {
    assert.equal((await call(engineer, "POST", base, formWith(["last.jpg"]))).status, 201);
    const res = await call(founder, "DELETE", `/projects/${project._id}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(await models.ProjectReport.countDocuments(), 0);
    assert.equal(stored.size, 0);
  });
});
