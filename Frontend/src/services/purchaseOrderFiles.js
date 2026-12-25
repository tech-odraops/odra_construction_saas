import { createFolder, deleteAsset, getAssets, getFolders, uploadAsset } from "./assetService";

export const PO_FOLDER_NAME = "Purchase Order";
// Also accepts "Purchase Orders", in any letter case.
const PO_FOLDER_PATTERN = /^purchase\s*orders?$/i;
// Marks the copies saved here, so files people uploaded themselves are never replaced.
const PO_TAG = "purchase-order";

const findPoFolder = async () => {
  const folders = await getFolders();
  return folders.find((folder) => PO_FOLDER_PATTERN.test(folder.name.trim()));
};

const getPoFolder = async () => {
  const existing = await findPoFolder();
  if (existing) return existing;
  try {
    return await createFolder(PO_FOLDER_NAME);
  } catch (error) {
    // Someone else created it at the same moment.
    const created = error.response?.status === 409 ? await findPoFolder() : null;
    if (created) return created;
    throw error;
  }
};

// Saves the PO's PDF in the Purchase Order folder on the Assets page, replacing its older copy in any folder.
export const savePurchaseOrderFile = async (file, order) => {
  const projectId = order.locationId?.projectId;
  if (!projectId) throw new Error("This purchase order has no project.");
  const { folderId, name } = await getPoFolder();
  const { assets = [] } = await getAssets({ assetType: "file", projectId, search: order.poNumber, limit: 100 });
  const olderCopies = assets.filter((asset) => asset.tags?.includes(PO_TAG) && asset.tags.includes(order.poNumber));
  await uploadAsset({ file, projectId, tags: [PO_TAG, order.poNumber], assetType: "file", folderId });
  // A site engineer can't delete someone else's copy; that one simply stays.
  await Promise.allSettled(olderCopies.map((asset) => deleteAsset(asset.assetId)));
  return name;
};
