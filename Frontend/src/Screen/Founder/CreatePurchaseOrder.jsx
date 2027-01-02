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

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

// Same line maths as the server, which has the final say.
const lineTotals = ({ quantity, unitPrice, discountPercent, gstRate }) => {
  const gross = (Number(quantity) || 0) * (Number(unitPrice) || 0);
  const discount = round2(gross * (Number(discountPercent) || 0) / 100);
  const taxable = round2(gross - discount);
  const tax = 2 * round2(taxable * (Number(gstRate) || 0) / 200);
  return { gross: round2(gross), discount, taxable, tax };
};

const orderTotals = (lines, { additionalDiscount, shippingCost, roundOff }) => {
  const totals = lines.map(lineTotals);
  const sum = (field) => round2(totals.reduce((total, line) => total + line[field], 0));
  const amount = round2(sum("taxable") + sum("tax") - additionalDiscount + shippingCost);
  return {
    subtotal: sum("gross"),
    taxable: sum("taxable"),
    tax: sum("tax"),
    discount: sum("discount") + additionalDiscount,
    amount: Math.max(0, roundOff ? Math.round(amount) : amount)
  };
};

// The most a PO line can order: its own quantity plus what the indent still needs. No limit without an indent.
const maxQuantityOf = (order, line) => {
  if (!order.indentId) return Infinity;
  const needed = order.indentId.status === "open"
    ? order.indentId.items?.find((entry) => String(entry.materialId) === String(idOf(line.materialId)))
    : null;
  if (!needed) return line.orderedQuantity;
  const remaining = needed.requestedQuantity - (needed.allocatedQuantity || 0) - (needed.deliveredQuantity || 0);
  return line.orderedQuantity + Math.max(0, remaining);
};

// Pass `item` (an indent) to create a purchase order, or `order` (a loaded open PO) to edit one.
// Everything except the materials, site and indent can change while the PO is open and has no GRN.
export default function CreatePurchaseOrder({ embedded = false, item: indent, order = null, step, onStepChange, onBack, onCreated, onUpdated }) {
  const { showPopup } = usePopup();
  const editing = Boolean(order);
  const item = editing ? indentOf(order) : indent;
  const firstItem = editing ? order.items?.[0] : item.items?.[0];
  const remainingQuantity = !firstItem ? 0 : editing
    ? maxQuantityOf(order, firstItem)
    : Math.max(0, firstItem.requestedQuantity - (firstItem.allocatedQuantity || 0) - (firstItem.deliveredQuantity || 0));
  const [quantity, setQuantity] = React.useState(String(editing ? firstItem?.orderedQuantity ?? "" : remainingQuantity));
  const [unitPrice, setUnitPrice] = React.useState(String(order?.items?.[0]?.unitPrice ?? ""));
  // The create form orders one material; an older PO can have more lines.
  const [extraLines, setExtraLines] = React.useState(() => (order?.items || []).slice(1).map((line) => ({
    ...line,
    quantity: String(line.orderedQuantity),
    unitPrice: String(line.unitPrice ?? ""),
    discountPercent: String(line.discountPercent ?? 0),
    gstRate: String(line.gstRate ?? 0),
    maxQuantity: maxQuantityOf(order, line)
  })));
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
  const [terms, setTerms] = React.useState(order?.termsAndConditions || "");
  const [paymentTerms, setPaymentTerms] = React.useState(order?.paymentTerms || "");
  const [agreed, setAgreed] = React.useState(editing);
  const [attachments, setAttachments] = React.useState(order?.attachments || []);
  const [vendors, setVendors] = React.useState(editing ? [{ _id: idOf(order.vendorId), name: order.vendorSnapshot?.name || order.vendorId?.name || "" }] : []);
  const [billingAddresses, setBillingAddresses] = React.useState(order?.billingAddress?.billingAddressId ? [{ ...order.billingAddress, _id: order.billingAddress.billingAddressId }] : []);
  const [optionsLoading, setOptionsLoading] = React.useState(true);
  const [poNumberPreview, setPoNumberPreview] = React.useState("");
  const [poNumber, setPoNumber] = React.useState(order?.poNumber || "");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    // When editing, keeps the PO's own vendor and address as saved, even if they were removed or changed since.
    const withOwn = (loaded) => (current) => [...current, ...loaded.filter((entry) => !current.some((own) => own._id === entry._id))];
    Promise.allSettled([
      axios.get("/inventory/vendors"),
      axios.get("/inventory/billing-addresses"),
      editing ? null : axios.get("/inventory/purchase-orders/next-number")
    ]).then(([vendorResult, billingResult, numberResult]) => {
      if (!active) return;
      if (vendorResult.status === "fulfilled") setVendors(withOwn(vendorResult.value.data.vendors || []));
      else showPopup({ variant: "error", title: "Vendors could not be loaded", message: errorMessage(vendorResult.reason) });
      if (billingResult.status === "fulfilled") {
        const addresses = billingResult.value.data.billingAddresses || [];
        setBillingAddresses(withOwn(addresses));
        if (!editing && addresses.length === 1) setBillingAddressId(addresses[0]._id);
      } else {
        showPopup({ variant: "error", title: "Billing addresses could not be loaded", message: errorMessage(billingResult.reason) });
      }
      // The number is only a preview; the server assigns the final one.
      if (!editing && numberResult.status === "fulfilled") {
        setPoNumberPreview(numberResult.value.data.poNumber || "");
        setPoNumber((current) => current || numberResult.value.data.poNumber || "");
      }
      setOptionsLoading(false);
    });
    return () => { active = false; };
  }, [editing, showPopup]);

  const editedLines = editing ? [{ ...firstItem, quantity, unitPrice, discountPercent: discount, gstRate: taxRate, maxQuantity: remainingQuantity }, ...extraLines] : [];
  const totals = editing ? orderTotals(editedLines, {
    additionalDiscount: Number(additionalDiscount) || 0,
    shippingCost: order.shippingCost || 0,
    roundOff
  }) : null;
  const qty = Number(quantity) || 0;
  const price = Number(unitPrice) || 0;
  const discountPct = Math.min(100, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, qty * price * (1 - discountPct / 100));
  const tax = taxable * (Number(taxRate) || 0) / 100;
  const orderAmount = Math.max(0, taxable + tax - (Number(additionalDiscount) || 0));
  const isLineValid = (line) => Number(line.quantity) > 0 && Number(line.quantity) <= line.maxQuantity && line.unitPrice !== "" && Number(line.unitPrice) >= 0;
  const lineValid = editing
    ? editedLines.every((line) => isLineValid(line) && Number(line.discountPercent) >= 0 && Number(line.discountPercent) <= 100) && Number(additionalDiscount) >= 0
    : Boolean(firstItem) && isLineValid({ quantity, unitPrice, maxQuantity: remainingQuantity });
  const changeExtraLine = (lineId, changes) => setExtraLines((current) => current.map((line) => (line._id === lineId ? { ...line, ...changes } : line)));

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
    const linesChanged = editedLines.some((line, index) => (
      Number(line.quantity) !== order.items[index].orderedQuantity
      || Number(line.unitPrice) !== order.items[index].unitPrice
      || Number(line.discountPercent) !== (order.items[index].discountPercent || 0)
      || Number(line.gstRate) !== (order.items[index].gstRate || 0)
    ));
    if (linesChanged) {
      body.append("items", JSON.stringify(editedLines.map((line) => ({
        materialId: idOf(line.materialId),
        orderedQuantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        discountPercent: Number(line.discountPercent) || 0,
        gstRate: Number(line.gstRate) || 0
      }))));
    }
    if ((Number(additionalDiscount) || 0) !== (order.additionalDiscount || 0)) body.append("additionalDiscount", Number(additionalDiscount) || 0);
    if (roundOff !== Boolean(order.roundOff)) body.append("roundOff", roundOff);
    if (poNumber.trim() !== order.poNumber) body.append("poNumber", poNumber.trim());
    if (deliveryAddress.trim() !== order.deliveryAddress) body.append("deliveryAddress", deliveryAddress.trim());
    if (billingAddressId !== order.billingAddress?.billingAddressId) body.append("billingAddressId", billingAddressId);
    if (vendor !== idOf(order.vendorId)) body.append("vendorId", vendor);
    body.append("deliveryDate", deliveryDate);
    body.append("expectedPaymentDate", expectedPaymentDate);
    body.append("notes", remarks.trim());
    if (terms.trim() !== (order.termsAndConditions || "")) body.append("termsAndConditions", terms.trim());
    if (paymentTerms.trim() !== (order.paymentTerms || "")) body.append("paymentTerms", paymentTerms.trim());
    if (removedIds.length) body.append("removeAttachmentIds", JSON.stringify(removedIds));
    attachments.filter((file) => !file._id).forEach((file) => body.append("attachments", file));

    setSaving(true);
    try {
      await axios.patch(`/inventory/purchase-orders/${encodeURIComponent(order._id)}`, body);
      showPopup({ variant: "success", title: "Purchase order updated", message: `Your changes to ${poNumber.trim()} are saved.` });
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
      termsAndConditions: terms.trim(),
      paymentTerms: paymentTerms.trim(),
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
      lines={editing ? editedLines.map((line) => ({ ...line, orderedQuantity: Number(line.quantity) })) : [{ ...firstItem, orderedQuantity: qty }]}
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
      terms={terms}
      setTerms={setTerms}
      paymentTerms={paymentTerms}
      setPaymentTerms={setPaymentTerms}
      agreed={agreed}
      setAgreed={setAgreed}
      attachments={attachments}
      setAttachments={setAttachments}
      onSubmit={editing ? saveChanges : submitPurchaseOrder}
      onBack={onBack}
    />;
  }

  return <CreatePurchaseOrderStep1 embedded={embedded} editing={editing} extraLines={extraLines} onExtraLineChange={changeExtraLine} item={item} firstItem={firstItem} remainingQuantity={remainingQuantity} canContinue={lineValid} quantity={quantity} setQuantity={setQuantity} unitPrice={unitPrice} setUnitPrice={setUnitPrice} discount={discount} setDiscount={setDiscount} taxRate={taxRate} setTaxRate={setTaxRate} additionalDiscount={additionalDiscount} setAdditionalDiscount={setAdditionalDiscount} roundOff={roundOff} setRoundOff={setRoundOff} taxable={totals?.taxable ?? taxable} tax={totals?.tax ?? tax} orderAmount={totals?.amount ?? orderAmount} onBack={onBack} onNext={() => onStepChange(2)} />;
}
