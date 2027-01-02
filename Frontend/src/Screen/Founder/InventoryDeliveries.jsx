import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Alert } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AttachFileOutlinedIcon from "@mui/icons-material/AttachFileOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import LocalShippingOutlinedIcon from "@mui/icons-material/LocalShippingOutlined";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import { ListItemCardList } from "../../Components/atoms/ListItemCard/ListItemCard";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import usePopup from "../../contexts/usePopup";
import axios from "../../utils/axiosInstance";
import { downloadPurchaseOrderPdf, sharePurchaseOrderPdf } from "../../utils/purchaseOrderPdf";
import { PO_FOLDER_NAME, savePurchaseOrderFile } from "../../services/purchaseOrderFiles";
import { selectOrganizationName, selectRole } from "../../redux/slices/authSlice";
import IndentActionsModal from "./IndentActionsModal";
import CreatePurchaseOrder from "./CreatePurchaseOrder";
import CreateGoodsReceipt from "./CreateGoodsReceipt";
import { EMPTY_DELIVERY_FILTERS, matchesDeliveryFilters } from "./deliveryFilters";
import "./InventoryDeliveries.css";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import DeletionRequestNotice from "../../Components/molecules/DeletionRequest/DeletionRequestNotice";
import RequestDeleteDialog from "../../Components/molecules/DeletionRequest/RequestDeleteDialog";

const roundQuantity = (value) => Math.round(Number(value || 0) * 1e6) / 1e6;
const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
// A PO can be fulfilled before its PDF is shared, so closed ones count too.
const canMarkSent = (order) => ["open", "closed"].includes(order?.status) && order.vendorStatus !== "sent";
// A returned GRN reopens its PO, so the status alone doesn't show that goods were received.
const hasGrn = (order) => (order?.items || []).some((line) => line.receivedQuantity > 0 || line.returnedQuantity > 0);
const canEditOrder = (order) => order?.status === "open" && !hasGrn(order);
const deletionRequestOf = (order) => (order?.deletionRequest?.requestedAt ? order.deletionRequest : null);
// A closed PO always has a GRN, even on older records without received quantities.
const canDeleteOrder = (order) => Boolean(order) && order.status !== "closed" && !hasGrn(order);
const pendingLinesOf = (order) => (order?.items || [])
  .map((line) => ({ ...line, pending: roundQuantity(line.orderedQuantity - line.receivedQuantity) }))
  .filter((line) => line.pending > 0);

export default function InventoryDeliveries({ locationId, locationsLoading = false, filters = EMPTY_DELIVERY_FILTERS, onDetailOpenChange, linkedPurchaseOrderId = "", onLinkedPurchaseOrderHandled }) {
  const { showPopup } = usePopup();
  const organizationName = useSelector(selectOrganizationName);
  const isFounder = useSelector(selectRole) === "Founder";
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
  const [creatingGrn, setCreatingGrn] = useState(false);
  const [editingOrder, setEditingOrder] = useState(null);
  const [editStep, setEditStep] = useState(1);
  const [actionsOrder, setActionsOrder] = useState(null);
  const [documentOpen, setDocumentOpen] = useState(false);
  // The PO to ask about when the browser can't confirm that it was sent.
  const [sentPromptOrder, setSentPromptOrder] = useState(null);
  // The PO the Founder is asked to confirm deleting, and the one a Site Engineer gives a reason for.
  const [deletingOrder, setDeletingOrder] = useState(null);
  const [requestDeleteOrder, setRequestDeleteOrder] = useState(null);
  const [reviewBusy, setReviewBusy] = useState("");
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
  useEffect(() => { setSelectedId(""); setEditingOrder(null); }, [locationId]);
  useEffect(() => { setCreatingGrn(false); setDocumentOpen(false); setSentPromptOrder(null); }, [selectedId]);
  // A notification link opens its PO. This runs after the location reset above, which would clear it.
  useEffect(() => {
    if (!linkedPurchaseOrderId || !locationId) return;
    setEditingOrder(null);
    setDetail(null);
    setSelectedId(linkedPurchaseOrderId);
    setDetailReloadKey((key) => key + 1);
    onLinkedPurchaseOrderHandled?.();
  }, [linkedPurchaseOrderId, locationId, onLinkedPurchaseOrderHandled]);
  const detailOpen = Boolean(selectedId || editingOrder);
  useEffect(() => { onDetailOpenChange?.(detailOpen); }, [onDetailOpenChange, detailOpen]);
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

  const handleGrnCreated = async () => {
    setCreatingGrn(false);
    setDetailReloadKey((key) => key + 1);
    await loadPurchaseOrders();
  };

  // Loads the full PO first: list rows have no attachments, and a GRN may have been added since.
  const openEdit = async (purchaseOrder) => {
    if (!purchaseOrder || actionBusy) return;
    setActionBusy(true);
    try {
      const { data } = await axios.get(`/inventory/purchase-orders/${encodeURIComponent(purchaseOrder._id)}`);
      setActionsOrder(null);
      if (canEditOrder(data.purchaseOrder)) {
        setEditStep(1);
        setEditingOrder(data.purchaseOrder);
      } else {
        showPopup({ variant: "error", title: "Purchase order can't be edited", message: "Only open purchase orders without a GRN can be edited." });
        setDetailReloadKey((key) => key + 1);
        await loadPurchaseOrders();
      }
    } catch (requestError) {
      showPopup({
        variant: "error",
        title: "Purchase order could not be opened",
        message: requestError.response?.data?.message || "Please try again."
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleOrderUpdated = async () => {
    setEditingOrder(null);
    setDetailReloadKey((key) => key + 1);
    await loadPurchaseOrders();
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
      setDeletingOrder(null);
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

  const sendDeleteRequest = async (reason) => {
    try {
      await axios.post(`/inventory/purchase-orders/${encodeURIComponent(requestDeleteOrder._id)}/deletion-request`, { reason });
      showPopup({ variant: "success", title: "Delete request sent", message: "The Founder will review it." });
      setDetailReloadKey((key) => key + 1);
      loadPurchaseOrders();
      return true;
    } catch (requestError) {
      showPopup({ variant: "error", title: "Request not sent", message: requestError.response?.data?.message || "Please try again." });
      return false;
    }
  };

  const reviewDeleteRequest = async (purchaseOrder, action) => {
    if (reviewBusy || actionBusy) return;
    setReviewBusy(action);
    try {
      await axios.post(`/inventory/purchase-orders/${encodeURIComponent(purchaseOrder._id)}/deletion-request/${action}`);
      if (action === "approve") {
        showPopup({ variant: "success", title: "Purchase order deleted", message: `${purchaseOrder.poNumber} has been deleted.` });
        setSelectedId("");
      } else {
        showPopup({ variant: "success", title: "Delete request rejected", message: "The Site Engineer was told." });
        setDetailReloadKey((key) => key + 1);
      }
      await loadPurchaseOrders();
    } catch (requestError) {
      showPopup({
        variant: "error",
        title: action === "approve" ? "Purchase order could not be deleted" : "Request could not be rejected",
        message: requestError.response?.data?.message || "Please try again."
      });
      // A GRN may have been added since, which removes the request.
      setDetailReloadKey((key) => key + 1);
    } finally {
      setReviewBusy("");
    }
  };

  const markOrderSent = async (purchaseOrder, failureTitle) => {
    try {
      const { data } = await axios.patch(`/inventory/purchase-orders/${encodeURIComponent(purchaseOrder._id)}/sent`);
      const vendorStatus = data.purchaseOrder?.vendorStatus || "sent";
      setPurchaseOrders((orders) => orders.map((order) => (order._id === purchaseOrder._id ? { ...order, vendorStatus } : order)));
      setDetail((current) => (current?._id === purchaseOrder._id ? { ...current, vendorStatus } : current));
      showPopup({ variant: "success", title: "Sent to Vendor", message: `${purchaseOrder.poNumber} is now marked as sent to the vendor.` });
      return true;
    } catch (requestError) {
      showPopup({
        variant: "error",
        title: failureTitle,
        message: requestError.response?.data?.message || "The purchase order still shows Not sent to Vendor. Please try again."
      });
      return false;
    }
  };

  // The user's answer when the browser couldn't confirm the share.
  const confirmSent = async (purchaseOrder) => {
    if (!purchaseOrder || actionBusy) return;
    setActionBusy(true);
    const marked = await markOrderSent(purchaseOrder, "Purchase order could not be marked as sent");
    if (marked) {
      setSentPromptOrder(null);
    }
    setActionBusy(false);
  };

  const downloadOrder = async (purchaseOrder) => {
    if (!purchaseOrder || actionBusy) return;
    setActionBusy(true);
    try {
      const { data } = await axios.get(`/inventory/purchase-orders/${encodeURIComponent(purchaseOrder._id)}`);
      const file = downloadPurchaseOrderPdf(data.purchaseOrder, organizationName, data.brandColor);
      try {
        const folderName = await savePurchaseOrderFile(file, data.purchaseOrder);
        showPopup({ variant: "success", title: "Purchase order downloaded", message: `${purchaseOrder.poNumber} is also saved in Assets, in the ${folderName} folder.` });
      } catch (saveError) {
        showPopup({
          variant: "error",
          title: `Downloaded, but not saved in ${PO_FOLDER_NAME}`,
          message: saveError.response?.data?.message || "The PDF is on your device. Download it again to retry saving it in Assets."
        });
      }
      setDocumentOpen(false);
    } catch (requestError) {
      showPopup({
        variant: "error",
        title: "Purchase order could not be downloaded",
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
      const result = await sharePurchaseOrderPdf(data.purchaseOrder, organizationName, data.brandColor);
      setActionsOrder(null);
      setDocumentOpen(false);
      if (result === "downloaded") {
        showPopup({ variant: "success", title: "Purchase order downloaded", message: `This browser can't share files, so ${purchaseOrder.poNumber} has been saved as a PDF for you to send.` });
      }
      // Sharing the PDF is how the PO reaches the vendor, so mark it as sent.
      if (result === "shared" && canMarkSent(data.purchaseOrder)) {
        await markOrderSent(purchaseOrder, "Shared, but not marked as sent");
      }
      // Some share menus report "cancelled" even after the file was sent, so ask instead of guessing.
      if (result !== "shared" && canMarkSent(data.purchaseOrder)) setSentPromptOrder(data.purchaseOrder);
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

  const actionsModal = (<>
    <IndentActionsModal
      open={Boolean(actionsOrder)}
      indent={actionsOrder ? { id: actionsOrder.poNumber, status: actionsOrder.status } : null}
      title="Purchase Order Actions"
      busy={actionBusy}
      canMarkClosed={actionsOrder?.status === "open"}
      canEdit={canEditOrder(actionsOrder)}
      editLabel="Edit"
      canDelete={canDeleteOrder(actionsOrder) && (isFounder || !deletionRequestOf(actionsOrder))}
      deleteLabel={isFounder ? "Delete" : "Request delete"}
      onClose={() => !actionBusy && setActionsOrder(null)}
      onMarkClosed={() => runOrderAction(actionsOrder, "close")}
      onShare={() => shareOrder(actionsOrder)}
      onEdit={() => openEdit(actionsOrder)}
      onDelete={() => {
        if (isFounder) setDeletingOrder(actionsOrder);
        else setRequestDeleteOrder(actionsOrder);
        setActionsOrder(null);
      }}
    />
    <Dialog
      open={Boolean(deletingOrder)}
      onClose={() => !actionBusy && setDeletingOrder(null)}
      title="Delete purchase order?"
      size="xs"
      closeDisabled={actionBusy}
      actions={<>
        <Button variant="outlined" disabled={actionBusy} onClick={() => setDeletingOrder(null)}>Cancel</Button>
        <Button variant="contained" disabled={actionBusy} state={actionBusy ? "running" : undefined} onClick={() => runOrderAction(deletingOrder, "delete")}>Delete</Button>
      </>}
    >
      <span>
        {deletingOrder?.poNumber} will be deleted permanently.
        {deletingOrder?.indentId && deletingOrder.status === "open" ? " Its quantity goes back to the indent." : ""}
      </span>
    </Dialog>
    <RequestDeleteDialog
      open={Boolean(requestDeleteOrder)}
      itemLabel={requestDeleteOrder?.poNumber}
      onClose={() => setRequestDeleteOrder(null)}
      onSubmit={sendDeleteRequest}
    />
    <Dialog
      open={Boolean(sentPromptOrder)}
      onClose={() => !actionBusy && setSentPromptOrder(null)}
      title="Did you send it to the vendor?"
      size="xs"
      actions={<>
        <Button variant="outlined" disabled={actionBusy} onClick={() => setSentPromptOrder(null)}>Not yet</Button>
        <Button variant="contained" disabled={actionBusy} state={actionBusy ? "running" : undefined} onClick={() => confirmSent(sentPromptOrder)}>Yes, sent</Button>
      </>}
    >
      <span>If you have sent {sentPromptOrder?.poNumber}, its status will change to Sent to Vendor.</span>
    </Dialog>
  </>);

  if (!locationId && !locationsLoading) {
    return <Alert severity="info">Select a project site to view its deliveries.</Alert>;
  }

  if (editingOrder) {
    return <CreatePurchaseOrder
      embedded
      order={editingOrder}
      step={editStep}
      onStepChange={setEditStep}
      onBack={() => (editStep === 2 ? setEditStep(1) : setEditingOrder(null))}
      onUpdated={handleOrderUpdated}
    />;
  }

  if (selectedId && creatingGrn && detail) {
    return <CreateGoodsReceipt order={detail} onBack={() => setCreatingGrn(false)} onCreated={handleGrnCreated} />;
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
            <RoundIconButton icon="document" aria-label={`Download or share ${order?.poNumber || "purchase order"}`} aria-haspopup="dialog" disabled={!order} onClick={() => setDocumentOpen(true)} />
            <RoundIconButton icon="more-vert" aria-label={`More actions for ${order?.poNumber || "purchase order"}`} aria-haspopup="dialog" disabled={!order} onClick={() => setActionsOrder(order)} />
          </span>
        </div>
        {detailError && <Alert severity="error" action={<Button variant="outlined" size="compact" onClick={() => setDetailReloadKey((key) => key + 1)}>Retry</Button>}>{detailError}</Alert>}
        {!order && awaitingDetail && <DetailSkeleton />}

        {order && <>
          {/* Waits for the full PO, because list rows don't have the requester's name. */}
          {detail && <DeletionRequestNotice
            request={deletionRequestOf(detail)}
            itemLabel={detail.poNumber}
            canReview={isFounder}
            busy={reviewBusy}
            onApprove={() => reviewDeleteRequest(detail, "approve")}
            onReject={() => reviewDeleteRequest(detail, "reject")}
          />}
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

              <DetailSection title="Materials & Amount" aria-busy={awaitingDetail || undefined}>
                {awaitingDetail ? <><Skeleton width="70%" /><Skeleton width="40%" /></> : <OrderAmounts order={order} />}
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
                  <Value label="Payment due" value={formatDate(order.expectedPaymentDate)} />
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
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreatingGrn(true)} disabled={detailLoading || !detail}>Create GRN</Button>
          </BottomActionBar>}
        </>}

        {actionsModal}
        <IndentActionsModal
          open={documentOpen && Boolean(order)}
          indent={order ? { id: order.poNumber, status: order.status } : null}
          title="Purchase Order PDF"
          busy={actionBusy}
          canMarkClosed={false}
          canEdit={false}
          canDelete={false}
          onClose={() => !actionBusy && setDocumentOpen(false)}
          onDownload={() => downloadOrder(order)}
          onShare={() => shareOrder(order)}
        />
      </div>
    );
  }

  const visibleOrders = purchaseOrders.filter((purchaseOrder) => matchesDeliveryFilters(purchaseOrder, filters));

  return (
    <div className="deliveries-list">
      {error && <Alert severity="error" action={<Button variant="outlined" size="compact" onClick={loadPurchaseOrders}>Retry</Button>}>{error}</Alert>}
      {loading || locationsLoading
        ? Array.from({ length: 3 }, (_, index) => <RowSkeleton key={index} />)
        : error ? null
          : !purchaseOrders.length ? <div className="deliveries-empty">No purchase orders for this project site yet.</div>
            : !visibleOrders.length ? <div className="deliveries-empty" role="status">No purchase orders match these filters.</div>
            : <ListItemCardList sections={[{
              name: "",
              items: visibleOrders.map((purchaseOrder) => ({
                id: purchaseOrder._id,
                title: purchaseOrder.poNumber,
                iconVariant: "file",
                statuses: [
                  poStatusChip(purchaseOrder),
                  purchaseOrder.status !== "draft" && DELIVERY_STATUS[purchaseOrder.deliveryStatus],
                  deletionRequestOf(purchaseOrder) && { label: "Delete requested", tone: "red" }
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

function Chip({ entry }) {
  return entry ? <StatusChips label={entry.label} tone={entry.tone} variant="compact" /> : null;
}

// The ordered materials with their price, then how the total is made up. The server works out every amount.
function OrderAmounts({ order }) {
  const discount = Number(order.totalDiscount || 0) + Number(order.additionalDiscount || 0);
  const rows = [
    ["Subtotal", money(order.subtotal)],
    discount > 0 && ["Discount", `- ${money(discount)}`],
    ["CGST", money(order.totalCgst)],
    ["SGST", money(order.totalSgst)],
    order.shippingCost > 0 && ["Shipping", money(order.shippingCost)],
    Boolean(order.roundOffAmount) && ["Round off", money(order.roundOffAmount)]
  ].filter(Boolean);
  return (
    <div className="deliveries-amounts">
      <ul className="deliveries-amounts__items">
        {(order.items || []).map((item) => (
          <li key={item._id} className="deliveries-amounts__row">
            <span className="deliveries-amounts__item">
              <strong>{item.materialName}</strong>
              <span className="deliveries-muted">
                {[
                  `${roundQuantity(item.orderedQuantity)} ${item.unit} × ${money(item.unitPrice)}`,
                  item.discountPercent > 0 && `${item.discountPercent}% discount`,
                  `GST ${item.gstRate || 0}%`
                ].filter(Boolean).join(" · ")}
              </span>
            </span>
            <strong>{money(item.lineTotal)}</strong>
          </li>
        ))}
      </ul>
      <dl className="deliveries-amounts__totals">
        {rows.map(([label, value]) => <div key={label} className="deliveries-amounts__row"><dt>{label}</dt><dd>{value}</dd></div>)}
        <div className="deliveries-amounts__row deliveries-amounts__total"><dt>Total</dt><dd>{money(order.totalAmount)}</dd></div>
      </dl>
    </div>
  );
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
