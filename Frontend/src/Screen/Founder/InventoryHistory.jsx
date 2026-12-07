import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import axios from "../../utils/axiosInstance";
import { Box, Typography, Paper, Tabs, Tab } from "@mui/material";
import Button from "../../Components/atoms/Button/Button";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import { useTranslation } from "react-i18next";
import Input from "../../Components/atoms/Input/Input";
import { getProjectSiteLocation } from "../../utils/inventoryApi";

function MaterialIcon({ name = "" }) {
  const material = name.toLowerCase();
  if (material.includes("wire") || material.includes("cable")) {
    return <svg viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="9" rx="14" ry="5"/><path d="M10 9v25c0 3 6 5 14 5s14-2 14-5V9M10 16c0 3 6 5 14 5s14-2 14-5M10 22c0 3 6 5 14 5s14-2 14-5M10 28c0 3 6 5 14 5s14-2 14-5"/><ellipse cx="24" cy="39" rx="14" ry="5"/></svg>;
  }
  if (material.includes("pipe")) {
    return <svg viewBox="0 0 48 48" aria-hidden="true"><path d="m9 35 21-21a8 8 0 0 1 11 11L29 37H15"/><path d="m28 12 9 9M12 32l5 5M15 37a6 6 0 1 1-8 8 6 6 0 0 1 8-8ZM31 14l5-5 8 8-5 5"/></svg>;
  }
  if (material.includes("wood") || material.includes("timber")) {
    return <svg viewBox="0 0 48 48" aria-hidden="true"><path d="m7 28 16-16h17L24 28H7ZM24 28v8H7v-8M24 28h16l-16 16H7l7-7M23 12v8M30 12 14 28M40 28v8L24 48"/><path d="M11 33h9M12 40h10"/></svg>;
  }
  return <svg viewBox="0 0 48 48" aria-hidden="true"><path d="m24 5 18 9v20l-18 9-18-9V14l18-9Z"/><path d="m6 14 18 10 18-10M24 24v19"/></svg>;
}

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB");
};

const USAGE_TYPES = ["used"];
const PURCHASE_TYPES = ["opening", "manual_add", "grn_in"];
const PAGE_SIZE = 100;
const MAX_PAGES = 50;

// Reads every ledger entry of the given types for a location, newest first.
const loadMovements = async (locationId, types) => {
  const movements = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data } = await axios.get(
      `/inventory/locations/${locationId}/movements?type=${types.join(",")}&page=${page}&limit=${PAGE_SIZE}`
    );
    movements.push(...(data.movements || []));
    if (page >= (data.pagination?.pages || 1)) break;
  }
  return movements;
};

export default function InventoryHistory() {
  const { t } = useTranslation();
  const { id: projectId } = useParams();
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState(0);
  const [purchaseHistory, setPurchaseHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filterDate, setFilterDate] = useState("");
  const [filterItem, setFilterItem] = useState("");

  useEffect(() => {
    let active = true;
    const fetchHistory = async () => {
      setLoading(true);
      setLoadError("");
      try {
        const location = await getProjectSiteLocation(projectId);
        const [usage, purchases] = await Promise.all([
          loadMovements(location._id, USAGE_TYPES),
          loadMovements(location._id, PURCHASE_TYPES)
        ]);
        if (!active) return;
        setHistory(usage);
        setPurchaseHistory(purchases);
      } catch (err) {
        if (active) setLoadError(err.response?.data?.message || err.message || "History could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchHistory();
    return () => { active = false; };
  }, [projectId]);

  const materialOptions = useMemo(() => [...new Set(
    [...history, ...purchaseHistory].map((entry) => entry.materialId?.name).filter(Boolean)
  )], [history, purchaseHistory]);

  const matches = (entry) =>
    (!filterDate || new Date(entry.createdAt).toISOString().slice(0, 10) === filterDate)
    && (!filterItem || entry.materialId?.name === filterItem);
  const filteredHistory = history.filter(matches);
  const filteredPurchases = purchaseHistory.filter(matches);

  const title = t("inventory.usage_history");
  const titleSplit = title.lastIndexOf(" ");

  const renderRecord = (entry, isPurchase = false) => {
    const material = entry.materialId && typeof entry.materialId === "object" ? entry.materialId : {};
    const source = { opening: "Opening stock", manual_add: "Added manually", grn_in: "Goods receipt" }[entry.type];

    return (
      <article className="inventory-history-row" key={entry._id}>
        <div className="inventory-material-icon"><MaterialIcon name={material.name} /></div>
        <div className="inventory-material-main">
          <Typography component="h2">{material.name || t("inventory.material_name")}</Typography>
          <p>Quantity : <span>{entry.quantity} {material.unit || ""}</span></p>
          {entry.comment && <p>Comment : <span>{entry.comment}</span></p>}
          <p>Price Per Unit : ₹{Number(entry.unitCost || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</p>
        </div>
        <div className="inventory-material-purchase">
          {isPurchase && source && <p>Source : {source}</p>}
          <p>Stock after : {entry.balanceAfter} {material.unit || ""}</p>
        </div>
        <div className="inventory-material-used">
          <p>{isPurchase ? "Added by" : "Used by"} : <span>{entry.createdBy?.name || "—"}</span></p>
          <time>{formatDate(entry.createdAt)}</time>
        </div>
        <Button iconOnly className="inventory-date-icon" aria-label={`Record date ${formatDate(entry.createdAt)}`} title={formatDate(entry.createdAt)}>
          <CalendarMonthOutlinedIcon />
        </Button>
      </article>
    );
  };

  return (
    <div className="inventory-history-page">
      <main className="inventory-history-main">
        <header className="inventory-history-heading">
          <Typography component="h1" className="inventory-history-title">
            {titleSplit > 0 ? <>{title.slice(0, titleSplit)} <span>{title.slice(titleSplit + 1)}</span></> : <span>{title}</span>}
          </Typography>
          <Typography component="p">{t("inventory.usage_history_desc")}</Typography>
        </header>

        <Tabs className="inventory-history-tabs" value={tab} onChange={(_event, value) => setTab(value)}>
          <Tab label="Usage History" />
          <Tab label="Purchase History" />
        </Tabs>

        <Paper className="inventory-history-filters" elevation={0}>
          <Input type="date" label={t("inventory.filter_by_date")} value={filterDate} onChange={(e) => setFilterDate(e.target.value)} />
          <Input select label={t("inventory.filter_by_material")} value={filterItem} onChange={(e) => setFilterItem(e.target.value)}>
            <option value="">{t("inventory.all_materials")}</option>
            {materialOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </Input>
        </Paper>

        <Paper className="inventory-history-list" elevation={0}>
          {loadError && <Typography className="inventory-history-empty" role="alert">{loadError}</Typography>}
          {loading ? <Typography className="inventory-history-empty">Loading history...</Typography> : loadError ? null : tab === 0 ? (
            filteredHistory.length ? filteredHistory.map((entry) => renderRecord(entry)) : <Typography className="inventory-history-empty">{t("inventory.no_usage_records")}</Typography>
          ) : (
            filteredPurchases.length ? filteredPurchases.map((entry) => renderRecord(entry, true)) : <Typography className="inventory-history-empty">No purchase records found.</Typography>
          )}
        </Paper>
      </main>
    </div>
  );
}
