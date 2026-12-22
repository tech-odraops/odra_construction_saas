import React from "react";
import axios from "../../utils/axiosInstance";
import usePopup from "../../contexts/usePopup";
import CreatePurchaseOrderStep1 from "./CreatePurchaseOrderStep1";
import CreatePurchaseOrderStep2 from "./CreatePurchaseOrderStep2";

const idOf = (value) => (value && typeof value === "object" ? value._id : value);
const errorMessage = (error) => error?.response?.data?.message || error?.message || "Please try again.";

export default function CreatePurchaseOrder({ embedded = false, item, step, onStepChange, onBack, onCreated }) {
  const { showPopup } = usePopup();
  const firstItem = item.items?.[0];
  const remainingQuantity = firstItem
    ? Math.max(0, firstItem.requestedQuantity - (firstItem.allocatedQuantity || 0) - (firstItem.deliveredQuantity || 0))
    : 0;
  const [quantity, setQuantity] = React.useState(String(remainingQuantity));
  const [unitPrice, setUnitPrice] = React.useState("");
  const [discount, setDiscount] = React.useState("");
  const [taxRate, setTaxRate] = React.useState("0");
  const [additionalDiscount, setAdditionalDiscount] = React.useState("0");
  const [roundOff, setRoundOff] = React.useState(false);
  const [vendor, setVendor] = React.useState("");
  const [deliveryDate, setDeliveryDate] = React.useState("");
  const [expectedPaymentDate, setExpectedPaymentDate] = React.useState("");
  const [deliveryAddress, setDeliveryAddress] = React.useState(item.locationId?.address || "");
  const [billingAddressId, setBillingAddressId] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [agreed, setAgreed] = React.useState(false);
  const [attachments, setAttachments] = React.useState([]);
  const [vendors, setVendors] = React.useState([]);
  const [billingAddresses, setBillingAddresses] = React.useState([]);
  const [optionsLoading, setOptionsLoading] = React.useState(true);
  const [poNumberPreview, setPoNumberPreview] = React.useState("");
  const [poNumber, setPoNumber] = React.useState("");
  const [financialYear, setFinancialYear] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    let active = true;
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
        setFinancialYear(numberResult.value.data.financialYear || "");
      }
      setOptionsLoading(false);
    });
    return () => { active = false; };
  }, [showPopup]);

  const qty = Number(quantity) || 0;
  const price = Number(unitPrice) || 0;
  const discountPct = Math.min(100, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, qty * price * (1 - discountPct / 100));
  const tax = taxable * (Number(taxRate) || 0) / 100;
  const orderAmount = Math.max(0, taxable + tax - (Number(additionalDiscount) || 0));
  const lineValid = Boolean(firstItem) && qty > 0 && qty <= remainingQuantity && unitPrice !== "" && Number(unitPrice) >= 0;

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
      item={item}
      firstItem={firstItem}
      quantity={qty}
      orderAmount={roundOff ? Math.round(orderAmount) : orderAmount}
      tax={tax}
      discountAmount={qty * price * discountPct / 100 + (Number(additionalDiscount) || 0)}
      subtotal={qty * price}
      poNumber={poNumber}
      setPoNumber={setPoNumber}
      financialYear={financialYear}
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
      onSubmit={submitPurchaseOrder}
      onBack={onBack}
    />;
  }

  return <CreatePurchaseOrderStep1 embedded={embedded} item={item} firstItem={firstItem} remainingQuantity={remainingQuantity} canContinue={lineValid} quantity={quantity} setQuantity={setQuantity} unitPrice={unitPrice} setUnitPrice={setUnitPrice} discount={discount} setDiscount={setDiscount} taxRate={taxRate} setTaxRate={setTaxRate} additionalDiscount={additionalDiscount} setAdditionalDiscount={setAdditionalDiscount} roundOff={roundOff} setRoundOff={setRoundOff} taxable={taxable} tax={tax} orderAmount={orderAmount} onBack={onBack} onNext={() => onStepChange(2)} />;
}
