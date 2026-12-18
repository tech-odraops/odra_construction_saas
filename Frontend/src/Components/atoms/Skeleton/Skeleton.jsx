import "./Skeleton.css";

export default function Skeleton({ variant = "text", width, height, className = "", style }) {
  return (
    <span
      aria-hidden="true"
      className={["skeleton-atom", `skeleton-atom--${variant}`, className].filter(Boolean).join(" ")}
      style={{ width, height, ...style }}
    />
  );
}
