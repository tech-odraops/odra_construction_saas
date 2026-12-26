import RadioButton from "../../Components/atoms/RadioButton/RadioButton";
import { Icon } from "../../Components/atoms/Icon/Icon";
import "./FulfillSourceOption.css";

// One selectable card in the Fulfill From Stock dialog.
export default function FulfillSourceOption({ name, value, selected, disabled = false, onSelect, icon, title, description }) {
  return (
    <RadioButton
      className="fulfill-source-option"
      name={name}
      value={value}
      checked={selected}
      disabled={disabled}
      onChange={() => onSelect(value)}
      label={(
        <span className="fulfill-source-option__content">
          <span className="fulfill-source-option__icon" aria-hidden="true"><Icon variant={icon} size="xl" gradient="primary" /></span>
          <span className="fulfill-source-option__copy">
            <strong className="fulfill-source-option__title">{title}</strong>
            <span className="fulfill-source-option__description">{description}</span>
          </span>
        </span>
      )}
    />
  );
}
