const mongoose = require("mongoose");
const Organization = require("../../models/Organization");
const { fail } = require("../../utils/inventoryWorkflow");
const { handleError, optionalString, sendError } = require("./shared");

const GSTIN_PATTERN = /^[0-9]{2}[A-Z0-9]{13}$/;

const parseAddress = (body, { creating }) => {
  const fields = {};
  for (const [field, label, max] of [["label", "Label", 100], ["address", "Address", 1000], ["gstin", "GSTIN", 15]]) {
    const value = optionalString(body[field], label, { max });
    if (value === undefined) {
      if (creating && field !== "gstin") fail(400, `${label} is required`);
      continue;
    }
    if (field !== "gstin" && !value) fail(400, `${label} is required`);
    fields[field] = field === "gstin" ? value.toUpperCase() : value;
  }
  if (fields.gstin && !GSTIN_PATTERN.test(fields.gstin)) fail(400, "GSTIN must be 15 letters and digits");
  return fields;
};

const loadOrganization = (organizationId) =>
  Organization.findOne({ _id: organizationId }).select("billingAddresses");

exports.listBillingAddresses = async (req, res) => {
  try {
    const organization = await loadOrganization(req.user.organizationId);
    return res.status(200).json({ success: true, billingAddresses: organization?.billingAddresses || [] });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.createBillingAddress = async (req, res) => {
  try {
    const fields = parseAddress(req.body, { creating: true });
    const organization = await Organization.findOneAndUpdate(
      { _id: req.user.organizationId },
      { $push: { billingAddresses: fields } },
      { new: true, runValidators: true }
    ).select("billingAddresses");
    if (!organization) return sendError(res, 404, "Organization not found");
    return res.status(201).json({
      success: true,
      billingAddress: organization.billingAddresses[organization.billingAddresses.length - 1]
    });
  } catch (error) {
    return handleError(res, error);
  }
};

exports.updateBillingAddress = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.addressId)) return sendError(res, 400, "Invalid billing address ID");
    const fields = parseAddress(req.body, { creating: false });
    const organization = await loadOrganization(req.user.organizationId);
    const address = organization?.billingAddresses?.id(req.params.addressId);
    if (!address) return sendError(res, 404, "Billing address not found");
    address.set(fields);
    await organization.save();
    return res.status(200).json({ success: true, billingAddress: address });
  } catch (error) {
    return handleError(res, error);
  }
};

// Existing POs keep their own copy of the address text.
exports.deleteBillingAddress = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.addressId)) return sendError(res, 400, "Invalid billing address ID");
    const result = await Organization.updateOne(
      { _id: req.user.organizationId, "billingAddresses._id": req.params.addressId },
      { $pull: { billingAddresses: { _id: req.params.addressId } } }
    );
    if (!result.matchedCount) return sendError(res, 404, "Billing address not found");
    return res.status(200).json({ success: true });
  } catch (error) {
    return handleError(res, error);
  }
};
