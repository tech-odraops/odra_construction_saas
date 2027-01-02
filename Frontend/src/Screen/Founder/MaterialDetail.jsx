import { useCallback, useEffect, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import { Icon } from "../../Components/atoms/Icon/Icon";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import axios from "../../utils/axiosInstance";
import "./MaterialDetail.css";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import MaterialDeleteActions from "./MaterialDeleteActions";
import StockLevelsDialog from "./StockLevelsDialog";

const PAGE_SIZE = 20;
const qty = (value) => Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });
const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
};

// Ledger entry title from its movement type and the other location involved.
const entryTitle = (movement) => {
  const other = movement.counterpartyLocationId?.name;
  switch (movement.type) {
    case "opening": return "Opening stock";
    case "manual_add": return "Added to stock";
    case "grn_in": return "Received against GRN";
    case "transfer_in": return other ? `Received from ${other}` : "Received by transfer";
    case "issue_in": return other ? `Issued from ${other}` : "Issued to this inventory";
    case "issue_return": return other ? `Returned by ${other}` : "Returned to stock";
    case "used": return "Used from stock";
    case "transfer_out": return other ? `Transferred to ${other}` : "Transferred out";
    case "issued": return other ? `Issued to ${other}` : "Issued";
    case "return_to_project": return other ? `Returned to ${other}` : "Returned to project";
    case "return_to_vendor": return "Returned to vendor";
    default: return "Stock updated";
  }
};

export default function MaterialDetail({ item, location, reloadKey = 0, openActions = false, onBack, onUpdateStock, onCreateIndent, onStockLevelsSaved, onDeleted }) {
  const material = item.materialId && typeof item.materialId === "object" ? item.materialId : {};
  const materialId = material._id || item.materialKey;
  const unit = item.unit || material.unit || "";
  const [movements, setMovements] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [levelsOpen, setLevelsOpen] = useState(false);

  const loadPage = useCallback(async (nextPage) => {
    setLoading(true);
    setError("");
    try {
      const { data } = await axios.get(`/inventory/locations/${encodeURIComponent(location._id)}/movements?materialId=${encodeURIComponent(materialId)}&page=${nextPage}&limit=${PAGE_SIZE}`);
      setMovements((current) => (nextPage === 1 ? data.movements || [] : [...current, ...(data.movements || [])]));
      setPage(nextPage);
      setPages(data.pagination?.pages || 1);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Stock history could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [location._id, materialId]);

  useEffect(() => { loadPage(1); }, [loadPage, reloadKey]);

  const summary = item.summary || {};
  const alert = item.alertState === "above"
    ? { tone: "green", label: `Stock above alert (min. ${qty(item.minStockLevel)} ${unit})` }
    : item.alertState === "below" ? { tone: "red", label: `Stock below alert (min. ${qty(item.minStockLevel)} ${unit})` } : null;
  const canCreateIndent = location.type === "project_site";

  return (
    <div className="material-detail">
      <header className="material-detail__heading">
        <RoundIconButton icon="arrow-back" aria-label="Back to material list" onClick={onBack} />
        <h1>{item.name}</h1>
        <span className="material-detail__heading-actions">
          {material._id && <RoundIconButton icon="pencil" aria-label="Edit minimum stock and estimated quantity" aria-haspopup="dialog" onClick={() => setLevelsOpen(true)} />}
          {material._id
            ? <MaterialDeleteActions materialId={material._id} materialName={item.name} locationId={location._id} openOnMount={openActions} onDeleted={onDeleted} />
            : <Tooltip title="Under development"><RoundIconButton icon="more-vert" aria-label={`More actions for ${item.name}`} aria-disabled="true" /></Tooltip>}
        </span>
      </header>

      <div className="material-detail__body">
        <section className="material-detail__card" aria-label="Material information">
          <div className="material-detail__info">
            <div className="material-detail__name">
              <span className="material-detail__avatar" aria-hidden="true"><Icon variant="universal-material" size="lg" gradient="primary" /></span>
              <span><strong>{item.name}</strong>{item.brand && <small>{item.brand}</small>}</span>
            </div>
            <Value label="Category" value={item.category || "—"} />
            <Value label="Item code" value={item.itemCode || "—"} />
            <Value label="UOM" value={unit || "—"} />
            {alert && <StatusChips variant="compact" tone={alert.tone} label={alert.label} className="material-detail__alert" />}
          </div>
          <div className="material-detail__stats">
            <Value label="In stock Qty" value={`${qty(item.availableQuantity)} ${unit}`} />
            <Value label="Estimated Qty" value={item.estimatedQuantity == null ? "—" : `${qty(item.estimatedQuantity)} ${unit}`} />
            <Value label="Running unit price" value={money(item.pricePerUnit)} />
            <Value label="Stock worth" value={money(item.stockWorth)} />
          </div>
        </section>

        <DetailSection title="Stock Summary">
          <div className="material-detail__summary">
            <SummaryValue tone="added" label="Added" value={qty((summary.added || 0) - (summary.received || 0))} />
            <SummaryValue tone="used" label="Used" value={qty(summary.used)} />
            <SummaryValue tone="transferred" label="Transferred" value={qty(summary.transferred)} />
            <SummaryValue tone="received" label="Received" value={qty(summary.received)} />
          </div>
        </DetailSection>

        <DetailSection flush title="Stock History">
          <div className="material-detail__table" role="table" aria-label={`Stock history for ${item.name}`} aria-busy={loading || undefined}>
            <div className="material-detail__row material-detail__row--head" role="row">
              <span role="columnheader">Entry</span><span role="columnheader">Before</span><span role="columnheader">Qty</span><span role="columnheader">In Stock</span>
            </div>
            {movements.map((movement) => {
              const signed = movement.direction === "out" ? -movement.quantity : movement.quantity;
              const subline = [movement.comment, `Updated by ${movement.createdBy?.name || "—"} on ${formatDate(movement.createdAt)}`].filter(Boolean).join(" • ");
              return <div className="material-detail__row" role="row" key={movement._id}>
                <span role="cell" className="material-detail__entry"><strong>{entryTitle(movement)}</strong><small>{subline}</small></span>
                <span role="cell">{qty(movement.balanceAfter - signed)}</span>
                <span role="cell" className={`material-detail__qty material-detail__qty--${movement.direction}`}>{signed > 0 ? "+" : ""}{qty(signed)}</span>
                <span role="cell">{qty(movement.balanceAfter)}</span>
              </div>;
            })}
            {loading && Array.from({ length: movements.length ? 1 : 3 }, (_, index) => <div className="material-detail__row" role="row" aria-hidden="true" key={`loading-${index}`}>
              <span role="cell"><Skeleton width="50%" /><Skeleton width="70%" /></span><span role="cell"><Skeleton width="2rem" /></span><span role="cell"><Skeleton width="2rem" /></span><span role="cell"><Skeleton width="2rem" /></span>
            </div>)}
          </div>
          {error && <p className="material-detail__message" role="alert">{error} <Button variant="outlined" size="compact" onClick={() => loadPage(movements.length ? page + 1 : 1)}>Retry</Button></p>}
          {!loading && !error && !movements.length && <p className="material-detail__message">No stock entries yet.</p>}
          {!loading && !error && page < pages && <div className="material-detail__more"><Button variant="outlined" size="compact" onClick={() => loadPage(page + 1)}>Load more</Button></div>}
        </DetailSection>
      </div>

      <BottomActionBar aria-label="Material actions">
        {canCreateIndent
          ? <Button variant="outlined" onClick={() => onCreateIndent(materialId)}>Create Indent</Button>
          : <Tooltip title="Indents are raised for project sites"><span><Button variant="outlined" aria-disabled="true" onClick={(event) => event.preventDefault()}>Create Indent</Button></span></Tooltip>}
        <Button variant="contained" onClick={onUpdateStock}>Update Stock</Button>
      </BottomActionBar>

      {levelsOpen && <StockLevelsDialog
        item={item}
        unit={unit}
        materialId={materialId}
        locationId={location._id}
        onClose={() => setLevelsOpen(false)}
        onSaved={onStockLevelsSaved}
      />}
    </div>
  );
}

function Value({ label, value }) {
  return <div className="material-detail__value"><span>{label}</span><strong>{value}</strong></div>;
}

function SummaryValue({ tone, label, value }) {
  return <div className={`material-detail__summary-value material-detail__summary-value--${tone}`}><span>{label}</span><strong>{value}</strong></div>;
}
