// Same tones as status chips on the detail pages: open is active, closed is neutral, deleted is an error.
export const INDENT_STATUS_TONES = { Open: "green", Closed: "gray", Deleted: "red" };

// Fulfilment, delivery and tag chips on the indent detail, matching the deliveries detail tones.
export const INDENT_PROGRESS_TONES = {
  "Not Fulfilled": "blue",
  "Partially Fulfilled": "orange",
  Fulfilled: "green",
  "Not Delivered": "blue",
  "Partially Delivered": "orange",
  Delivered: "green",
  Ordered: "blue",
  "Transfer Requested": "blue"
};
