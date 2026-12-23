import { useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import { createLabour } from "../../services/labourService";
import usePopup from "../../contexts/usePopup";
import "./CreatePurchaseOrder.css";
import "./CreateLabourForm.css";

const EMPTY_FORM = {
  name: "",
  labourType: "",
  wageType: "daily",
  workingHours: "8",
  wage: "",
  overtimeWage: "",
};

const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;

function validate(form) {
  const errors = {};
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
// The labourer belongs to this project and joins today.
export default function CreateLabourForm({ projectId, onCancel, onCreated }) {
  const { showPopup } = usePopup();
  const [form, setForm] = useState(EMPTY_FORM);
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
    const nextErrors = validate(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const name = form.name.trim();
    setSaving(true);
    try {
      await createLabour(projectId, {
        name,
        labourType: form.labourType.trim(),
        wageType: form.wageType,
        wage: Number(form.wage),
        workingHours: Number(form.workingHours),
        overtimeWage: Number(form.overtimeWage) || 0,
      });
      showPopup({ title: "Labour created", message: `${name} was added to this project.`, variant: "success" });
      onCreated();
    } catch (error) {
      showPopup({ title: "Labour not created", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="po-step po-step--embedded create-labour">
      <div className="po-step__inner">
        <FormStepHeader
          card
          title="Create New Labour"
          backLabel="Back to attendance"
          backDisabled={saving}
          onBack={cancel}
        />

        <form id="create-labour-form" className="create-labour__layout" onSubmit={submit} noValidate>
          <section className="create-labour__card" aria-labelledby="create-labour-personal">
            <h2 id="create-labour-personal" className="create-labour__card-title">Personal Details</h2>
            <div className="create-labour__fields">
            <Input size="free" required label="Name" placeholder="Enter name" maxLength={100} {...field("name")} />
            <Input size="free" label="Labour type" placeholder="Mason, M/F helper.." maxLength={60} {...field("labourType")} />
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

        <BottomActionBar aria-label="Create labour actions">
          <Button variant="outlined" size="compact" disabled={saving} onClick={cancel}>Cancel</Button>
          <Button
            type="submit"
            form="create-labour-form"
            variant="contained"
            size="compact"
            disabled={saving}
            state={saving ? "running" : undefined}
          >
            {saving ? "Creating…" : "Create"}
          </Button>
        </BottomActionBar>
      </div>
    </div>
  );
}
