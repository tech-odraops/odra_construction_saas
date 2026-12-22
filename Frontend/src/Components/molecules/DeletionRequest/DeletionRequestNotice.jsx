import Button from "../../atoms/Button/Button";
import StatusChips from "../../atoms/StatusChips/StatusChips";
import "./DeletionRequest.css";

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date);
};

// Shows a pending delete request. The Founder (canReview) gets Reject and
// Approve side by side; everyone else sees that the request is waiting.
export default function DeletionRequestNotice({ request, itemLabel, canReview = false, busy = "", onApprove, onReject }) {
  if (!request?.requestedAt) return null;
  const requester = request.requestedBy?.name || "A Site Engineer";
  const date = formatDate(request.requestedAt);

  return (
    <section className="deletion-request" role="status" aria-label="Delete request">
      <div className="deletion-request__copy">
        <StatusChips variant="compact" tone="red" label="Delete requested" />
        <p className="deletion-request__text">
          {canReview ? `${requester} asked to delete ${itemLabel}` : "Waiting for the Founder to review the delete request"}
          {date ? ` on ${date}` : ""}.
        </p>
        {request.reason && <p className="deletion-request__reason">Reason: {request.reason}</p>}
      </div>
      {canReview && (
        <div className="deletion-request__actions">
          <Button variant="outlined" size="compact" disabled={Boolean(busy)} state={busy === "reject" ? "running" : undefined} onClick={onReject}>Reject</Button>
          <Button variant="contained" size="compact" disabled={Boolean(busy)} state={busy === "approve" ? "running" : undefined} onClick={onApprove}>Approve</Button>
        </div>
      )}
    </section>
  );
}
