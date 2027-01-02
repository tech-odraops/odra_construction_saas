import { useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import { createLabour, updateLabour } from "../../services/labourService";
import usePopup from "../../contexts/usePopup";
import { errorMessage, indiaToday } from "../../utils/labourFormat";
import LabourTypeField from "./LabourTypeField";
import "./CreatePurchaseOrder.css";
import "./CreateLabourForm.css";

const EMPTY_FORM = {
  name: "",
  labourType: "",
  wageType: "daily",
  workingHours: "8",
  wage: "",
  overtimeWage: "",
  joiningDate: "",
};

const toForm = (labour) => ({
  name: labour.name || "",
  labourType: labour.labourType || "",
  wageType: labour.wageType || "daily",
  workingHours: String(labour.workingHours || 8),
  wage: String(labour.wage || ""),
  overtimeWage: labour.overtimeWage ? String(labour.overtimeWage) : "",
});

function validate(form, isEdit) {
  const errors = {};
  if (!isEdit && !form.joiningDate) errors.joiningDate = "Joining date is required.";
  else if (!isEdit && form.joiningDate > indiaToday()) errors.joiningDate = "Joining date can't be in the future.";
  if (!form.name.trim()) errors.name = "Name is required.";
  const hours = Number(form.workingHours);
  if (form.workingHours === "" || !(hours > 0 && hours <= 24)) errors.workingHours = "Enter hours up to 24.";
  if (form.wage === "" || !(Number(form.wage) > 0)) {
    errors.wage = form.wageType === "monthly" ? "Enter the wage per month." : "Enter the wage per day.";
  }
  if (form.overtimeWage !== "" && !(Number(form.overtimeWage) >= 0)) errors.overtimeWage = "Enter a valid amount.";
  return errors;
}

// Full-page "Create New Labour" form opened from the Attendance tab's Add Worker button.
// The labourer belongs to this project and joins on the picked date (today by default).
// With `labour` it becomes "Update Labour and wages"; a new wage applies from today.
// `onSaved` gets the API response when updating.
export default function CreateLabourForm({ projectId, labour = null, onCancel, onSaved }) {
  const isEdit = Boolean(labour);
  const { showPopup } = usePopup();
  const [form, setForm] = useState(() => (labour ? toForm(labour) : { ...EMPTY_FORM, joiningDate: indiaToday() }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const field = (key) => ({
    value: form[key],
    disabled: saving,
    validationState: errors[key] ? "error" : undefined,
    validationMessage: errors[key],
    onChange: (event) => {
      const { value } = event.target;
      setForm((current) => ({ ...current, [key]: value }));
      if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
    },
  });

  const cancel = () => {
    if (!saving) onCancel();
  };

  const submit = async (event) => {
    event?.preventDefault();
    if (saving) return;
    const nextErrors = validate(form, isEdit);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const name = form.name.trim();
    const values = {
      name,
      labourType: form.labourType.trim(),
      wageType: form.wageType,
      wage: Number(form.wage),
      workingHours: Number(form.workingHours),
      overtimeWage: Number(form.overtimeWage) || 0,
      ...(isEdit ? {} : { joiningDate: form.joiningDate }),
    };
    setSaving(true);
    try {
      const response = isEdit ? await updateLabour(labour._id, values) : await createLabour(projectId, values);
      showPopup(isEdit
        ? { title: "Labour updated", message: `${name}'s details were saved.`, variant: "success" }
        : { title: "Labour created", message: `${name} was added to this project.`, variant: "success" });
      onSaved(response);
    } catch (error) {
      showPopup({ title: isEdit ? "Labour not updated" : "Labour not created", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="po-step po-step--embedded create-labour">
      <div className="po-step__inner">
        <FormStepHeader
          card
          title={isEdit ? "Update Labour and wages" : "Create New Labour"}
          backLabel={isEdit ? "Back to labour details" : "Back to attendance"}
          backDisabled={saving}
          onBack={cancel}
        />

        <form id="create-labour-form" className="create-labour__layout" onSubmit={submit} noValidate>
          <section className="create-labour__card" aria-labelledby="create-labour-personal">
            <h2 id="create-labour-personal" className="create-labour__card-title">Personal Details</h2>
            <div className="create-labour__fields">
            <Input size="free" required label="Name" placeholder="Enter name" maxLength={100} {...field("name")} />
            <LabourTypeField
              projectId={projectId || labour?.projectId}
              value={form.labourType}
              disabled={saving}
              onChange={(labourType) => setForm((current) => ({ ...current, labourType }))}
            />
            {!isEdit && <Input size="free" required type="date" label="Joining date" max={indiaToday()} {...field("joiningDate")} />}
            </div>
          </section>

          <section className="create-labour__card" aria-labelledby="create-labour-wage">
            <h2 id="create-labour-wage" className="create-labour__card-title">Wage details</h2>
            <div className="create-labour__fields create-labour__fields--pair">
            <Input select size="free" required label="Wage type" {...field("wageType")}>
              <option value="daily">Daily</option>
              <option value="monthly">Monthly</option>
            </Input>
            <Input
              size="free"
              type="number"
              min="1"
              max="24"
              required
              label="Working hours"
              aria-label="Working hours per day"
              suffix="hrs"
              endIcon="pencil"
              endIconColor="var(--palette-primary-main)"
              {...field("workingHours")}
            />
            <Input
              size="free"
              type="number"
              min="0"
              required
              label={form.wageType === "monthly" ? "Labour wage/month" : "Labour wage/day"}
              aria-label={`Labour wage per ${form.wageType === "monthly" ? "month" : "day"} in rupees`}
              placeholder="₹ Enter wage"
              {...field("wage")}
            />
            <Input
              size="free"
              type="number"
              min="0"
              label="Overtime wage / hr"
              aria-label="Overtime wage per hour in rupees"
              placeholder="₹ Enter Overtime"
              {...field("overtimeWage")}
            />
            </div>
          </section>
        </form>

        <BottomActionBar aria-label={isEdit ? "Update labour and wages actions" : "Create labour actions"}>
          <Button variant="outlined" size="compact" disabled={saving} onClick={cancel}>Cancel</Button>
          <Button
            type="submit"
            form="create-labour-form"
            variant="contained"
            size="compact"
            disabled={saving}
            state={saving ? "running" : undefined}
          >
            {isEdit ? (saving ? "Saving…" : "Save") : (saving ? "Creating…" : "Create")}
          </Button>
        </BottomActionBar>
      </div>
    </div>
  );
}
