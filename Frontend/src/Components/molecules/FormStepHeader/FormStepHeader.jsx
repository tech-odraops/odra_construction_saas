import RoundIconButton from "../../atoms/RoundIconButton/RoundIconButton";
import "./FormStepHeader.css";

export default function FormStepHeader({
  eyebrow,
  title,
  onBack,
  backLabel = "Back",
  backDisabled = false,
  card = false,
  className = "",
}) {
  return (
    <header className={["form-step-header", card && "form-step-header--card", className].filter(Boolean).join(" ")}>
      {onBack && <RoundIconButton icon="arrow-back" aria-label={backLabel} disabled={backDisabled} onClick={onBack} />}
      <div className="form-step-header__text">
        {eyebrow && <p className="form-step-header__eyebrow">{eyebrow}</p>}
        <h1 className="form-step-header__title">{title}</h1>
      </div>
    </header>
  );
}
