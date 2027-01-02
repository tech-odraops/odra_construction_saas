import axiosInstance from "../utils/axiosInstance";

export const getAssets = async (params, config = {}) => {
  const { data } = await axiosInstance.get("/assets", { params, ...config });
  return data;
};

export const uploadAsset = async ({ file, projectId, tags, assetType, folderId }) => {
  const formData = new FormData();
  formData.append(assetType === "image" ? "image" : "file", file);
  formData.append("projectId", projectId);
  formData.append("tags", JSON.stringify(tags));
  if (folderId) formData.append("folderId", folderId);

  const endpoint = assetType === "image" ? "/assets" : "/assets/files";
  const { data } = await axiosInstance.post(endpoint, formData);
  return data.asset;
};

// [{ folderId, name, createdBy, fileCount, totalSizeMB }]; with a projectId, only that project's files are counted.
export const getFolders = async (projectId) => {
  const { data } = await axiosInstance.get("/assets/folders", { params: { projectId: projectId || undefined } });
  return data.folders || [];
};

export const createFolder = async (name) => {
  const { data } = await axiosInstance.post("/assets/folders", { name });
  return data.folder;
};

export const renameFolder = async (folderId, name) => {
  await axiosInstance.patch(`/assets/folders/${encodeURIComponent(folderId)}`, { name });
};

// The folder's files are kept.
export const deleteFolder = async (folderId) => {
  await axiosInstance.delete(`/assets/folders/${encodeURIComponent(folderId)}`);
};

// The backend keeps the file's extension.
export const renameAsset = async (assetId, name) => {
  await axiosInstance.patch(`/assets/${encodeURIComponent(assetId)}`, { name });
};

export const downloadAssetBlob = async (assetId) => {
  const { data } = await axiosInstance.get(`/assets/${encodeURIComponent(assetId)}/download`, { responseType: "blob" });
  return data;
};

export const deleteAsset = async (assetId) => {
  const { data } = await axiosInstance.delete(`/assets/${assetId}`);
  return data;
};
