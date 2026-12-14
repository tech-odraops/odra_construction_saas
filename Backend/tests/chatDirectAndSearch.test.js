const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const Project = require("../models/project");
const User = require("../models/user");
const ChatConversation = require("../models/chatConversation");
const ChatMessage = require("../models/chatMessage");
const controller = require("../controllers/getProjectChats");

const id = () => new mongoose.Types.ObjectId().toString();
const ORG = id();
const OTHER_ORG = id();
const PROJECT = id();

const founder = { _id: id(), name: "Asha Founder", role: "Founder", organizationId: ORG, status: "active" };
const engineerA = { _id: id(), name: "Ravi Kumar", role: "Site Engineer", organizationId: ORG, status: "active" };
const engineerB = { _id: id(), name: "Rita Sen", role: "Site Engineer", organizationId: ORG, status: "active" };
const disabledEngineer = { _id: id(), name: "Ravindra Old", role: "Site Engineer", organizationId: ORG, status: "disabled" };
const unassigned = { _id: id(), name: "Raveena Other", role: "Site Engineer", organizationId: ORG, status: "active" };
const foreign = { _id: id(), name: "Ravi Foreign", role: "Site Engineer", organizationId: OTHER_ORG, status: "active" };

const authUser = (user) => ({ User_id: user._id, organizationId: user.organizationId, role: user.role });

const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);

const matches = (doc, filter = {}) => Object.entries(filter).every(([key, expected]) => {
  if (key === "$or") return expected.some((sub) => matches(doc, sub));
  const actual = doc[key];
  const equal = (value) => (Array.isArray(actual) ? actual.some((item) => same(item, value)) : (actual ?? null) === null ? value === null : same(actual, value));
  if (expected && typeof expected === "object" && !(expected instanceof mongoose.Types.ObjectId)) {
    if ("$regex" in expected) return new RegExp(expected.$regex, expected.$options).test(actual || "");
    if ("$in" in expected) return expected.$in.some(equal);
    if ("$ne" in expected) return !equal(expected.$ne);
    if ("$all" in expected) return expected.$all.every(equal);
  }
  return equal(expected);
});

const chain = (result) => {
  const q = {
    select: () => q, populate: () => q, sort: () => q, limit: () => q, lean: () => q,
    distinct: (field) => chain((Array.isArray(result) ? result : []).map((doc) => doc[field])),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
  };
  return q;
};

const installFakeDb = (t, { projects, users, conversations = [], messages = [] }) => {
  const store = { Project: projects, User: users, ChatConversation: conversations, ChatMessage: messages };
  const unscoped = [];
  const models = { Project, User, ChatConversation, ChatMessage };
  for (const [name, Model] of Object.entries(models)) {
    const check = (filter) => { if (!filter || !("organizationId" in filter)) unscoped.push({ name, filter }); };
    t.mock.method(Model, "findOne", (filter) => { check(filter); return chain(store[name].find((d) => matches(d, filter)) || null); });
    t.mock.method(Model, "find", (filter) => { check(filter); return chain(store[name].filter((d) => matches(d, filter))); });
    t.mock.method(Model, "exists", (filter) => { check(filter); const d = store[name].find((c) => matches(c, filter)); return chain(d ? { _id: d._id } : null); });
    t.mock.method(Model, "countDocuments", (filter) => { check(filter); return chain(store[name].filter((d) => matches(d, filter)).length); });
  }
  t.mock.method(ChatConversation, "findOneAndUpdate", (filter, update) => {
    const existing = store.ChatConversation.find((d) => matches(d, filter));
    if (existing) return chain({ value: existing, lastErrorObject: { updatedExisting: true } });
    const doc = { _id: id(), ...update.$setOnInsert };
    store.ChatConversation.push(doc);
    return chain({ value: doc, lastErrorObject: { updatedExisting: false } });
  });
  return { store, unscoped };
};

const project = (overrides = {}) => ({
  _id: PROJECT, organizationId: ORG, status: "Ongoing", contractor: founder._id,
  siteEngineers: [engineerA._id, engineerB._id, disabledEngineer._id, foreign._id], ...overrides
});
const allUsers = [founder, engineerA, engineerB, disabledEngineer, unassigned, foreign];

const call = async (handler, user, { params = { projectId: PROJECT }, body = {}, query = {} } = {}) => {
  const res = {
    statusCode: 200, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  await handler({ user: authUser(user), params, body, query, app: { get: () => null } }, res);
  return res;
};

test("search returns matching people in the project and org only, without the caller", async (t) => {
  const { unscoped } = installFakeDb(t, { projects: [project()], users: allUsers });
  const res = await call(controller.searchChat, engineerB, { query: { q: "rav" } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.people.map((p) => p.name), ["Ravi Kumar"]);
  assert.equal(res.body.people[0].conversationId, null);
  assert.deepEqual(unscoped, []);
});

test("search with empty text lists the founder and engineers, and matches groups by name", async (t) => {
  const group = { _id: id(), projectId: PROJECT, organizationId: ORG, name: "Foundation team", participants: [engineerA._id, founder._id] };
  const othersGroup = { _id: id(), projectId: PROJECT, organizationId: ORG, name: "Foundation private", participants: [engineerB._id, founder._id] };
  installFakeDb(t, { projects: [project()], users: allUsers, conversations: [group, othersGroup] });

  const all = await call(controller.searchChat, engineerA);
  assert.deepEqual(all.body.people.map((p) => p.name).sort(), ["Asha Founder", "Rita Sen"]);
  assert.deepEqual(all.body.groups.map((g) => g.name), ["Foundation team"]);

  const byName = await call(controller.searchChat, engineerA, { query: { q: "FOUND" } });
  assert.deepEqual(byName.body.people.map((p) => p.name), ["Asha Founder"]);
  assert.deepEqual(byName.body.groups.map((g) => g.name), ["Foundation team"]);
});

test("search treats regex characters as plain text and rejects long input", async (t) => {
  installFakeDb(t, { projects: [project()], users: allUsers });
  const res = await call(controller.searchChat, founder, { query: { q: ".*" } });
  assert.deepEqual(res.body.people, []);
  const long = await call(controller.searchChat, founder, { query: { q: "x".repeat(81) } });
  assert.equal(long.statusCode, 400);
});

test("search and direct chat deny users not assigned to the project", async (t) => {
  installFakeDb(t, { projects: [project()], users: allUsers });
  assert.equal((await call(controller.searchChat, unassigned)).statusCode, 403);
  const res = await call(controller.startDirectConversation, unassigned, { body: { userId: founder._id } });
  assert.equal(res.statusCode, 403);
});

test("opening a direct chat twice returns the same conversation", async (t) => {
  const { store } = installFakeDb(t, { projects: [project()], users: allUsers });
  const first = await call(controller.startDirectConversation, engineerA, { body: { userId: founder._id } });
  assert.equal(first.statusCode, 201);
  assert.equal(first.body.conversation.type, "direct");
  assert.deepEqual(first.body.conversation.participants, [engineerA._id, founder._id].sort());

  const second = await call(controller.startDirectConversation, founder, { body: { userId: engineerA._id } });
  assert.equal(second.statusCode, 200);
  assert.equal(String(second.body.conversation._id), String(first.body.conversation._id));
  assert.equal(store.ChatConversation.length, 1);

  const search = await call(controller.searchChat, founder, { query: { q: "ravi" } });
  assert.equal(search.body.people[0].conversationId, String(first.body.conversation._id));
  assert.deepEqual(search.body.groups, []);
});

test("direct chat rejects self, unassigned, disabled and other-org users", async (t) => {
  installFakeDb(t, { projects: [project()], users: allUsers });
  assert.equal((await call(controller.startDirectConversation, founder, { body: { userId: founder._id } })).statusCode, 400);
  assert.equal((await call(controller.startDirectConversation, founder, { body: { userId: "nope" } })).statusCode, 400);
  for (const target of [unassigned, disabledEngineer, foreign]) {
    const res = await call(controller.startDirectConversation, founder, { body: { userId: target._id } });
    assert.equal(res.statusCode, 404, target.name);
  }
});

test("completed projects return an existing direct chat but do not create new ones", async (t) => {
  const { createHash } = require("crypto");
  const participants = [founder._id, engineerA._id].sort();
  const existing = {
    _id: id(), projectId: PROJECT, organizationId: ORG, type: "direct", participants,
    creationKey: createHash("sha256").update(JSON.stringify(["direct", PROJECT, ORG, participants])).digest("hex")
  };
  installFakeDb(t, { projects: [project({ status: "Completed" })], users: allUsers, conversations: [existing] });

  const again = await call(controller.startDirectConversation, engineerA, { body: { userId: founder._id } });
  assert.equal(again.statusCode, 200);
  assert.equal(again.body.conversation._id, existing._id);
  const fresh = await call(controller.startDirectConversation, founder, { body: { userId: engineerB._id } });
  assert.equal(fresh.statusCode, 403);
});

test("unread count ignores conversations the user is not part of", async (t) => {
  const mine = { _id: id(), projectId: PROJECT, organizationId: ORG, type: "direct", participants: [founder._id, engineerA._id] };
  const theirs = { _id: id(), projectId: PROJECT, organizationId: ORG, type: "direct", participants: [founder._id, engineerB._id] };
  const msg = (conversationId) => ({ _id: id(), projectId: PROJECT, organizationId: ORG, conversationId, senderId: founder._id, readBy: [founder._id] });
  installFakeDb(t, {
    projects: [project()], users: allUsers, conversations: [mine, theirs],
    messages: [msg(null), msg(mine._id), msg(theirs._id), msg(theirs._id)]
  });
  const res = await call(controller.getUnreadCount, engineerA);
  assert.equal(res.body.count, 2);
});
