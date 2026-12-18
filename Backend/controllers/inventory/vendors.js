const mongoose = require("mongoose");
const InventoryVendor = require("../../models/InventoryVendor");
const { fail } = require("../../utils/inventoryWorkflow");
const { handleError, optionalString, sendError } = require("./shared");

const PERSON_NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}\s.'-]*$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const PHONE_PATTERN = /^\+?[0-9\s()-]+$/;
const GSTIN_PATTERN = /^[0-9]{2}[A-Z0-9]{13}$/;

// field, label, max length, validator returning an error message or null
const VENDOR_RULES = [
  ["name", "Vendor name", 150, (value) => (value.length < 2 ? "Vendor name must be at least 2 characters" : null)],
  ["contactName", "Contact name", 100, (value) =>
    PERSON_NAME_PATTERN.test(value) ? null : "Contact name can only contain letters, spaces, dots, apostrophes and hyphens"],
  ["email", "Email", 254, (value) => (EMAIL_PATTERN.test(value) ? null : "Enter a valid email address")],
  ["phone", "Phone", 20, (value) => {
    const digits = value.replace(/\D/g, "").length;
    return PHONE_PATTERN.test(value) && digits >= 7 && digits <= 15
      ? null
      : "Enter a valid phone number (7 to 15 digits, optional leading +)";
  }],
  ["taxId", "Tax ID", 15, (value) => (GSTIN_PATTERN.test(value) ? null : "Tax ID must be a valid 15-character GSTIN")],
  ["address", "Address", 1000, () => null]
];

// Validates and normalises vendor fields. When creating, name is required and missing fields default to "".
const parseVendor = (body = {}, { creating }) => {
  const fields = {};
  for (const [field, label, max, validate] of VENDOR_RULES) {
    let value = optionalString(body[field], label, { max });
    if (value === undefined) {
      if (!creating) continue;
      value = "";
    }
    if (field === "email") value = value.toLowerCase();
    if (field === "taxId") value = value.toUpperCase();
    if (field === "phone") value = value.replace(/\s+/g, " ");
    if (!value) {
      if (field === "name") fail(400, "Vendor name is required");
      fields[field] = value;
      continue;
    }
    const message = validate(value);
    if (message) fail(400, message);
    fields[field] = value;
  }
  return fields;
};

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
    const fields = parseVendor(req.body, { creating: true });
    const vendor = await InventoryVendor.create({
      ...fields,
      organizationId: req.user.organizationId,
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
    Object.assign(vendor, parseVendor(req.body, { creating: false }));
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
