// Runs the real routes against an in-memory replica set.
// Skipped unless the dev dependency is installed: npm install --save-dev mongodb-memory-server
const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

let MongoMemoryReplSet;
try {
  ({ MongoMemoryReplSet } = require("mongodb-memory-server"));
} catch {
  MongoMemoryReplSet = null;
}
const skip = MongoMemoryReplSet ? false : "mongodb-memory-server is not installed";

test("labour attendance and payables over HTTP", { skip, timeout: 120000 }, async (t) => {
  process.env.secret_key = "test-secret";
  process.env.RESEND_API_KEY ||= "re_test";
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(replSet.getUri());
  const { AUTH_COOKIE_NAME } = require("../utils/authCookie");
  const { indiaDate } = require("../utils/labourLedger");
  const Organization = require("../models/Organization");
  const User = require("../models/user");
  const Project = require("../models/project");
  const Labour = require("../models/Labour");
  const LabourAttendance = require("../models/LabourAttendance");
  const LabourPayment = require("../models/LabourPayment");

  const app = express();
  app.use(express.json(), cookieParser());
  const events = [];
  const io = {
    to: (room) => ({ to() { return this; }, emit: (name, data) => events.push({ room, name, data }) }),
    in: () => ({ socketsLeave: async () => {} })
  };
  app.set("io", io);
  app.use("/labour", require("../routes/labourRoutes"));
  app.use("/projects", require("../routes/projectRoutes"));
  app.use("/site-members", require("../routes/siteMemberRoutes"));
  const server = app.listen(0);
  t.after(async () => {
    server.close();
    await mongoose.disconnect();
    await replSet.stop();
  });
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));

  const makeUser = (organizationId, role, _id = new mongoose.Types.ObjectId()) => User.create({
    _id, name: role, email: `${_id}@example.test`, role, organizationId, status: "active", password: "x"
  });
  const makeOrg = async (name) => {
    const ownerId = new mongoose.Types.ObjectId();
    const org = await Organization.create({ name, ownerId });
    return { org, founder: await makeUser(org._id, "Founder", ownerId) };
  };
  const { org, founder } = await makeOrg("ABC");
  const other = await makeOrg("Other");
  const engineer = await makeUser(org._id, "Site Engineer");
  const outsider = await makeUser(org._id, "Site Engineer");
  const project = await Project.create({
    title: "Tower", description: "x", status: "Ongoing", startDate: new Date("2026-01-01"),
    contractor: founder._id, siteEngineers: [engineer._id], organizationId: org._id
  });

  const call = async (user, method, path, body) => {
    const token = jwt.sign({
      User_id: user._id, role: user.role, organizationId: user.organizationId, isLoggedIn: true
    }, process.env.secret_key);
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { cookie: `${AUTH_COOKIE_NAME}=${token}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, body: await res.json() };
  };

  const today = indiaDate();
  const daysAgo = (days) => indiaDate(Date.now() - days * 24 * 60 * 60 * 1000);
  const base = `/labour/projects/${project._id}`;
  const add = async (user, body) => (await call(user, "POST", base, body)).body.labour;
  const markDay = (user, date, labourId, status) =>
    call(user, "PUT", `${base}/attendance`, { date, records: [{ labourId, status }] });

  const ramu = await add(founder, {
    name: "Ramu", labourType: "Mason", wageType: "daily", wage: 500, overtimeWage: 75, joiningDate: daysAgo(5)
  });
  const manoj = await add(engineer, { name: "Manoj", wageType: "monthly", wage: "15000" });
  const one = `/labour/${ramu._id}`;

  await t.test("creates labour and rejects bad input", async () => {
    assert.equal(ramu.workingHours, 8);
    assert.equal(manoj.wage, 15000);
    assert.equal(manoj.joiningDate, today);
    for (const bad of [
      { wageType: "daily", wage: 1 }, { name: "A", wageType: "weekly", wage: 1 }, { name: "A", wageType: "daily" },
      { name: "A", wageType: "daily", wage: 0 }, { name: { $ne: 1 }, wageType: "daily", wage: 1 },
      { name: "A", wageType: "daily", wage: 1.005 }, { name: "A", wageType: "daily", wage: 1, joiningDate: "2999-01-01" }
    ]) assert.equal((await call(founder, "POST", base, bad)).status, 400, JSON.stringify(bad));
  });

  await t.test("marks and corrects attendance one labourer at a time", async () => {
    assert.equal((await markDay(engineer, today, ramu._id, "present")).body.labourOnSite, 1);
    assert.equal((await markDay(founder, today, manoj._id, "halfDay")).body.labourOnSite, 2);
    assert.equal((await markDay(founder, today, ramu._id, "absent")).body.labourOnSite, 1);
    const list = (await call(founder, "GET", `${base}/attendance`)).body;
    assert.deepEqual(list.labour.map((item) => [item.name, item.attendanceStatus]), [["Manoj", "halfDay"], ["Ramu", "absent"]]);
    assert.equal(await LabourAttendance.countDocuments(), 2);
    assert.ok(events.some((event) => event.name === "attendance:updated" && event.data.date === today));

    const mine = (await call(engineer, "GET", `${base}/attendance?mine=true`)).body;
    assert.deepEqual(mine.labour.map((item) => item.name), ["Manoj"]);
    assert.equal(mine.labourOnSite, 1);
    const search = (await call(engineer, "GET", `${base}/attendance?search=mas&attendanceStatus=absent`)).body;
    assert.deepEqual(search.labour.map((item) => item.name), ["Ramu"]);
  });

  await t.test("rejects future days, days before joining and unknown labour", async () => {
    assert.equal((await markDay(founder, "2999-01-01", ramu._id, "present")).status, 400);
    assert.match((await markDay(founder, daysAgo(6), ramu._id, "present")).body.message, /joined on/);
    assert.equal((await markDay(founder, today, String(new mongoose.Types.ObjectId()), "present")).status, 404);
    assert.equal((await markDay(founder, today, ramu._id, "late")).status, 400);
  });

  await t.test("keeps the running balance through payments, advances and overtime", async () => {
    await markDay(founder, daysAgo(3), ramu._id, "present");
    await markDay(founder, daysAgo(2), ramu._id, "halfDay");
    const payRamu = (body) => call(founder, "POST", `${one}/payments`, { date: today, ...body });
    let { summary } = (await payRamu({ type: "daily", amount: 500 })).body;
    assert.deepEqual([summary.totalDue, summary.advanceLeft, summary.lastPaidAmount], [250, 0, 500]);
    ({ summary } = (await payRamu({ type: "advance", amount: 1250 })).body);
    assert.deepEqual([summary.totalDue, summary.advanceLeft], [0, 1000]);
    ({ summary } = (await payRamu({ type: "overtime", amount: 0, overtimeHours: 2 })).body);
    assert.deepEqual([summary.advanceLeft, summary.lastPaidAmount], [850, 1250]);

    for (const bad of [
      { type: "overtime", amount: 10 }, { type: "daily", amount: 0 }, { type: "daily", amount: -5 },
      { type: "bonus", amount: 5 }, { type: "daily", amount: 5, overtimeHours: 1 }
    ]) assert.equal((await payRamu(bad)).status, 400, JSON.stringify(bad));

    const advances = (await call(founder, "GET", `${one}/payments?type=advance`)).body.payments;
    assert.deepEqual(advances.map((item) => item.amount), [1250]);
    const payables = (await call(engineer, "GET", `${base}/payables`)).body.labour;
    assert.equal(payables.find((item) => item.name === "Ramu").advanceLeft, 850);
    const wages = (await call(founder, "GET", `/projects/${project._id}/wages`)).body.data;
    assert.equal(wages.totalProjectWage, 900);
  });

  await t.test("a wage change keeps the old rate for old days", async () => {
    // Entered on an earlier day, so today's edit is a real wage change.
    await Labour.collection.updateOne({ name: "Ramu" }, { $set: { createdAt: new Date(Date.now() - 5 * 86400000) } });
    const changed = await call(engineer, "PATCH", one, { wage: 700 });
    assert.equal(changed.body.labour.wage, 700);
    assert.equal(changed.body.labour.overtimeWage, 75);
    await markDay(founder, today, ramu._id, "present");
    const history = (await call(founder, "GET", `${one}/attendance?from=${daysAgo(5)}&to=${today}`)).body;
    assert.deepEqual(history.records.map((item) => item.earned), [700, 250, 500]);
    assert.deepEqual(history.counts, { present: 2, halfDay: 1, absent: 0 });

    // Manoj was added today, so an edit corrects the entry instead.
    await call(founder, "PATCH", `/labour/${manoj._id}`, { wage: 16000 });
    assert.equal((await Labour.findById(manoj._id)).wageHistory.length, 1);
  });

  await t.test("inactive labour leaves the list but keeps dues, and can return", async () => {
    const sita = await add(founder, { name: "Sita", wageType: "daily", wage: 400 });
    const names = async () => (await call(founder, "GET", `${base}/attendance`)).body.labour.map((item) => item.name);
    assert.equal((await call(engineer, "PATCH", `/labour/${sita._id}/status`, { status: "inactive" })).body.labour.status, "inactive");
    assert.ok(!(await names()).includes("Sita"));
    const payables = (await call(founder, "GET", `${base}/payables?status=inactive`)).body.labour;
    assert.deepEqual(payables.map((item) => item.name), ["Sita"]);
    await call(founder, "PATCH", `/labour/${sita._id}/status`, { status: "active" });
    assert.ok((await names()).includes("Sita"));
    assert.equal((await Labour.findById(sita._id)).activePeriods.length, 1);
  });

  await t.test("blocks other organizations and unassigned engineers on every route", async () => {
    const routes = [
      ["POST", base, { name: "X", wageType: "daily", wage: 1 }],
      ["GET", `${base}/attendance`],
      ["PUT", `${base}/attendance`, { date: today, records: [{ labourId: ramu._id, status: "present" }] }],
      ["GET", `${base}/payables`],
      ["GET", one],
      ["PATCH", one, { wage: 1 }],
      ["PATCH", `${one}/status`, { status: "inactive" }],
      ["GET", `${one}/attendance`],
      ["GET", `${one}/payments`],
      ["POST", `${one}/payments`, { date: today, type: "daily", amount: 1 }]
    ];
    for (const [method, path, body] of routes) {
      assert.equal((await call(other.founder, method, path, body)).status, 404, `${method} ${path}`);
      assert.equal((await call(outsider, method, path, body)).status, 403, `${method} ${path}`);
    }
  });

  await t.test("an engineer who recorded labour work can't be removed", async () => {
    const res = await call(founder, "POST", `/site-members/projects/${project._id}/remove`, { userId: String(engineer._id) });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /1 labour record/);
  });

  await t.test("only an advance can be dated before joining", async () => {
    const pay = (type, date, extra) => call(founder, "POST", `${one}/payments`, { type, date, amount: 10, ...extra });
    for (const [type, extra] of [["daily"], ["monthly"], ["overtime", { overtimeHours: 1 }]]) {
      const res = await pay(type, daysAgo(6), extra);
      assert.equal(res.status, 400, type);
      assert.match(res.body.message, /joined on/);
    }
    assert.equal((await pay("daily", daysAgo(5))).status, 201);
    assert.equal((await pay("advance", daysAgo(6))).status, 201);
  });

  await t.test("a completed project is read only except for payments", async () => {
    await Project.updateOne({ _id: project._id }, { status: "Completed", endDate: new Date() });
    assert.equal((await markDay(founder, today, ramu._id, "present")).status, 400);
    assert.equal((await call(founder, "PATCH", one, { wage: 900 })).status, 400);
    assert.equal((await call(founder, "POST", `${one}/payments`, { date: today, type: "daily", amount: 10 })).status, 201);
  });

  await t.test("deleting the project deletes its labour records", async () => {
    assert.equal((await call(founder, "DELETE", `/projects/${project._id}`)).status, 200);
    for (const Model of [Labour, LabourAttendance, LabourPayment]) assert.equal(await Model.countDocuments(), 0);
  });
});
