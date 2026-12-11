import React from "react";
import { Tooltip } from "@mui/material";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Button from "../../Components/atoms/Button/Button";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import RadioButton from "../../Components/atoms/RadioButton/RadioButton";
import { IndentStatusChip } from "./CreatePurchaseOrderStep1";
import "./CreatePurchaseOrder.css";

const NEW_OPTION = "__new__";
const money = (value) => `\u20b9${value.toFixed(2)}`;
const MAX_ATTACHMENTS = 10;
const ATTACHMENT_TYPES = "image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/webm,video/quicktime,application/pdf";
const emptyVendor = { name: "", contactName: "", email: "", phone: "", address: "" };
const emptyBilling = { label: "", address: "", gstin: "" };

export default function CreatePurchaseOrderStep2({ embedded = false, item, firstItem, quantity, orderAmount, subtotal, tax, discountAmount, poNumber, setPoNumber, financialYear, vendor, setVendor, vendors, billingAddresses, optionsLoading, onCreateVendor, onCreateBillingAddress, saving, deliveryMode, setDeliveryMode, deliveryDate, setDeliveryDate, deliveryAddress, setDeliveryAddress, billingAddressId, setBillingAddressId, remarks, setRemarks, agreed, setAgreed, attachments, setAttachments, onSubmit, onBack }) {
  const fileInputRef = React.useRef(null);
  const selectedVendor = vendors.find((entry) => entry._id === vendor);
  const [vendorDialogOpen, setVendorDialogOpen] = React.useState(false);
  const [vendorSaving, setVendorSaving] = React.useState(false);
  const [vendorForm, setVendorForm] = React.useState(emptyVendor);
  const [billingDialogOpen, setBillingDialogOpen] = React.useState(false);
  const [billingSaving, setBillingSaving] = React.useState(false);
  const [billingForm, setBillingForm] = React.useState(emptyBilling);
  const canSubmit = !saving && !optionsLoading && poNumber.trim() && vendor && deliveryDate && deliveryAddress.trim() && billingAddressId && agreed;

  const changeDeliveryMode = (mode) => {
    setDeliveryMode(mode);
    setDeliveryAddress(mode === "vendor" ? selectedVendor?.address || "" : item.locationId?.address || "");
  };
  const changeVendor = (vendorId) => {
    setVendor(vendorId);
    if (deliveryMode === "vendor") setDeliveryAddress(vendors.find((entry) => entry._id === vendorId)?.address || "");
  };

  const createVendor = async () => {
    if (!vendorForm.name.trim() || vendorSaving) return;
    setVendorSaving(true);
    try {
      const created = await onCreateVendor({ ...vendorForm, name: vendorForm.name.trim() });
      if (created) {
        setVendor(created._id);
        if (deliveryMode === "vendor") setDeliveryAddress(created.address || "");
        setVendorForm(emptyVendor);
        setVendorDialogOpen(false);
      }
    } finally {
      setVendorSaving(false);
    }
  };

  const createBillingAddress = async () => {
    if (!billingForm.label.trim() || !billingForm.address.trim() || billingSaving) return;
    setBillingSaving(true);
    try {
      const created = await onCreateBillingAddress({
        label: billingForm.label.trim(),
        address: billingForm.address.trim(),
        ...(billingForm.gstin.trim() ? { gstin: billingForm.gstin.trim().toUpperCase() } : {})
      });
      if (created) {
        setBillingAddressId(created._id);
        setBillingForm(emptyBilling);
        setBillingDialogOpen(false);
      }
    } finally {
      setBillingSaving(false);
    }
  };

  const addFiles = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    setAttachments((current) => [...current, ...files].slice(0, MAX_ATTACHMENTS));
  };

  return (
    <div className={`po-step${embedded ? " po-step--embedded" : ""}`}>
      <div className="po-step__inner">
        <header className="po-step__header">
          <RoundIconButton icon="arrow-back" aria-label="Back to purchase order details" onClick={onBack} disabled={saving} />
          <div>
            <p className="po-step__eyebrow">Create purchase order / Step 2 of 2</p>
            <h1 className="po-step__title">Add details of Order</h1>
          </div>
        </header>

        <div className="po-step__indent-bar">
          <span className="po-step__muted">Linked Indent</span>
          <strong className="po-step__indent-id">{item.id}</strong>
          <IndentStatusChip status={item.status} />
          <span>{item.locationId?.name || ""}</span>
          <span className="po-step__draft">{financialYear ? `Draft PO · FY ${financialYear}` : "Draft PO"}</span>
        </div>

        <div className="po-step__grid">
          <DetailSection title="Order & delivery details" className="po-step__card">
            <div className="po-step__form">
              <Input size="free" required label="Purchase Order ID" value={poNumber} maxLength={40} placeholder={optionsLoading ? "Loading…" : "Enter purchase order ID"} onChange={(event) => setPoNumber(event.target.value)} />
              <Input size="free" select required label="Vendor" value={vendor} onChange={(event) => (event.target.value === NEW_OPTION ? setVendorDialogOpen(true) : changeVendor(event.target.value))} disabled={optionsLoading} validationMessage={optionsLoading ? "Loading registered vendors…" : !vendors.length ? "No vendors yet. Choose “Add new vendor”." : vendor ? undefined : "Choose a registered supplier for this order"}>
                <option value="" disabled>Select vendor</option>
                {vendors.map((entry) => <option key={entry._id} value={entry._id}>{entry.name}</option>)}
                <option value={NEW_OPTION}>+ Add new vendor</option>
              </Input>

              <fieldset className="po-step__deliver-to">
                <legend className="po-step__label">Deliver to</legend>
                <div className="po-step__radios">
                  <RadioButton name="po-deliver-to" value="site" checked={deliveryMode === "site"} onChange={() => changeDeliveryMode("site")} label="Direct to site" />
                  <RadioButton name="po-deliver-to" value="vendor" checked={deliveryMode === "vendor"} onChange={() => changeDeliveryMode("vendor")} label="Vendor address" />
                </div>
              </fieldset>

              <Input size="free" type="date" required label="Expected Delivery" value={deliveryDate} onChange={(event) => setDeliveryDate(event.target.value)} />
              <Input size="free" required label="Delivery Address" placeholder={deliveryMode === "vendor" ? "Vendor delivery address" : "Enter site delivery address"} value={deliveryAddress} maxLength={1000} onChange={(event) => setDeliveryAddress(event.target.value)} />

              <Input size="free" select required label="Billing Address" value={billingAddressId} onChange={(event) => (event.target.value === NEW_OPTION ? setBillingDialogOpen(true) : setBillingAddressId(event.target.value))} disabled={optionsLoading} validationMessage={!optionsLoading && !billingAddresses.length ? "No billing addresses yet. Choose “Add new billing address”." : undefined}>
                <option value="" disabled>Select billing address</option>
                {billingAddresses.map((entry) => <option key={entry._id} value={entry._id}>{`${entry.label} — ${entry.address}`}</option>)}
                <option value={NEW_OPTION}>+ Add new billing address</option>
              </Input>
              <Input size="free" type="textarea" label="Remarks" placeholder="Enter notes for vendor" value={remarks} maxLength={5000} onChange={(event) => setRemarks(event.target.value)} />

              <div className="po-step__attachments">
                <span className="po-step__label" id="po-step-attachments-label">Attachment</span>
                <input ref={fileInputRef} hidden type="file" multiple accept={ATTACHMENT_TYPES} onChange={addFiles} />
                <Button variant="outlined" fullWidth border={false} bgColor="var(--gray-100)" aria-describedby="po-step-attachments-label" disabled={saving || attachments.length >= MAX_ATTACHMENTS} onClick={() => fileInputRef.current?.click()}>+ Add quotation</Button>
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
          </DetailSection>

          <DetailSection title="Purchase summary" className="po-step__card">
            <div className="po-step__summary">
              <div className="po-step__summary-block">
                <span className="po-step__muted">Vendor</span>
                <span className={selectedVendor ? "po-step__summary-value" : "po-step__summary-empty"}>{selectedVendor?.name || "Not selected"}</span>
              </div>
              <div className="po-step__summary-block">
                <span className="po-step__muted">Requested material</span>
                <strong className="po-step__summary-value">{firstItem ? `${firstItem.materialName} · ${quantity} ${firstItem.unit}` : "—"}</strong>
              </div>
              <div className="po-step__rows">
                <SummaryRow label="Subtotal" value={money(subtotal)} />
                <SummaryRow label="CGST + SGST" value={money(tax)} />
                <SummaryRow label="Discount" value={money(discountAmount)} />
              </div>
              <div className="po-step__total">
                <strong>Order amount</strong>
                <strong className="po-step__amount">{money(orderAmount)}</strong>
              </div>
              <label className="po-step__agree"><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />I agree to the terms &amp; conditions</label>
              <span className="po-step__muted">Add or review vendor terms before creating the PO.</span>
            </div>
          </DetailSection>
        </div>

        <BottomActionBar align="between" aria-label="Purchase order actions">
          <Tooltip title="Under development" arrow><span><Button variant="outlined" aria-disabled="true" onClick={(event) => event.preventDefault()}>Save to draft</Button></span></Tooltip>
          <Button variant="contained" onClick={onSubmit} disabled={!canSubmit} state={saving ? "running" : undefined}>Create Purchase Order</Button>
        </BottomActionBar>
      </div>

      <Dialog
        open={vendorDialogOpen}
        onClose={() => !vendorSaving && setVendorDialogOpen(false)}
        title="Add vendor"
        actions={<>
          <Button variant="outlined" disabled={vendorSaving} onClick={() => setVendorDialogOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={vendorSaving || !vendorForm.name.trim()} state={vendorSaving ? "running" : undefined} onClick={createVendor}>Save vendor</Button>
        </>}
      >
        <Input size="free" autoFocus required label="Vendor name" value={vendorForm.name} onChange={(event) => setVendorForm((current) => ({ ...current, name: event.target.value }))} />
        <Input size="free" label="Contact name" value={vendorForm.contactName} onChange={(event) => setVendorForm((current) => ({ ...current, contactName: event.target.value }))} />
        <Input size="free" type="email" label="Email" value={vendorForm.email} onChange={(event) => setVendorForm((current) => ({ ...current, email: event.target.value }))} />
        <Input size="free" type="tel" label="Phone" value={vendorForm.phone} onChange={(event) => setVendorForm((current) => ({ ...current, phone: event.target.value }))} />
        <Input size="free" type="textarea" label="Address" value={vendorForm.address} onChange={(event) => setVendorForm((current) => ({ ...current, address: event.target.value }))} />
      </Dialog>

      <Dialog
        open={billingDialogOpen}
        onClose={() => !billingSaving && setBillingDialogOpen(false)}
        title="Add billing address"
        actions={<>
          <Button variant="outlined" disabled={billingSaving} onClick={() => setBillingDialogOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={billingSaving || !billingForm.label.trim() || !billingForm.address.trim()} state={billingSaving ? "running" : undefined} onClick={createBillingAddress}>Save address</Button>
        </>}
      >
        <Input size="free" autoFocus required label="Label" placeholder="e.g. Registered office" maxLength={100} value={billingForm.label} onChange={(event) => setBillingForm((current) => ({ ...current, label: event.target.value }))} />
        <Input size="free" type="textarea" required label="Address" maxLength={1000} value={billingForm.address} onChange={(event) => setBillingForm((current) => ({ ...current, address: event.target.value }))} />
        <Input size="free" label="GSTIN" maxLength={15} value={billingForm.gstin} onChange={(event) => setBillingForm((current) => ({ ...current, gstin: event.target.value }))} />
      </Dialog>
    </div>
  );
}

function SummaryRow({ label, value }) {
  return <div className="po-step__row"><span className="po-step__muted">{label}</span><span>{value}</span></div>;
}
