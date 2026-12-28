import { useEffect, useId, useMemo, useRef, useState } from "react";
import Input from "../../Components/atoms/Input/Input";
import { fetchPayables } from "../../services/labourService";
import { LABOUR_TYPES } from "../../utils/labourTypes";
import "./AddNewMaterialForm.css"; // suggestion list styles (material-catalog)

// Labour type input that suggests common types, plus the ones already used in the project.
// Typing a type that is not in the list still works.
export default function LabourTypeField({ projectId, value, onChange, disabled }) {
  const listId = useId();
  const listRef = useRef(null);
  const [projectTypes, setProjectTypes] = useState([]);
  const [filter, setFilter] = useState(""); // only what was typed since the list opened
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  // Payables lists inactive labour too, so no type used in the project is missed.
  useEffect(() => {
    if (!projectId) return undefined;
    let ignore = false;
    fetchPayables(projectId)
      .then(({ labour }) => { if (!ignore) setProjectTypes((labour || []).map((item) => item.labourType)); })
      // Suggestions only help fill the form; the type can still be typed.
      .catch(() => {});
    return () => { ignore = true; };
  }, [projectId]);

  const options = useMemo(() => {
    const seen = new Set(LABOUR_TYPES.map((type) => type.toLowerCase()));
    const custom = projectTypes.filter((type) => {
      const key = (type || "").toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const query = filter.trim().toLowerCase();
    return [...custom.map((name) => ({ name, custom: true })), ...LABOUR_TYPES.map((name) => ({ name }))]
      .filter(({ name }) => name.toLowerCase().includes(query));
  }, [projectTypes, filter]);

  const expanded = open && !disabled && options.length > 0;

  useEffect(() => {
    if (expanded && activeIndex >= 0) listRef.current?.children[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [expanded, activeIndex]);

  // Opening shows every type, even when one is already filled in.
  const openAll = () => {
    if (open) return;
    setFilter("");
    setActiveIndex(-1);
    setOpen(true);
  };

  const pick = ({ name }) => {
    setOpen(false);
    onChange(name);
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!expanded) {
        openAll();
        return;
      }
      const down = event.key === "ArrowDown";
      setActiveIndex((index) => {
        if (index < 0) return down ? 0 : options.length - 1;
        return (index + (down ? 1 : -1) + options.length) % options.length;
      });
    } else if (event.key === "Enter" && expanded && activeIndex >= 0) {
      event.preventDefault();
      pick(options[activeIndex]);
    } else if (event.key === "Escape" && expanded) {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="material-catalog">
      <Input
        size="free"
        label="Labour type"
        placeholder="Select or type your own"
        maxLength={60}
        autoComplete="off"
        suggestions
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        disabled={disabled}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setFilter(event.target.value);
          setActiveIndex(-1);
          setOpen(true);
        }}
        onFocus={openAll}
        onClick={openAll}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
      />
      <ul ref={listRef} id={listId} role="listbox" aria-label="Labour types" className="material-catalog__list" hidden={!expanded}>
        {options.map((option, index) => (
          <li
            key={option.name}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === activeIndex}
            className={`material-catalog__option${index === activeIndex ? " is-active" : ""}`}
            // Keeps focus in the input so its blur does not close the list before the click lands.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(option)}
          >
            <span className="material-catalog__name">{option.name}</span>
            {option.custom && <span className="material-catalog__meta">Used in this project</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
