import { useEffect, useId, useState } from "react";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Button from "../../Components/atoms/Button/Button";
import Checkbox from "../../Components/atoms/Checkbox/Checkbox";
import Input from "../../Components/atoms/Input/Input";
import { countTaskFilters, emptyTaskFilters } from "./taskFilters";
import "./TaskFilterPanel.css";

// The Tasks "Filters" page: filter groups on the left, the chosen group's
// options with a search on the right. Choices are a draft until Apply.
export default function TaskFilterPanel({ open, initialGroup, groups, filters, onClose, onApply }) {
  const baseId = useId();
  const [activeKey, setActiveKey] = useState(initialGroup || groups[0]?.key);
  const [draft, setDraft] = useState(filters);
  const [search, setSearch] = useState("");

  // Start from the applied filters each time the page opens.
  useEffect(() => {
    if (!open) return;
    setDraft(filters);
    setActiveKey(initialGroup || groups[0]?.key);
    setSearch("");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeGroup = groups.find((group) => group.key === activeKey) || groups[0];
  const query = search.trim().toLowerCase();
  const visibleOptions = (activeGroup?.options || []).filter((option) => !query || option.label.toLowerCase().includes(query));
  const selected = draft[activeGroup?.key] || [];

  const selectGroup = (key) => {
    setActiveKey(key);
    setSearch("");
  };

  // Arrow keys move between groups, like tabs.
  const handleGroupKeyDown = (event, index) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = groups[(index + step + groups.length) % groups.length];
    selectGroup(next.key);
    document.getElementById(`${baseId}-tab-${next.key}`)?.focus();
  };

  const toggleOption = (value, checked) => {
    setDraft((current) => ({
      ...current,
      [activeGroup.key]: checked
        ? [...(current[activeGroup.key] || []), value]
        : (current[activeGroup.key] || []).filter((item) => item !== value),
    }));
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title="Filters"
      closeLabel="Close filters"
      className="task-filter-panel"
      bodyClassName="task-filter-panel__body"
      actions={<>
        <Button variant="outlined" disabled={!countTaskFilters(draft)} onClick={() => setDraft(emptyTaskFilters())}>Clear All</Button>
        <Button variant="contained" onClick={() => onApply(draft)}>Apply</Button>
      </>}
    >
      <div className="task-filter-panel__layout">
        <div className="task-filter-panel__groups" role="tablist" aria-orientation="vertical" aria-label="Filter groups">
          {groups.map((group, index) => {
            const count = (draft[group.key] || []).length;
            const isActive = group.key === activeGroup?.key;
            return (
              <button
                key={group.key}
                id={`${baseId}-tab-${group.key}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`${baseId}-panel`}
                tabIndex={isActive ? 0 : -1}
                className={`task-filter-panel__group${isActive ? " task-filter-panel__group--active" : ""}`}
                onClick={() => selectGroup(group.key)}
                onKeyDown={(event) => handleGroupKeyDown(event, index)}
              >
                <span className="task-filter-panel__group-label">{group.label}</span>
                {count > 0 && <span className="task-filter-panel__group-count">{count} selected</span>}
              </button>
            );
          })}
        </div>

        <div
          id={`${baseId}-panel`}
          className="task-filter-panel__options"
          role="tabpanel"
          aria-labelledby={activeGroup ? `${baseId}-tab-${activeGroup.key}` : undefined}
        >
          <Input
            size="free"
            type="search"
            icon="search"
            className="task-filter-panel__search"
            aria-label={`Search ${activeGroup?.label || "filters"}`}
            placeholder="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="task-filter-panel__list" role="group" aria-label={`${activeGroup?.label || ""} options`}>
            {visibleOptions.map((option) => (
              <label key={option.value} className="task-filter-panel__option">
                <Checkbox
                  checked={selected.includes(option.value)}
                  onChange={(event) => toggleOption(option.value, event.target.checked)}
                />
                <span>{option.label}</span>
              </label>
            ))}
            {visibleOptions.length === 0 && (
              <p className="task-filter-panel__empty">
                {query ? "Nothing matches your search." : activeGroup?.emptyText || "No options yet."}
              </p>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
