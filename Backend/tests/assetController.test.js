const assert = require("node:assert/strict");
const test = require("node:test");

const Asset = require("../models/Asset");
const Organization = require("../models/Organization");
const Project = require("../models/project");
const controller = require("../controllers/assetController");

const ids = {
    organization: "64b000000000000000000001",
    founder: "64b000000000000000000002",
    firstProject: "64b000000000000000000003",
    secondProject: "64b000000000000000000004"
};

const response = () => ({
    statusCode: null,
    body: null,
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(body) {
        this.body = body;
        return this;
    }
});

test("global asset listing is scoped to the Founder's projects and searches filenames and tags", async (t) => {
    const projects = [
        { _id: ids.firstProject, title: "Legacy Site Project" },
        { _id: ids.secondProject, title: "Lakeside Office Renovation" }
    ];
    let projectFilter;
    let assetFilter;

    t.mock.method(Organization, "findOne", () => ({
        select: async () => ({ _id: ids.organization })
    }));
    t.mock.method(Project, "find", (filter) => {
        projectFilter = filter;
        return { select: async () => projects };
    });
    t.mock.method(Asset, "find", (filter) => {
        assetFilter = filter;
        return {
            sort() { return this; },
            skip() { return this; },
            async limit() { return []; }
        };
    });
    t.mock.method(Asset, "countDocuments", async () => 0);

    const res = response();
    await controller.listAssets({
        query: {
            assetType: "file",
            fileType: "pdf",
            search: "l",
            page: "1",
            limit: "20"
        },
        user: {
            User_id: ids.founder,
            organizationId: ids.organization,
            role: "Founder"
        }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(projectFilter, {
        organizationId: ids.organization,
        contractor: ids.founder
    });
    assert.equal(assetFilter.assetType, "file");
    assert.equal(assetFilter.fileType, "pdf");
    assert.deepEqual(assetFilter.projectId.$in, [ids.firstProject, ids.secondProject]);
    assert.equal(assetFilter.$or[0].originalName.source, "l");
    assert.equal(assetFilter.$or[1].tags.source, "l");
    assert.equal(assetFilter.$or.length, 2);
    assert.deepEqual(res.body.assets, []);

    const user = { User_id: ids.founder, organizationId: ids.organization, role: "Founder" };
    const imageRes = response();
    await controller.listAssets({ query: { assetType: "image", fileType: "jpg" }, user }, imageRes);
    assert.equal(imageRes.statusCode, 200);
    assert.equal(assetFilter.fileType, undefined);
    assert.equal(assetFilter.originalName.test("site.JPEG"), true);
    assert.equal(assetFilter.originalName.test("site.png"), false);

    const looseRes = response();
    await controller.listAssets({ query: { assetType: "file", folderId: "none" }, user }, looseRes);
    assert.equal(looseRes.statusCode, 200);
    assert.equal(assetFilter.folderId, null);
    await controller.listAssets({ query: { assetType: "file", folderId: ids.firstProject }, user }, response());
    assert.equal(assetFilter.folderId, ids.firstProject);
    await controller.listAssets({ query: { assetType: "file" }, user }, response());
    assert.equal("folderId" in assetFilter, false);

    const badRes = response();
    await controller.listAssets({ query: { fileType: "exe" }, user }, badRes);
    assert.equal(badRes.statusCode, 400);
    const badSort = response();
    await controller.listAssets({ query: { sort: "constructor" }, user }, badSort);
    assert.equal(badSort.statusCode, 400);
});

test("folders are scoped to the organization and only the creator or Founder can change them", async (t) => {
    const AssetFolder = require("../models/AssetFolder");
    const folderId = "64b000000000000000000009";
    const founder = { User_id: ids.founder, organizationId: ids.organization, role: "Founder" };
    const engineer = { User_id: "64b000000000000000000008", organizationId: ids.organization, role: "Site Engineer" };
    let created;
    let folderFilter;
    let countMatch;
    let moved;
    let deleted = false;

    t.mock.method(Organization, "findOne", () => ({ select: async () => ({ _id: ids.organization }) }));
    t.mock.method(Project, "find", () => ({ select: async () => [{ _id: ids.firstProject }] }));
    t.mock.method(AssetFolder, "create", async (value) => {
        if (value.nameKey === "drawing") throw Object.assign(new Error("duplicate"), { code: 11000 });
        created = value;
        return { _id: folderId, ...value };
    });
    t.mock.method(AssetFolder, "find", (filter) => {
        folderFilter = filter;
        return { sort: async () => [{ _id: folderId, name: "BOQ", createdBy: ids.founder }] };
    });
    t.mock.method(AssetFolder, "findOne", async (filter) => {
        folderFilter = filter;
        return { _id: folderId, createdBy: { toString: () => ids.founder }, async deleteOne() { deleted = true; } };
    });
    t.mock.method(Asset, "aggregate", async ([{ $match }]) => {
        countMatch = $match;
        return [{ _id: folderId, count: 8, sizeMB: 54.2 }];
    });
    t.mock.method(Asset, "updateMany", async (filter, update) => { moved = { filter, update }; });

    const call = async (name, req) => {
        const res = response();
        await controller[name](req, res);
        return res;
    };

    assert.equal((await call("createFolder", { body: { name: "  " }, user: founder })).statusCode, 400);
    assert.equal((await call("createFolder", { body: { name: { $gt: "" } }, user: founder })).statusCode, 400);
    assert.equal((await call("createFolder", { body: { name: "Drawing" }, user: founder })).statusCode, 409);
    assert.equal((await call("createFolder", { body: { name: " BOQ " }, user: engineer })).statusCode, 201);
    assert.deepEqual([created.name, created.nameKey, created.organizationId], ["BOQ", "boq", ids.organization]);

    const list = await call("listFolders", { query: {}, user: founder });
    assert.equal(list.body.folders[0].fileCount, 8);
    assert.equal(list.body.folders[0].totalSizeMB, 54.2);
    assert.deepEqual(folderFilter, { organizationId: ids.organization });
    assert.equal(String(countMatch.organizationId), ids.organization);
    assert.deepEqual(countMatch.projectId.$in, [ids.firstProject]);

    // The project filter counts one project's files, and only if the user can access it.
    let projectQuery;
    t.mock.method(Project, "findOne", (filter) => {
        projectQuery = filter;
        return { select: async () => ({ _id: ids.secondProject, contractor: ids.founder, siteEngineers: [] }) };
    });
    const query = { projectId: ids.secondProject };
    assert.equal((await call("listFolders", { query, user: founder })).statusCode, 200);
    assert.deepEqual(projectQuery, { _id: ids.secondProject, organizationId: ids.organization });
    assert.deepEqual(countMatch.projectId.$in, [ids.secondProject]);
    assert.equal((await call("listFolders", { query, user: engineer })).statusCode, 403);
    assert.equal((await call("listFolders", { query: { projectId: "bad" }, user: founder })).statusCode, 400);

    assert.equal((await call("deleteFolder", { params: { folderId }, user: engineer })).statusCode, 403);
    assert.equal(deleted, false);
    assert.equal((await call("deleteFolder", { params: { folderId }, user: founder })).statusCode, 200);
    assert.equal(folderFilter.organizationId, ids.organization);
    assert.equal(deleted, true);
    assert.equal(moved.filter.organizationId, ids.organization);
    assert.deepEqual(moved.update, { $set: { folderId: null } });
});

test("files are renamed only by the Founder or uploader, and keep their extension", async (t) => {
    const assetId = "64b000000000000000000007";
    const engineer = { User_id: "64b000000000000000000008", organizationId: ids.organization, role: "Site Engineer" };
    const founder = { User_id: ids.founder, organizationId: ids.organization, role: "Founder" };
    const asset = {
        _id: assetId, assetType: "file", fileType: "pdf", originalName: "Plan.pdf",
        projectId: ids.firstProject, uploaderId: ids.founder, saved: 0, async save() { this.saved += 1; }
    };
    let filter;
    t.mock.method(Asset, "findOne", async (value) => { filter = value; return asset; });
    t.mock.method(Organization, "findOne", () => ({ select: async () => ({ _id: ids.organization }) }));
    t.mock.method(Project, "findOne", () => ({
        select: async () => ({ _id: ids.firstProject, contractor: ids.founder, siteEngineers: [engineer.User_id] })
    }));
    const rename = async (name, user = founder) => {
        const res = response();
        await controller.renameAsset({ params: { assetId }, body: { name }, user }, res);
        return res;
    };

    assert.equal((await rename("New", engineer)).statusCode, 403);
    for (const bad of ["", "  ", ".pdf", "a/b", "x".repeat(260), { $gt: "" }]) assert.equal((await rename(bad)).statusCode, 400);
    assert.equal(asset.saved, 0);
    assert.equal((await rename("Ground Floor")).body.originalName, "Ground Floor.pdf");
    assert.equal((await rename("Final.PDF")).body.originalName, "Final.pdf");
    assert.equal((await rename("virus.exe")).body.originalName, "virus.exe.pdf");
    assert.equal(filter.organizationId, ids.organization);
});

test("a file's content is sent only to users of its project", async (t) => {
    const { s3Client } = require("../utils/awsS3");
    const asset = {
        assetType: "file", fileType: "pdf", fileKey: "key", originalName: "Plan \u20b9.pdf",
        projectId: ids.firstProject, uploaderId: ids.founder
    };
    let engineers = [];
    t.mock.method(Asset, "findOne", async () => asset);
    t.mock.method(Project, "findOne", () => ({
        select: async () => ({ _id: ids.firstProject, contractor: ids.founder, siteEngineers: engineers })
    }));
    const send = t.mock.method(s3Client, "send", async () => ({
        Body: { transformToByteArray: async () => Uint8Array.from(Buffer.from("%PDF-1")) }
    }));
    const download = async () => {
        const headers = {};
        const res = Object.assign(response(), {
            setHeader(key, value) { headers[key] = value; },
            send(body) { this.body = body; return this; }
        });
        await controller.downloadAsset({
            params: { assetId: "64b000000000000000000007" },
            user: { User_id: "64b000000000000000000008", organizationId: ids.organization, role: "Site Engineer" }
        }, res);
        return { res, headers };
    };

    assert.equal((await download()).res.statusCode, 403);
    assert.equal(send.mock.callCount(), 0);

    engineers = ["64b000000000000000000008"];
    const { res, headers } = await download();
    assert.equal(res.statusCode, 200);
    assert.equal(Buffer.isBuffer(res.body) && res.body.toString(), "%PDF-1");
    assert.equal(headers["Content-Type"], "application/pdf");
    assert.match(headers["Content-Disposition"], /^attachment; filename\*=UTF-8''Plan%20%E2%82%B9\.pdf$/);
});
