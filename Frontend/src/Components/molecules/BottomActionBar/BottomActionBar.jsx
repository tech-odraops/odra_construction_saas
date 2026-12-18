import { useContext } from "react";
import { createPortal } from "react-dom";
import { matchPath, useLocation } from "react-router-dom";
import BottomActionBarSlotContext from "./BottomActionBarSlotContext";
import "./BottomActionBar.css";

// Project module routes (see App.jsx). The bar renders nowhere else.
const PROJECT_ROUTE_PATTERNS = [
  { path: "/founder/project/:id", end: true },
  { path: "/founder/projects/:id", end: false },
  { path: "/site-engineer/projects/:id", end: false },
];

const ALIGNMENTS = ["end", "between", "start"];

export default function BottomActionBar({
  children,
  align = "end",
  className = "",
  floatingOnPhone = false,
  "aria-label": ariaLabel = "Page actions",
}) {
  const { pathname } = useLocation();
  const slot = useContext(BottomActionBarSlotContext);

  const isProjectRoute = PROJECT_ROUTE_PATTERNS.some((pattern) => matchPath(pattern, pathname));
  if (!isProjectRoute || slot === null) return null;

  const classes = [
    "bottom-action-bar",
    `bottom-action-bar--${ALIGNMENTS.includes(align) ? align : "end"}`,
    floatingOnPhone && "bottom-action-bar--float-phone",
    className,
  ].filter(Boolean).join(" ");

  const bar = (
    <div className={classes} role="region" aria-label={ariaLabel}>
      {children}
    </div>
  );

  return slot ? createPortal(bar, slot) : bar;
}
