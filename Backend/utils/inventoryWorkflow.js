const mongoose = require("mongoose");
const Project = require("../models/project");
const User = require("../models/user");
const InventoryItem = require("../models/inventoryItem");
const InventoryLocation = require("../models/InventoryLocation");
const InventoryCounter = require("../models/InventoryCounter");
const InventoryStockMovement = require("../models/InventoryStockMovement");
const { EPSILON } = require("./inventoryWorkflowRules");

class InventoryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fail = (status, message) => {
  throw new InventoryError(status, message);
};

// Runs fn(session) in a Mongo transaction; write conflicts are retried by the driver.
const runInTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const canAccessProject = (project, user) => {
  if (user.role === "Founder") return true;
  const userId = String(user.User_id);
  return user.role === "Site Engineer" &&
    (project.siteEngineers || []).some((engineerId) => String(engineerId) === userId);
};

// Founder: every project in the org. Site Engineer: projects they are assigned to.
const getAuthorizedProject = async (projectId, user, { session } = {}) => {
  if (!mongoose.isValidObjectId(projectId)) {
    return { error: { status: 400, message: "Invalid project ID" } };
  }

  const project = await Project.findOne({
    _id: projectId,
    organizationId: user.organizationId
  }).session(session || null);

  if (!project) {
    return { error: { status: 404, message: "Project not found" } };
  }
  if (!canAccessProject(project, user)) {
    return { error: { status: 403, message: "You are not authorized to access this project" } };
  }

  return { project };
};

const getProjectLocation = (project, { session } = {}) =>
  InventoryLocation.findOne({
    organizationId: project.organizationId,
    projectId: project._id,
    type: "project_site"
  }).session(session || null);

// Creates the project's site location if missing. Only called on project create and in the migration.
const ensureProjectLocation = async (project, { session, userId } = {}) => {
  const filter = {
    organizationId: project.organizationId,
    projectId: project._id,
    type: "project_site"
  };
  return InventoryLocation.findOneAndUpdate(
    filter,
    {
      $setOnInsert: {
        name: project.title,
        isActive: true,
        createdBy: userId || project.contractor
      }
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, session }
  );
};

const getAccessibleLocation = async (locationId, user, { session, includeInactive = false } = {}) => {
  if (!mongoose.isValidObjectId(locationId)) {
    return { error: { status: 400, message: "Invalid location ID" } };
  }

  const filter = { _id: locationId, organizationId: user.organizationId };
  if (!includeInactive) filter.isActive = true;
  const location = await InventoryLocation.findOne(filter).session(session || null);
  if (!location) {
    return { error: { status: 404, message: "Inventory location not found" } };
  }

  let project = null;
  if (location.type === "project_site" || location.type === "holder") {
    const access = await getAuthorizedProject(location.projectId, user, { session });
    if (access.error) return access;
    project = access.project;
  } else if (!["Founder", "Site Engineer"].includes(user.role)) {
    return { error: { status: 403, message: "You are not authorized to access this location" } };
  }

  return { location, project };
};

// Throwing variant for use inside transactions.
const requireLocation = async (locationId, user, options) => {
  const access = await getAccessibleLocation(locationId, user, options);
  if (access.error) fail(access.error.status, access.error.message);
  return access;
};

const assertProjectNotCompleted = (project) => {
  if (project?.status === "Completed") fail(400, "Inventory is locked for completed projects");
};

// null = no restriction (Founder sees the whole org); otherwise the location IDs a Site Engineer may see.
const getLocationScope = async (user) => {
  if (user.role === "Founder") return null;
  const projects = await Project.find({
    organizationId: user.organizationId,
    siteEngineers: user.User_id
  }).select("_id");
  const locations = await InventoryLocation.find({
    organizationId: user.organizationId,
    $or: [
      { type: "warehouse" },
      { projectId: { $in: projects.map((project) => project._id) } }
    ]
  }).select("_id");
  return locations.map((location) => location._id);
};

// A user referenced by the client (assignee, POC, holder) must be active, in the org, and able to reach the project.
const requireProjectMember = async (userId, project, organizationId, label, { session } = {}) => {
  if (!mongoose.isValidObjectId(userId)) fail(400, `${label} is not a valid user`);
  const member = await User.findOne({
    _id: userId,
    organizationId,
    status: "active",
    role: { $in: ["Founder", "Site Engineer"] }
  }).select("_id name role fcmToken").session(session || null);
  if (!member) fail(400, `${label} must be an active Founder or Site Engineer in your organization`);
  if (project && !canAccessProject(project, { role: member.role, User_id: member._id })) {
    fail(400, `${label} must have access to this project`);
  }
  return member;
};

const ensureStockRow = async ({ location, material, userId, session }) =>
  InventoryItem.findOneAndUpdate(
    {
      organizationId: location.organizationId,
      locationId: location._id,
      materialId: material._id
    },
    {
      $setOnInsert: {
        projectId: location.type === "project_site" ? location.projectId : null,
        name: material.name,
        unit: material.unit,
        pricePerUnit: 0,
        totalQuantity: 0,
        availableQuantity: 0,
        createdBy: userId
      }
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, session }
  );

const writeMovement = ({ row, location, material, type, direction, quantity, unitCost, sourceType, sourceId, counterpartyLocationId, comment, userId, session }) =>
  InventoryStockMovement.create([{
    organizationId: location.organizationId,
    locationId: location._id,
    projectId: location.projectId || null,
    materialId: material._id,
    stockItemId: row._id,
    type,
    direction,
    quantity,
    unitCost,
    value: quantity * unitCost,
    balanceAfter: row.availableQuantity,
    sourceType,
    sourceId: sourceId || null,
    counterpartyLocationId: counterpartyLocationId || null,
    comment: comment || "",
    createdBy: userId
  }], { session });

// Adds stock, re-averages the running unit price, and writes the ledger entry.
const stockIn = async ({ location, material, quantity, unitCost, type, sourceType, sourceId, counterpartyLocationId, comment, userId, session }) => {
  const row = await ensureStockRow({ location, material, userId, session });
  const newQuantity = { $add: ["$availableQuantity", quantity] };
  const updated = await InventoryItem.findOneAndUpdate(
    { _id: row._id },
    [{
      $set: {
        pricePerUnit: {
          $cond: [
            { $gt: [newQuantity, 0] },
            {
              $divide: [
                { $add: [{ $multiply: ["$availableQuantity", "$pricePerUnit"] }, quantity * unitCost] },
                newQuantity
              ]
            },
            unitCost
          ]
        },
        availableQuantity: newQuantity,
        totalQuantity: { $add: ["$totalQuantity", quantity] }
      }
    }],
    { new: true, session }
  );
  await writeMovement({
    row: updated, location, material, type, direction: "in", quantity, unitCost,
    sourceType, sourceId, counterpartyLocationId, comment, userId, session
  });
  return updated;
};

// Removes stock only if enough is available; out entries don't change the running price.
const stockOut = async ({ location, material, quantity, unitCost, type, sourceType, sourceId, counterpartyLocationId, comment, userId, session }) => {
  const updated = await InventoryItem.findOneAndUpdate(
    {
      organizationId: location.organizationId,
      locationId: location._id,
      materialId: material._id,
      availableQuantity: { $gte: quantity - EPSILON }
    },
    { $inc: { availableQuantity: -quantity } },
    { new: true, session }
  );
  if (!updated) fail(409, `Insufficient stock for ${material.name} at ${location.name}`);
  if (updated.availableQuantity < 0) {
    updated.availableQuantity = 0;
    await InventoryItem.updateOne({ _id: updated._id }, { $set: { availableQuantity: 0 } }, { session });
  }
  const cost = unitCost == null ? updated.pricePerUnit : unitCost;
  await writeMovement({
    row: updated, location, material, type, direction: "out", quantity, unitCost: cost,
    sourceType, sourceId, counterpartyLocationId, comment, userId, session
  });
  return { row: updated, unitCost: cost };
};

const nextCounterValue = async (organizationId, key, session) => {
  const counter = await InventoryCounter.findOneAndUpdate(
    { organizationId, key },
    { $inc: { value: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true, session }
  );
  return counter.value;
};

const peekCounterValue = async (organizationId, key) => {
  const counter = await InventoryCounter.findOne({ organizationId, key });
  return (counter?.value || 0) + 1;
};

// Consumes counter values until a number not already taken (e.g. by a hand-edited number) is found.
const generateDocumentNumber = async ({ organizationId, key, format, model, field, session }) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = format(await nextCounterValue(organizationId, key, session));
    const taken = await model.exists({ organizationId, [field]: candidate }).session(session || null);
    if (!taken) return candidate;
  }
  return fail(409, "Could not generate a unique number. Please try again.");
};

// Preview of the next free number; does not consume the counter.
const previewDocumentNumber = async ({ organizationId, key, format, model, field }) => {
  let sequence = await peekCounterValue(organizationId, key);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = format(sequence);
    if (!(await model.exists({ organizationId, [field]: candidate }))) return candidate;
    sequence += 1;
  }
  return format(sequence);
};

// Uses the number the user kept or typed; consumes the counter only when it is the suggested next number.
const assignDocumentNumber = async ({ provided, organizationId, key, format, model, field, session }) => {
  if (!provided) return generateDocumentNumber({ organizationId, key, format, model, field, session });
  const taken = await model.exists({ organizationId, [field]: provided }).session(session || null);
  if (taken) fail(409, `${provided} is already in use`);
  const counter = await InventoryCounter.findOne({ organizationId, key }).session(session || null);
  if (provided === format((counter?.value || 0) + 1)) await nextCounterValue(organizationId, key, session);
  return provided;
};

module.exports = {
  InventoryError,
  assignDocumentNumber,
  assertProjectNotCompleted,
  canAccessProject,
  ensureProjectLocation,
  ensureStockRow,
  fail,
  generateDocumentNumber,
  getAccessibleLocation,
  getAuthorizedProject,
  getLocationScope,
  getProjectLocation,
  nextCounterValue,
  previewDocumentNumber,
  requireLocation,
  requireProjectMember,
  runInTransaction,
  stockIn,
  stockOut
};
