import { useEffect, useState } from "react";
import Button from "../../atoms/Button/Button";
import Dialog from "../../atoms/Dialog/Dialog";
import Input from "../../atoms/Input/Input";

const MAX_REASON = 500;

// Asks a Site Engineer why something should be deleted. onSubmit(reason)
// sends the request and returns true when it went through.
export default function RequestDeleteDialog({ open, itemLabel, onClose, onSubmit }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason("");
    setError("");
  }, [open]);

  const submit = async (event) => {
    event?.preventDefault();
    if (saving) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Add a reason so the Founder knows why.");
      return;
    }
    setSaving(true);
    try {
      if (await onSubmit(trimmed)) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      size="xs"
      title="Request delete"
      subtitle={`The Founder will be asked to delete ${itemLabel}.`}
      closeLabel="Close request delete"
      closeDisabled={saving}
      actions={<>
        <Button variant="outlined" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={saving} state={saving ? "running" : undefined} onClick={submit}>Send request</Button>
      </>}
    >
      <form onSubmit={submit} noValidate>
        <Input
          type="textarea"
          rows={3}
          required
          label="Reason"
          placeholder="For example: added by mistake"
          value={reason}
          maxLength={MAX_REASON}
          disabled={saving}
          onChange={(event) => { setReason(event.target.value); if (error) setError(""); }}
          validationState={error ? "error" : undefined}
          validationMessage={error || undefined}
        />
      </form>
    </Dialog>
  );
}
