import { useEffect, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Checkbox from "../../Components/atoms/Checkbox/Checkbox";
import Input from "../../Components/atoms/Input/Input";
import DialogModal from "../../Components/molecules/DialogModal/DialogModal";
import { EMPTY_DELIVERY_FILTERS, PO_STATUS_OPTIONS } from "./deliveryFilters";
import "./DeliveryFilterModal.css";

const SECTIONS = [
  { id: "status", label: "PO Status" },
  { id: "month", label: "Month" }
];

export default function DeliveryFilterModal({ open, filters, onClose, onApply }) {
  const [section, setSection] = useState("status");
  const [draft, setDraft] = useState(filters);

  // Unapplied changes are dropped when the dialog is reopened.
  useEffect(() => {
    if (!open) return;
    setDraft(filters);
    setSection("status");
  }, [open, filters]);

  const invalidRange = Boolean(draft.startDate && draft.endDate && draft.endDate < draft.startDate);

  const toggleStatus = (status) => setDraft((current) => ({
    ...current,
    statuses: current.statuses.includes(status)
      ? current.statuses.filter((value) => value !== status)
      : [...current.statuses, status]
  }));

  return (
    <DialogModal
      open={open}
      onClose={onClose}
      title="Filters"
      width="var(--dialog-modal-width-lg)"
      className="delivery-filter"
      footer={<>
        <Button variant="outlined" onClick={() => onApply(EMPTY_DELIVERY_FILTERS)}>Clear All</Button>
        <Button variant="contained" disabled={invalidRange} onClick={() => onApply(draft)}>Apply</Button>
      </>}
    >
      <div className="delivery-filter__layout">
        <nav className="delivery-filter__nav" aria-label="Filter types">
          {SECTIONS.map(({ id, label }) => (
            <button key={id} type="button" className="delivery-filter__nav-item" aria-current={section === id ? "true" : undefined} onClick={() => setSection(id)}>{label}</button>
          ))}
        </nav>

        {section === "status" ? (
          <fieldset className="delivery-filter__panel">
            <legend className="delivery-filter__legend">PO Status</legend>
            {PO_STATUS_OPTIONS.map(({ value, label }) => (
              <label key={value} className="delivery-filter__option">
                <Checkbox checked={draft.statuses.includes(value)} onChange={() => toggleStatus(value)} />
                {label}
              </label>
            ))}
          </fieldset>
        ) : (
          <fieldset className="delivery-filter__panel">
            <legend className="delivery-filter__legend">Expected delivery</legend>
            <div className="delivery-filter__dates">
              <Input size="free" type="date" label="Start date" value={draft.startDate} max={draft.endDate || undefined} onChange={(event) => setDraft((current) => ({ ...current, startDate: event.target.value }))} />
              <Input
                size="free"
                type="date"
                label="End date"
                value={draft.endDate}
                min={draft.startDate || undefined}
                onChange={(event) => setDraft((current) => ({ ...current, endDate: event.target.value }))}
                validationState={invalidRange ? "error" : undefined}
                validationMessage={invalidRange ? "End date must be on or after the start date." : undefined}
              />
            </div>
          </fieldset>
        )}
      </div>
    </DialogModal>
  );
}
