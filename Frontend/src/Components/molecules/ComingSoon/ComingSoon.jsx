import "./ComingSoon.css";

// Placeholder for a section that is not built yet (Report, Misc Expenses, transfers).
export default function ComingSoon({ title = "This page will come soon", message = "We’re preparing this section for you." }) {
  return (
    <section className="coming-soon" aria-label={title}>
      <div>
        <h2 className="coming-soon__title">{title}</h2>
        <p className="coming-soon__message">{message}</p>
      </div>
    </section>
  );
}
