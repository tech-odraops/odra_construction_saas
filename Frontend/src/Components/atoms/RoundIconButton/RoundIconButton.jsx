import { Icon } from "../Icon/Icon";
import "./RoundIconButton.css";

// Round, borderless icon button for header actions (back, more); `aria-label` is required.
export default function RoundIconButton({ icon, className = "", type = "button", ...props }) {
  return (
    <button type={type} className={`round-icon-button-atom ${className}`.trim()} {...props}>
      <Icon variant={icon} size="lg" gradient={null} />
    </button>
  );
}
