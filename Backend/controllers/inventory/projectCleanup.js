const InventoryGoodsReceipt = require("../../models/InventoryGoodsReceipt");
const InventoryIndent = require("../../models/InventoryIndent");
const InventoryItem = require("../../models/inventoryItem");
const InventoryLocation = require("../../models/InventoryLocation");
const InventoryPurchaseOrder = require("../../models/InventoryPurchaseOrder");
const InventoryStockMovement = require("../../models/InventoryStockMovement");
const InventoryTransfer = require("../../models/InventoryTransfer");
const { updateIndentProgress } = require("./shared");

const OPEN_STATUSES = ["requested", "approved", "in_transit", "partially_received"];

/*
 * Deletes a project's inventory and procurement data inside the caller's transaction:
 * site and holder locations, stock rows, ledger, indents, POs, GRNs, and transfers touching the site.
 * Open transfers into another site's indent release that indent's reservation.
 * Returns the S3 keys to remove after the transaction commits.
 */
const deleteProjectInventory = async ({ projectId, organizationId, userId, session }) => {
  const locations = await InventoryLocation.find({ organizationId, projectId }).select("_id").session(session);
  const locationIds = locations.map((location) => location._id);
  const touchesProject = [
    { sourceLocationId: { $in: locationIds } },
    { destinationLocationId: { $in: locationIds } }
  ];

  const transfers = await InventoryTransfer.find({
    organizationId,
    $or: touchesProject,
    status: { $in: OPEN_STATUSES },
    indentId: { $ne: null },
    destinationLocationId: { $nin: locationIds }
  }).session(session);
  for (const transfer of transfers) {
    const indent = await InventoryIndent.findOne({
      _id: transfer.indentId,
      organizationId,
      status: { $ne: "deleted" }
    }).session(session);
    if (!indent) continue;
    const outstanding = transfer.items
      .map((item) => ({ materialId: item.materialId, quantity: item.requestedQuantity - item.receivedQuantity }))
      .filter((line) => line.quantity > 0);
    updateIndentProgress(
      indent,
      outstanding,
      transfer.status === "requested" ? { allocated: -1 } : { allocated: -1, approved: -1 },
      userId
    );
    indent.transferIds = indent.transferIds.filter((id) => String(id) !== String(transfer._id));
    await indent.save({ session });
  }

  const byLocation = { organizationId, locationId: { $in: locationIds } };
  const withAttachments = await Promise.all([
    InventoryIndent.find(byLocation).select("attachments").session(session),
    InventoryPurchaseOrder.find(byLocation).select("attachments").session(session),
    InventoryGoodsReceipt.find(byLocation).select("attachments advances.attachments").session(session)
  ]);
  const keys = withAttachments.flat().flatMap((doc) => [
    ...doc.attachments,
    ...(doc.advances || []).flatMap((advance) => advance.attachments)
  ].map((item) => item.key));

  await InventoryGoodsReceipt.deleteMany(byLocation, { session });
  await InventoryPurchaseOrder.deleteMany(byLocation, { session });
  await InventoryIndent.deleteMany(byLocation, { session });
  await InventoryTransfer.deleteMany({ organizationId, $or: touchesProject }, { session });
  await InventoryStockMovement.deleteMany(byLocation, { session });
  await InventoryItem.deleteMany({ organizationId, $or: [{ locationId: { $in: locationIds } }, { projectId }] }, { session });
  await InventoryLocation.deleteMany({ organizationId, _id: { $in: locationIds } }, { session });
  return keys;
};

module.exports = { deleteProjectInventory };
