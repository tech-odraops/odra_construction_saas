import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import "./Tooltip.css";

// Shows `title` next to its children on hover, keyboard focus and tap. With `truncate`, the
// children are cut off with an ellipsis and the tooltip only opens when the text is cut off.
// The bubble is fixed to the viewport, so scrolling or clipped containers do not hide it.
export default function Tooltip({ title, placement = "top", truncate = false, className = "", children }) {
  const tooltipId = useId();
  const rootRef = useRef(null);
  const bubbleRef = useRef(null);
  const [position, setPosition] = useState(null);

  // The wrapper has no box of its own unless it truncates, so measure what it wraps.
  const target = () => (truncate ? rootRef.current : rootRef.current?.firstElementChild || rootRef.current);

  const show = () => {
    const element = target();
    if (!title || !element) return;
    if (truncate && element.scrollWidth <= element.clientWidth) return;
    const rect = element.getBoundingClientRect();
    setPosition({ rect, placement });
  };
  const hide = () => setPosition(null);
  const open = Boolean(position);

  // A tooltip above that would leave the screen moves below its content.
  useLayoutEffect(() => {
    if (position?.placement === "top" && bubbleRef.current?.getBoundingClientRect().top < 0) {
      setPosition((current) => current && { ...current, placement: "bottom" });
    }
  }, [position]);

  // Closes on a tap outside, Escape, or any scroll (the content has moved away from the bubble).
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setPosition(null);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setPosition(null);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("scroll", hide, true);
    };
  }, [open]);

  const describedBy = open ? tooltipId : undefined;
  const content = !truncate && isValidElement(children)
    ? cloneElement(children, {
      "aria-describedby": [children.props["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined,
    })
    : children;

  const { rect } = position || {};
  const bubbleStyle = !rect ? undefined
    : position.placement === "right"
      ? { top: rect.top + rect.height / 2, left: rect.right }
      : { top: position.placement === "bottom" ? rect.bottom : rect.top, left: rect.left };

  return (
    <span
      ref={rootRef}
      className={["tooltip-atom", truncate && "tooltip-atom--truncate", className].filter(Boolean).join(" ")}
      // Truncated plain text has no focusable element, so it takes focus itself.
      tabIndex={truncate ? 0 : undefined}
      aria-describedby={truncate ? describedBy : undefined}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={() => (open ? hide() : show())}
    >
      {content}
      <span
        ref={bubbleRef}
        id={tooltipId}
        role="tooltip"
        className={`tooltip-atom__bubble tooltip-atom__bubble--${position?.placement || placement}${open ? " is-open" : ""}`}
        style={bubbleStyle}
        aria-hidden={!open}
      >
        {title}
      </span>
    </span>
  );
}
