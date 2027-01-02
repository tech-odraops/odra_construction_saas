// Runs against an in-memory MongoDB.
// Skipped unless the dev dependency is installed: npm install --save-dev mongodb-memory-server
const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

let MongoMemoryServer;
try {
    ({ MongoMemoryServer } = require("mongodb-memory-server"));
} catch {
    MongoMemoryServer = null;
}
const skip = MongoMemoryServer ? false : "mongodb-memory-server is not installed";

const NAMES = ["Drawings", "BOQ & Estimates", "Quotations", "Purchase Order", "Invoices & Bills"];

test("ready-made asset folders", { skip, timeout: 60000 }, async (t) => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    t.after(async () => {
        await mongoose.disconnect();
        await mongo.stop();
    });
    const Organization = require("../models/Organization");
    const AssetFolder = require("../models/AssetFolder");
    const TaskCategory = require("../models/TaskCategory");
    const controller = require("../controllers/assetController");
    await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));

    const makeOrg = async (fields = {}) => {
        const ownerId = new mongoose.Types.ObjectId();
        const org = await Organization.create({ name: "ABC", ownerId, ...fields });
        return { org, user: { User_id: String(ownerId), organizationId: String(org._id), role: "Founder" } };
    };
    const call = async (name, req) => {
        const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
        await controller[name]({ query: {}, ...req }, res);
        return res;
    };
    const names = (res) => res.body.folders.map((folder) => folder.name);

    await t.test("a new company gets all five in order, even when two people open Assets together", async () => {
        const { org, user } = await makeOrg();
        await Promise.all([call("listFolders", { user }), call("listFolders", { user })]);
        const list = await call("listFolders", { user });
        assert.deepEqual(names(list).sort(), [...NAMES].sort());
        assert.ok(list.body.folders.every((folder) => folder.isDefault && folder.fileCount === 0));
        assert.equal(await TaskCategory.countDocuments({ organizationId: org._id }), 8);
    });

    await t.test("an existing company keeps its folders and deleted task categories stay deleted", async () => {
        const { org, user } = await makeOrg({ defaultListsVersion: 1 });
        const folder = (name) => AssetFolder.create({ organizationId: org._id, name, nameKey: name.toLowerCase(), createdBy: org.ownerId });
        await folder("drawings");
        await folder("Purchase Orders");
        await folder("Site notes");
        const list = await call("listFolders", { user });
        assert.deepEqual(names(list), ["drawings", "Purchase Orders", "Site notes", "BOQ & Estimates", "Quotations", "Invoices & Bills"]);
        assert.deepEqual(list.body.folders.filter((item) => !item.isDefault).map((item) => item.name), ["Site notes"]);
        assert.equal(await TaskCategory.countDocuments({ organizationId: org._id }), 0);
    });

    await t.test("a deleted ready-made folder does not come back, and companies stay separate", async () => {
        const first = await makeOrg();
        const second = await makeOrg();
        const list = await call("listFolders", { user: first.user });
        assert.deepEqual(names(list), NAMES);
        await call("deleteFolder", { user: first.user, params: { folderId: String(list.body.folders[0].folderId) } });
        // A server restart forgets which companies were checked.
        delete require.cache[require.resolve("../utils/organizationDefaults")];
        await require("../utils/organizationDefaults").ensureOrganizationDefaults(first.org._id);
        assert.deepEqual(names(await call("listFolders", { user: first.user })), NAMES.slice(1));
        assert.equal(await AssetFolder.countDocuments({ organizationId: second.org._id }), 0);
    });
});
