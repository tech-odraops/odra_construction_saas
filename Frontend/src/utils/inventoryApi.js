import axios from "./axiosInstance";

export const getId = (value) => (value && typeof value === "object" ? value._id : value);

// Display fields of a stock row from GET /inventory/locations/:id/inventory (material is populated).
export const stockRowView = (row) => ({
  ...row,
  key: String(getId(row.materialId) || row._id),
  materialKey: String(getId(row.materialId) || ""),
  name: row.materialId?.name || row.name || "",
  unit: row.materialId?.unit || row.unit || "",
  category: row.materialId?.category || "",
  brand: row.materialId?.brand || "",
  itemCode: row.materialId?.itemCode || ""
});

export const getProjectSiteLocation = async (projectId) => {
  const { data } = await axios.get(
    `/inventory/locations?projectId=${encodeURIComponent(projectId)}&type=project_site`
  );
  const location = data.locations?.[0];
  if (!location) throw new Error("This project has no inventory location yet.");
  return location;
};

// Finds the catalogue material with this name and unit, or creates it.
export const findOrCreateMaterial = async ({ name, unit, category = "" }) => {
  const trimmedName = name.trim();
  const trimmedUnit = (unit || "nos").trim() || "nos";
  const { data } = await axios.get(`/inventory/materials?search=${encodeURIComponent(trimmedName)}`);
  const existing = (data.materials || []).find((material) =>
    material.name.trim().toLowerCase() === trimmedName.toLowerCase()
    && material.unit.trim().toLowerCase() === trimmedUnit.toLowerCase()
  );
  if (existing) return existing;
  const response = await axios.post("/inventory/materials", { name: trimmedName, unit: trimmedUnit, category });
  return response.data.material;
};

// Manual "Add to stock" for a project site by material name; supplier details go in the ledger comment.
export const addProjectStockByName = async ({
  projectId,
  name,
  unit,
  quantity,
  unitPrice,
  supplierName = "",
  companyName = "",
  purchaseDate = ""
}) => {
  const location = await getProjectSiteLocation(projectId);
  const material = await findOrCreateMaterial({ name, unit });
  const comment = [
    supplierName.trim() && `Supplier: ${supplierName.trim()}`,
    companyName.trim() && `Company: ${companyName.trim()}`,
    purchaseDate && `Purchased: ${purchaseDate}`
  ].filter(Boolean).join(" · ");
  const { data } = await axios.post(`/inventory/locations/${location._id}/stock/add`, {
    materialId: material._id,
    quantity: Number(quantity),
    unitPrice: Number(unitPrice),
    comment
  });
  return data.stockItem;
};
