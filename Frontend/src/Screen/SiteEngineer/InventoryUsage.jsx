import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import axios from "../../utils/axiosInstance";
import { useSelector } from "react-redux";
import { selectUserId } from "../../redux/slices/authSlice";
import Footer from "../../Components/Footer";
import {
  Box,
  Typography,
  Paper,
  TextField,
  MenuItem
} from "@mui/material";
import Button from "../../Components/atoms/Button/Button";
import { popupToast as toast } from "../../utils/popupToast.js";
import { useTranslation } from "react-i18next";
import { createAuthenticatedSocket } from "../../utils/socket";
import { getProjectSiteLocation, stockRowView } from "../../utils/inventoryApi";

export default function InventoryUsage() {
  const { id: projectId } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const currentUserId = useSelector(selectUserId);

  const [items, setItems] = useState([]);
  const [locationId, setLocationId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [usedQty, setUsedQty] = useState("");
  const [saving, setSaving] = useState(false);
  const today = new Date().toISOString().split("T")[0];

  const fetchInventory = useCallback(async () => {
    try {
      const location = await getProjectSiteLocation(projectId);
      const res = await axios.get(`/inventory/locations/${location._id}/inventory?stockedOnly=true`);
      setLocationId(location._id);
      setItems((res.data.items || []).map(stockRowView));
    } catch (err) {
      toast.error(err.response?.data?.message || err.message || "Failed to load inventory");
    }
  }, [projectId]);

  useEffect(() => {
    fetchInventory();
  }, [fetchInventory]);

  useEffect(() => {
    const socket = createAuthenticatedSocket();
    if (!socket) return undefined;

    socket.emit("join", { projectId });

    // Stock used or moved elsewhere
    const handleInventoryUpdated = (data) => {
      if (data.updatedBy === currentUserId) return;
      setItems((prev) => prev.map((item) =>
        String(item._id) === String(data.inventoryItemId)
          ? { ...item, availableQuantity: data.availableQuantity, isLowStock: data.isLowStock }
          : item
      ));
    };

    // Stock added or a new material received
    const handleInventoryItemAdded = () => {
      fetchInventory();
    };

    const handleProjectDeleted = () => {
      toast.info("Project has been deleted");
      navigate(`/site-engineer/projects`);
    };
    socket.on("inventory:updated", handleInventoryUpdated);
    socket.on("inventory:item-added", handleInventoryItemAdded);
    socket.on("project:deleted", handleProjectDeleted);

    return () => {
      socket.off("inventory:updated", handleInventoryUpdated);
      socket.off("inventory:item-added", handleInventoryItemAdded);
      socket.off("project:deleted", handleProjectDeleted);
      socket.disconnect();
    };
  }, [projectId, currentUserId, navigate, fetchInventory]);

  const submitUsage = async () => {
    if (saving) return;
    if (!materialId || !(Number(usedQty) > 0)) {
      toast.error("Please select material and quantity");
      return;
    }

    setSaving(true);
    try {
      const { data } = await axios.post(`/inventory/locations/${locationId}/stock/use`, {
        materialId,
        quantity: Number(usedQty)
      });
      setItems((prev) => prev.map((item) =>
        item.materialKey === materialId
          ? { ...item, availableQuantity: data.stockItem.availableQuantity, isLowStock: data.stockItem.isLowStock }
          : item
      ));
      toast.success("Usage recorded");
      setUsedQty("");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed");
    } finally {
      setSaving(false);
    }
  };

  /* ---------------------------
     DO NOT TOUCH UI BELOW
  --------------------------- */

  return (
    <>
      <Box
        sx={{
          minHeight: "100vh",
          backgroundColor: "#f9fafb",
          py: { xs: 3, md: 5 },
        }}
      >
        <Box className="container">
  
          {/* HEADER */}
          <Box sx={{ mb: 4, textAlign: 'center' }}>
            <Typography variant="h1" gutterBottom sx={{ fontWeight: 800, lineHeight: 1.05 }}>
              Inventory <Box component="span" sx={{ color: '#F97316' }}>Usage</Box>
            </Typography>
            <Typography variant="body1" sx={{ color: 'text.secondary', maxWidth: 720, mx: 'auto' }}>
              {t("inventory.inventory_usage_desc")}
            </Typography>
          </Box>
  
          {/* MAIN CARD */}
          <Paper
            elevation={0}
            sx={{
              p: { xs: 3, md: 5 },
              borderRadius: "18px",
              boxShadow: "0 15px 40px rgba(0,0,0,0.08)",
              maxWidth: 700,
              mx: "auto",
            }}
          >
            {/* MATERIAL SELECT */}
            <TextField
              select
              label={t("inventory.select_material")}
              fullWidth
              sx={{ mb: 3 }}
              value={materialId}
              onChange={(e) => setMaterialId(e.target.value)}
            >
              {items.length === 0 && (
                <MenuItem disabled>{t("inventory.no_materials_available")}</MenuItem>
              )}
  
              {items.map((item) => (
                <MenuItem key={item.key} value={item.materialKey}>
                  {item.name} — {item.availableQuantity} {item.unit}
                  {item.isLowStock && `⚠ ${t("inventory.low_stock")}`}
                </MenuItem>
              ))}
            </TextField>
  
            {/* QUANTITY */}
            <TextField
              label={t("inventory.used_quantity_label")}
              type="number"
              fullWidth
              sx={{ mb: 3 }}
              value={usedQty}
              onChange={(e) => setUsedQty(e.target.value)}
              inputProps={{ min: 1 }}
            />
  
            {/* DATE */}
            <TextField
              label={t("inventory.date")}
              type="date"
              fullWidth
              sx={{ mb: 4 }}
              value={today}
              InputProps={{ readOnly: true }}
            />
  
            {/* ACTION BUTTON */}
            <Button
              variant="contained"
              sx={{
                backgroundColor: "#F97316",
                color: "#fff",
                fontWeight: 600,
                "&:hover": {
                  backgroundColor: "#E65E0C",
                },
              }}
              onClick={submitUsage}
              disabled={saving}
              state={saving ? "running" : undefined}
            >
              {t("inventory.submit_usage")}
            </Button>
          </Paper>
  
          
        </Box>
      </Box>
  
    </>
  );
  
}
