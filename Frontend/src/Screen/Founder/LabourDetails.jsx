import { useCallback, useEffect, useRef, useState } from "react";
import Button from "../../Components/atoms/Button/Button";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import { Icon } from "../../Components/atoms/Icon/Icon";
import Input from "../../Components/atoms/Input/Input";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import usePopup from "../../contexts/usePopup";
import { fetchLabour, fetchLabourAttendance, fetchLabourPayments, updateLabourStatus } from "../../services/labourService";
import { errorMessage, formatDateLabel, formatMoney2, fromDateKey, indiaToday, shiftDateKey } from "../../utils/labourFormat";
import CreateLabourForm from "./CreateLabourForm";
import "./ProjectAttendance.css";
import "./LabourDetails.css";

const HISTORY_TABS = [
  { id: "attendance", label: "Attendance" },
  { id: "payments", label: "Payments" },
  { id: "advance", label: "Advance history" },
];

const EMPTY_MESSAGES = {
  attendance: "There are no attendance records for the selected duration.",
  payments: "There are no payment records.",
  advance: "There are no advance records.",
};

const PAYMENT_LABELS = { monthly: "Monthly wage", daily: "Daily wage", overtime: "Overtime", advance: "Advance" };

// What a payment was for, such as "Overtime · 3 hrs × ₹80.00".
const paymentLabel = (payment) => [
  PAYMENT_LABELS[payment.type] || payment.type,
  payment.type === "overtime" && `${payment.overtimeHours} hrs × ${formatMoney2(payment.overtimeRate)}`,
].filter(Boolean).join(" · ");

const DURATIONS = [
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "year", label: "Last 12 months" },
];

const ATTENDANCE_CHIPS = {
  present: { label: "Present", tone: "green" },
  halfDay: { label: "Half Day", tone: "orange" },
  absent: { label: "Absent", tone: "red" },
};

// The week starts on Monday.
const durationRange = (duration) => {
  const to = indiaToday();
  if (duration === "week") return { from: shiftDateKey(to, -((fromDateKey(to).getDay() + 6) % 7)), to };
  if (duration === "year") return { from: shiftDateKey(to, -364), to };
  return { from: `${to.slice(0, 8)}01`, to };
};

const EMPTY_HISTORY = { items: [], loading: true, error: "" };

// Labour Details, opened from a row of the Attendance tab.
export default function LabourDetails({ labourId, readOnly = false, socket, onBack, onChanged }) {
  const { showPopup } = usePopup();
  const [labour, setLabour] = useState(null); // labour with its balances
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState("attendance");
  const [duration, setDuration] = useState("month");
  const [history, setHistory] = useState(EMPTY_HISTORY);
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const labourRequest = useRef(0);
  const historyRequest = useRef(0);

  // `silent` refreshes keep what is on screen and don't report a failure.
  const loadLabour = useCallback(async ({ silent = false } = {}) => {
    const request = labourRequest.current + 1;
    labourRequest.current = request;
    if (!silent) {
      setLabour(null);
      setLoadError("");
    }
    try {
      const data = await fetchLabour(labourId);
      if (labourRequest.current !== request) return;
      setLabour({ ...data.labour, ...data.summary });
      setLoadError("");
    } catch (error) {
      if (labourRequest.current === request && !silent) setLoadError(errorMessage(error, "Could not load labour details."));
    }
  }, [labourId]);

  const loadHistory = useCallback(async ({ silent = false } = {}) => {
    const request = historyRequest.current + 1;
    historyRequest.current = request;
    if (!silent) setHistory(EMPTY_HISTORY);
    try {
      const items = tab === "attendance"
        ? await fetchLabourAttendance(labourId, durationRange(duration))
        : await fetchLabourPayments(labourId, tab === "advance" ? "advance" : undefined);
      if (historyRequest.current === request) setHistory({ items, loading: false, error: "" });
    } catch (error) {
      if (historyRequest.current !== request) return;
      setHistory((current) => (silent && !current.loading
        ? current
        : { items: [], loading: false, error: errorMessage(error, "Could not load the history.") }));
    }
  }, [labourId, tab, duration]);

  useEffect(() => {
    loadLabour();
    return () => { labourRequest.current += 1; };
  }, [loadLabour]);

  useEffect(() => {
    loadHistory();
    return () => { historyRequest.current += 1; };
  }, [loadHistory]);

  // Someone changed this labourer or marked attendance: refresh quietly.
  useEffect(() => {
    if (!socket) return undefined;
    const refresh = (data) => {
      if (data?.labourId && String(data.labourId) !== String(labourId)) return;
      loadLabour({ silent: true });
      loadHistory({ silent: true });
    };
    socket.on("attendance:updated", refresh);
    socket.on("labour:updated", refresh);
    return () => {
      socket.off("attendance:updated", refresh);
      socket.off("labour:updated", refresh);
    };
  }, [socket, labourId, loadLabour, loadHistory]);

  const closeMenu = () => {
    if (savingStatus) return;
    setMenuOpen(false);
    setConfirmStatus(false);
  };
  const openEditor = () => {
    closeMenu();
    setEditing(true);
  };

  const toggleStatus = async () => {
    const nextStatus = labour.status === "inactive" ? "active" : "inactive";
    if (savingStatus) return;
    setSavingStatus(true);
    try {
      const saved = await updateLabourStatus(labourId, nextStatus);
      setLabour((current) => ({ ...current, ...saved }));
      setMenuOpen(false);
      setConfirmStatus(false);
      showPopup({ title: `Labour marked ${nextStatus}`, message: `${saved.name} is now ${nextStatus}.`, variant: "success" });
      onChanged();
    } catch (error) {
      showPopup({ title: "Labour not updated", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setSavingStatus(false);
    }
  };

  if (editing && labour) {
    return (
      <CreateLabourForm
        labour={labour}
        onCancel={() => setEditing(false)}
        onSaved={(data) => {
          setLabour({ ...data.labour, ...data.summary });
          setEditing(false);
          onChanged();
        }}
      />
    );
  }

  const isInactive = labour?.status === "inactive";
  const money = (value) => (labour ? formatMoney2(value) : <Skeleton width="4rem" />);

  const renderHistory = () => {
    if (history.loading) {
      return (
        <ul className="labour-detail__history" aria-label="Loading history" aria-busy="true">
          {[0, 1, 2].map((key) => (
            <li key={key} className="labour-detail__entry"><Skeleton width="8rem" /><Skeleton width="4rem" /></li>
          ))}
        </ul>
      );
    }
    if (history.error) {
      return (
        <div className="labour-detail__state" role="alert">
          <p>{history.error}</p>
          <Button variant="outlined" size="compact" onClick={() => loadHistory()}>Try again</Button>
        </div>
      );
    }
    if (!history.items.length) {
      return (
        <div className="labour-detail__state">
          <strong>No records found</strong>
          <p>{EMPTY_MESSAGES[tab]}</p>
        </div>
      );
    }
    return (
      <ul className="labour-detail__history">
        {history.items.map((item) => (
          <li key={item._id} className="labour-detail__entry">
            <span className="labour-detail__entry-text">
              <span>{formatDateLabel(item.date)}</span>
              {tab === "payments" && <small>{paymentLabel(item)}</small>}
              {item.remark && <small>{item.remark}</small>}
            </span>
            {tab === "attendance" && <StatusChips variant="compact" status={item.status} {...ATTENDANCE_CHIPS[item.status]} />}
            {/* Monthly labour earns by month, so a single day has no amount. */}
            {tab === "attendance"
              ? item.earned !== null && <strong>{formatMoney2(item.earned)}</strong>
              : <strong>{formatMoney2(item.amount)}</strong>}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <section className="labour-detail" aria-label="Labour details">
      <header className="labour-detail__header">
        <RoundIconButton icon="arrow-back" aria-label="Back to attendance" onClick={onBack} />
        <h1 className="labour-detail__title">Attendance / <span>Labour Details</span></h1>
        <RoundIconButton
          icon="more-vert"
          aria-label="Labour actions"
          aria-haspopup="dialog"
          disabled={!labour || readOnly}
          onClick={() => setMenuOpen(true)}
        />
      </header>

      {loadError ? (
        <div className="project-attendance__state" role="alert">
          <p>{loadError}</p>
          <Button variant="outlined" size="compact" onClick={() => { loadLabour(); loadHistory(); }}>Try again</Button>
        </div>
      ) : (
        <>
          {readOnly && <p className="project-attendance__hint">Project is completed. Labour details are read-only.</p>}
          <div className="labour-detail__cards" aria-busy={!labour || undefined}>
            <article className="labour-detail__card">
              <div className="labour-detail__identity">
                <span className="project-attendance__avatar"><Icon variant="worker" size="md" gradient="primary" /></span>
                <div className="project-attendance__identity-text">
                  <span className="project-attendance__name">{labour ? labour.name : <Skeleton width="8rem" />}</span>
                  <span className="project-attendance__meta">{labour ? labour.labourType || "Labour" : <Skeleton width="5rem" />}</span>
                </div>
                {isInactive && <StatusChips variant="compact" status="inactive" label="Inactive" tone="gray" />}
                <Button className="labour-detail__edit" size="small" variant="contained" disabled={!labour || readOnly} onClick={openEditor}>Add wages</Button>
              </div>
              <dl className="labour-detail__facts">
                <div><dt>{labour?.wageType === "monthly" ? "Monthly wage" : "Daily wage"}</dt><dd>{money(labour?.wage)}</dd></div>
                <div><dt>Overtime wage / hr</dt><dd>{money(labour?.overtimeWage)}</dd></div>
                <div><dt>Paid so far</dt><dd>{money(labour?.totalPaid)}</dd></div>
              </dl>
            </article>
            <dl className="labour-detail__card"><dt>Total Due amount</dt><dd>{money(labour?.totalDue)}</dd></dl>
            <dl className="labour-detail__card"><dt>Advance left</dt><dd>{money(labour?.advanceLeft)}</dd></dl>
          </div>

          <div className="labour-detail__records">
            <div className="project-attendance__tabs labour-detail__tabs" role="tablist" aria-label="Labour history">
              {HISTORY_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={`project-attendance__tab${tab === item.id ? " is-active" : ""}`}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {tab === "attendance" && (
              <div className="labour-detail__duration">
                <Input select size="free" aria-label="Duration" value={duration} onChange={(event) => setDuration(event.target.value)}>
                  {DURATIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </Input>
              </div>
            )}
            {renderHistory()}
          </div>
        </>
      )}

      <Dialog
        open={menuOpen}
        onClose={closeMenu}
        title={confirmStatus ? `Mark ${labour?.name} as ${isInactive ? "active" : "inactive"}?` : labour?.name}
        closeLabel="Close"
        closeIcon="close"
        closeDisabled={savingStatus}
        size="xs"
        actions={confirmStatus && <>
          <Button variant="outlined" disabled={savingStatus} onClick={closeMenu}>Cancel</Button>
          <Button variant="contained" disabled={savingStatus} state={savingStatus ? "running" : undefined} onClick={toggleStatus}>Confirm</Button>
        </>}
      >
        {confirmStatus ? (
          <p className="labour-detail__confirm">
            {isInactive
              ? "Attendance can be marked and wages are added again from today."
              : "Today still counts. From tomorrow, attendance can't be marked and no wages are added. Any amount due stays in Payables."}
          </p>
        ) : (
          <>
            <Button fullWidth variant="neutral" startIcon={<Icon variant="pencil" size="sm" gradient="primary" />} onClick={openEditor}>
              Update labour and wages
            </Button>
            <Button fullWidth variant="neutral" startIcon={<Icon variant="user" size="sm" gradient="primary" />} onClick={() => setConfirmStatus(true)}>
              {isInactive ? "Mark as active" : "Mark as inactive"}
            </Button>
          </>
        )}
      </Dialog>
    </section>
  );
}
