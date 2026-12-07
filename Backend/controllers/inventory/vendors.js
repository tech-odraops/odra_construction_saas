const mongoose = require("mongoose");
const InventoryVendor = require("../../models/InventoryVendor");
const { handleError, sendError } = require("./shared");

const VENDOR_FIELDS = ["name", "contactName", "email", "phone", "taxId", "address"];

exports.listVendors = async (req, res) => {
  try {
    const filter = { organizationId: req.user.organizationId };
    if (req.query.includeInactive !== "true") filter.isActive = true;
    const vendors = await InventoryVendor.find(filter).sort({ name: 1 });
    return res.status(200).json({ success: true, vendors });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.createVendor = async (req, res) => {
  try {
    const { name, contactName = "", email = "", phone = "", taxId = "", address = "" } = req.body;
    if (typeof name !== "string" || !name.trim()) return sendError(res, 400, "Vendor name is required");
    if (![contactName, email, phone, taxId, address].every((value) => typeof value === "string")) {
      return sendError(res, 400, "Vendor contact details must be text");
    }
    const vendor = await InventoryVendor.create({
      organizationId: req.user.organizationId,
      name: name.trim(),
      contactName: contactName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      taxId: taxId.trim(),
      address: address.trim(),
      createdBy: req.user.User_id
    });
    return res.status(201).json({ success: true, vendor });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.getVendor = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.vendorId)) return sendError(res, 400, "Invalid vendor ID");
    const vendor = await InventoryVendor.findOne({
      _id: req.params.vendorId,
      organizationId: req.user.organizationId
    });
    if (!vendor) return sendError(res, 404, "Vendor not found");
    return res.status(200).json({ success: true, vendor });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.updateVendor = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.vendorId)) return sendError(res, 400, "Invalid vendor ID");
    const vendor = await InventoryVendor.findOne({
      _id: req.params.vendorId,
      organizationId: req.user.organizationId
    });
    if (!vendor) return sendError(res, 404, "Vendor not found");
    for (const field of VENDOR_FIELDS) {
      if (req.body[field] === undefined) continue;
      if (typeof req.body[field] !== "string") return sendError(res, 400, `${field} must be text`);
      if (field === "name" && !req.body[field].trim()) return sendError(res, 400, "Vendor name is required");
      vendor[field] = field === "email" ? req.body[field].trim().toLowerCase() : req.body[field].trim();
    }
    if (req.body.isActive !== undefined) {
      if (typeof req.body.isActive !== "boolean") return sendError(res, 400, "isActive must be a boolean");
      vendor.isActive = req.body.isActive;
    }
    await vendor.save();
    return res.status(200).json({ success: true, vendor });
  } catch (error) {
    return handleError(res, error);
  }
};
