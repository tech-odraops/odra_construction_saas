import React from "react";
import axios from "../../utils/axiosInstance";
import usePopup from "../../contexts/usePopup";
import CreatePurchaseOrderStep1 from "./CreatePurchaseOrderStep1";
import CreatePurchaseOrderStep2 from "./CreatePurchaseOrderStep2";

const idOf = (value) => (value && typeof value === "object" ? value._id : value);
const errorMessage = (error) => error?.response?.data?.message || error?.message || "Please try again.";

const dateInput = (value) => (value ? String(value).slice(0, 10) : "");
const capitalize = (value) => (value ? value[0].toUpperCase() + value.slice(1) : "");

// The form header shows the indent; when editing, it comes from the purchase order.
const indentOf = (order) => ({
  id: order.indentId?.indentNumber || "Not linked",
  status: capitalize(order.indentId?.status),
  locationId: order.locationId
});

// Pass `item` (an indent) to create a purchase order, or `order` (a loaded open PO) to edit one.
// The server only lets an open PO change its vendor, dates, remarks and attachments, so the rest is read-only.
export default function CreatePurchaseOrder({ embedded = false, item: indent, order = null, step, onStepChange, onBack, onCreated, onUpdated }) {
  const { showPopup } = usePopup();
  const editing = Boolean(order);
  const item = editing ? indentOf(order) : indent;
  const firstItem = editing ? order.items?.[0] : item.items?.[0];
  const remainingQuantity = firstItem && !editing
    ? Math.max(0, firstItem.requestedQuantity - (firstItem.allocatedQuantity || 0) - (firstItem.deliveredQuantity || 0))
    : 0;
  const [quantity, setQuantity] = React.useState(String(editing ? firstItem?.orderedQuantity ?? "" : remainingQuantity));
  const [unitPrice, setUnitPrice] = React.useState(String(order?.items?.[0]?.unitPrice ?? ""));
  const [discount, setDiscount] = React.useState(String(order?.items?.[0]?.discountPercent ?? ""));
  const [taxRate, setTaxRate] = React.useState(String(order?.items?.[0]?.gstRate ?? 0));
  const [additionalDiscount, setAdditionalDiscount] = React.useState(String(order?.additionalDiscount ?? 0));
  const [roundOff, setRoundOff] = React.useState(Boolean(order?.roundOff));
  const [vendor, setVendor] = React.useState(idOf(order?.vendorId) || "");
  const [deliveryDate, setDeliveryDate] = React.useState(dateInput(order?.deliveryDate));
  const [expectedPaymentDate, setExpectedPaymentDate] = React.useState(dateInput(order?.expectedPaymentDate));
  const [deliveryAddress, setDeliveryAddress] = React.useState(editing ? order.deliveryAddress || "" : item.locationId?.address || "");
  const [billingAddressId, setBillingAddressId] = React.useState(order?.billingAddress?.billingAddressId || "");
  const [remarks, setRemarks] = React.useState(order?.notes || "");
  const [agreed, setAgreed] = React.useState(editing);
  const [attachments, setAttachments] = React.useState(order?.attachments || []);
  const [vendors, setVendors] = React.useState(editing ? [{ _id: idOf(order.vendorId), name: order.vendorSnapshot?.name || order.vendorId?.name || "" }] : []);
  const [billingAddresses, setBillingAddresses] = React.useState(editing ? [{ ...order.billingAddress, _id: order.billingAddress?.billingAddressId }] : []);
  const [optionsLoading, setOptionsLoading] = React.useState(true);
  const [poNumberPreview, setPoNumberPreview] = React.useState("");
  const [poNumber, setPoNumber] = React.useState(order?.poNumber || "");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    // The billing address and number of an existing PO are fixed, so only the vendors are needed.
    if (editing) {
      axios.get("/inventory/vendors")
        .then(({ data }) => {
          if (!active) return;
          // Keeps the PO's own vendor in the list even when it is no longer active.
          setVendors((current) => [...current, ...(data.vendors || []).filter((entry) => !current.some((own) => own._id === entry._id))]
            .sort((a, b) => a.name.localeCompare(b.name)));
        })
        .catch((error) => {
          if (active) showPopup({ variant: "error", title: "Vendors could not be loaded", message: errorMessage(error) });
        })
        .finally(() => { if (active) setOptionsLoading(false); });
      return () => { active = false; };
    }
    Promise.allSettled([
      axios.get("/inventory/vendors"),
      axios.get("/inventory/billing-addresses"),
      axios.get("/inventory/purchase-orders/next-number")
    ]).then(([vendorResult, billingResult, numberResult]) => {
      if (!active) return;
      if (vendorResult.status === "fulfilled") setVendors(vendorResult.value.data.vendors || []);
      else showPopup({ variant: "error", title: "Vendors could not be loaded", message: errorMessage(vendorResult.reason) });
      if (billingResult.status === "fulfilled") {
        const addresses = billingResult.value.data.billingAddresses || [];
        setBillingAddresses(addresses);
        if (addresses.length === 1) setBillingAddressId(addresses[0]._id);
      } else {
        showPopup({ variant: "error", title: "Billing addresses could not be loaded", message: errorMessage(billingResult.reason) });
      }
      // The number is only a preview; the server assigns the final one.
      if (numberResult.status === "fulfilled") {
        setPoNumberPreview(numberResult.value.data.poNumber || "");
        setPoNumber((current) => current || numberResult.value.data.poNumber || "");
      }
      setOptionsLoading(false);
    });
    return () => { active = false; };
  }, [editing, showPopup]);

  // An existing PO shows the totals the server saved.
  const totals = editing ? {
    subtotal: order.subtotal,
    taxable: order.totalTaxableValue,
    tax: order.taxAmount,
    discount: order.totalDiscount + order.additionalDiscount,
    amount: order.totalAmount
  } : null;
  const qty = Number(quantity) || 0;
  const price = Number(unitPrice) || 0;
  const discountPct = Math.min(100, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, qty * price * (1 - discountPct / 100));
  const tax = taxable * (Number(taxRate) || 0) / 100;
  const orderAmount = Math.max(0, taxable + tax - (Number(additionalDiscount) || 0));
  const lineValid = editing || Boolean(firstItem) && qty > 0 && qty <= remainingQuantity && unitPrice !== "" && Number(unitPrice) >= 0;

  const createVendor = async (vendorDetails) => {
    try {
      const { data } = await axios.post("/inventory/vendors", vendorDetails);
      setVendors((current) => [...current, data.vendor].sort((a, b) => a.name.localeCompare(b.name)));
      showPopup({ variant: "success", title: "Vendor added", message: "The vendor is ready to use on this purchase order." });
      return data.vendor;
    } catch (error) {
      showPopup({ variant: "error", title: "Vendor could not be added", message: errorMessage(error) });
      return null;
    }
  };

  const createBillingAddress = async (addressDetails) => {
    try {
      const { data } = await axios.post("/inventory/billing-addresses", addressDetails);
      setBillingAddresses((current) => [...current, data.billingAddress]);
      showPopup({ variant: "success", title: "Billing address added", message: "The address is ready to use on this purchase order." });
      return data.billingAddress;
    } catch (error) {
      showPopup({ variant: "error", title: "Billing address could not be added", message: errorMessage(error) });
      return null;
    }
  };

  const saveChanges = async () => {
    if (saving) return;
    const keptIds = attachments.filter((file) => file._id).map((file) => file._id);
    const removedIds = (order.attachments || []).map((file) => file._id).filter((id) => !keptIds.includes(id));
    const body = new FormData();
    if (vendor !== idOf(order.vendorId)) body.append("vendorId", vendor);
    body.append("deliveryDate", deliveryDate);
    body.append("expectedPaymentDate", expectedPaymentDate);
    body.append("notes", remarks.trim());
    if (removedIds.length) body.append("removeAttachmentIds", JSON.stringify(removedIds));
    attachments.filter((file) => !file._id).forEach((file) => body.append("attachments", file));

    setSaving(true);
    try {
      await axios.patch(`/inventory/purchase-orders/${encodeURIComponent(order._id)}`, body);
      showPopup({ variant: "success", title: "Purchase order updated", message: `Your changes to ${order.poNumber} are saved.` });
      await onUpdated?.();
    } catch (error) {
      showPopup({ variant: "error", title: "Purchase order could not be updated", message: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  const submitPurchaseOrder = async () => {
    if (saving) return;
    if (!lineValid || !vendor || !deliveryDate || !deliveryAddress.trim() || !billingAddressId || !agreed) {
      showPopup({
        variant: "error",
        title: "Purchase order details required",
        message: "Choose a vendor and billing address, enter the delivery address and date, agree to the terms, and enter a valid quantity and unit price."
      });
      return;
    }

    const payload = {
      indentId: item._id,
      status: "open",
      termsAccepted: true,
      vendorId: vendor,
      deliverTo: "site",
      deliveryDate,
      // Optional; the Founder is reminded 3 days before.
      ...(expectedPaymentDate ? { expectedPaymentDate } : {}),
      deliveryAddress: deliveryAddress.trim(),
      billingAddressId,
      // Only send an ID the user changed; otherwise the server assigns the next one.
      ...(poNumber.trim() && poNumber.trim() !== poNumberPreview ? { poNumber: poNumber.trim() } : {}),
      notes: remarks.trim(),
      additionalDiscount: Number(additionalDiscount) || 0,
      roundOff,
      items: [{
        materialId: idOf(firstItem.materialId),
        orderedQuantity: qty,
        unitPrice: Number(unitPrice),
        discountPercent: discountPct,
        gstRate: Number(taxRate) || 0
      }]
    };
    let body = payload;
    if (attachments.length) {
      body = new FormData();
      Object.entries(payload).forEach(([key, value]) => body.append(key, key === "items" ? JSON.stringify(value) : String(value)));
      attachments.forEach((file) => body.append("attachments", file));
    }

    setSaving(true);
    try {
      const { data } = await axios.post("/inventory/purchase-orders", body);
      showPopup({
        variant: "success",
        title: "Purchase order created",
        message: `${data.purchaseOrder?.poNumber || "The purchase order"} is now available in Deliveries.`
      });
      await onCreated?.();
    } catch (error) {
      showPopup({ variant: "error", title: "Purchase order could not be created", message: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  if (step === 2) {
    return <CreatePurchaseOrderStep2
      embedded={embedded}
      editing={editing}
      item={item}
      lines={editing ? order.items : [{ ...firstItem, orderedQuantity: qty }]}
      orderAmount={totals?.amount ?? (roundOff ? Math.round(orderAmount) : orderAmount)}
      tax={totals?.tax ?? tax}
      discountAmount={totals?.discount ?? qty * price * discountPct / 100 + (Number(additionalDiscount) || 0)}
      subtotal={totals?.subtotal ?? qty * price}
      poNumber={poNumber}
      setPoNumber={setPoNumber}
      vendor={vendor}
      setVendor={setVendor}
      vendors={vendors}
      billingAddresses={billingAddresses}
      optionsLoading={optionsLoading}
      onCreateVendor={createVendor}
      onCreateBillingAddress={createBillingAddress}
      saving={saving}
      deliveryDate={deliveryDate}
      setDeliveryDate={setDeliveryDate}
      expectedPaymentDate={expectedPaymentDate}
      setExpectedPaymentDate={setExpectedPaymentDate}
      deliveryAddress={deliveryAddress}
      setDeliveryAddress={setDeliveryAddress}
      billingAddressId={billingAddressId}
      setBillingAddressId={setBillingAddressId}
      remarks={remarks}
      setRemarks={setRemarks}
      agreed={agreed}
      setAgreed={setAgreed}
      attachments={attachments}
      setAttachments={setAttachments}
      onSubmit={editing ? saveChanges : submitPurchaseOrder}
      onBack={onBack}
    />;
  }

  return <CreatePurchaseOrderStep1 embedded={embedded} editing={editing} extraLines={editing ? order.items.slice(1) : []} item={item} firstItem={firstItem} remainingQuantity={remainingQuantity} canContinue={lineValid} quantity={quantity} setQuantity={setQuantity} unitPrice={unitPrice} setUnitPrice={setUnitPrice} discount={discount} setDiscount={setDiscount} taxRate={taxRate} setTaxRate={setTaxRate} additionalDiscount={additionalDiscount} setAdditionalDiscount={setAdditionalDiscount} roundOff={roundOff} setRoundOff={setRoundOff} taxable={totals?.taxable ?? taxable} tax={totals?.tax ?? tax} orderAmount={totals?.amount ?? orderAmount} onBack={onBack} onNext={() => onStepChange(2)} />;
}
