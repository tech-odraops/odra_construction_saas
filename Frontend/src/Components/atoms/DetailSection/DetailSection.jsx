import { useId, useState } from "react";
import { Icon } from "../Icon/Icon";
import "./DetailSection.css";

export default function DetailSection({
  title,
  icon,
  meta,
  collapsible = false,
  defaultExpanded = true,
  expanded: expandedProp,
  onToggle,
  flush = false,
  className = "",
  bodyClassName = "",
  children,
  ...props
}) {
  const bodyId = useId();
  const [expandedState, setExpandedState] = useState(defaultExpanded);
  const expanded = !collapsible || (expandedProp ?? expandedState);
  const toggle = () => {
    if (expandedProp === undefined) setExpandedState((value) => !value);
    onToggle?.(!expanded);
  };
  const headerContent = <>
    {icon && <span className="detail-section__icon" aria-hidden="true">{icon}</span>}
    <span className="detail-section__title">{title}</span>
    {meta && <span className="detail-section__meta">{meta}</span>}
  </>;

  return (
    <section className={["detail-section", className].filter(Boolean).join(" ")} {...props}>
      {collapsible
        ? <button type="button" className="detail-section__header detail-section__header--toggle" aria-expanded={expanded} aria-controls={bodyId} onClick={toggle}>
          {headerContent}
          <Icon variant="collapse" gradient={null} className={`detail-section__chevron${expanded ? "" : " detail-section__chevron--collapsed"}`} />
        </button>
        : <h3 className="detail-section__header">{headerContent}</h3>}
      <div
        id={bodyId}
        className={["detail-section__body", flush && "detail-section__body--flush", bodyClassName].filter(Boolean).join(" ")}
        hidden={!expanded}
      >
        {children}
      </div>
    </section>
  );
}
