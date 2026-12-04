# Inventory and procurement: backend handoff

Dec 3, 2026 · @Nitin

## Overview

Build the inventory and procurement flow from the design screens on top of the existing **workflow** module, and delete the **legacy** inventory module completely.

- **Keep and extend:** `models/Inventory*.js`, `controllers/inventoryWorkflowController.js`, `routes/inventoryWorkflowRoutes.js`, `utils/inventoryWorkflow.js`, `utils/inventoryWorkflowRules.js`.
- **Delete:** `controllers/inventoryController.js`, `routes/inventoryRoutes.js` and its mount in `index.js`. Anything the screens still need from it (stock used, stock added, summary) is rebuilt in the workflow module. See *Remove the legacy flow*.
- **Source of truth:** the screens in `Procurement/` and `inventory/` and the two flowcharts ("Inventory Module Flow" and "IMS Workflow"). Where the screens are silent, this document proposes a default and lists it under *Open questions*. Build the default unless Nitin answers differently.
- **Unchanged rules:** Node/Express CommonJS, Mongoose, JWT cookie auth, `organizationId` from the token only. Feature branch, PR into `dev`.

**Glossary**

| Term | Meaning |
| --- | --- |
| Material | Catalogue item for the whole organization (name, UOM, item code, specs). |
| Location | A place that holds stock: a project site, a warehouse, or (new) an "other inventory" holder. |
| Indent | A site's request for materials. Numbered `with the org's initials, e.g. AB001, AB``002`… |
| PO | Purchase order to a vendor. Numbered `PO-2026-27-000007`. |
| GRN | Goods Received Note: what actually arrived at site against a PO. Numbered `GRN000004`. Adds stock as soon as it is saved (no approval). |
| Transfer Request | A location *asks* another site or warehouse for stock (pull). Needs approval by the source. |
| Transfer Order | An *instruction* to move stock between locations (push). No approval step. |
| Other inventory | Stock issued from the project to a team member, who now holds it. |

## Roles and access

Founder and Site Engineer have the same permissions for everything in inventory and procurement: create, read, update, close, approve, delete. The only difference is *which projects* they can reach.

| Rule | Founder | Site Engineer |
| --- | --- | --- |
| Project-site locations | All projects in the org. There is exactly one Founder per organization (owner = contractor = Founder). | Only projects where they are in `project.siteEngineers`. |
| Warehouses | All | All |
| Other inventories (team member) | All | Those under projects they belong to |
| Materials, vendors, categories | Full CRUD | Full CRUD |
| Approve transfer, create GRN, close indent, cancel PO | Yes | Yes |
| Financial fields on PO and GRN | Visible | Visible |
| Site Supervisor, admin | No access (403) |  |

What this changes in the current code:

- Remove the Founder-only checks in `createWarehouse` and `updateWarehouse` (`inventoryWorkflowController.js:470`, `:612`).
- Remove the "requester or Founder" check in `cancelIndent` (`:765-770`).
- Because there is only one Founder, list endpoints may return everything in the org for a Founder. For a Site Engineer, every list must be limited to their projects' locations plus warehouses. Don't rely on the frontend sending `locationId`.
- The "You don't have the permission to see financial details" banner on the PO screen is not used for now, since both roles see everything. Keep the API returning financial fields to both roles.

## End-to-end business flow

This is the flow from the two flowcharts, in order. Screens live under **Material → Procurement** (Indent, Deliveries, Site GRN) and **Material → Inventory** (Material List, Transfer Order, Transfer Requests, plus the "Other inventories" picker).

1. **Material setup.** Create materials in the org catalogue: name, UOM, category, item code, specifications (brand, colour, size). Optional stock and financial details.
2. **Maintain inventory.** Each project site has a *Project Inventory*. Users see stock per material, add stock manually (with unit price) or record stock used, and see the stock summary: Added, Used, Transferred, Issued.
3. **Create indent.** When the site needs material, a user creates an indent in 3 steps: pick materials (with in-stock shown), enter quantities (with balance estimated qty shown), then indent ID, assigned to, delivery date, remarks, attachments.
4. **Fulfilment decision.** On the indent, the user checks availability and chooses how to fulfil. They can mix both routes on one indent:
   1. **Fulfil from stock (internal):** *Request from another site* or *Request to warehouse*. This creates a transfer request to that location.
   2. **Purchase from vendor (external):** *Create PO*. Pick vendor, price, discount, GST, delivery and billing details. Save as draft or create.
5. **Delivery.**
   1. Transfer: source approves, dispatches; destination receives. Stock moves.
   2. PO: vendor delivers. At site the user creates a **Site GRN** against the PO (quantities, invoice number and date, challan number, invoice amount).
6. **GRN updates stock.** Saving the GRN immediately increases the site stock, marks the PO partly or fully delivered, and updates the indent delivered quantity. There is no approval step.
7. **Inventory updated.** Stock reflects at the project site. The indent closes automatically when every line is delivered, or a user marks it closed.
8. **Material issued / used at site.** Material leaves the project inventory either as *used* (consumed) or *issued* to a team member (other inventory).

Two more stock movements exist outside indents:

- **Transfer Order:** a user moves stock from one location to another directly, as an instruction (no approval).
- **Return Material:** from a GRN, return some of the received quantity to the vendor. Stock goes down.

## Materials and inventory screens

### Add New Material (screen "Add material")

Materials stay org-wide (`InventoryMaterial`). One material, one UOM.

| Field | Required | Rule |
| --- | --- | --- |
| Material name | Yes | Trimmed. Unique per org together with UOM (existing index). |
| UOM | Yes | Free text, default `nos`. Examples: kg, bag, set, doz, nos. |
| Category | No | Pick from list. Make `category` optional in the model (it is required today). |
| Item code | No | New field `itemCode`. Unique per org when filled (partial unique index). |
| Specifications | No | New structured fields `brand`, `color`, `size`, plus free-text `specNotes`. The indent picker filters on Item code, Brand and Colour, and shows brand under the name (e.g. "Sand / Bali"). |
| Stock details (optional panel) | No | For the *current project*: opening stock qty + unit price, minimum stock alert level, estimated quantity. Saved on the project's stock row, not on the material. |
| Financial details (optional panel) | No | Default unit price, default GST rate %, HSN code. Used to prefill the PO. |
| Additional details (optional panel) | No | Not defined in the design. See open questions. |

Categories: add `GET /inventory/materials/categories` that returns a default list (Cement, Steel, Aggregates, Bricks & Blocks, Electrical, Plumbing, Paint, Hardware, Other) merged with the distinct categories already used in the org.

### Material List (Inventory tab)

- The "In:" dropdown picks the location: **Project Inventory** of the selected project, or one of the **Other inventories** (Team Member holders under this project).
- Each card: name, brand, item code, UOM, **In stock** (= `availableQuantity`). Search by name, item code, brand. Filter by category, brand, colour, low stock.
- **Update** opens Update Stock.

### Update Stock

Two modes on one stock row (location + material):

| Mode | Inputs | Effect |
| --- | --- | --- |
| Used from stock | Qty (> 0, ≤ in stock), optional comment | `availableQuantity` down. Ledger entry type `used`, cost = qty × running unit price. |
| Add to stock | Qty (> 0), unit price (≥ 0, required), optional comment | `availableQuantity` up, running unit price re-averaged. Ledger entry type `manual_add`. |

The screen shows the projected stock after the change; the API should return the new stock row so the screen can refresh.

### Material detail

| Shown | Source |
| --- | --- |
| Alert chip: "Stock above alert (min 10.0 set)" / below alert / no alert set | Stock row `minStockLevel` vs `availableQuantity` |
| Project in stock qty | `availableQuantity` |
| Balance Qty (N Estimated) | `estimatedQuantity` : a rough estimate of how much of this material the site will use, entered manually by the Founder or a Site Engineer. Shown as entered; not calculated. |
| Running unit price | Weighted average cost on the stock row |
| Stock worth | In stock × running unit price |
| Stock summary: Added / Used / Transferred / Issued | Sums from the stock ledger for this location + material (see *Stock ledger*) |
| History icon | Ledger entries for this row, newest first |

Replace the current low-stock rule (available ≤ 20% of total received) with `minStockLevel`. No alert when it isn't set.

## Indent

### Create (3 steps, one API call at the end)

| Step | Screen | Data |
| --- | --- | --- |
| 1 Select material | List of materials with **In stock** at this project site. Search, sort, filter by item code, brand, colour. | Material IDs |
| 2 Add quantity | Per material: in stock, **Bal. Estimated Qty**, quantity input in the material's UOM, remark per material. "Add more material" goes back to step 1. | `items[]: { materialId, quantity, remarks }` |
| 3 Details | Indent ID, Assigned to, Delivery date, Remarks, Attachments (up to 10 photos, videos or PDFs). | Header fields |

The picker in step 1 needs `GET /inventory/locations/:locationId/inventory` to return every active material, with `availableQuantity: 0` for materials the site has never stocked, so a user can indent something new.

### Fields

| Field | Rule |
| --- | --- |
| `indentNumber` | Shown as "Indent ID", e.g. `MT012`. `Prefix = the first two letters of the organization name, upper-cased, letters only ("ABC Construction" → AB001, "MT Construction" → MT001). Then a 3-digit sequence per org from the new InventoryCounter collection (key INDENT, so numbering continues if the org is renamed), incremented atomically like taskSequence in taskController.js:243.` Prefilled from `GET /inventory/indents/next-number` (preview, does not consume). The user may edit it; it must be unique per org. |
| `locationId` | The project site. Indents are only for project sites (unchanged). |
| `assignedTo` | A user who can access this project (Founder or a Site Engineer on it). Required. Default: the creator. |
| `requiredDate` | "Delivery date" / "Expected Delivery". Optional, `YYYY-MM-DD`. |
| `notes` | "Remarks". |
| `attachments[]` | Up to 10. Images, videos, PDF. Stored in S3 via `services/s3Service.js` `uploadFile`; save the key, return signed URLs on read. |
| `items[]` | `materialId`, `materialName`, `unit` (snapshot), `requestedQuantity`, `remarks`, plus the progress quantities below. |
| `revision`, `revisions[]` | See "Edit and create revision". |

### Line quantities and statuses

Each line tracks four quantities. The header chips are computed from the lines.

| Quantity | Meaning | Updated when |
| --- | --- | --- |
| `requestedQuantity` | What the site asked for | Create or revision |
| `allocatedQuantity` | Reserved by issued POs and open transfers, not yet delivered. Prevents ordering the same quantity twice. (exists today) | PO issued or cancelled, transfer requested, rejected, received |
| `approvedQuantity` (new) | Shown as **Approved Fulfilled Qty**: covered by issued POs + approved or dispatched transfers. Drafts and unapproved transfer requests don't count. | PO issued or cancelled, transfer approved or rejected |
| `deliveredQuantity` (rename of `fulfilledQuantity`) | Shown as **Delivered Qty**: stock actually received at site from GRNs and received transfers | GRN created or returned, transfer received |

| Status field | Values | Rule |
| --- | --- | --- |
| `status` (lifecycle) | `open`, `closed`, `deleted` | `open` on create. `closed` by "Mark as Closed" or automatically when every line is fully delivered. `deleted` = soft delete. |
| `fulfilmentStatus` | `not_fulfilled`, `partially_fulfilled`, `fulfilled` | From `approvedQuantity + deliveredQuantity` vs requested, per line and for the header. |
| `deliveryStatus` | `not_delivered`, `partially_delivered`, `delivered` | From `deliveredQuantity` vs requested. |
| Tags | `ordered`, `transfer_requested` | `ordered` while at least one issued PO is linked; `transfer_requested` while a transfer is open. The detail screen shows "Ordered". |

The current `rejected` status and `PATCH /indents/:id/reject` are not in the design. Drop them from the UI; map existing rejected indents to `closed` during migration.

### Actions (three-dot menu and bottom buttons)

| Action | Allowed when | Effect |
| --- | --- | --- |
| Fulfil From Stock | `open`, some quantity not yet allocated | Opens the transfer flow (next section) |
| Create PO | `open`, some quantity not yet allocated | Opens the PO flow |
| Mark as Closed | `open` | `status = closed`, store `closedBy`, `closedAt`. Issued POs and transfers already in progress continue and still update delivered qty. No new POs or transfers. |
| Share | Always | Frontend only (share link or PDF). No backend change unless a PDF is generated server-side. |
| Edit and Create Revision | `open` | Snapshot the current header and lines into `revisions[]` (with `revisedBy`, `revisedAt`), then apply the change and increment `revision`. A line's new quantity can't go below its `allocatedQuantity + deliveredQuantity`. A line with any allocation or delivery can't be removed. |
| Delete | `open`, no linked PO except cancelled or draft, no linked transfer except rejected | Soft delete (`status = deleted`). Drafts linked to it are deleted too. Hidden from lists. |

### Indent list (Procurement → Indent)

Card: indent number, lifecycle chip, delivery chip, created by + date, expected delivery, material (first material name, plus "+N more" when there are several). Newest first. Filter by status. Excludes deleted.

When an indent is created or assigned, notify `assignedTo` (socket event already exists as `inventory:indent-updated`; add an FCM push using the existing notification service).

## Fulfil from stock: transfers

One model (`InventoryTransfer`) covers both transfer types. Add a field `kind: "request" | "order"`.

|  | Transfer Request (pull) | Transfer Order (push) |
| --- | --- | --- |
| Meaning | "Please send us stock" from a site or warehouse | "Move this stock" instruction between two locations |
| Created from | Indent → Fulfil From Stock, or Inventory → Transfer Requests | Inventory → Transfer Order |
| Who can create | User with access to the **destination** | User with access to the **source** |
| Starting status | `requested` | `approved` (no approval step) |
| Linked indent | Usually (optional) | Optional |

### Fulfil From Stock popup (indent detail)

1. User picks **Request from another site** or **Request to warehouse**.
2. Next, the user picks the source location and quantities. Add `GET /inventory/availability?materialIds=a,b&excludeLocationId=<this site>` returning, per active location of the chosen type, the `availableQuantity` of each material. Site Engineers see all warehouses and all project sites in the org here (they need to know where stock is); they can only *act* on locations they have access to.
3. Submit `PATCH /inventory/indents/:id/fulfillment` with `method: "transfer"`, `sourceLocationId` and optional `items[]: { materialId, quantity }`. Today this endpoint always takes the whole remaining quantity (`inventoryWorkflowController.js:822-829`). Change it to accept `items[]`; each quantity must be ≤ the line's requested − allocated − delivered. With no `items`, keep today's behaviour.

### Transfer lifecycle (unchanged steps, small additions)

| Step | Status after | Who | Stock effect | Indent effect |
| --- | --- | --- | --- | --- |
| Create request | `requested` | Destination access | None | `allocatedQuantity` up |
| Create order | `approved` | Source access | None | `allocatedQuantity` and `approvedQuantity` up (if linked) |
| Approve | `approved` | Source access | None | `approvedQuantity` up |
| Reject | `rejected` | Source access | None | Allocation released |
| Cancel (new) | `cancelled` | Either side, only before any dispatch | None | Allocation and approval released |
| Dispatch (partial allowed) | `in_transit` | Source access | Source `availableQuantity` down. Ledger `transfer_out`. | None |
| Receive (partial allowed) | `partially_received` / `received` | Destination access | Destination stock up at dispatched cost. Ledger `transfer_in`. | `deliveredQuantity` up, allocation down |

### Inventory tabs

- **Transfer Order** tab: transfers with `kind = order` where the selected location is source or destination.
- **Transfer Requests** tab: transfers with `kind = request` where the selected location is source ("asked of us", show Approve / Reject / Dispatch) or destination ("we asked", show Receive / Cancel). Return a `direction: "incoming" | "outgoing"` field so the screen can group them.
- There are no detailed screens for these tabs yet. Build the API as above; the frontend will follow.

## Purchase order

### Create (2 steps)

**Step 1: quantity and financial details.** Per indent line the user enters:

| Field | Rule |
| --- | --- |
| Qty for delivery | > 0 and ≤ the line's requested − allocated − delivered (same check as today) |
| Unit price | Required, ≥ 0. "Pricing History" link opens past prices (below). |
| Discount % | Optional, 0–100 |
| GST rate (SGST / CGST) | Dropdown: 0, 5, 12, 18, 28 %. Replaces today's `taxRate`. |

Header: **Additional discount** (₹, ≥ 0) and **Round off amount** (checkbox).

**Step 2: order details.**

| Field | Required | Rule |
| --- | --- | --- |
| Purchase Order ID | Yes | Auto `PO-<FY>-<6-digit seq>`, e.g. `PO-2026-27-000007`. Indian financial year, 1 April to 31 March. Sequence per org per FY from `InventoryCounter` (key `PO-2026-27`). Prefilled; editable; unique per org. |
| Vendor | Yes | Active vendor in the org |
| Deliver to | Yes | `site` ("Direct to site") or `vendor_address`. The Deliveries card shows "Direct to Project" for `site`. |
| Expected delivery | Yes | `YYYY-MM-DD` |
| Delivery address | Yes | Default from the site location's `address` (field already exists on `InventoryLocation`), or the vendor address when delivering to vendor. Store the text on the PO. |
| Billing address | Yes | Pick from the organization's billing addresses (new `Organization.billingAddresses[]`). Store the text on the PO. |
| Remarks | No | Notes for the vendor (`notes`, exists) |
| Attachment | No | Quotation files, up to 10, S3 like indent attachments |
| I agree to the terms & conditions | Yes to create, not for draft | Store `termsAcceptedBy`, `termsAcceptedAt` |

Shown on the PO detail and editable after creation: **Terms & Conditions** text, **Payment Terms** text, **Vendor contact** (from vendor), **Site POC** and **Office POC** (users in the org).

### Tax and totals (computed on the server, never trusted from the client)

Per line:

- gross = qty × unit price
- discount = gross × discount% / 100
- taxable value = gross − discount
- CGST = SGST = taxable value × GST rate / 2 / 100
- line total = taxable value + CGST + SGST

Header:

- Total taxable value, total CGST, total SGST = sums of the lines
- Order amount = sum of line totals − additional discount + shipping cost (keep the existing `shippingCost`, default 0)
- If round off is ticked: `roundOffAmount` = round(order amount) − order amount, and the order amount becomes the rounded value

Store every computed value on the PO so the PDF and reports don't recompute.

### Pricing History

`GET /inventory/materials/:materialId/price-history?vendorId=` returns the last 20 PO lines for this material in the org (PO number, date, vendor, unit price, discount %, GST %), newest first.

### Statuses

The PO detail shows several chips at once, so store them as separate fields.

| Field | Values | Rule |
| --- | --- | --- |
| `status` | `draft`, `open`, `closed`, `cancelled` | "Save to draft" → `draft`. "Create Purchase Order" → `open`. `closed` automatically when fully delivered, or manually (short close). |
| `vendorStatus` | `not_sent`, `sent` | "Mark as sent to vendor" action (and when the PO is shared). Default `not_sent`. |
| `deliveryStatus` | `not_delivered`, `partially_delivered`, `delivered` | From GRN quantities vs ordered |
| `paymentStatus` | `payable_pending` (only value for now) | Placeholder for the Payables module. "Add advance" on the detail screen is out of scope here. |

Mapping from today: `issued` → `open` + `not_delivered`; `partially_received` → `open` + `partially_delivered`; `received` → `closed` + `delivered`; `cancelled` stays.

### Actions

| Action | Allowed when | Effect on the indent |
| --- | --- | --- |
| Save to draft | New, or `draft` | None. Drafts don't reserve quantity; quantities are re-checked when the draft is issued. |
| Edit | `draft`. In `open`, only the header text fields (terms, payment terms, POCs, remarks, expected date). | None |
| Create (issue) | New, or `draft` | `allocatedQuantity` and `approvedQuantity` up. Sets the `ordered` tag. |
| Delete | `draft` only | None |
| Mark as sent to vendor | `open` | None |
| Cancel | `open` with no GRN | Releases allocation and approval |
| Close (short close) | `open` with at least one GRN | Undelivered quantity released back to the indent |
| Create GRN | `open` | See next section |

### Deliveries list (Procurement → Deliveries)

Card: deliver-to label, PO number, status chips, expected delivery, created by + date, vendor, material (first + "+N more"). The **New PO** button here creates a PO without picking an indent first; see open questions.

## Site GRN

**There is no GRN approval step** (Nitin's decision; the flowchart's "Approve GRN" box is dropped). Creating a GRN immediately adds the stock, updates the PO and updates the indent, as `createGoodsReceipt` (`inventoryWorkflowController.js:1501`) does today. Keep that behaviour, add the new fields, and make it atomic.

### Fields

| Field | Rule |
| --- | --- |
| `grnNumber` | `GRN` + 6-digit sequence per org from `InventoryCounter` (key `GRN`), e.g. `GRN000004` |
| `type` | `purchase_order` (shown as "On Purchase Order"). GRNs are always against a PO. |
| `purchaseOrderId`, `locationId`, vendor snapshot | From the PO. One GRN belongs to one PO. |
| `receivedBy`, `receivedDate` | User who physically received (default: creator), and date |
| `invoiceNumber`, `invoiceDate` | Optional, shown on detail |
| `deliveryChallanNumber` | Optional |
| `totalInvoiceAmount` | Incl. GST, optional, ≥ 0. Stored as entered; not used for stock cost. |
| `attachments[]` | Invoice / challan photos or PDFs, up to 10 |
| `items[]` | `materialId`, name, unit (snapshot), `receivedQuantity`, `unitCost` (from the PO line, see *Stock ledger*), `returnedQuantity` (starts at 0) |
| `payableStatus` | `not_recorded` (only value for now; placeholder for Payables) |

The list shows an "Approved" chip in the design. Since every GRN is final when saved, the frontend can show it for every GRN or drop it; no approval field is stored.

### Lifecycle

| Action | Allowed when | Checks | Effect |
| --- | --- | --- | --- |
| Create ("Create GRN" on a PO, or "New GRN" then pick an open PO) | PO `open` | Each quantity > 0 and ≤ ordered − received, checked atomically so two quick submits can't both pass | In one transaction: stock up at the PO location (ledger `grn_in`); PO line `receivedQuantity` up, PO `deliveryStatus` updated, PO `closed` when fully delivered; indent `deliveredQuantity` up and `allocatedQuantity` down, indent auto-closes when every line is delivered. |
| Edit | Any time | Header fields only: invoice number and date, challan number, invoice amount, received by and date, attachments | No stock change. Quantities are never edited; wrong quantities are fixed with Return Material. |
| Return Material | Any time | Per line: quantity ≤ received − already returned, and ≤ current `availableQuantity` at the location | Stock down (ledger `return_to_vendor`). GRN line `returnedQuantity` up. PO line `receivedQuantity` down, so the vendor can re-deliver; if the PO had auto-closed it reopens. Indent `deliveredQuantity` down. Store each return with date, user, reason. |

There is no GRN delete, because stock has already moved.

### Site GRN list (Procurement → Site GRN)

Card: GRN number, payable chip, created by + date, vendor, items, expected delivery (from the PO). Newest first. Detail screen adds project, received by, invoice details, ordered materials with quantities, the Return Material action, and the linked PO with its status chips.

## Stock ledger and quantities

Stock rows (`InventoryItem`, one per location + material) hold the live balance. Add a new append-only collection **`InventoryStockMovement`** and write one entry in the same operation as every balance change. The Material detail summary (Added / Used / Transferred / Issued), the history icon and all valuation read from it. This replaces today's mix of `InventoryPurchase`, `InventoryUsage` and transfer receipts.

Entry fields: `organizationId`, `locationId`, `projectId` (if any), `materialId`, `stockItemId`, `type`, `quantity` (always positive), `direction` (`in` / `out`), `unitCost`, `value` (= quantity × unit cost), `balanceAfter`, `sourceType` + `sourceId` (indent, PO, GRN, transfer, manual), `counterpartyLocationId` (for transfers and issues), `comment`, `createdBy`, `createdAt`.

| Type | Trigger | Direction | Unit cost | Summary bucket |
| --- | --- | --- | --- | --- |
| `opening` | Opening stock on Add Material | in | Entered price | Added |
| `manual_add` | Update Stock → Add to stock | in | Entered price | Added |
| `grn_in` | GRN created | in | PO line taxable unit price (after line discount, before GST) | Added |
| `transfer_in` | Transfer received | in | Cost at dispatch | Added |
| `issue_return` | Holder returns material to the project | in | Holder's running cost | Issued (reduces) |
| `used` | Update Stock → Used from stock | out | Running unit price | Used |
| `transfer_out` | Transfer dispatched | out | Running unit price | Transferred |
| `issued` | Issue to team member | out | Running unit price | Issued |
| `return_to_vendor` | Return Material on a GRN | out | GRN line unit cost | Added (reduces) |

Running unit price = weighted average, recalculated on every `in` (existing `addStock` logic in `utils/inventoryWorkflow.js`). `out` entries don't change it.

Stock row fields to add: `minStockLevel`, `estimatedQuantity`. `totalQuantity` can stay for compatibility but nothing new should depend on it.

### Other inventories (issue to team member)

The Material List "In:" picker shows *Other inventories*. There are **no subcontractors** in this module; the picker's "Subcontractor" chip is not built. Model each team member who holds stock as an `InventoryLocation` with `type: "holder"`, `projectId` (the project it belongs to) and `holderUserId` (a Founder or Site Engineer on that project).

- **Issue:** from the project site to a holder. Project site `issued` out, holder `transfer_in`-style in (use type `issued` on the site entry and `issue_in` on the holder entry). No approval.
- **Use from holder stock:** same Update Stock → Used from stock, on the holder location.
- **Return to project:** holder out, project `issue_return` in.
- Holder locations are created on first issue. Same access as the parent project.

There are no detailed screens for issuing yet. Build the API as above.

## Remove the legacy flow

Delete the old per-project inventory module completely. Do the data migration first (see *Data migration*), then remove the code in the same PR.

**Backend**

| Remove | Replaced by |
| --- | --- |
| `routes/inventoryRoutes.js` and its mount `app.use('/inventory', inventoryRoute)` plus the `require` (`index.js:23`, `:456`) | Workflow routes only |
| `controllers/inventoryController.js` | — |
| `POST /inventory/:projectId` (direct add) | `POST /inventory/locations/:locationId/stock/add` |
| `POST /inventory/usage` | `POST /inventory/locations/:locationId/stock/use` |
| `GET /inventory/:projectId` | `GET /inventory/locations/:locationId/inventory` |
| `GET /inventory/summary/:projectId` | `summary` in `GET /inventory/locations/:locationId/inventory` |
| `GET /inventory/history/:projectId`, `GET /inventory/purchase-history/:projectId` | `GET /inventory/locations/:locationId/movements` |
| `models/InventoryUsage.js`, `models/InventoryPurchase.js` | `InventoryStockMovement`. Drop the models after migration. |
| Swagger entries for the legacy routes in `swagger.yaml` | New entries |

Also update `projectController.js` project delete (around `:638-655`): it deletes `InventoryUsage` and `InventoryItem` by `projectId` but leaves the site location, indents, POs, GRNs, transfers and movements behind. Decided: deleting a project deletes all its inventory and procurement data, inside the existing transaction: the site location and its holder locations, stock rows, stock movements, indents, POs, GRNs, and transfers where this site is the source or destination. Stock already received at another location from such a transfer stays there.

**Frontend (for whoever does the screens)**

These call the legacy API and must move to the new endpoints or be deleted: `Screen/Founder/ProjectDetails.jsx:844`, `Screen/Founder/InventoryStockUpdate.jsx`, `Screen/Founder/ProjectInventory.jsx`, `Screen/Founder/InventoryList.jsx`, `Screen/Founder/InventoryHistory.jsx`, `Screen/SiteEngineer/InventoryUsage.jsx`, `Screen/SiteEngineer/ProjectWork.jsx`.

## API changes

All under `/inventory`, all behind `authen` + `validateRoles(["Founder", "Site Engineer"])` (already in `inventoryWorkflowRoutes.js:7`). Document each one in `swagger.yaml`.

| Method + path | State | Notes |
| --- | --- | --- |
| `GET /materials`, `POST /materials`, `GET/PATCH /materials/:id` | Change | New fields `itemCode`, `brand`, `color`, `size`, `specNotes`, default price, GST, HSN; category optional. Search and filter query params. `POST` accepts optional `stock: { locationId, openingQuantity, unitPrice, minStockLevel, estimatedQuantity }`. |
| `GET /materials/categories` | New | Default + used categories |
| `GET /materials/:id/price-history` | New | Last 20 PO lines |
| `GET /availability` | New | Stock of given materials across locations (for Fulfil From Stock) |
| `GET /locations`, `POST /locations`, `PATCH /locations/:id` | Change | Founder-only checks removed. Add `type=holder` support. |
| `GET /locations/:id/inventory` | Change | Include every active material (0 stock if none), alert state, running price, stock worth, Added/Used/Transferred/Issued from the ledger. Must not write to the DB. |
| `PATCH /locations/:id/stock/:materialId` | New | Set `minStockLevel`, `estimatedQuantity` |
| `POST /locations/:id/stock/add` | New | `{ materialId, quantity, unitPrice, comment }` |
| `POST /locations/:id/stock/use` | New | `{ materialId, quantity, comment }` |
| `POST /locations/:id/stock/issue` | New | `{ materialId, quantity, holderUserId, comment }` |
| `POST /locations/:holderId/stock/return` | New | Holder returns to its project |
| `GET /locations/:id/movements` | New | Ledger, filter by material and type, paginated |
| `GET /indents/next-number` | New | Preview`, e.g. AB012` |
| `GET /indents`, `POST /indents`, `GET /indents/:id` | Change | New fields, statuses, attachments (multipart) |
| `PATCH /indents/:id` | New | Edit and create revision |
| `PATCH /indents/:id/close` | New | Mark as closed |
| `DELETE /indents/:id` | New | Soft delete |
| `PATCH /indents/:id/reject`, `PATCH /indents/:id/cancel` | Remove | Replaced by close and delete |
| `PATCH /indents/:id/fulfillment` | Change | Accept `items[]` for transfers; PO path accepts the new PO fields and `status: "draft"` |
| `GET /transfers`, `POST /transfers`, `GET /transfers/:id` | Change | `kind`, `direction`, list scoped to the user's locations |
| `PATCH /transfers/:id/approve`, `/reject`, `POST /:id/dispatch`, `/receive` | Keep | Make atomic (see *Reliability*) |
| `PATCH /transfers/:id/cancel` | New | Before dispatch only |
| `GET /purchase-orders/next-number` | New | Preview `PO-FY-######` |
| `GET /purchase-orders`, `POST /purchase-orders`, `GET /purchase-orders/:id` | Change | New fields and statuses, indent optional (see questions) |
| `PATCH /purchase-orders/:id` | New | Edit draft, or header text fields when open |
| `PATCH /purchase-orders/:id/issue` | New | Draft → open |
| `PATCH /purchase-orders/:id/sent` | New | Mark sent to vendor |
| `PATCH /purchase-orders/:id/close` | New | Short close |
| `PATCH /purchase-orders/:id/cancel` | Keep | Rules updated |
| `DELETE /purchase-orders/:id` | New | Draft only |
| `GET /goods-receipts`, `POST /goods-receipts`, `GET /goods-receipts/:id` | Change | Create moves stock immediately (as today), now inside a transaction. New fields. |
| `PATCH /goods-receipts/:id` | New | Header fields only; quantities are fixed with Return Material |
| `POST /goods-receipts/:id/returns` | New | Return Material |
| `GET /vendors`, `POST /vendors`, `GET/PATCH /vendors/:id` | Keep |  |
| `GET /billing-addresses` and CRUD | New | Org billing addresses for the PO (could live under organization settings instead) |

Keep the existing socket events (`inventory:indent-updated`, `inventory:updated`, `inventory:item-added`) and emit them on the new actions too.

## Data model changes

Every new collection carries `organizationId` (required, indexed first in every compound index).

| Model | Change |
| --- | --- |
| `InventoryMaterial` | Add `itemCode` (partial unique index on `organizationId + itemCode` when non-empty), `brand`, `color`, `size`, `specNotes`, `defaultUnitPrice`, `defaultGstRate`, `hsnCode`. Make `category` optional. Keep `specifications` for old data. |
| `InventoryLocation` | `type` enum adds `holder`. Add `holder``Use``rId`. Project-site `address` is used for PO delivery address. |
| `inventoryItem` (stock row) | Add `minStockLevel`, `estimatedQuantity`. Add a unique index on `organizationId + locationId + materialId`. `name`, `supplierName`, `companyName` stop being required. `projectId` stays for project sites. |
| `InventoryStockMovement` (new) | Ledger, fields in *Stock ledger*. Indexes: `organizationId + locationId + materialId + createdAt`, `organizationId + sourceType + sourceId`. |
| `InventoryCounter` (new) | `{ organizationId, key, value }`, unique on `organizationId + key`. Keys: `INDENT`, `GRN`, `PO-2026-27`, … Increment with `findOneAndUpdate({ $inc: { value: 1 } }, { upsert: true, new: true })`. |
| `InventoryIndent` | Add `indentNumber` (unique per org), `assignedTo`, `attachments[]`, `revision`, `revisions[]`, `closedBy`, `closedAt`, `fulfilmentStatus`, `deliveryStatus`. Lines: add `remarks`, `approvedQuantity`; rename `fulfilledQuantity` → `deliveredQuantity`. `status` enum becomes `open`, `closed`, `deleted`. |
| `InventoryPurchaseOrder` | Add `poNumber` (unique per org), `financialYear`, `deliverTo`, `deliveryAddress`, `billingAddress`, `attachments[]`, `termsAndConditions`, `paymentTerms`, `termsAcceptedBy/At`, `sitePOC`, `officePOC`, `additionalDiscount`, `roundOff`, `roundOffAmount`, `totalTaxableValue`, `totalCgst`, `totalSgst`, `vendorStatus`, `deliveryStatus`, `paymentStatus`. Lines: add `discountPercent`, `discountAmount`, `taxableValue`, `gstRate` (replaces `taxRate`), `cgstAmount`, `sgstAmount`, `returnedQuantity`. `indentId` stays optional. `status` enum becomes `draft`, `open`, `closed`, `cancelled`. |
| `InventoryGoodsReceipt` | Add `grnNumber`, `type`, `vendorSnapshot`, `invoiceNumber`, `invoiceDate`, `deliveryChallanNumber`, `totalInvoiceAmount`, `attachments[]`, `payableStatus`, `returns[]` (`{ items[], reason, returnedBy, returnedAt }`). Rename line `unitPrice` → `unitCost`; add `returnedQuantity`. |
| `InventoryTransfer` | Add `kind` (`request` / `order`), `cancelledBy`, `cancelledAt`. |
| `Organization` | Add `billingAddresses[]` (`{ label, address, gstin }`). |
| `InventoryUsage`, `InventoryPurchase` | Delete after migration. |

## Tenant isolation and reliability rules

### Tenant isolation (must hold for every endpoint)

1. Take `organizationId` only from `req.user` (set by `authen`). Never read it from body, params or query.
2. Every query on an inventory model includes `organizationId: req.user.organizationId`, including follow-up reads by an ID you got from another document. Replace the current `findById` calls with `findOne({ _id, organizationId })`: `inventoryWorkflowController.js:195` (Project), `:728`, `:1006`, `:1109`, `:1477` (Indent).
3. Every ID from the client (project, location, material, vendor, indent, PO, GRN, transfer, user for `assignedTo` / POC / holder, billing address) is loaded with the org filter before use. A user ID must belong to the same org; `assignedTo`, POCs and team-member holders must also have access to the project.
4. Project access goes through `getAuthorizedProject` / `getAccessibleLocation` in `utils/inventoryWorkflow.js`. Site Engineers: only projects where they are in `siteEngineers`, plus warehouses. List endpoints must apply this filter on the server for Site Engineers even when no `locationId` is sent.
5. Attachments: S3 keys include the org ID; signed URLs are only returned after the parent document passed rules 1–4.
6. Socket events go only to the project room (`project-<id>`), whose join is already authorized (`index.js:83`).

### Reliability

The database already runs transactions (project delete uses a session in `projectController.js`). Use a Mongo transaction for every action that changes more than one document:

- GRN create, GRN return
- Transfer dispatch, transfer receive, transfer order create
- PO issue, cancel, close
- Stock add / use / issue / return (stock row + ledger entry)
- Indent revision, close, delete

Inside the transaction, re-check quantities with conditional updates (for example `availableQuantity: { $gte: qty }`) so two quick clicks can't both pass. Today GRN create, transfer receive and dispatch check first and save later (`inventoryWorkflowController.js:1530-1653`, `:1236-1337`, `:1148-1202`), so a double submit can add stock twice. The manual rollbacks in `catch` blocks can go once transactions are used.

GET endpoints must not write. Today `getProjectLocation` (`utils/inventoryWorkflow.js:33`) upserts the site location and back-fills stock rows on every read. Create the site location when the project is created (and once in the migration), and make reads use `findOne`.

### Tests

Extend `tests/inventoryWorkflowController.test.js` to cover: cross-org IDs rejected for every endpoint that takes an ID; Site Engineer blocked from another project's location; two GRNs saved in parallel can't exceed the PO quantity; PO tax maths (discount, GST split, additional discount, round off); indent revision can't drop below allocated + delivered; FY rollover of the PO number on 1 April.

## Data migration

Write one idempotent script in `Backend/scripts/` (like `provisionOrganization.js`). Run it on each environment before deploying the new code. Take a database backup first.

1. **Site locations.** For every project, create its `project_site` location if missing.
2. **Materials.** For every stock row with `materialId: null`, find or create the org material by lower-cased name + unit, and link it. Set `locationId` from the project's site location.
3. **Merge duplicates.** If two stock rows now share location + material, merge them (sum quantities, weighted price) before creating the unique index.
4. **Ledger.** Turn history into `InventoryStockMovement` entries: `InventoryPurchase` → `manual_add` (no PO) or `grn_in` (has PO); `InventoryUsage` → `used`; transfer dispatches and receipts → `transfer_out` / `transfer_in`. If the ledger sum for a row doesn't match `availableQuantity`, add one `opening` adjustment entry and log it.
5. **Numbers.** Give existing indents, POs and GRNs numbers in creation order (`AB001… with the org's initials`, `PO-<FY of createdAt>-000001…`, `GRN000001…`) and set each counter to the last value used.
6. **Statuses.** Indents: `submitted`, `sourcing`, `partially_fulfilled` → `open`; `fulfilled`, `rejected` → `closed`; `cancelled` → `deleted`. Rename `fulfilledQuantity` → `deliveredQuantity`; set `approvedQuantity` from issued POs and approved transfers. POs: mapping in *Purchase order*. Existing GRNs: `no status change needed` (their stock is already in). Transfers: `kind = request`.
7. **Drop** `inventoryusages` and `inventorypurchases` only after Nitin has checked the numbers on one real project.

## Open questions

All of these were answered by Nitin on 3 December 2026. The rest of this document already follows the decisions.

| # | Question | Decision |
| --- | --- | --- |
| 1 | Subcontractors in Other inventories? | No. Team members only. |
| 2 | Site Supervisor access? | None. |
| 3 | GRN without a PO? | No. GRN only against a PO; small cash buys use Update Stock → Add to stock. |
| 4 | PO without an indent ("New PO")? | Allowed. User picks the project site and materials; no indent is updated. |
| 5 | GRN approval? | **No approval step.** Saving a GRN adds the stock immediately. |
| 6 | Does stock cost include GST, additional discount and shipping? | No. Unit cost = taxable unit price after line discount. |
| 7 | IGST for out-of-state vendors? | CGST + SGST only for now. |
| 8 | What is "Balance estimated qty"? | A rough estimate of how much the site will use, entered manually by the Founder or a Site Engineer. Not calculated. |
| 9 | "Additional Details" on Add Material, "Expected on" on Material detail | Later, when the design is ready. Don't build now. |
| 10 | Share on indent and PO | Handled in the app. No backend work. |
| 11 | Payables ("Payable pending", "Add advance") | Later. Only the status fields now. |
| 12 | Attachment limits | 10 files; images and PDF up to 10 MB, video up to 50 MB. |
| 13 | Keep manual "Add to stock"? | Keep. |
| 14 | Return to vendor reopens the PO? | Yes. |
| 15 | Indent number prefix | First two letters of the organization name, e.g. "ABC Construction" → AB001. |
| 16 | Deleting a project with POs or GRNs | Allowed. It deletes the project's indents, POs, GRNs, transfers and inventory too. |
