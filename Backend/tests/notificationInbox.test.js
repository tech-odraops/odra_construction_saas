const assert = require("node:assert/strict");
const test = require("node:test");
const Notification = require("../models/Notification");
const { saveInboxNotifications } = require("../services/notificationInbox.service");

const organizationId = "64b000000000000000000004";
const userA = "64b0000000000000000000a1";
const userB = "64b0000000000000000000b2";

const fakeIo = () => {
    const emitted = [];
    return {
        emitted,
        to: room => ({ emit: (event, payload) => emitted.push({ room, event, payload }) })
    };
};

test("saves one entry per recipient, keeps only in-app paths, and emits inbox:new", async (t) => {
    let inserted;
    t.mock.method(Notification, "insertMany", async docs => {
        inserted = docs;
        return docs.map((doc, index) => ({ ...doc, _id: `n${index}`, createdAt: new Date() }));
    });
    const io = fakeIo();

    await saveInboxNotifications({
        io,
        organizationId,
        entries: [
            { userId: userA, url: "/founder/project/p1?chat=1" },
            { userId: userA, url: "/founder/project/p1?chat=1" },
            { userId: userB, url: "https://evil.example/" },
            { userId: "not-an-id", url: "/x" }
        ],
        type: "chat",
        title: "New message",
        body: "x".repeat(600)
    });

    assert.equal(inserted.length, 2);
    assert.equal(inserted[0].url, "/founder/project/p1?chat=1");
    assert.equal(inserted[1].url, "");
    assert.equal(inserted[0].body.length, 500);
    assert.ok(inserted.every(doc => doc.organizationId === organizationId));
    assert.deepEqual(io.emitted.map(e => [e.room, e.event]), [
        [`user-${userA}`, "inbox:new"],
        [`user-${userB}`, "inbox:new"]
    ]);
});

test("never throws when saving fails", async (t) => {
    t.mock.method(Notification, "insertMany", async () => { throw new Error("db down"); });
    const saved = await saveInboxNotifications({
        organizationId,
        entries: [{ userId: userA, url: "/" }],
        type: "task_created",
        title: "Task"
    });
    assert.deepEqual(saved, []);
});

test("skips when organization or title is missing", async (t) => {
    const spy = t.mock.method(Notification, "insertMany", async docs => docs);
    await saveInboxNotifications({ entries: [{ userId: userA }], type: "x", title: "t" });
    await saveInboxNotifications({ organizationId, entries: [{ userId: userA }], type: "x" });
    assert.equal(spy.mock.callCount(), 0);
});
