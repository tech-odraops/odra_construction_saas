import React, { useCallback, useEffect } from "react";
import { useSelector } from "react-redux";
import { selectUserId } from "../../redux/slices/authSlice";
import {
  Alert, Avatar, Box,
  Paper, Tab, Tabs, ToggleButton,
  ToggleButtonGroup, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import RemoveIcon from "@mui/icons-material/Remove";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Button from "../../Components/atoms/Button/Button";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import { Icon } from "../../Components/atoms/Icon/Icon";
import { ListItemCardList } from "../../Components/atoms/ListItemCard/ListItemCard";
import CreatePurchaseOrder from "./CreatePurchaseOrder";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import { INDENT_PROGRESS_TONES, INDENT_STATUS_TONES } from "./indentStatus";
import IndentActionsModal from "./IndentActionsModal";
import FulfillSourceOption from "./FulfillSourceOption";
import "./IssueMaterialToSite.css";
import InventoryDeliveries from "./InventoryDeliveries";
import DeliveryFilterModal from "./DeliveryFilterModal";
import { EMPTY_DELIVERY_FILTERS, hasDeliveryFilters } from "./deliveryFilters";
import InventoryList from "./InventoryList";
import SiteGrnPanel from "./SiteGrnPanel";
import CreateIndentWorkflow from "./CreateIndentWorkflow";
import axios from "../../utils/axiosInstance";
import { formatShortDate } from "../../utils/formatShortDate";
import usePopup from "../../contexts/usePopup";
import "./Material.css";

const surfaceSx = { bgcolor: "var(--color-dashboard-surface)", border: "1px solid var(--color-dashboard-border)", borderRadius: "var(--dashboard-container-radius)", boxShadow: "none" };
const getId = (value) => (value && typeof value === "object" ? value._id : value);
const formatDate = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value))
  : "-";

const STATUS_LABELS = { open: "Open", closed: "Closed", deleted: "Deleted" };
const DELIVERY_LABELS = { not_delivered: "Not Delivered", partially_delivered: "Partially Delivered", delivered: "Delivered" };
const FULFILMENT_LABELS = { not_fulfilled: "Not Fulfilled", partially_fulfilled: "Partially Fulfilled", fulfilled: "Fulfilled" };
const INDENT_EVENT_MESSAGES = {
  created: "A connected team member submitted a new indent.",
  revised: "An indent was revised.",
  closed: "An indent was marked as closed.",
  deleted: "An indent was deleted.",
  purchase_order_created: "A purchase order was created for an indent.",
  purchase_order_cancelled: "A purchase order for an indent was cancelled.",
  purchase_order_closed: "A purchase order for an indent was closed.",
  transfer_requested: "A transfer was requested for an indent.",
  transfer_ordered: "A transfer order was created for an indent.",
  transfer_approved: "A transfer request was approved.",
  transfer_rejected: "A transfer request was rejected.",
  transfer_cancelled: "A transfer was cancelled.",
  transfer_received: "A transfer was received for an indent.",
  goods_received: "Goods were received for an indent.",
  goods_returned: "Material was returned to the vendor."
};

// These already arrive as a push + app-wide toast (notification:new), so the
// screen only refreshes for them instead of showing a second popup.
const APP_NOTIFIED_INDENT_ACTIONS = new Set(["purchase_order_created", "goods_received"]);

const toIndentRow = (indent) => {
  const [first, ...rest] = indent.items || [];
  return {
    ...indent,
    // Indents from before the migration have no number yet.
    id: indent.indentNumber || "Indent",
    createdBy: indent.requestedBy?.name || "—",
    created: formatDate(indent.createdAt),
    createdShort: formatShortDate(indent.createdAt),
    expected: formatDate(indent.requiredDate),
    material: first ? `${first.materialName}${rest.length ? ` +${rest.length} more` : ""}` : "—",
    status: STATUS_LABELS[indent.status] || indent.status,
    delivery: DELIVERY_LABELS[indent.deliveryStatus] || "Not Delivered",
    fulfilment: FULFILMENT_LABELS[indent.fulfilmentStatus] || "Not Fulfilled"
  };
};

const emptyIndentForm = () => ({ materialId: "", quantity: "", expected: "", notes: "", assignedTo: "" });

export default function Material({ embedded = false, projectId, projectName, socket, linkedMaterialId = "", linkedLocationId = "", linkedOpenActions = false, onLinkedMaterialHandled }) {
  const { showPopup } = usePopup();
  const currentUserId = useSelector(selectUserId);
  // The Material page opens on Inventory.
  const [area, setArea] = React.useState("Inventory");
  const [tab, setTab] = React.useState(0);
  const [indents, setIndents] = React.useState([]);
  const [indentsLoading, setIndentsLoading] = React.useState(true);
  const [locations, setLocations] = React.useState([]);
  const [selectedLocationId, setSelectedLocationId] = React.useState("");
  const [inventoryLocations, setInventoryLocations] = React.useState([]);
  const [inventoryLocationId, setInventoryLocationId] = React.useState("");
  const [editingIndent, setEditingIndent] = React.useState(null);
  const [materials, setMaterials] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [creatingIndent, setCreatingIndent] = React.useState(false);
  const [indentActionBusy, setIndentActionBusy] = React.useState(false);
  const [form, setForm] = React.useState(emptyIndentForm);
  const [actionsIndent, setActionsIndent] = React.useState(null);
  const [selectedIndent, setSelectedIndent] = React.useState(null);
  const [creatingPO, setCreatingPO] = React.useState(false);
  const [poStep, setPoStep] = React.useState(1);
  const [deliveryDetailsOpen, setDeliveryDetailsOpen] = React.useState(false);
  const [deliveryFilterOpen, setDeliveryFilterOpen] = React.useState(false);
  const [deliveryFilters, setDeliveryFilters] = React.useState(EMPTY_DELIVERY_FILTERS);
  const deliveryFiltersActive = hasDeliveryFilters(deliveryFilters);
  // People an indent being edited can be assigned to: the project's Founder and Site Engineers.
  const [indentMembers, setIndentMembers] = React.useState([]);
  const [indentMembersLoading, setIndentMembersLoading] = React.useState(false);
  const [indentMembersError, setIndentMembersError] = React.useState("");

  // Deep link from a material notification (the project page passes the
  // material and location from the link): show Inventory at that location.
  useEffect(() => {
    if (!linkedMaterialId) return;
    setArea("Inventory");
    if (linkedLocationId) setInventoryLocationId(linkedLocationId);
  }, [linkedMaterialId, linkedLocationId]);

  const loadCatalogAndLocations = useCallback(async () => {
    setLoading(true);
    try {
      const locationUrl = projectId
        ? `/inventory/locations?projectId=${encodeURIComponent(projectId)}`
        : "/inventory/locations";
      const [locationResponse, materialResponse] = await Promise.all([
        axios.get(locationUrl),
        axios.get("/inventory/materials")
      ]);
      const projectSites = (locationResponse.data.locations || [])
        .filter((location) => location.type === "project_site");
      const projectLocation = projectSites.find((location) =>
        String(getId(location.projectId)) === String(projectId)
      ) || (!projectId ? projectSites[0] : null);

      if (!projectLocation) {
        throw new Error("No accessible project-site inventory location was found.");
      }

      setLocations(projectSites);
      setInventoryLocations(locationResponse.data.locations || []);
      setInventoryLocationId((current) => current || projectLocation._id);
      setSelectedLocationId((current) =>
        projectSites.some((location) => String(location._id) === String(current))
          ? current
          : projectLocation._id
      );
      setMaterials(materialResponse.data.materials || []);
    } catch (error) {
      showPopup({
        variant: "error",
        title: "Inventory could not be loaded",
        message: error.response?.data?.message || error.message || "Please try again."
      });
    } finally {
      setLoading(false);
    }
  }, [projectId, showPopup]);

  const loadIndents = useCallback(async (locationId = selectedLocationId) => {
    if (!locationId) {
      setIndents([]);
      setIndentsLoading(false);
      return;
    }
    setIndents([]);
    setIndentsLoading(true);
    try {
      const response = await axios.get(
        `/inventory/indents?locationId=${encodeURIComponent(locationId)}`
      );
      setIndents((response.data.indents || []).map(toIndentRow));
    } catch (error) {
      showPopup({
        variant: "error",
        title: "Indents could not be loaded",
        message: error.response?.data?.message || error.message || "Please try again."
      });
    } finally {
      setIndentsLoading(false);
    }
  }, [selectedLocationId, showPopup]);

  useEffect(() => {
    loadCatalogAndLocations();
  }, [loadCatalogAndLocations]);

  useEffect(() => {
    loadIndents();
  }, [loadIndents]);

  useEffect(() => {
    if (!socket) return undefined;
    const handleIndentUpdated = (event) => {
      if (String(event.locationId) !== String(selectedLocationId)) return;
      if (String(event.actorId) !== String(currentUserId) && !APP_NOTIFIED_INDENT_ACTIONS.has(event.action)) {
        showPopup({
          variant: "success",
          title: "Indent updated",
          message: INDENT_EVENT_MESSAGES[event.action] || "A connected team member updated an indent."
        });
      }
      loadIndents(selectedLocationId);
    };
    socket.on("inventory:indent-updated", handleIndentUpdated);
    return () => socket.off("inventory:indent-updated", handleIndentUpdated);
  }, [currentUserId, loadIndents, selectedLocationId, showPopup, socket]);

  const editingProjectId = editingIndent
    ? String(getId(locations.find((location) => String(location._id) === String(selectedLocationId))?.projectId) || projectId || "")
    : "";

  useEffect(() => {
    if (!editingProjectId) return undefined;
    let active = true;
    setIndentMembersLoading(true);
    setIndentMembersError("");
    axios.get(`/projects/${encodeURIComponent(editingProjectId)}`)
      .then(({ data }) => {
        if (!active) return;
        const project = data?.project || {};
        const seen = new Set();
        setIndentMembers([project.contractor, ...(Array.isArray(project.siteEngineers) ? project.siteEngineers : [])]
          .filter((member) => member && typeof member === "object" && member._id)
          .filter((member) => {
            const id = String(member._id);
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          })
          .map((member) => ({ id: String(member._id), name: member.name || member.email || "Team member" })));
      })
      .catch((error) => {
        if (active) setIndentMembersError(error.response?.data?.message || "Project members could not be loaded.");
      })
      .finally(() => { if (active) setIndentMembersLoading(false); });
    return () => { active = false; };
  }, [editingProjectId]);

  // Create Indent from a material detail page: the indent is raised for that project site with the material prefilled.
  const openIndentForMaterial = (location, materialId) => {
    if (location?.type === "project_site") setSelectedLocationId(location._id);
    setEditingIndent(null);
    setForm({ ...emptyIndentForm(), materialId: String(materialId || "") });
    setDialogOpen(true);
  };

  const closeIndentDialog = () => {
    setDialogOpen(false);
    setEditingIndent(null);
  };

  const openIndentEdit = (indent) => {
    const firstItem = indent.items?.[0];
    setForm({
      materialId: String(getId(firstItem?.materialId) || ""),
      quantity: firstItem ? String(firstItem.requestedQuantity) : "",
      expected: indent.requiredDate ? new Date(indent.requiredDate).toISOString().slice(0, 10) : "",
      notes: indent.notes || "",
      assignedTo: String(getId(indent.assignedTo) || "")
    });
    setEditingIndent(indent);
    setDialogOpen(true);
  };

  // Creates an indent, or revises the one being edited (other lines are kept as they are).
  const submitIndent = async () => {
    if (saving) return;
    if (!selectedLocationId || !form.materialId || !Number.isFinite(Number(form.quantity)) || Number(form.quantity) <= 0) {
      showPopup({
        variant: "error",
        title: "Indent details required",
        message: "Choose a project, catalog material, and positive quantity."
      });
      return;
    }

    setSaving(true);
    try {
      if (editingIndent) {
        const [first, ...rest] = editingIndent.items || [];
        const items = [
          { materialId: form.materialId, quantity: Number(form.quantity), remarks: String(getId(first?.materialId)) === form.materialId ? first?.remarks || "" : "" },
          ...rest
            .filter((item) => String(getId(item.materialId)) !== form.materialId)
            .map((item) => ({ materialId: getId(item.materialId), quantity: item.requestedQuantity, remarks: item.remarks || "" }))
        ];
        const previousAssignee = String(getId(editingIndent.assignedTo) || "");
        await axios.patch(`/inventory/indents/${editingIndent._id}`, {
          items,
          requiredDate: form.expected || null,
          notes: form.notes,
          // Only send a new assignee; the server notifies them.
          ...(form.assignedTo && form.assignedTo !== previousAssignee ? { assignedTo: form.assignedTo } : {})
        });
      } else {
        await axios.post("/inventory/indents", {
          locationId: selectedLocationId,
          requiredDate: form.expected || undefined,
          notes: form.notes,
          items: [{ materialId: form.materialId, quantity: Number(form.quantity) }]
        });
      }
      showPopup({
        variant: "success",
        title: editingIndent ? "Indent revised" : "Indent created",
        message: editingIndent ? "A new revision of the indent was saved." : "The material request was submitted."
      });
      setForm(emptyIndentForm());
      closeIndentDialog();
      await loadIndents(selectedLocationId);
    } catch (error) {
      showPopup({
        variant: "error",
        title: editingIndent ? "Indent could not be revised" : "Indent creation failed",
        message: error.response?.data?.message || error.message || "Please try again."
      });
    } finally {
      setSaving(false);
    }
  };

  const runIndentAction = async (indent, action) => {
    if (!indent || indentActionBusy) return false;
    setIndentActionBusy(true);
    try {
      if (action === "close") await axios.patch(`/inventory/indents/${indent._id}/close`);
      else await axios.delete(`/inventory/indents/${indent._id}`);
      showPopup({
        variant: "success",
        title: action === "close" ? "Indent closed" : "Indent deleted",
        message: `${indent.id} was ${action === "close" ? "marked as closed" : "deleted"}.`
      });
      await loadIndents(selectedLocationId);
      return true;
    } catch (error) {
      showPopup({
        variant: "error",
        title: action === "close" ? "Indent could not be closed" : "Indent could not be deleted",
        message: error.response?.data?.message || error.message || "Please try again."
      });
      return false;
    } finally {
      setIndentActionBusy(false);
    }
  };

  const activeMaterials = materials.filter((material) => material.isActive !== false);

  // One unnamed section: no per-item project heading or date line, and each card keyed by its own ID.
  const indentSections = [{
    name: "",
    items: indents.map((item) => ({
      id: item._id,
      title: item.id,
      statuses: item.status ? [{ label: item.status, tone: INDENT_STATUS_TONES[item.status] || "gray", variant: "compact" }] : [],
      details: [
        { label: "Created By", value: item.createdBy, sub: item.createdShort },
        { label: "Expected Delivery", value: item.expected },
        { label: "Material", value: item.material },
      ],
      moreLabel: `More actions for ${item.id}`,
      onMore: () => setActionsIndent(item),
      onClick: () => setSelectedIndent(item),
    })),
  }];

  const handlePurchaseOrderCreated = async () => {
    setSelectedIndent(null);
    setCreatingPO(false);
    setPoStep(1);
    setTab(1);
    await loadIndents(selectedLocationId);
  };

  if (creatingIndent) {
    return <CreateIndentWorkflow
      embedded={embedded}
      locationId={selectedLocationId}
      onBack={() => setCreatingIndent(false)}
      onCreated={async () => {
        setCreatingIndent(false);
        showPopup({ variant: "success", title: "Indent created", message: "The indent was raised for this project site." });
        await loadIndents(selectedLocationId);
      }}
    />;
  }

  if (selectedIndent) {
    if (creatingPO) return <CreatePurchaseOrder embedded={embedded} item={selectedIndent} step={poStep} onStepChange={setPoStep} onCreated={handlePurchaseOrderCreated} onBack={() => { if (poStep === 2) setPoStep(1); else { setCreatingPO(false); setPoStep(1); } }} />;
    return <IndentDetail
      embedded={embedded}
      item={selectedIndent}
      projectName={projectName}
      busy={indentActionBusy}
      onBack={() => setSelectedIndent(null)}
      onCreatePO={() => setCreatingPO(true)}
      onMarkClosed={async () => { if (await runIndentAction(selectedIndent, "close")) setSelectedIndent((item) => item ? { ...item, status: "Closed" } : item); }}
      onDelete={async () => { if (await runIndentAction(selectedIndent, "delete")) setSelectedIndent(null); }}
      onEdit={(indent) => { setSelectedIndent(null); openIndentEdit(indent); }}
      onChanged={() => loadIndents(selectedLocationId)}
    />;
  }

  return (
    <Box sx={{ minHeight: embedded ? 0 : "calc(100vh - var(--dashboard-header-height))", p: embedded ? 0 : "var(--dashboard-surface-margin)", bgcolor: embedded ? "transparent" : "var(--color-dashboard-canvas)" }}>
      <Paper sx={{ ...surfaceSx, minHeight: embedded ? 0 : "calc(100vh - var(--dashboard-header-height) - 2 * var(--dashboard-surface-margin))", p: { xs: 1.25, sm: 2 }, boxSizing: "border-box" }}>
        {!deliveryDetailsOpen && <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap", mb: 1.25 }}>
          <ToggleButtonGroup exclusive value={area} onChange={(_e, value) => value && setArea(value)} aria-label="Material section" sx={{ width: { xs: "100%", sm: "auto" }, p: 0.5, bgcolor: "var(--gray-100)", borderRadius: "var(--input-border-radius)", "& .MuiToggleButton-root": { flex: { xs: 1, sm: "initial" }, border: 0, borderRadius: "var(--input-border-radius) !important", px: { xs: 2, sm: 5 }, py: 0.75, color: "var(--color-dashboard-muted-text)", fontWeight: "var(--font-weight-semibold)", textTransform: "none" }, "& .Mui-selected": { bgcolor: "var(--palette-background-paper) !important", color: "var(--color-organization-profile-text) !important", boxShadow: "var(--palette-base-shadow)" } }}>
            <ToggleButton value="Procurement">Procurement</ToggleButton><ToggleButton value="Inventory">Inventory</ToggleButton>
          </ToggleButtonGroup>
        </Box>}

        {area === "Procurement" ? <>
          {!deliveryDetailsOpen && <Box sx={{ display: "flex", alignItems: "center", gap: 1, borderBottom: "1px solid var(--color-dashboard-border)", mb: 1.5 }}>
            <Tabs variant="scrollable" scrollButtons={false} value={tab} onChange={(_e, value) => setTab(value)} aria-label="Procurement sections" sx={{ flex: 1, minWidth: 0, minHeight: 44, "& .MuiTab-root": { minHeight: 44, minWidth: 72, px: 2, textTransform: "none", fontWeight: "var(--font-weight-semibold)", color: "var(--color-dashboard-muted-text)" }, "& .Mui-selected": { color: "var(--palette-primary-main) !important" }, "& .MuiTabs-indicator": { height: 3, borderRadius: "var(--dashboard-button-radius) var(--dashboard-button-radius) 0 0", bgcolor: "var(--palette-primary-main)" } }}>
              <Tab label="Indent" /><Tab label="Deliveries" /><Tab label="Site GRN" />
            </Tabs>
            {tab === 1 && <RoundIconButton icon="filter" className={`deliveries-filter-button${deliveryFiltersActive ? " deliveries-filter-button--active" : ""}`} aria-label={deliveryFiltersActive ? "Filter deliveries (filters applied)" : "Filter deliveries"} aria-haspopup="dialog" onClick={() => setDeliveryFilterOpen(true)} />}
          </Box>}
          {tab === 0 ? <><Box sx={{ display: "grid", gap: 1 }}>
            {indentsLoading && Array.from({ length: 4 }, (_, index) => <IndentRowSkeleton key={`indent-skeleton-${index}`} />)}
            {!indentsLoading && <ListItemCardList sections={indentSections} />}
            {!indentsLoading && indents.length === 0 && <Paper sx={{ ...surfaceSx, p: 4, textAlign: "center", color: "var(--color-dashboard-muted-text)" }}>No indents found for this project.</Paper>}
          </Box>
          <BottomActionBar aria-label="Indent actions" floatingOnPhone>
            <Button variant="contained" size="compact" startIcon={<AddIcon />} onClick={() => setCreatingIndent(true)} disabled={loading || !selectedLocationId}>Create Indent</Button>
          </BottomActionBar></> : tab === 1 ? <InventoryDeliveries locationId={selectedLocationId} locationsLoading={loading} filters={deliveryFilters} onDetailOpenChange={setDeliveryDetailsOpen} /> : <SiteGrnPanel locationId={selectedLocationId} onDetailOpenChange={setDeliveryDetailsOpen} />}
        </> : <InventoryList
          embedded={embedded}
          locations={inventoryLocations}
          selectedLocationId={inventoryLocationId}
          onLocationChange={setInventoryLocationId}
          locationsLoading={loading}
          onDetailOpenChange={setDeliveryDetailsOpen}
          onCreateIndent={openIndentForMaterial}
          linkedMaterialId={linkedMaterialId}
          linkedOpenActions={linkedOpenActions}
          onLinkedMaterialHandled={onLinkedMaterialHandled}
        />}
      </Paper>
      <DeliveryFilterModal
        open={deliveryFilterOpen}
        filters={deliveryFilters}
        onClose={() => setDeliveryFilterOpen(false)}
        onApply={(filters) => { setDeliveryFilters(filters); setDeliveryFilterOpen(false); }}
      />
      <IndentActionsModal
        open={Boolean(actionsIndent)}
        indent={actionsIndent}
        busy={indentActionBusy}
        onClose={() => setActionsIndent(null)}
        onMarkClosed={async () => { if (await runIndentAction(actionsIndent, "close")) setActionsIndent(null); }}
        onEdit={() => { if (!actionsIndent) return; openIndentEdit(actionsIndent); setActionsIndent(null); }}
        onDelete={async () => { if (await runIndentAction(actionsIndent, "delete")) setActionsIndent(null); }}
      />
      <Dialog
        open={dialogOpen}
        onClose={closeIndentDialog}
        size="xs"
        title={editingIndent ? `Edit ${editingIndent.id}` : "Create a material indent"}
        closeLabel="Close indent dialog"
        actions={<>
          <Button variant="outlined" onClick={closeIndentDialog}>Cancel</Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={submitIndent} disabled={saving || loading || !selectedLocationId} state={saving ? "running" : undefined}>{editingIndent ? "Save revision" : "Create Indent"}</Button>
        </>}
      >
        {/* One material per indent, picked from the catalog. New materials are added from Inventory. */}
        {activeMaterials.length === 0 ? (
          <p className="material-indent-dialog__hint">No catalog materials yet. Add the material from Inventory first.</p>
        ) : (
          <Input
            select
            required
            size="free"
            label="Material"
            value={form.materialId}
            onChange={(event) => setForm((current) => ({ ...current, materialId: event.target.value }))}
          >
            <option value="" disabled>Select material</option>
            {activeMaterials.map((material) => (
              <option key={material._id} value={material._id}>{material.name} ({material.unit})</option>
            ))}
          </Input>
        )}
        <Input
          size="free"
          type="number"
          label="Quantity"
          min={0.01}
          step="any"
          value={form.quantity}
          onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))}
        />
        <Input
          size="free"
          type="date"
          label="Expected Delivery"
          value={form.expected}
          onChange={(event) => setForm((current) => ({ ...current, expected: event.target.value }))}
        />
        <Input
          size="free"
          type="textarea"
          rows={2}
          label="Notes"
          value={form.notes}
          onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
        />
        {editingIndent && (
          // An indent always has someone assigned, so "removing" a Site Engineer means picking someone else.
          <div className="material-indent-dialog__field">
            <Input
              select
              required
              size="free"
              label="Assigned to"
              value={indentMembers.some((member) => member.id === form.assignedTo) ? form.assignedTo : ""}
              onChange={(event) => setForm((current) => ({ ...current, assignedTo: event.target.value }))}
              disabled={indentMembersLoading || Boolean(indentMembersError) || !indentMembers.length}
              validationState={indentMembersError ? "error" : undefined}
              validationMessage={indentMembersError || undefined}
              aria-describedby={indentMembersError ? undefined : "material-indent-assignee-hint"}
            >
              <option value="" disabled>Select a person</option>
              {indentMembers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </Input>
            {!indentMembersError && (
              <p id="material-indent-assignee-hint" className="material-indent-dialog__hint">
                {indentMembersLoading
                  ? "Loading the project team…"
                  : !indentMembers.some((member) => member.id === String(getId(editingIndent.assignedTo) || ""))
                    ? `Currently ${editingIndent.assignedTo?.name || "someone no longer on this project"}. Pick who takes over.`
                    : "The new person is notified."}
              </p>
            )}
          </div>
        )}
      </Dialog>
    </Box>
  );
}

function IndentDetail({ embedded = false, item, projectName, busy, onBack, onCreatePO, onMarkClosed, onDelete, onEdit, onChanged }) {
  const { showPopup } = usePopup();
  const [actionsOpen, setActionsOpen] = React.useState(false);
  const [detail, setDetail] = React.useState(null);
  const [detailLoading, setDetailLoading] = React.useState(true);
  const [detailError, setDetailError] = React.useState("");
  const [reloadKey, setReloadKey] = React.useState(0);
  const [fulfillOpen, setFulfillOpen] = React.useState(false);
  const [fulfillSource, setFulfillSource] = React.useState("");
  const [fulfillStep, setFulfillStep] = React.useState(1);
  const [availability, setAvailability] = React.useState([]);
  const [availabilityLoading, setAvailabilityLoading] = React.useState(false);
  const [sourceLocationId, setSourceLocationId] = React.useState("");
  const [requesting, setRequesting] = React.useState(false);
  const [issueMaterialsOpen, setIssueMaterialsOpen] = React.useState(false);
  const [issueStep, setIssueStep] = React.useState(1);
  const [issueSearch, setIssueSearch] = React.useState("");
  const [issueSelected, setIssueSelected] = React.useState([]);
  const [issueQuantities, setIssueQuantities] = React.useState({});
  const [issueCheckedBy, setIssueCheckedBy] = React.useState("");
  const [issueRemarks, setIssueRemarks] = React.useState("");

  React.useEffect(() => {
    let active = true;
    setDetailLoading(true);
    setDetailError("");
    axios.get(`/inventory/indents/${item._id}`)
      .then(({ data }) => { if (active) setDetail(data); })
      .catch((error) => { if (active) setDetailError(error.response?.data?.message || error.message || "The indent could not be loaded."); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [item._id, reloadKey]);

  const indent = detail?.indent ? toIndentRow(detail.indent) : item;
  const closed = indent.status !== "Open";
  const lines = indent.items || [];
  const remainingLines = lines.filter((line) => line.requestedQuantity - (line.allocatedQuantity || 0) - (line.deliveredQuantity || 0) > 0);
  const canFulfil = !closed && remainingLines.length > 0;
  const remarks = indent.notes;
  const attachments = detail?.indent?.attachments || [];

  const openFulfil = () => {
    setFulfillSource("");
    setFulfillStep(1);
    setSourceLocationId("");
    setFulfillOpen(true);
  };

  const loadAvailability = async () => {
    setFulfillStep(2);
    setSourceLocationId("");
    setAvailabilityLoading(true);
    setAvailability([]);
    try {
      const materialIds = remainingLines.map((line) => getId(line.materialId)).join(",");
      const { data } = await axios.get(`/inventory/availability?materialIds=${encodeURIComponent(materialIds)}&type=${fulfillSource === "warehouse" ? "warehouse" : "project_site"}&excludeLocationId=${encodeURIComponent(getId(indent.locationId))}`);
      setAvailability(data.availability || []);
    } catch (error) {
      showPopup({ variant: "error", title: "Stock could not be checked", message: error.response?.data?.message || error.message || "Please try again." });
      setFulfillStep(1);
    } finally {
      setAvailabilityLoading(false);
    }
  };

  const requestTransfer = async (items, notes = "") => {
    if (!sourceLocationId || requesting) return;
    setRequesting(true);
    try {
      await axios.patch(`/inventory/indents/${item._id}/fulfillment`, {
        method: "transfer",
        sourceLocationId,
        notes,
        items: items.map((line) => ({ materialId: line.materialId, quantity: Number(line.quantity) }))
      });
      showPopup({ variant: "success", title: "Transfer requested", message: "The source location has been asked to send the remaining quantities." });
      setFulfillOpen(false);
      setIssueMaterialsOpen(false);
      setReloadKey((key) => key + 1);
      onChanged?.();
    } catch (error) {
      showPopup({ variant: "error", title: "Transfer could not be requested", message: error.response?.data?.message || error.message || "Please try again." });
    } finally {
      setRequesting(false);
    }
  };

  const materialQuantity = (location, line) =>
    location?.materials?.find((entry) => String(entry.materialId) === String(getId(line.materialId)))?.availableQuantity || 0;

  const selectedSource = availability.find((entry) => String(entry.location._id) === String(sourceLocationId));
  const sourceEligibleLines = remainingLines.filter((line) => Number(materialQuantity(selectedSource, line)) > 0);
  if (issueMaterialsOpen) {
    return <IssueMaterialToSite
      embedded={embedded}
      lines={remainingLines}
      source={selectedSource}
      destination={indent.locationId}
      materialQuantity={materialQuantity}
      search={issueSearch}
      onSearchChange={setIssueSearch}
      step={issueStep}
      selected={issueSelected}
      quantities={issueQuantities}
      checkedBy={issueCheckedBy}
      onCheckedByChange={setIssueCheckedBy}
      remarks={issueRemarks}
      onRemarksChange={setIssueRemarks}
      checkedByOptions={[
        detail?.indent?.assignedTo?._id && { id: String(detail.indent.assignedTo._id), name: detail.indent.assignedTo.name || "Assigned person" },
        detail?.indent?.requestedBy?._id && { id: String(detail.indent.requestedBy._id), name: detail.indent.requestedBy.name || "Requester" }
      ].filter(Boolean)}
      busy={requesting}
      onBack={() => {
        if (issueStep === 2) setIssueStep(1);
        else { setIssueMaterialsOpen(false); setFulfillStep(2); setFulfillOpen(true); }
      }}
      onToggle={(key) => setIssueSelected((current) => current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key])}
      onQuantityChange={(key, value) => setIssueQuantities((current) => ({ ...current, [key]: value }))}
      onContinue={() => setIssueStep(2)}
      onRequest={(items, notes) => requestTransfer(items, notes)}
    />;
  }

  return (
    <Box sx={{ minHeight: embedded ? 0 : "calc(100vh - var(--dashboard-header-height))", p: embedded ? 0 : "var(--dashboard-surface-margin)", bgcolor: embedded ? "transparent" : "var(--color-dashboard-canvas)" }}>
      <Paper sx={{ ...surfaceSx, minHeight: embedded ? 0 : "calc(100vh - var(--dashboard-header-height) - 2 * var(--dashboard-surface-margin))", p: { xs: 1.25, sm: 2 }, boxSizing: "border-box", display: "grid", alignContent: "start", gap: "var(--dashboard-gap)" }}>
        <Box sx={{ minHeight: 48, display: "flex", alignItems: "center", gap: 1.5, px: 1.5, borderRadius: "var(--dashboard-container-radius)", bgcolor: "var(--color-detail-header-surface)", color: "var(--color-organization-profile-text)" }}>
          <RoundIconButton icon="arrow-back" aria-label="Back to indents" onClick={onBack} />
          <Typography sx={{ color: "inherit", fontSize: "var(--font-body-font-size)", fontWeight: "var(--font-weight-bold)" }}>{indent.id}</Typography>
          <Status label={indent.status} />
          <Box sx={{ flex: 1 }} />
          <RoundIconButton icon="more-vert" aria-label={`More actions for ${indent.id}`} aria-haspopup="dialog" onClick={() => setActionsOpen(true)} />
        </Box>

        {detailError && <Alert severity="error">{detailError}</Alert>}

        <Box sx={{ display: "flex", gap: 1, px: 0.5, flexWrap: "wrap" }}>
          <Status label={indent.fulfilment} />
          <Status label={indent.delivery} />
          {(detail?.indent?.tags || indent.tags || []).includes("ordered") && <Status label="Ordered" />}
          {(detail?.indent?.tags || indent.tags || []).includes("transfer_requested") && <Status label="Transfer Requested" />}
        </Box>

        <DetailSection title="Info">
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, minmax(0, 1fr))" }, gap: 2 }}>
            <DetailValue label="Project Name" value={projectName || indent.locationId?.name || "—"} />
            <DetailValue label="Expected Delivery" value={indent.expected} />
            <DetailValue label="Created By" value={indent.createdBy} sub={indent.created} />
            <DetailValue label="Assigned to" value={detailLoading ? <Skeleton width="60%" /> : detail?.indent?.assignedTo?.name || "—"} />
          </Box>
        </DetailSection>

        <DetailSection flush title="Requested Items" meta={`${lines.length} ${lines.length === 1 ? "Item" : "Items"}`}>
          {lines.map((line) => (
            <Box key={String(getId(line.materialId))} sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr) minmax(0, 1fr) auto", lg: "minmax(180px, 1.2fr) minmax(175px, 1.2fr) repeat(2, minmax(120px, 1fr)) auto" }, alignItems: "center", gap: 1.5, p: 1.5, borderTop: "1px solid var(--color-dashboard-border)" }}>
              <Box sx={{ display: "flex", gridColumn: { xs: "1 / 3", lg: "auto" }, alignItems: "center", gap: 1.5 }}>
                <Avatar variant="rounded" sx={{ width: 52, height: 52, bgcolor: "var(--color-organization-profile-avatar-surface)", color: "var(--palette-primary-main)" }}><Icon variant="universal-material" size="lg" gradient="primary" /></Avatar>
                <Box><Typography sx={{ fontSize: DETAIL_VALUE_SIZE, fontWeight: "var(--font-weight-bold)" }}>{line.materialName}</Typography><Typography sx={{ color: "var(--color-dashboard-muted-text)", fontSize: DETAIL_LABEL_SIZE }}>UOM: {line.unit}</Typography>{line.remarks && <Typography sx={{ color: "var(--color-dashboard-muted-text)", fontSize: DETAIL_LABEL_SIZE }}>{line.remarks}</Typography>}</Box>
              </Box>
              <Box sx={{ display: "flex", gridColumn: { xs: "1 / -1", lg: "auto" }, alignItems: "center", gap: 0.75, flexWrap: "nowrap", whiteSpace: "nowrap" }}><Status label={FULFILMENT_LABELS[line.fulfilmentStatus] || "Not Fulfilled"} /><Status label={DELIVERY_LABELS[line.deliveryStatus] || "Not Delivered"} /></Box>
              <DetailValue label="Approved Fulfilled Qty" value={`${line.approvedQuantity || 0} ${line.unit}`} />
              <DetailValue label="Delivered Qty" value={`${line.deliveredQuantity || 0} ${line.unit}`} />
              {/* Phones: requested qty sits at the item's top right. */}
              <Box sx={{ gridColumn: { xs: 3, lg: "auto" }, gridRow: { xs: 1, lg: "auto" }, alignSelf: { xs: "start", lg: "center" }, justifySelf: "end" }}><Status label={`${line.requestedQuantity} ${line.unit}`} quantity /></Box>
            </Box>
          ))}
        </DetailSection>

        <DetailSection title="Remarks and Attachments">
          <Box sx={{ borderRadius: "var(--input-border-radius)", bgcolor: "var(--color-dashboard-canvas)", p: 1.25 }}><Typography sx={{ fontSize: DETAIL_LABEL_SIZE, color: "var(--color-dashboard-muted-text)" }}>Remark</Typography><Typography sx={{ fontSize: DETAIL_VALUE_SIZE, fontWeight: "var(--font-weight-semibold)" }}>{remarks || "—"}</Typography></Box>
          {attachments.map((attachment) => (
            <Typography key={attachment._id} component={attachment.url ? "a" : "span"} href={attachment.url || undefined} target="_blank" rel="noopener noreferrer" sx={{ color: "var(--palette-primary-main)", fontSize: "var(--font-caption-font-size)" }}>{attachment.name || "Attachment"}</Typography>
          ))}
        </DetailSection>

        <BottomActionBar aria-label="Indent actions">
          <Button variant="outlined" size="compact" onClick={openFulfil} disabled={!canFulfil || detailLoading}>Fulfill From Stock</Button>
          <Button variant="contained" size="compact" onClick={onCreatePO} disabled={!canFulfil || detailLoading}>Create PO</Button>
        </BottomActionBar>
      </Paper>
      <IndentActionsModal
        open={actionsOpen}
        indent={indent}
        busy={busy}
        onClose={() => setActionsOpen(false)}
        onMarkClosed={async () => { await onMarkClosed(); setActionsOpen(false); setReloadKey((key) => key + 1); }}
        onEdit={() => onEdit(detail?.indent ? toIndentRow(detail.indent) : item)}
        onDelete={onDelete}
      />
      <Dialog
        open={fulfillOpen}
        onClose={() => !requesting && setFulfillOpen(false)}
        size="xs"
        className="fulfill-source-dialog"
        title="Fulfill From Stock"
        subtitle={fulfillStep === 1 ? "Choose where the requested material should be fulfilled from." : "Pick the location to request the remaining quantities from."}
        closeLabel="Close fulfill from stock"
        closeDisabled={requesting}
        actions={<>
          <Button variant="outlined" onClick={() => (fulfillStep === 2 ? setFulfillStep(1) : setFulfillOpen(false))} disabled={requesting}>{fulfillStep === 2 ? "Back" : "Cancel"}</Button>
          {fulfillStep === 1
            ? <Button variant="contained" disabled={!fulfillSource} onClick={loadAvailability}>Continue</Button>
            : <Button variant="contained" disabled={!sourceLocationId || !sourceEligibleLines.length || requesting} onClick={() => {
              const eligible = sourceEligibleLines;
              if (fulfillSource === "warehouse") {
                requestTransfer(eligible.map((line) => ({
                  materialId: getId(line.materialId),
                  quantity: Math.min(
                    Number(line.requestedQuantity || 0) - Number(line.allocatedQuantity || 0) - Number(line.deliveredQuantity || 0),
                    Number(materialQuantity(selectedSource, line))
                  )
                })));
                return;
              }
              setIssueSelected(eligible.map((line) => String(getId(line.materialId))));
              setIssueQuantities(Object.fromEntries(eligible.map((line) => {
                const remaining = Number(line.requestedQuantity || 0) - Number(line.allocatedQuantity || 0) - Number(line.deliveredQuantity || 0);
                return [String(getId(line.materialId)), String(Math.min(remaining, Number(materialQuantity(selectedSource, line))))];
              })));
              setIssueSearch("");
              setIssueStep(1);
              setFulfillOpen(false);
              setIssueMaterialsOpen(true);
            }}>{fulfillSource === "site" ? "Continue" : "Request"}</Button>}
        </>}
      >
        {fulfillStep === 1 ? (
          <div className="fulfill-source-options" role="radiogroup" aria-label="Fulfill from">
            <FulfillSourceOption name="fulfill-source" value="site" selected={fulfillSource === "site"} onSelect={setFulfillSource} icon="package" title="Request from another Site" description="Ask another site to deliver from their available stock" />
            <FulfillSourceOption name="fulfill-source" value="warehouse" selected={fulfillSource === "warehouse"} onSelect={setFulfillSource} icon="store" title="Request to Warehouse" description="Ask the warehouse to deliver from available stock" />
          </div>
        ) : availabilityLoading ? Array.from({ length: 2 }, (_, index) => <Skeleton key={index} variant="rounded" height="3.5rem" />) : availability.length === 0 ? (
          <Alert severity="info">No {fulfillSource === "warehouse" ? "warehouses" : "other project sites"} are available.</Alert>
        ) : (
          <div className="fulfill-source-options" role="radiogroup" aria-label="Source location">
            {availability.map((entry) => (
              <FulfillSourceOption
                key={entry.location._id}
                name="fulfill-location"
                value={entry.location._id}
                selected={sourceLocationId === entry.location._id}
                disabled={requesting}
                onSelect={setSourceLocationId}
                icon={fulfillSource === "warehouse" ? "store" : "package"}
                title={entry.location.name}
                description={remainingLines.map((line) => `${line.materialName}: ${materialQuantity(entry, line)} ${line.unit} in stock`).join(" · ")}
              />
            ))}
          </div>
        )}
      </Dialog>
    </Box>
  );
}

const DETAIL_LABEL_SIZE = { xs: "var(--font-detail-label-mobile-font-size)", md: "var(--font-caption-font-size)" };
const DETAIL_VALUE_SIZE = { xs: "var(--font-detail-value-mobile-font-size)", md: "var(--font-body-font-size)" };

function IssueMaterialToSite({ embedded, lines, source, destination, materialQuantity, search, onSearchChange, step, selected, quantities, checkedBy, onCheckedByChange, remarks, onRemarksChange, checkedByOptions, busy, onBack, onToggle, onQuantityChange, onContinue, onRequest }) {
  const getKey = (line) => String(getId(line.materialId));
  const getName = (line) => line.materialName || line.materialId?.name || "Material";
  const getUnit = (line) => line.unit || line.materialId?.unit || "";
  const getRemaining = (line) => Math.max(0, Number(line.requestedQuantity || 0) - Number(line.allocatedQuantity || 0) - Number(line.deliveredQuantity || 0));
  const getStock = (line) => Number(materialQuantity(source, line) || 0);
  const getMax = (line) => Math.min(getRemaining(line), getStock(line));
  const formatQty = (value, line) => `${value.toLocaleString("en-IN")} ${getUnit(line)}`.trim();
  const sourceName = source?.location?.name || "the sending site";
  const destinationName = destination?.name || "the receiving site";
  const getQuantityError = (line) => {
    const quantity = Number(quantities[getKey(line)]);
    if (!(quantity > 0)) return "Enter a quantity";
    if (quantity <= getMax(line)) return "";
    return getStock(line) < getRemaining(line)
      ? `Only ${formatQty(getStock(line), line)} in stock at ${sourceName}`
      : `Only ${formatQty(getRemaining(line), line)} still needed`;
  };
  // Steps by 1 and stays between 0 and the most that can be requested.
  const stepQuantity = (line, change) => {
    const next = Number(((Number(quantities[getKey(line)]) || 0) + change).toFixed(3));
    onQuantityChange(getKey(line), String(Math.min(getMax(line), Math.max(0, next))));
  };
  const term = search.trim().toLowerCase();
  const visibleLines = lines.filter((line) => !term || `${getName(line)} ${line.materialId?.brand || ""} ${line.materialId?.itemCode || ""}`.toLowerCase().includes(term));
  const selectedLines = lines.filter((line) => selected.includes(getKey(line)));
  const canContinue = selectedLines.length > 0 && selectedLines.every((line) => !getQuantityError(line));

  return <Box className={`issue-material-flow${embedded ? " issue-material-flow--embedded" : ""}`}>
    <div className={`issue-material-flow__panel${step === 2 ? " issue-material-flow__panel--quantity" : ""}`}>
      <FormStepHeader
        card={step === 1}
        className="issue-material-flow__header"
        step={`step ${step} of 2`}
        title={step === 1 ? "Issue material to other site" : "Add Quantity"}
        backLabel={step === 1 ? "Back to source site selection" : "Back to material selection"}
        backDisabled={busy}
        onBack={onBack}
      />

      {step === 1 ? <>
        <div className="issue-material-flow__toolbar">
          <Input size="free" type="search" icon="search" aria-label="Search materials" placeholder="Search materials..." value={search} onChange={(event) => onSearchChange(event.target.value)} />
        </div>
        <ul className="issue-material-flow__list" aria-label="Materials available to issue">
          {visibleLines.map((line) => {
            const key = getKey(line);
            const checked = selected.includes(key);
            const unit = getUnit(line);
            const material = line.materialId && typeof line.materialId === "object" ? line.materialId : {};
            return <li key={key}>
              <label className={`issue-material-flow__row${checked ? " is-selected" : ""}`}>
                <input className="issue-material-flow__check" type="checkbox" checked={checked} disabled={busy || getStock(line) <= 0} onChange={() => onToggle(key)} />
                <span className="issue-material-flow__material">
                  <span className="issue-material-flow__avatar"><Icon variant="universal-material" size="md" gradient="primary" /></span>
                  <span><strong>{getName(line)}</strong><small>{material.brand || material.category || "Material"}</small></span>
                </span>
                <span className="issue-material-flow__cell"><small>Item code: {material.itemCode || "—"}</small><small>UOM: {unit || "—"}</small></span>
                <span className="issue-material-flow__cell"><small>Still needed</small><strong>{getRemaining(line).toLocaleString("en-IN")} {unit}</strong></span>
                <span className="issue-material-flow__cell"><small>In Stock</small><strong>{getStock(line).toLocaleString("en-IN")} {unit}</strong></span>
              </label>
            </li>;
          })}
          {!visibleLines.length && <li className="issue-material-flow__empty">No materials match your search.</li>}
        </ul>
      </> : <>
        <section className="issue-material-flow__quantities" aria-label="Materials to request">
          {selectedLines.map((line) => {
            const key = getKey(line);
            const inputId = `issue-quantity-${key}`;
            const material = line.materialId && typeof line.materialId === "object" ? line.materialId : {};
            const quantity = Number(quantities[key]) || 0;
            const error = getQuantityError(line);
            const left = Number((getRemaining(line) - quantity).toFixed(3));
            return <div className="issue-material-flow__quantity" key={key}>
              <div className="issue-material-flow__quantity-material">
                <span className="issue-material-flow__avatar"><Icon variant="universal-material" size="md" gradient="primary" /></span>
                <div className="issue-material-flow__quantity-copy">
                  <strong>{getName(line)}</strong>
                  {(material.brand || material.category) && <small>{material.brand || material.category}</small>}
                </div>
              </div>
              <div className="issue-material-flow__quantity-stock"><small>Still needed</small><strong>{formatQty(getRemaining(line), line)}</strong></div>
              <div className="issue-material-flow__quantity-stock"><small>In stock at {sourceName}</small><strong>{formatQty(getStock(line), line)}</strong></div>
              <div className="issue-material-flow__quantity-field">
                <label htmlFor={inputId}>Quantity to request</label>
                <div className="issue-material-flow__stepper">
                  <Button variant="neutral" iconOnly aria-label={`Reduce quantity of ${getName(line)}`} disabled={busy || quantity <= 0} onClick={() => stepQuantity(line, -1)}><RemoveIcon fontSize="small" /></Button>
                  <Input size="free" id={inputId} required type="number" min="0.01" step="any" max={getMax(line)} aria-label={`Quantity of ${getName(line)} to request in ${getUnit(line)}`} suffix={getUnit(line)} value={quantities[key] || ""} disabled={busy} validationState={error ? "error" : undefined} validationMessage={error || undefined} onChange={(event) => onQuantityChange(key, event.target.value)} />
                  <Button variant="neutral" iconOnly aria-label={`Increase quantity of ${getName(line)}`} disabled={busy || quantity >= getMax(line)} onClick={() => stepQuantity(line, 1)}><AddIcon fontSize="small" /></Button>
                </div>
                <div className="issue-material-flow__quantity-hint">
                  <small>{!error && (left > 0 ? `${formatQty(left, line)} will still be needed` : "Covers the full need")}</small>
                  <Button variant="outlined" border={false} size="small" className="issue-material-flow__max" aria-label={`Use the maximum quantity of ${getName(line)}`} disabled={busy || quantity === getMax(line)} onClick={() => onQuantityChange(key, String(getMax(line)))}>Use max</Button>
                </div>
              </div>
              <Button className="issue-material-flow__remove" variant="outlined" border={false} iconOnly aria-label={`Remove ${getName(line)}`} disabled={busy} onClick={() => onToggle(key)}><DeleteOutlineRoundedIcon /></Button>
            </div>;
          })}
          {!selectedLines.length && <p className="issue-material-flow__empty">No material selected. Go back to choose one.</p>}
        </section>
        <section className="issue-material-flow__details" aria-label="Request details">
          <Input size="free" label="From" className="issue-material-flow__read-only" value={sourceName} readOnly />
          <Input size="free" label="To" className="issue-material-flow__read-only" value={destinationName} readOnly />
          <Input select size="free" label="Checked by (optional)" value={checkedBy} onChange={(event) => onCheckedByChange(event.target.value)} disabled={busy}>
            <option value="">Select person</option>
            {checkedByOptions.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </Input>
          <Input size="free" type="textarea" label="Remarks (optional)" placeholder={`Anything ${sourceName} should know`} value={remarks} disabled={busy} onChange={(event) => onRemarksChange(event.target.value)} />
        </section>
      </>}

      <BottomActionBar className="issue-material-flow__actions" aria-label="Issue material actions">
        {step === 1
          ? <strong>{selected.length} selected</strong>
          : <strong>{selectedLines.length} {selectedLines.length === 1 ? "material" : "materials"}<span className="issue-material-flow__route"> from {sourceName} to {destinationName}</span></strong>}
        {step === 1
          ? <Button variant="contained" disabled={!selected.length || busy} onClick={onContinue}>Continue</Button>
          : <Button className="issue-material-flow__next" variant="contained" disabled={!canContinue || busy} state={busy ? "running" : undefined} onClick={() => onRequest(
            selectedLines.map((line) => ({ materialId: getId(line.materialId), quantity: quantities[getKey(line)] })),
            [checkedBy && `Checked by: ${checkedByOptions.find((person) => person.id === checkedBy)?.name || checkedBy}`, remarks.trim()].filter(Boolean).join("\n")
          )}>Send Request</Button>}
      </BottomActionBar>
    </div>
  </Box>;
}

function DetailValue({ label, value, sub }) {
  return <Box sx={{ minWidth: 0 }}><Typography sx={{ fontSize: DETAIL_LABEL_SIZE, color: "var(--color-dashboard-muted-text)", mb: 0.4 }}>{label}</Typography><Typography sx={{ fontSize: DETAIL_VALUE_SIZE, fontWeight: "var(--font-weight-semibold)", overflowWrap: "anywhere" }}>{value}</Typography>{sub && <Typography sx={{ fontSize: DETAIL_LABEL_SIZE, color: "var(--color-dashboard-muted-text)" }}>{sub}</Typography>}</Box>;
}

function IndentRowSkeleton() {
  return <Paper aria-hidden="true" sx={{ ...surfaceSx, display: "grid", gridTemplateColumns: { xs: "1fr auto", md: "minmax(190px, 1.35fr) repeat(3, minmax(125px, .8fr)) auto" }, alignItems: "center", gap: { xs: 1.25, md: 2 }, px: { xs: 1.25, sm: 1.75 }, py: 1.25 }}>
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
      <Avatar variant="rounded" sx={{ width: 40, height: 40, flexShrink: 0, bgcolor: "var(--color-organization-profile-avatar-surface)", color: "var(--palette-primary-main)" }}><Icon variant="universal-material" size="lg" gradient="primary" /></Avatar>
      <Box sx={{ flex: 1 }}><Skeleton width="45%" /><Box sx={{ display: "flex", gap: 0.7, mt: 0.35 }}><Skeleton variant="rounded" width="3.25rem" height="1.125rem" /><Skeleton variant="rounded" width="4.75rem" height="1.125rem" /></Box></Box>
    </Box>
    <IndentInfoSkeleton label="Created By" lines={2} />
    <IndentInfoSkeleton label="Expected Delivery" />
    <IndentInfoSkeleton label="Material" />
    <Box sx={{ justifySelf: "end", border: "var(--list-item-card-border-width) solid var(--color-list-item-card-more-border)", borderRadius: "var(--list-item-card-more-radius)", width: "var(--list-item-card-more-size)", height: "var(--list-item-card-more-size)", display: "grid", placeItems: "center", bgcolor: "var(--color-list-item-card-surface)", color: "var(--color-organization-profile-text)" }}><Icon variant="more-horiz" size="lg" gradient={null} /></Box>
  </Paper>;
}

function IndentInfoSkeleton({ label, lines = 1 }) {
  return <Box sx={{ display: { xs: "none", md: "block" }, minWidth: 0, borderLeft: "1px solid var(--color-dashboard-border)", pl: 2 }}>
    <Typography sx={{ fontSize: "var(--font-caption-font-size)", color: "var(--color-dashboard-muted-text)", mb: 0.5 }}>{label}</Typography>
    <Skeleton width="72%" />
    {lines > 1 && <Skeleton width="48%" />}
  </Box>;
}

function Info({ label, value, sub }) {
  return <Box sx={{ display: { xs: "none", md: "block" }, minWidth: 0, borderLeft: "1px solid var(--color-dashboard-muted-text)", pl: 2 }}><Typography sx={{ fontSize: "var(--font-caption-font-size)", color: "var(--color-dashboard-muted-text)", mb: 0.5 }}>{label}</Typography><Typography sx={{ fontSize: "var(--font-body-font-size)", fontWeight: "var(--font-weight-semibold)", overflowWrap: "anywhere" }}>{value}</Typography>{sub && <Typography sx={{ fontSize: "var(--font-caption-font-size)", color: "var(--color-dashboard-muted-text)" }}>{sub}</Typography>}</Box>;
}

function Status({ label, quantity = false }) {
  if (!label) return null;
  const tone = quantity ? "orange" : INDENT_STATUS_TONES[label] || INDENT_PROGRESS_TONES[label] || "gray";
  return <StatusChips variant="compact" tone={tone} label={label} />;
}
