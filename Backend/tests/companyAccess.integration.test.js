// Misc expenses, worker assignment and Google sign-in never cross companies.
// Skipped unless the dev dependency is installed: npm install --save-dev mongodb-memory-server
process.env.RESEND_API_KEY ||= "re_test";
process.env.secret_key ||= "test-secret";
process.env.GOOGLE_CLIENT_ID ||= "test-client";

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

test("company access checks", { skip, timeout: 60000 }, async (t) => {
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    t.after(async () => {
        await mongoose.disconnect();
        await mongo.stop();
    });
    const { OAuth2Client } = require("google-auth-library");
    const Organization = require("../models/Organization");
    const Project = require("../models/project");
    const User = require("../models/user");
    const Worker = require("../models/Worker");
    const projects = require("../controllers/projectController");
    const workers = require("../controllers/workersController");
    const { googleAuthHandler } = require("../controllers/googleAuthController");

    const makeCompany = async (name) => {
        const ownerId = new mongoose.Types.ObjectId();
        const engineerId = new mongoose.Types.ObjectId();
        const org = await Organization.create({ name, ownerId });
        const project = await Project.create({
            title: name, description: "Test", status: "Ongoing", startDate: new Date(),
            contractor: ownerId, siteEngineers: [engineerId], organizationId: org._id
        });
        const user = (id, role) => ({ User_id: String(id), organizationId: String(org._id), role });
        return {
            org,
            project,
            founder: user(ownerId, "Founder"),
            engineer: user(engineerId, "Site Engineer"),
            otherEngineer: user(new mongoose.Types.ObjectId(), "Site Engineer")
        };
    };
    const call = async (handler, req) => {
        const res = {
            status(code) { this.code = code; return this; },
            json(body) { this.body = body; return this; },
            cookie(name) { this.cookieName = name; return this; }
        };
        const io = { to: () => io, emit: () => {} };
        await handler({ params: {}, body: {}, app: { get: () => io }, ...req }, res);
        return res;
    };

    const own = await makeCompany("ABC");
    const other = await makeCompany("XYZ");
    const expense = { itemName: "Tea", purchaseDate: "2027-01-02", unit: "cup", quantity: 10, pricePerUnit: 12 };
    const params = { projectId: String(own.project._id) };

    await t.test("only the project's own engineers can add a misc expense", async () => {
        const add = (user) => call(projects.addMiscellaneousItem, { user, params, body: expense });
        assert.equal((await add(other.engineer)).code, 404);
        assert.equal((await add(own.otherEngineer)).code, 403);
        assert.equal((await Project.findById(own.project._id)).miscellaneousItems.length, 0);

        assert.equal((await add(own.engineer)).code, 201);
        const [item] = (await Project.findById(own.project._id)).miscellaneousItems;
        assert.equal(item.totalCost, 120);
        assert.equal(String(item.createdBy), own.engineer.User_id);
    });

    await t.test("only the company's Founder can approve it, and only with a real status", async () => {
        const [item] = (await Project.findById(own.project._id)).miscellaneousItems;
        const review = (user, status) => call(projects.updateMiscellaneousStatus, {
            user, params: { ...params, itemId: String(item._id) }, body: { status }
        });
        const saved = async () => (await Project.findById(own.project._id)).miscellaneousItems[0].status;
        assert.equal((await review(other.founder, "Approved")).code, 404);
        assert.equal((await review(own.founder, "Done")).code, 400);
        assert.equal((await review(own.founder, undefined)).code, 400);
        assert.equal(await saved(), "Pending");
        assert.equal((await review(own.founder, "Approved")).code, 200);
        assert.equal(await saved(), "Approved");
    });

    await t.test("a worker can't be assigned to another company's project", async () => {
        const worker = await Worker.create({ name: "Ravi", organizationId: own.org._id, createdBy: own.founder.User_id, dailyWage: 500 });
        const assign = (project) => call(workers.assignWorkerToProject, {
            user: own.founder, params: { workerId: String(worker._id) }, body: { projectId: String(project._id) }
        });
        assert.equal((await assign(other.project)).code, 404);
        assert.equal((await Worker.findById(worker._id)).status, "free");
        assert.equal((await assign(own.project)).code, 200);
    });

    await t.test("Google sign-in needs a verified email and a known account", async () => {
        await User.create({
            _id: own.founder.User_id, name: "Founder", email: "founder@example.test", password: "test-only-password",
            role: "Founder", organizationId: own.org._id
        });
        let payload;
        t.mock.method(OAuth2Client.prototype, "getToken", async () => ({ tokens: { id_token: "token" } }));
        t.mock.method(OAuth2Client.prototype, "verifyIdToken", async () => ({ getPayload: () => payload }));
        const signIn = (email, verified) => {
            payload = { email, email_verified: verified, name: "Founder" };
            return call(googleAuthHandler, { body: { code: "code" } });
        };

        const unverified = await signIn("founder@example.test", false);
        assert.equal(unverified.code, 403);
        assert.equal(unverified.cookieName, undefined);
        const unknown = await signIn("nobody@example.test", true);
        assert.equal(unknown.code, 200);
        assert.equal(unknown.body.success, false);
        assert.equal(unknown.cookieName, undefined);
        const known = await signIn("founder@example.test", true);
        assert.equal(known.body.success, true);
        assert.ok(known.cookieName);
    });
});
