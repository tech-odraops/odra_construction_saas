import { useEffect, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Input from "../../Components/atoms/Input/Input";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import axios from "../../utils/axiosInstance";
import "./CreatePurchaseOrder.css";
import "./AddNewMaterialForm.css";

const GST_RATES = ["0", "5", "12", "18", "28"];

const emptyForm = () => ({
  name: "",
  specNotes: "",
  unit: "nos",
  category: "",
  itemCode: "",
  openingQuantity: "",
  unitPrice: "",
  minStockLevel: "",
  estimatedQuantity: "",
  defaultUnitPrice: "",
  defaultGstRate: "",
  hsnCode: "",
  brand: "",
  color: "",
  size: "",
});

// "" stays undefined (field left out); anything else must be a number >= 0.
const toNumber = (value) => (value === "" ? undefined : Number(value));
const isValidAmount = (value) => value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0);

// Adds a catalogue material (POST /inventory/materials) with a stock row at this location,
// so it can be picked straight away in the indent.
export default function AddNewMaterialForm({ locationId, eyebrow = "Create Indent", onBack, onSaved }) {
  const [form, setForm] = useState(emptyForm);
  const [categories, setCategories] = useState([]);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    axios.get("/inventory/materials/categories")
      .then(({ data }) => { if (active) setCategories(data.categories || []); })
      // The list only helps fill the field; typing a category still works without it.
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const field = (name) => ({
    value: form[name],
    onChange: (event) => setForm((current) => ({ ...current, [name]: event.target.value })),
  });

  const save = async (createNew) => {
    if (saving) return;
    if (!form.name.trim() || !form.unit.trim()) {
      setError("Enter the material name and UOM.");
      return;
    }
    const amounts = ["openingQuantity", "unitPrice", "minStockLevel", "estimatedQuantity", "defaultUnitPrice"];
    if (!amounts.every((name) => isValidAmount(form[name]))) {
      setError("Quantities and prices must be zero or more.");
      return;
    }
    if (Number(form.openingQuantity || 0) > 0 && form.unitPrice === "") {
      setError("Enter a unit price for the opening stock.");
      return;
    }

    setSaving(createNew ? "new" : "save");
    setError("");
    const optional = (value) => value.trim() || undefined;
    try {
      const { data } = await axios.post("/inventory/materials", {
        name: form.name.trim(),
        unit: form.unit.trim(),
        category: optional(form.category),
        itemCode: optional(form.itemCode),
        specNotes: optional(form.specNotes),
        brand: optional(form.brand),
        color: optional(form.color),
        size: optional(form.size),
        hsnCode: optional(form.hsnCode),
        defaultUnitPrice: toNumber(form.defaultUnitPrice),
        defaultGstRate: form.defaultGstRate === "" ? undefined : Number(form.defaultGstRate),
        stock: {
          locationId,
          openingQuantity: toNumber(form.openingQuantity) ?? 0,
          unitPrice: toNumber(form.unitPrice),
          minStockLevel: toNumber(form.minStockLevel),
          estimatedQuantity: toNumber(form.estimatedQuantity),
        },
      });
      onSaved({ material: data.material, stockItem: data.stockItem }, { createNew });
      if (createNew) setForm(emptyForm());
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Material could not be saved. Please try again.");
    } finally {
      setSaving("");
    }
  };

  return (
    <div className="po-step po-step--embedded add-material">
      <div className="po-step__inner">
        <FormStepHeader eyebrow={eyebrow} title="Add New Material" backLabel="Back to material list" backDisabled={Boolean(saving)} onBack={onBack} />

        {error && <p className="add-material__error" role="alert">{error}</p>}

        <form
          id="add-new-material-form"
          className="add-material__form"
          onSubmit={(event) => {
            event.preventDefault();
            save(false);
          }}
        >
          <Input size="free" required label="Material Name" placeholder="Enter Name of Material" maxLength={200} {...field("name")} />
          <Input size="free" label="Specifications (Optional)" placeholder="Mention brand, color, size etc" maxLength={2000} {...field("specNotes")} />
          <Input size="free" required label="UOM" placeholder="nos" maxLength={30} {...field("unit")} />
          <Input size="free" label="Category" placeholder="Select category" list="add-material-categories" maxLength={100} {...field("category")} />
          <datalist id="add-material-categories">
            {categories.map((category) => <option key={category} value={category} />)}
          </datalist>
          <Input size="free" label="Item code" placeholder="Enter" maxLength={50} {...field("itemCode")} />

          <div className="add-material__sections">
            <DetailSection collapsible defaultExpanded={false} title="Stock Details">
              <div className="add-material__fields">
                <Input size="free" type="number" min="0" step="any" label="Opening stock" placeholder="0" {...field("openingQuantity")} />
                <Input size="free" type="number" min="0" step="any" label="Unit price" placeholder="Required with opening stock" {...field("unitPrice")} />
                <Input size="free" type="number" min="0" step="any" label="Minimum stock alert" {...field("minStockLevel")} />
                <Input size="free" type="number" min="0" step="any" label="Estimated quantity" {...field("estimatedQuantity")} />
              </div>
            </DetailSection>
            <DetailSection collapsible defaultExpanded={false} title="Financial Details">
              <div className="add-material__fields">
                <Input size="free" type="number" min="0" step="any" label="Default unit price" {...field("defaultUnitPrice")} />
                <Input select size="free" label="GST rate" {...field("defaultGstRate")}>
                  <option value="">Not set</option>
                  {GST_RATES.map((rate) => <option key={rate} value={rate}>{rate}%</option>)}
                </Input>
                <Input size="free" label="HSN code" maxLength={20} {...field("hsnCode")} />
              </div>
            </DetailSection>
            <DetailSection collapsible defaultExpanded={false} title="Additional Details">
              <div className="add-material__fields">
                <Input size="free" label="Brand" maxLength={100} {...field("brand")} />
                <Input size="free" label="Colour" maxLength={100} {...field("color")} />
                <Input size="free" label="Size" maxLength={100} {...field("size")} />
              </div>
            </DetailSection>
          </div>
        </form>

        <BottomActionBar aria-label="Add material actions" className="add-material__actions">
          <Button variant="outlined" size="compact" onClick={() => save(true)} disabled={Boolean(saving)} state={saving === "new" ? "running" : undefined}>
            Save &amp; Create New
          </Button>
          <Button type="submit" form="add-new-material-form" variant="contained" size="compact" disabled={Boolean(saving)} state={saving === "save" ? "running" : undefined}>
            {saving === "save" ? "Saving…" : "Save"}
          </Button>
        </BottomActionBar>
      </div>
    </div>
  );
}
