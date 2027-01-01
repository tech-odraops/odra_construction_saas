import { useEffect, useId, useMemo, useRef, useState } from "react";
import Input from "../../Components/atoms/Input/Input";
import "./AddNewMaterialForm.css"; // suggestion list styles (material-catalog)

// Text input with its own dropdown of options ({ name, meta }). Typing filters the list, and a value
// that is not in the list still works.
export default function SuggestionField({ options, value, onChange, disabled, label, listLabel, placeholder = "Select or type your own", maxLength }) {
  const listId = useId();
  const listRef = useRef(null);
  const [filter, setFilter] = useState(""); // only what was typed since the list opened
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const matches = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return options.filter(({ name }) => name.toLowerCase().includes(query));
  }, [options, filter]);

  const expanded = open && !disabled && matches.length > 0;

  useEffect(() => {
    if (expanded && activeIndex >= 0) listRef.current?.children[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [expanded, activeIndex]);

  // Opening shows every option, even when one is already filled in.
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
        if (index < 0) return down ? 0 : matches.length - 1;
        return (index + (down ? 1 : -1) + matches.length) % matches.length;
      });
    } else if (event.key === "Enter" && expanded && activeIndex >= 0) {
      event.preventDefault();
      pick(matches[activeIndex]);
    } else if (event.key === "Escape" && expanded) {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="material-catalog">
      <Input
        size="free"
        label={label}
        placeholder={placeholder}
        maxLength={maxLength}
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
      <ul ref={listRef} id={listId} role="listbox" aria-label={listLabel} className="material-catalog__list" hidden={!expanded}>
        {matches.map((option, index) => (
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
            {option.meta && <span className="material-catalog__meta">{option.meta}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
