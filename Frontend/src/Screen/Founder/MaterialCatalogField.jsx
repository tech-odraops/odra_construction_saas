import { useEffect, useId, useRef, useState } from "react";
import Input from "../../Components/atoms/Input/Input";
import axios from "../../utils/axiosInstance";

const SEARCH_DELAY_MS = 250;
const MAX_COMPANY_ITEMS = 8;

const toCompanyOption = (material) => ({
  key: material._id,
  name: material.name,
  meta: ["Used in your company", material.brand, material.category, material.unit].filter(Boolean).join(" • "),
  material,
});
const toCatalogOption = (item) => ({
  key: `${item.category}-${item.name}`,
  name: item.name,
  meta: `${item.category} • HSN ${item.hsnCodes.join(" / ")} • ${item.units.join(" / ")}`,
  item,
});

// Material name input. Suggests the company's own materials first (GET /inventory/materials), so sites
// reuse the same name, then standard materials (GET /inventory/materials/catalog).
// Typing a name that is not in the list still works. Picking a standard material calls onPick with the
// catalogue item; picking a company material calls onPickCompany with the material.
export default function MaterialCatalogField({ value, onChange, onPick, onPickCompany, disabled }) {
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
      const params = { search: term };
      // Suggestions only help fill the form; if one list fails, the other still shows.
      Promise.allSettled([
        axios.get("/inventory/materials", { params }),
        axios.get("/inventory/materials/catalog", { params }),
      ]).then(([company, catalog]) => {
        if (request !== requestRef.current) return;
        const materials = (company.value?.data.materials || []).slice(0, MAX_COMPANY_ITEMS);
        const used = new Set(materials.map((material) => material.name.toLowerCase()));
        setItems([
          ...materials.map(toCompanyOption),
          ...(catalog.value?.data.items || [])
            .filter((item) => !used.has(item.name.toLowerCase()))
            .map(toCatalogOption),
        ]);
        setActiveIndex(-1);
      });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const pick = (option) => {
    requestRef.current += 1;
    setSearch("");
    setItems([]);
    setOpen(false);
    if (option.material) onPickCompany(option.material);
    else onPick(option.item);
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
      <ul id={listId} role="listbox" aria-label="Material suggestions" className="material-catalog__list" hidden={!expanded}>
        {items.map((item, index) => (
          <li
            key={item.key}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === activeIndex}
            className={`material-catalog__option${index === activeIndex ? " is-active" : ""}`}
            // Keeps focus in the input so its blur does not close the list before the click lands.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(item)}
          >
            <span className="material-catalog__name">{item.name}</span>
            <span className="material-catalog__meta">{item.meta}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
