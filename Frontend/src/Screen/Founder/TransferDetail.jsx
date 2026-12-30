import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Chip, IconButton, Paper, Skeleton, TextField, Typography } from "@mui/material";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import Button from "../../Components/atoms/Button/Button";
import { Icon } from "../../Components/atoms/Icon/Icon";
import axios from "../../utils/axiosInstance";
import { getId } from "../../utils/inventoryApi";
import usePopup from "../../contexts/usePopup";
import "./TransferDetail.css";

const formatDateTime = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value))
  : "—";

const statusText = (status) => ({
  requested: "Ordered",
  approved: "Ordered",
  in_transit: "Issued",
  partially_received: "Partially received",
  received: "Received",
  rejected: "Rejected",
  cancelled: "Cancelled"
}[status] || String(status || "Transfer").replaceAll("_", " "));

export default function TransferDetail({ embedded = false, transferId, selectedLocationId, onBack, onReceived }) {
  const { showPopup } = usePopup();
  const [transfer, setTransfer] = useState(null);
  const [canReceive, setCanReceive] = useState(false);
  const [canSource, setCanSource] = useState(false);
  const [quantities, setQuantities] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadTransfer = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await axios.get(`/inventory/transfers/${encodeURIComponent(transferId)}`);
      setTransfer(data.transfer);
      setCanSource(Boolean(data.permissions?.source)
        && String(getId(data.transfer.sourceLocationId)) === String(selectedLocationId));
      setCanReceive(Boolean(data.permissions?.destination)
        && String(getId(data.transfer.destinationLocationId)) === String(selectedLocationId));
      setQuantities(Object.fromEntries((data.transfer.items || []).map((item) => [
        String(getId(item.materialId)), ""
      ])));
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || "Transfer details could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadTransfer(); }, [transferId]);

  const pendingItems = useMemo(() => (transfer?.items || []).map((item) => ({
    ...item,
    remaining: Math.max(0, Number(item.dispatchedQuantity || 0) - Number(item.receivedQuantity || 0))
  })), [transfer]);
  const receivableItems = pendingItems.filter((item) => item.remaining > 0);
  const canSubmit = canReceive
    && ["in_transit", "partially_received"].includes(transfer?.status)
    && receivableItems.length > 0
    && receivableItems.every((item) => {
      const quantity = Number(quantities[String(getId(item.materialId))]);
      return Number.isFinite(quantity) && quantity > 0 && quantity <= item.remaining;
    });

  const receive = async () => {
    if (!canSubmit || saving) return;
    setSaving(true);
    try {
      const items = receivableItems.map((item) => ({
        materialId: getId(item.materialId),
        quantity: Number(quantities[String(getId(item.materialId))])
      }));
      const { data } = await axios.post(`/inventory/transfers/${encodeURIComponent(transferId)}/receive`, { items });
      setTransfer(data.transfer);
      setQuantities(Object.fromEntries((data.transfer.items || []).map((item) => [String(getId(item.materialId)), ""])));
      showPopup({ variant: "success", title: "Stock received", message: "The received quantity was added to this site’s inventory." });
      onReceived?.();
    } catch (requestError) {
      showPopup({ variant: "error", title: "Stock could not be received", message: requestError.response?.data?.message || requestError.message || "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  const updateSourceTransfer = async (action) => {
    if (saving) return;
    setSaving(true);
    try {
      const url = `/inventory/transfers/${encodeURIComponent(transferId)}/${action}`;
      const { data } = action === "dispatch"
        ? await axios.post(url, {})
        : await axios.patch(url);
      setTransfer(data.transfer);
      showPopup({
        variant: "success",
        title: action === "approve" ? "Request approved" : action === "reject" ? "Request rejected" : "Materials issued",
        message: action === "dispatch" ? "The dispatched materials are now waiting for the receiving site." : "The transfer request has been updated."
      });
      onReceived?.();
    } catch (requestError) {
      showPopup({ variant: "error", title: "Transfer could not be updated", message: requestError.response?.data?.message || requestError.message || "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  const transferCode = transfer?.transferNumber || `ST:${String(transfer?._id || transferId).slice(-6).toUpperCase()}`;
  const lastDispatch = transfer?.dispatches?.[transfer.dispatches.length - 1];
  const statusLabel = statusText(transfer?.status);

  return <Box className={`transfer-detail${embedded ? " transfer-detail--embedded" : ""}`}>
    <div className="transfer-detail__inner">
      <div className="transfer-detail__header">
        <RoundIconButton icon="arrow-back" aria-label="Back to transfer requests" disabled={saving} onClick={onBack} />
        <Typography className="transfer-detail__code">ST ID : {transferCode}</Typography>
        <Box sx={{ flex: 1 }} />
        {transfer && <Chip
          size="small"
          label={statusLabel}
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
        />}
        <Chip size="small" label="Site Transfer" variant="outlined" />
        <IconButton aria-label="Transfer options" size="small" disabled={saving}><MoreVertIcon fontSize="small" /></IconButton>
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {loading ? <Paper className="transfer-detail__panel"><Skeleton height={30} /><Skeleton height={120} /></Paper> : transfer && <>
        <Paper className="transfer-detail__panel">
          <Typography className="transfer-detail__section-title">SITE TRANSFER INFO</Typography>
          <div className="transfer-detail__info-grid">
            <TransferInfo label="Sending Site" value={transfer.sourceLocationId?.name || "—"} />
            <TransferInfo label="Receiving Site" value={transfer.destinationLocationId?.name || "—"} />
            <TransferInfo label={canSource && transfer.kind === "request" ? "Requested By" : "Issued By"} value={lastDispatch?.dispatchedBy?.name || transfer.dispatchedBy?.name || transfer.requestedBy?.name || "—"} />
            <TransferInfo label="Checked By" value={transfer.receivedBy?.name || "—"} />
            <TransferInfo label="Issued On" value={formatDateTime(lastDispatch?.dispatchedAt || transfer.updatedAt || transfer.createdAt)} />
            <TransferInfo label="Remarks from issuing site" value={transfer.notes || "N/A"} />
          </div>

          <div className="transfer-detail__divider" />
          <div className="transfer-detail__pending-heading">
            <Typography className="transfer-detail__section-title">PENDING ITEMS</Typography>
          </div>

          {pendingItems.map((item) => {
            const key = String(getId(item.materialId));
            return <div className="transfer-detail__item" key={key}>
              <span className="transfer-detail__material-icon"><Icon variant="universal-material" size="md" gradient="primary" /></span>
              <div className="transfer-detail__material-name"><strong>{item.materialName}</strong><small>{item.unit}</small></div>
              <div className="transfer-detail__quantity"><span>Transferred Qty</span><strong>{Number(item.dispatchedQuantity || 0).toLocaleString("en-IN")} {item.unit}</strong></div>
              <div className="transfer-detail__quantity"><span>Pending Qty</span><strong>{item.remaining.toLocaleString("en-IN")} {item.unit}</strong></div>
            </div>;
          })}

          {receivableItems.length > 0 && canReceive && ["in_transit", "partially_received"].includes(transfer.status) ? (
            <div className="transfer-detail__receive-fields">
              {receivableItems.map((item) => {
                const key = String(getId(item.materialId));
                return <div className="transfer-detail__receive-field" key={key}>
                  <Typography className="transfer-detail__receive-label">RECEIVED QUANTITY <span>*</span></Typography>
                  <TextField
                    fullWidth
                    size="small"
                    placeholder="Please Enter A Quantity"
                    type="number"
                    value={quantities[key] || ""}
                    onChange={(event) => setQuantities((current) => ({ ...current, [key]: event.target.value }))}
                    inputProps={{ min: 0.000001, max: item.remaining, step: "any" }}
                    InputProps={{ endAdornment: <span className="transfer-detail__unit">{item.unit}</span> }}
                    disabled={saving}
                  />
                </div>;
              })}
            </div>
          ) : <Alert severity={transfer.status === "received" ? "success" : "info"} sx={{ mt: 1.5 }}>
            {transfer.status === "received" ? "All dispatched quantities have been added to this site’s stock." : canSource && transfer.status === "requested" ? `${transfer.destinationLocationId?.name || "The requesting site"} requested these materials from this site. Approve the request to issue the stock.` : canSource && transfer.status === "approved" ? "The request is approved. Issue the materials to make them available for receipt at the requesting site." : canReceive ? `Waiting for ${transfer.sourceLocationId?.name || "the source site"} to issue these materials. The received quantity field will be available after dispatch.` : "This transfer is not available to receive from the selected site."}
          </Alert>}
        </Paper>
        <BottomActionBar aria-label="Transfer receipt actions">
          <Button variant="outlined" onClick={onBack} disabled={saving}>Cancel</Button>
          {canSource && transfer.status === "requested" && <>
            <Button variant="outlined" onClick={() => updateSourceTransfer("reject")} disabled={saving}>Reject</Button>
            <Button variant="contained" onClick={() => updateSourceTransfer("approve")} disabled={saving} state={saving ? "running" : undefined}>Approve</Button>
          </>}
          {canSource && ["approved", "in_transit", "partially_received"].includes(transfer.status) && <Button variant="contained" onClick={() => updateSourceTransfer("dispatch")} disabled={saving || !transfer.items?.some((item) => Number(item.requestedQuantity || 0) > Number(item.dispatchedQuantity || 0))} state={saving ? "running" : undefined}>Issue to Site</Button>}
          {canReceive && ["in_transit", "partially_received"].includes(transfer.status) && <Button variant="contained" onClick={receive} disabled={!canSubmit || saving} state={saving ? "running" : undefined}>Add to Stock</Button>}
        </BottomActionBar>
      </>}
    </div>
  </Box>;
}

function TransferInfo({ label, value }) {
  return <div className="transfer-detail__info"><span>{label}</span><strong>{value}</strong></div>;
}
