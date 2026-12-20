const Organization = require("../models/Organization");
const TaskCategory = require("../models/TaskCategory");
const TaskUnit = require("../models/TaskUnit");
const TaskIssueTag = require("../models/TaskIssueTag");

// Bump when a list below changes, so every organization gets the new entries.
const DEFAULT_LISTS_VERSION = 1;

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

// Organizations already checked by this server process.
const seededOrganizations = new Set();

// Seeds the ready-made task categories, units and issue tags once per
// organization, for new and existing organizations alike. Entries a team
// deletes later are not brought back.
const ensureOrganizationDefaults = async (organizationId) => {
    const key = String(organizationId || "");
    if (!key || seededOrganizations.has(key)) return;

    const organization = await Organization.findOne({
        _id: organizationId,
        defaultListsVersion: { $not: { $gte: DEFAULT_LISTS_VERSION } }
    }).select("ownerId").lean();

    if (organization) {
        await Promise.all([
            insertMissing(TaskCategory, organization._id, organization.ownerId, DEFAULT_TASK_CATEGORIES, ["name"]),
            insertMissing(TaskUnit, organization._id, organization.ownerId, DEFAULT_TASK_UNITS, ["name", "abbreviation"]),
            insertMissing(TaskIssueTag, organization._id, organization.ownerId, DEFAULT_ISSUE_TAGS, ["name"])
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
        console.error("Seeding default task lists failed:", error.message);
    }
};

// Maps typed issue tags to the organization's list: reuses the existing
// spelling when the name matches in any case, and adds new names to the
// list so they can be picked next time. Returns the tag names to store.
const resolveIssueTags = async ({ organizationId, userId, tags = [] }) => {
    const unique = [];
    const seen = new Set();
    tags.map(tag => String(tag || "").trim()).filter(Boolean).forEach(tag => {
        if (seen.has(lower(tag))) return;
        seen.add(lower(tag));
        unique.push(tag);
    });
    if (!unique.length) return [];

    const existing = await TaskIssueTag.find({ organizationId }).select("name").lean();
    const byName = new Map(existing.map(tag => [lower(tag.name), tag.name]));
    const missing = unique.filter(tag => !byName.has(lower(tag)));

    if (missing.length) {
        try {
            await TaskIssueTag.insertMany(
                missing.map(name => ({ organizationId, name, createdBy: userId })),
                { ordered: false }
            );
        } catch (error) {
            if (!onlyDuplicateErrors(error)) throw error;
        }
        missing.forEach(tag => byName.set(lower(tag), tag));
    }

    return unique.map(tag => byName.get(lower(tag)));
};

module.exports = {
    DEFAULT_LISTS_VERSION,
    DEFAULT_TASK_CATEGORIES,
    DEFAULT_TASK_UNITS,
    DEFAULT_ISSUE_TAGS,
    ensureOrganizationDefaults,
    ensureOrganizationDefaultsSafely,
    resolveIssueTags
};
