import { useEffect, useMemo, useState } from "react";
import { fetchPayables } from "../../services/labourService";
import { LABOUR_TYPES } from "../../utils/labourTypes";
import SuggestionField from "./SuggestionField";

// Labour type input that suggests common types, plus the ones already used in the project.
// Typing a type that is not in the list still works.
export default function LabourTypeField({ projectId, value, onChange, disabled }) {
  const [projectTypes, setProjectTypes] = useState([]);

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
    return [...custom.map((name) => ({ name, meta: "Used in this project" })), ...LABOUR_TYPES.map((name) => ({ name }))];
  }, [projectTypes]);

  return (
    <SuggestionField
      label="Labour type"
      listLabel="Labour types"
      maxLength={60}
      options={options}
      value={value}
      onChange={onChange}
      disabled={disabled}
    />
  );
}
