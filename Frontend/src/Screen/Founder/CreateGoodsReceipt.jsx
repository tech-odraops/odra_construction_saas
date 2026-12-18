import { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import RemoveCircleOutlineIcon from "@mui/icons-material/RemoveCircleOutline";
import AddIcon from "@mui/icons-material/Add";
import AttachFileOutlinedIcon from "@mui/icons-material/AttachFileOutlined";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import Button from "../../Components/atoms/Button/Button";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Input from "../../Components/atoms/Input/Input";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import { Icon } from "../../Components/atoms/Icon/Icon";
import usePopup from "../../contexts/usePopup";
import axios from "../../utils/axiosInstance";
import { selectUserId } from "../../redux/slices/authSlice";
import "./CreatePurchaseOrder.css";
import "./CreateGoodsReceipt.css";

const MAX_ATTACHMENTS = 10;
const ATTACHMENT_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/webm,video/quicktime,application/pdf";
const idOf = (value) => (value && typeof value === "object" ? value._id : value);
const roundQuantity = (value) => Math.round(Number(value || 0) * 1e6) / 1e6;
const formatQty = (value) => Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const errorMessage = (error) => error?.response?.data?.message || "Please try again.";
const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

// PO lines that still have quantity to receive.
const pendingLinesOf = (order) => (order?.items || [])
  .map((line) => {
    const material = line.materialId && typeof line.materialId === "object" ? line.materialId : {};
    return {
      key: String(idOf(line.materialId)),
      name: line.materialName || material.name || "Material",
      brand: material.brand || "",
      unit: line.unit || material.unit || "",
      ordered: roundQuantity(line.orderedQuantity),
      pending: roundQuantity(line.orderedQuantity - line.receivedQuantity)
    };
  })
  .filter((line) => line.pending > 0);

export default function CreateGoodsReceipt({ order, onBack, onCreated }) {
  const { showPopup } = usePopup();
  const currentUserId = useSelector(selectUserId);
  const fileInputRef = useRef(null);
  const lines = useMemo(() => pendingLinesOf(order), [order]);
  const [step, setStep] = useState(1);
  const [removed, setRemoved] = useState([]);
  const [quantities, setQuantities] = useState(() => Object.fromEntries(lines.map((line) => [line.key, String(line.pending)])));
  const [errors, setErrors] = useState({});
  const [grnNumber, setGrnNumber] = useState("");
  const [members, setMembers] = useState([]);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [receivedBy, setReceivedBy] = useState("");
  const [receivedDate, setReceivedDate] = useState(localToday);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [remarks, setRemarks] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [saving, setSaving] = useState(false);

  const locationId = idOf(order?.locationId);
  const vendorName = order?.vendorSnapshot?.name || order?.vendorId?.name || "";
  const activeLines = lines.filter((line) => !removed.includes(line.key));

  useEffect(() => {
    let active = true;
    setOptionsLoading(true);
    Promise.allSettled([
      axios.get("/inventory/goods-receipts/next-number"),
      locationId ? axios.get(`/inventory/locations/${encodeURIComponent(locationId)}/members`) : Promise.resolve({ data: { members: [] } })
    ]).then(([numberResult, memberResult]) => {
      if (!active) return;
      // Only a preview; the server assigns the final number on save.
      if (numberResult.status === "fulfilled") setGrnNumber(numberResult.value.data.grnNumber || "");
      if (memberResult.status === "fulfilled") {
        const list = memberResult.value.data.members || [];
        setMembers(list);
        if (list.some((member) => String(member._id) === String(currentUserId))) setReceivedBy(String(currentUserId));
      } else {
        showPopup({ variant: "error", title: "Team members could not be loaded", message: errorMessage(memberResult.reason) });
      }
      setOptionsLoading(false);
    });
    return () => { active = false; };
  }, [locationId, currentUserId, showPopup]);

  const clearError = (key) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

  const validateItems = () => {
    const next = {};
    activeLines.forEach((line) => {
      const value = Number(quantities[line.key]);
      if (quantities[line.key] === "" || !(value > 0)) next[line.key] = "Enter a quantity greater than zero.";
      else if (value > line.pending) next[line.key] = `Only ${formatQty(line.pending)} ${line.unit} is still to be received.`;
    });
    if (!activeLines.length) next.items = "Keep at least one material on this GRN.";
    setErrors(next);
    return !Object.keys(next).length;
  };

  const removeLine = (key) => {
    setRemoved((current) => [...current, key]);
    clearError(key);
  };

  const goNext = () => { if (validateItems()) setStep(2); };
  const goBack = () => (step === 2 ? setStep(1) : onBack());

  const addFiles = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    const room = MAX_ATTACHMENTS - attachments.length;
    if (files.length > room) {
      showPopup({ variant: "error", title: "Too many attachments", message: `You can add up to ${MAX_ATTACHMENTS} files to a GRN.` });
    }
    setAttachments((current) => [...current, ...files].slice(0, MAX_ATTACHMENTS));
  };

  const submit = async () => {
    if (saving || !order) return;
    const next = {};
    if (!receivedBy) next.receivedBy = "Select who received the goods.";
    if (!receivedDate) next.receivedDate = "Received date is required.";
    if (invoiceDate && receivedDate && invoiceDate > receivedDate) next.invoiceDate = "Invoice date can't be after the received date.";
    setErrors(next);
    if (Object.keys(next).length || !validateItems()) return;

    const body = new FormData();
    body.append("purchaseOrderId", order._id);
    body.append("receivedDate", receivedDate);
    body.append("receivedBy", receivedBy);
    body.append("items", JSON.stringify(activeLines.map((line) => ({ materialId: line.key, receivedQuantity: Number(quantities[line.key]) }))));
    if (invoiceNumber.trim()) body.append("invoiceNumber", invoiceNumber.trim());
    if (invoiceDate) body.append("invoiceDate", invoiceDate);
    if (remarks.trim()) body.append("notes", remarks.trim());
    attachments.forEach((file) => body.append("attachments", file));

    setSaving(true);
    try {
      const { data } = await axios.post("/inventory/goods-receipts", body);
      showPopup({
        variant: "success",
        title: "GRN created",
        message: `${data.receipt?.grnNumber || "The GRN"} has been saved and the stock was added to site inventory.`
      });
      await onCreated?.(data.receipt);
    } catch (error) {
      showPopup({ variant: "error", title: "GRN could not be created", message: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="po-step po-step--embedded create-grn">
      <div className="po-step__inner">
        <FormStepHeader
          className="create-grn__header"
          eyebrow={`Create GRN / Step ${step} of 2`}
          title="Add details of Order"
          backLabel={step === 2 ? "Back to delivered quantities" : "Back to purchase order"}
          backDisabled={saving}
          onBack={goBack}
        />

        <div className="po-step__indent-bar">
          <span className="po-step__muted">Purchase Order</span>
          <strong className="po-step__indent-id">{order?.poNumber || "—"}</strong>
          {vendorName && <span>{vendorName}</span>}
          <span className="po-step__end">{order?.locationId?.name || ""}</span>
        </div>

        {step === 1 ? (
          <DetailSection title="Items" meta={`${activeLines.length} ${activeLines.length === 1 ? "Item" : "Items"}`} className="create-grn__card">
            {!activeLines.length ? <p className="create-grn__empty">{lines.length ? "Every material has been removed. Go back to the purchase order to start again." : "Every material on this purchase order has already been received."}</p>
              : <ul className="create-grn__items" aria-label="Materials to receive">
                {activeLines.map((line) => (
                  <li key={line.key} className="create-grn__item">
                    <span className="create-grn__material">
                      <span className="po-step__material-avatar create-grn__avatar" aria-hidden="true"><Icon variant="universal-material" size="md" gradient="primary" /></span>
                      <span className="create-grn__material-text">
                        <strong>{line.name}</strong>
                        {line.brand && <span>{line.brand}</span>}
                      </span>
                    </span>
                    <span className="create-grn__qty-label">
                      <strong>Delivered Qty</strong>
                      <span>Ordered: {formatQty(line.ordered)} {line.unit}{line.pending < line.ordered ? ` · Pending: ${formatQty(line.pending)} ${line.unit}` : ""}</span>
                    </span>
                    <Input
                      size="free"
                      type="number"
                      className="create-grn__qty"
                      aria-label={`Delivered quantity of ${line.name} in ${line.unit}`}
                      suffix={line.unit}
                      min={0}
                      max={line.pending}
                      step="any"
                      value={quantities[line.key] ?? ""}
                      onChange={(event) => { setQuantities((current) => ({ ...current, [line.key]: event.target.value })); clearError(line.key); }}
                      validationState={errors[line.key] ? "error" : undefined}
                      validationMessage={errors[line.key]}
                    />
                    <Button
                      variant="outlined"
                      border={false}
                      iconOnly
                      className="create-grn__remove"
                      startIcon={<RemoveCircleOutlineIcon fontSize="inherit" />}
                      aria-label={`Remove ${line.name} from this GRN`}
                      disabled={activeLines.length === 1}
                      onClick={() => removeLine(line.key)}
                    />
                  </li>
                ))}
              </ul>}
            {errors.items && <span className="create-grn__error" role="alert">{errors.items}</span>}
          </DetailSection>
        ) : (
          <DetailSection title="GRN details" className="create-grn__card">
            <div className="create-grn__form">
              <div className="create-grn__column">
                <Input size="free" required disabled label="GRN ID" value={grnNumber} placeholder={optionsLoading ? "Loading…" : "Assigned on save"} />
                <Input size="free" select disabled label="Vendor" value="">
                  <option value="">{vendorName || "No vendor"}</option>
                </Input>
                <Input
                  size="free"
                  select
                  required
                  label="Received by"
                  value={receivedBy}
                  disabled={optionsLoading || saving}
                  onChange={(event) => { setReceivedBy(event.target.value); clearError("receivedBy"); }}
                  validationState={errors.receivedBy ? "error" : undefined}
                  validationMessage={errors.receivedBy || (!optionsLoading && !members.length ? "No team members can receive goods on this project." : undefined)}
                >
                  <option value="" disabled>{optionsLoading ? "Loading…" : "Select"}</option>
                  {members.map((member) => <option key={member._id} value={member._id}>{`${member.name} (${member.role})`}</option>)}
                </Input>
                <div className="create-grn__attachments">
                  <span className="po-step__label" id="create-grn-attachments-label">Attachment (Invoice)</span>
                  <input ref={fileInputRef} hidden type="file" multiple accept={ATTACHMENT_TYPES} onChange={addFiles} />
                  <Button
                    variant="outlined"
                    fullWidth
                    className="create-grn__attach"
                    aria-describedby="create-grn-attachments-label create-grn-attachments-hint"
                    disabled={saving || attachments.length >= MAX_ATTACHMENTS}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <span className="create-grn__attach-title"><AttachFileOutlinedIcon fontSize="inherit" />Add Attachments</span>
                    <span className="create-grn__attach-hint" id="create-grn-attachments-hint">Add up to {MAX_ATTACHMENTS} Photos, Videos or pdf files</span>
                  </Button>
                  {attachments.length > 0 && <ul className="po-step__files">
                    {attachments.map((file, index) => (
                      <li key={`${file.name}-${index}`}>
                        <span>{file.name}</span>
                        <Button variant="outlined" border={false} iconOnly icon="multiply" aria-label={`Remove ${file.name}`} disabled={saving} onClick={() => setAttachments((current) => current.filter((_, fileIndex) => fileIndex !== index))} />
                      </li>
                    ))}
                  </ul>}
                </div>
              </div>

              <div className="create-grn__column">
                <Input
                  size="free"
                  type="date"
                  required
                  label="Received On"
                  value={receivedDate}
                  max={localToday()}
                  disabled={saving}
                  onChange={(event) => { setReceivedDate(event.target.value); clearError("receivedDate"); }}
                  validationState={errors.receivedDate ? "error" : undefined}
                  validationMessage={errors.receivedDate}
                />
                <Input size="free" label="Invoice Number" placeholder="Enter" maxLength={100} value={invoiceNumber} disabled={saving} onChange={(event) => setInvoiceNumber(event.target.value)} />
                <Input
                  size="free"
                  type="date"
                  label="Invoice Date"
                  value={invoiceDate}
                  disabled={saving}
                  onChange={(event) => { setInvoiceDate(event.target.value); clearError("invoiceDate"); }}
                  validationState={errors.invoiceDate ? "error" : undefined}
                  validationMessage={errors.invoiceDate}
                />
                <div className="create-grn__upcoming">
                  <Tooltip title="Upcoming feature">
                    <Button variant="outlined" border={false} size="compact" startIcon={<AddIcon fontSize="inherit" />} className="create-grn__upcoming-button" aria-disabled="true" onClick={(event) => event.preventDefault()}>Add invoice amount details (Upcoming feature)</Button>
                  </Tooltip>
                  <Tooltip title="Upcoming feature">
                    <Button variant="outlined" border={false} size="compact" startIcon={<AddIcon fontSize="inherit" />} className="create-grn__upcoming-button" aria-disabled="true" onClick={(event) => event.preventDefault()}>Add delivery challan number (Upcoming feature)</Button>
                  </Tooltip>
                </div>
                <Input size="free" type="textarea" label="Remarks" placeholder="Add remark" maxLength={5000} value={remarks} disabled={saving} onChange={(event) => setRemarks(event.target.value)} />
              </div>
            </div>
          </DetailSection>
        )}

        <BottomActionBar aria-label="GRN actions">
          {step === 1
            ? <Button variant="contained" size="compact" disabled={!activeLines.length} onClick={goNext}>Next</Button>
            : <>
              <Button variant="outlined" size="compact" disabled={saving} onClick={() => setStep(1)}>Back</Button>
              <Button variant="contained" size="compact" disabled={saving || optionsLoading} state={saving ? "running" : undefined} onClick={submit}>Create GRN</Button>
            </>}
        </BottomActionBar>
      </div>
    </div>
  );
}
