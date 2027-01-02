const express = require("express");
const { authen } = require("../middleware/tokenValidatorsMiddleware");
const { validateRoles } = require("../middleware/roles");
const attachments = require("../middleware/inventoryAttachmentUpload");
const controller = Object.assign(
  {},
  require("../controllers/inventory/materials"),
  require("../controllers/inventory/materialDeletion"),
  require("../controllers/inventory/locations"),
  require("../controllers/inventory/indents"),
  require("../controllers/inventory/transfers"),
  require("../controllers/inventory/vendors"),
  require("../controllers/inventory/billingAddresses"),
  require("../controllers/inventory/purchaseOrders"),
  require("../controllers/inventory/purchaseOrderDeletion"),
  require("../controllers/inventory/goodsReceipts")
);

const router = express.Router();
const requireInventoryRole = [authen, validateRoles(["Founder", "Site Engineer"])];

/**
 * @openapi
 * components:
 *   parameters:
 *     inventoryMaterialId: { name: materialId, in: path, required: true, schema: { type: string } }
 *     inventoryLocationId: { name: locationId, in: path, required: true, schema: { type: string } }
 *     inventoryIndentId: { name: indentId, in: path, required: true, schema: { type: string } }
 *     inventoryTransferId: { name: transferId, in: path, required: true, schema: { type: string } }
 *     inventoryVendorId: { name: vendorId, in: path, required: true, schema: { type: string } }
 *     inventoryPurchaseOrderId: { name: purchaseOrderId, in: path, required: true, schema: { type: string } }
 *     inventoryReceiptId: { name: receiptId, in: path, required: true, schema: { type: string } }
 *     inventoryAddressId: { name: addressId, in: path, required: true, schema: { type: string } }
 *   schemas:
 *     InventoryQuantityLine:
 *       type: object
 *       required: [materialId, quantity]
 *       properties:
 *         materialId: { type: string }
 *         quantity: { type: number, minimum: 0, exclusiveMinimum: true }
 *
 * /inventory/materials:
 *   get:
 *     tags: [Inventory]
 *     summary: List organization materials
 *     parameters:
 *       - { name: search, in: query, schema: { type: string }, description: Matches name, item code or brand. }
 *       - { name: category, in: query, schema: { type: string } }
 *       - { name: brand, in: query, schema: { type: string } }
 *       - { name: color, in: query, schema: { type: string } }
 *       - { name: itemCode, in: query, schema: { type: string } }
 *       - { name: includeInactive, in: query, schema: { type: boolean } }
 *     responses:
 *       "200": { description: Organization-scoped material catalogue. }
 *   post:
 *     tags: [Inventory]
 *     summary: Create a material, optionally with opening stock at one location
 *     description: With stock details, a name and unit the organization already has adds that material to the location instead of creating a second one. Its shared details (brand, item code and so on) are not changed.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             allOf:
 *               - $ref: "#/components/schemas/InventoryMaterial"
 *               - type: object
 *                 required: [name]
 *                 properties:
 *                   stock:
 *                     type: object
 *                     properties:
 *                       locationId: { type: string }
 *                       openingQuantity: { type: number, minimum: 0 }
 *                       unitPrice: { type: number, minimum: 0, description: Required with an opening quantity. }
 *                       minStockLevel: { type: number, minimum: 0 }
 *                       estimatedQuantity: { type: number, minimum: 0 }
 *     responses:
 *       "201": { description: Material created or added to the location; stockItem is set when stock details were sent and existingMaterial is true when the organization already had the material. }
 *       "409": { description: A material with this name and unit already exists. }
 * /inventory/materials/categories:
 *   get:
 *     tags: [Inventory]
 *     summary: Default and standard-catalogue categories merged with categories already used in the organization
 *     responses:
 *       "200": { description: Category names. }
 * /inventory/materials/catalog:
 *   get:
 *     tags: [Inventory]
 *     summary: Search the standard construction material list used to prefill a new material
 *     parameters:
 *       - { name: search, in: query, required: true, schema: { type: string }, description: Part of the material name, case ignored. }
 *     responses:
 *       "200": { description: "Up to 20 items, names starting with the search first: items[{ name, category, hsnCodes[], units[] }]." }
 * /inventory/materials/{materialId}:
 *   get:
 *     tags: [Inventory]
 *     summary: Get a material
 *     parameters: [{ $ref: "#/components/parameters/inventoryMaterialId" }]
 *     responses:
 *       "200": { description: Material details. }
 *   patch:
 *     tags: [Inventory]
 *     summary: Update a material
 *     parameters: [{ $ref: "#/components/parameters/inventoryMaterialId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/InventoryMaterial" }
 *     responses:
 *       "200": { description: Material updated. }
 *   delete:
 *     tags: [Inventory]
 *     summary: Delete a material from one site (Founder)
 *     description: Deletes the material's stock rows and stock history from the site of locationId, including its team members' inventories. Other sites keep theirs; the material itself is deleted once no site holds it and nothing uses it. Blocked with 409 when an indent or PO of this site uses it (the message names them), or when the site has goods receipts, transfers or usage of it. A pending delete request for this site is approved by this too.
 *     parameters:
 *       - { $ref: "#/components/parameters/inventoryMaterialId" }
 *       - { name: locationId, in: query, required: true, schema: { type: string } }
 *     responses:
 *       "200": { description: Material deleted. }
 *       "403": { description: Only the Founder can delete materials. }
 *       "409": { description: The material is in use. }
 * /inventory/materials/{materialId}/deletion-request:
 *   post:
 *     tags: [Inventory]
 *     summary: Ask the Founder to delete a material from one site (Site Engineer)
 *     description: Records the request with a reason and notifies the Founder. Rejected with 409 when the site already uses the material or a request is waiting.
 *     parameters: [{ $ref: "#/components/parameters/inventoryMaterialId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason, locationId]
 *             properties:
 *               reason: { type: string, maxLength: 500 }
 *               locationId: { type: string, description: "Inventory location to delete the material from; it must hold this material. It is saved on the request, and the notifications open that project's Material tab at this material." }
 *     responses:
 *       "200": { description: "Request sent; returns the material with deletionRequest { requestedBy, reason, requestedAt }." }
 *       "400": { description: Reason missing or too long. }
 *       "403": { description: Only Site Engineers send delete requests. }
 *       "409": { description: Material in use, or a request is already waiting. }
 * /inventory/materials/{materialId}/deletion-request/approve:
 *   post:
 *     tags: [Inventory]
 *     summary: Approve a material delete request (Founder)
 *     description: Deletes the material from the requested site (same rules as DELETE) and notifies the Site Engineer.
 *     parameters: [{ $ref: "#/components/parameters/inventoryMaterialId" }]
 *     responses:
 *       "200": { description: Material deleted. }
 *       "409": { description: No request to review, or the material is in use. }
 * /inventory/materials/{materialId}/deletion-request/reject:
 *   post:
 *     tags: [Inventory]
 *     summary: Reject a material delete request (Founder)
 *     description: Clears the request and notifies the Site Engineer.
 *     parameters: [{ $ref: "#/components/parameters/inventoryMaterialId" }]
 *     responses:
 *       "200": { description: Request cleared; returns the material. }
 *       "409": { description: No request to review. }
 * /inventory/materials/{materialId}/price-history:
 *   get:
 *     tags: [Inventory]
 *     summary: Last 20 purchase order lines for a material, newest first
 *     parameters:
 *       - $ref: "#/components/parameters/inventoryMaterialId"
 *       - { name: vendorId, in: query, schema: { type: string } }
 *     responses:
 *       "200": { description: "PO number, date, vendor, unit price, discount % and GST % per line." }
 *
 * /inventory/availability:
 *   get:
 *     tags: [Inventory]
 *     summary: Stock of the given materials at every active project site and warehouse
 *     description: Everyone sees every location here; canAct says whether the user may act on it.
 *     parameters:
 *       - { name: materialIds, in: query, required: true, schema: { type: string }, description: Comma-separated material IDs. }
 *       - { name: excludeLocationId, in: query, schema: { type: string } }
 *       - { name: type, in: query, schema: { type: string, enum: [project_site, warehouse] } }
 *     responses:
 *       "200": { description: "Per location: location, canAct, materials[{ materialId, availableQuantity }]." }
 *
 * /inventory/locations:
 *   get:
 *     tags: [Inventory]
 *     summary: List locations the user can reach
 *     description: Founder sees the whole organization; a Site Engineer sees their projects' sites and holders plus all warehouses. Read-only.
 *     parameters:
 *       - { name: projectId, in: query, schema: { type: string }, description: The project's site and its holders ("Other inventories"). }
 *       - { name: type, in: query, schema: { type: string, enum: [project_site, warehouse, holder] } }
 *       - { name: includeInactive, in: query, schema: { type: boolean } }
 *     responses:
 *       "200": { description: Locations. }
 *   post:
 *     tags: [Inventory]
 *     summary: Create a warehouse, or a holder (team member) under a project
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               type: { type: string, enum: [warehouse, holder], default: warehouse }
 *               name: { type: string, description: Warehouse only. }
 *               code: { type: string }
 *               address: { type: string }
 *               projectId: { type: string, description: Holder only. }
 *               holderUserId: { type: string, description: Holder only; a Founder or Site Engineer on the project. }
 *     responses:
 *       "201": { description: Location created (or the existing holder returned). }
 * /inventory/locations/{locationId}:
 *   get:
 *     tags: [Inventory]
 *     summary: Get a location
 *     parameters: [{ $ref: "#/components/parameters/inventoryLocationId" }]
 *     responses:
 *       "200": { description: Location. }
 *   patch:
 *     tags: [Inventory]
 *     summary: Update a warehouse or holder
 *     parameters: [{ $ref: "#/components/parameters/inventoryLocationId" }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               code: { type: string }
 *               address: { type: string }
 *               isActive: { type: boolean, description: Can't deactivate while stock remains. }
 *     responses:
 *       "200": { description: Location updated. }
 * /inventory/locations/{locationId}/members:
 *   get:
 *     tags: [Inventory]
 *     summary: People who can receive goods at a location
 *     description: Active Founders plus the Site Engineers assigned to the location's project (all active Site Engineers for a warehouse).
 *     parameters: [{ $ref: "#/components/parameters/inventoryLocationId" }]
 *     responses:
 *       "200": { description: "{ members: [{ _id, name, role }] }" }
 * /inventory/locations/{locationId}/inventory:
 *   get:
 *     tags: [Inventory]
 *     summary: Stock at a location (read-only)
 *     description: Every active material appears, with zero stock when the location never held it (holders list only stocked materials unless stockedOnly=false).
 *     parameters:
 *       - $ref: "#/components/parameters/inventoryLocationId"
 *       - { name: search, in: query, schema: { type: string } }
 *       - { name: category, in: query, schema: { type: string } }
 *       - { name: brand, in: query, schema: { type: string } }
 *       - { name: color, in: query, schema: { type: string } }
 *       - { name: lowStock, in: query, schema: { type: boolean } }
 *       - { name: stockedOnly, in: query, schema: { type: boolean } }
 *     responses:
 *       "200":
 *         description: Location, items and a value summary (addedValue, usedValue, transferredValue, issuedValue, stockWorth).
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 items: { type: array, items: { $ref: "#/components/schemas/InventoryStockItem" } }
 * /inventory/locations/{locationId}/stock/{materialId}:
 *   patch:
 *     tags: [Inventory]
 *     summary: Set the minimum stock alert level and estimated quantity
 *     parameters:
 *       - $ref: "#/components/parameters/inventoryLocationId"
 *       - $ref: "#/components/parameters/inventoryMaterialId"
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               minStockLevel: { type: number, nullable: true }
 *               estimatedQuantity: { type: number, nullable: true }
 *     responses:
 *       "200": { description: Updated stock row. }
 * /inventory/locations/{locationId}/stock/add:
 *   post:
 *     tags: [Inventory]
 *     summary: Add to stock manually (re-averages the running unit price)
 *     parameters: [{ $ref: "#/components/parameters/inventoryLocationId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [materialId, quantity, unitPrice]
 *             properties:
 *               materialId: { type: string }
 *               quantity: { type: number }
 *               unitPrice: { type: number, minimum: 0 }
 *               comment: { type: string }
 *     responses:
 *       "200": { description: New stock row. }
 * /inventory/locations/{locationId}/stock/use:
 *   post:
 *     tags: [Inventory]
 *     summary: Record stock used
 *     parameters: [{ $ref: "#/components/parameters/inventoryLocationId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [materialId, quantity]
 *             properties:
 *               materialId: { type: string }
 *               quantity: { type: number }
 *               comment: { type: string }
 *     responses:
 *       "200": { description: New stock row. }
 *       "409": { description: Not enough stock. }
 * /inventory/locations/{locationId}/stock/issue:
 *   post:
 *     tags: [Inventory]
 *     summary: Issue stock from a project site to a team member
 *     description: Creates the holder location on first issue.
 *     parameters: [{ $ref: "#/components/parameters/inventoryLocationId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [materialId, quantity, holderUserId]
 *             properties:
 *               materialId: { type: string }
 *               quantity: { type: number }
 *               holderUserId: { type: string }
 *               comment: { type: string }
 *     responses:
 *       "200": { description: Site stock row, holder location and holder stock row. }
 * /inventory/locations/{locationId}/stock/return:
 *   post:
 *     tags: [Inventory]
 *     summary: A holder returns stock to its project site
 *     parameters: [{ $ref: "#/components/parameters/inventoryLocationId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [materialId, quantity]
 *             properties:
 *               materialId: { type: string }
 *               quantity: { type: number }
 *               comment: { type: string }
 *     responses:
 *       "200": { description: Holder and site stock rows. }
 * /inventory/locations/{locationId}/movements:
 *   get:
 *     tags: [Inventory]
 *     summary: Stock ledger for a location, newest first
 *     parameters:
 *       - $ref: "#/components/parameters/inventoryLocationId"
 *       - { name: materialId, in: query, schema: { type: string } }
 *       - { name: type, in: query, schema: { type: string }, description: Comma-separated movement types. }
 *       - { name: page, in: query, schema: { type: integer, default: 1 } }
 *       - { name: limit, in: query, schema: { type: integer, default: 20, maximum: 100 } }
 *     responses:
 *       "200":
 *         description: Movements and pagination.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 movements: { type: array, items: { $ref: "#/components/schemas/InventoryStockMovement" } }
 *
 * /inventory/indents:
 *   get:
 *     tags: [Inventory]
 *     summary: List indents (excludes deleted), newest first
 *     parameters:
 *       - { name: locationId, in: query, schema: { type: string } }
 *       - { name: status, in: query, schema: { type: string, enum: [open, closed] } }
 *       - { name: deliveryStatus, in: query, schema: { type: string } }
 *       - { name: fulfilmentStatus, in: query, schema: { type: string } }
 *     responses:
 *       "200": { description: "Indents with tags (ordered, transfer_requested)." }
 *   post:
 *     tags: [Inventory]
 *     summary: Create an indent for a project site
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [locationId, items]
 *             properties:
 *               locationId: { type: string }
 *               items: { type: string, description: 'JSON array of { materialId, quantity, remarks }.' }
 *               indentNumber: { type: string, description: Defaults to the next number, e.g. AB012. }
 *               assignedTo: { type: string, description: Defaults to the creator. }
 *               requiredDate: { type: string, format: date }
 *               notes: { type: string }
 *               attachments: { type: array, items: { type: string, format: binary }, maxItems: 10 }
 *         application/json:
 *           schema: { type: object }
 *     responses:
 *       "201": { description: Indent created. }
 * /inventory/indents/next-number:
 *   get:
 *     tags: [Inventory]
 *     summary: Preview the next indent ID (does not consume it)
 *     responses:
 *       "200": { description: "{ indentNumber }" }
 * /inventory/indents/{indentId}:
 *   get:
 *     tags: [Inventory]
 *     summary: Indent detail with linked purchase orders and transfers
 *     parameters: [{ $ref: "#/components/parameters/inventoryIndentId" }]
 *     responses:
 *       "200": { description: Indent, purchaseOrders, transfers. }
 *   patch:
 *     tags: [Inventory]
 *     summary: Edit and create revision
 *     description: A line can't go below its allocated + delivered quantity, and a line with any allocation or delivery can't be removed.
 *     parameters: [{ $ref: "#/components/parameters/inventoryIndentId" }]
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               items: { type: string, description: 'JSON array of { materialId, quantity, remarks }; replaces the lines.' }
 *               assignedTo: { type: string }
 *               requiredDate: { type: string, format: date }
 *               notes: { type: string }
 *               removeAttachmentIds: { type: string, description: JSON array of attachment IDs. }
 *               attachments: { type: array, items: { type: string, format: binary } }
 *     responses:
 *       "200": { description: Revised indent. }
 *   delete:
 *     tags: [Inventory]
 *     summary: Soft-delete an open indent with no PO or transfer in progress
 *     parameters: [{ $ref: "#/components/parameters/inventoryIndentId" }]
 *     responses:
 *       "200": { description: Deleted; linked draft POs are removed. }
 * /inventory/indents/{indentId}/close:
 *   patch:
 *     tags: [Inventory]
 *     summary: Mark as closed
 *     parameters: [{ $ref: "#/components/parameters/inventoryIndentId" }]
 *     responses:
 *       "200": { description: Indent closed. }
 * /inventory/indents/{indentId}/fulfillment:
 *   patch:
 *     tags: [Inventory]
 *     summary: Fulfil an indent from stock (transfer request) or by purchase order
 *     parameters: [{ $ref: "#/components/parameters/inventoryIndentId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             oneOf:
 *               - type: object
 *                 required: [method, sourceLocationId]
 *                 properties:
 *                   method: { type: string, enum: [transfer] }
 *                   sourceLocationId: { type: string }
 *                   items: { type: array, items: { $ref: "#/components/schemas/InventoryQuantityLine" }, description: Defaults to every unallocated quantity. }
 *                   notes: { type: string }
 *               - allOf:
 *                   - $ref: "#/components/schemas/InventoryPurchaseOrderInput"
 *                   - type: object
 *                     required: [method]
 *                     properties:
 *                       method: { type: string, enum: [purchase] }
 *     responses:
 *       "201": { description: Transfer or purchase order created. }
 *
 * /inventory/transfers:
 *   get:
 *     tags: [Inventory]
 *     summary: List transfers the user can reach
 *     parameters:
 *       - { name: locationId, in: query, schema: { type: string }, description: Adds direction to each transfer. }
 *       - { name: kind, in: query, schema: { type: string, enum: [request, order] } }
 *       - { name: status, in: query, schema: { type: string }, description: Comma-separated. }
 *       - { name: direction, in: query, schema: { type: string, enum: [incoming, outgoing] } }
 *       - { name: indentId, in: query, schema: { type: string } }
 *     responses:
 *       "200": { description: Transfers. }
 *   post:
 *     tags: [Inventory]
 *     summary: Create a transfer request (pull) or transfer order (push)
 *     description: A request needs access to the destination and starts as requested. An order needs access to the source and starts as approved.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sourceLocationId, destinationLocationId]
 *             properties:
 *               kind: { type: string, enum: [request, order], default: request }
 *               sourceLocationId: { type: string }
 *               destinationLocationId: { type: string }
 *               indentId: { type: string }
 *               items: { type: array, items: { $ref: "#/components/schemas/InventoryQuantityLine" } }
 *               notes: { type: string }
 *     responses:
 *       "201": { description: Transfer created. }
 * /inventory/transfers/{transferId}:
 *   get:
 *     tags: [Inventory]
 *     summary: Get a transfer
 *     parameters: [{ $ref: "#/components/parameters/inventoryTransferId" }]
 *     responses:
 *       "200": { description: Transfer and which sides the user may act on. }
 * /inventory/transfers/{transferId}/approve:
 *   patch:
 *     tags: [Inventory]
 *     summary: Approve a transfer request (source)
 *     parameters: [{ $ref: "#/components/parameters/inventoryTransferId" }]
 *     responses:
 *       "200": { description: Approved. }
 * /inventory/transfers/{transferId}/reject:
 *   patch:
 *     tags: [Inventory]
 *     summary: Reject a transfer request (source)
 *     parameters: [{ $ref: "#/components/parameters/inventoryTransferId" }]
 *     responses:
 *       "200": { description: Rejected. }
 * /inventory/transfers/{transferId}/cancel:
 *   patch:
 *     tags: [Inventory]
 *     summary: Cancel a transfer before anything is dispatched (either side)
 *     parameters: [{ $ref: "#/components/parameters/inventoryTransferId" }]
 *     responses:
 *       "200": { description: Cancelled. }
 * /inventory/transfers/{transferId}/dispatch:
 *   post:
 *     tags: [Inventory]
 *     summary: Dispatch stock (source); partial dispatch allowed
 *     parameters: [{ $ref: "#/components/parameters/inventoryTransferId" }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               items: { type: array, items: { $ref: "#/components/schemas/InventoryQuantityLine" }, description: Defaults to everything pending. }
 *     responses:
 *       "200": { description: Dispatched. }
 *       "409": { description: Not enough stock at the source. }
 * /inventory/transfers/{transferId}/receive:
 *   post:
 *     tags: [Inventory]
 *     summary: Receive dispatched stock (destination); partial receipt allowed
 *     parameters: [{ $ref: "#/components/parameters/inventoryTransferId" }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               items: { type: array, items: { $ref: "#/components/schemas/InventoryQuantityLine" }, description: Defaults to everything dispatched and not yet received. }
 *               notes: { type: string }
 *     responses:
 *       "200": { description: Received. }
 *
 * /inventory/vendors:
 *   get:
 *     tags: [Inventory]
 *     summary: List vendors
 *     parameters: [{ name: includeInactive, in: query, schema: { type: boolean } }]
 *     responses:
 *       "200": { description: Vendors. }
 *   post:
 *     tags: [Inventory]
 *     summary: Create a vendor
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/InventoryVendor" }
 *     responses:
 *       "201": { description: Vendor created. }
 * /inventory/vendors/{vendorId}:
 *   get:
 *     tags: [Inventory]
 *     summary: Get a vendor
 *     parameters: [{ $ref: "#/components/parameters/inventoryVendorId" }]
 *     responses:
 *       "200": { description: Vendor. }
 *   patch:
 *     tags: [Inventory]
 *     summary: Update or deactivate a vendor
 *     parameters: [{ $ref: "#/components/parameters/inventoryVendorId" }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/InventoryVendor" }
 *     responses:
 *       "200": { description: Vendor updated. }
 *
 * /inventory/billing-addresses:
 *   get:
 *     tags: [Inventory]
 *     summary: Organization billing addresses (picked on purchase orders)
 *     responses:
 *       "200": { description: Billing addresses. }
 *   post:
 *     tags: [Inventory]
 *     summary: Add a billing address
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/BillingAddress" }
 *     responses:
 *       "201": { description: Billing address added. }
 * /inventory/billing-addresses/{addressId}:
 *   patch:
 *     tags: [Inventory]
 *     summary: Update a billing address
 *     parameters: [{ $ref: "#/components/parameters/inventoryAddressId" }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/BillingAddress" }
 *     responses:
 *       "200": { description: Billing address updated. }
 *   delete:
 *     tags: [Inventory]
 *     summary: Remove a billing address (existing POs keep their copy)
 *     parameters: [{ $ref: "#/components/parameters/inventoryAddressId" }]
 *     responses:
 *       "200": { description: Removed. }
 *
 * /inventory/purchase-orders:
 *   get:
 *     tags: [Inventory]
 *     summary: List purchase orders, newest first
 *     parameters:
 *       - { name: locationId, in: query, schema: { type: string } }
 *       - { name: indentId, in: query, schema: { type: string } }
 *       - { name: vendorId, in: query, schema: { type: string } }
 *       - { name: status, in: query, schema: { type: string }, description: Comma-separated. }
 *       - { name: deliveryStatus, in: query, schema: { type: string } }
 *       - { name: vendorStatus, in: query, schema: { type: string } }
 *     responses:
 *       "200": { description: Purchase orders. }
 *   post:
 *     tags: [Inventory]
 *     summary: Create a purchase order (draft or issued), with or without an indent
 *     description: Totals are always computed on the server.
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             $ref: "#/components/schemas/InventoryPurchaseOrderInput"
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/InventoryPurchaseOrderInput"
 *     responses:
 *       "201": { description: Purchase order created. }
 * /inventory/purchase-orders/next-number:
 *   get:
 *     tags: [Inventory]
 *     summary: Preview the next PO number for the current financial year
 *     responses:
 *       "200": { description: "{ poNumber, financialYear }" }
 * /inventory/purchase-orders/{purchaseOrderId}:
 *   get:
 *     tags: [Inventory]
 *     summary: Purchase order detail with its GRNs
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     responses:
 *       "200": { description: "Purchase order, goodsReceipts and the organization's brandColor (hex or null)." }
 *   patch:
 *     tags: [Inventory]
 *     summary: Edit a draft, or an open PO that has no GRN (attachments can still be added after a GRN)
 *     description: "An open PO keeps its materials: items must list every line with its materialId, and an increase is limited to what the indent still needs. The site and indent can't change. Changing anything except dates, remarks, terms, contacts and attachments resets vendorStatus to not_sent."
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             allOf:
 *               - $ref: "#/components/schemas/InventoryPurchaseOrderInput"
 *               - type: object
 *                 properties:
 *                   removeAttachmentIds: { type: string, description: JSON array of attachment IDs. }
 *     responses:
 *       "200": { description: Purchase order updated. }
 *   delete:
 *     tags: [Inventory]
 *     summary: Delete a purchase order that has no GRN (Founder)
 *     description: Permanently deletes the PO and its attachments. An open PO's quantity goes back to its indent. A pending delete request is approved by this too.
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     responses:
 *       "200": { description: Deleted. }
 *       "403": { description: Only the Founder can delete purchase orders. }
 *       "409": { description: The purchase order has a GRN. }
 * /inventory/purchase-orders/{purchaseOrderId}/deletion-request:
 *   post:
 *     tags: [Inventory]
 *     summary: Ask the Founder to delete a purchase order (Site Engineer)
 *     description: Records the request with a reason and notifies the Founder. Creating a GRN for the PO removes the request.
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason: { type: string, maxLength: 500 }
 *     responses:
 *       "200": { description: Request sent. }
 *       "400": { description: Reason missing or too long. }
 *       "403": { description: Only Site Engineers send delete requests. }
 *       "409": { description: The purchase order has a GRN, or a request is already waiting. }
 * /inventory/purchase-orders/{purchaseOrderId}/deletion-request/approve:
 *   post:
 *     tags: [Inventory]
 *     summary: Approve a purchase order delete request (Founder)
 *     description: Deletes the purchase order (same rules as DELETE) and notifies the Site Engineer.
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     responses:
 *       "200": { description: Purchase order deleted. }
 *       "409": { description: No request to review, or the purchase order has a GRN. }
 * /inventory/purchase-orders/{purchaseOrderId}/deletion-request/reject:
 *   post:
 *     tags: [Inventory]
 *     summary: Reject a purchase order delete request (Founder)
 *     description: Clears the request and notifies the Site Engineer.
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     responses:
 *       "200": { description: Request cleared. }
 *       "409": { description: No request to review. }
 * /inventory/purchase-orders/{purchaseOrderId}/issue:
 *   patch:
 *     tags: [Inventory]
 *     summary: Issue a draft (draft -> open); reserves indent quantity
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [termsAccepted]
 *             properties:
 *               termsAccepted: { type: boolean }
 *     responses:
 *       "200": { description: Issued. }
 * /inventory/purchase-orders/{purchaseOrderId}/sent:
 *   patch:
 *     tags: [Inventory]
 *     summary: Mark as sent to vendor
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     responses:
 *       "200": { description: Marked as sent. }
 * /inventory/purchase-orders/{purchaseOrderId}/cancel:
 *   patch:
 *     tags: [Inventory]
 *     summary: Cancel an open PO that has no GRN; releases indent quantity
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     responses:
 *       "200": { description: Cancelled. }
 * /inventory/purchase-orders/{purchaseOrderId}/close:
 *   patch:
 *     tags: [Inventory]
 *     summary: Short close an open PO that has at least one GRN
 *     parameters: [{ $ref: "#/components/parameters/inventoryPurchaseOrderId" }]
 *     responses:
 *       "200": { description: Closed; undelivered quantity goes back to the indent. }
 *
 * /inventory/goods-receipts:
 *   get:
 *     tags: [Inventory]
 *     summary: List Site GRNs, newest first
 *     parameters:
 *       - { name: locationId, in: query, schema: { type: string } }
 *       - { name: purchaseOrderId, in: query, schema: { type: string } }
 *     responses:
 *       "200": { description: Goods receipts. }
 *   post:
 *     tags: [Inventory]
 *     summary: Create a GRN against an open PO; adds stock immediately (no approval)
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [purchaseOrderId, receivedDate, items]
 *             properties:
 *               purchaseOrderId: { type: string }
 *               receivedDate: { type: string, format: date }
 *               items: { type: string, description: 'JSON array of { materialId, receivedQuantity }.' }
 *               receivedBy: { type: string, description: Defaults to the creator. }
 *               invoiceNumber: { type: string }
 *               invoiceDate: { type: string, format: date }
 *               deliveryChallanNumber: { type: string }
 *               totalInvoiceAmount: { type: number }
 *               notes: { type: string }
 *               attachments: { type: array, items: { type: string, format: binary } }
 *     responses:
 *       "201": { description: GRN created; stock, PO and indent updated. }
 *       "409": { description: Quantity exceeds what is still to be received. }
 * /inventory/goods-receipts/next-number:
 *   get:
 *     tags: [Inventory]
 *     summary: Preview the next GRN number (does not consume it)
 *     responses:
 *       "200": { description: "{ grnNumber }" }
 * /inventory/goods-receipts/{receiptId}:
 *   get:
 *     tags: [Inventory]
 *     summary: GRN detail
 *     parameters: [{ $ref: "#/components/parameters/inventoryReceiptId" }]
 *     responses:
 *       "200": { description: Goods receipt. }
 *   patch:
 *     tags: [Inventory]
 *     summary: Edit GRN header fields (quantities are fixed with Return Material)
 *     parameters: [{ $ref: "#/components/parameters/inventoryReceiptId" }]
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               invoiceNumber: { type: string }
 *               invoiceDate: { type: string, format: date }
 *               deliveryChallanNumber: { type: string }
 *               totalInvoiceAmount: { type: number }
 *               receivedBy: { type: string }
 *               receivedDate: { type: string, format: date }
 *               notes: { type: string }
 *               removeAttachmentIds: { type: string }
 *               attachments: { type: array, items: { type: string, format: binary } }
 *     responses:
 *       "200": { description: GRN updated. }
 * /inventory/goods-receipts/{receiptId}/returns:
 *   post:
 *     tags: [Inventory]
 *     summary: Return Material to the vendor
 *     description: Stock goes down; the PO line can be re-delivered and an auto-closed PO reopens.
 *     parameters: [{ $ref: "#/components/parameters/inventoryReceiptId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [items]
 *             properties:
 *               items: { type: array, items: { $ref: "#/components/schemas/InventoryQuantityLine" } }
 *               reason: { type: string }
 *     responses:
 *       "200": { description: Return recorded. }
 * /inventory/goods-receipts/{receiptId}/advances:
 *   post:
 *     tags: [Inventory]
 *     summary: Record an advance or a paid amount to the vendor for a GRN
 *     description: All payments together can't exceed the GRN's totalInvoiceAmount, when it is above zero.
 *     parameters: [{ $ref: "#/components/parameters/inventoryReceiptId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [amount, mode, paidOn]
 *             properties:
 *               amount: { type: number, minimum: 0.01 }
 *               mode: { type: string, enum: [cash, bank_transfer, cheque, online_banking, upi, wallet, neft, rtgs, imps, other] }
 *               kind: { type: string, enum: [advance, payment], default: advance }
 *               paidByType: { type: string, enum: [company, member], default: member }
 *               paidBy: { type: string, description: ID of the project member who paid. Required when paidByType is member. }
 *               paidOn: { type: string, format: date }
 *               transactionId: { type: string, maxLength: 100 }
 *               remarks: { type: string, maxLength: 1000 }
 *               attachments: { type: array, maxItems: 10, items: { type: string, format: binary } }
 *     responses:
 *       "201": { description: "{ advance }" }
 *       "400": { description: Invalid details. }
 *       "404": { description: Goods receipt not found. }
 *       "409": { description: Amount is more than what is left to pay. }
 */
for (const path of [
  "/materials",
  "/availability",
  "/locations",
  "/indents",
  "/transfers",
  "/vendors",
  "/billing-addresses",
  "/purchase-orders",
  "/goods-receipts"
]) {
  router.use(path, ...requireInventoryRole);
}

router.get("/materials", controller.listMaterials);
router.post("/materials", controller.createMaterial);
router.get("/materials/categories", controller.listCategories);
router.get("/materials/catalog", controller.searchCatalog);
router.get("/materials/:materialId", controller.getMaterial);
router.patch("/materials/:materialId", controller.updateMaterial);
router.delete("/materials/:materialId", controller.deleteMaterial);
router.post("/materials/:materialId/deletion-request", controller.requestMaterialDeletion);
router.post("/materials/:materialId/deletion-request/approve", controller.approveMaterialDeletion);
router.post("/materials/:materialId/deletion-request/reject", controller.rejectMaterialDeletion);
router.get("/materials/:materialId/price-history", controller.getPriceHistory);

router.get("/availability", controller.getAvailability);

router.get("/locations", controller.listLocations);
router.post("/locations", controller.createLocation);
router.get("/locations/:locationId", controller.getLocation);
router.patch("/locations/:locationId", controller.updateLocation);
router.get("/locations/:locationId/inventory", controller.getLocationInventory);
router.get("/locations/:locationId/members", controller.listLocationMembers);
router.get("/locations/:locationId/movements", controller.listMovements);
router.post("/locations/:locationId/stock/add", controller.addStock);
router.post("/locations/:locationId/stock/use", controller.useStock);
router.post("/locations/:locationId/stock/issue", controller.issueStock);
router.post("/locations/:locationId/stock/return", controller.returnStock);
router.patch("/locations/:locationId/stock/:materialId", controller.updateStockSettings);

router.get("/indents", controller.listIndents);
router.post("/indents", attachments, controller.createIndent);
router.get("/indents/next-number", controller.nextIndentNumber);
router.get("/indents/:indentId", controller.getIndent);
router.patch("/indents/:indentId", attachments, controller.updateIndent);
router.delete("/indents/:indentId", controller.deleteIndent);
router.patch("/indents/:indentId/close", controller.closeIndent);
router.patch("/indents/:indentId/fulfillment", controller.fulfillIndent);

router.get("/transfers", controller.listTransfers);
router.post("/transfers", controller.createTransfer);
router.get("/transfers/:transferId", controller.getTransfer);
router.patch("/transfers/:transferId/approve", controller.approveTransfer);
router.patch("/transfers/:transferId/reject", controller.rejectTransfer);
router.patch("/transfers/:transferId/cancel", controller.cancelTransfer);
router.post("/transfers/:transferId/dispatch", controller.dispatchTransfer);
router.post("/transfers/:transferId/receive", controller.receiveTransfer);

router.get("/vendors", controller.listVendors);
router.post("/vendors", controller.createVendor);
router.get("/vendors/:vendorId", controller.getVendor);
router.patch("/vendors/:vendorId", controller.updateVendor);

router.get("/billing-addresses", controller.listBillingAddresses);
router.post("/billing-addresses", controller.createBillingAddress);
router.patch("/billing-addresses/:addressId", controller.updateBillingAddress);
router.delete("/billing-addresses/:addressId", controller.deleteBillingAddress);

router.get("/purchase-orders", controller.listPurchaseOrders);
router.post("/purchase-orders", attachments, controller.createPurchaseOrder);
router.get("/purchase-orders/next-number", controller.nextPurchaseOrderNumber);
router.get("/purchase-orders/:purchaseOrderId", controller.getPurchaseOrder);
router.patch("/purchase-orders/:purchaseOrderId", attachments, controller.updatePurchaseOrder);
router.delete("/purchase-orders/:purchaseOrderId", controller.deletePurchaseOrder);
router.post("/purchase-orders/:purchaseOrderId/deletion-request", controller.requestPurchaseOrderDeletion);
router.post("/purchase-orders/:purchaseOrderId/deletion-request/approve", controller.approvePurchaseOrderDeletion);
router.post("/purchase-orders/:purchaseOrderId/deletion-request/reject", controller.rejectPurchaseOrderDeletion);
router.patch("/purchase-orders/:purchaseOrderId/issue", controller.issuePurchaseOrder);
router.patch("/purchase-orders/:purchaseOrderId/sent", controller.markPurchaseOrderSent);
router.patch("/purchase-orders/:purchaseOrderId/cancel", controller.cancelPurchaseOrder);
router.patch("/purchase-orders/:purchaseOrderId/close", controller.closePurchaseOrder);

router.get("/goods-receipts", controller.listGoodsReceipts);
router.post("/goods-receipts", attachments, controller.createGoodsReceipt);
router.get("/goods-receipts/next-number", controller.nextGoodsReceiptNumber);
router.get("/goods-receipts/:receiptId", controller.getGoodsReceipt);
router.patch("/goods-receipts/:receiptId", attachments, controller.updateGoodsReceipt);
router.post("/goods-receipts/:receiptId/returns", controller.returnGoodsReceipt);
router.post("/goods-receipts/:receiptId/advances", attachments, controller.addGoodsReceiptAdvance);

module.exports = router;
