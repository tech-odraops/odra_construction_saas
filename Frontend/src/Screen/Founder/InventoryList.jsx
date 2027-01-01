import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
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
import FilterListIcon from "@mui/icons-material/FilterList";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import SearchIcon from "@mui/icons-material/Search";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import axios from "../../utils/axiosInstance";
import { getId, stockRowView } from "../../utils/inventoryApi";
import InventoryStockUpdate from "./InventoryStockUpdate";
import AddNewMaterialForm from "./AddNewMaterialForm";
import MaterialDetail from "./MaterialDetail";
import InventorySelectorModal from "./InventorySelectorModal";
import ActionButton from "../../Components/atoms/Button/Button";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import TransferDetail from "./TransferDetail";
import "./InventoryList.css";

const surfaceSx = {
  bgcolor: "var(--color-dashboard-surface)",
  border: "1px solid var(--color-dashboard-border)",
  borderRadius: "var(--dashboard-container-radius)",
  boxShadow: "none"
};

const displayQuantity = (quantity) =>
  Number(quantity || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

export default function InventoryList({
  embedded = false,
  locations,
  selectedLocationId,
  onLocationChange,
  locationsLoading,
  onDetailOpenChange,
  onCreateIndent,
  linkedMaterialId = "",
  linkedOpenActions = false,
  onLinkedMaterialHandled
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
  const [addingMaterial, setAddingMaterial] = useState(false);
  const [updatingItem, setUpdatingItem] = useState(null);
  const [detailKey, setDetailKey] = useState("");
  const [transferDetailId, setTransferDetailId] = useState("");
  const [detailReloadKey, setDetailReloadKey] = useState(0);
  // A delete-request notification also opens the material's Reject/Approve dialog.
  const [actionsOpenKey, setActionsOpenKey] = useState("");
  const [loadedLocationId, setLoadedLocationId] = useState("");

  useEffect(() => { onDetailOpenChange?.(Boolean(detailKey || transferDetailId || updatingItem || addingMaterial)); }, [onDetailOpenChange, detailKey, transferDetailId, updatingItem, addingMaterial]);
  useEffect(() => () => onDetailOpenChange?.(false), [onDetailOpenChange]);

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
      // Only materials added, delivered or transferred here; each site keeps its own list.
      axios.get(`/inventory/locations/${locationId}/inventory?stockedOnly=true`),
      axios.get(`/inventory/transfers?locationId=${encodeURIComponent(locationId)}`)
    ]);
    setInventory((inventoryResponse.data.items || []).map(stockRowView));
    setTransfers(transferResponse.data.transfers || []);
    setLoadedLocationId(String(locationId));
  }, []);

  // Deep link from a material notification: open that material once this
  // location's inventory has loaded.
  useEffect(() => {
    if (!linkedMaterialId || loading || !selectedLocation?._id) return;
    if (loadedLocationId !== String(selectedLocation._id)) return;
    const linkedItem = inventory.find((item) => item.materialKey === String(linkedMaterialId));
    if (linkedItem) {
      setDetailKey(linkedItem.key);
      setActionsOpenKey(linkedOpenActions ? linkedItem.key : "");
    } else {
      setErrorMessage("The material from the notification isn't in this inventory. It may have been deleted.");
    }
    onLinkedMaterialHandled?.();
  }, [inventory, linkedMaterialId, linkedOpenActions, loadedLocationId, loading, onLinkedMaterialHandled, selectedLocation?._id]);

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

  const tabLabels = ["Material List", "Transfer Order", "Transfer Requests"];
  const filters = tab === 0
    ? [["all", "All materials"], ["low", "Low stock"]]
    : [["all", "All statuses"], ...Array.from(new Set(transfers.map((entry) => entry.status)))
      .map((status) => [status, status.replaceAll("_", " ")])];

  if (addingMaterial && selectedLocation) {
    return (
      <AddNewMaterialForm
        locationId={selectedLocation._id}
        onBack={() => setAddingMaterial(false)}
        onSaved={async (_saved, { createNew }) => {
          if (!createNew) setAddingMaterial(false);
          // The material is saved; a failed refresh only leaves the list stale.
          await loadInventory(selectedLocation._id).catch(() => {});
        }}
      />
    );
  }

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
  if (transferDetailId && selectedLocation) {
    return <TransferDetail
      embedded={embedded}
      transferId={transferDetailId}
      selectedLocationId={selectedLocation._id}
      onBack={() => setTransferDetailId("")}
      onReceived={() => loadInventory(selectedLocation._id).catch(() => {})}
    />;
  }

  if (detailItem && selectedLocation) {
    return (
      <MaterialDetail
        item={detailItem}
        location={selectedLocation}
        reloadKey={detailReloadKey}
        openActions={actionsOpenKey === detailItem.key}
        onBack={() => {
          setDetailKey("");
          setActionsOpenKey("");
        }}
        onUpdateStock={() => setUpdatingItem(detailItem)}
        onCreateIndent={(materialId) => onCreateIndent?.(selectedLocation, materialId)}
        onDeleted={() => {
          setDetailKey("");
          setActionsOpenKey("");
          loadInventory(selectedLocation._id).catch((error) => setErrorMessage(error.response?.data?.message || error.message || "Inventory could not be loaded."));
        }}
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

      {tab !== 0 ? <>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "nowrap", mb: 1.25 }}>
          <TextField
            size="small"
            placeholder="Search materials..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            sx={{ flex: "1 1 auto", minWidth: 0, "& .MuiOutlinedInput-root": { bgcolor: "var(--color-dashboard-surface)" } }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
          />
          <IconButton
            aria-label="Filter transfers"
            onClick={(event) => setFilterAnchor(event.currentTarget)}
            sx={{ flexShrink: 0, border: "1px solid var(--color-dashboard-border)", borderRadius: "var(--input-border-radius)", width: 40, height: 40 }}
          >
            <FilterAltOutlinedIcon sx={{ color: "var(--color-organization-profile-text)" }} />
          </IconButton>
          <ActionButton
            variant="contained"
            size="compact"
            startIcon={<AddIcon />}
            onClick={() => (tab === 1 ? onCreateIndent?.(selectedLocation) : setTab(1))}
            disabled={!selectedLocation || locationsLoading}
            style={{ flexShrink: 0, whiteSpace: "nowrap" }}
          >
            {tab === 1 ? "Issue Material" : "Transfer Order"}
          </ActionButton>
        </Box>
        {errorMessage && <Alert severity="error" sx={{ mb: 1.25 }}>{errorMessage}</Alert>}
        <Box sx={{ display: "grid", gap: 1 }}>
          {loading && Array.from({ length: 2 }, (_, index) => <Paper key={`transfer-skeleton-${index}`} aria-hidden="true" sx={{ ...surfaceSx, p: 2 }}><Skeleton width="35%" /><Skeleton width="70%" /></Paper>)}
          {!loading && !errorMessage && getVisibleTransfers(transfers, tab, selectedLocationId, search, filter).map((transfer) => (
            <TransferCard
              key={transfer._id}
              transfer={transfer}
              locationId={selectedLocationId}
              onClick={() => setTransferDetailId(transfer._id)}
              onDeleted={() => loadInventory(selectedLocation._id).catch(() => {})}
              onActionError={setErrorMessage}
            />
          ))}
          {!loading && !errorMessage && getVisibleTransfers(transfers, tab, selectedLocationId, search, filter).length === 0 && (
            <Paper sx={{ ...surfaceSx, p: 3, textAlign: "center", color: "var(--color-dashboard-muted-text)" }}>
              {tab === 2 ? "No transfer requests for this site yet." : "No transfer orders for this site yet."}
            </Paper>
          )}
        </Box>
      </> : <>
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
            onClick={() => setAddingMaterial(true)}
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

        <Box sx={{ display: "grid", gap: 1 }}>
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
                gridTemplateColumns: { xs: "minmax(0, 1fr) auto", md: "minmax(190px, 1fr) minmax(140px, 1fr) minmax(170px, 1fr) auto" },
                // Phones: name + Update on top, item code/UOM + stock below.
                gridTemplateAreas: { xs: '"name action" "meta stock"', md: "none" },
                alignItems: "center",
                gap: { xs: 1, md: 2 },
                px: { xs: 1.25, md: 1.75 },
                py: 1.25
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0, gridArea: { xs: "name", md: "auto" } }}>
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
              <Box sx={{ gridArea: { xs: "meta", md: "auto" }, display: { xs: "flex", md: "block" }, flexWrap: "wrap", alignItems: "center", gap: 1, minWidth: 0, borderLeft: { md: "1px solid var(--color-dashboard-border)" }, pl: { md: 2.5 }, "& .MuiTypography-root": { fontSize: { xs: "var(--font-caption-font-size)", md: "inherit" } } }}>
                <Typography color="text.secondary">Item code: {item.itemCode || "—"}</Typography>
                <Typography color="text.secondary" sx={{ borderLeft: { xs: "1px solid var(--color-dashboard-border)", md: 0 }, pl: { xs: 1, md: 0 } }}>UOM: {item.unit || "-"}</Typography>
              </Box>
              <Box sx={{ gridArea: { xs: "stock", md: "auto" }, textAlign: { xs: "right", md: "left" } }}>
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
                  gridArea: { xs: "action", md: "auto" },
                  justifySelf: "end",
                  py: { xs: 0.25, md: 0.75 },
                  fontSize: { xs: "var(--font-caption-font-size)", md: "inherit" },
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
      </>}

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

    </Box>
  );
}

function getVisibleTransfers(transfers, tab, locationId, search, filter) {
  const query = search.trim().toLowerCase();
  return transfers.filter((transfer) => {
    const sourceId = String(getId(transfer.sourceLocationId));
    const destinationId = String(getId(transfer.destinationLocationId));
    const belongsToTab = tab === 1
      ? (transfer.kind === "request" && destinationId === String(locationId))
        || (transfer.kind === "order" && sourceId === String(locationId))
      : transfer.kind === "request" && sourceId === String(locationId);
    const matchesFilter = filter === "all" ? transfer.status !== "cancelled" : transfer.status === filter;
    const details = [
      transfer._id,
      transfer.sourceLocationId?.name,
      transfer.destinationLocationId?.name,
      ...(transfer.items || []).flatMap((item) => [item.materialName, item.unit])
    ].join(" ").toLowerCase();
    return belongsToTab && matchesFilter && (!query || details.includes(query));
  });
}

function TransferCard({ transfer, locationId, onClick, onDeleted, onActionError }) {
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const isSourceView = String(getId(transfer.sourceLocationId)) === String(locationId);
  const statusLabels = {
    requested: "Ordered",
    approved: transfer.kind === "order" || !isSourceView ? "Ordered" : "Approved",
    in_transit: "Issued",
    partially_received: "Partially Received",
    received: "Received",
    rejected: "Rejected",
    cancelled: "Cancelled"
  };
  const transferCode = transfer.transferNumber || `ST:${String(transfer._id).slice(-6).toUpperCase()}`;
  const otherLocation = isSourceView ? transfer.destinationLocationId : transfer.sourceLocationId;
  const otherLabel = isSourceView ? "Issued To" : "Issued From";
  const date = transfer.dispatchedAt || transfer.updatedAt || transfer.createdAt;
  const dateText = date ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(date)) : "—";
  const materials = (transfer.items || []).map((item) => item.materialName).filter(Boolean).join(", ") || "—";
  const canDelete = ["requested", "approved"].includes(transfer.status)
    && !(transfer.items || []).some((item) => Number(item.dispatchedQuantity || 0) > 0);
  const deleteTransfer = async () => {
    if (!canDelete || deleting) return;
    setDeleting(true);
    try {
      await axios.patch(`/inventory/transfers/${encodeURIComponent(transfer._id)}/cancel`);
      setMenuAnchor(null);
      onDeleted?.();
    } catch (error) {
      onActionError?.(error.response?.data?.message || error.message || "Transfer could not be deleted.");
    } finally {
      setDeleting(false);
    }
  };

  return <Paper
    className="inventory-transfer-card"
    role="button"
    tabIndex={0}
    aria-label={`Open ${transferCode} transfer details`}
    onClick={(event) => {
      event.preventDefault();
      onClick();
    }}
    onKeyDown={(event) => {
      if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      onClick();
    }}
    sx={{ ...surfaceSx, cursor: "pointer", "&:hover, &:focus-visible": { borderColor: "var(--color-dashboard-nav-active-border)", outline: "none" } }}
  >
    <Box className="inventory-transfer-card__identity">
      <Box className="inventory-transfer-card__icon"><Inventory2OutlinedIcon /></Box>
      <Box className="inventory-transfer-card__id">
        <Typography variant="caption">Site Transfer</Typography>
        <Typography sx={{ fontWeight: "var(--font-weight-bold)" }}>{transferCode}</Typography>
        <Typography variant="caption">{otherLabel}</Typography>
        <Typography sx={{ fontWeight: "var(--font-weight-bold)" }}>{otherLocation?.name || "—"}</Typography>
      </Box>
      <Chip
        size="small"
        label={statusLabels[transfer.status] || String(transfer.status || "Transfer").replaceAll("_", " ")}
        color={transfer.status === "received" ? "success" : "default"}
        sx={transfer.status === "received" ? {
          color: "var(--color-status-chip-compact-orange-text)",
          bgcolor: "var(--color-status-chip-compact-orange-background)",
          border: "1px solid var(--color-status-chip-compact-orange-border)",
          fontWeight: "var(--font-weight-bold)",
          "& .MuiChip-label": { color: "var(--color-status-chip-compact-orange-text)" }
        } : transfer.status === "requested" || transfer.status === "in_transit" || transfer.status === "partially_received" ? {
          color: "var(--color-status-chip-compact-blue-text)",
          bgcolor: "var(--color-status-chip-compact-blue-background)",
          border: "1px solid var(--color-status-chip-compact-blue-border)"
        } : undefined}
      />
    </Box>
    <Box className="inventory-transfer-card__info">
      <Typography variant="caption">{transfer.kind === "request" && isSourceView ? "Requested By" : "Issued By"}</Typography>
      <Typography sx={{ fontWeight: "var(--font-weight-semibold)" }}>{transfer.dispatchedBy?.name || transfer.requestedBy?.name || "—"}</Typography>
      <Typography variant="caption">{dateText}</Typography>
    </Box>
    <Box className="inventory-transfer-card__info">
      <Typography variant="caption">Materials</Typography>
      <Typography sx={{ fontWeight: "var(--font-weight-semibold)" }}>{materials}</Typography>
    </Box>
    <>
      <IconButton aria-label={`More about ${transferCode}`} onClick={(event) => { event.stopPropagation(); setMenuAnchor(event.currentTarget); }} size="small" sx={{ border: "1px solid var(--color-dashboard-border)", borderRadius: "var(--input-border-radius)" }}>
        <MoreVertIcon fontSize="small" />
      </IconButton>
      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)} onClick={(event) => event.stopPropagation()}>
        <MenuItem disabled title="Transfer editing is not supported yet.">Edit (unavailable)</MenuItem>
        <MenuItem disabled={!canDelete || deleting} onClick={deleteTransfer}>{deleting ? "Deleting…" : "Delete"}</MenuItem>
      </Menu>
    </>
  </Paper>;
}
