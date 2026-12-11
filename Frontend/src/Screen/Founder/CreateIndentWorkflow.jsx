import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import Button from "../../Components/atoms/Button/Button";
import Checkbox from "../../Components/atoms/Checkbox/Checkbox";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Input from "../../Components/atoms/Input/Input";
import { selectUserName } from "../../redux/slices/authSlice";
import axios from "../../utils/axiosInstance";
import "./CreateIndentWorkflow.css";

const getMaterialId = (item) => item?.materialId?._id || item?.materialId || "";
const getRowKey = (item) => String(getMaterialId(item) || `custom-${item?._id || item?.name || "stock"}`);
const isCatalogMaterial = (item) => Boolean(getMaterialId(item));
const getSpecs = (item) => item?.materialId?.specifications || {};
const getName = (item) => String(item?.materialId?.name || item?.name || "Material");
const getCode = (item) => String(getSpecs(item).itemCode || getSpecs(item).code || item?.materialId?.code || item?.code || "—");
const getBrand = (item) => String(getSpecs(item).brand || item?.brand || "");
const getColor = (item) => String(getSpecs(item).color || item?.color || "");
const getUnit = (item) => item?.materialId?.unit || item?.unit || "";
const formatQuantity = (value) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(value || 0));

export default function CreateIndentWorkflow({ locationId, initialIndent, onBack, onCreated }) {
  const userName = useSelector(selectUserName);
  const [step, setStep] = useState(initialIndent ? 2 : 1);
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("");
  const [itemCodeFilter, setItemCodeFilter] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [colorFilter, setColorFilter] = useState("");
  const [selected, setSelected] = useState({});
  const [quantities, setQuantities] = useState({});
  const [itemRemarks, setItemRemarks] = useState({});
  const [remarksOpen, setRemarksOpen] = useState(false);
  const [requiredDate, setRequiredDate] = useState("");
  const [indentId, setIndentId] = useState(initialIndent?.indentId || "");
  const [assignedToName, setAssignedToName] = useState(initialIndent?.assignedToName || userName || "");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    axios.get(`/inventory/locations/${encodeURIComponent(locationId)}/inventory`)
      .then(({ data }) => {
        if (!active) return;
        const rowsByMaterial = new Map();
        (data.items || []).forEach((item) => {
          const id = getRowKey(item);
          const existing = rowsByMaterial.get(id);
          rowsByMaterial.set(id, existing && isCatalogMaterial(item)
            ? { ...existing, availableQuantity: Number(existing.availableQuantity || 0) + Number(item.availableQuantity || 0) }
            : item);
        });
        const rows = [...rowsByMaterial.values()];
        setInventory(rows);
        if (initialIndent) {
          const initialItems = initialIndent.items || [];
          setSelected(Object.fromEntries(initialItems.map((item) => [getRowKey(item), true])));
          setQuantities(Object.fromEntries(initialItems.map((item) => [getRowKey(item), String(item.requestedQuantity || "")])));
          setRequiredDate(initialIndent.requiredDate ? new Date(initialIndent.requiredDate).toISOString().slice(0, 10) : "");
          setNotes(initialIndent.notes || "");
        } else {
          setQuantities(Object.fromEntries(rows.map((item) => [getRowKey(item), "1"])));
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Project inventory could not be loaded.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [initialIndent, locationId]);

  const selectedItems = useMemo(
    () => inventory.filter((item) => selected[getRowKey(item)]),
    [inventory, selected]
  );

  const filterOptions = useMemo(() => ({
    codes: [...new Set(inventory.map(getCode).filter((value) => value && value !== "—"))].sort(),
    brands: [...new Set(inventory.map(getBrand).filter(Boolean))].sort(),
    colors: [...new Set(inventory.map(getColor).filter(Boolean))].sort()
  }), [inventory]);

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return inventory.filter((item) => {
      const matchesSearch = `${getName(item)} ${getSpecs(item).category || item.materialId?.category || ""} ${getUnit(item)}`.toLowerCase().includes(query);
      return matchesSearch && (!itemCodeFilter || getCode(item) === itemCodeFilter) && (!brandFilter || getBrand(item) === brandFilter) && (!colorFilter || getColor(item) === colorFilter);
    }).slice().sort((a, b) => {
      if (sortBy === "stock") return Number(b.availableQuantity || 0) - Number(a.availableQuantity || 0);
      if (sortBy === "itemCode") return getCode(a).localeCompare(getCode(b));
      if (sortBy === "brand") return getBrand(a).localeCompare(getBrand(b));
      if (sortBy === "color") return getColor(a).localeCompare(getColor(b));
      return getName(a).localeCompare(getName(b));
    });
  }, [brandFilter, colorFilter, inventory, itemCodeFilter, search, sortBy]);

  const toggleItem = (item) => {
    const id = getRowKey(item);
    setSelected((current) => ({ ...current, [id]: !current[id] }));
    setQuantities((current) => ({ ...current, [id]: current[id] || "1" }));
  };

  const submit = async () => {
    if (!indentId.trim()) {
      setError("Enter an indent ID.");
      return;
    }
    const invalid = selectedItems.some((item) => {
      const quantity = Number(quantities[getRowKey(item)]);
      return !Number.isFinite(quantity) || quantity <= 0;
    });
    if (invalid) {
      setError("Enter a quantity greater than zero for each selected material.");
      setStep(2);
      return;
    }
    setSaving(true);
    setError("");
    const itemNotes = selectedItems.map((item) => {
      const remark = itemRemarks[getRowKey(item)]?.trim();
      return remark ? `${getName(item)}: ${remark}` : "";
    }).filter(Boolean);
    try {
      await axios.post("/inventory/indents", {
        locationId,
        indentId: indentId.trim(),
        assignedToName: assignedToName.trim(),
        requiredDate: requiredDate || undefined,
        notes: [notes.trim(), ...itemNotes].filter(Boolean).join("\n"),
        items: selectedItems.map((item) => ({
          materialId: String(getMaterialId(item)),
          quantity: Number(quantities[getRowKey(item)])
        }))
      });
      await onCreated();
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Indent could not be created. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="create-indent" aria-labelledby="create-indent-title">
      <header className="create-indent__topbar">
        <Button className="create-indent__back" variant="outlined" iconOnly aria-label={step > 1 ? "Previous indent step" : "Back to materials"} onClick={() => step > 1 ? setStep((current) => current - 1) : onBack()}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M19 12H5m0 0 7-7m-7 7 7 7" /></svg></Button>
        <div className="create-indent__title"><p className="create-indent__eyebrow">Create Indent · Step {step}/3</p><h1 id="create-indent-title">{step === 1 ? "Select Material" : step === 2 ? "Add Quantity" : "Indent Details"}</h1></div>
      </header>

      {error && <p className="create-indent__error" role="alert">{error}</p>}

      {step === 1 && <>
        <div className="create-indent__filters">
          <label className="create-indent__search"><Icon variant="search" size="md" gradient={null} /><Input size="free" aria-label="Search materials" placeholder="Search materials..." value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="create-indent__sort"><Input select size="free" aria-label="Sort materials" value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="">Sort By</option><option value="name">Name</option><option value="itemCode">Item Code</option><option value="brand">Brand</option><option value="color">Color</option><option value="stock">Stock</option></Input></label>
          <label className="create-indent__sort"><Input select size="free" aria-label="Filter by item code" value={itemCodeFilter} onChange={(event) => setItemCodeFilter(event.target.value)}><option value="">Item Code</option>{filterOptions.codes.map((value) => <option key={value} value={value}>{value}</option>)}</Input></label>
          <label className="create-indent__sort"><Input select size="free" aria-label="Filter by brand" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}><option value="">Brand</option>{filterOptions.brands.map((value) => <option key={value} value={value}>{value}</option>)}</Input></label>
          <label className="create-indent__sort"><Input select size="free" aria-label="Filter by color" value={colorFilter} onChange={(event) => setColorFilter(event.target.value)}><option value="">Color</option>{filterOptions.colors.map((value) => <option key={value} value={value}>{value}</option>)}</Input></label>
        </div>
        <div className="create-indent__table" aria-busy={loading}>
          <div className="create-indent__table-title">Project Inventory</div>
          {loading ? <p className="create-indent__empty">Loading project inventory…</p> : visibleItems.length ? visibleItems.map((item) => {
            const id = getRowKey(item);
            return <label className={`create-indent__material${selected[id] ? " is-selected" : ""}`} key={item._id || id}>
              <Checkbox checked={Boolean(selected[id])} onChange={() => toggleItem(item)} aria-label={`Select ${getName(item)}`} />
              <span className="create-indent__material-name"><strong>{getName(item)}</strong><small>{getBrand(item) || getSpecs(item).category || item.materialId?.category || item.companyName || item.supplierName || "Material"}</small></span>
              <span className="create-indent__material-code"><small>Item code: {getCode(item)} | UOM: {getUnit(item)}</small></span>
              <span className="create-indent__material-stock"><small>In Stock: {formatQuantity(item.availableQuantity)} {getUnit(item)}</small></span>
            </label>;
          }) : <p className="create-indent__empty">{loading ? "Loading project inventory…" : "No materials are stocked at this project."}</p>}
        </div>
        <footer className="create-indent__footer"><strong>{selectedItems.length} selected</strong><Button variant="contained" size="compact" disabled={!selectedItems.length || loading} onClick={() => { setError(""); setStep(2); }}>Continue</Button></footer>
      </>}

      {step === 2 && <>
        <section className="create-indent__panel">
          <header className="create-indent__panel-heading"><div><h2>Additional details on Material</h2><p>Now add remarks on each material</p></div><Button className="create-indent__remarks-toggle" variant="outlined" iconOnly aria-label={remarksOpen ? "Hide material remarks" : "Add material remarks"} aria-expanded={remarksOpen} onClick={() => setRemarksOpen((open) => !open)}><Icon variant="pencil" size="button" gradient={null} /></Button></header>
          <div className="create-indent__quantity-list">
            {selectedItems.map((item) => {
              const id = getRowKey(item);
              return <article className="create-indent__quantity-row" key={id}>
                <div className="create-indent__quantity-icon"><Icon variant="universal-material" size="lg" gradient="primary" /></div>
                <div className="create-indent__quantity-name"><strong>{getName(item)}</strong><small>{getBrand(item) || getSpecs(item).category || item.materialId?.category || "Material"}</small></div>
                <div className="create-indent__stock-metrics"><div><small>In stock:</small><strong>{formatQuantity(item.availableQuantity)} {getUnit(item)}</strong></div><div><small>Bal. Estimated Qty:</small><strong>{formatQuantity(item.totalQuantity)} {getUnit(item)}</strong></div></div>
                <label className="create-indent__quantity-input"><Input size="free" type="number" min="0.01" step="any" value={quantities[id] || ""} onChange={(event) => setQuantities((current) => ({ ...current, [id]: event.target.value }))} aria-label={`Requested quantity for ${getName(item)}`} /><small>{getUnit(item)}</small></label>
                <Button className="create-indent__remove" variant="outlined" iconOnly aria-label={`Remove ${getName(item)}`} onClick={() => setSelected((current) => ({ ...current, [id]: false }))}>−</Button>
                {remarksOpen && <label className="create-indent__remark"><span>Remark for {getName(item)}</span><Input size="free" placeholder="Add a remark (optional)" value={itemRemarks[id] || ""} onChange={(event) => setItemRemarks((current) => ({ ...current, [id]: event.target.value }))} /></label>}
              </article>;
            })}
          </div>
        </section>
        <Button className="create-indent__more-material" variant="outlined" startIcon={<span aria-hidden="true">+</span>} onClick={() => { setError(""); setStep(1); }}>Add More Material</Button>
        <div className="create-indent__actions create-indent__actions--end"><Button variant="contained" size="compact" disabled={!selectedItems.length} onClick={() => { setError(""); setStep(3); }}>Next</Button></div>
      </>}

      {step === 3 && <>
        <section className="create-indent__panel create-indent__details-grid">
          <label><span>Indent ID*</span><Input size="free" name="indentId" value={indentId} onChange={(event) => setIndentId(event.target.value)} placeholder="Enter indent ID" required /></label>
          <label><span>Assigned to</span><Input size="free" name="assignedToName" value={assignedToName} onChange={(event) => setAssignedToName(event.target.value)} placeholder="Enter assignee name" maxLength={100} /></label>
          <label><span>Delivery date</span><Input size="free" type="date" value={requiredDate} onChange={(event) => setRequiredDate(event.target.value)} /></label>
          <label className="create-indent__notes"><span>Remarks</span><Input size="free" type="textarea" rows={2} placeholder="Enter remarks" value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
          <div className="create-indent__attachment-info">
            <strong>Attachment</strong>
            <Button className="create-indent__attachment-button" variant="outlined" disabled type="button">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
              Add Attachments
            </Button>
            <p>Attachments are not available yet.</p>
          </div>
        </section>
        <div className="create-indent__actions create-indent__actions--end"><Button variant="contained" size="compact" state={saving ? "running" : undefined} disabled={saving || !selectedItems.length} onClick={submit}>{saving ? "Submitting…" : "Next"}</Button></div>
      </>}
    </section>
  );
}
