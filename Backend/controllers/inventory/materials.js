const mongoose = require("mongoose");
const InventoryMaterial = require("../../models/InventoryMaterial");
const InventoryPurchaseOrder = require("../../models/InventoryPurchaseOrder");
const InventoryItem = require("../../models/inventoryItem");
const MATERIAL_CATALOG = require("../../data/materialCatalog.json");
const {
  assertProjectNotCompleted,
  fail,
  requireLocation,
  runInTransaction,
  stockIn
} = require("../../utils/inventoryWorkflow");
const { emitStockUpdate, handleError, optionalNumber, optionalString, sendError } = require("./shared");

const DEFAULT_CATEGORIES = [
  "Cement",
  "Steel",
  "Aggregates",
  "Bricks & Blocks",
  "Electrical",
  "Plumbing",
  "Paint",
  "Hardware",
  "Other"
];

const CATALOG_CATEGORIES = [...new Set(MATERIAL_CATALOG.map((item) => item.category))];
const CATALOG_LIMIT = 20;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseGstRate = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const rate = Number(value);
  if (!InventoryMaterial.GST_RATES.includes(rate)) fail(400, "GST rate must be 0, 5, 12, 18 or 28");
  return rate;
};

// Shared by create and update; only fields present in the body are returned.
const parseMaterialFields = (body, { creating }) => {
  const fields = {};
  if (creating || body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) fail(400, "Material name is required");
    fields.name = body.name.trim();
    fields.normalizedName = fields.name.toLowerCase();
  }
  if (creating || body.unit !== undefined) {
    const unit = body.unit === undefined || body.unit === "" ? "nos" : body.unit;
    if (typeof unit !== "string" || !unit.trim()) fail(400, "Unit must be text");
    fields.unit = unit.trim();
    fields.normalizedUnit = fields.unit.toLowerCase();
  }
  for (const [field, label, max] of [
    ["category", "Category", 100],
    ["brand", "Brand", 100],
    ["color", "Colour", 100],
    ["size", "Size", 100],
    ["specNotes", "Specification notes", 2000],
    ["hsnCode", "HSN code", 20]
  ]) {
    const value = optionalString(body[field], label, { max });
    if (value !== undefined) fields[field] = value;
  }
  if (body.itemCode !== undefined) {
    const itemCode = optionalString(body.itemCode, "Item code", { max: 50 });
    fields.itemCode = itemCode || undefined;
  }
  const defaultUnitPrice = optionalNumber(body.defaultUnitPrice, "Default unit price");
  if (defaultUnitPrice !== undefined) fields.defaultUnitPrice = defaultUnitPrice;
  const defaultGstRate = parseGstRate(body.defaultGstRate);
  if (defaultGstRate !== undefined) fields.defaultGstRate = defaultGstRate;
  if (body.specifications !== undefined) {
    if (!body.specifications || typeof body.specifications !== "object" || Array.isArray(body.specifications)) {
      fail(400, "Specifications must be an object");
    }
    fields.specifications = body.specifications;
  }
  if (!creating && body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") fail(400, "isActive must be a boolean");
    fields.isActive = body.isActive;
  }
  return fields;
};

const parseOpeningStock = (stock) => {
  if (stock === undefined || stock === null) return null;
  if (typeof stock !== "object" || Array.isArray(stock)) fail(400, "Stock details must be an object");
  const openingQuantity = optionalNumber(stock.openingQuantity, "Opening stock quantity") || 0;
  const unitPrice = optionalNumber(stock.unitPrice, "Opening stock unit price");
  if (openingQuantity > 0 && unitPrice == null) fail(400, "Unit price is required with opening stock");
  return {
    locationId: stock.locationId,
    openingQuantity,
    unitPrice: unitPrice || 0,
    minStockLevel: optionalNumber(stock.minStockLevel, "Minimum stock alert level") ?? null,
    estimatedQuantity: optionalNumber(stock.estimatedQuantity, "Estimated quantity") ?? null
  };
};

exports.listMaterials = async (req, res) => {
  try {
    const filter = { organizationId: req.user.organizationId };
    if (req.query.includeInactive !== "true") filter.isActive = true;
    for (const field of ["category", "brand", "color"]) {
      if (typeof req.query[field] === "string" && req.query[field].trim()) {
        filter[field] = new RegExp(`^${escapeRegex(req.query[field].trim())}$`, "i");
      }
    }
    if (typeof req.query.itemCode === "string" && req.query.itemCode.trim()) {
      filter.itemCode = req.query.itemCode.trim();
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const pattern = new RegExp(escapeRegex(req.query.search.trim()), "i");
      filter.$or = [{ name: pattern }, { itemCode: pattern }, { brand: pattern }];
    }
    const materials = await InventoryMaterial.find(filter).sort({ category: 1, name: 1 });
    return res.status(200).json({ success: true, materials });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.listCategories = async (req, res) => {
  try {
    const used = await InventoryMaterial.distinct("category", {
      organizationId: req.user.organizationId,
      category: { $nin: [null, ""] }
    });
    const seen = new Set();
    const categories = [...DEFAULT_CATEGORIES, ...CATALOG_CATEGORIES, ...used.sort((a, b) => a.localeCompare(b))].filter((category) => {
      const key = category.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return res.status(200).json({ success: true, categories });
  } catch (error) {
    return handleError(res, error);
  }
};

// Standard construction materials (name, category, HSN codes, units) used to prefill the add form.
exports.searchCatalog = (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  if (!search) return res.status(200).json({ success: true, items: [] });
  const items = MATERIAL_CATALOG
    .map((item) => ({ item, position: item.name.toLowerCase().indexOf(search) }))
    .filter(({ position }) => position !== -1)
    // Names that start with the search come first.
    .sort((a, b) => Number(b.position === 0) - Number(a.position === 0) || a.item.name.localeCompare(b.item.name))
    .slice(0, CATALOG_LIMIT)
    .map(({ item }) => item);
  return res.status(200).json({ success: true, items });
};

// Each location has its own material list (its stock rows), but a material itself is shared by the
// organization so transfers and reports can match it. Adding a name and unit the organization already
// has therefore adds that material to this location; its shared details are left as they are.
exports.createMaterial = async (req, res) => {
  try {
    const fields = parseMaterialFields(req.body, { creating: true });
    const stock = parseOpeningStock(req.body.stock);

    const result = await runInTransaction(async (session) => {
      const existing = stock && await InventoryMaterial.findOne({
        organizationId: req.user.organizationId,
        normalizedName: fields.normalizedName,
        normalizedUnit: fields.normalizedUnit
      }).session(session);
      const [material] = existing ? [existing] : await InventoryMaterial.create([{
        ...fields,
        organizationId: req.user.organizationId,
        createdBy: req.user.User_id
      }], { session });

      if (!stock) return { material };
      const { location, project } = await requireLocation(stock.locationId, req.user, { session });
      assertProjectNotCompleted(project);
      if (existing) {
        if (!existing.isActive) fail(409, `${existing.name} is inactive in your company's materials, so it can't be added`);
        const alreadyHere = await InventoryItem.exists({
          organizationId: req.user.organizationId,
          locationId: location._id,
          materialId: existing._id
        }).session(session);
        if (alreadyHere) fail(409, `${existing.name} (${existing.unit}) is already in this inventory. Update its stock there instead.`);
      }
      let row = await InventoryItem.findOneAndUpdate(
        { organizationId: req.user.organizationId, locationId: location._id, materialId: material._id },
        {
          $setOnInsert: {
            projectId: location.type === "project_site" ? location.projectId : null,
            name: material.name,
            unit: material.unit,
            pricePerUnit: stock.unitPrice,
            totalQuantity: 0,
            availableQuantity: 0,
            createdBy: req.user.User_id
          },
          $set: { minStockLevel: stock.minStockLevel, estimatedQuantity: stock.estimatedQuantity }
        },
        { new: true, upsert: true, session }
      );
      if (stock.openingQuantity > 0) {
        row = await stockIn({
          location,
          material,
          quantity: stock.openingQuantity,
          unitCost: stock.unitPrice,
          type: "opening",
          sourceType: "manual",
          userId: req.user.User_id,
          comment: "Opening stock",
          session
        });
      }
      return { material, stockItem: row, location, existingMaterial: Boolean(existing) };
    });

    if (result.location) emitStockUpdate(req, result.location, [result.stockItem], { added: true });
    return res.status(201).json({
      success: true,
      material: result.material,
      stockItem: result.stockItem || null,
      existingMaterial: Boolean(result.existingMaterial)
    });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getMaterial = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.materialId)) return sendError(res, 400, "Invalid material ID");
    const material = await InventoryMaterial.findOne({
      _id: req.params.materialId,
      organizationId: req.user.organizationId
    }).populate("deletionRequest.requestedBy", "name");
    if (!material) return sendError(res, 404, "Material not found");
    return res.status(200).json({ success: true, material });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.updateMaterial = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.materialId)) return sendError(res, 400, "Invalid material ID");
    const material = await InventoryMaterial.findOne({
      _id: req.params.materialId,
      organizationId: req.user.organizationId
    });
    if (!material) return sendError(res, 404, "Material not found");

    const fields = parseMaterialFields(req.body, { creating: false });
    if ("itemCode" in fields && fields.itemCode === undefined) {
      material.set("itemCode", undefined);
      delete fields.itemCode;
    }
    material.set(fields);
    await material.save();
    return res.status(200).json({ success: true, material });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getPriceHistory = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.materialId)) return sendError(res, 400, "Invalid material ID");
    const organizationId = new mongoose.Types.ObjectId(req.user.organizationId);
    const materialId = new mongoose.Types.ObjectId(req.params.materialId);
    const match = {
      organizationId,
      status: { $in: ["open", "closed", "cancelled"] },
      "items.materialId": materialId
    };
    if (req.query.vendorId) {
      if (!mongoose.isValidObjectId(req.query.vendorId)) return sendError(res, 400, "Invalid vendor ID");
      match.vendorId = new mongoose.Types.ObjectId(req.query.vendorId);
    }
    const history = await InventoryPurchaseOrder.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      { $unwind: "$items" },
      { $match: { "items.materialId": materialId } },
      { $limit: 20 },
      {
        $project: {
          _id: 0,
          purchaseOrderId: "$_id",
          poNumber: 1,
          date: "$createdAt",
          status: 1,
          vendorId: 1,
          vendorName: "$vendorSnapshot.name",
          unit: "$items.unit",
          orderedQuantity: "$items.orderedQuantity",
          unitPrice: "$items.unitPrice",
          discountPercent: "$items.discountPercent",
          gstRate: "$items.gstRate"
        }
      }
    ]);
    return res.status(200).json({ success: true, history });
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports.DEFAULT_CATEGORIES = DEFAULT_CATEGORIES;
