import "./BottomActionBar.css";

// Rendered once by AppLayout under the scrolling content area.
// BottomActionBar portals into it; it collapses while empty.
export default function BottomActionBarSlot({ slotRef }) {
  return <div ref={slotRef} className="bottom-action-bar-slot" />;
}
