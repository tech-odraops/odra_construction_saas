import { useEffect, useId, useRef } from "react";
import Button from "../Button/Button";
import "./Dialog.css";

export default function Dialog({
  open,
  onClose,
  title,
  subtitle,
  closeLabel,
  closeIcon = "multiply",
  closeDisabled = false,
  actions,
  size = "sm",
  closeOnBackdrop = true,
  className = "",
  bodyClassName = "",
  children,
  ...props
}) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);

  // Escape fires "cancel"; the parent decides whether to close.
  // Closing a file picker inside the dialog also fires "cancel", which bubbles up here.
  const handleCancel = (event) => {
    if (event.target !== dialogRef.current) return;
    event.preventDefault();
    onClose?.();
  };

  const handleClick = (event) => {
    if (closeOnBackdrop && event.target === dialogRef.current) onClose?.();
  };

  return (
    <dialog
      ref={dialogRef}
      className={["dialog-atom", `dialog-atom--${size}`, className].filter(Boolean).join(" ")}
      aria-labelledby={title ? titleId : undefined}
      onCancel={handleCancel}
      onClick={handleClick}
      {...props}
    >
      {open && <div className="dialog-atom__panel">
        {(title || closeLabel) && <div className="dialog-atom__header">
          <div className="dialog-atom__heading">
            {title && <h2 id={titleId} className="dialog-atom__title">{title}</h2>}
            {subtitle && <p className="dialog-atom__subtitle">{subtitle}</p>}
          </div>
          {closeLabel && <Button className="dialog-atom__close" variant="outlined" border={false} iconOnly icon={closeIcon} aria-label={closeLabel} disabled={closeDisabled} onClick={onClose} />}
        </div>}
        <div className={["dialog-atom__body", bodyClassName].filter(Boolean).join(" ")}>{children}</div>
        {actions && <div className="dialog-atom__actions">{actions}</div>}
      </div>}
    </dialog>
  );
}
