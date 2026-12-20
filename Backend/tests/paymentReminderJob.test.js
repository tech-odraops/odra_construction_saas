const assert = require("node:assert/strict");
const test = require("node:test");
const {
    buildReminderQuery,
    todayInIndia,
    REMINDER_DAYS_BEFORE
} = require("../jobs/paymentReminderJob");
const {
    DEFAULT_TASK_CATEGORIES,
    DEFAULT_TASK_UNITS,
    DEFAULT_ISSUE_TAGS
} = require("../utils/organizationDefaults");

const organizationId = "64b000000000000000000004";

test("today is counted in India time", () => {
    // 20:00 UTC on 19 Dec is already 20 Dec in India.
    assert.equal(todayInIndia(new Date("2026-12-19T20:00:00.000Z")).toISOString(), "2026-12-20T00:00:00.000Z");
    assert.equal(todayInIndia(new Date("2026-12-19T10:00:00.000Z")).toISOString(), "2026-12-19T00:00:00.000Z");
});

test("reminder window covers today up to 3 days ahead, once per date", () => {
    const query = buildReminderQuery(organizationId, new Date("2026-12-19T04:00:00.000Z"));
    assert.equal(REMINDER_DAYS_BEFORE, 3);
    assert.equal(query.organizationId, organizationId);
    assert.deepEqual(query.status, { $in: ["open", "closed"] });
    assert.equal(query.expectedPaymentDate.$gte.toISOString(), "2026-12-19T00:00:00.000Z");
    assert.equal(query.expectedPaymentDate.$lte.toISOString(), "2026-12-22T00:00:00.000Z");
    assert.equal(query.paymentReminderSentAt, null);
});

test("ready-made lists match the agreed client lists", () => {
    assert.deepEqual(
        DEFAULT_TASK_CATEGORIES.map((entry) => entry.name),
        ["General", "Carpentry", "Ceiling", "Civil", "Electrical", "Foundation", "HVAC", "Plumbing"]
    );
    assert.deepEqual(
        DEFAULT_TASK_UNITS.map((entry) => entry.abbreviation),
        ["Nos", "Rft", "Sq.ft", "Cu.m", "Brass", "Kg", "MT", "Bags", "Pts"]
    );
    assert.equal(DEFAULT_ISSUE_TAGS.length, 16);
    assert.equal(new Set(DEFAULT_ISSUE_TAGS.map((entry) => entry.name.toLowerCase())).size, 16);
});
