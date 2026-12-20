import { useEffect, useId, useRef, useState } from "react";
import Dialog from "@mui/material/Dialog";
import useMediaQuery from "@mui/material/useMediaQuery";
import Button from "../../atoms/Button/Button";
import Input from "../../atoms/Input/Input";
import { Icon } from "../../atoms/Icon/Icon";
import "./DialogModal.css";

const SEARCH_VARIANTS = ["compact", "open"];
// The close icon uses the title colour instead of the primary orange. Icon sets its gradient
// variables inline, so its style prop is the only way to recolour it without editing the atom.
const CLOSE_ICON_STYLE = { "--icon-gradient-primary": "var(--color-dialog-modal-title-text)" };

const toCssSize = (value) => (typeof value === "number" ? `${value}px` : value);

/**
 * Reusable modal dialog with a fixed header/footer and a scrolling body.
 *
 * search: { variant: 'compact' | 'open', value, onChange(value, event), placeholder, label }
 * onClose(event, reason): reason is 'closeButton', 'escapeKeyDown' or 'backdropClick'.
 */
export default function DialogModal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width,
  headerActions,
  search,
  showCloseButton = true,
  closeOnBackdropClick = true,
  className = "",
  "aria-label": ariaLabel,
}) {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const subtitleId = `${baseId}-subtitle`;
  const searchInputId = `${baseId}-search`;
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  const searchVariant = search && SEARCH_VARIANTS.includes(search.variant) ? search.variant : null;
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchToggleRef = useRef(null);
  const showSearchInput = searchVariant === "open" || (searchVariant === "compact" && searchExpanded);

  // Reset the compact search each time the dialog closes.
  useEffect(() => {
    if (!open) setSearchExpanded(false);
  }, [open]);

  // Move focus into the compact search once it has expanded.
  useEffect(() => {
    if (searchVariant === "compact" && searchExpanded) {
      document.getElementById(searchInputId)?.focus();
    }
  }, [searchVariant, searchExpanded, searchInputId]);

  const handleDialogClose = (event, reason) => {
    if (reason === "backdropClick" && !closeOnBackdropClick) return;
    onClose?.(event, reason);
  };

  const collapseSearch = () => {
    setSearchExpanded(false);
    search?.onChange?.("");
    searchToggleRef.current?.focus();
  };

  const toggleSearch = () => {
    if (searchExpanded) collapseSearch();
    else setSearchExpanded(true);
  };

  const handleSearchKeyDown = (event) => {
    // In compact mode, Escape collapses the search before it closes the dialog.
    if (event.key === "Escape" && searchVariant === "compact") {
      event.stopPropagation();
      collapseSearch();
    }
  };

  const searchLabel = search?.label || search?.placeholder || "Search";

  const searchInput = showSearchInput && (
    <div className={`dialog-modal__search dialog-modal__search--${searchVariant}`}>
      <Input
        id={searchInputId}
        type="text"
        inputMode="search"
        size="free"
        icon="search"
        iconColor="var(--color-dashboard-muted-text)"
        value={search.value ?? ""}
        onChange={(event) => search.onChange?.(event.target.value, event)}
        onKeyDown={handleSearchKeyDown}
        placeholder={search.placeholder}
        aria-label={searchLabel}
        autoComplete="off"
      />
    </div>
  );

  const paperClasses = ["dialog-modal", className].filter(Boolean).join(" ");
  const paperStyle = width !== undefined ? { "--dialog-modal-width": toCssSize(width) } : undefined;

  return (
    <Dialog
      open={open}
      onClose={handleDialogClose}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : ariaLabel}
      aria-describedby={subtitle ? subtitleId : undefined}
      transitionDuration={reduceMotion ? 0 : undefined}
      maxWidth={false}
      slotProps={{
        paper: { className: paperClasses, style: paperStyle },
        backdrop: { className: "dialog-modal__backdrop" },
      }}
    >
      <div className="dialog-modal__header">
        <div className="dialog-modal__heading">
          {title && (
            <h2 id={titleId} className="dialog-modal__title">
              {title}
            </h2>
          )}
          {subtitle && (
            <p id={subtitleId} className="dialog-modal__subtitle">
              {subtitle}
            </p>
          )}
        </div>

        {searchVariant === "open" && searchInput}

        {(headerActions || searchVariant === "compact" || showCloseButton) && (
          <div className="dialog-modal__header-actions">
            {headerActions}
            {searchVariant === "compact" && (
              <Button
                ref={searchToggleRef}
                iconOnly
                border={false}
                hover={false}
                className={`dialog-modal__header-button${searchExpanded ? " dialog-modal__header-button--active" : ""}`}
                onClick={toggleSearch}
                aria-label={searchExpanded ? "Close search" : searchLabel}
                aria-expanded={searchExpanded}
                aria-controls={searchExpanded ? searchInputId : undefined}
              >
                <Icon variant="search" size="md" gradient="primary" />
              </Button>
            )}
            {showCloseButton && (
              <Button
                iconOnly
                border={false}
                hover={false}
                className="dialog-modal__header-button dialog-modal__close"
                onClick={(event) => onClose?.(event, "closeButton")}
                aria-label="Close dialog"
              >
                <Icon variant="multiply" size="md" gradient="primary" style={CLOSE_ICON_STYLE} />
              </Button>
            )}
          </div>
        )}
      </div>

      {searchVariant === "compact" && searchInput}

      <div className="dialog-modal__body">{children}</div>

      {footer && <div className="dialog-modal__footer">{footer}</div>}
    </Dialog>
  );
}
