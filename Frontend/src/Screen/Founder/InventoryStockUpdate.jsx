import React, { useState } from "react";
import {
  Alert,
  Box,
  InputAdornment,
  Paper,
  Radio,
  RadioGroup,
  TextField,
  Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AddCircleOutlineIcon from "@mui/icons-material/AddCircleOutline";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import RemoveCircleOutlineIcon from "@mui/icons-material/RemoveCircleOutline";
import Button from "../../Components/atoms/Button/Button";
import { Icon } from "../../Components/atoms/Icon/Icon";
import axios from "../../utils/axiosInstance";

const surfaceSx = {
  bgcolor: "var(--color-dashboard-surface)",
  border: "1px solid var(--color-dashboard-border)",
  borderRadius: "var(--dashboard-container-radius)",
  boxShadow: "none"
};

const displayQuantity = (value) =>
  Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

export default function InventoryStockUpdate({
  item,
  locationId,
  onBack,
  onSaved
}) {
  const [mode, setMode] = useState("used");
  const [quantity, setQuantity] = useState("");
  const [comment, setComment] = useState("");
  const [commentOpen, setCommentOpen] = useState(false);
  const [pricePerUnit, setPricePerUnit] = useState(item.pricePerUnit || "");
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const amount = Number(quantity) || 0;
  const currentStock = Number(item.availableQuantity || 0);
  const updatedStock = currentStock + (mode === "used" ? -amount : amount);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!Number.isFinite(amount) || amount <= 0) {
      setErrorMessage("Enter a quantity greater than zero.");
      return;
    }
    if (mode === "used" && amount > currentStock) {
      setErrorMessage("Used quantity cannot exceed the available stock.");
      return;
    }
    if (mode === "add" && (pricePerUnit === "" || !Number.isFinite(Number(pricePerUnit)) || Number(pricePerUnit) < 0)) {
      setErrorMessage("Enter a unit price of zero or more to add stock.");
      return;
    }

    setSaving(true);
    setErrorMessage("");
    try {
      const payload = { materialId: item.materialKey, quantity: amount, comment: comment.trim() };
      if (mode === "used") {
        await axios.post(`/inventory/locations/${locationId}/stock/use`, payload);
      } else {
        await axios.post(`/inventory/locations/${locationId}/stock/add`, { ...payload, unitPrice: Number(pricePerUnit) });
      }
      await onSaved();
    } catch (error) {
      setErrorMessage(error.response?.data?.message || error.message || "Stock could not be updated.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box>
      <Paper
        component="button"
        type="button"
        onClick={onBack}
        sx={{
          ...surfaceSx,
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 1,
          p: 1.25,
          mb: 1.5,
          textAlign: "left",
          cursor: "pointer",
          color: "var(--color-organization-profile-text)"
        }}
      >
        <Icon variant="arrow-back" size="md" gradient={null} />
        <Typography component="span" sx={{ fontWeight: "var(--font-weight-bold)" }}>
          Update Stock
        </Typography>
      </Paper>
      <Paper component="form" onSubmit={submit} sx={{ ...surfaceSx, overflow: "hidden" }}>
        <Box sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "minmax(190px, 1fr) minmax(140px, 1fr) auto" },
          alignItems: "center",
          gap: 2,
          px: { xs: 1.5, sm: 2.5 },
          py: 2,
          borderBottom: "1px solid var(--color-dashboard-border)"
        }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Box sx={{
              width: 56,
              height: 56,
              display: "grid",
              placeItems: "center",
              borderRadius: "var(--input-border-radius)",
              bgcolor: "var(--color-organization-profile-avatar-surface)",
              color: "var(--palette-primary-main)"
            }}>
              <Inventory2OutlinedIcon fontSize="large" />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: "var(--font-weight-bold)", color: "var(--color-organization-profile-text)" }}>
                {item.name}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {[item.brand, item.category].filter(Boolean).join(" · ")}
              </Typography>
            </Box>
          </Box>
          <Box sx={{ borderLeft: { sm: "1px solid var(--color-dashboard-border)" }, pl: { sm: 2.5 } }}>
            <Typography color="text.secondary">Item code: {item.itemCode || "—"}</Typography>
            <Typography color="text.secondary">UOM: {item.unit || "-"}</Typography>
          </Box>
          <Typography sx={{
            justifySelf: { sm: "end" },
            border: "1px solid var(--color-dashboard-border)",
            borderRadius: "var(--input-border-radius)",
            px: 1.5,
            py: 0.5,
            color: "var(--palette-primary-main)",
            fontWeight: "var(--font-weight-bold)"
          }}>
            In stock: {displayQuantity(currentStock)} {item.unit || ""}
          </Typography>
        </Box>

        <Box sx={{ p: { xs: 1.5, sm: 2.5 } }}>
          <RadioGroup
            row
            value={mode}
            onChange={(event) => {
              setMode(event.target.value);
              setErrorMessage("");
            }}
            sx={{ gap: { xs: 1, sm: 4 }, mb: 2 }}
          >
            <Box component="label" sx={{ display: "flex", alignItems: "center", cursor: "pointer" }}>
              <Radio value="used" sx={{ color: "var(--color-dashboard-muted-text)", "&.Mui-checked": { color: "var(--palette-primary-main)" } }} />
              <Typography sx={{ fontWeight: "var(--font-weight-semibold)" }}>Used from stock</Typography>
            </Box>
            <Box component="label" sx={{ display: "flex", alignItems: "center", cursor: "pointer" }}>
              <Radio value="add" sx={{ color: "var(--color-dashboard-muted-text)", "&.Mui-checked": { color: "var(--palette-primary-main)" } }} />
              <Typography sx={{ fontWeight: "var(--font-weight-semibold)" }}>Add to Stock</Typography>
            </Box>
          </RadioGroup>

          <TextField
            fullWidth
            size="small"
            type="number"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            inputProps={{
              min: 0.01,
              max: mode === "used" ? currentStock : undefined,
              step: "any",
              "aria-label": "Quantity to update"
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  {mode === "used"
                    ? <RemoveCircleOutlineIcon color="primary" />
                    : <AddCircleOutlineIcon color="primary" />}
                </InputAdornment>
              ),
              endAdornment: <InputAdornment position="end">{item.unit || ""}</InputAdornment>
            }}
          />
          <Typography color="text.secondary" sx={{ mt: 1 }}>
            Updated in stock: {displayQuantity(Math.max(0, updatedStock))} {item.unit || ""}
          </Typography>

          {mode === "add" && (
            <Box sx={{ mt: 1.5 }}>
              <Typography component="label" htmlFor="inventory-unit-price" variant="body2" sx={{ display: "block", mb: 0.75, fontWeight: "var(--font-weight-semibold)" }}>
                Unit Price
              </Typography>
              <TextField
                id="inventory-unit-price"
                required
                fullWidth
                size="small"
                type="number"
                inputProps={{ min: 0, step: "any" }}
                value={pricePerUnit}
                onChange={(event) => setPricePerUnit(event.target.value)}
                InputProps={{
                  startAdornment: <InputAdornment position="start">₹</InputAdornment>,
                  endAdornment: <InputAdornment position="end">/ {item.unit || "unit"}</InputAdornment>
                }}
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
                This helps keep the inventory worth accurate
              </Typography>
            </Box>
          )}

          {commentOpen ? (
            <TextField
              fullWidth
              multiline
              minRows={2}
              label="Comment"
              value={comment}
              inputProps={{ maxLength: 1000 }}
              onChange={(event) => setComment(event.target.value)}
              sx={{ mt: 1.5 }}
            />
          ) : (
            <Button
              startIcon={<AddIcon />}
              onClick={() => setCommentOpen(true)}
              sx={{ mt: 1.5, px: 0, textTransform: "none", color: "var(--palette-primary-main)", fontWeight: "var(--font-weight-bold)" }}
            >
              Add comment
            </Button>
          )}
          {errorMessage && <Alert severity="error" sx={{ mt: 1.5 }}>{errorMessage}</Alert>}
          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 2 }}>
            <Button variant="outlined" onClick={onBack} disabled={saving}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={saving} state={saving ? "running" : undefined}>
              Update Stock
            </Button>
          </Box>
        </Box>
      </Paper>
    </Box>
  );
}
