import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu, MenuItem } from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import { Icon } from "../../Components/atoms/Icon/Icon";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import axiosInstance from "../../utils/axiosInstance";
import usePopup from "../../contexts/usePopup";
import CreateLabourForm from "./CreateLabourForm";
import { SAMPLE_VENDOR_LABOUR } from "./attendanceSampleData";
import "./ProjectAttendance.css";

const LABOUR_TABS = [
  { id: "all", label: "All" },
  { id: "vendor", label: "Vendor Labour" },
  { id: "mine", label: "My labour" },
];

const STATUS_FILTERS = [
  { id: "all", label: "All statuses" },
  { id: "present", label: "Present" },
  { id: "halfDay", label: "Half Day" },
  { id: "absent", label: "Absent" },
  { id: "unmarked", label: "Not marked" },
];

// Picked status colors (Button atom soft variants).
const STATUS_VARIANTS = { present: "soft-green", halfDay: "soft-orange", absent: "soft-red" };

// The backend stores attendance under a "YYYY-MM-DD" key; use the user's local day.
const toDateKey = (date) => {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const fromDateKey = (key) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const shiftDateKey = (key, days) => {
  const date = fromDateKey(key);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
};
const formatDateLabel = (key) => new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", year: "numeric",
}).format(fromDateKey(key));
const formatMoney = (value) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 0,
}).format(Number(value) || 0);
const formatMoney2 = (value) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(Number(value) || 0);
const formatPaidDate = (key) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(fromDateKey(key));
const getId = (value) => (value && typeof value === "object" ? value._id : value);
const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;

function LoadingRows() {
  return (
    <ul className="project-attendance__list" aria-label="Loading workers" aria-busy="true">
      {[0, 1, 2].map((key) => (
        <li key={key} className="project-attendance__row">
          <div className="project-attendance__identity">
            <Skeleton variant="circle" width="var(--attendance-avatar-size)" height="var(--attendance-avatar-size)" />
            <div className="project-attendance__identity-text">
              <Skeleton width="8rem" />
              <Skeleton width="5rem" />
            </div>
          </div>
          <Skeleton variant="rounded" width="16rem" height="2.25rem" />
        </li>
      ))}
    </ul>
  );
}

export default function ProjectAttendance({ projectId, project, isSiteEngineer, socket }) {
  const { showPopup } = usePopup();
  const todayKey = toDateKey(new Date());
  const [view, setView] = useState("daily");
  const [dateKey, setDateKey] = useState(todayKey);
  const [labourTab, setLabourTab] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [filterAnchor, setFilterAnchor] = useState(null);
  const [search, setSearch] = useState("");
  const [workers, setWorkers] = useState([]);
  const [records, setRecords] = useState({});
  const [localMarks, setLocalMarks] = useState({}); // "date|workerId" -> status picked on this page
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(null); // { workerId, status } while a mark request runs
  const [addOpen, setAddOpen] = useState(false);
  // Payables: amounts paid are kept on this page (no payments API yet).
  const [payments, setPayments] = useState({}); // workerId -> [{ amount, date, note }]
  const [payRow, setPayRow] = useState(null);
  const [payForm, setPayForm] = useState({ amount: "", date: "", note: "" });
  const [payError, setPayError] = useState("");
  const dateInputRef = useRef(null);
  const dateKeyRef = useRef(dateKey);
  dateKeyRef.current = dateKey;

  const isCompleted = project?.status === "Completed";
  const minDateKey = project?.startDate ? toDateKey(new Date(project.startDate)) : "";
  const maxDateKey = isCompleted && project?.endDate ? toDateKey(new Date(project.endDate)) : todayKey;
  // Only site engineers may mark attendance (POST /attendance/mark).
  const canMark = isSiteEngineer && !isCompleted;

  const loadAttendance = useCallback(async (key, { silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setLoadError("");
    }
    try {
      const [workersRes, attendanceRes] = await Promise.all([
        axiosInstance.get(`/workers/${projectId}`),
        axiosInstance.get(`/attendance/${projectId}/${key}`),
      ]);
      if (dateKeyRef.current !== key) return;
      const nextRecords = {};
      (attendanceRes.data?.attendance?.records || []).forEach((record) => {
        const workerId = getId(record.workerId);
        if (workerId) nextRecords[workerId] = record.status;
      });
      setWorkers(workersRes.data?.workers || []);
      setRecords(nextRecords);
      setLoadError("");
    } catch (error) {
      if (dateKeyRef.current !== key) return;
      setLoadError(errorMessage(error, "Could not load attendance."));
    } finally {
      if (dateKeyRef.current === key) setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadAttendance(dateKey);
  }, [dateKey, reloadKey, loadAttendance]);

  // Another user marked attendance for this date: refresh quietly.
  useEffect(() => {
    if (!socket) return undefined;
    const handleUpdated = (data) => {
      if (data?.date === dateKeyRef.current) loadAttendance(dateKeyRef.current, { silent: true });
    };
    socket.on("attendance:updated", handleUpdated);
    return () => socket.off("attendance:updated", handleUpdated);
  }, [socket, loadAttendance]);

  const localKey = (workerId) => `${dateKey}|${workerId}`;
  const setLocalMark = (workerId, status) => setLocalMarks((marks) => {
    const next = { ...marks };
    if (status) next[localKey(workerId)] = status;
    else delete next[localKey(workerId)];
    return next;
  });

  // Picking a status colors the button right away. Present/Absent by a site
  // engineer is saved with POST /attendance/mark and undone if that fails.
  // Choices the server can't store (Half Day, founder view, vendor rows) are
  // kept on this page only.
  const markWorker = async (row, status) => {
    if (isCompleted || saving || row.status === status) return;
    const savable = canMark && !row.sample && (status === "present" || status === "absent");
    setLocalMark(row.id, status);
    if (!savable) return;

    const nextRecords = { ...records, [row.id]: status };
    setSaving({ workerId: row.id, status });
    try {
      // The endpoint replaces the whole day's records, so send every marked worker.
      await axiosInstance.post("/attendance/mark", {
        projectId,
        date: dateKey,
        records: Object.entries(nextRecords).map(([id, value]) => ({ workerId: id, status: value })),
      });
      setRecords(nextRecords);
    } catch (error) {
      showPopup({ title: "Attendance not saved", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setLocalMark(row.id, null);
      setSaving(null);
    }
  };

  const ownRows = useMemo(() => workers.map((worker) => ({
    id: worker._id,
    name: worker.name,
    meta: "Labour",
    status: localMarks[`${dateKey}|${worker._id}`] || records[worker._id] || "",
    sample: false,
  })), [workers, records, localMarks, dateKey]);

  const vendorRows = useMemo(() => SAMPLE_VENDOR_LABOUR.map((worker) => ({
    id: worker._id,
    name: worker.name,
    meta: "Labour",
    status: localMarks[`${dateKey}|${worker._id}`] || "",
    sample: true,
  })), [localMarks, dateKey]);

  const visibleRows = useMemo(() => {
    const tab = view === "payables" ? "mine" : labourTab;
    const base = tab === "mine" ? ownRows : tab === "vendor" ? vendorRows : [...ownRows, ...vendorRows];
    const query = search.trim().toLowerCase();
    return base.filter((row) => {
      if (query && !row.name.toLowerCase().includes(query)) return false;
      if (statusFilter === "unmarked") return !row.status;
      if (statusFilter !== "all") return row.status === statusFilter;
      return true;
    });
  }, [view, labourTab, ownRows, vendorRows, search, statusFilter]);

  const presentCount = ownRows.filter((row) => row.status === "present").length;

  const openDatePicker = () => {
    const input = dateInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      try { input.showPicker(); return; } catch { /* fall back to focus */ }
    }
    input.focus();
  };

  const renderRow = (row) => {
    const rowSaving = saving?.workerId === row.id;
    const disabled = isCompleted || Boolean(saving);
    const statusButton = (status, label) => (
      <Button
        size="compact"
        variant={row.status === status ? STATUS_VARIANTS[status] : "neutral"}
        aria-pressed={row.status === status}
        disabled={disabled}
        state={rowSaving && saving.status === status ? "running" : undefined}
        onClick={() => markWorker(row, status)}
      >
        {label}
      </Button>
    );
    return (
      <li key={row.id} className="project-attendance__row" aria-busy={rowSaving || undefined}>
        <div className="project-attendance__identity">
          <span className="project-attendance__avatar"><Icon variant="worker" size="md" gradient="primary" /></span>
          <div className="project-attendance__identity-text">
            <span className="project-attendance__name">{row.name}</span>
            <span className="project-attendance__meta">{row.meta}</span>
          </div>
        </div>
        <div className="project-attendance__actions" role="group" aria-label={`Attendance for ${row.name}`}>
          {statusButton("present", "Present")}
          {statusButton("halfDay", "Half Day")}
          {statusButton("absent", "Absent")}
        </div>
      </li>
    );
  };

  const paidTotal = (workerId) => (payments[workerId] || []).reduce((sum, entry) => sum + entry.amount, 0);
  const lastPayment = payRow ? (payments[payRow.id] || []).at(-1) : null;

  const openPay = (row) => {
    setPayRow(row);
    setPayForm({ amount: "", date: todayKey, note: "" });
    setPayError("");
  };
  const closePay = () => setPayRow(null);
  const savePay = (event) => {
    event?.preventDefault();
    const amount = Number(payForm.amount);
    if (payForm.amount === "" || !(amount > 0)) {
      setPayError("Enter an amount greater than 0.");
      return;
    }
    const entry = { amount, date: payForm.date || todayKey, note: payForm.note.trim() };
    setPayments((current) => ({ ...current, [payRow.id]: [...(current[payRow.id] || []), entry] }));
    setPayRow(null);
  };

  const renderPayableRow = (row) => (
    <li key={row.id} className="project-attendance__row">
      <div className="project-attendance__identity">
        <span className="project-attendance__avatar"><Icon variant="worker" size="md" gradient="primary" /></span>
        <div className="project-attendance__identity-text">
          <span className="project-attendance__name">{row.name}</span>
          <span className="project-attendance__meta">
            {row.meta}{paidTotal(row.id) ? ` · Paid ${formatMoney(paidTotal(row.id))}` : ""}
          </span>
        </div>
      </div>
      <Button size="compact" variant="neutral" onClick={() => openPay(row)}>Add Paid Amount</Button>
    </li>
  );

  const filterButton = (
    <>
      <Button
        variant="outlined"
        size="compact"
        iconOnly
        aria-label={`Filter by status (${STATUS_FILTERS.find((item) => item.id === statusFilter).label})`}
        aria-haspopup="menu"
        aria-expanded={Boolean(filterAnchor)}
        className={statusFilter !== "all" ? "project-attendance__filter--active" : ""}
        startIcon={<FilterAltOutlinedIcon fontSize="small" />}
        onClick={(event) => setFilterAnchor(event.currentTarget)}
      />
      <Menu anchorEl={filterAnchor} open={Boolean(filterAnchor)} onClose={() => setFilterAnchor(null)}>
        {STATUS_FILTERS.map((item) => (
          <MenuItem
            key={item.id}
            selected={statusFilter === item.id}
            onClick={() => { setStatusFilter(item.id); setFilterAnchor(null); }}
          >
            {item.label}
          </MenuItem>
        ))}
      </Menu>
    </>
  );

  const renderList = (renderItem) => {
    if (loading) return <LoadingRows />;
    if (loadError) {
      return (
        <div className="project-attendance__state" role="alert">
          <p>{loadError}</p>
          <Button variant="outlined" size="compact" onClick={() => setReloadKey((key) => key + 1)}>Try again</Button>
        </div>
      );
    }
    if (!visibleRows.length) {
      const message = search.trim() || statusFilter !== "all"
        ? "No workers match your search or filter."
        : "No workers are assigned to this project yet.";
      return <div className="project-attendance__state"><p>{message}</p></div>;
    }
    return <ul className="project-attendance__list">{visibleRows.map(renderItem)}</ul>;
  };

  if (addOpen) {
    return (
      <CreateLabourForm
        projectId={projectId}
        onCancel={() => setAddOpen(false)}
        onCreated={() => { setAddOpen(false); setReloadKey((key) => key + 1); }}
      />
    );
  }

  return (
    <section className="project-attendance" aria-label="Attendance">
      <div className="project-attendance__segment" role="tablist" aria-label="Attendance section">
        {[{ id: "daily", label: "Daily Attendance" }, { id: "payables", label: "Payables" }].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={view === item.id}
            className={`project-attendance__segment-item${view === item.id ? " is-active" : ""}`}
            onClick={() => setView(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="project-attendance__toolbar">
        <div className="project-attendance__search">
          <Input
            size="free"
            type="search"
            aria-label="Search workers"
            icon="search"
            iconColor="var(--palette-text-primary)"
            placeholder="Search .."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        {view === "daily" ? (
          <div className="project-attendance__date" role="group" aria-label="Attendance date">
            <button
              type="button"
              className="project-attendance__date-step"
              aria-label="Previous day"
              disabled={Boolean(minDateKey) && dateKey <= minDateKey}
              onClick={() => setDateKey((key) => shiftDateKey(key, -1))}
            >
              <ChevronLeftIcon fontSize="small" />
            </button>
            <button type="button" className="project-attendance__date-label" aria-label={`Pick a date, ${formatDateLabel(dateKey)}`} onClick={openDatePicker}>
              {formatDateLabel(dateKey)}
            </button>
            <button
              type="button"
              className="project-attendance__date-step"
              aria-label="Next day"
              disabled={dateKey >= maxDateKey}
              onClick={() => setDateKey((key) => shiftDateKey(key, 1))}
            >
              <ChevronRightIcon fontSize="small" />
            </button>
            <input
              ref={dateInputRef}
              type="date"
              className="project-attendance__date-input"
              aria-label="Pick a date"
              tabIndex={-1}
              value={dateKey}
              min={minDateKey || undefined}
              max={maxDateKey}
              onChange={(event) => event.target.value && setDateKey(event.target.value)}
            />
          </div>
        ) : (
          <div className="project-attendance__toolbar-end">{filterButton}</div>
        )}

        <span className="project-attendance__on-site" aria-live="polite">
          Labour on site: {loading ? "–" : presentCount}
        </span>
      </div>

      {view === "daily" && (
        <div className="project-attendance__tabs-row">
          <div className="project-attendance__tabs" role="tablist" aria-label="Labour type">
            {LABOUR_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={labourTab === tab.id}
                className={`project-attendance__tab${labourTab === tab.id ? " is-active" : ""}`}
                onClick={() => setLabourTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {filterButton}
        </div>
      )}

      {view === "daily" && isSiteEngineer && isCompleted && (
        <p className="project-attendance__hint">Project is completed. Attendance is read-only.</p>
      )}

      {renderList(view === "daily" ? renderRow : renderPayableRow)}

      {!isSiteEngineer && (
        <BottomActionBar floatingOnPhone>
          <Button variant="contained" size="compact" icon="plus-math" disabled={isCompleted} onClick={() => setAddOpen(true)}>
            Add Worker
          </Button>
        </BottomActionBar>
      )}

      <Dialog
        open={Boolean(payRow)}
        onClose={closePay}
        title="Add Paid Amount"
        closeLabel="Close"
        closeIcon="close"
        size="xsm"
        actions={<>
          <Button variant="outlined" onClick={closePay}>Cancel</Button>
          <Button variant="contained" type="submit" form="attendance-pay-form">Done</Button>
        </>}
      >
        <form id="attendance-pay-form" className="project-attendance__pay-form" onSubmit={savePay} noValidate>
          <p className="project-attendance__pay-name">
            <span>Name :</span> <strong>{payRow?.name}</strong>
          </p>
          <Input
            size="free"
            type="date"
            label="Payment date"
            max={todayKey}
            value={payForm.date}
            onChange={(event) => setPayForm((form) => ({ ...form, date: event.target.value }))}
          />
          <dl className="project-attendance__pay-summary">
            <div><dt>To pay:</dt><dd>-</dd></div>
            <div><dt>Last paid Amount:</dt><dd>{formatMoney2(lastPayment?.amount || 0)}</dd></div>
            <div><dt>Last paid Date:</dt><dd>{lastPayment ? formatPaidDate(lastPayment.date) : "-"}</dd></div>
          </dl>
          <Input
            size="free"
            type="number"
            min="0"
            required
            label="Paid Amount"
            aria-label="Paid amount in rupees"
            placeholder="₹ Enter amount"
            value={payForm.amount}
            validationState={payError ? "error" : undefined}
            validationMessage={payError}
            onChange={(event) => { setPayForm((form) => ({ ...form, amount: event.target.value })); setPayError(""); }}
          />
          <Input
            size="free"
            type="textarea"
            rows={3}
            label="Remark"
            placeholder="Enter reason for payment.E.g.paid advance..."
            maxLength={200}
            value={payForm.note}
            onChange={(event) => setPayForm((form) => ({ ...form, note: event.target.value }))}
          />
        </form>
      </Dialog>
    </section>
  );
}
