import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  Paper, Skeleton, Tooltip, Typography
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import KeyboardArrowDownIcon from "@mui/icons-material/KeyboardArrowDown";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import axios from "../../utils/axiosInstance";
import usePopup from "../../contexts/usePopup";
import "./SiteGrnPanel.css";

const idOf = (value) => value && typeof value === "object" ? value._id : value;
const PO_DELIVERY_LABELS = { not_delivered: "Pending", partially_delivered: "Partially Delivered", delivered: "Delivered" };
const emptyInvoice = () => ({ invoiceNumber: "", invoiceDate: "", deliveryChallanNumber: "", totalInvoiceAmount: "" });
const formatDate = (value, withTime = false) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", withTime
    ? { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }
    : { day: "2-digit", month: "short", year: "numeric" }).format(date);
};

export default function SiteGrnPanel({ locationId, createTrigger = 0 }) {
  const { showPopup } = usePopup();
  const [receipts, setReceipts] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [purchaseOrderId, setPurchaseOrderId] = useState("");
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().slice(0, 10));
  const [quantities, setQuantities] = useState({});
  const [invoice, setInvoice] = useState(emptyInvoice);
  const [quantityErrors, setQuantityErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [materialsExpanded, setMaterialsExpanded] = useState(true);
  const [ordersExpanded, setOrdersExpanded] = useState(true);

  const loadData = useCallback(async () => {
    if (!locationId) {
      setReceipts([]);
      setPurchaseOrders([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const query = `?locationId=${encodeURIComponent(locationId)}`;
      const [receiptResponse, orderResponse, materialResponse] = await Promise.all([
        axios.get(`/inventory/goods-receipts${query}`),
        axios.get(`/inventory/purchase-orders${query}`),
        axios.get("/inventory/materials?includeInactive=true")
      ]);
      setReceipts(receiptResponse.data.receipts || []);
      setPurchaseOrders(orderResponse.data.purchaseOrders || []);
      setMaterials(materialResponse.data.materials || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Goods receipts could not be loaded.");
      setReceipts([]);
      setPurchaseOrders([]);
    } finally {
      setLoading(false);
    }
  }, [locationId]);

  const openCreate = useCallback(() => {
    setPurchaseOrderId("");
    setQuantities({});
    setQuantityErrors({});
    setInvoice(emptyInvoice());
    setReceivedDate(new Date().toISOString().slice(0, 10));
    setCreateOpen(true);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    if (createTrigger > 0) openCreate();
  }, [createTrigger, openCreate]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return undefined;
    }
    let active = true;
    setDetailLoading(true);
    axios.get(`/inventory/goods-receipts/${encodeURIComponent(selectedId)}`)
      .then(({ data }) => { if (active) setDetail(data.receipt); })
      .catch((requestError) => {
        if (active) showPopup({ variant: "error", title: "GRN could not be opened", message: requestError.response?.data?.message || "Please try again." });
      })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedId, showPopup]);

  const materialById = useMemo(() => new Map(materials.map((item) => [String(item._id), item])), [materials]);
  const orderById = useMemo(() => new Map(purchaseOrders.map((item) => [String(item._id), item])), [purchaseOrders]);
  const selectedOrder = purchaseOrders.find((item) => String(item._id) === String(purchaseOrderId));
  const openOrders = purchaseOrders.filter((order) => order.status === "open");

  const submitReceipt = async () => {
    if (!selectedOrder || !receivedDate || saving) return;
    const items = selectedOrder.items.map((line) => ({
      materialId: idOf(line.materialId),
      receivedQuantity: Number(quantities[String(idOf(line.materialId))] || 0)
    })).filter((line) => line.receivedQuantity > 0);
    const errors = {};
    selectedOrder.items.forEach((line) => {
      const key = String(idOf(line.materialId));
      const value = Number(quantities[key] || 0);
      const remaining = Number(line.orderedQuantity || 0) - Number(line.receivedQuantity || 0);
      if (value < 0) errors[key] = "Quantity cannot be negative.";
      else if (value > remaining) errors[key] = `Cannot exceed the remaining ${remaining} ${line.unit}.`;
    });
    if (!items.length) selectedOrder.items.forEach((line) => {
      const key = String(idOf(line.materialId));
      if (!errors[key]) errors[key] = "Enter a received quantity for at least one material.";
    });
    setQuantityErrors(errors);
    if (invoice.totalInvoiceAmount !== "" && !(Number(invoice.totalInvoiceAmount) >= 0)) {
      errors.totalInvoiceAmount = "Enter an amount of zero or more.";
    }
    if (Object.values(errors).some(Boolean)) return;
    setSaving(true);
    try {
      await axios.post("/inventory/goods-receipts", {
        purchaseOrderId,
        receivedDate,
        items,
        invoiceNumber: invoice.invoiceNumber.trim() || undefined,
        invoiceDate: invoice.invoiceDate || undefined,
        deliveryChallanNumber: invoice.deliveryChallanNumber.trim() || undefined,
        totalInvoiceAmount: invoice.totalInvoiceAmount === "" ? undefined : Number(invoice.totalInvoiceAmount)
      });
      showPopup({ variant: "success", title: "GRN recorded", message: "The goods receipt has been saved." });
      setCreateOpen(false);
      await loadData();
    } catch (requestError) {
      showPopup({ variant: "error", title: "GRN could not be recorded", message: requestError.response?.data?.message || "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  if (selectedId) {
    const receipt = detail || receipts.find((item) => String(item._id) === String(selectedId));
    const orderId = idOf(receipt?.purchaseOrderId);
    const order = orderById.get(String(orderId)) || receipt?.purchaseOrderId || {};
    const vendor = order.vendorSnapshot?.name || order.vendorId?.name || "—";
    const receiptItems = receipt?.items || [];
    const primaryMaterial = receiptItems[0] ? materialById.get(String(idOf(receiptItems[0].materialId))) : null;
    const orderLabel = order.poNumber || "Purchase order";
    return <Box className="site-grn-detail">
      <Box className="site-grn-detail-heading">
        <IconButton aria-label="Back to site GRNs" onClick={() => setSelectedId("")} size="small"><ArrowBackIcon /></IconButton>
        <Typography component="h1">{receipt?.grnNumber || "GRN"}</Typography>
        <span className="site-grn-status">On Purchase Order - Approved</span>
      </Box>
      {detailLoading && <Box className="site-grn-detail-loading" aria-label="Loading GRN details">
        {Array.from({ length: 6 }, (_, index) => <Box className="site-grn-detail-loading-field" key={index}><Skeleton animation="wave" width="62%" height={14} /><Skeleton animation="wave" width="82%" height={20} /></Box>)}
      </Box>}
      <Paper className="site-grn-info" elevation={0}>
        <Typography className="site-grn-section-title">Info</Typography>
        <div className="site-grn-info-grid">
          <GrnValue label="Project Name" value={receipt?.locationId?.projectId?.title || receipt?.locationId?.name || "-"} />
          <GrnValue label="Received by" value={`${receipt?.receivedBy?.name || "-"} | ${formatDate(receipt?.receivedDate)}`} />
          <GrnValue label="Total invoice amount (incl.GST)" value={receipt?.totalInvoiceAmount == null ? "-" : `INR ${Number(receipt.totalInvoiceAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`} />
          <GrnValue label="Vendor" value={receipt?.vendorSnapshot?.name || vendor} />
          <GrnValue label="Created By" value={`${receipt?.createdBy?.name || "-"} | ${formatDate(receipt?.createdAt, true)}`} />
          <GrnValue label="Invoice Number" value={receipt?.invoiceNumber || "-"} />
          <GrnValue label="Material" value={primaryMaterial?.name || receiptItems[0]?.materialName || "-"} />
          <GrnValue label="Delivery Challan Number" value={receipt?.deliveryChallanNumber || "-"} />
          <GrnValue label="Invoice Date" value={formatDate(receipt?.invoiceDate)} />
        </div>
      </Paper>
      <Paper className="site-grn-items" elevation={0}>
        <button type="button" className="site-grn-section-title site-grn-section-toggle" aria-expanded={materialsExpanded} onClick={() => setMaterialsExpanded((value) => !value)}>Ordered Materials <KeyboardArrowDownIcon className={materialsExpanded ? "expanded" : ""} /></button>
        {materialsExpanded && <>
        {receiptItems.map((line, index) => {
          const material = materialById.get(String(idOf(line.materialId)));
          return <div className="site-grn-item-row" key={`${line.materialId}-${index}`}>
            <div><Typography className="site-grn-item-name">{material?.name || line.materialName || "Material"}</Typography><Typography className="site-grn-item-meta">{[material?.itemCode && `Item code: ${material.itemCode}`, line.unit].filter(Boolean).join(" · ")}</Typography></div>
            <strong>{Number(line.receivedQuantity || 0).toLocaleString("en-IN")} {line.unit || material?.unit || ""}{line.returnedQuantity ? ` (${line.returnedQuantity} returned)` : ""}</strong>
          </div>;
        })}
        {!receiptItems.length && <Typography className="site-grn-muted">No received items were returned.</Typography>}
        <Tooltip title="Under development" arrow><button type="button" className="site-grn-return" aria-disabled="true"><span aria-hidden="true">&#x21B6;</span> Return Material</button></Tooltip>
        </>}
      </Paper>
      <Paper className="site-grn-linked-order" elevation={0}>
        <button type="button" className="site-grn-section-title site-grn-section-toggle" aria-expanded={ordersExpanded} onClick={() => setOrdersExpanded((value) => !value)}>Linked Purchase Orders <KeyboardArrowDownIcon className={ordersExpanded ? "expanded" : ""} /></button>
        {ordersExpanded && <div className="site-grn-linked-row"><CheckCircleOutlineIcon /><div><strong>{orderLabel}</strong><small>Expected delivery : {formatDate(order.deliveryDate || order.expectedDeliveryDate)}</small></div><span className="site-grn-order-badge">{order.status === "closed" ? "Closed" : order.status === "cancelled" ? "Cancelled" : "Open"}</span><span className="site-grn-order-badge">{PO_DELIVERY_LABELS[order.deliveryStatus] || "Pending"}</span><KeyboardArrowDownIcon className="site-grn-order-expand" /></div>}
      </Paper>
    </Box>;
  }

  return <Box className="site-grn-list">
    {error && <Alert severity="error">{error}</Alert>}
    {loading ? <Box className="site-grn-cards" aria-label="Loading site GRNs">{Array.from({ length: 3 }, (_, index) => <SiteGrnRowSkeleton key={index} />)}</Box> : !locationId ? <Paper className="site-grn-empty" elevation={0}>Select a project site to view its goods receipts.</Paper> : error ? null : receipts.length === 0 ? <Paper className="site-grn-empty" elevation={0}>No goods receipts for this project site yet.</Paper> : <Box className="site-grn-cards">
      {receipts.map((receipt) => {
        const orderId = idOf(receipt.purchaseOrderId);
        const order = orderById.get(String(orderId)) || receipt.purchaseOrderId || {};
        const materialsText = (receipt.items || []).map((line) => {
          const material = materialById.get(String(idOf(line.materialId)));
          return material?.name || line.materialName;
        }).filter(Boolean).join(", ") || "—";
        return <Paper className="site-grn-card" key={receipt._id} component="button" type="button" onClick={() => setSelectedId(receipt._id)}>
          <div className="site-grn-card-main"><span className="site-grn-file-icon"><DescriptionOutlinedIcon /></span><div className="site-grn-card-title"><strong>{receipt.grnNumber}</strong><div className="site-grn-card-badges"><span className="site-grn-status">Approved</span>{receipt.payableStatus === "not_recorded" && <span className="site-grn-payment">Payable not recorded</span>}</div><span className="site-grn-subline">Created by<br />{receipt.createdBy?.name || receipt.receivedBy?.name || "—"} | {formatDate(receipt.createdAt, true)}</span></div></div>
          <div className="site-grn-card-info"><span>Vendor name</span><strong>{receipt.vendorSnapshot?.name || order.vendorSnapshot?.name || "—"}</strong></div>
          <div className="site-grn-card-info"><span>Items</span><strong>{materialsText}</strong></div>
          <div className="site-grn-card-info"><span>Expected delivery</span><strong>{formatDate(order.deliveryDate)}</strong></div>
          <span className="site-grn-more" aria-hidden="true"><MoreHorizIcon /></span>
        </Paper>;
      })}
    </Box>}

    <Dialog open={createOpen} onClose={() => !saving && setCreateOpen(false)} fullWidth maxWidth="sm">
      <DialogTitle>Record a new GRN</DialogTitle>
      <DialogContent className="site-grn-create-form">
        <Input select required label="Purchase order" value={purchaseOrderId} onChange={(event) => { setPurchaseOrderId(event.target.value); setQuantities({}); setQuantityErrors({}); }}>
          <option value="" disabled>Select a purchase order</option>
          {openOrders.map((order) => <option key={order._id} value={order._id}>{`${order.poNumber} · ${order.vendorSnapshot?.name || "Vendor"}`}</option>)}
        </Input>
        <Input required type="date" label="Received date" value={receivedDate} onChange={(event) => setReceivedDate(event.target.value)} />
        {selectedOrder?.items.map((line) => {
          const remaining = Number(line.orderedQuantity || 0) - Number(line.receivedQuantity || 0);
          const key = String(idOf(line.materialId));
          const error = quantityErrors[key];
          return <Input key={key} type="number" label={`${line.materialName} (${line.unit})`} value={quantities[key] || ""} onChange={(event) => { setQuantities((current) => ({ ...current, [key]: event.target.value })); setQuantityErrors((current) => ({ ...current, [key]: undefined })); }} min={0} max={remaining} step="any" validationState={error ? "error" : undefined} validationMessage={error || `Remaining quantity: ${remaining} ${line.unit}`} />;
        })}
        <Input label="Invoice number" value={invoice.invoiceNumber} onChange={(event) => setInvoice((current) => ({ ...current, invoiceNumber: event.target.value }))} maxLength={100} />
        <Input type="date" label="Invoice date" value={invoice.invoiceDate} onChange={(event) => setInvoice((current) => ({ ...current, invoiceDate: event.target.value }))} />
        <Input label="Delivery challan number" value={invoice.deliveryChallanNumber} onChange={(event) => setInvoice((current) => ({ ...current, deliveryChallanNumber: event.target.value }))} maxLength={100} />
        <Input type="number" label="Total invoice amount (incl. GST)" value={invoice.totalInvoiceAmount} onChange={(event) => { setInvoice((current) => ({ ...current, totalInvoiceAmount: event.target.value })); setQuantityErrors((current) => ({ ...current, totalInvoiceAmount: undefined })); }} min={0} step="any" validationState={quantityErrors.totalInvoiceAmount ? "error" : undefined} validationMessage={quantityErrors.totalInvoiceAmount} />
        {!openOrders.length && <Alert severity="info">There are no open purchase orders for this site.</Alert>}
      </DialogContent>
      <DialogActions><Button variant="outlined" onClick={() => setCreateOpen(false)} disabled={saving}>Cancel</Button><Button variant="contained" onClick={submitReceipt} disabled={saving || !selectedOrder} state={saving ? "running" : undefined}>Record GRN</Button></DialogActions>
    </Dialog>
  </Box>;
}

function GrnValue({ label, value }) {
  return <div className="site-grn-value"><span>{label}</span><strong>{value}</strong></div>;
}

function SiteGrnRowSkeleton() {
  return <Paper className="site-grn-card site-grn-card-skeleton" elevation={0} aria-hidden="true">
    <div className="site-grn-card-main"><span className="site-grn-file-icon"><DescriptionOutlinedIcon /></span><div className="site-grn-card-title"><Skeleton animation="wave" width="6rem" height={20} /><Skeleton animation="wave" width="8rem" height={18} /><Skeleton animation="wave" width="9rem" height={28} /></div></div>
    {["Vendor", "Items", "Expected delivery"].map((label) => <div className="site-grn-card-info" key={label}><span>{label}</span><Skeleton animation="wave" width="75%" height={20} /></div>)}
    <span className="site-grn-more"><MoreHorizIcon /></span>
  </Paper>;
}
