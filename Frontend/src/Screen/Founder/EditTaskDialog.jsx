import { useEffect, useId, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import DialogModal from "../../Components/molecules/DialogModal/DialogModal";
import usePopup from "../../contexts/usePopup";
import "./EditTaskDialog.css";

// Same limits as validateUpdateTask in the backend.
const TITLE_MAX = 150;
const DESCRIPTION_MAX = 2000;

const formFrom = (task) => ({
  title: task?.title || "",
  description: task?.description || "",
  categoryId: task?.categoryId?._id || "",
  progressUnitId: task?.progressUnitId?._id || "",
  totalQuantity: task?.totalQuantity ?? "",
  startDate: task?.startDate ? String(task.startDate).slice(0, 10) : "",
  endDate: task?.endDate ? String(task.endDate).slice(0, 10) : "",
});

// Active options, plus the task's current one even if it was deactivated since.
const selectable = (options, currentId) => options.filter((option) => option.isActive !== false || option._id === currentId);

// `onSave(updates)` must reject when saving fails; the dialog then stays open with the user's changes.
export default function EditTaskDialog({ open, task, categories = [], units = [], onClose, onSave }) {
  const { showPopup } = usePopup();
  const formId = useId();
  const [form, setForm] = useState(() => formFrom(task));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);

  // Load the task only when the dialog opens, so a live task update can't wipe what is being typed.
  useEffect(() => {
    if (open === wasOpen) return;
    setWasOpen(open);
    if (!open) return;
    setForm(formFrom(task));
    setErrors({});
  }, [open, wasOpen, task]);

  const update = (field) => (event) => {
    const { value } = event.target;
    setForm((current) => ({ ...current, [field]: value }));
    // Either date can fix an invalid range.
    setErrors((current) => ({ ...current, [field === "startDate" ? "endDate" : field]: undefined }));
  };

  const fieldProps = (field) => ({
    size: "free",
    value: form[field],
    disabled: saving,
    onChange: update(field),
    validationState: errors[field] ? "error" : undefined,
    validationMessage: errors[field],
  });

  const handleClose = () => { if (!saving) onClose(); };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const title = form.title.trim();
    const next = {};
    if (!title) next.title = "Enter a task name.";
    if (!form.categoryId) next.categoryId = "Select a category.";
    if (!form.progressUnitId) next.progressUnitId = "Select a progress unit.";
    if (!(Number(form.totalQuantity) > 0)) next.totalQuantity = "Enter a quantity greater than zero.";
    if (form.startDate && form.endDate && form.startDate > form.endDate) next.endDate = "End date must be on or after the start date.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      await onSave({
        ...form,
        title,
        totalQuantity: Number(form.totalQuantity),
        startDate: form.startDate || null,
        endDate: form.endDate || null,
      });
      showPopup({ variant: "success", title: "Task updated", message: "The task details have been saved." });
      onClose();
    } catch (error) {
      showPopup({ variant: "error", title: "Task could not be updated", message: error.response?.data?.message || "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogModal
      open={open}
      onClose={handleClose}
      title="Edit Task Details"
      width="var(--dialog-modal-width-lg)"
      className="edit-task"
      footer={<>
        <Button variant="outlined" disabled={saving} onClick={handleClose}>Cancel</Button>
        <Button type="submit" form={formId} variant="contained" disabled={saving} state={saving ? "running" : undefined}>Save Changes</Button>
      </>}
    >
      <form id={formId} className="edit-task__form" noValidate onSubmit={handleSubmit}>
        <Input {...fieldProps("title")} required label="Task name" placeholder="Enter task name" maxLength={TITLE_MAX} />
        <Input {...fieldProps("categoryId")} select required label="Category">
          <option value="" disabled>Select category</option>
          {selectable(categories, form.categoryId).map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}
        </Input>
        <Input {...fieldProps("progressUnitId")} select required label="Progress unit">
          <option value="" disabled>Select unit</option>
          {selectable(units, form.progressUnitId).map((unit) => <option key={unit._id} value={unit._id}>{unit.name} ({unit.abbreviation})</option>)}
        </Input>
        <Input {...fieldProps("totalQuantity")} type="number" required label="Total Quantity" placeholder="Enter quantity" min={0} step="any" />
        <Input {...fieldProps("startDate")} type="date" label="Start Date" max={form.endDate || undefined} />
        <Input {...fieldProps("endDate")} type="date" label="End Date" min={form.startDate || undefined} />
        <Input {...fieldProps("description")} type="textarea" rows={2} label="Description" maxLength={DESCRIPTION_MAX} />
      </form>
    </DialogModal>
  );
}
