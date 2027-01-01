# Frontend Atoms and Theme Variables

This is the frontend design-system reference for agents working in this repository. Read it before creating or modifying a React screen or component.

## Atom location and rules

Atoms are located in `Frontend/src/Components/atoms/`. Each atom keeps its JSX and CSS in separate files and generally exposes a class-name based styling API.

Use an existing atom before using MUI. Use MUI only when no existing atom supports the required behavior. Do not create a duplicate atom for a one-off screen requirement.

### Button

- Source: `Frontend/src/Components/atoms/Button/Button.jsx`
- Styles: `Frontend/src/Components/atoms/Button/Button.css`
- Import:

  ```jsx
  import Button from "../../Components/atoms/Button/Button";
  ```

- Common props:
  - `variant`: usually `primary`, `outlined`, or `contained`
  - `size`: `default`, `compact`, `wide`, or `small` (a low button with a thin border for choices and tools inside a list or toolbar, such as Present / Half Day / Absent and the filter on the Attendance tab; it gets taller on touch screens). Sizes come from `--button-small-*`.
  - `icon`: icon name rendered through the Icon atom
  - `startIcon` and `endIcon`: custom React nodes
  - `iconOnly`, `fullWidth`, `disabled`, `state`, and `type`
- With `variant="contained"`, the `icon` is drawn white so it shows on the filled background.
- `variant="neutral"` is a quiet white button with a gray border and dark text; hover only tints it light gray (no primary color). Use it for a row of choices where the picked one switches to `contained` (for example Present / Half Day / Absent on the Attendance tab).
- `variant="soft-green"`, `"soft-orange"` and `"soft-red"` give a tinted fill, border and text in the compact StatusChips colors (`--color-status-chip-compact-<tone>-*`). Use them for a picked status choice, such as Present (green), Half Day (orange) and Absent (red) on the Attendance tab.
- Use `state="running"` for a busy action when the existing state behavior is appropriate. The atom supplies the busy icon and `aria-busy`.
- Prefer an accessible text label. Use `iconOnly` only when an accessible `aria-label` is provided.

  ```jsx
  <Button
    type="submit"
    variant="contained"
    state={isSaving ? "running" : undefined}
    disabled={isSaving}
  >
    Save changes
  </Button>
  ```

### RoundIconButton

- Source: `Frontend/src/Components/atoms/RoundIconButton/RoundIconButton.jsx`
- Styles: `Frontend/src/Components/atoms/RoundIconButton/RoundIconButton.css`
- Import:

  ```jsx
  import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
  ```

- Use it for icon-only header actions such as the back arrow (`icon="arrow-back"`) and the more-actions button on GRN, indent and deliveries details. Step forms get their back arrow from `FormStepHeader`. Detail page headers always use the vertical `icon="more-vert"`; list rows always use the horizontal `more-horiz`, instead of an MUI `IconButton`.
- Renders a round, borderless button with the given Icon atom name. Always pass `aria-label`; native button props such as `onClick`, `disabled` and `aria-haspopup` are forwarded. For an "Under development" placeholder, wrap it in a Tooltip and pass `aria-disabled="true"` (shows a not-allowed cursor).
- Sizing comes from `--round-icon-button-padding` and `--round-icon-button-radius` (`sizing` in `themePrimitives.js`).

  ```jsx
  <RoundIconButton icon="arrow-back" aria-label="Back to indents" onClick={onBack} />
  <RoundIconButton icon="more-vert" aria-label="More actions for MT005" aria-haspopup="dialog" onClick={openActions} />
  ```

### Input

- Source: `Frontend/src/Components/atoms/Input/Input.jsx`
- Styles: `Frontend/src/Components/atoms/Input/Input.css`
- Import:

  ```jsx
  import Input from "../../Components/atoms/Input/Input";
  ```

- Supports text inputs, password inputs, textareas (`type="textarea"`), and selects (`select`).
- A select draws its own down chevron (the `collapse` icon) instead of the browser arrow, inset by `--input-padding-inline` and sized by `--input-select-arrow-width` / `--input-select-arrow-height`.
- A textarea starts at the same height as a text input and grows with its content. The vertical resize handle stays as the visual cue that it is multi-line; a height the user drags to is kept until the content needs more. `rows` sets the minimum number of lines (default 1); omit it unless a taller empty box is wanted.
- Relevant props include `label`, `id`, `required`, `disabled`, `icon`, `endIcon`, `validationState`, `validationMessage`, `aria-describedby`, and native input props such as `value`, `onChange`, `name`, and `placeholder`.
- Use `validationState="error"` or `validationState="success"` with a meaningful `validationMessage` rather than rendering an unrelated validation label.
- Keep labels associated with controls. The atom generates a stable ID when one is not supplied.

  ```jsx
  <Input
    id="project-name"
    label="Project name"
    value={projectName}
    onChange={(event) => setProjectName(event.target.value)}
    validationState={error ? "error" : undefined}
    validationMessage={error}
    required
  />
  ```
- `suggestions`: draws the select chevron on a text input whose screen shows its own suggestion list, such as Labour type and material Category (`SuggestionField.jsx`). It only adds the arrow; the screen renders the list and the combobox attributes.
- `suffix`: short text shown inside the field after the value, such as a unit (`suffix="set"`). It is decorative (`aria-hidden`), so put the unit in the label or `aria-label` too. Not shown on textareas.

### Icon

- Source: `Frontend/src/Components/atoms/Icon/Icon.jsx`
- Icon names: `Frontend/src/Components/atoms/Icon/icon-names.js` (generated; do not edit manually)
- Styles: `Frontend/src/Components/atoms/Icon/Icon.css`
- Import:

  ```jsx
  import { Icon } from "../../Components/atoms/Icon/Icon";
  ```

- Use a name from `ICON_NAMES`. Available names include `add-user-male`, `building`, `calendar`, `check-mark`, `close`, `done`, `file`, `folder-open` (two-tone folder in its own colors; use `gradient={null}`), `google` (own colors; use `gradient={null}`), `link-off`, `lock`, `mail`, `multiply`, `package`, `pencil`, `plus-math`, `spinner`, `store`, `tower-crane`, `user`, and `worker`.
- `size` supports `xs`, `sm`, `md`, `lg`, `xl`, `xxl`, and `button`.
- `gradient` supports `primary`, `inverted`, `disabled`, and `success`; pass `gradient={null}` when the SVG sprite should be used without the gradient background.
- Decorative icons are `aria-hidden` by default. Supply `label` when the icon itself conveys information.
- If a new source SVG is added under `Frontend/public/icons/`, run `npm run icons` from `Frontend/` to regenerate icon assets and names.

### ToggleSwitch

- Source: `Frontend/src/Components/atoms/ToggleSwitch/ToggleSwitch.jsx`
- Styles: `Frontend/src/Components/atoms/ToggleSwitch/ToggleSwitch.css`
- Import:

  ```jsx
  import ToggleSwitch from "../../Components/atoms/ToggleSwitch/ToggleSwitch";
  ```

- Use it for a boolean setting. It forwards native checkbox props such as `checked`, `defaultChecked`, `onChange`, `disabled`, and `name`.
- Provide `label` unless the surrounding UI already supplies an equivalent accessible name.

  ```jsx
  <ToggleSwitch
    label="Email notifications"
    checked={emailNotifications}
    onChange={(event) => setEmailNotifications(event.target.checked)}
  />
  ```

### RadioButton

- Source: `Frontend/src/Components/atoms/RadioButton/RadioButton.jsx`
- Styles: `Frontend/src/Components/atoms/RadioButton/RadioButton.css`
- Import:

  ```jsx
  import RadioButton from "../../Components/atoms/RadioButton/RadioButton";
  ```

- Use it for one option in a radio group. Provide the same `name` to related radio buttons and forward native radio props such as `value`, `checked`, `onChange`, and `disabled`.
- Provide a visible `label` or an equivalent accessible name.
- Props include `label`, `id`, `className`, `style`, and `size`; the atom generates a stable input ID when `id` is omitted.
- `size` defaults to `md`. Use `size="md"` for the compact control (22px outer circle with a 10px selected dot); `size="lg"` uses the base dimensions. The shared `name` keeps options mutually exclusive.
- Radio sizing tokens are defined in the `sizing` group and wired through `componentStyles.radioButton` in `themePrimitives.js`; do not add or edit generated CSS variables directly.

  ```jsx
  <RadioButton
    size="md"
    name="report-duration"
    value="today"
    checked={duration === "today"}
    onChange={() => setDuration("today")}
    label="Today"
  />
  ```

### CameraCapture

- Source: `Frontend/src/Components/atoms/CameraCapture/CameraCapture.jsx`
- Styles: `Frontend/src/Components/atoms/CameraCapture/CameraCapture.css`
- Use it whenever a screen needs live photo capture instead of implementing `getUserMedia` locally.
- Props:
  - `open`: controls whether the camera dialog is open.
  - `onCapture(file)`: receives the captured JPEG or accepted crop `File`. Return `false` to keep the current capture step open when validation fails.
  - `onClose(reason)`: called when the user cancels or a photo is accepted; `reason` is `cancel` or `captured`.
  - `facingMode`: `environment` by default; pass `user` for selfie/profile capture.
  - `title`: optional dialog title.
- `cropImage`: defaults to `false`. Set it to `true` to open the built-in `ImageCropDialog` immediately after capture.
- The atom stops active camera tracks when closed or unmounted and reports camera access/capture failures through Popup.

  ```jsx
  <CameraCapture
    open={cameraOpen}
    facingMode="user"
    cropImage={true}
    onCapture={(file) => selectImage(file)}
    onClose={() => setCameraOpen(false)}
  />
  ```

### ImageCropDialog

- Source: `Frontend/src/Components/atoms/ImageCropDialog/ImageCropDialog.jsx`
- Styles: `Frontend/src/Components/atoms/ImageCropDialog/ImageCropDialog.css`
- Use it to draw a free-form crop over an image. The crop can use any aspect ratio.
- It can be rendered independently for gallery/file selection. `CameraCapture` uses it internally when `cropImage` is `true`.
- Props: `open`, `file`, `onClose`, `onCrop(croppedFile)`, `onUseOriginal(file)`, and optional `title`.
- `onCrop` and `onUseOriginal` are responsible for accepting the image and updating the controlled dialog state.
- Cropped images are returned as JPEG `File` objects with their longest edge capped at 1600 pixels.

  ```jsx
  <ImageCropDialog
    open={Boolean(fileToCrop)}
    file={fileToCrop}
    onClose={closeCrop}
    onCrop={replaceSelectedFile}
    onUseOriginal={useSelectedFile}
  />
  ```

### StatusChips

- Source: `Frontend/src/Components/atoms/StatusChips/StatusChips.jsx`
- Styles: `Frontend/src/Components/atoms/StatusChips/StatusChips.css`
- Import:

  ```jsx
  import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
  ```

- Use it for compact, non-interactive status values.
- Built-in status-to-tone mappings are `ongoing` → orange, `completed`/`approved` → green, `draft` → gray, `upcoming` → blue, and `cancelled`/`rejected` → red.
- Use `label` for display text and `tone` only when the default mapping does not express the intended meaning.
- `variant="compact"` renders an outlined chip without the dot (10px medium text, 2px × 9px padding, 10px radius, sized by its content) with its own per-tone text, background and border colors (`--status-chip-compact-<tone>-*`). Use it for list rows and detail headers.

  ```jsx
  <StatusChips status="completed" label="Completed" />
  <StatusChips status="upcoming" label="Not delivered" variant="compact" />
  ```

### DetailSection

- Source: `Frontend/src/Components/atoms/DetailSection/DetailSection.jsx`
- Styles: `Frontend/src/Components/atoms/DetailSection/DetailSection.css`
- Import:

  ```jsx
  import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
  ```

- Use it for every titled card on a detail page (Info, Linked indent, Delivery & Billing, Remarks, item lists), such as the Deliveries, Site GRN and Indent details. Don't build section headers by hand.
- Props: `title`, optional `icon` (a rendered element, preferably the Icon atom), `meta` (muted text on the right of the header, for example an item count), `collapsible` with `defaultExpanded` (or controlled `expanded` plus `onToggle`), `flush` (removes body padding for full-width rows), `className` and `bodyClassName`.
- A collapsible section renders its header as a button with `aria-expanded` and `aria-controls`; the chevron animation respects `prefers-reduced-motion`.

  ```jsx
  <DetailSection title="Linked indent">...</DetailSection>
  <DetailSection collapsible title="Delivery & Billing Details" icon={<Icon variant="open-parcel" gradient="primary" />}>...</DetailSection>
  <DetailSection flush title="Requested Items" meta="3 Items">...</DetailSection>
  ```

### Dialog

- Source: `Frontend/src/Components/atoms/Dialog/Dialog.jsx`
- Styles: `Frontend/src/Components/atoms/Dialog/Dialog.css`
- Import:

  ```jsx
  import Dialog from "../../Components/atoms/Dialog/Dialog";
  ```

- Use it for every modal form or confirmation instead of the MUI Dialog. It uses the native `<dialog>` with `showModal()`, so focus moves into it, the page behind is inert, and Escape asks to close.
- Props: `open`, `onClose` (called for Escape, backdrop click and nothing else; the parent decides, for example `() => !saving && setOpen(false)`), `title` (rendered as the labelled heading), `subtitle` (muted line under the title), `closeLabel` (shows a × button with that accessible label; it calls `onClose`), `closeIcon` (icon name for that button, default `multiply`; `close` is a thin × that takes the text color), `closeDisabled`, `actions` (buttons in the footer), `size` (`xs`, `xsm`, `sm` or `md`; `xsm` is 25rem, for a small form such as Add Paid Amount), `closeOnBackdrop`, `className` and `bodyClassName`.
- MUI pickers or menus inside it must not portal to `body` (the dialog sits in the top layer), for example `SelectProps={{ MenuProps: { disablePortal: true } }}`.
- A file input inside it is safe: cancelling the file picker does not close the dialog. Show form errors inside the dialog, because a Popup sits dimmed behind the backdrop while it is open.
- Children render only while open. The body is a grid with `--dialog-gap` between items.
- The title and the × are centred on one row. A `subtitle` goes in a row of its own underneath, so the × stays level with the title line, not the middle of title plus subtitle. The × keeps its large tap area, but a negative margin stops it from making the header taller than the title.
- In an `xs` or `xsm` dialog the footer buttons always share one row, each taking an equal width (for example Cancel and Save revision side by side).
- Below 900px it opens as a bottom sheet: full width, rounded top corners, sliding up, with the footer buttons sharing the width. MUI dialogs get the same bottom-sheet layout from the theme (`customizations/feedback.jsx`), except `fullScreen` ones.

  ```jsx
  <Dialog
    open={open}
    onClose={() => !saving && setOpen(false)}
    title="Add vendor"
    actions={<>
      <Button variant="outlined" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
      <Button variant="contained" disabled={saving} state={saving ? "running" : undefined} onClick={save}>Save vendor</Button>
    </>}
  >
    <Input required label="Vendor name" value={name} onChange={(event) => setName(event.target.value)} />
  </Dialog>
  ```

### Tooltip

- Source: `Frontend/src/Components/atoms/Tooltip/Tooltip.jsx`
- Styles: `Frontend/src/Components/atoms/Tooltip/Tooltip.css`
- Import:

  ```jsx
  import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
  ```

- Use it for every tooltip instead of the MUI Tooltip. It opens on hover, keyboard focus and tap; a tap outside, Escape or scrolling closes it. The bubble is fixed to the viewport, so scrolling or clipped containers don't hide it, and it respects `prefers-reduced-motion`.
- Props: `title` (text or a small node), `placement` (`top`, the default, which flips below when there is no room; `bottom`; or `right`, as in the sidebar), `truncate` (cuts the children off with an ellipsis, makes them focusable and only opens when the text is actually cut off), `className`, `children`.
- Without `truncate`, wrap one element, preferably focusable (a button or link), so keyboard users can reach it; it gets `aria-describedby` while the tooltip is open. The wrapper adds no box of its own.
- Sizing and layer come from `--tooltip-*` (`sizing` in `themePrimitives.js`).

  ```jsx
  <Tooltip title={item.name} truncate>{item.name}</Tooltip>
  <Tooltip title="Under development"><RoundIconButton icon="more-vert" aria-label="More actions" aria-disabled="true" /></Tooltip>
  ```

### Skeleton

- Source: `Frontend/src/Components/atoms/Skeleton/Skeleton.jsx`
- Styles: `Frontend/src/Components/atoms/Skeleton/Skeleton.css`
- Import:

  ```jsx
  import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
  ```

- Use it instead of the MUI Skeleton, only for content that comes from the backend.
- Props: `variant` (`text` (default, one line tall), `rect`, `rounded` or `circle`), `width`, `height` (token or relative units such as `"60%"` or `"6rem"`), `className` and `style`.
- It is hidden from assistive technology; label the loading container instead (for example `aria-label="Loading purchase orders"`). The wave stops under `prefers-reduced-motion`.

  ```jsx
  <Skeleton width="60%" />
  <Skeleton variant="rounded" width="6rem" height="1.5rem" />
  ```

### ListItemCard

- Source: `Frontend/src/Components/atoms/ListItemCard/ListItemCard.jsx` (`ListItemCard` and `ListItemCardList`)
- Use it for clickable list rows such as the indent, deliveries and task lists.
- The card fills the full width of its container (no max width).
- Below 900px the detail text is smaller (`--font-list-item-card-value-mobile-font-size`, `--font-list-item-card-label-mobile-font-size`). A detail with `hideOnMobile: true` is hidden below 900px (for example the deliveries list's Vendor).
- Below 900px the title and status chips share one row (More button on the right), and the details sit under a divider in content-sized columns spread across the card, label above value, with a detail's `sub` (for example the created date) after the value, separated by a dot.
- `action`: an optional button (for example the task list's "+ Update" button, the same MUI button as the material list's Update) shown on the right in place of the More button. Clicks on it don't open the card; the button handles its own `onClick`. Keys pressed on inner buttons no longer trigger the card's `onClick`.
- The More button renders only when `onMore` is given (horizontal `more-horiz` Icon); otherwise an empty spacer keeps the columns aligned.
- Each entry in `statuses` takes `label`, plus optional `status`, `tone` and `variant`, which are passed to StatusChips. Use `variant: "compact"` with a `tone` for document statuses so list rows match the detail pages.

  ```jsx
  <ListItemCard
    title="MT005"
    statuses={[{ label: "Open", tone: "green", variant: "compact" }]}
    details={[{ label: "Material", value: "Brick" }]}
    onClick={openIndent}
  />
  ```

### ComingSoon (molecule)

- Source: `Frontend/src/Components/molecules/ComingSoon/ComingSoon.jsx`
- Styles: `Frontend/src/Components/molecules/ComingSoon/ComingSoon.css`
- Placeholder card for a section that is not built yet (project Misc Expenses tab, Inventory transfer tabs). Optional `title` and `message` props; defaults read "This page will come soon".

  ```jsx
  <ComingSoon />
  ```

### BottomActionBar (molecule)

- Source: `Frontend/src/Components/molecules/BottomActionBar/BottomActionBar.jsx`
- Styles: `Frontend/src/Components/molecules/BottomActionBar/BottomActionBar.css`
- Import:

  ```jsx
  import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
  ```

- Page-level footer for primary actions (for example Save to draft / Create Purchase Order). The page renders its own buttons as children.
- Renders only on project module routes (`/founder/project/:id`, `/founder/projects/:id/*`, `/site-engineer/projects/:id/*`); returns `null` elsewhere.
- Inside `AppLayout` it is portalled into a slot under the scrolling content area, so it stays at the bottom of the viewport, right of the sidebar, level with the Logout row. Both use `--bottom-bar-height`. Outside `AppLayout` (e.g. Storybook) it renders inline as a sticky footer.
- Props: `children`, `align` (`end` default, `between`, `start`), `className`, `aria-label` (default "Page actions").
- `floatingOnPhone`: below 900px the bar loses its background and border and its buttons float over the bottom-right of the content, just above the bottom nav, like a floating action button. Use it for a page's single Add/Create action (Add Task, Add Material, Create Indent); step forms keep the full bar. The project content area gets bottom padding automatically so the last item isn't covered.
- Below 600px a full (non-floating) bar keeps its buttons in one row; each button takes an equal share of the width instead of stacking.
- Render at most one per page. The scroll area shrinks automatically, so no extra bottom padding is needed.

  ```jsx
  <BottomActionBar>
    <Button variant="outlined" size="compact" onClick={saveDraft}>Save to draft</Button>
    <Button variant="contained" size="compact" onClick={submit} disabled={!canSubmit}>Create Purchase Order</Button>
  </BottomActionBar>
  ```

### NavbarActionsSlot (molecule)

- Source: `Frontend/src/Components/molecules/NavbarActionsSlot/NavbarActionsSlotContext.js`
- `AppLayout` exposes a spot in the app navbar (left of the bell) through this context. A screen reads it with `useContext` and portals its own action there with `createPortal`, for example the project page's chat icon (on every screen size). The spot is hidden while empty, and the value is `null` outside `AppLayout`.

### NotificationCenter (molecule)

- Source: `Frontend/src/Components/molecules/NotificationCenter/NotificationCenter.jsx`
- Styles: `Frontend/src/Components/molecules/NotificationCenter/NotificationCenter.css`
- The navbar bell (rendered by `AppNavbar`). Shows the unread count as a badge and opens a scrollable card (MUI Popover) listing the signed-in user's notifications from `GET /notification`, newest first, with "Load older" paging and "Mark all as read". Clicking an entry marks it read and navigates to its `url`.
- New entries arrive live: `App.jsx` listens for the socket event `inbox:new` and re-dispatches it as the window event `notifications:inbox` (`INBOX_EVENT` in `services/notificationCenterService.js`). Screens don't render it themselves.
- Sizes and colors come from the `notificationCenter*` tokens in `themePrimitives.js` (`--notification-center-*`, `--color-notification-center-*`).

### AppBottomNav (molecule)

- Source: `Frontend/src/Components/molecules/AppBottomNav/AppBottomNav.jsx`
- Styles: `Frontend/src/Components/molecules/AppBottomNav/AppBottomNav.css`
- The phone and tablet tab bar (Home, Projects, Assets). Founders add projects from the dashboard's floating Add Project button instead. `AppLayout` renders it under the content area; it hides from 900px up, where the sidebar takes over. Screens don't render it themselves.
- Props: `items`, each `{ label, shortLabel?, path, Icon }` (`shortLabel` is shown when given). `AppLayout` leaves out items marked `comingSoon` or `hideInBottomNav`. The active tab follows the current route and gets `aria-current="page"`.
- Height comes from `--bottom-nav-height` (`bottomNavHeight` in `themePrimitives.js`), plus the device's bottom safe area.

### SidebarProjects (molecule)

- Source: `Frontend/src/Components/molecules/SidebarProjects/SidebarProjects.jsx`
- Styles: `Frontend/src/Components/molecules/SidebarProjects/SidebarProjects.css`
- The sidebar's Projects item with the user's projects listed under it. `AppLayout` renders it for the menu item marked `showProjects`; screens don't render it themselves.
- The list opens when the user enters Projects and closes when they leave; the chevron shows or hides it. The open project is highlighted and gets `aria-current="page"`. About six projects show before the list scrolls.
- Props: `item` (the menu item: `label`, `path` of the project list, `Icon`) and `isSiteEngineer`.
- The list comes from `fetchProjectList` in `services/projectListService.js`. After a screen adds, renames or deletes a project, call `notifyProjectsChanged()` from the same file so the list reloads.
- Sizes come from the `sidebar*` tokens in `themePrimitives.js` (`--sidebar-item-*`, `--sidebar-projects-*`, `--font-sidebar-project-font-size`).

### FormStepHeader (molecule)

- Source: `Frontend/src/Components/molecules/FormStepHeader/FormStepHeader.jsx`
- Styles: `Frontend/src/Components/molecules/FormStepHeader/FormStepHeader.css`
- Import:

  ```jsx
  import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
  ```

- Shared header for full-page step forms (Create PO, Create Indent, Create GRN, Return Material, Add New Material): round back button and an `h1` title, followed by the step in small lowercase orange (`--palette-primary-main`) text in brackets, e.g. "Select Material (step 1 of 3)". There is no eyebrow line. Use it instead of hand-built `<header>` markup in a step form.
- Props: `title`, `step` (optional, e.g. "step 1 of 3"; the brackets are added for you, omit it on single-step forms), `onBack` (omit to hide the back button), `backLabel` (aria-label, default "Back"), `backDisabled`, `card` (boxes the header on the light detail-header surface with a border and radius, as on Create New Labour), `className`.
- The title is `--font-h4-font-size` and drops to `--font-form-step-header-title-mobile-font-size` (1.3rem) below 600px. With `card` it is `--font-h6-font-size` semibold on every screen size, the same as the Labour Details header.

  ```jsx
  <FormStepHeader step={`step ${step} of 3`} title="Select Material" backLabel="Back to materials" backDisabled={saving} onBack={goBack} />
  ```

### DeletionRequest (molecules)

- Source: `Frontend/src/Components/molecules/DeletionRequest/RequestDeleteDialog.jsx` and `DeletionRequestNotice.jsx`
- Styles: `Frontend/src/Components/molecules/DeletionRequest/DeletionRequest.css`
- The "Site Engineer requests, Founder approves" delete flow, used for tasks (`TaskProgressDetails`) and materials (`MaterialDeleteActions`).
- `RequestDeleteDialog`: props `open`, `itemLabel`, `onClose`, `onSubmit(reason)`. Built on the Dialog, Input (textarea) and Button atoms. It requires a reason, shows the busy state while `onSubmit` runs, and closes only when `onSubmit` returns `true` (the caller shows the Popup).
- `DeletionRequestNotice`: props `request` (`{ requestedBy, reason, requestedAt }`), `itemLabel`, `canReview`, `busy` (`""`, `"approve"` or `"reject"`), `onApprove`, `onReject`. Shows a red compact "Delete requested" StatusChip with who asked, when and why. With `canReview` (the Founder) it adds Reject and Approve side by side on one row, each taking half the width. Renders nothing when there is no pending request.

  ```jsx
  <DeletionRequestNotice request={task.deletionRequest} itemLabel={task.title} canReview={isFounder} busy={busy} onApprove={approve} onReject={reject} />
  <RequestDeleteDialog open={open} itemLabel={task.title} onClose={() => setOpen(false)} onSubmit={sendRequest} />
  ```

### DialogModal (molecule)

- Source: `Frontend/src/Components/molecules/DialogModal/DialogModal.jsx`
- Styles: `Frontend/src/Components/molecules/DialogModal/DialogModal.css`
- Stories: `Frontend/src/Components/molecules/DialogModal/DialogModal.stories.jsx`
- Import:

  ```jsx
  import DialogModal from "../../Components/molecules/DialogModal/DialogModal";
  ```

- Modal with a fixed header and footer and a scrolling body, built on the MUI Dialog with the Button, Input and Icon atoms. It is a separate component from the `Dialog` atom: use it for modals that need a header search or extra header actions, such as picker or list modals.
- Props: `open`, `onClose(event, reason)` (`reason` is `closeButton`, `escapeKeyDown` or `backdropClick`), `title` (labelled `h2`), `subtitle`, `children` (body), `footer` (buttons or other footer content), `width` (number in px or any CSS size; default `--dialog-modal-width`), `headerActions` (extra controls left of the close button), `search`, `showCloseButton` (default `true`), `closeOnBackdropClick` (default `true`), `className`, `aria-label` (used when there is no `title`).
- `search`: `{ variant, value, onChange(value, event), placeholder, label }`. `variant: "open"` shows the search field in the header. `variant: "compact"` shows a search icon button that expands the field under the header. Escape collapses a compact search and clears it before it closes the dialog.
- The parent controls the search value and filters the body itself. The compact search resets each time the dialog closes.
- Width presets: `var(--dialog-modal-width-sm)` (22.5rem), `-md` (26rem), `-lg` (32.5rem), `-xl` (37rem). Pass one as `width` instead of a px number.
- In `headerActions`, give icon buttons `className="dialog-modal__header-button"` so they match the built-in search and close buttons.
- Used by: `IndentActionsModal` and the Work Category, unit and Add Attachment pickers in `CreateTaskForm`.
- Sizes, colors and type come from the `dialogModal*` tokens in `themePrimitives.js` (`--dialog-modal-*`, `--color-dialog-modal-*` and `--font-dialog-modal-*`). The transition is turned off when `prefers-reduced-motion` is set.

  ```jsx
  <DialogModal
    open={open}
    onClose={() => !saving && setOpen(false)}
    title="Select material"
    subtitle="Pick the materials to add"
    search={{ variant: "compact", value: query, onChange: setQuery, placeholder: "Search materials" }}
    footer={<>
      <Button variant="outlined" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
      <Button variant="contained" disabled={saving || !selected.length} onClick={add}>Add</Button>
    </>}
  >
    {/* Filtered material list */}
  </DialogModal>
  ```

### Popup notifications

- Atom source: `Frontend/src/Components/atoms/Popup/Popup.jsx`
- Context hook: `Frontend/src/contexts/usePopup.js`
- Provider: `Frontend/src/contexts/PopupProvider.jsx`
- The provider is mounted by `Frontend/src/App.jsx`.
- For new success/error notifications, use `showPopup` from `usePopup`; do not use React Toastify.

  ```jsx
  import usePopup from "../../contexts/usePopup";

  const { showPopup } = usePopup();

  showPopup({
    title: "Saved",
    message: "The project was updated.",
    variant: "success",
  });
  ```

- Supported variants are `success` and `error`. `duration` defaults to 3000 ms; use `duration: 0` only when the popup must remain until dismissed.
- A success popup's dismiss button shows an arrow by default. Pass `closeIcon: "close"` to show an X instead, as the live notification popups in `App.jsx` do. Those close themselves after `motion.notificationPopupDurationMs` (`themePrimitives.js`); clicking the popup body opens the linked screen, and the X only dismisses it.
- Do not call `usePopup` outside `PopupProvider`.

## CSS and theme variables

### Source of truth

Theme tokens belong in `Frontend/src/shared-theme/themePrimitives.js`. The file contains grouped exports such as:

- `gray`: grayscale palette
- `colorSchemes`: MUI palette values
- `fontSizing` and `fontWeight`: typography tokens
- `sizing`: dimensions and spacing
- `colors`: component colors
- `motion`: transition durations and easing
- `effects`: opacity and interaction effects
- `shape`: radii and borders
- `componentStyles`: inline custom-property maps used by atoms

Add a token to the appropriate existing group. Use a clear camelCase key because the generator converts it to kebab-case.

### Generated variables

`Frontend/src/utils/variablesGenerator.mjs` generates `Frontend/src/shared-theme/variables.css` from the primitive exports. The generated file is imported globally by `Frontend/src/main.jsx`.

Run this command from `Frontend/` after changing theme primitives:

```bash
npm run variables
```

Never edit `Frontend/src/shared-theme/variables.css` manually; it is generated and begins with an `AUTO-GENERATED FILE` notice.

The generator emits variables in these namespaces:

- palette: `--palette-primary-main`
- font: `--font-body-font-size`
- sizing: `--button-height`
- color: `--color-input-error`
- motion: `--motion-fast-duration`
- effect: `--effect-disabled-opacity`
- shape: `--shape-*`
- font weight: `--font-weight-*`
- activate account: `--activate-account-*`

Use the generated variables in CSS:

```css
.project-card {
  border-radius: var(--shape-card-radius);
  color: var(--palette-text-primary);
  transition: background-color var(--motion-fast-duration) var(--motion-easing);
}
```

If a token is needed by an atom's inline `componentStyles` map, add the corresponding mapping in `themePrimitives.js` as well as the primitive value, then regenerate the CSS variables.

### Styling rules

- Keep component JSX and CSS in separate files.
- Prefer existing variables over hard-coded colors, spacing, radii, font sizes, and motion values.
- Put reusable design tokens in `themePrimitives.js`; put component-specific selectors and layout rules in the component CSS file.
- Do not edit generated CSS or generated icon files directly.
- Respect `prefers-reduced-motion` for new animations and transitions.
- Do not apply shimmer/skeleton effects to icons, photos, or decorative assets. Restrict loading placeholders to backend-dependent text/data.

## Validation checklist

From `Frontend/`, run the smallest relevant checks:

```bash
npm run variables
npm run lint
```

Also run `npm run icons` when icon source files change, and run the relevant build or tests when behavior requires it.
