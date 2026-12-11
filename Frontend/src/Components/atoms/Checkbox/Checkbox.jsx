import "./Checkbox.css";

export default function Checkbox({ className = "", ...props }) {
  return <input {...props} type="checkbox" className={`checkbox-atom ${className}`.trim()} />;
}
