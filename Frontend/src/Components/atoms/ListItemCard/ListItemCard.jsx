import { Icon } from "../Icon/Icon";
import StatusChips from "../StatusChips/StatusChips";
import "./ListItemCard.css";

export default function ListItemCard({
  title,
  iconVariant = "universal-material",
  statuses = [],
  details = [],
  onMore,
  moreLabel = "More actions",
  onClick,
  action,
}) {
  const handleKeyDown = (event) => {
    // Keys on an inner button (action, More) belong to that button.
    if (!onClick || event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick(event);
    }
  };

  return (
    <article
      className={`list-item-card${onClick ? " list-item-card--interactive" : ""}${action ? " list-item-card--with-action" : ""}`}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
    >
      <div className="list-item-card__identity">
        <span className="list-item-card__icon" aria-hidden="true">
          <Icon variant={iconVariant} size="lg" gradient="primary" />
        </span>

        <div className="list-item-card__title-block">
          <div className="list-item-card__title">{title}</div>
          {statuses.length > 0 && (
            <div className="list-item-card__statuses">
              {statuses.map((item, index) => (
                <StatusChips
                  key={`${item.label}-${index}`}
                  label={item.label}
                  status={item.status || item.label}
                  tone={item.tone}
                  variant={item.variant}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div
        className="list-item-card__details"
        style={{
          "--list-item-card-detail-count": details.length,
          "--list-item-card-detail-mobile-count": details.filter((item) => !item.hideOnMobile).length,
        }}
      >
        {details.map((item, index) => (
          <div className={`list-item-card__detail${item.hideOnMobile ? " list-item-card__detail--hide-mobile" : ""}`} key={`${item.label}-${index}`}>
            <span className="list-item-card__detail-label">{item.label}</span>
            <span className="list-item-card__detail-value">{item.value}</span>
            {item.sub && <span className="list-item-card__detail-sub">{item.sub}</span>}
          </div>
        ))}
      </div>

      {action ? (
        // Clicks on the action don't open the card.
        <div className="list-item-card__action" onClick={(event) => event.stopPropagation()}>
          {action}
        </div>
      ) : onMore ? (
        <button
          className="list-item-card__more"
          type="button"
          aria-label={moreLabel}
          onClick={(event) => {
            event.stopPropagation();
            onMore(event);
          }}
        >
          <Icon variant="more-horiz" size="lg" gradient={null} />
        </button>
      ) : <span className="list-item-card__more-spacer" aria-hidden="true" />}
    </article>
  );
}

export function ListItemCardList({
  items = [],
  sections,
  className = "",
}) {
  const normalizedSections = sections || [{
    name: "All",
    items,
  }];

  return (
    <div className={`list-item-card-list ${className}`.trim()}>
      {normalizedSections.map((section) => (
        <section className="list-item-card-list__section" key={section.name}>
          {section.name && <h3 className="list-item-card-list__heading">{section.name}</h3>}
          <div className="list-item-card-list__items">
            {(section.items || []).map((item, index) => {
              const statusLabel = item.status || item.statusLabel;
              const statuses = item.statuses || (statusLabel
                ? [{
                    label: String(statusLabel).trim(),
                    status: String(statusLabel).trim().toLowerCase(),
                  }]
                : []);
              const details = item.details || [
                { label: "Created By", value: item.createdBy, sub: item.createdDate || item.created },
                { label: "Expected Delivery", value: item.expectedDelivery || item.expected },
                { label: "Material", value: item.material },
              ];

              const itemHeading = item.sectionName || item.projectName;

              return (
                <article className="list-item-card-list__item" key={item.id || item.title || index}>
                  {itemHeading && itemHeading !== section.name && (
                    <h3 className="list-item-card-list__item-heading">
                      {itemHeading}
                    </h3>
                  )}
                  <ListItemCard
                    title={item.title || item.id}
                    iconVariant={item.iconVariant || "universal-material"}
                    statuses={statuses}
                    details={details}
                    moreLabel={item.moreLabel || `More actions for ${item.title || item.id}`}
                    onMore={item.onMore}
                    onClick={item.onClick}
                    action={item.action}
                  />
                  {(item.sectionDate || item.date || item.created) && (
                    <div className="list-item-card-list__date">
                      {item.sectionDate || item.date || item.created}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
