const assert = require("node:assert/strict");
const test = require("node:test");
const Task = require("../models/Task");
const {
    buildOverdueQuery,
    shouldResetOverdueFlag,
    taskUrlForRole
} = require("../jobs/overdueTaskJob");

const organizationId = "64b000000000000000000004";
const now = new Date("2026-12-02T10:00:00.000Z");

test("overdue query targets unnotified, unfinished tasks past endDate in one organization", () => {
    assert.deepEqual(buildOverdueQuery(organizationId, now), {
        organizationId,
        endDate: { $lt: now },
        status: { $ne: "Completed" },
        overdueNotifiedAt: null
    });
});

test("overdue query leads with the { organizationId, endDate, status } index fields", () => {
    const keys = Object.keys(buildOverdueQuery(organizationId, now));
    assert.deepEqual(keys.slice(0, 3), ["organizationId", "endDate", "status"]);

    const index = Task.schema.indexes().find(([fields]) =>
        Object.keys(fields).join(",") === "organizationId,endDate,status"
    );
    assert.ok(index, "expected the deadline index to exist on Task");
});

test("overdueNotifiedAt defaults to null", () => {
    const task = new Task({});
    assert.equal(task.overdueNotifiedAt, null);
});

test("flag resets only when endDate moves later or is removed", () => {
    const previous = new Date("2026-12-01T00:00:00.000Z");

    assert.equal(shouldResetOverdueFlag(previous, undefined), false);
    assert.equal(shouldResetOverdueFlag(previous, "2026-11-30"), false);
    assert.equal(shouldResetOverdueFlag(previous, previous.toISOString()), false);
    assert.equal(shouldResetOverdueFlag(previous, "2026-12-05"), true);
    assert.equal(shouldResetOverdueFlag(previous, null), true);
    assert.equal(shouldResetOverdueFlag(null, "2026-12-05"), true);
    assert.equal(shouldResetOverdueFlag(previous, "not-a-date"), false);
});

test("notification URL follows the recipient's role", () => {
    assert.equal(taskUrlForRole("Founder", "p1", "t1"), "/founder/project/p1?taskId=t1");
    assert.equal(taskUrlForRole("Site Engineer", "p1", "t1"), "/site-engineer/projects/p1?taskId=t1");
});
