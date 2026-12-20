import RoundIconButton from "../../atoms/RoundIconButton/RoundIconButton";
import "./FormStepHeader.css";

export default function FormStepHeader({
  step,
  title,
  onBack,
  backLabel = "Back",
  backDisabled = false,
  className = "",
}) {
  return (
    <header className={["form-step-header", className].filter(Boolean).join(" ")}>
      {onBack && <RoundIconButton icon="arrow-back" aria-label={backLabel} disabled={backDisabled} onClick={onBack} />}
      <div className="form-step-header__text">
        <h1 className="form-step-header__title">
          {title}
          {step && <span className="form-step-header__step"> ({step})</span>}
        </h1>
      </div>
    </header>
  );
}
