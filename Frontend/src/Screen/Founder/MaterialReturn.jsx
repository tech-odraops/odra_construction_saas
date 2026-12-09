import { useEffect, useMemo, useState } from "react";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Button from "../../Components/atoms/Button/Button";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import RadioButton from "../../Components/atoms/RadioButton/RadioButton";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import { Icon } from "../../Components/atoms/Icon/Icon";
import axios from "../../utils/axiosInstance";
import usePopup from "../../contexts/usePopup";
import { getId } from "../../utils/inventoryApi";
import "./CreatePurchaseOrder.css";
import "./MaterialReturn.css";

const REASONS = ["Damaged", "Excess Supply", "Quality Issue", "Others"];
const formatQty = (value) => Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });

// Returnable GRN lines: received minus already returned.
const returnableLines = (receipt, materialById) => (receipt?.items || [])
  .map((line) => {
    const key = String(getId(line.materialId));
    const material = materialById.get(key);
    return {
      key,
      name: material?.name || line.materialName || "Material",
      brand: material?.brand || "",
      itemCode: material?.itemCode || "",
      unit: line.unit || material?.unit || "",
      available: Number(line.receivedQuantity || 0) - Number(line.returnedQuantity || 0)
    };
  })
  .filter((line) => line.available > 0);

export default function MaterialReturn({ receipt, materialById, locationId, onClose, onReturned }) {
  const { showPopup } = usePopup();
  const lines = useMemo(() => returnableLines(receipt, materialById), [receipt, materialById]);
  const [step, setStep] = useState(1);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [quantities, setQuantities] = useState({});
  const [errors, setErrors] = useState({});
  const [reason, setReason] = useState("");
  const [reasonDraft, setReasonDraft] = useState("");
  const [reasonOpen, setReasonOpen] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [stock, setStock] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!locationId) return undefined;
    let active = true;
    axios.get(`/inventory/locations/${encodeURIComponent(locationId)}/inventory`)
      .then(({ data }) => {
        if (active) setStock(new Map((data.items || []).map((row) => [String(getId(row.materialId)), Number(row.availableQuantity || 0)])));
      })
      .catch(() => { if (active) setStock(new Map()); });
    return () => { active = false; };
  }, [locationId]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? lines.filter((line) => `${line.name} ${line.itemCode} ${line.brand}`.toLowerCase().includes(term)) : lines;
  }, [lines, search]);
  const selectedLines = lines.filter((line) => selected.includes(line.key));

  const toggle = (key) => setSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  const remove = (key) => {
    const next = selected.filter((item) => item !== key);
    setSelected(next);
    if (!next.length) setStep(1);
  };
  const goBack = () => (step === 2 ? setStep(1) : onClose());

  const stockText = (key, unit) => {
    if (!stock) return <Skeleton width="4rem" />;
    return stock.has(key) ? `${formatQty(stock.get(key))} ${unit}` : "—";
  };

  const submit = async () => {
    if (saving) return;
    const nextErrors = {};
    selectedLines.forEach((line) => {
      const value = Number(quantities[line.key]);
      if (!(value > 0)) nextErrors[line.key] = "Enter a quantity greater than zero.";
      else if (value > line.available) nextErrors[line.key] = `Only ${formatQty(line.available)} ${line.unit} can be returned.`;
    });
    if (!reason) nextErrors.reason = "Select a reason for return.";
    if (reason === "Others" && !remarks.trim()) nextErrors.remarks = "Describe the reason in remarks.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      await axios.post(`/inventory/goods-receipts/${encodeURIComponent(receipt._id)}/returns`, {
        items: selectedLines.map((line) => ({ materialId: line.key, quantity: Number(quantities[line.key]) })),
        reason: remarks.trim() ? `${reason}: ${remarks.trim()}` : reason
      });
      showPopup({ variant: "success", title: "Material returned", message: "Stock has been reduced for the returned quantity." });
      onReturned();
    } catch (requestError) {
      showPopup({ variant: "error", title: "Return could not be recorded", message: requestError.response?.data?.message || "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  return <div className="po-step po-step--embedded material-return">
    <div className="po-step__inner">
      <header className="po-step__header material-return__header">
        <RoundIconButton icon="arrow-back" aria-label={step === 2 ? "Back to material selection" : "Back to GRN"} disabled={saving} onClick={goBack} />
        <div>
          <p className="po-step__eyebrow">Return Material / Step {step} of 2</p>
          <h1 className="po-step__title">{step === 1 ? "Select materials" : "Enter return quantity and reason"}</h1>
        </div>
      </header>

      <div className="po-step__indent-bar">
        <span className="po-step__muted">Linked GRN</span>
        <strong className="po-step__indent-id">{receipt?.grnNumber || "GRN"}</strong>
        <span>{receipt?.vendorSnapshot?.name || ""}</span>
        <span className="po-step__end">{receipt?.locationId?.projectId?.title || receipt?.locationId?.name || ""}</span>
      </div>

      {step === 1 ? <div className="po-step__grid material-return__single">
        <DetailSection title="Materials on this GRN" meta={`${lines.length} ${lines.length === 1 ? "Item" : "Items"}`} className="po-step__card">
          <div className="material-return__body">
            <div className="material-return__toolbar">
              <Input size="free" type="search" icon="search" aria-label="Search materials" placeholder="Search materials..." value={search} onChange={(event) => setSearch(event.target.value)} />
              <p className="material-return__note">Return quantity will be deducted from current in stock quantity.</p>
            </div>
            {!lines.length ? <p className="material-return__empty">Every material on {receipt?.grnNumber || "this GRN"} has already been returned.</p>
              : !filtered.length ? <p className="material-return__empty">No materials match your search.</p>
                : <ul className="material-return__list" aria-label="Materials on this GRN">
                  {filtered.map((line) => {
                    const checked = selected.includes(line.key);
                    return <li key={line.key}>
                      <label className={`material-return__row${checked ? " material-return__row--selected" : ""}`}>
                        <input type="checkbox" className="material-return__check" checked={checked} onChange={() => toggle(line.key)} />
                        <MaterialName line={line} />
                        <span className="material-return__cell"><span>Item code: {line.itemCode || "—"}</span><span>UOM: {line.unit || "—"}</span></span>
                        <span className="material-return__cell"><span>Available to return</span><strong>{formatQty(line.available)} {line.unit}</strong></span>
                        <span className="material-return__cell"><span>In Stock</span><strong>{stockText(line.key, line.unit)}</strong></span>
                      </label>
                    </li>;
                  })}
                </ul>}
          </div>
        </DetailSection>
      </div> : <div className="po-step__grid">
        <DetailSection title="Return details" icon={<Icon variant="universal-material" size="sm" gradient="primary" />} className="po-step__card">
          <div className="material-return__body">
            {selectedLines.map((line) => <section className="material-return__card" key={line.key} aria-label={line.name}>
              <div className="po-step__material">
                <span className="po-step__material-avatar" aria-hidden="true"><Icon variant="universal-material" size="lg" gradient="primary" /></span>
                <div className="po-step__material-text">
                  <strong>{line.name}</strong>
                  <span className="po-step__muted">{[line.brand, line.itemCode && `Item code: ${line.itemCode}`, `UOM: ${line.unit}`].filter(Boolean).join(" · ")}</span>
                  <span className="po-step__muted">Available to return <b>{formatQty(line.available)} {line.unit}</b> · In stock <b>{stockText(line.key, line.unit)}</b></span>
                </div>
                <Button className="material-return__remove" variant="outlined" border={false} iconOnly icon="multiply" aria-label={`Remove ${line.name}`} disabled={saving} onClick={() => remove(line.key)} />
              </div>
              <div className="po-step__form po-step__form--divided">
                <Input size="free" required type="number" label={`Return Quantity (${line.unit})`} value={quantities[line.key] || ""} min={0} max={line.available} step="any" disabled={saving}
                  onChange={(event) => { setQuantities((current) => ({ ...current, [line.key]: event.target.value })); setErrors((current) => ({ ...current, [line.key]: undefined })); }}
                  validationState={errors[line.key] ? "error" : undefined} validationMessage={errors[line.key]} />
              </div>
            </section>)}

            <div className="po-step__form">
              <div className="material-return__field">
                <span className="po-step__label" id="material-return-reason-label">Reason <span className="material-return__required" aria-hidden="true">*</span></span>
                <Button variant="outlined" fullWidth className="material-return__picker" aria-labelledby="material-return-reason-label material-return-reason-value" aria-haspopup="dialog" disabled={saving} onClick={() => { setReasonDraft(reason); setReasonOpen(true); }}>
                  <span id="material-return-reason-value">{reason || "Select reason"}</span>
                </Button>
                {errors.reason && <span className="material-return__error" role="alert">{errors.reason}</span>}
              </div>
              <Input size="free" type="textarea" label="Remarks" required={reason === "Others"} placeholder="Enter remarks" value={remarks} maxLength={900} disabled={saving}
                onChange={(event) => { setRemarks(event.target.value); setErrors((current) => ({ ...current, remarks: undefined })); }}
                validationState={errors.remarks ? "error" : undefined} validationMessage={errors.remarks} />
            </div>
          </div>
        </DetailSection>

        <DetailSection title="Return summary" className="po-step__card">
          <div className="po-step__summary">
            <div className="po-step__summary-block">
              <span className="po-step__muted">Vendor</span>
              <span className="po-step__summary-value">{receipt?.vendorSnapshot?.name || "—"}</span>
            </div>
            <div className="po-step__rows">
              {selectedLines.map((line) => <div className="po-step__row" key={line.key}>
                <span className="po-step__muted">{line.name}</span>
                <span>{quantities[line.key] ? `${formatQty(quantities[line.key])} ${line.unit}` : "—"}</span>
              </div>)}
            </div>
            <div className="po-step__summary-block">
              <span className="po-step__muted">Reason</span>
              <span className={reason ? "po-step__summary-value" : "po-step__summary-empty"}>{reason || "Not selected"}</span>
            </div>
            <span className="po-step__muted">Returned quantities are deducted from this site&apos;s stock.</span>
          </div>
        </DetailSection>
      </div>}

      <footer className="po-step__footer material-return__footer">
        {step === 1 ? <>
          <strong className="material-return__count">{selected.length} selected</strong>
          <Button variant="contained" disabled={!selected.length} onClick={() => setStep(2)}>Continue</Button>
        </> : <>
          <Button variant="outlined" disabled={saving} onClick={() => setStep(1)}>Back</Button>
          <Button variant="contained" disabled={saving || !selectedLines.length} state={saving ? "running" : undefined} onClick={submit}>Confirm return</Button>
        </>}
      </footer>
    </div>

    <Dialog
      open={reasonOpen}
      size="xs"
      onClose={() => setReasonOpen(false)}
      title="Add reason for return"
      closeLabel="Close"
      actions={<>
        <Button variant="outlined" onClick={() => setReasonOpen(false)}>Cancel</Button>
        <Button variant="contained" disabled={!reasonDraft} onClick={() => { setReason(reasonDraft); setErrors((current) => ({ ...current, reason: undefined })); setReasonOpen(false); }}>Confirm</Button>
      </>}
    >
      <fieldset className="material-return__reasons">
        <legend className="material-return__sr-only">Reason for return</legend>
        {REASONS.map((option) => <RadioButton key={option} className="material-return__reason" name="material-return-reason" value={option} checked={reasonDraft === option} onChange={() => setReasonDraft(option)} label={option} />)}
      </fieldset>
    </Dialog>
  </div>;
}

function MaterialName({ line }) {
  return <span className="material-return__name">
    <span className="po-step__material-avatar material-return__avatar" aria-hidden="true"><Icon variant="universal-material" size="md" gradient="primary" /></span>
    <span className="material-return__name-text"><strong>{line.name}</strong>{line.brand && <span>{line.brand}</span>}</span>
  </span>;
}
