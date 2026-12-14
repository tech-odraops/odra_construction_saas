import { Link, useLocation } from "react-router-dom";
import "./AppBottomNav.css";

// Phone and tablet navigation; the sidebar takes over from the md breakpoint.
export default function AppBottomNav({ items }) {
  const { pathname } = useLocation();

  return (
    <nav className="app-bottom-nav" aria-label="Main navigation">
      {items.map((item) => {
        const active = pathname === item.path || pathname.startsWith(`${item.path}/`);
        return (
          <Link
            key={item.path}
            to={item.path}
            className={`app-bottom-nav__item${active ? " app-bottom-nav__item--active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            <item.Icon className="app-bottom-nav__icon" aria-hidden="true" />
            <span>{item.shortLabel || item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
