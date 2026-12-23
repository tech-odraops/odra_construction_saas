import { useEffect, useId, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import RadioButton from "../../Components/atoms/RadioButton/RadioButton";
import DialogModal from "../../Components/molecules/DialogModal/DialogModal";
import "./RadioPickerModal.css";

// Pick one of `options` ({ value, label, disabled }); the choice is only passed on by Confirm.
export default function RadioPickerModal({ open, title, options, value, onClose, onConfirm }) {
  const name = useId();
  const [selected, setSelected] = useState("");

  useEffect(() => {
    if (open) setSelected(value || options.find((option) => !option.disabled)?.value || "");
  }, [open, options, value]);

  return (
    <DialogModal
      open={open}
      onClose={onClose}
      title={title}
      width="var(--dialog-modal-width-md)"
      className="radio-picker-modal"
      footer={<>
        <Button variant="outlined" onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!selected} onClick={() => onConfirm(selected)}>Confirm</Button>
      </>}
    >
      <div className="radio-picker" role="radiogroup" aria-label={title}>
        {options.map((option) => (
          <RadioButton
            key={option.value}
            className="radio-picker__option"
            name={name}
            value={option.value}
            label={option.label}
            disabled={option.disabled}
            checked={selected === option.value}
            onChange={() => setSelected(option.value)}
          />
        ))}
      </div>
    </DialogModal>
  );
}
