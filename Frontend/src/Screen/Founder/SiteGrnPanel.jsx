import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert, Box, Dialog, DialogActions, DialogContent, DialogTitle,
  Paper, Skeleton, Typography
} from "@mui/material";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import PaymentsOutlinedIcon from "@mui/icons-material/PaymentsOutlined";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import axios from "../../utils/axiosInstance";
import usePopup from "../../contexts/usePopup";
import { Icon } from "../../Components/atoms/Icon/Icon";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import MaterialReturn from "./MaterialReturn";
import RadioPickerModal from "./RadioPickerModal";
import RecordAdvancePayment from "./RecordAdvancePayment";
import PaymentDetail from "./PaymentDetail";
import { formatRupees, paymentKindLabel, paymentModeLabel, paymentPayerName } from "./advancePayment";
import CreateGoodsReceipt from "./CreateGoodsReceipt";
import "./SiteGrnPanel.css";

const idOf = (value) => value && typeof value === "object" ? value._id : value;
// Same tones as the deliveries chips.
const PO_STATUS_CHIPS = { open: { label: "Open", tone: "green" }, closed: { label: "Closed", tone: "gray" }, cancelled: { label: "Cancelled", tone: "red" } };
const PO_DELIVERY_CHIPS = {
  not_delivered: { label: "Pending", tone: "blue" },
  partially_delivered: { label: "Partially Delivered", tone: "orange" },
  delivered: { label: "Delivered", tone: "green" }
};
const PAYMENT_OPTIONS = [
  { value: "advance", label: "Record Advance Payment" },
  { value: "payment", label: "Record Paid Amount" }
];
const emptyInvoice = () => ({ invoiceNumber: "", invoiceDate: "", deliveryChallanNumber: "", totalInvoiceAmount: "" });
const formatDate = (value, withTime = false) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", withTime
    ? { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }
    : { day: "2-digit", month: "short", year: "numeric" }).format(date);
};

export default function SiteGrnPanel({ locationId, createTrigger = 0, onDetailOpenChange }) {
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
  const [returning, setReturning] = useState(false);
  const [paymentPickerOpen, setPaymentPickerOpen] = useState(false);
  // "advance" or "payment" while its form is open.
  const [recordingKind, setRecordingKind] = useState("");
  const [openPaymentId, setOpenPaymentId] = useState("");
  const [editing, setEditing] = useState(false);
  const [detailVersion, setDetailVersion] = useState(0);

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

  const openEdit = (receiptId) => {
    setSelectedId(receiptId);
    setEditing(true);
  };
  const closeDetail = () => {
    setSelectedId("");
    setEditing(false);
  };

  const openCreate = useCallback(() => {
    setPurchaseOrderId("");
    setQuantities({});
    setQuantityErrors({});
    setInvoice(emptyInvoice());
    setReceivedDate(new Date().toISOString().slice(0, 10));
    setCreateOpen(true);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => { onDetailOpenChange?.(Boolean(selectedId)); }, [onDetailOpenChange, selectedId]);
  useEffect(() => () => onDetailOpenChange?.(false), [onDetailOpenChange]);

  useEffect(() => {
    if (createTrigger > 0) openCreate();
  }, [createTrigger, openCreate]);

  useEffect(() => {
    setReturning(false);
    setPaymentPickerOpen(false);
    setRecordingKind("");
    setOpenPaymentId("");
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
  }, [selectedId, detailVersion, showPopup]);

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
    const canReturn = Boolean(detail?.items?.some((line) => Number(line.receivedQuantity || 0) > Number(line.returnedQuantity || 0)));
    const detailReady = Boolean(detail) && String(detail._id) === String(selectedId);
    if (editing && detailReady) {
      return <CreateGoodsReceipt
        receipt={detail}
        materialById={materialById}
        onBack={() => setEditing(false)}
        onSaved={() => { setEditing(false); setDetailVersion((value) => value + 1); loadData(); }}
      />;
    }
    if (returning && detail) {
      return <MaterialReturn
        receipt={detail}
        materialById={materialById}
        locationId={idOf(detail.locationId) || locationId}
        onClose={() => setReturning(false)}
        onReturned={() => { setReturning(false); setDetailVersion((value) => value + 1); loadData(); }}
      />;
    }
    if (recordingKind && detailReady) {
      return <RecordAdvancePayment
        kind={recordingKind}
        receipt={detail}
        vendorName={detail.vendorSnapshot?.name || order.vendorSnapshot?.name || order.vendorId?.name}
        locationId={idOf(detail.locationId) || locationId}
        onBack={() => setRecordingKind("")}
        onSaved={() => { setRecordingKind(""); setDetailVersion((value) => value + 1); }}
      />;
    }
    const payments = detailReady ? detail.advances || [] : [];
    const advances = payments.filter((payment) => payment.kind !== "payment");
    const paidAmounts = payments.filter((payment) => payment.kind === "payment");
    const paymentVendor = receipt?.vendorSnapshot?.name || vendor;
    const openPayment = payments.find((payment) => payment._id === openPaymentId);
    if (openPayment) {
      return <PaymentDetail
        payment={openPayment}
        vendorName={paymentVendor}
        projectName={receipt?.locationId?.projectId?.title || receipt?.locationId?.name}
        onBack={() => setOpenPaymentId("")}
      />;
    }
    return <Box className="site-grn-detail">
      <Box className="site-grn-detail-heading">
        <RoundIconButton icon="arrow-back" aria-label="Back to site GRNs" onClick={closeDetail} />
        <Typography component="h1">{receipt?.grnNumber || "GRN"}</Typography>
        <StatusChips variant="compact" tone="green" label="Approved" />
        <span className="site-grn-heading-actions">
          <RoundIconButton icon="more-vert" aria-label={`Edit ${receipt?.grnNumber || "GRN"}`} disabled={!detailReady} onClick={() => setEditing(true)} />
        </span>
      </Box>
      {detailLoading && <Box className="site-grn-detail-loading" aria-label="Loading GRN details">
        {Array.from({ length: 6 }, (_, index) => <Box className="site-grn-detail-loading-field" key={index}><Skeleton animation="wave" width="62%" height={14} /><Skeleton animation="wave" width="82%" height={20} /></Box>)}
      </Box>}
      <DetailSection flush title="Info">
        <div className="site-grn-info-grid">
          <GrnValue label="Project Name" value={receipt?.locationId?.projectId?.title || receipt?.locationId?.name || "-"} />
          <GrnValue label="Received by" value={`${receipt?.receivedBy?.name || "-"} | ${formatDate(receipt?.receivedDate)}`} />
          <GrnValue label="Total invoice amount (incl.GST)" value={receipt?.totalInvoiceAmount == null ? "-" : `₹${Number(receipt.totalInvoiceAmount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} />
          <GrnValue label="Vendor" value={receipt?.vendorSnapshot?.name || vendor} />
          <GrnValue label="Created By" value={`${receipt?.createdBy?.name || "-"} | ${formatDate(receipt?.createdAt, true)}`} />
          <GrnValue label="Invoice Number" value={receipt?.invoiceNumber || "-"} />
          <GrnValue label="Material" value={primaryMaterial?.name || receiptItems[0]?.materialName || "-"} />
          <GrnValue label="Delivery Challan Number" value={receipt?.deliveryChallanNumber || "-"} />
          <GrnValue label="Invoice Date" value={formatDate(receipt?.invoiceDate)} />
        </div>
        <button type="button" className="site-grn-return" aria-haspopup="dialog" disabled={!detailReady} onClick={() => setPaymentPickerOpen(true)}><span aria-hidden="true">+</span> Payment</button>
      </DetailSection>
      {advances.length > 0 && <DetailSection collapsible flush title="Advances">
        {advances.map((advance) => <PaymentRow key={advance._id} payment={advance} vendorName={paymentVendor} onOpen={() => setOpenPaymentId(advance._id)} />)}
      </DetailSection>}
      {paidAmounts.length > 0 && <DetailSection collapsible flush title="Paid Amounts">
        {paidAmounts.map((payment) => <PaymentRow key={payment._id} payment={payment} vendorName={paymentVendor} onOpen={() => setOpenPaymentId(payment._id)} />)}
      </DetailSection>}
      <DetailSection collapsible flush title="Ordered Materials">
        {receiptItems.map((line, index) => {
          const material = materialById.get(String(idOf(line.materialId)));
          return <div className="site-grn-item-row" key={`${line.materialId}-${index}`}>
            <div><Typography className="site-grn-item-name">{material?.name || line.materialName || "Material"}</Typography><Typography className="site-grn-item-meta">{[material?.itemCode && `Item code: ${material.itemCode}`, line.unit].filter(Boolean).join(" · ")}</Typography></div>
            <strong>{Number(line.receivedQuantity || 0).toLocaleString("en-IN")} {line.unit || material?.unit || ""}{line.returnedQuantity ? ` (${line.returnedQuantity} returned)` : ""}</strong>
          </div>;
        })}
        {!receiptItems.length && <Typography className="site-grn-muted">No received items were returned.</Typography>}
        <button type="button" className="site-grn-return" disabled={detailLoading || !canReturn} onClick={() => setReturning(true)}><span aria-hidden="true">&#x21B6;</span> Return Material</button>
      </DetailSection>
      <DetailSection collapsible flush title="Linked Purchase Orders">
        <div className="site-grn-linked-row"><CheckCircleOutlineIcon /><div><strong>{orderLabel}</strong><small>Expected delivery : {formatDate(order.deliveryDate || order.expectedDeliveryDate)}</small></div><StatusChips variant="compact" {...(PO_STATUS_CHIPS[order.status] || PO_STATUS_CHIPS.open)} /><StatusChips variant="compact" {...(PO_DELIVERY_CHIPS[order.deliveryStatus] || PO_DELIVERY_CHIPS.not_delivered)} /><Icon variant="collapse" gradient={null} className="site-grn-order-expand" /></div>
      </DetailSection>
      <RadioPickerModal
        open={paymentPickerOpen}
        title="Record payment"
        options={PAYMENT_OPTIONS}
        onClose={() => setPaymentPickerOpen(false)}
        onConfirm={(kind) => { setPaymentPickerOpen(false); setRecordingKind(kind); }}
      />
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
        const openRow = () => setSelectedId(receipt._id);
        return <Paper
          className="site-grn-card"
          key={receipt._id}
          component="div"
          role="button"
          tabIndex={0}
          aria-label={`Open ${receipt.grnNumber}`}
          onClick={openRow}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || !["Enter", " "].includes(event.key)) return;
            event.preventDefault();
            openRow();
          }}
        >
          <div className="site-grn-card-main"><span className="site-grn-file-icon"><DescriptionOutlinedIcon /></span><div className="site-grn-card-title"><strong>{receipt.grnNumber}</strong><div className="site-grn-card-badges"><StatusChips variant="compact" tone="green" label="Approved" />{receipt.payableStatus === "not_recorded" && <StatusChips variant="compact" tone="gray" label="Payable not recorded" />}</div><span className="site-grn-subline">Created by<br />{receipt.createdBy?.name || receipt.receivedBy?.name || "—"} | {formatDate(receipt.createdAt, true)}</span></div></div>
          <div className="site-grn-card-info"><span>Vendor name</span><strong>{receipt.vendorSnapshot?.name || order.vendorSnapshot?.name || "—"}</strong></div>
          <div className="site-grn-card-info"><span>Items</span><strong>{materialsText}</strong></div>
          <div className="site-grn-card-info"><span>Expected delivery</span><strong>{formatDate(order.deliveryDate)}</strong></div>
          <RoundIconButton
            icon="more-horiz"
            className="site-grn-more"
            aria-label={`Edit ${receipt.grnNumber}`}
            onClick={(event) => { event.stopPropagation(); openEdit(receipt._id); }}
          />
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

function PaymentRow({ payment, vendorName, onOpen }) {
  const files = payment.attachments?.length || 0;
  const details = [paymentModeLabel(payment.mode), payment.transactionId && `Transaction ID: ${payment.transactionId}`, payment.remarks, files && `${files} attachment${files === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  return <button type="button" className="site-grn-item-row site-grn-item-row--button" onClick={onOpen}>
    <span className="site-grn-payment">
      <span className="site-grn-payment-icon" aria-hidden="true"><PaymentsOutlinedIcon fontSize="inherit" /></span>
      <span>
        <Typography component="span" display="block" className="site-grn-item-name">To {vendorName}</Typography>
        <Typography component="span" display="block" className="site-grn-item-meta">{[payment.paymentNumber, paymentKindLabel(payment.kind)].filter(Boolean).join(" ")}</Typography>
        <Typography component="span" display="block" className="site-grn-item-meta">Paid by {paymentPayerName(payment)}, {formatDate(payment.paidOn)}</Typography>
        <Typography component="span" display="block" className="site-grn-item-meta">{details}</Typography>
      </span>
    </span>
    <strong>{formatRupees(payment.amount)}</strong>
  </button>;
}

function GrnValue({ label, value }) {
  return <div className="site-grn-value"><span>{label}</span><strong>{value}</strong></div>;
}

function SiteGrnRowSkeleton() {
  return <Paper className="site-grn-card site-grn-card-skeleton" elevation={0} aria-hidden="true">
    <div className="site-grn-card-main"><span className="site-grn-file-icon"><DescriptionOutlinedIcon /></span><div className="site-grn-card-title"><Skeleton animation="wave" width="6rem" height={20} /><Skeleton animation="wave" width="8rem" height={18} /><Skeleton animation="wave" width="9rem" height={28} /></div></div>
    {["Vendor", "Items", "Expected delivery"].map((label) => <div className="site-grn-card-info" key={label}><span>{label}</span><Skeleton animation="wave" width="75%" height={20} /></div>)}
    <span className="site-grn-more" aria-hidden="true"><Icon variant="more-horiz" size="lg" gradient={null} /></span>
  </Paper>;
}
