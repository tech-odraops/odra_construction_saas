import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { useMediaQuery } from "@mui/material";
import RemoveCircleOutlineRoundedIcon from "@mui/icons-material/RemoveCircleOutlineRounded";
import AddIcon from "@mui/icons-material/Add";
import Button from "../../Components/atoms/Button/Button";
import Checkbox from "../../Components/atoms/Checkbox/Checkbox";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Input from "../../Components/atoms/Input/Input";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import AddNewMaterialForm from "./AddNewMaterialForm";
import { selectUserId } from "../../redux/slices/authSlice";
import axios from "../../utils/axiosInstance";
import "./CreatePurchaseOrder.css";
import "./CreateIndentWorkflow.css";

// An indent holds one material for now; turn on when indents take several.
const MULTI_ITEM_INDENTS = false;
const getMaterialId = (item) => item?.materialId?._id || item?.materialId || "";
const getRowKey = (item) => String(getMaterialId(item) || `custom-${item?._id || item?.name || "stock"}`);
const isCatalogMaterial = (item) => Boolean(getMaterialId(item));
const getSpecs = (item) => item?.materialId?.specifications || {};
const getName = (item) => String(item?.materialId?.name || item?.name || "Material");
const getCode = (item) => String(item?.materialId?.itemCode || getSpecs(item).itemCode || getSpecs(item).code || item?.materialId?.code || item?.code || "—");
const getBrand = (item) => String(item?.materialId?.brand || getSpecs(item).brand || item?.brand || "");
const getColor = (item) => String(item?.materialId?.color || getSpecs(item).color || item?.color || "");
const getUnit = (item) => item?.materialId?.unit || item?.unit || "";
const formatQuantity = (value) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(value || 0));

export default function CreateIndentWorkflow({ embedded = false, locationId, initialIndent, onBack, onCreated }) {
  const currentUserId = useSelector(selectUserId);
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
  const [indentId, setIndentId] = useState(initialIndent?.indentNumber || "");
  const [indentIdLoading, setIndentIdLoading] = useState(!initialIndent);
  const [projectId, setProjectId] = useState("");
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState("");
  const [assignedTo, setAssignedTo] = useState(String(initialIndent?.assignedTo?._id || initialIndent?.assignedTo || ""));
  const [notes, setNotes] = useState("");
  const [addingMaterial, setAddingMaterial] = useState(false);
  const isPhone = useMediaQuery((theme) => theme.breakpoints.down("md"));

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
        const locationProjectId = String(data.location?.projectId?._id || data.location?.projectId || "");
        setProjectId(locationProjectId);
        if (!locationProjectId) setMembersLoading(false);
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
        if (!active) return;
        setError(requestError.response?.data?.message || "Project inventory could not be loaded.");
        setMembersLoading(false);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [initialIndent, locationId]);

  // Suggest the next indent ID (org prefix + counter). The user can keep or change it.
  useEffect(() => {
    if (initialIndent) return undefined;
    let active = true;
    setIndentIdLoading(true);
    axios.get("/inventory/indents/next-number")
      .then(({ data }) => {
        if (active && data?.indentNumber) setIndentId((current) => current || data.indentNumber);
      })
      .catch(() => {
        // Leave the field empty; the user can still type an ID.
      })
      .finally(() => { if (active) setIndentIdLoading(false); });
    return () => { active = false; };
  }, [initialIndent]);

  // People who can be assigned: the project's Founder and its Site Engineers.
  useEffect(() => {
    if (!projectId) return undefined;
    let active = true;
    setMembersLoading(true);
    setMembersError("");
    axios.get(`/projects/${encodeURIComponent(projectId)}`)
      .then(({ data }) => {
        if (!active) return;
        const project = data?.project || {};
        const seen = new Set();
        const list = [project.contractor, ...(Array.isArray(project.siteEngineers) ? project.siteEngineers : [])]
          .filter((member) => member && typeof member === "object" && member._id)
          .filter((member) => {
            const id = String(member._id);
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          })
          .map((member) => ({ id: String(member._id), name: member.name || member.email || "Team member" }));
        setMembers(list);
        setAssignedTo((current) => {
          if (current && list.some((member) => member.id === current)) return current;
          const self = list.find((member) => member.id === String(currentUserId || ""));
          return self ? self.id : list[0]?.id || "";
        });
      })
      .catch((requestError) => {
        if (active) setMembersError(requestError.response?.data?.message || "Project members could not be loaded. The indent will be assigned to you.");
      })
      .finally(() => { if (active) setMembersLoading(false); });
    return () => { active = false; };
  }, [projectId, currentUserId]);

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

  // An indent holds one material for now, so picking one replaces the previous pick.
  const toggleItem = (item) => {
    const id = getRowKey(item);
    setSelected((current) => (current[id] ? {} : { [id]: true }));
    setQuantities((current) => ({ ...current, [id]: current[id] || "1" }));
  };

  const submit = async () => {
    if (saving) return;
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
        indentNumber: indentId.trim(),
        assignedTo: assignedTo || undefined,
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

  const stepTitle = step === 1 ? "Select Material" : step === 2 ? "Add Quantity" : isPhone ? "Add details of Indent" : "Indent Details";
  const goBack = () => step > 1 ? setStep((current) => current - 1) : onBack();

  // A newly created material joins the list as the selected one, ready for its quantity.
  const handleMaterialSaved = ({ material, stockItem }, { createNew }) => {
    const row = stockItem ? { ...stockItem, materialId: material } : { _id: material._id, materialId: material, availableQuantity: 0 };
    const id = getRowKey(row);
    setInventory((current) => [...current.filter((item) => getRowKey(item) !== id), row]);
    setSelected({ [id]: true });
    setQuantities((current) => ({ ...current, [id]: current[id] || "1" }));
    if (!createNew) setAddingMaterial(false);
  };

  if (addingMaterial) {
    return <AddNewMaterialForm locationId={locationId} onBack={() => setAddingMaterial(false)} onSaved={handleMaterialSaved} />;
  }

  return (
    <div className={`po-step${embedded ? " po-step--embedded" : ""} create-indent`}>
      <div className="po-step__inner">
        <FormStepHeader eyebrow={isPhone ? `Create Indent Step ${step}/3` : `Create Indent / Step ${step} of 3`} title={stepTitle} backLabel={step > 1 ? "Previous indent step" : "Back to materials"} backDisabled={saving} onBack={goBack} />

        {error && <p className="create-indent__error" role="alert">{error}</p>}

        <div className="create-indent__body">
          {step === 1 && <>
            <div className="create-indent__filters">
              <Input size="free" type="search" icon="search" aria-label="Search materials" placeholder="Search materials..." value={search} onChange={(event) => setSearch(event.target.value)} />
              <Input select size="free" aria-label="Sort materials" value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="">Sort By</option><option value="name">Name</option><option value="itemCode">Item Code</option><option value="brand">Brand</option><option value="color">Color</option><option value="stock">Stock</option></Input>
              <Input select size="free" aria-label="Filter by item code" value={itemCodeFilter} onChange={(event) => setItemCodeFilter(event.target.value)}><option value="">Item Code</option>{filterOptions.codes.map((value) => <option key={value} value={value}>{value}</option>)}</Input>
              <Input select size="free" aria-label="Filter by brand" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}><option value="">Brand</option>{filterOptions.brands.map((value) => <option key={value} value={value}>{value}</option>)}</Input>
              <Input select size="free" aria-label="Filter by color" value={colorFilter} onChange={(event) => setColorFilter(event.target.value)}><option value="">Color</option>{filterOptions.colors.map((value) => <option key={value} value={value}>{value}</option>)}</Input>
            </div>
            <Button variant="outlined" size="compact" className="create-indent__add-new" onClick={() => setAddingMaterial(true)} disabled={loading}>+ Add New Material</Button>
            <DetailSection flush title="Project Inventory" meta={`${selectedItems.length} selected`} aria-busy={loading}>
              {loading ? <p className="create-indent__empty po-step__muted">Loading project inventory…</p> : visibleItems.length ? visibleItems.map((item) => {
                const id = getRowKey(item);
                return <label className={`create-indent__material${selected[id] ? " is-selected" : ""}`} key={item._id || id}>
                  <Checkbox checked={Boolean(selected[id])} onChange={() => toggleItem(item)} aria-label={`Select ${getName(item)}`} />
                  <span className="po-step__material-text"><strong>{getName(item)}</strong><span className="po-step__muted">{getBrand(item) || getSpecs(item).category || item.materialId?.category || item.companyName || item.supplierName || "Material"}</span></span>
                  <span className="po-step__muted">Item code: {getCode(item)} | UOM: {getUnit(item)}</span>
                  <span className="po-step__muted">In Stock: {formatQuantity(item.availableQuantity)} {getUnit(item)}</span>
                </label>;
              }) : <p className="create-indent__empty po-step__muted">No materials are stocked at this project.</p>}
            </DetailSection>
          </>}

          {step === 2 && isPhone && <section className="create-indent__phone-quantities" aria-labelledby="create-indent-quantity-title">
            <div className="create-indent__phone-heading">
              <div>
                <h2 id="create-indent-quantity-title">Additional details on Material</h2>
                <p>Now add remarks on each material</p>
              </div>
              <Button variant="outlined" border={false} iconOnly icon="pencil" aria-label={remarksOpen ? "Hide remarks" : "Add remarks"} aria-pressed={remarksOpen} onClick={() => setRemarksOpen((open) => !open)} />
            </div>
            {selectedItems.map((item) => {
              const id = getRowKey(item);
              return <article className="create-indent__phone-item" key={id}>
                <div className="create-indent__phone-item-top">
                  <div className="po-step__material-text">
                    <strong>{getName(item)}</strong>
                    <span className="po-step__muted">{getBrand(item) || getSpecs(item).category || item.materialId?.category || "Material"}</span>
                  </div>
                  <Button className="create-indent__remove" variant="outlined" border={false} iconOnly aria-label={`Remove ${getName(item)}`} onClick={() => setSelected((current) => ({ ...current, [id]: false }))} style={{ color: "var(--palette-error-main)" }}>
                    <RemoveCircleOutlineRoundedIcon />
                  </Button>
                </div>
                <div className="create-indent__phone-stock po-step__muted">
                  <span>In stock : {formatQuantity(item.availableQuantity)} {getUnit(item)}</span>
                  <span>Bal. Estimated Qty : {formatQuantity(item.totalQuantity)} {getUnit(item)}</span>
                </div>
                <Input size="free" required type="number" min="0.01" step="any" aria-label={`Quantity of ${getName(item)} in ${getUnit(item)}`} placeholder="Enter quantity" suffix={getUnit(item)} value={quantities[id] || ""} onChange={(event) => setQuantities((current) => ({ ...current, [id]: event.target.value }))} />
                {remarksOpen && <Input size="free" aria-label={`Remark for ${getName(item)}`} placeholder="Add a remark (optional)" value={itemRemarks[id] || ""} onChange={(event) => setItemRemarks((current) => ({ ...current, [id]: event.target.value }))} />}
              </article>;
            })}
            {MULTI_ITEM_INDENTS && <button type="button" className="create-indent__add-more" onClick={() => { setError(""); setStep(1); }}><AddIcon aria-hidden="true" />Add More Material</button>}
          </section>}

          {step === 2 && !isPhone && <DetailSection title="Additional details on Material" icon={<Icon variant="universal-material" size="sm" gradient="primary" />}>
            <div className="create-indent__items">
              {selectedItems.map((item) => {
                const id = getRowKey(item);
                return <article className="create-indent__item" key={id}>
                  <div className="po-step__material">
                    <span className="po-step__material-avatar" aria-hidden="true"><Icon variant="universal-material" size="lg" gradient="primary" /></span>
                    <div className="po-step__material-text">
                      <strong>{getName(item)}</strong>
                      <span className="po-step__muted">{getBrand(item) || getSpecs(item).category || item.materialId?.category || "Material"} | UOM: {getUnit(item)}</span>
                      <span className="po-step__muted">In stock <b>{formatQuantity(item.availableQuantity)} {getUnit(item)}</b> | Bal. estimated qty <b>{formatQuantity(item.totalQuantity)} {getUnit(item)}</b></span>
                    </div>
                    <Button className="create-indent__remove" variant="outlined" border={false} iconOnly icon="multiply" aria-label={`Remove ${getName(item)}`} onClick={() => setSelected((current) => ({ ...current, [id]: false }))} />
                  </div>
                  <div className="po-step__form po-step__form--divided">
                    <Input size="free" required type="number" min="0.01" step="any" label={`Qty (${getUnit(item)})`} value={quantities[id] || ""} onChange={(event) => setQuantities((current) => ({ ...current, [id]: event.target.value }))} />
                    {remarksOpen && <Input size="free" label="Remark" placeholder="Add a remark (optional)" value={itemRemarks[id] || ""} onChange={(event) => setItemRemarks((current) => ({ ...current, [id]: event.target.value }))} />}
                  </div>
                </article>;
              })}
            </div>
            <div className="create-indent__section-actions">
              {MULTI_ITEM_INDENTS && <Button variant="outlined" size="compact" onClick={() => { setError(""); setStep(1); }}>+ Add More Material</Button>}
              <Button variant="outlined" size="compact" aria-expanded={remarksOpen} onClick={() => setRemarksOpen((open) => !open)}>{remarksOpen ? "Hide remarks" : "Add remarks"}</Button>
            </div>
          </DetailSection>}

          {step === 3 && <DetailSection title="Indent Details">
            <div className="po-step__form">
              <Input size="free" required label="Indent ID" name="indentNumber" value={indentId} onChange={(event) => setIndentId(event.target.value)} placeholder={indentIdLoading ? "Loading next indent ID…" : "Enter indent ID"} maxLength={30} />
              <Input
                select
                size="free"
                label="Assigned to"
                name="assignedTo"
                value={assignedTo}
                onChange={(event) => setAssignedTo(event.target.value)}
                disabled={membersLoading || Boolean(membersError) || !members.length}
                validationState={membersError ? "error" : undefined}
                validationMessage={membersError || undefined}
              >
                {membersLoading && <option value="">Loading team…</option>}
                {!membersLoading && !members.length && <option value="">Assigned to you</option>}
                {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
              </Input>
              <Input size="free" type="date" label="Delivery date" value={requiredDate} onChange={(event) => setRequiredDate(event.target.value)} />
              <Input size="free" type="textarea" label="Remarks" placeholder="Enter remarks" value={notes} onChange={(event) => setNotes(event.target.value)} />
              <div className="po-step__attachments">
                <span className="po-step__label">Attachment</span>
                {isPhone ? (
                  <div className="create-indent__attach-box" aria-disabled="true">
                    <span className="create-indent__attach-title">+ Add Attachments</span>
                    <span className="po-step__muted">Attachments are not available yet.</span>
                  </div>
                ) : <>
                  <Button variant="outlined" fullWidth border={false} bgColor="var(--gray-100)" disabled>+ Add attachments</Button>
                  <span className="po-step__muted">Attachments are not available yet.</span>
                </>}
              </div>
            </div>
          </DetailSection>}
        </div>

        <BottomActionBar aria-label="Indent actions" className="create-indent__actions">
          {!isPhone && <Button variant="outlined" size="compact" onClick={goBack} disabled={saving}>Back</Button>}
          {step === 1 && <Button variant="contained" size="compact" disabled={!selectedItems.length || loading} onClick={() => { setError(""); setStep(2); }}>Continue</Button>}
          {step === 2 && <Button variant="contained" size="compact" disabled={!selectedItems.length} onClick={() => { setError(""); setStep(3); }}>Next</Button>}
          {step === 3 && <Button variant="contained" size="compact" state={saving ? "running" : undefined} disabled={saving || !selectedItems.length} onClick={submit}>{saving ? "Creating…" : "Create Indent"}</Button>}
        </BottomActionBar>
      </div>
    </div>
  );
}
