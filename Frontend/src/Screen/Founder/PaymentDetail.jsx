import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import { formatRupees, paymentKindLabel, paymentModeLabel, paymentPayerName } from "./advancePayment";
import "./PaymentDetail.css";

const formatDate = (value) => value
  ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value))
  : "-";
const formatDateTime = (value) => value
  ? new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(value))
  : "-";

// One advance or paid amount of a GRN, opened from its card.
export default function PaymentDetail({ payment, vendorName, projectName, onBack }) {
  const typeLabel = paymentKindLabel(payment.kind);
  const title = payment.paymentNumber || typeLabel;

  return (
    <div className="payment-detail">
      <div className="payment-detail__heading">
        <RoundIconButton icon="arrow-back" aria-label="Back to GRN" onClick={onBack} />
        <h1>{title}</h1>
        <span className="payment-detail__heading-actions">
          <StatusChips variant="compact" tone="gray" label={typeLabel} />
          <StatusChips variant="compact" tone="green" label="Transferred" />
          <Tooltip title="Under development"><RoundIconButton icon="more-vert" aria-label={`More actions for ${title}`} aria-disabled="true" /></Tooltip>
        </span>
      </div>

      <div className="payment-detail__card">
        {/* Payments can't be used up or reassigned in the app yet, so the whole amount is unused. */}
        <dl className="payment-detail__grid payment-detail__summary">
          <Value label="Paid" value={formatRupees(payment.amount)} />
          <Value label={`Unused ${typeLabel.toLowerCase()}`} value={formatRupees(payment.amount)} />
          <Value label="Reassigned" value={formatRupees(0)} />
        </dl>
        <h2 className="payment-detail__section-title">Info</h2>
        <dl className="payment-detail__grid">
          <Value label="Paid To" value={vendorName} />
          <Value label="Project" value={projectName} />
          <Value label="Paid By" value={paymentPayerName(payment)} />
          <Value label="Mode of Payment" value={paymentModeLabel(payment.mode)} />
          <Value label="Payment Date" value={formatDate(payment.paidOn)} />
          <Value label="Created By" value={`${payment.recordedBy?.name || "-"} | ${formatDateTime(payment.recordedAt)}`} />
          <Value label="Remarks" value={payment.remarks} />
          <Value label="Type" value={typeLabel} />
          {payment.transactionId && <Value label="Transaction ID" value={payment.transactionId} />}
          {payment.attachments?.length > 0 && <Value
            label="Attachments"
            value={payment.attachments.map((file) => (
              <span className="payment-detail__file" key={file._id}>
                {file.url ? <a href={file.url} target="_blank" rel="noopener noreferrer">{file.name || "Attachment"}</a> : file.name || "Attachment"}
              </span>
            ))}
          />}
        </dl>
      </div>
    </div>
  );
}

function Value({ label, value }) {
  return <div className="payment-detail__value"><dt>{label}</dt><dd>{value || "-"}</dd></div>;
}
