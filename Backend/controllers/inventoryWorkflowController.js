// Inventory and procurement endpoints, split by area under ./inventory.
module.exports = {
  ...require("./inventory/materials"),
  ...require("./inventory/locations"),
  ...require("./inventory/indents"),
  ...require("./inventory/transfers"),
  ...require("./inventory/purchaseOrders"),
  ...require("./inventory/purchaseOrderDeletion"),
  ...require("./inventory/goodsReceipts"),
  ...require("./inventory/vendors"),
  ...require("./inventory/billingAddresses")
};
