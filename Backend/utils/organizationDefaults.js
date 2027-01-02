const Organization = require("../models/Organization");
const TaskCategory = require("../models/TaskCategory");
const TaskUnit = require("../models/TaskUnit");
const TaskIssueTag = require("../models/TaskIssueTag");
const AssetFolder = require("../models/AssetFolder");

// Bump when a list is added, and seed it only for organizations below that
// version, so entries a team deleted from older lists don't come back.
const TASK_LISTS_VERSION = 1;
const ASSET_FOLDERS_VERSION = 2;
const DEFAULT_LISTS_VERSION = ASSET_FOLDERS_VERSION;

// Agreed with the client on 18 Dec 2026.
const DEFAULT_TASK_CATEGORIES = [
    "General", "Carpentry", "Ceiling", "Civil", "Electrical", "Foundation", "HVAC", "Plumbing"
].map(name => ({ name }));

const DEFAULT_TASK_UNITS = [
    { abbreviation: "Nos", name: "Numbers" },
    { abbreviation: "Rft", name: "Running feet" },
    { abbreviation: "Sq.ft", name: "Square feet" },
    { abbreviation: "Cu.m", name: "Cubic metre" },
    { abbreviation: "Brass", name: "Brass (100 cu.ft)" },
    { abbreviation: "Kg", name: "Kilogram" },
    { abbreviation: "MT", name: "Metric tonne" },
    { abbreviation: "Bags", name: "Bags" },
    { abbreviation: "Pts", name: "Points" }
];

const DEFAULT_ISSUE_TAGS = [
    "Material shortage", "Material quality", "Labour shortage", "Equipment breakdown",
    "Design / drawing issue", "Safety", "Quality / rework", "Weather", "Delay",
    "Client change", "Vendor delay", "Payment", "Site access", "Approval pending",
    "Measurement mismatch", "Other"
].map(name => ({ name }));

// Approved by Nitin on 2 Jan 2027. PO PDFs are saved in "Purchase Order".
const DEFAULT_ASSET_FOLDERS = [
    "Drawings", "BOQ & Estimates", "Quotations", "Purchase Order", "Invoices & Bills"
].map(name => ({ name, nameKey: name.toLowerCase(), isDefault: true }));

const lower = value => String(value || "").trim().toLowerCase();

const onlyDuplicateErrors = error =>
    error?.code === 11000 ||
    (Array.isArray(error?.writeErrors) && error.writeErrors.length > 0 &&
        error.writeErrors.every(writeError => (writeError.code ?? writeError.err?.code) === 11000));

// Adds the entries the organization doesn't have yet. A name (or unit
// abbreviation) that already exists in any case is left alone, so nothing
// is duplicated or overwritten.
const insertMissing = async (Model, organizationId, createdBy, entries, keys) => {
    const existing = await Model.find({ organizationId }).select(keys.join(" ")).lean();
    const taken = new Set(
        existing.flatMap(doc => keys.map(key => `${key}:${lower(doc[key])}`))
    );
    const missing = entries.filter(entry =>
        !keys.some(key => taken.has(`${key}:${lower(entry[key])}`))
    );
    if (!missing.length) return;

    try {
        await Model.insertMany(
            missing.map(entry => ({ ...entry, organizationId, createdBy })),
            { ordered: false }
        );
    } catch (error) {
        // Another request seeded the same entries at the same time.
        if (!onlyDuplicateErrors(error)) throw error;
    }
};

const seedAssetFolders = async (organizationId, createdBy) => {
    // "Purchase Orders" also receives the PO PDFs, so it counts as the ready-made folder.
    const poFolder = await AssetFolder.findOne({ organizationId, nameKey: "purchase orders" }).select("_id").lean();
    const folders = poFolder
        ? DEFAULT_ASSET_FOLDERS.filter(folder => folder.nameKey !== "purchase order")
        : DEFAULT_ASSET_FOLDERS;
    await insertMissing(AssetFolder, organizationId, createdBy, folders, ["nameKey"]);
    // A folder the team had already made under the same name becomes the ready-made one.
    await AssetFolder.updateMany(
        {
            organizationId,
            nameKey: { $in: [...DEFAULT_ASSET_FOLDERS.map(folder => folder.nameKey), "purchase orders"] }
        },
        { $set: { isDefault: true } }
    );
};

// Organizations already checked by this server process.
const seededOrganizations = new Set();

// Seeds the ready-made task categories, units, issue tags and asset folders
// once per organization, for new and existing organizations alike. Entries a team
// deletes later are not brought back.
const ensureOrganizationDefaults = async (organizationId) => {
    const key = String(organizationId || "");
    if (!key || seededOrganizations.has(key)) return;

    const organization = await Organization.findOne({
        _id: organizationId,
        defaultListsVersion: { $not: { $gte: DEFAULT_LISTS_VERSION } }
    }).select("ownerId defaultListsVersion").lean();

    if (organization) {
        const { _id, ownerId, defaultListsVersion: version = 0 } = organization;
        await Promise.all([
            ...(version < TASK_LISTS_VERSION ? [
                insertMissing(TaskCategory, _id, ownerId, DEFAULT_TASK_CATEGORIES, ["name"]),
                insertMissing(TaskUnit, _id, ownerId, DEFAULT_TASK_UNITS, ["name", "abbreviation"]),
                insertMissing(TaskIssueTag, _id, ownerId, DEFAULT_ISSUE_TAGS, ["name"])
            ] : []),
            ...(version < ASSET_FOLDERS_VERSION ? [seedAssetFolders(_id, ownerId)] : [])
        ]);
        await Organization.updateOne(
            { _id: organization._id },
            { $set: { defaultListsVersion: DEFAULT_LISTS_VERSION } }
        );
    }

    seededOrganizations.add(key);
};

// Same, but a failure only logs: a list page should still load.
const ensureOrganizationDefaultsSafely = async (organizationId) => {
    try {
        await ensureOrganizationDefaults(organizationId);
    } catch (error) {
        console.error("Seeding default lists failed:", error.message);
    }
};

// Maps chosen issue tags to the organization's list, using the list's
// spelling when the name matches in any case. Tags must come from the
// list: people pick from the ready-made tags and can't add their own.
// Returns the tag names to store.
const resolveIssueTags = async ({ organizationId, tags = [] }) => {
    const unique = [];
    const seen = new Set();
    tags.map(tag => String(tag || "").trim()).filter(Boolean).forEach(tag => {
        if (seen.has(lower(tag))) return;
        seen.add(lower(tag));
        unique.push(tag);
    });
    if (!unique.length) return [];

    await ensureOrganizationDefaultsSafely(organizationId);
    const existing = await TaskIssueTag.find({ organizationId, isActive: true }).select("name").lean();
    const byName = new Map(existing.map(tag => [lower(tag.name), tag.name]));
    const unknown = unique.filter(tag => !byName.has(lower(tag)));

    if (unknown.length) {
        const error = new Error(`Choose tags from the list. Not on the list: ${unknown.join(", ")}.`);
        error.statusCode = 400;
        throw error;
    }

    return unique.map(tag => byName.get(lower(tag)));
};

module.exports = {
    DEFAULT_LISTS_VERSION,
    DEFAULT_TASK_CATEGORIES,
    DEFAULT_TASK_UNITS,
    DEFAULT_ISSUE_TAGS,
    DEFAULT_ASSET_FOLDERS,
    ensureOrganizationDefaults,
    ensureOrganizationDefaultsSafely,
    resolveIssueTags
};
