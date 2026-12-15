const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
process.env.RESEND_API_KEY ||= "test";
const Project = require("../models/project");
const InventoryLocation = require("../models/InventoryLocation");
const { updateProjectTitle } = require("../controllers/projectController");

const id = () => new mongoose.Types.ObjectId().toString();
const ORG = id();
const PROJECT = id();
const FOUNDER = id();

let project;
let saves;
test.beforeEach(() => {
  saves = 0;
  project = {
    _id: PROJECT, organizationId: ORG, contractor: FOUNDER, siteEngineers: [], title: "Tower A",
    startDate: new Date("2026-03-05T10:30:00.000Z"), endDate: new Date("2026-06-01T00:00:00.000Z"),
    save: async () => { saves += 1; }
  };
  Project.findOne = async (filter) => (filter._id === PROJECT && filter.organizationId === ORG ? project : null);
  InventoryLocation.updateOne = async () => ({});
});

const update = async (body, user = {}) => {
  const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
  await updateProjectTitle({
    params: { projectId: PROJECT }, body, app: { get: () => null },
    user: { User_id: FOUNDER, organizationId: ORG, role: "Founder", ...user }
  }, res);
  return res;
};

test("title only leaves the dates alone", async () => {
  const { startDate, endDate } = project;
  assert.equal((await update({ title: " Tower B " })).code, 200);
  assert.equal(project.title, "Tower B");
  assert.equal(project.startDate, startDate);
  assert.equal(project.endDate, endDate);
});

test("updates dates, allows a same-day end and clears the end date", async () => {
  assert.equal((await update({ title: "A", endDate: "2026-03-05" })).code, 200);
  assert.equal(project.endDate.toISOString(), "2026-03-05T00:00:00.000Z");
  assert.equal((await update({ title: "A", startDate: "2026-04-01", endDate: null })).code, 200);
  assert.equal(project.startDate.toISOString(), "2026-04-01T00:00:00.000Z");
  assert.equal(project.endDate, null);
});

test("rejects bad dates without saving", async () => {
  for (const dates of [{ startDate: null }, { startDate: "" }, { endDate: "2026-02-30" }, { endDate: 5 }, { endDate: "2026-03-04" }, { startDate: "2026-07-01" }]) {
    assert.equal((await update({ title: "A", ...dates })).code, 400, JSON.stringify(dates));
  }
  assert.equal(saves, 0);
});

test("other organizations and non-owners cannot update", async () => {
  assert.equal((await update({ title: "A", endDate: "2026-08-01" }, { organizationId: id() })).code, 404);
  assert.equal((await update({ title: "A", endDate: "2026-08-01" }, { User_id: id() })).code, 403);
  assert.equal(saves, 0);
});
