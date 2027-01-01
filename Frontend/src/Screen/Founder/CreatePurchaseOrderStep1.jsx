import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import Button from "../../Components/atoms/Button/Button";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import DetailSection from "../../Components/atoms/DetailSection/DetailSection";
import Input from "../../Components/atoms/Input/Input";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import { Icon } from "../../Components/atoms/Icon/Icon";
import { INDENT_STATUS_TONES } from "./indentStatus";
import "./CreatePurchaseOrder.css";

const GST_OPTIONS = [0, 5, 12, 18, 28].map((rate) => <option key={rate} value={String(rate)}>{rate.toFixed(1)}%</option>);
const money = (value) => `₹${value.toFixed(2)}`;


export function IndentStatusChip({ status }) {
  return status ? <StatusChips variant="compact" tone={INDENT_STATUS_TONES[status] || "gray"} label={status} /> : null;
}

function SummaryRow({ label, value }) {
  return <div className="po-step__row"><span className="po-step__muted">{label}</span><span>{value}</span></div>;
}

export default function CreatePurchaseOrderStep1({ embedded = false, editing = false, extraLines = [], onExtraLineChange, item, firstItem, remainingQuantity, canContinue, quantity, setQuantity, unitPrice, setUnitPrice, discount, setDiscount, taxRate, setTaxRate, additionalDiscount, setAdditionalDiscount, roundOff, setRoundOff, taxable, tax, orderAmount, onBack, onNext }) {
  const unit = firstItem?.unit || "";
  return (
    <div className={`po-step${embedded ? " po-step--embedded" : ""}`}>
      <div className="po-step__inner">
        <FormStepHeader step="step 1 of 2" title={editing ? "Quantity & financial details" : "Add Quantity & financial details"} backLabel={editing ? "Back to purchase order" : "Back to indent"} onBack={onBack} />

        <div className="po-step__indent-bar">
          <span className="po-step__muted">Linked Indent</span>
          <strong className="po-step__indent-id">{item.id}</strong>
          <IndentStatusChip status={item.status} />
          <span className="po-step__end">{item.locationId?.name || ""}</span>
        </div>

        <div className="po-step__grid">
          <DetailSection title="Additional details on Material" icon={<Icon variant="universal-material" size="sm" gradient="primary" />}>
            <div className="po-step__material">
              <span className="po-step__material-avatar" aria-hidden="true"><Icon variant="universal-material" size="lg" gradient="primary" /></span>
              <div className="po-step__material-text">
                <strong>{firstItem?.materialName || item.material}</strong>
                <span className="po-step__muted">UOM: {unit}</span>
                {Number.isFinite(remainingQuantity) && <span className="po-step__muted">{editing ? "Maximum the indent allows" : "Remaining on indent"} <b>{remainingQuantity} {unit}</b></span>}
              </div>
            </div>
            <div className="po-step__form po-step__form--divided">
              <Input size="free" required label={`Qty for delivery (${unit})`} type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} min={0} max={Number.isFinite(remainingQuantity) ? remainingQuantity : undefined} step="any" />
              <Input size="free" required label="Unit Price" type="number" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} min={0} step="0.01" />
              <Input size="free" label="Discount (%)" type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} min={0} max={100} />
              <Input size="free" select label="SGST / CGST" value={taxRate} onChange={(e) => setTaxRate(e.target.value)}>{GST_OPTIONS}</Input>
            </div>
            {extraLines.map((line) => (
              <div className="po-step__form po-step__form--divided" key={line._id}>
                <Input size="free" required label={`${line.materialName} qty (${line.unit})`} type="number" value={line.quantity} onChange={(e) => onExtraLineChange(line._id, { quantity: e.target.value })} min={0} max={Number.isFinite(line.maxQuantity) ? line.maxQuantity : undefined} step="any" />
                <Input size="free" required label={`${line.materialName} unit price`} type="number" value={line.unitPrice} onChange={(e) => onExtraLineChange(line._id, { unitPrice: e.target.value })} min={0} step="0.01" />
                <Input size="free" label={`${line.materialName} discount (%)`} type="number" value={line.discountPercent} onChange={(e) => onExtraLineChange(line._id, { discountPercent: e.target.value })} min={0} max={100} />
                <Input size="free" select label={`${line.materialName} SGST / CGST`} value={line.gstRate} onChange={(e) => onExtraLineChange(line._id, { gstRate: e.target.value })}>{GST_OPTIONS}</Input>
              </div>
            ))}
            <span className="po-step__muted">Taxes are calculated automatically based on the selected GST rate.</span>
          </DetailSection>

          <DetailSection title="Financial Details">
            <div className="po-step__summary">
              <div className="po-step__rows">
                <SummaryRow label="Total Taxable Value" value={money(taxable)} />
                <SummaryRow label="Total CGST" value={money(tax / 2)} />
                <SummaryRow label="Total SGST" value={money(tax / 2)} />
              </div>
              <div className="po-step__rows">
                <Input size="free" label="Additional Discount" type="number" value={additionalDiscount} onChange={(e) => setAdditionalDiscount(e.target.value)} min={0} step="0.01" />
              </div>
              <div className="po-step__total">
                <strong>Order Amount</strong>
                <strong className="po-step__amount">{money(roundOff ? Math.round(orderAmount) : orderAmount)}</strong>
              </div>
              <label className="po-step__check"><input type="checkbox" checked={roundOff} onChange={(e) => setRoundOff(e.target.checked)} />Round off amount</label>
            </div>
          </DetailSection>
        </div>

        <BottomActionBar aria-label="Purchase order actions">
          <Button variant="outlined" size="compact" onClick={onBack}>Back</Button>
          <Button variant="contained" size="compact" onClick={onNext} disabled={!canContinue}>Next</Button>
        </BottomActionBar>
      </div>
    </div>
  );
}
