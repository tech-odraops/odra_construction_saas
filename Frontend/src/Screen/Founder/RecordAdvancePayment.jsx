import { useEffect, useId, useRef, useState } from "react";
import { useSelector } from "react-redux";
import AddIcon from "@mui/icons-material/Add";
import Button from "../../Components/atoms/Button/Button";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Input from "../../Components/atoms/Input/Input";
import RadioButton from "../../Components/atoms/RadioButton/RadioButton";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import usePopup from "../../contexts/usePopup";
import { selectUserId } from "../../redux/slices/authSlice";
import axios from "../../utils/axiosInstance";
import RadioPickerModal from "./RadioPickerModal";
import { PAYMENT_MODES, addRupees, advancesTotal, formatRupees, paymentModeLabel } from "./advancePayment";
import "./RecordAdvancePayment.css";

const MAX_ATTACHMENTS = 10;
const ATTACHMENT_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/webm,video/quicktime,application/pdf";
const PAID_BY_OPTIONS = [
  { value: "company", label: "Paid by company", hint: "This will be deducted from company's account" },
  { value: "member", label: "Paid by me or someone from my team", hint: "This will be deducted from member's balance" }
];

// `kind` values are the same as InventoryGoodsReceipt.PAYMENT_KINDS in the backend.
const KIND_TEXT = {
  advance: { title: "Record New Advance", submit: "Record advance", success: "Advance recorded", failure: "Advance could not be recorded" },
  payment: { title: "Record Paid Amount", submit: "Record advance", success: "Payment recorded", failure: "Payment could not be recorded" }
};

// Keeps the digits and up to two decimals of what was typed or pasted.
const parseAmount = (value) => {
  const [rupees, ...paise] = value.replace(/[^\d.]/g, "").split(".");
  return paise.length ? `${rupees}.${paise.join("").slice(0, 2)}` : rupees;
};

const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export default function RecordAdvancePayment({ kind = "advance", receipt, vendorName, locationId, onBack, onSaved }) {
  const { showPopup } = usePopup();
  const text = KIND_TEXT[kind];
  const currentUserId = useSelector(selectUserId);
  const fieldId = useId();
  const fileInputRef = useRef(null);
  const [amount, setAmount] = useState("");
  const [amountFocused, setAmountFocused] = useState(false);
  const [paidBy, setPaidBy] = useState("member");
  const [memberId, setMemberId] = useState("");
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState("");
  const [mode, setMode] = useState("");
  const [modeOpen, setModeOpen] = useState(false);
  const [paidOn, setPaidOn] = useState(localToday);
  const [transactionId, setTransactionId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const invoiceAmount = receipt.totalInvoiceAmount;
  // Zero means the invoice amount isn't known yet.
  const hasInvoiceAmount = Number(invoiceAmount) > 0;
  const alreadyPaid = advancesTotal(receipt.advances);
  const remaining = hasInvoiceAmount ? Math.max(0, addRupees(invoiceAmount, -alreadyPaid)) : null;
  // Paid so far, including the amount being typed.
  const enteredAmount = Number(amount) > 0 ? Number(amount) : 0;
  const paidTotal = addRupees(alreadyPaid, enteredAmount);
  // Without an invoice amount there is no limit, so the line follows the amount being typed.
  const payableUpTo = hasInvoiceAmount ? remaining : enteredAmount;
  const showAmountHint = hasInvoiceAmount || enteredAmount > 0;
  // Commas are added only after typing, so the cursor doesn't jump.
  const amountText = !amount ? "" : !amountFocused && Number(amount) > 0 ? formatRupees(amount) : `₹${amount}`;
  const modeLabel = paymentModeLabel(mode);
  let amountError = "";
  if (amount !== "" && !(Number(amount) > 0)) amountError = "Enter an amount greater than zero.";
  else if (hasInvoiceAmount && Number(amount) > remaining) amountError = `You can add paid amount up to ${formatRupees(remaining)}.`;
  else if (!amount) amountError = errors.amount || "";

  useEffect(() => {
    let active = true;
    setMembersLoading(true);
    setMembersError("");
    axios.get(`/inventory/locations/${encodeURIComponent(locationId)}/members`)
      .then(({ data }) => {
        if (!active) return;
        const list = data.members || [];
        setMembers(list);
        if (list.some((member) => String(member._id) === String(currentUserId))) setMemberId(String(currentUserId));
      })
      .catch((error) => {
        if (active) setMembersError(error.response?.data?.message || "Team members could not be loaded.");
      })
      .finally(() => { if (active) setMembersLoading(false); });
    return () => { active = false; };
  }, [currentUserId, locationId]);

  const clearError = (key) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

  const save = async () => {
    if (saving) return;
    const next = {};
    if (!amount) next.amount = "Enter the paid amount.";
    if (paidBy === "member" && !memberId) next.memberId = "Select who paid.";
    if (!mode) next.mode = "Select a mode of payment.";
    if (!paidOn) next.paidOn = "Paid on date is required.";
    else if (paidOn > localToday()) next.paidOn = "Paid on can't be in the future.";
    setErrors(next);
    if (Object.keys(next).length || amountError) return;

    const body = new FormData();
    body.append("kind", kind);
    body.append("amount", amount);
    body.append("mode", mode);
    body.append("paidByType", paidBy);
    if (paidBy === "member") body.append("paidBy", memberId);
    body.append("paidOn", paidOn);
    if (transactionId.trim()) body.append("transactionId", transactionId.trim());
    if (remarks.trim()) body.append("remarks", remarks.trim());
    attachments.forEach((file) => body.append("attachments", file));

    setSaving(true);
    try {
      await axios.post(`/inventory/goods-receipts/${encodeURIComponent(receipt._id)}/advances`, body);
      showPopup({ variant: "success", title: text.success, message: `${formatRupees(amount)} has been recorded for ${receipt.grnNumber || "this GRN"}.` });
      onSaved?.();
    } catch (error) {
      showPopup({ variant: "error", title: text.failure, message: error.response?.data?.message || "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  const addFiles = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    const room = MAX_ATTACHMENTS - attachments.length;
    if (files.length > room) {
      showPopup({ variant: "error", title: "Too many attachments", message: `You can add up to ${MAX_ATTACHMENTS} files.` });
    }
    setAttachments((current) => [...current, ...files.slice(0, Math.max(0, room))]);
  };

  return (
    <div className="record-advance">
      <FormStepHeader className="record-advance__header" title={text.title} backLabel="Back to GRN" backDisabled={saving} onBack={onBack} />

      <div className="record-advance__card">
        <dl className="record-advance__summary">
          <div><dt>GRN ID</dt><dd>{receipt.grnNumber || "-"}</dd></div>
          <div>
            <dt>GRN amount</dt>
            {/* Without an invoice amount on the GRN, the amount paid is shown instead. */}
            <dd aria-live="polite">{hasInvoiceAmount ? formatRupees(invoiceAmount) : paidTotal > 0 ? formatRupees(paidTotal) : "-"}</dd>
          </div>
          <div><dt>Project Name</dt><dd>{receipt.locationId?.projectId?.title || receipt.locationId?.name || "-"}</dd></div>
          <div><dt>Vendor</dt><dd>{vendorName || "-"}</dd></div>
        </dl>

        <div className="record-advance__form">
          <div className="record-advance__column">
            <div className="record-advance__field">
              <Input
                size="free"
                inputMode="decimal"
                autoComplete="off"
                required
                label="Paid Amount"
                placeholder="₹0"
                value={amountText}
                disabled={saving}
                onChange={(event) => { setAmount(parseAmount(event.target.value)); clearError("amount"); }}
                onFocus={() => setAmountFocused(true)}
                onBlur={() => setAmountFocused(false)}
                aria-describedby={showAmountHint && !amountError ? `${fieldId}-amount-hint` : undefined}
                validationState={amountError ? "error" : undefined}
                validationMessage={amountError || undefined}
              />
              {showAmountHint && !amountError && <span className="record-advance__hint" id={`${fieldId}-amount-hint`}>You can add paid amount up to {formatRupees(payableUpTo)}</span>}
            </div>

            <fieldset className="record-advance__paid-by">
              <legend className="record-advance__label">Paid Amount <span aria-hidden="true">*</span></legend>
              {PAID_BY_OPTIONS.map((option) => (
                <div key={option.value} className={`record-advance__payer${paidBy === option.value ? " record-advance__payer--selected" : ""}`}>
                  <RadioButton
                    className="record-advance__payer-radio"
                    name={`${fieldId}-paid-by`}
                    value={option.value}
                    checked={paidBy === option.value}
                    disabled={saving}
                    onChange={() => setPaidBy(option.value)}
                    label={<span className="record-advance__payer-text"><strong>{option.label}</strong><span className="record-advance__hint">{option.hint}</span></span>}
                  />
                  {option.value === "member" && paidBy === "member" && (
                    <Input
                      size="free"
                      select
                      required
                      aria-label="Team member who paid"
                      value={memberId}
                      disabled={membersLoading || Boolean(membersError) || saving}
                      onChange={(event) => { setMemberId(event.target.value); clearError("memberId"); }}
                      validationState={membersError || errors.memberId ? "error" : undefined}
                      validationMessage={membersError || errors.memberId || undefined}
                    >
                      <option value="" disabled>{membersLoading ? "Loading…" : "Select team member"}</option>
                      {members.map((member) => <option key={member._id} value={member._id}>{member.name}</option>)}
                    </Input>
                  )}
                </div>
              ))}
            </fieldset>

            <div className="record-advance__field">
              <span className="record-advance__label">Attachments</span>
              <input ref={fileInputRef} hidden type="file" multiple accept={ATTACHMENT_TYPES} onChange={addFiles} />
              <div className="record-advance__attach">
                <Button variant="outlined" iconOnly className="record-advance__attach-button" aria-label="Add attachments" disabled={saving || attachments.length >= MAX_ATTACHMENTS} onClick={() => fileInputRef.current?.click()}><AddIcon /></Button>
                <span className="record-advance__hint">Attachments</span>
              </div>
              {attachments.length > 0 && <ul className="record-advance__files">
                {attachments.map((file, index) => (
                  <li key={`${file.name}-${index}`}>
                    <span>{file.name}</span>
                    <Button variant="outlined" border={false} iconOnly icon="multiply" aria-label={`Remove ${file.name}`} disabled={saving} onClick={() => setAttachments((current) => current.filter((_, fileIndex) => fileIndex !== index))} />
                  </li>
                ))}
              </ul>}
            </div>
          </div>

          <div className="record-advance__column">
            <div className="record-advance__field">
              <span className="record-advance__label" id={`${fieldId}-mode-label`}>Mode of Payment <span aria-hidden="true">*</span></span>
              <button type="button" id={`${fieldId}-mode`} className="record-advance__mode" aria-haspopup="dialog" aria-labelledby={`${fieldId}-mode-label ${fieldId}-mode`} aria-describedby={errors.mode ? `${fieldId}-mode-error` : undefined} disabled={saving} onClick={() => setModeOpen(true)}>
                <span className={modeLabel ? undefined : "record-advance__placeholder"}>{modeLabel || "Select mode of payment"}</span>
                <Icon variant="collapse" gradient={null} className="record-advance__mode-arrow" />
              </button>
              {errors.mode && <span className="record-advance__error" id={`${fieldId}-mode-error`} role="alert">{errors.mode}</span>}
            </div>
            <Input size="free" type="date" required label="Paid On" max={localToday()} value={paidOn} disabled={saving} onChange={(event) => { setPaidOn(event.target.value); clearError("paidOn"); }} validationState={errors.paidOn ? "error" : undefined} validationMessage={errors.paidOn} />
            <Input size="free" label="Transaction ID" placeholder="Enter ID (optional)" maxLength={100} value={transactionId} disabled={saving} onChange={(event) => setTransactionId(event.target.value)} />
            <Input size="free" type="textarea" rows={3} label="Remarks" placeholder="Enter reason for payment. E.g. Paid advance.." maxLength={1000} value={remarks} disabled={saving} onChange={(event) => setRemarks(event.target.value)} />
          </div>
        </div>
      </div>

      <BottomActionBar aria-label="Payment actions">
        <Button variant="contained" size="compact" disabled={saving} state={saving ? "running" : undefined} onClick={save}>{text.submit}</Button>
      </BottomActionBar>

      <RadioPickerModal
        open={modeOpen}
        title="Select Mode of Payment"
        options={PAYMENT_MODES}
        value={mode}
        onClose={() => setModeOpen(false)}
        onConfirm={(value) => { setMode(value); clearError("mode"); setModeOpen(false); }}
      />
    </div>
  );
}
