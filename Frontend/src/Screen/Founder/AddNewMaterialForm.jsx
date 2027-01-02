import { useEffect, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Input from "../../Components/atoms/Input/Input";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import usePopup from "../../contexts/usePopup";
import axios from "../../utils/axiosInstance";
import MaterialCatalogField from "./MaterialCatalogField";
import SuggestionField from "./SuggestionField";
import "./CreatePurchaseOrder.css";
import "./AddNewMaterialForm.css";

const GST_RATES = ["0", "5", "12", "18", "28"];
// Extra details without their own material field; saved in the material's specifications.
const SPEC_FIELDS = ["variant", "length", "breadth", "diameter", "height", "weight"];

// Fields each optional details dialog edits.
const DETAIL_GROUPS = {
  stock: { title: "Stock Details", fields: ["openingQuantity", "minStockLevel", "estimatedQuantity"] },
  financial: { title: "Financial Details", fields: ["unitPrice", "hsnCode", "defaultGstRate"] },
  additional: { title: "Additional Details", fields: ["brand", ...SPEC_FIELDS, "color"] },
};

const emptyForm = () => ({
  name: "",
  specNotes: "",
  unit: "nos",
  category: "",
  itemCode: "",
  openingQuantity: "",
  minStockLevel: "",
  estimatedQuantity: "",
  unitPrice: "",
  defaultGstRate: "",
  hsnCode: "",
  brand: "",
  color: "",
  ...Object.fromEntries(SPEC_FIELDS.map((name) => [name, ""])),
});

// "" stays undefined (field left out); anything else must be a number >= 0.
const toNumber = (value) => (value === "" ? undefined : Number(value));
const isValidAmount = (value) => value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0);
const pickFields = (source, fields) => Object.fromEntries(fields.map((name) => [name, source[name]]));

// Adds a material (POST /inventory/materials) with a stock row at this location, so it can be
// picked straight away in the indent. A material the company already has is added to this location.
export default function AddNewMaterialForm({ locationId, onBack, onSaved }) {
  const { showPopup } = usePopup();
  const [form, setForm] = useState(emptyForm);
  // The standard material picked from the suggestions; its units and HSN codes become choices.
  const [picked, setPicked] = useState(null);
  const [categories, setCategories] = useState([]);
  const [dialog, setDialog] = useState("");
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    axios.get("/inventory/materials/categories")
      .then(({ data }) => { if (active) setCategories((data.categories || []).map((name) => ({ name }))); })
      // The list only helps fill the field; typing a category still works without it.
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const setField = (name, value) => setForm((current) => ({ ...current, [name]: value }));
  const field = (name) => ({ value: form[name], onChange: (event) => setField(name, event.target.value) });
  const draftField = (name) => ({
    value: draft[name] ?? "",
    onChange: (event) => setDraft((current) => ({ ...current, [name]: event.target.value })),
  });

  const unitOptions = picked?.units.length > 1 ? picked.units : null;
  const hsnOptions = picked?.hsnCodes.length > 1 ? picked.hsnCodes : null;

  const pickMaterial = (item) => {
    setPicked(item);
    setForm((current) => ({
      ...current,
      name: item.name,
      category: item.category,
      unit: item.units[0] || current.unit,
      // The HSN code doubles as the item code.
      itemCode: item.hsnCodes[0] || current.itemCode,
      hsnCode: item.hsnCodes[0] || current.hsnCode,
    }));
  };

  // A material another site already added: reuse its details, but not its stock or price.
  const pickCompanyMaterial = (material) => {
    setPicked(null);
    setForm((current) => ({
      ...current,
      name: material.name,
      unit: material.unit,
      category: material.category || "",
      itemCode: material.itemCode || "",
      specNotes: material.specNotes || "",
      hsnCode: material.hsnCode || "",
      defaultGstRate: material.defaultGstRate == null ? "" : String(material.defaultGstRate),
      brand: material.brand || "",
      color: material.color || "",
      ...Object.fromEntries(SPEC_FIELDS.map((name) => [name, String(material.specifications?.[name] ?? "")])),
    }));
  };

  const changeName = (name) => {
    setField("name", name);
    if (picked && name !== picked.name) setPicked(null);
  };

  const openDialog = (key) => {
    setDraft(pickFields(form, DETAIL_GROUPS[key].fields));
    setDialog(key);
  };
  const confirmDialog = () => {
    setForm((current) => ({ ...current, ...draft }));
    setDialog("");
  };
  const hasDetails = (key) => DETAIL_GROUPS[key].fields.some((name) => String(form[name]).trim() !== "");

  const save = async (createNew) => {
    if (saving) return;
    if (!form.name.trim() || !form.unit.trim()) {
      setError("Enter the material name and UOM.");
      return;
    }
    const amounts = ["openingQuantity", "unitPrice", "minStockLevel", "estimatedQuantity"];
    if (!amounts.every((name) => isValidAmount(form[name]))) {
      setError("Quantities and prices must be zero or more.");
      return;
    }
    if (Number(form.openingQuantity || 0) > 0 && form.unitPrice === "") {
      setError("Enter a unit price in Financial Details for the opening stock.");
      return;
    }

    setSaving(createNew ? "new" : "save");
    setError("");
    const optional = (value) => value.trim() || undefined;
    const specifications = Object.fromEntries(
      SPEC_FIELDS.map((name) => [name, form[name].trim()]).filter(([, value]) => value)
    );
    try {
      const { data } = await axios.post("/inventory/materials", {
        name: form.name.trim(),
        unit: form.unit.trim(),
        category: optional(form.category),
        itemCode: optional(form.itemCode),
        specNotes: optional(form.specNotes),
        brand: optional(form.brand),
        color: optional(form.color),
        hsnCode: optional(form.hsnCode),
        defaultUnitPrice: toNumber(form.unitPrice),
        defaultGstRate: form.defaultGstRate === "" ? undefined : Number(form.defaultGstRate),
        specifications: Object.keys(specifications).length ? specifications : undefined,
        stock: {
          locationId,
          openingQuantity: toNumber(form.openingQuantity) ?? 0,
          unitPrice: toNumber(form.unitPrice),
          minStockLevel: toNumber(form.minStockLevel),
          estimatedQuantity: toNumber(form.estimatedQuantity),
        },
      });
      if (data.existingMaterial) {
        showPopup({
          variant: "success",
          title: "Material added",
          message: `Your company already uses ${data.material.name}. Its saved details were kept.`,
        });
      }
      onSaved({ material: data.material, stockItem: data.stockItem }, { createNew });
      if (createNew) {
        setForm(emptyForm());
        setPicked(null);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Material could not be saved. Please try again.");
    } finally {
      setSaving("");
    }
  };

  const unit = form.unit.trim();
  const closeDialog = () => setDialog("");
  const cancelConfirm = (
    <>
      <Button variant="outlined" onClick={closeDialog}>Cancel</Button>
      <Button variant="contained" onClick={confirmDialog}>Confirm</Button>
    </>
  );

  return (
    <div className="po-step po-step--embedded add-material">
      <div className="po-step__inner">
        <FormStepHeader title="Add New Material" backLabel="Back to material list" backDisabled={Boolean(saving)} onBack={onBack} />

        {error && <p className="add-material__error" role="alert">{error}</p>}

        <div className="add-material__layout">
          <form
            id="add-new-material-form"
            className="add-material__card add-material__form"
            onSubmit={(event) => {
              event.preventDefault();
              save(false);
            }}
          >
            <MaterialCatalogField value={form.name} onChange={changeName} onPick={pickMaterial} onPickCompany={pickCompanyMaterial} />
            <Input size="free" label="Specifications" placeholder="Mention brand, color, size etc." maxLength={2000} {...field("specNotes")} />
            <div className="add-material__fields">
              {unitOptions ? (
                <Input select size="free" required label="UOM" {...field("unit")}>
                  {unitOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                </Input>
              ) : (
                <Input size="free" required label="UOM" placeholder="nos" maxLength={30} {...field("unit")} />
              )}
              <SuggestionField
                label="Category"
                listLabel="Categories"
                maxLength={100}
                options={categories}
                value={form.category}
                onChange={(category) => setField("category", category)}
              />
            </div>
            {hsnOptions ? (
              <Input
                select
                size="free"
                label="Item code"
                value={form.itemCode}
                onChange={(event) => setForm((current) => ({ ...current, itemCode: event.target.value, hsnCode: event.target.value }))}
              >
                {hsnOptions.map((option) => <option key={option} value={option}>{option}</option>)}
              </Input>
            ) : (
              <Input size="free" label="Item code" placeholder="Enter" maxLength={50} {...field("itemCode")} />
            )}
          </form>

          <DetailSection flush title="Add Additional details (Optional)" className="add-material__extras">
            {Object.entries(DETAIL_GROUPS).map(([key, group]) => (
              <button key={key} type="button" className="add-material__extra" disabled={Boolean(saving)} onClick={() => openDialog(key)}>
                <span>{group.title}</span>
                {hasDetails(key) && <span className="add-material__extra-meta">Added</span>}
                <Icon variant={hasDetails(key) ? "pencil" : "plus-math"} size="sm" gradient={null} className="add-material__extra-icon" />
              </button>
            ))}
          </DetailSection>
        </div>

        <BottomActionBar aria-label="Add material actions" className="add-material__actions">
          <Button variant="outlined" size="compact" onClick={() => save(true)} disabled={Boolean(saving)} state={saving === "new" ? "running" : undefined}>
            Save &amp; Create New
          </Button>
          <Button type="submit" form="add-new-material-form" variant="contained" size="compact" disabled={Boolean(saving)} state={saving === "save" ? "running" : undefined}>
            {saving === "save" ? "Saving…" : "Save"}
          </Button>
        </BottomActionBar>
      </div>

      <Dialog open={dialog === "stock"} onClose={closeDialog} title="Add Stock Details" closeLabel="Close stock details" size="sm" actions={cancelConfirm}>
        <Input size="free" type="number" min="0" step="any" label="In Stock Quantity" aria-label={`In stock quantity${unit ? ` in ${unit}` : ""}`} placeholder="Enter" suffix={unit} {...draftField("openingQuantity")} />
        <Input size="free" type="number" min="0" step="any" label="Min. stock to maintain" aria-label={`Minimum stock to maintain${unit ? ` in ${unit}` : ""}`} placeholder="Enter" suffix={unit} {...draftField("minStockLevel")} />
        <Input size="free" type="number" min="0" step="any" label="Estimated quantity" aria-label={`Estimated quantity for this site${unit ? ` in ${unit}` : ""}`} placeholder="Enter" suffix={unit} {...draftField("estimatedQuantity")} />
      </Dialog>

      <Dialog
        open={dialog === "financial"}
        onClose={closeDialog}
        title="Add Financial Details"
        closeLabel="Close financial details"
        size="sm"
        actions={<Button variant="contained" onClick={confirmDialog}>Done</Button>}
      >
        <Input size="free" type="number" min="0" step="any" label="Unit Price" aria-label={`Unit price in rupees${unit ? ` per ${unit}` : ""}`} placeholder="₹ Enter" suffix={unit} {...draftField("unitPrice")} />
        {hsnOptions ? (
          <Input select size="free" label="HSN" {...draftField("hsnCode")}>
            {hsnOptions.map((option) => <option key={option} value={option}>{option}</option>)}
          </Input>
        ) : (
          <Input size="free" label="HSN" placeholder="Enter" maxLength={20} {...draftField("hsnCode")} />
        )}
        <Input select size="free" label="GST" {...draftField("defaultGstRate")}>
          <option value="">Select</option>
          {GST_RATES.map((rate) => <option key={rate} value={rate}>{rate}%</option>)}
        </Input>
      </Dialog>

      <Dialog open={dialog === "additional"} onClose={closeDialog} title="Add Additional Details" closeLabel="Close additional details" size="sm" actions={cancelConfirm}>
        <fieldset className="add-material__group">
          <legend>Brand</legend>
          <div className="add-material__fields add-material__fields--pair">
            <Input size="free" label="Brand name" placeholder="Enter" maxLength={100} {...draftField("brand")} />
            <Input size="free" label="Variant" placeholder="Enter" maxLength={100} {...draftField("variant")} />
          </div>
        </fieldset>
        <fieldset className="add-material__group">
          <legend>Dimensions</legend>
          <div className="add-material__fields add-material__fields--pair">
            <Input size="free" label="Length" placeholder="Enter" maxLength={50} {...draftField("length")} />
            <Input size="free" label="Breadth" placeholder="Enter" maxLength={50} {...draftField("breadth")} />
            <Input size="free" label="Diameter" placeholder="Enter" maxLength={50} {...draftField("diameter")} />
            <Input size="free" label="Height" placeholder="Enter" maxLength={50} {...draftField("height")} />
          </div>
        </fieldset>
        <fieldset className="add-material__group">
          <legend>Weight &amp; Colour</legend>
          <div className="add-material__fields add-material__fields--pair">
            <Input size="free" label="Weight" placeholder="Enter" maxLength={50} {...draftField("weight")} />
            <Input size="free" label="Colour" placeholder="Enter" maxLength={100} {...draftField("color")} />
          </div>
        </fieldset>
      </Dialog>
    </div>
  );
}
