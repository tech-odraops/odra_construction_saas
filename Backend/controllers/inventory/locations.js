const mongoose = require("mongoose");
const Project = require("../../models/project");
const InventoryItem = require("../../models/inventoryItem");
const InventoryLocation = require("../../models/InventoryLocation");
const InventoryMaterial = require("../../models/InventoryMaterial");
const InventoryStockMovement = require("../../models/InventoryStockMovement");
const User = require("../../models/user");
const {
  assertProjectNotCompleted,
  fail,
  getAccessibleLocation,
  getAuthorizedProject,
  requireLocation,
  requireProjectMember,
  runInTransaction,
  stockIn,
  stockOut
} = require("../../utils/inventoryWorkflow");
const { stockAlertState, summarizeMovementTotals } = require("../../utils/inventoryWorkflowRules");
const {
  emitStockUpdate,
  handleError,
  optionalNumber,
  optionalString,
  sendError
} = require("./shared");

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LOCATION_TYPES = ["project_site", "warehouse", "holder"];

const loadActiveMaterial = async (materialId, organizationId, session) => {
  if (!mongoose.isValidObjectId(materialId)) fail(400, "A valid material is required");
  const material = await InventoryMaterial.findOne({
    _id: materialId,
    organizationId,
    isActive: true
  }).session(session || null);
  if (!material) fail(404, "Material not found or inactive");
  return material;
};

const parseQuantity = (value) => {
  const quantity = optionalNumber(value, "Quantity", { allowNull: false });
  if (quantity === undefined || quantity <= 0) fail(400, "Quantity must be greater than zero");
  return quantity;
};

const parseComment = (value) => optionalString(value, "Comment", { max: 1000 }) || "";

const stockRowResponse = (row) => {
  const plain = row.toObject ? row.toObject() : row;
  const alertState = stockAlertState(plain);
  return {
    ...plain,
    alertState,
    isLowStock: alertState === "below",
    stockWorth: plain.availableQuantity * plain.pricePerUnit
  };
};

// Finds or creates the holder location for a team member under a project.
const ensureHolderLocation = async ({ project, holder, user, session }) => {
  const filter = {
    organizationId: user.organizationId,
    type: "holder",
    projectId: project._id,
    holderUserId: holder._id
  };
  return InventoryLocation.findOneAndUpdate(
    filter,
    {
      $setOnInsert: { name: holder.name, createdBy: user.User_id },
      $set: { isActive: true }
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, session }
  );
};

exports.listLocations = async (req, res) => {
  try {
    const { user } = req;
    const filter = { organizationId: user.organizationId, isActive: true };
    if (req.query.includeInactive === "true") delete filter.isActive;
    if (req.query.type) {
      if (!LOCATION_TYPES.includes(req.query.type)) return sendError(res, 400, "Invalid location type");
      filter.type = req.query.type;
    }

    if (req.query.projectId) {
      const access = await getAuthorizedProject(req.query.projectId, user);
      if (access.error) return sendError(res, access.error.status, access.error.message);
      filter.projectId = access.project._id;
    } else if (user.role !== "Founder") {
      const projects = await Project.find({
        organizationId: user.organizationId,
        siteEngineers: user.User_id
      }).select("_id");
      filter.$or = [
        { type: "warehouse" },
        { projectId: { $in: projects.map((project) => project._id) } }
      ];
    }

    const typeOrder = { project_site: 0, warehouse: 1, holder: 2 };
    const locations = (await InventoryLocation.find(filter).populate("holderUserId", "name role"))
      .sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || a.name.localeCompare(b.name));
    return res.status(200).json({ success: true, locations });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.createLocation = async (req, res) => {
  try {
    const type = req.body.type || "warehouse";
    if (type === "holder") {
      const location = await runInTransaction(async (session) => {
        const access = await getAuthorizedProject(req.body.projectId, req.user, { session });
        if (access.error) fail(access.error.status, access.error.message);
        const holder = await requireProjectMember(
          req.body.holderUserId, access.project, req.user.organizationId, "Holder", { session }
        );
        return ensureHolderLocation({ project: access.project, holder, user: req.user, session });
      });
      return res.status(201).json({ success: true, location });
    }
    if (type !== "warehouse") {
      return sendError(res, 400, "Only warehouses and holders can be created; project sites come with their project");
    }

    const { name, code = "", address = "" } = req.body;
    if (typeof name !== "string" || !name.trim()) return sendError(res, 400, "Warehouse name is required");
    if (typeof code !== "string" || typeof address !== "string") {
      return sendError(res, 400, "Warehouse code and address must be text");
    }
    const location = await InventoryLocation.create({
      organizationId: req.user.organizationId,
      name: name.trim(),
      type: "warehouse",
      code: code.trim(),
      address: address.trim(),
      createdBy: req.user.User_id
    });
    return res.status(201).json({ success: true, location });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getLocation = async (req, res) => {
  try {
    const access = await getAccessibleLocation(req.params.locationId, req.user, { includeInactive: true });
    if (access.error) return sendError(res, access.error.status, access.error.message);
    await access.location.populate("holderUserId", "name role");
    return res.status(200).json({ success: true, location: access.location });
  } catch (error) {
    return handleError(res, error);
  }
};

// People who can be picked as "Received by" on a GRN: active Founders, plus Site Engineers assigned to the project.
exports.listLocationMembers = async (req, res) => {
  try {
    const access = await getAccessibleLocation(req.params.locationId, req.user, { includeInactive: true });
    if (access.error) return sendError(res, access.error.status, access.error.message);
    const engineerFilter = access.project
      ? { role: "Site Engineer", _id: { $in: access.project.siteEngineers || [] } }
      : { role: "Site Engineer" };
    const members = await User.find({
      organizationId: req.user.organizationId,
      status: "active",
      $or: [{ role: "Founder" }, engineerFilter]
    })
      .select("_id name role")
      .sort({ name: 1 })
      .lean();
    return res.status(200).json({ success: true, members });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.updateLocation = async (req, res) => {
  try {
    const access = await getAccessibleLocation(req.params.locationId, req.user, { includeInactive: true });
    if (access.error) return sendError(res, access.error.status, access.error.message);
    const { location } = access;
    const { name, code, address, isActive } = req.body;
    if (location.type === "project_site" && (name !== undefined || isActive !== undefined)) {
      return sendError(res, 400, "A project site's name and status follow its project; only code and address can change");
    }
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) return sendError(res, 400, "Name is required");
      location.name = name.trim();
    }
    if (location.type !== "holder") {
      const parsedCode = optionalString(code, "Code", { max: 50 });
      if (parsedCode !== undefined) location.code = parsedCode;
      const parsedAddress = optionalString(address, "Address", { max: 1000 });
      if (parsedAddress !== undefined) location.address = parsedAddress;
    }
    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") return sendError(res, 400, "isActive must be a boolean");
      if (!isActive) {
        const stocked = await InventoryItem.exists({
          organizationId: req.user.organizationId,
          locationId: location._id,
          availableQuantity: { $gt: 0 }
        });
        if (stocked) return sendError(res, 409, "Move or use the remaining stock before deactivating this location");
      }
      location.isActive = isActive;
    }
    await location.save();
    return res.status(200).json({ success: true, location });
  } catch (error) {
    return handleError(res, error);
  }
};

// Read-only. Every active material appears, with zero stock when the location never held it.
exports.getLocationInventory = async (req, res) => {
  try {
    const access = await getAccessibleLocation(req.params.locationId, req.user, { includeInactive: true });
    if (access.error) return sendError(res, access.error.status, access.error.message);
    const { location } = access;
    const organizationId = new mongoose.Types.ObjectId(req.user.organizationId);

    const rows = await InventoryItem.find({ organizationId: req.user.organizationId, locationId: location._id });
    // Inactive materials still show while the location holds stock of them.
    const materialFilter = {
      organizationId: req.user.organizationId,
      $and: [{ $or: [{ isActive: true }, { _id: { $in: rows.filter((row) => row.availableQuantity > 0).map((row) => row.materialId) } }] }]
    };
    for (const field of ["category", "brand", "color"]) {
      if (typeof req.query[field] === "string" && req.query[field].trim()) {
        materialFilter[field] = new RegExp(`^${escapeRegex(req.query[field].trim())}$`, "i");
      }
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const pattern = new RegExp(escapeRegex(req.query.search.trim()), "i");
      materialFilter.$or = [{ name: pattern }, { itemCode: pattern }, { brand: pattern }];
    }

    const [materials, totals] = await Promise.all([
      InventoryMaterial.find(materialFilter).sort({ name: 1 }),
      InventoryStockMovement.aggregate([
        { $match: { organizationId, locationId: location._id } },
        {
          $group: {
            _id: { materialId: "$materialId", type: "$type", direction: "$direction" },
            quantity: { $sum: "$quantity" },
            value: { $sum: "$value" }
          }
        }
      ])
    ]);

    const rowByMaterial = new Map(rows.map((row) => [String(row.materialId), row]));
    const quantityTotals = new Map();
    const materialValueTotals = new Map();
    const valueTotals = {};
    for (const total of totals) {
      const materialKey = String(total._id.materialId);
      const typeKey = `${total._id.type}:${total._id.direction}`;
      if (!quantityTotals.has(materialKey)) {
        quantityTotals.set(materialKey, {});
        materialValueTotals.set(materialKey, {});
      }
      quantityTotals.get(materialKey)[typeKey] = total.quantity;
      materialValueTotals.get(materialKey)[typeKey] = total.value;
      valueTotals[typeKey] = (valueTotals[typeKey] || 0) + total.value;
    }

    const stockedOnly = req.query.stockedOnly === undefined
      ? location.type === "holder"
      : req.query.stockedOnly === "true";
    let items = materials
      .filter((material) => !stockedOnly || rowByMaterial.has(String(material._id)))
      .map((material) => {
        const row = rowByMaterial.get(String(material._id));
        const availableQuantity = row?.availableQuantity || 0;
        const pricePerUnit = row?.pricePerUnit || 0;
        const alertState = stockAlertState(row);
        return {
          _id: row?._id || null,
          locationId: location._id,
          materialId: material,
          availableQuantity,
          pricePerUnit,
          minStockLevel: row?.minStockLevel ?? null,
          estimatedQuantity: row?.estimatedQuantity ?? null,
          alertState,
          isLowStock: alertState === "below",
          stockWorth: availableQuantity * pricePerUnit,
          summary: summarizeMovementTotals(quantityTotals.get(String(material._id)) || {}),
          summaryValue: summarizeMovementTotals(materialValueTotals.get(String(material._id)) || {}),
          updatedAt: row?.updatedAt || null
        };
      });
    if (req.query.lowStock === "true") items = items.filter((item) => item.isLowStock);

    const valueSummary = summarizeMovementTotals(valueTotals);
    return res.status(200).json({
      success: true,
      location,
      items,
      summary: {
        addedValue: valueSummary.added,
        usedValue: valueSummary.used,
        transferredValue: valueSummary.transferred,
        issuedValue: valueSummary.issued,
        stockWorth: items.reduce((total, item) => total + item.stockWorth, 0)
      }
    });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.updateStockSettings = async (req, res) => {
  try {
    const minStockLevel = optionalNumber(req.body.minStockLevel, "Minimum stock alert level");
    const estimatedQuantity = optionalNumber(req.body.estimatedQuantity, "Estimated quantity");
    const update = {};
    if (minStockLevel !== undefined) update.minStockLevel = minStockLevel;
    if (estimatedQuantity !== undefined) update.estimatedQuantity = estimatedQuantity;
    if (!Object.keys(update).length) return sendError(res, 400, "Nothing to update");

    const { location } = await requireLocation(req.params.locationId, req.user);
    const material = await loadActiveMaterial(req.params.materialId, req.user.organizationId);
    const row = await InventoryItem.findOneAndUpdate(
      { organizationId: req.user.organizationId, locationId: location._id, materialId: material._id },
      {
        $set: update,
        $setOnInsert: {
          projectId: location.type === "project_site" ? location.projectId : null,
          name: material.name,
          unit: material.unit,
          pricePerUnit: 0,
          totalQuantity: 0,
          availableQuantity: 0,
          createdBy: req.user.User_id
        }
      },
      { new: true, upsert: true }
    );
    emitStockUpdate(req, location, [row]);
    return res.status(200).json({ success: true, stockItem: stockRowResponse(row) });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.addStock = async (req, res) => {
  try {
    const quantity = parseQuantity(req.body.quantity);
    const unitPrice = optionalNumber(req.body.unitPrice, "Unit price", { allowNull: false });
    if (unitPrice === undefined) return sendError(res, 400, "Unit price is required");
    const comment = parseComment(req.body.comment);

    const { location, row } = await runInTransaction(async (session) => {
      const access = await requireLocation(req.params.locationId, req.user, { session });
      assertProjectNotCompleted(access.project);
      const material = await loadActiveMaterial(req.body.materialId, req.user.organizationId, session);
      const updated = await stockIn({
        location: access.location,
        material,
        quantity,
        unitCost: unitPrice,
        type: "manual_add",
        sourceType: "manual",
        comment,
        userId: req.user.User_id,
        session
      });
      return { location: access.location, row: updated };
    });
    emitStockUpdate(req, location, [row], { added: true });
    return res.status(200).json({ success: true, stockItem: stockRowResponse(row) });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.useStock = async (req, res) => {
  try {
    const quantity = parseQuantity(req.body.quantity);
    const comment = parseComment(req.body.comment);

    const { location, row } = await runInTransaction(async (session) => {
      const access = await requireLocation(req.params.locationId, req.user, { session });
      assertProjectNotCompleted(access.project);
      const material = await loadActiveMaterial(req.body.materialId, req.user.organizationId, session);
      const result = await stockOut({
        location: access.location,
        material,
        quantity,
        type: "used",
        sourceType: "manual",
        comment,
        userId: req.user.User_id,
        session
      });
      return { location: access.location, row: result.row };
    });
    emitStockUpdate(req, location, [row]);
    return res.status(200).json({ success: true, stockItem: stockRowResponse(row) });
  } catch (error) {
    return handleError(res, error);
  }
};

// Project site -> team member. No approval.
exports.issueStock = async (req, res) => {
  try {
    const quantity = parseQuantity(req.body.quantity);
    const comment = parseComment(req.body.comment);

    const result = await runInTransaction(async (session) => {
      const access = await requireLocation(req.params.locationId, req.user, { session });
      if (access.location.type !== "project_site") fail(400, "Stock can only be issued from a project site");
      assertProjectNotCompleted(access.project);
      const material = await loadActiveMaterial(req.body.materialId, req.user.organizationId, session);
      const holder = await requireProjectMember(
        req.body.holderUserId, access.project, req.user.organizationId, "Holder", { session }
      );
      const holderLocation = await ensureHolderLocation({ project: access.project, holder, user: req.user, session });
      const out = await stockOut({
        location: access.location,
        material,
        quantity,
        type: "issued",
        sourceType: "issue",
        counterpartyLocationId: holderLocation._id,
        comment,
        userId: req.user.User_id,
        session
      });
      const holderRow = await stockIn({
        location: holderLocation,
        material,
        quantity,
        unitCost: out.unitCost,
        type: "issue_in",
        sourceType: "issue",
        counterpartyLocationId: access.location._id,
        comment,
        userId: req.user.User_id,
        session
      });
      return { siteLocation: access.location, siteRow: out.row, holderLocation, holderRow };
    });
    emitStockUpdate(req, result.siteLocation, [result.siteRow]);
    emitStockUpdate(req, result.holderLocation, [result.holderRow], { added: true });
    return res.status(200).json({
      success: true,
      stockItem: stockRowResponse(result.siteRow),
      holderLocation: result.holderLocation,
      holderStockItem: stockRowResponse(result.holderRow)
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// Team member -> their project's site.
exports.returnStock = async (req, res) => {
  try {
    const quantity = parseQuantity(req.body.quantity);
    const comment = parseComment(req.body.comment);

    const result = await runInTransaction(async (session) => {
      const access = await requireLocation(req.params.locationId, req.user, { session, includeInactive: true });
      if (access.location.type !== "holder") fail(400, "Only a holder can return stock to its project");
      assertProjectNotCompleted(access.project);
      const siteLocation = await InventoryLocation.findOne({
        organizationId: req.user.organizationId,
        type: "project_site",
        projectId: access.location.projectId
      }).session(session);
      if (!siteLocation) fail(404, "The project's site location was not found");
      const material = await loadActiveMaterial(req.body.materialId, req.user.organizationId, session);
      const out = await stockOut({
        location: access.location,
        material,
        quantity,
        type: "return_to_project",
        sourceType: "issue",
        counterpartyLocationId: siteLocation._id,
        comment,
        userId: req.user.User_id,
        session
      });
      const siteRow = await stockIn({
        location: siteLocation,
        material,
        quantity,
        unitCost: out.unitCost,
        type: "issue_return",
        sourceType: "issue",
        counterpartyLocationId: access.location._id,
        comment,
        userId: req.user.User_id,
        session
      });
      return { holderLocation: access.location, holderRow: out.row, siteLocation, siteRow };
    });
    emitStockUpdate(req, result.holderLocation, [result.holderRow]);
    emitStockUpdate(req, result.siteLocation, [result.siteRow], { added: true });
    return res.status(200).json({
      success: true,
      stockItem: stockRowResponse(result.holderRow),
      siteStockItem: stockRowResponse(result.siteRow)
    });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.listMovements = async (req, res) => {
  try {
    const access = await getAccessibleLocation(req.params.locationId, req.user, { includeInactive: true });
    if (access.error) return sendError(res, access.error.status, access.error.message);
    const filter = { organizationId: req.user.organizationId, locationId: access.location._id };
    if (req.query.materialId) {
      if (!mongoose.isValidObjectId(req.query.materialId)) return sendError(res, 400, "Invalid material ID");
      filter.materialId = req.query.materialId;
    }
    if (req.query.type) {
      const types = String(req.query.type).split(",");
      if (!types.every((type) => InventoryStockMovement.MOVEMENT_TYPES.includes(type))) {
        return sendError(res, 400, "Invalid movement type");
      }
      filter.type = { $in: types };
    }
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const [movements, total] = await Promise.all([
      InventoryStockMovement.find(filter)
        .populate("materialId", "name unit itemCode brand")
        .populate("counterpartyLocationId", "name type")
        .populate("createdBy", "name")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      InventoryStockMovement.countDocuments(filter)
    ]);
    return res.status(200).json({
      success: true,
      movements,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// Stock of the given materials at every active site or warehouse; users may see all, but only act where they have access.
exports.getAvailability = async (req, res) => {
  try {
    const materialIds = String(req.query.materialIds || "").split(",").map((id) => id.trim()).filter(Boolean);
    if (!materialIds.length || materialIds.length > 100 || !materialIds.every((id) => mongoose.isValidObjectId(id))) {
      return sendError(res, 400, "materialIds must be a comma-separated list of material IDs");
    }
    const locationFilter = {
      organizationId: req.user.organizationId,
      isActive: true,
      type: { $in: ["project_site", "warehouse"] }
    };
    if (req.query.type) {
      if (!["project_site", "warehouse"].includes(req.query.type)) return sendError(res, 400, "Invalid location type");
      locationFilter.type = req.query.type;
    }
    if (req.query.excludeLocationId) {
      if (!mongoose.isValidObjectId(req.query.excludeLocationId)) return sendError(res, 400, "Invalid location ID");
      locationFilter._id = { $ne: req.query.excludeLocationId };
    }
    const [locations, rows] = await Promise.all([
      InventoryLocation.find(locationFilter).select("name type projectId").sort({ type: 1, name: 1 }),
      InventoryItem.find({
        organizationId: req.user.organizationId,
        materialId: { $in: materialIds }
      }).select("locationId materialId availableQuantity")
    ]);

    let accessibleProjectIds = null;
    if (req.user.role !== "Founder") {
      const projects = await Project.find({
        organizationId: req.user.organizationId,
        siteEngineers: req.user.User_id
      }).select("_id");
      accessibleProjectIds = new Set(projects.map((project) => String(project._id)));
    }

    const stockByLocation = new Map();
    for (const row of rows) {
      const key = String(row.locationId);
      if (!stockByLocation.has(key)) stockByLocation.set(key, {});
      stockByLocation.get(key)[String(row.materialId)] = row.availableQuantity;
    }
    const availability = locations.map((location) => {
      const stock = stockByLocation.get(String(location._id)) || {};
      return {
        location,
        canAct: location.type === "warehouse" || !accessibleProjectIds || accessibleProjectIds.has(String(location.projectId)),
        materials: materialIds.map((materialId) => ({
          materialId,
          availableQuantity: stock[materialId] || 0
        }))
      };
    });
    return res.status(200).json({ success: true, availability });
  } catch (error) {
    return handleError(res, error);
  }
};
