import { useEffect, useId, useRef, useState } from "react";
import Input from "../../Components/atoms/Input/Input";
import axios from "../../utils/axiosInstance";

const SEARCH_DELAY_MS = 250;

// Material name input that suggests standard materials from GET /inventory/materials/catalog.
// Typing a name that is not in the list still works; picking one calls onPick with the catalogue item.
export default function MaterialCatalogField({ value, onChange, onPick, disabled }) {
  const listId = useId();
  const [search, setSearch] = useState("");
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const requestRef = useRef(0);

  // Only text the user typed is searched, so picking an item does not reopen the list.
  useEffect(() => {
    const term = search.trim();
    if (!term) {
      setItems([]);
      return undefined;
    }
    const request = ++requestRef.current;
    const timer = setTimeout(() => {
      axios.get("/inventory/materials/catalog", { params: { search: term } })
        .then(({ data }) => {
          if (request !== requestRef.current) return;
          setItems(data.items || []);
          setActiveIndex(-1);
        })
        // Suggestions only help fill the form; the name can still be typed.
        .catch(() => { if (request === requestRef.current) setItems([]); });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const pick = (item) => {
    requestRef.current += 1;
    setSearch("");
    setItems([]);
    setOpen(false);
    onPick(item);
  };

  const expanded = open && items.length > 0;

  const handleKeyDown = (event) => {
    if (!expanded) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((index) => (index + step + items.length) % items.length);
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      pick(items[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="material-catalog">
      <Input
        size="free"
        required
        label="Material Name"
        placeholder="Enter Name of Material"
        maxLength={200}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        disabled={disabled}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setSearch(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
      />
      <ul id={listId} role="listbox" aria-label="Standard materials" className="material-catalog__list" hidden={!expanded}>
        {items.map((item, index) => (
          <li
            key={`${item.category}-${item.name}`}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === activeIndex}
            className={`material-catalog__option${index === activeIndex ? " is-active" : ""}`}
            // Keeps focus in the input so its blur does not close the list before the click lands.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(item)}
          >
            <span className="material-catalog__name">{item.name}</span>
            <span className="material-catalog__meta">
              {item.category} • HSN {item.hsnCodes.join(" / ")} • {item.units.join(" / ")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
