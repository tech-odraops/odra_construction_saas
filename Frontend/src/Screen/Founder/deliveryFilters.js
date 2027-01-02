// Filter labels from the design, mapped to the backend's purchase order statuses
// (InventoryPurchaseOrder.STATUSES has no approved, pending or rejected).
export const PO_STATUS_OPTIONS = [
  { value: "approved", label: "Approved", orderStatuses: ["open", "closed"] },
  { value: "pending", label: "Pending", orderStatuses: ["draft"] },
  { value: "rejected", label: "Rejected", orderStatuses: ["cancelled"] }
];

export const EMPTY_DELIVERY_FILTERS = { statuses: [], startDate: "", endDate: "" };

export const hasDeliveryFilters = ({ statuses, startDate, endDate }) =>
  Boolean(statuses.length || startDate || endDate);

// Local YYYY-MM-DD, so the match agrees with the expected delivery date shown on the card.
const toDateKey = (value) => {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};

export const matchesDeliveryFilters = (order, { statuses, startDate, endDate }) => {
  if (statuses.length && !PO_STATUS_OPTIONS.some(({ value, orderStatuses }) =>
    statuses.includes(value) && orderStatuses.includes(order.status))) return false;
  if (!startDate && !endDate) return true;
  if (!order.deliveryDate) return false;
  const day = toDateKey(order.deliveryDate);
  return (!startDate || day >= startDate) && (!endDate || day <= endDate);
};
