import { useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import axiosInstance from "../../utils/axiosInstance";
import usePopup from "../../contexts/usePopup";
import "./CreatePurchaseOrder.css";
import "./CreateLabourForm.css";

const EMPTY_FORM = {
  name: "",
  labourType: "",
  payoutType: "daily",
  workingHours: "8",
  dailyWage: "",
  overtimeWage: "",
};

const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;

function validate(form) {
  const errors = {};
  if (!form.name.trim()) errors.name = "Name is required.";
  const hours = Number(form.workingHours);
  if (form.workingHours === "" || !(hours > 0 && hours <= 24)) errors.workingHours = "Enter hours between 1 and 24.";
  const wage = Number(form.dailyWage);
  if (form.dailyWage === "" || !(wage > 0)) errors.dailyWage = "Enter the wage per day.";
  if (form.overtimeWage !== "" && !(Number(form.overtimeWage) >= 0)) errors.overtimeWage = "Enter a valid amount.";
  return errors;
}

// Full-page "Create New Labour" form opened from the Attendance tab's Add Worker button.
// Saved with POST /workers, then assigned to the project with POST /workers/:id/assign.
// The Workers API stores name, daily wage and payout type only; labour type,
// working hours and overtime wage are not part of it yet.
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
    let created = null;
    try {
      const res = await axiosInstance.post("/workers", {
        name,
        dailyWage: Number(form.dailyWage),
        payoutType: form.payoutType,
      });
      created = res.data?.worker;
      await axiosInstance.post(`/workers/${created._id}/assign`, { projectId });
      showPopup({ title: "Labour created", message: `${name} was added to this project.`, variant: "success" });
      onCreated();
    } catch (error) {
      if (created) {
        showPopup({
          title: "Labour not assigned",
          message: `${name} was created but could not be added to this project. ${errorMessage(error, "")}`.trim(),
          variant: "error",
        });
        onCreated();
      } else {
        showPopup({ title: "Labour not created", message: errorMessage(error, "Please try again."), variant: "error" });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="po-step po-step--embedded create-labour">
      <div className="po-step__inner">
        <FormStepHeader
          card
          eyebrow="Attendance / Add Worker"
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
            <Input select size="free" required label="Wage type" {...field("payoutType")}>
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
              label="Labour wage/day"
              aria-label="Labour wage per day in rupees"
              placeholder="₹ Enter wage"
              {...field("dailyWage")}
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
