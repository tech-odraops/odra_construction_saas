import { useEffect, useId, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Input from "../../Components/atoms/Input/Input";
import usePopup from "../../contexts/usePopup";
import axiosInstance from "../../utils/axiosInstance";
import { notifyProjectsChanged } from "../../services/projectListService";
import "./EditProjectDialog.css";

// Local calendar day as YYYY-MM-DD, so the field shows the same day as the project card.
const toDateInput = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  const pad = (number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// Mount it only while open, so the fields start from the current project.
export default function EditProjectDialog({ project, projectId, onClose, onSaved }) {
  const { showPopup } = usePopup();
  const formId = useId();
  const nameId = useId();
  const [initialDates] = useState(() => ({
    startDate: toDateInput(project.startDate),
    endDate: toDateInput(project.endDate),
  }));
  const [title, setTitle] = useState(project.title || "");
  const [startDate, setStartDate] = useState(initialDates.startDate);
  const [endDate, setEndDate] = useState(initialDates.endDate);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  // The dialog focuses its first control (the close button) on open; start on the name instead.
  useEffect(() => { document.getElementById(nameId)?.focus(); }, [nameId]);

  const close = () => { if (!saving) onClose(); };

  const save = async (event) => {
    event.preventDefault();
    if (saving) return;

    const startChanged = startDate !== initialDates.startDate;
    const endChanged = endDate !== initialDates.endDate;
    const nextErrors = {};
    if (!title.trim()) nextErrors.title = "Project name is required.";
    if (startChanged && !startDate) nextErrors.startDate = "Start date is required.";
    if ((startChanged || endChanged) && startDate && endDate && endDate < startDate) {
      nextErrors.endDate = "End date cannot be before the start date.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      const { data } = await axiosInstance.patch(`/projects/${projectId}/title`, {
        title: title.trim(),
        ...(startChanged ? { startDate } : {}),
        ...(endChanged ? { endDate: endDate || null } : {}),
      });
      onSaved({
        title: data.project.title,
        startDate: data.project.startDate,
        endDate: data.project.endDate,
      });
      notifyProjectsChanged();
      showPopup({ title: "Saved", message: "The project was updated.", variant: "success" });
      onClose();
    } catch (error) {
      console.error("Update project error:", error);
      // Shown inside the dialog: popups render behind the modal.
      setErrors({ form: error.response?.data?.message || "Could not update the project." });
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      size="xs"
      className="edit-project"
      title="Edit Project"
      closeLabel="Close edit project"
      closeIcon="close"
      closeDisabled={saving}
      onClose={close}
      actions={
        <Button type="submit" form={formId} variant="contained" disabled={saving} state={saving ? "running" : undefined}>
          Save
        </Button>
      }
    >
      <form id={formId} className="edit-project__form" onSubmit={save} noValidate>
        <Input
          required
          id={nameId}
          size="free"
          label="Project Name"
          placeholder="Enter name"
          value={title}
          disabled={saving}
          onChange={(event) => setTitle(event.target.value)}
          validationState={errors.title ? "error" : undefined}
          validationMessage={errors.title}
        />
        <div className="edit-project__dates">
          <Input
            size="free"
            type="date"
            label="Start Date"
            value={startDate}
            max={endDate || undefined}
            disabled={saving}
            onChange={(event) => setStartDate(event.target.value)}
            validationState={errors.startDate ? "error" : undefined}
            validationMessage={errors.startDate}
          />
          <Input
            size="free"
            type="date"
            label="End Date"
            value={endDate}
            min={startDate || undefined}
            disabled={saving}
            onChange={(event) => setEndDate(event.target.value)}
            validationState={errors.endDate ? "error" : undefined}
            validationMessage={errors.endDate}
          />
        </div>
        {errors.form && <p className="edit-project__error" role="alert">{errors.form}</p>}
      </form>
    </Dialog>
  );
}
