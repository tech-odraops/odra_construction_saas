import { Box, Dialog, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import CheckIcon from "@mui/icons-material/Check";
import ReplyIcon from "@mui/icons-material/Reply";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";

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
  onShare,
  onEdit,
  onDelete,
}) {
  const isOpen = indent?.status === "Open";
  const showClose = canMarkClosed ?? isOpen;
  const showEdit = canEdit ?? isOpen;
  const showDelete = canDelete ?? isOpen;
  return (
    <Dialog open={open} onClose={onClose} PaperProps={{ sx: { width: 270, maxWidth: "calc(100% - 32px)", m: 1, p: 1.5, borderRadius: 3 } }}>
      {indent && <>
        <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", mb: 1.25 }}>
          <Box>
            <Typography sx={{ fontWeight: "var(--font-weight-bold)", lineHeight: 1.3 }}>{title}</Typography>
            <Typography sx={{ color: "var(--color-dashboard-muted-text)", fontSize: "var(--font-caption-font-size)" }}>{indent.id}</Typography>
          </Box>
          <IconButton aria-label={`Close ${title.toLowerCase()}`} size="small" onClick={onClose} sx={{ bgcolor: "var(--gray-100)", borderRadius: 1 }}><CloseIcon fontSize="small" /></IconButton>
        </Box>
        <Box sx={{ display: "grid" }}>
          {showClose && <ActionRow icon={<CheckIcon />} label="Mark as Closed" tone="success" onClick={onMarkClosed} disabled={busy} />}
          <ActionRow icon={<ReplyIcon />} label="Share" onClick={onShare} disabled={busy} />
          {showEdit && <ActionRow icon={<EditIcon />} label="Edit and Create Revision" onClick={onEdit} disabled={busy} disabledReason={editDisabledReason} />}
          {showDelete && <ActionRow icon={<DeleteIcon />} label="Delete" tone="danger" onClick={onDelete} disabled={busy} />}
        </Box>
      </>}
    </Dialog>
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
