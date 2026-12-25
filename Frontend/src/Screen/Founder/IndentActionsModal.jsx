import { Box } from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import FileDownloadOutlinedIcon from "@mui/icons-material/FileDownloadOutlined";
import ReplyIcon from "@mui/icons-material/Reply";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import DialogModal from "../../Components/molecules/DialogModal/DialogModal";

export default function IndentActionsModal({
  open,
  indent,
  busy = false,
  title = "Indent Actions",
  canMarkClosed,
  canEdit,
  canDelete,
  editDisabledReason,
  onClose,
  onMarkClosed,
  onDownload,
  onShare,
  onEdit,
  onDelete,
}) {
  const isOpen = indent?.status === "Open";
  const showClose = canMarkClosed ?? isOpen;
  const showEdit = canEdit ?? isOpen;
  const showDelete = canDelete ?? isOpen;
  return (
    <DialogModal open={open} onClose={onClose} title={title} subtitle={indent?.id} width="var(--dialog-modal-width-sm)">
      {indent && (
        <Box sx={{ display: "grid" }}>
          {showClose && <ActionRow icon={<CheckIcon />} label="Mark as Closed" tone="success" onClick={onMarkClosed} disabled={busy} />}
          {onDownload && <ActionRow icon={<FileDownloadOutlinedIcon />} label="Download" onClick={onDownload} disabled={busy} />}
          {onShare && <ActionRow icon={<ReplyIcon />} label="Share" onClick={onShare} disabled={busy} />}
          {showEdit && <ActionRow icon={<EditIcon />} label="Edit and Create Revision" onClick={onEdit} disabled={busy} disabledReason={editDisabledReason} />}
          {showDelete && <ActionRow icon={<DeleteIcon />} label="Delete" tone="danger" onClick={onDelete} disabled={busy} />}
        </Box>
      )}
    </DialogModal>
  );
}

function ActionRow({ icon, label, tone, onClick, disabled = false, disabledReason }) {
  const success = tone === "success";
  const danger = tone === "danger";
  return (
    <Box component="button" type="button" onClick={disabledReason ? undefined : onClick} disabled={disabled} title={disabledReason} aria-disabled={disabledReason ? "true" : undefined} aria-busy={disabled || undefined} sx={{ "&:disabled, &[aria-disabled='true']": { opacity: "var(--effect-disabled-opacity)", cursor: "not-allowed" }, minHeight: 38, width: "100%", display: "flex", alignItems: "center", gap: 1, px: 1, my: 0.25, border: 0, borderBottom: tone ? 0 : "1px solid var(--color-dashboard-border)", borderRadius: tone ? 1.5 : 0, bgcolor: success ? "var(--color-status-chip-completed-background)" : danger ? "var(--palette-error-light)" : "transparent", color: success ? "var(--color-status-chip-completed-text)" : danger ? "var(--palette-error-main)" : "var(--color-organization-profile-text)", textAlign: "left", font: "inherit", fontSize: "var(--font-caption-font-size)", fontWeight: "var(--font-weight-semibold)", cursor: "pointer", "&:hover": { bgcolor: success ? "var(--color-status-chip-completed-background)" : danger ? "var(--palette-error-light)" : "var(--gray-100)" }, "& svg": { fontSize: "var(--icon-sm)" } }}>
      {icon}<span>{label}</span>
    </Box>
  );
}
