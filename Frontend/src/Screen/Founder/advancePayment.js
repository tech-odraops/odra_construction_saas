// Same values as InventoryGoodsReceipt.PAYMENT_MODES in the backend.
export const PAYMENT_MODES = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "cheque", label: "Cheque" },
  { value: "online_banking", label: "Online Banking" },
  { value: "upi", label: "UPI" },
  { value: "wallet", label: "Wallet" },
  { value: "neft", label: "NEFT" },
  { value: "rtgs", label: "RTGS" },
  { value: "imps", label: "IMPS" },
  { value: "other", label: "Other" }
];

export const paymentModeLabel = (value) => PAYMENT_MODES.find((mode) => mode.value === value)?.label || "";

export const paymentKindLabel = (kind) => (kind === "payment" ? "Paid Amount" : "Advance");

export const paymentPayerName = (payment) => (payment.paidByType === "company" ? "Company" : payment.paidBy?.name || "-");

export const formatRupees = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// Rupee amounts are added in paise so float sums don't drift.
export const addRupees = (...amounts) => amounts.reduce((total, amount) => total + Math.round(Number(amount || 0) * 100), 0) / 100;

export const advancesTotal = (advances = []) => addRupees(...advances.map((advance) => advance.amount));
