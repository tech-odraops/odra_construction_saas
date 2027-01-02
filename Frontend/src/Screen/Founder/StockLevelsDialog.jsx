import { useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import usePopup from "../../contexts/usePopup";
import axios from "../../utils/axiosInstance";

const toText = (value) => (value == null ? "" : String(value));
const isValid = (value) => value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0);

// Edits the minimum stock alert and the estimated quantity of one material at one location.
// An empty field removes the value.
export default function StockLevelsDialog({ item, unit, materialId, locationId, onClose, onSaved }) {
  const { showPopup } = usePopup();
  const [form, setForm] = useState({
    minStockLevel: toText(item.minStockLevel),
    estimatedQuantity: toText(item.estimatedQuantity),
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const field = (name) => ({
    value: form[name],
    suffix: unit,
    disabled: saving,
    validationState: errors[name] ? "error" : undefined,
    validationMessage: errors[name],
    onChange: (event) => {
      const { value } = event.target;
      setForm((current) => ({ ...current, [name]: value }));
      setErrors((current) => ({ ...current, [name]: undefined }));
    },
  });

  const save = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextErrors = Object.fromEntries(
      Object.entries(form).filter(([, value]) => !isValid(value)).map(([name]) => [name, "Enter zero or more."])
    );
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      await axios.patch(`/inventory/locations/${encodeURIComponent(locationId)}/stock/${encodeURIComponent(materialId)}`, {
        minStockLevel: form.minStockLevel === "" ? null : Number(form.minStockLevel),
        estimatedQuantity: form.estimatedQuantity === "" ? null : Number(form.estimatedQuantity),
      });
      showPopup({ variant: "success", title: "Stock levels saved", message: `The levels for ${item.name} are updated.` });
      onSaved();
      onClose();
    } catch (error) {
      showPopup({ variant: "error", title: "Stock levels not saved", message: error.response?.data?.message || "Please try again." });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      title="Edit stock levels"
      closeLabel="Close stock levels"
      closeDisabled={saving}
      size="sm"
      actions={<>
        <Button variant="outlined" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button variant="contained" type="submit" form="stock-levels-form" disabled={saving} state={saving ? "running" : undefined}>{saving ? "Saving…" : "Save"}</Button>
      </>}
    >
      <form id="stock-levels-form" className="material-detail__levels" onSubmit={save} noValidate>
        <Input size="free" type="number" min="0" step="any" label="Min. stock to maintain" placeholder="Enter" {...field("minStockLevel")} />
        <Input size="free" type="number" min="0" step="any" label="Estimated quantity" placeholder="Enter" {...field("estimatedQuantity")} />
      </form>
    </Dialog>
  );
}
