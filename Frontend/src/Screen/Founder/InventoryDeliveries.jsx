import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Alert } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AttachFileOutlinedIcon from "@mui/icons-material/AttachFileOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Button from "../../Components/atoms/Button/Button";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import { ListItemCardList } from "../../Components/atoms/ListItemCard/ListItemCard";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import usePopup from "../../contexts/usePopup";
import axios from "../../utils/axiosInstance";
import { sharePurchaseOrderPdf } from "../../utils/purchaseOrderPdf";
import { selectOrganizationName } from "../../redux/slices/authSlice";
import IndentActionsModal from "./IndentActionsModal";
import "./InventoryDeliveries.css";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";

const idOf = (value) => (value && typeof value === "object" ? value._id : value);
const roundQuantity = (value) => Math.round(Number(value || 0) * 1e6) / 1e6;
const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const formatDate = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value))
  : "—";
const formatDateTime = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(value))
  : "—";

const PO_STATUS = {
  draft: { label: "Draft", tone: "gray" },
  open: { label: "Open", tone: "green" },
  cancelled: { label: "Cancelled", tone: "red" }
};
const DELIVERY_STATUS = {
  not_delivered: { label: "Not delivered", tone: "blue" },
  partially_delivered: { label: "Partially delivered", tone: "orange" },
  delivered: { label: "Delivered", tone: "green" }
};
const INDENT_DELIVERY_LABELS = {
  not_delivered: "Not delivered",
  partially_delivered: "Partially delivered",
  delivered: "Delivered"
};
const VENDOR_STATUS = {
  not_sent: { label: "Not sent to Vendor", tone: "orange" },
  sent: { label: "Sent to Vendor", tone: "green" }
};
const PAYMENT_STATUS = { payable_pending: { label: "Payable Pending", tone: "gray" } };
const ATTACHMENT_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/webm,video/quicktime,application/pdf";
const MAX_ATTACHMENTS = 10;

const poStatusChip = (order) => {
  if (order.status === "closed") {
    return { label: order.closeReason === "short" ? "Short closed" : "Fulfilled", tone: "green" };
  }
  return PO_STATUS[order.status] || { label: order.status, tone: "gray" };
};
const vendorOf = (order) => {
  const populated = order.vendorId && typeof order.vendorId === "object" ? order.vendorId : {};
  return { ...populated, ...Object.fromEntries(Object.entries(order.vendorSnapshot || {}).filter(([, value]) => value)) };
};
const pendingLinesOf = (order) => (order?.items || [])
  .map((line) => ({ ...line, pending: roundQuantity(line.orderedQuantity - line.receivedQuantity) }))
  .filter((line) => line.pending > 0);

export default function InventoryDeliveries({ locationId, locationsLoading = false, onDetailOpenChange }) {
  const { showPopup } = usePopup();
  const organizationName = useSelector(selectOrganizationName);
  const requestRef = useRef(0);
  const fileInputRef = useRef(null);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [detailReloadKey, setDetailReloadKey] = useState(0);
  const [grnOpen, setGrnOpen] = useState(false);
  const [grnForm, setGrnForm] = useState({ receivedDate: "", notes: "", quantities: {} });
  const [grnErrors, setGrnErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [actionsOrder, setActionsOrder] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadPurchaseOrders = useCallback(async () => {
    const request = ++requestRef.current;
    if (!locationId) {
      setPurchaseOrders([]);
      setError("");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { data } = await axios.get(`/inventory/purchase-orders?locationId=${encodeURIComponent(locationId)}`);
      if (request === requestRef.current) setPurchaseOrders(data.purchaseOrders || []);
    } catch (requestError) {
      if (request !== requestRef.current) return;
      setPurchaseOrders([]);
      setError(requestError.response?.data?.message || "Purchase orders could not be loaded.");
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [locationId]);

  useEffect(() => { loadPurchaseOrders(); }, [loadPurchaseOrders]);
  useEffect(() => { setSelectedId(""); }, [locationId]);
  useEffect(() => { onDetailOpenChange?.(Boolean(selectedId)); }, [onDetailOpenChange, selectedId]);
  useEffect(() => () => onDetailOpenChange?.(false), [onDetailOpenChange]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError("");
      return undefined;
    }
    let active = true;
    setDetailLoading(true);
    setDetailError("");
    axios.get(`/inventory/purchase-orders/${encodeURIComponent(selectedId)}`)
      .then(({ data }) => { if (active) setDetail(data.purchaseOrder); })
      .catch((requestError) => {
        if (active) setDetailError(requestError.response?.data?.message || "The purchase order could not be loaded.");
      })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedId, detailReloadKey]);

  const openOrder = (orderId) => {
    setDetail(null);
    setSelectedId(orderId);
  };

  const order = detail || purchaseOrders.find((item) => String(item._id) === String(selectedId)) || null;
  const pendingLines = pendingLinesOf(order);

  const openGrn = () => {
    setGrnForm({
      receivedDate: localToday(),
      notes: "",
      quantities: Object.fromEntries(pendingLines.map((line) => [String(idOf(line.materialId)), String(line.pending)]))
    });
    setGrnErrors({});
    setGrnOpen(true);
  };

  const submitGrn = async () => {
    if (saving || !order) return;
    const errors = {};
    const items = [];
    pendingLines.forEach((line) => {
      const key = String(idOf(line.materialId));
      const raw = grnForm.quantities[key];
      if (raw === undefined || raw === "") return;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) errors[key] = "Enter zero or a positive quantity.";
      else if (value > line.pending) errors[key] = `Cannot exceed the remaining ${line.pending} ${line.unit}.`;
      else if (value > 0) items.push({ materialId: key, receivedQuantity: value });
    });
    if (!grnForm.receivedDate) errors.receivedDate = "Received date is required.";
    if (!items.length && !Object.keys(errors).length) errors.form = "Enter a received quantity for at least one material.";
    setGrnErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    try {
      await axios.post("/inventory/goods-receipts", {
        purchaseOrderId: order._id,
        receivedDate: grnForm.receivedDate,
        notes: grnForm.notes.trim() || undefined,
        items
      });
      showPopup({ variant: "success", title: "GRN recorded", message: "The delivery has been added to site inventory." });
      setGrnOpen(false);
      setDetailReloadKey((key) => key + 1);
      await loadPurchaseOrders();
    } catch (requestError) {
      showPopup({
        variant: "error",
        title: "GRN could not be recorded",
        message: requestError.response?.data?.message || "Please try again."
      });
    } finally {
      setSaving(false);
    }
  };

  const uploadAttachments = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length || uploading || !order) return;
    const room = MAX_ATTACHMENTS - (order.attachments?.length || 0);
    if (files.length > room) {
      showPopup({ variant: "error", title: "Too many attachments", message: `You can add ${room} more file${room === 1 ? "" : "s"} to this purchase order.` });
      return;
    }
    const body = new FormData();
    files.forEach((file) => body.append("attachments", file));
    setUploading(true);
    try {
      await axios.patch(`/inventory/purchase-orders/${encodeURIComponent(order._id)}`, body);
      showPopup({ variant: "success", title: "Attachment added", message: "The purchase order has been updated." });
      setDetailReloadKey((key) => key + 1);
    } catch (requestError) {
      showPopup({ variant: "error", title: "Attachment could not be added", message: requestError.response?.data?.message || "Please try again." });
    } finally {
      setUploading(false);
    }
  };

  const runOrderAction = async (purchaseOrder, action) => {
    if (!purchaseOrder || actionBusy) return;
    const id = encodeURIComponent(purchaseOrder._id);
    setActionBusy(true);
    try {
      if (action === "close") await axios.patch(`/inventory/purchase-orders/${id}/close`);
      else await axios.delete(`/inventory/purchase-orders/${id}`);
      showPopup({
        variant: "success",
        title: action === "close" ? "Purchase order closed" : "Purchase order deleted",
        message: action === "close" ? "Undelivered quantity has gone back to the indent." : `${purchaseOrder.poNumber} has been deleted.`
      });
      setActionsOrder(null);
      if (String(purchaseOrder._id) === String(selectedId)) {
        if (action === "delete") setSelectedId("");
        else setDetailReloadKey((key) => key + 1);
      }
      await loadPurchaseOrders();
    } catch (requestError) {
      showPopup({
        variant: "error",
        title: action === "close" ? "Purchase order could not be closed" : "Purchase order could not be deleted",
        message: requestError.response?.data?.message || "Please try again."
      });
    } finally {
      setActionBusy(false);
    }
  };

  const shareOrder = async (purchaseOrder) => {
    if (!purchaseOrder || actionBusy) return;
    setActionBusy(true);
    try {
      // The list row has no vendor or attachment details, so load the full PO.
      const { data } = await axios.get(`/inventory/purchase-orders/${encodeURIComponent(purchaseOrder._id)}`);
      const result = await sharePurchaseOrderPdf(data.purchaseOrder, organizationName);
      setActionsOrder(null);
      if (result === "downloaded") {
        showPopup({ variant: "success", title: "Purchase order downloaded", message: `${purchaseOrder.poNumber} has been saved as a PDF.` });
      }
    } catch (requestError) {
      showPopup({
        variant: "error",
        title: "Purchase order could not be shared",
        message: requestError.response?.data?.message || "Please try again."
      });
    } finally {
      setActionBusy(false);
    }
  };

  const actionsModal = (
    <IndentActionsModal
      open={Boolean(actionsOrder)}
      indent={actionsOrder ? { id: actionsOrder.poNumber, status: actionsOrder.status } : null}
      title="Purchase Order Actions"
      busy={actionBusy}
      canMarkClosed={actionsOrder?.status === "open"}
      canEdit={["draft", "open"].includes(actionsOrder?.status)}
      editDisabledReason="Under development"
      canDelete={actionsOrder?.status === "draft"}
      onClose={() => !actionBusy && setActionsOrder(null)}
      onMarkClosed={() => runOrderAction(actionsOrder, "close")}
      onShare={() => shareOrder(actionsOrder)}
      onDelete={() => runOrderAction(actionsOrder, "delete")}
    />
  );

  if (!locationId && !locationsLoading) {
    return <Alert severity="info">Select a project site to view its deliveries.</Alert>;
  }

  if (selectedId) {
    const vendor = order ? vendorOf(order) : {};
    const awaitingDetail = detailLoading && !detail;
    const canReceive = order?.status === "open" && pendingLines.length > 0;
    const billing = order?.billingAddress || {};
    const indent = order?.indentId && typeof order.indentId === "object" ? order.indentId : null;
    const ordered = ["open", "closed"].includes(order?.status);
    const canAttach = Boolean(detail) && ["draft", "open"].includes(order?.status) && (order?.attachments?.length || 0) < MAX_ATTACHMENTS;

    return (
      <div className="deliveries-detail">
        <div className="deliveries-detail-heading">
          <RoundIconButton icon="arrow-back" aria-label="Back to deliveries" onClick={() => setSelectedId("")} />
          <h2>{order?.poNumber || "Purchase order"}</h2>
          {order && <Chip entry={poStatusChip(order)} />}
          <span className="deliveries-heading-actions">
            <Tooltip title="Under development"><RoundIconButton icon="document" aria-label="Purchase order document" aria-disabled="true" /></Tooltip>
            <RoundIconButton icon="more-vert" aria-label={`More actions for ${order?.poNumber || "purchase order"}`} aria-haspopup="dialog" disabled={!order} onClick={() => setActionsOrder(order)} />
          </span>
        </div>
        {detailError && <Alert severity="error" action={<Button variant="outlined" size="compact" onClick={() => setDetailReloadKey((key) => key + 1)}>Retry</Button>}>{detailError}</Alert>}
        {!order && awaitingDetail && <DetailSkeleton />}

        {order && <>
          <div className="deliveries-detail-chips">
            <Chip entry={VENDOR_STATUS[order.vendorStatus]} />
            <Chip entry={DELIVERY_STATUS[order.deliveryStatus]} />
            {order.status !== "cancelled" && <Chip entry={PAYMENT_STATUS[order.paymentStatus]} />}
          </div>

          <div className="deliveries-detail-grid">
            <div className="deliveries-detail-column">
              <DetailSection title="Linked indent">
                  <span className="deliveries-indent-number">{order.indentId ? indent?.indentNumber || "Indent" : "Not linked"}</span>
                  {order.indentId && <span className="deliveries-chip-row">
                    {awaitingDetail ? <Skeleton width="40%" />
                      : indent?.deliveryStatus && <Chip entry={{ label: INDENT_DELIVERY_LABELS[indent.deliveryStatus] || indent.deliveryStatus, tone: "green" }} />}
                    {ordered && <Chip entry={{ label: "Ordered", tone: "blue" }} />}
                  </span>}
              </DetailSection>

              <DetailSection collapsible title="Delivery & Billing Details" icon={<LocalShippingOutlinedIcon fontSize="inherit" />}>
                <div className="deliveries-values">
                  <Value label="Delivery Address" value={order.deliveryAddress || "—"} />
                  <Value label="Billing Address" value={[billing.label, billing.address].filter(Boolean).join(", ") || "—"} sub={billing.gstin ? `GSTIN: ${billing.gstin}` : undefined} />
                </div>
              </DetailSection>

              <DetailSection collapsible title="Terms & Conditions" icon={<DescriptionOutlinedIcon fontSize="inherit" />}>
                <div className="deliveries-terms">{order.termsAndConditions || "—"}</div>
              </DetailSection>

              <DetailSection collapsible title="Payment Terms">
                <div className="deliveries-terms">{awaitingDetail ? <Skeleton width="40%" /> : order.paymentTerms || "—"}</div>
              </DetailSection>
            </div>

            <div className="deliveries-detail-column">
              <DetailSection title="Info">
                <div className="deliveries-values">
                  <Value label="Delivery Address" value={order.locationId?.name || "—"} />
                  <Value label="Vendor" value={vendor.name || "—"} />
                  <Value label="Vendor Contact" value={vendor.contactName || vendor.phone || "—"} sub={vendor.contactName && vendor.phone ? vendor.phone : undefined} />
                  <Value label="Expected on" value={formatDate(order.deliveryDate)} />
                  <Value label="Site POC" loading={awaitingDetail} value={order.sitePOC?.name || "—"} />
                  <Value label="Office POC" loading={awaitingDetail} value={order.officePOC?.name || "—"} />
                  <Value wide label="Created By" value={order.createdBy?.name ? `${order.createdBy.name} | ${formatDateTime(order.createdAt)}` : "—"} />
                </div>
              </DetailSection>

              <DetailSection collapsible title="Remarks" icon={<AttachFileOutlinedIcon fontSize="inherit" />}>
                <div className="deliveries-remarks">
                  <span className="deliveries-value-label">Remark</span>
                  <strong>{order.notes || "—"}</strong>
                </div>
              </DetailSection>

              <DetailSection collapsible title="Attachments">
                <div className="deliveries-attachments">
                  {awaitingDetail ? <Skeleton width="40%" />
                    : order.attachments?.map((attachment) => (
                      attachment.url
                        ? <a key={attachment._id} href={attachment.url} target="_blank" rel="noopener noreferrer">{attachment.name || "Attachment"}</a>
                        : <span key={attachment._id}>{attachment.name || "Attachment"}</span>
                    ))}
                  {!awaitingDetail && !order.attachments?.length && !canAttach && <span className="deliveries-muted">No attachments</span>}
                  {canAttach && <>
                    <input ref={fileInputRef} hidden type="file" multiple accept={ATTACHMENT_TYPES} onChange={uploadAttachments} />
                    <Button variant="outlined" border={false} size="compact" startIcon={<AttachFileOutlinedIcon />} state={uploading ? "running" : undefined} disabled={uploading} onClick={() => fileInputRef.current?.click()}>Add attachment</Button>
                  </>}
                </div>
              </DetailSection>
            </div>
          </div>

          {canReceive && <BottomActionBar aria-label="Purchase order actions">
            <Button variant="contained" startIcon={<AddIcon />} onClick={openGrn} disabled={detailLoading || saving}>Create GRN</Button>
          </BottomActionBar>}
        </>}

        <GrnDialog
          open={grnOpen}
          lines={pendingLines}
          form={grnForm}
          errors={grnErrors}
          saving={saving}
          onClose={() => !saving && setGrnOpen(false)}
          onChange={(updater) => { setGrnForm(updater); setGrnErrors({}); }}
          onSubmit={submitGrn}
        />
        {actionsModal}
      </div>
    );
  }

  return (
    <div className="deliveries-list">
      {error && <Alert severity="error" action={<Button variant="outlined" size="compact" onClick={loadPurchaseOrders}>Retry</Button>}>{error}</Alert>}
      {loading || locationsLoading
        ? Array.from({ length: 3 }, (_, index) => <RowSkeleton key={index} />)
        : error ? null
          : !purchaseOrders.length ? <div className="deliveries-empty">No purchase orders for this project site yet.</div>
            : <ListItemCardList sections={[{
              name: "",
              items: purchaseOrders.map((purchaseOrder) => ({
                id: purchaseOrder._id,
                title: purchaseOrder.poNumber,
                iconVariant: "file",
                statuses: [
                  poStatusChip(purchaseOrder),
                  purchaseOrder.status !== "draft" && DELIVERY_STATUS[purchaseOrder.deliveryStatus]
                ].filter(Boolean).map((entry) => ({ ...entry, variant: "compact" })),
                details: [
                  { label: "Vendor", value: vendorOf(purchaseOrder).name || "—", hideOnMobile: true },
                  { label: "Expected delivery", value: formatDate(purchaseOrder.deliveryDate) },
                  { label: "Items", value: (purchaseOrder.items || []).map((item) => `${item.materialName} · ${roundQuantity(item.orderedQuantity)} ${item.unit}`).join(", ") || "—" }
                ],
                moreLabel: `More actions for ${purchaseOrder.poNumber}`,
                onMore: () => setActionsOrder(purchaseOrder),
                onClick: () => openOrder(purchaseOrder._id)
              }))
            }]} />}
      {actionsModal}
    </div>
  );
}

function GrnDialog({ open, lines, form, errors, saving, onClose, onChange, onSubmit }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create goods receipt note"
      actions={<>
        <Button variant="outlined" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={onSubmit} disabled={saving} state={saving ? "running" : undefined}>Save GRN</Button>
      </>}
    >
      <Input
        required
        type="date"
        label="Received on"
        value={form.receivedDate}
        onChange={(event) => onChange((current) => ({ ...current, receivedDate: event.target.value }))}
        validationState={errors.receivedDate ? "error" : undefined}
        validationMessage={errors.receivedDate}
      />
      {lines.map((line) => {
        const key = String(idOf(line.materialId));
        return (
          <Input
            key={key}
            type="number"
            label={`${line.materialName} (${line.unit})`}
            value={form.quantities[key] ?? ""}
            onChange={(event) => onChange((current) => ({ ...current, quantities: { ...current.quantities, [key]: event.target.value } }))}
            min={0}
            max={line.pending}
            step="any"
            validationState={errors[key] ? "error" : undefined}
            validationMessage={errors[key] || `Remaining: ${line.pending} ${line.unit}`}
          />
        );
      })}
      <Input
        type="textarea"
        label="Remarks"
        value={form.notes}
        maxLength={5000}
        onChange={(event) => onChange((current) => ({ ...current, notes: event.target.value }))}
      />
      {errors.form && <Alert severity="error">{errors.form}</Alert>}
    </Dialog>
  );
}

function Chip({ entry }) {
  return entry ? <StatusChips label={entry.label} tone={entry.tone} variant="compact" /> : null;
}

function Value({ label, value, sub, loading = false, wide = false }) {
  return (
    <div className={`deliveries-value${wide ? " deliveries-value--wide" : ""}`}>
      <span className="deliveries-value-label">{label}</span>
      {loading ? <Skeleton width="60%" /> : <strong>{value}</strong>}
      {sub && !loading && <span className="deliveries-value-sub">{sub}</span>}
    </div>
  );
}

function RowSkeleton() {
  return (
    <div className="deliveries-card deliveries-card--skeleton" aria-hidden="true">
      <span className="deliveries-card-main">
        <span className="deliveries-file-icon"><DescriptionOutlinedIcon /></span>
        <span className="deliveries-card-title"><Skeleton width="6rem" /><Skeleton width="8rem" /></span>
      </span>
      {["Vendor", "Expected delivery", "Items"].map((label) => (
        <span className="deliveries-card-info" key={label}>
          <span className="deliveries-card-label">{label}</span>
          <Skeleton width="75%" />
        </span>
      ))}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <DetailSection title="Info" aria-label="Loading purchase order">
      <div className="deliveries-values">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="deliveries-value" key={index}>
            <Skeleton width="50%" />
            <Skeleton width="80%" />
          </div>
        ))}
      </div>
    </DetailSection>
  );
}
