import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  Skeleton,
  Tab,
  Tabs,
  TextField,
  Typography
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import FilterListIcon from "@mui/icons-material/FilterList";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import SearchIcon from "@mui/icons-material/Search";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import axios from "../../utils/axiosInstance";
import { getId, stockRowView } from "../../utils/inventoryApi";
import InventoryStockUpdate from "./InventoryStockUpdate";
import MaterialDetail from "./MaterialDetail";
import InventorySelectorModal from "./InventorySelectorModal";
import ActionButton from "../../Components/atoms/Button/Button";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";

const surfaceSx = {
  bgcolor: "var(--color-dashboard-surface)",
  border: "1px solid var(--color-dashboard-border)",
  borderRadius: "var(--dashboard-container-radius)",
  boxShadow: "none"
};

const emptyMaterialForm = () => ({ name: "", unit: "", category: "", itemCode: "", quantity: "", unitPrice: "" });

const displayQuantity = (quantity) =>
  Number(quantity || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

export default function InventoryList({
  locations,
  selectedLocationId,
  onLocationChange,
  locationsLoading,
  onDetailOpenChange,
  onCreateIndent
}) {
  const [tab, setTab] = useState(0);
  const [inventory, setInventory] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [filterAnchor, setFilterAnchor] = useState(null);
  const [inventorySelectorOpen, setInventorySelectorOpen] = useState(false);
  const [inventoryCategory, setInventoryCategory] = useState("Team Member");
  const [inventorySearch, setInventorySearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [updatingItem, setUpdatingItem] = useState(null);
  const [detailKey, setDetailKey] = useState("");
  const [detailReloadKey, setDetailReloadKey] = useState(0);

  useEffect(() => { onDetailOpenChange?.(Boolean(detailKey || updatingItem)); }, [onDetailOpenChange, detailKey, updatingItem]);
  useEffect(() => () => onDetailOpenChange?.(false), [onDetailOpenChange]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyMaterialForm);

  const selectedLocation = locations.find(
    (location) => String(location._id) === String(selectedLocationId)
  ) || locations[0];
  const siteLocations = useMemo(() => locations.filter((location) => location.type !== "holder"), [locations]);
  const siteLocation = selectedLocation?.type === "holder"
    ? siteLocations.find((location) => String(getId(location.projectId)) === String(getId(selectedLocation.projectId)))
    : selectedLocation;
  // Other inventories are team members who hold stock issued from this project.
  const holders = useMemo(() => locations
    .filter((location) => location.type === "holder"
      && String(getId(location.projectId)) === String(getId(siteLocation?.projectId)))
    .map((location) => ({ _id: location._id, name: location.holderUserId?.name || location.name })), [locations, siteLocation]);

  useEffect(() => {
    if (!selectedLocationId && locations.length) onLocationChange(locations[0]._id);
  }, [locations, onLocationChange, selectedLocationId]);

  const loadInventory = useCallback(async (locationId) => {
    const [inventoryResponse, transferResponse] = await Promise.all([
      axios.get(`/inventory/locations/${locationId}/inventory`),
      axios.get(`/inventory/transfers?locationId=${encodeURIComponent(locationId)}`)
    ]);
    setInventory((inventoryResponse.data.items || []).map(stockRowView));
    setTransfers(transferResponse.data.transfers || []);
  }, []);

  useEffect(() => {
    if (locationsLoading || !selectedLocation?._id) return undefined;
    let active = true;
    setLoading(true);
    setErrorMessage("");
    setInventory([]);
    setTransfers([]);
    loadInventory(selectedLocation._id)
      .catch((error) => {
        if (active) setErrorMessage(error.response?.data?.message || error.message || "Inventory could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadInventory, locationsLoading, selectedLocation?._id]);

  const visibleInventory = useMemo(() => inventory.filter((item) => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || [item.name, item.unit, item.category, item.brand, item.itemCode]
      .some((value) => String(value || "").toLowerCase().includes(query));
    return matchesSearch && (filter === "all" || (filter === "low" && item.isLowStock));
  }), [filter, inventory, search]);

  const visibleTransfers = useMemo(() => transfers.filter((transfer) => {
    const matchesTab = tab === 1 ? transfer.kind === "order" : transfer.kind === "request";
    const query = search.trim().toLowerCase();
    const materialNames = (transfer.items || []).map((item) => item.materialName).join(" ");
    const matchesSearch = !query || [
      materialNames,
      transfer.status,
      transfer.sourceLocationId?.name,
      transfer.destinationLocationId?.name,
      transfer.indentId?.indentNumber
    ].some((value) => String(value || "").toLowerCase().includes(query));
    const matchesFilter = filter === "all" || transfer.status === filter;
    return matchesTab && matchesSearch && matchesFilter;
  }), [filter, search, tab, transfers]);

  const openMaterialDialog = () => {
    setDialogError("");
    setForm(emptyMaterialForm());
    setDialogOpen(true);
  };

  const closeMaterialDialog = () => {
    if (saving) return;
    setDialogOpen(false);
  };

  // Adds a catalogue material with optional opening stock at the selected location.
  const submitMaterial = async (event) => {
    event.preventDefault();
    if (saving) return;
    const quantity = form.quantity === "" ? 0 : Number(form.quantity);
    if (!form.name.trim() || !Number.isFinite(quantity) || quantity < 0) {
      setDialogError("Enter the material name and a quantity of zero or more.");
      return;
    }
    if (quantity > 0 && (form.unitPrice === "" || !(Number(form.unitPrice) >= 0))) {
      setDialogError("Enter a unit price for the opening stock.");
      return;
    }

    setSaving(true);
    setDialogError("");
    try {
      await axios.post("/inventory/materials", {
        name: form.name.trim(),
        unit: form.unit.trim() || "nos",
        category: form.category.trim(),
        itemCode: form.itemCode.trim(),
        stock: {
          locationId: selectedLocation._id,
          openingQuantity: quantity,
          unitPrice: quantity > 0 ? Number(form.unitPrice) : undefined
        }
      });
      await loadInventory(selectedLocation._id);
      setDialogOpen(false);
    } catch (error) {
      setDialogError(error.response?.data?.message || error.message || "Material could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const tabLabels = ["Material List", "Transfer Order", "Transfer Requests"];
  const filters = tab === 0
    ? [["all", "All materials"], ["low", "Low stock"]]
    : [["all", "All statuses"], ...Array.from(new Set(transfers.map((entry) => entry.status)))
      .map((status) => [status, status.replaceAll("_", " ")])];

  if (updatingItem) {
    return (
      <InventoryStockUpdate
        item={updatingItem}
        locationId={selectedLocation._id}
        onBack={() => setUpdatingItem(null)}
        onSaved={async () => {
          await loadInventory(selectedLocation._id);
          setUpdatingItem(null);
          setDetailReloadKey((key) => key + 1);
        }}
      />
    );
  }

  const detailItem = detailKey ? inventory.find((item) => item.key === detailKey) : null;
  if (detailItem && selectedLocation) {
    return (
      <MaterialDetail
        item={detailItem}
        location={selectedLocation}
        reloadKey={detailReloadKey}
        onBack={() => setDetailKey("")}
        onUpdateStock={() => setUpdatingItem(detailItem)}
        onCreateIndent={(materialId) => onCreateIndent?.(selectedLocation, materialId)}
      />
    );
  }

  return (
    <Box>
      <Tabs
        variant="scrollable"
        scrollButtons={false}
        value={tab}
        onChange={(_event, value) => {
          setTab(value);
          setFilter("all");
        }}
        aria-label="Inventory sections"
        sx={{
          minHeight: 44,
          borderBottom: "1px solid var(--color-dashboard-border)",
          mb: 1.25,
          "& .MuiTab-root": {
            minHeight: 44,
            minWidth: 72,
            px: 2,
            textTransform: "none",
            fontWeight: "var(--font-weight-semibold)",
            color: "var(--color-dashboard-muted-text)"
          },
          "& .Mui-selected": { color: "var(--palette-primary-main) !important" },
          "& .MuiTabs-indicator": {
            height: 3,
            borderRadius: "var(--dashboard-button-radius) var(--dashboard-button-radius) 0 0",
            bgcolor: "var(--palette-primary-main)"
          }
        }}
      >
        {tabLabels.map((label) => <Tab key={label} label={label} />)}
      </Tabs>

      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "nowrap", mb: 1.25 }}>
        <TextField
          size="small"
          placeholder={tab === 0 ? "Search materials..." : "Search transfers..."}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          sx={{ flex: "1 1 auto", minWidth: 0, "& .MuiOutlinedInput-root": { bgcolor: "var(--color-dashboard-surface)" } }}
          InputProps={{
            startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>
          }}
        />
        <IconButton
          aria-label="Filter inventory"
          onClick={(event) => setFilterAnchor(event.currentTarget)}
          sx={{ flexShrink: 0, border: "1px solid var(--color-dashboard-border)", borderRadius: "var(--input-border-radius)", width: 44, height: 40 }}
        >
          <FilterListIcon />
        </IconButton>
      </Box>

      {tab === 0 && (
        <BottomActionBar aria-label="Inventory actions" floatingOnPhone>
          <ActionButton
            variant="contained"
            size="compact"
            startIcon={<AddIcon />}
            onClick={openMaterialDialog}
            disabled={!selectedLocation || locationsLoading}
          >
            Add Material
          </ActionButton>
        </BottomActionBar>
      )}

      <Button
        onClick={() => {
          setInventorySearch("");
          setInventorySelectorOpen(true);
        }}
        endIcon={<KeyboardArrowDownIcon />}
        disabled={locationsLoading || !selectedLocation}
        sx={{
          mb: 1.25,
          px: 0,
          textTransform: "none",
          color: "var(--color-organization-profile-text)",
          fontWeight: "var(--font-weight-regular)"
        }}
      >
        In: <Box component="span" sx={{ ml: 0.5, fontWeight: "var(--font-weight-bold)" }}>
          {selectedLocation?.type === "holder"
            ? selectedLocation.holderUserId?.name || selectedLocation.name
            : "Project Inventory"}
        </Box>
      </Button>

      {errorMessage && <Alert severity="error" sx={{ mb: 1.25 }}>{errorMessage}</Alert>}
      {!locationsLoading && !locations.length && (
        <Alert severity="info" sx={{ mb: 1.25 }}>No inventory location is available for your account.</Alert>
      )}

      {tab === 0 ? (
        // On phones the Add Material button floats, so leave room for it under the last card.
        <Box sx={{ display: "grid", gap: 1, pb: { xs: "var(--bottom-bar-height)", sm: 0 } }}>
          {loading && Array.from({ length: 3 }, (_, index) => (
            <Paper key={`stock-skeleton-${index}`} aria-hidden="true" sx={{ ...surfaceSx, px: 1.75, py: 1.25 }}>
              <Skeleton animation="wave" width="40%" height={20} />
              <Skeleton animation="wave" width="25%" height={16} />
            </Paper>
          ))}
          {!loading && !errorMessage && selectedLocation && visibleInventory.length === 0 && (
            <Paper sx={{ ...surfaceSx, p: 3, textAlign: "center", color: "var(--color-dashboard-muted-text)" }}>
              No materials found for this location.
            </Paper>
          )}
          {!loading && visibleInventory.map((item) => (
            <Paper
              key={item.key}
              role="button"
              tabIndex={0}
              aria-label={`Open ${item.name} details`}
              onClick={() => setDetailKey(item.key)}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                event.preventDefault();
                setDetailKey(item.key);
              }}
              sx={{
                ...surfaceSx,
                cursor: "pointer",
                "&:hover, &:focus-visible": { borderColor: "var(--color-dashboard-nav-active-border)", outline: "none" },
                display: "grid",
                gridTemplateColumns: { xs: "minmax(0, 1fr) auto", sm: "minmax(190px, 1fr) minmax(140px, 1fr) minmax(170px, 1fr) auto" },
                // Phones: name + Update on top, item code/UOM + stock below.
                gridTemplateAreas: { xs: '"name action" "meta stock"', sm: "none" },
                alignItems: "center",
                gap: { xs: 1, sm: 2 },
                px: { xs: 1.25, sm: 1.75 },
                py: 1.25
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0, gridArea: { xs: "name", sm: "auto" } }}>
                <Box sx={{
                  width: 48,
                  height: 48,
                  flexShrink: 0,
                  display: "grid",
                  placeItems: "center",
                  borderRadius: "var(--input-border-radius)",
                  bgcolor: "var(--color-organization-profile-avatar-surface)",
                  color: "var(--palette-primary-main)"
                }}>
                  <Inventory2OutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: "var(--font-weight-bold)", color: "var(--color-organization-profile-text)" }}>
                    {item.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {[item.brand, item.category].filter(Boolean).join(" · ") || selectedLocation?.name}
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ gridArea: { xs: "meta", sm: "auto" }, display: { xs: "flex", sm: "block" }, flexWrap: "wrap", alignItems: "center", gap: 1, minWidth: 0, borderLeft: { sm: "1px solid var(--color-dashboard-border)" }, pl: { sm: 2.5 }, "& .MuiTypography-root": { fontSize: { xs: "var(--font-caption-font-size)", sm: "inherit" } } }}>
                <Typography color="text.secondary">Item code: {item.itemCode || "—"}</Typography>
                <Typography color="text.secondary" sx={{ borderLeft: { xs: "1px solid var(--color-dashboard-border)", sm: 0 }, pl: { xs: 1, sm: 0 } }}>UOM: {item.unit || "-"}</Typography>
              </Box>
              <Box sx={{ gridArea: { xs: "stock", sm: "auto" }, textAlign: { xs: "right", sm: "left" } }}>
                <Typography sx={{ fontWeight: "var(--font-weight-bold)", color: "var(--color-organization-profile-text)" }}>
                  In stock: {displayQuantity(item.availableQuantity)} {item.unit}
                </Typography>
                {item.isLowStock && (
                  <Typography variant="caption" sx={{ color: "var(--palette-error-main)" }}>
                    Below alert (min {displayQuantity(item.minStockLevel)})
                  </Typography>
                )}
              </Box>
              <Button
                variant="outlined"
                startIcon={<AddIcon />}
                onClick={(event) => { event.stopPropagation(); setUpdatingItem(item); }}
                onKeyDown={(event) => event.stopPropagation()}
                sx={{
                  gridArea: { xs: "action", sm: "auto" },
                  justifySelf: "end",
                  py: { xs: 0.25, sm: 0.75 },
                  fontSize: { xs: "var(--font-caption-font-size)", sm: "inherit" },
                  borderColor: "var(--color-dashboard-border)",
                  color: "var(--palette-primary-main)",
                  textTransform: "none",
                  whiteSpace: "nowrap"
                }}
              >
                Update
              </Button>
            </Paper>
          ))}
        </Box>
      ) : (
        <Box sx={{ display: "grid", gap: 1 }}>
          {loading && <Typography color="text.secondary">Loading transfers...</Typography>}
          {!loading && !errorMessage && visibleTransfers.length === 0 && (
            <Paper sx={{ ...surfaceSx, p: 3, textAlign: "center", color: "var(--color-dashboard-muted-text)" }}>
              No {tab === 1 ? "transfer orders" : "transfer requests"} found.
            </Paper>
          )}
          {!loading && visibleTransfers.map((transfer) => (
            <Paper
              key={transfer._id}
              sx={{ ...surfaceSx, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1.2fr 1fr 1fr auto" }, alignItems: "center", gap: 1.5, px: 1.75, py: 1.5 }}
            >
              <Box>
                <Typography sx={{ fontWeight: "var(--font-weight-bold)" }}>
                  {(transfer.items || []).map((item) => item.materialName).join(", ") || "Material transfer"}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {[
                    transfer.direction === "incoming" ? "Incoming" : transfer.direction === "outgoing" ? "Outgoing" : "",
                    transfer.indentId?.indentNumber ? `Indent ${transfer.indentId.indentNumber}` : ""
                  ].filter(Boolean).join(" · ")}
                </Typography>
              </Box>
              <Typography color="text.secondary">From: {transfer.sourceLocationId?.name || "-"}</Typography>
              <Typography color="text.secondary">To: {transfer.destinationLocationId?.name || "-"}</Typography>
              <Typography sx={{ textTransform: "capitalize", fontWeight: "var(--font-weight-semibold)" }}>
                {String(transfer.status || "").replaceAll("_", " ")}
              </Typography>
            </Paper>
          ))}
        </Box>
      )}

      <Menu anchorEl={filterAnchor} open={Boolean(filterAnchor)} onClose={() => setFilterAnchor(null)}>
        {filters.map(([value, label]) => (
          <MenuItem
            key={value}
            selected={filter === value}
            onClick={() => {
              setFilter(value);
              setFilterAnchor(null);
            }}
          >
            {label}
          </MenuItem>
        ))}
      </Menu>

      <InventorySelectorModal
        open={inventorySelectorOpen}
        onClose={() => setInventorySelectorOpen(false)}
        projectName={siteLocation?.name || "Project"}
        locations={siteLocations}
        selectedLocationId={siteLocation?._id}
        onSelectLocation={(locationId) => {
          onLocationChange(locationId);
          setInventorySelectorOpen(false);
        }}
        inventoryCategory={inventoryCategory}
        onCategoryChange={setInventoryCategory}
        search={inventorySearch}
        onSearchChange={setInventorySearch}
        members={holders}
        membersLoading={false}
        memberLoadError=""
        memberInventoryMessage=""
        onSelectProjectInventory={() => {
          if (siteLocation) onLocationChange(siteLocation._id);
          setInventorySelectorOpen(false);
        }}
        onSelectMember={(member) => {
          onLocationChange(member._id);
          setInventorySelectorOpen(false);
        }}
      />

      <Dialog open={dialogOpen} onClose={closeMaterialDialog} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={submitMaterial}>
          <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            Add material
            <IconButton aria-label="Close dialog" onClick={closeMaterialDialog} disabled={saving}><CloseIcon /></IconButton>
          </DialogTitle>
          <DialogContent sx={{ display: "grid", gap: 1.5, pt: "8px !important" }}>
            <TextField required label="Material name" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
            <TextField label="Unit" placeholder="nos" value={form.unit} onChange={(event) => setForm((current) => ({ ...current, unit: event.target.value }))} />
            <TextField label="Category" value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))} />
            <TextField label="Item code" value={form.itemCode} onChange={(event) => setForm((current) => ({ ...current, itemCode: event.target.value }))} />
            <TextField label="Opening stock" type="number" inputProps={{ min: 0, step: "any" }} value={form.quantity} onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))} />
            <TextField label="Unit price" type="number" inputProps={{ min: 0, step: "any" }} value={form.unitPrice} onChange={(event) => setForm((current) => ({ ...current, unitPrice: event.target.value }))} helperText="Required with opening stock" />
            {dialogError && <Alert severity="error">{dialogError}</Alert>}
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={closeMaterialDialog} disabled={saving}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={saving}>
              {saving ? "Saving..." : "Add material"}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
