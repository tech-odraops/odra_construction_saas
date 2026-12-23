import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Menu, MenuItem } from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import FilterAltOutlinedIcon from "@mui/icons-material/FilterAltOutlined";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import { Icon } from "../../Components/atoms/Icon/Icon";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import FormStepHeader from "../../Components/molecules/FormStepHeader/FormStepHeader";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import usePopup from "../../contexts/usePopup";
import CreateLabourForm from "./CreateLabourForm";
import { selectUserId } from "../../redux/slices/authSlice";
import { addLabourPayment, fetchDailyAttendance, fetchPayables, markAttendance, updateLabour } from "../../services/labourService";
import "./ProjectAttendance.css";

const LABOUR_TABS = [
  { id: "all", label: "All" },
  { id: "mine", label: "My labour" },
];

const ATTENDANCE_FILTERS = [
  { id: "all", label: "All statuses" },
  { id: "present", label: "Present" },
  { id: "halfDay", label: "Half Day" },
  { id: "absent", label: "Absent" },
  { id: "unmarked", label: "Not marked" },
];

const PAYABLE_FILTERS = [
  { id: "all", label: "All labour" },
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
];

const PAYMENT_TYPES = [
  { id: "monthly", label: "Monthly" },
  { id: "overtime", label: "Overtime" },
  { id: "advance", label: "Advance" },
  { id: "daily", label: "Daily" },
];

const EMPTY_PAYMENT = { type: "daily", amount: "", overtimeHours: "", date: "", note: "" };
const EMPTY_LIST = { labour: [], labourOnSite: 0 };

// Picked status colors (Button atom soft variants).
const STATUS_VARIANTS = { present: "soft-green", halfDay: "soft-orange", absent: "soft-red" };

// The backend keeps days as "YYYY-MM-DD" in India time.
const indiaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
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
          <Skeleton variant="rounded" width="16rem" height="var(--button-small-height)" />
        </li>
      ))}
    </ul>
  );
}

export default function ProjectAttendance({ projectId, project, socket }) {
  const { showPopup } = usePopup();
  const currentUserId = useSelector(selectUserId);
  const todayKey = indiaToday();
  const [view, setView] = useState("daily");
  const [dateKey, setDateKey] = useState(todayKey);
  const [labourTab, setLabourTab] = useState("all");
  const [attendanceFilter, setAttendanceFilter] = useState("all");
  const [payableFilter, setPayableFilter] = useState("all");
  const [filterAnchor, setFilterAnchor] = useState(null);
  const [search, setSearch] = useState("");
  const [list, setList] = useState(EMPTY_LIST); // labour of the open view and date
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(null); // { labourId, status } while a mark request runs
  const [addOpen, setAddOpen] = useState(false);
  const [payRow, setPayRow] = useState(null);
  const [payForm, setPayForm] = useState(EMPTY_PAYMENT);
  const [payErrors, setPayErrors] = useState({});
  const [paying, setPaying] = useState(false);
  const [detailRow, setDetailRow] = useState(null);
  const [detailMenuOpen, setDetailMenuOpen] = useState(false);
  const [inactivePending, setInactivePending] = useState(false);
  const [editingWage, setEditingWage] = useState(false);
  const [detailTab, setDetailTab] = useState("attendance");
  const [detailDuration, setDetailDuration] = useState("all");
  const [wageForm, setWageForm] = useState(null);
  const [updatingLabour, setUpdatingLabour] = useState(false);
  const dateInputRef = useRef(null);
  const requestRef = useRef(0);
  const loadedRef = useRef(false);

  const isCompleted = project?.status === "Completed";
  const isLatestDay = dateKey >= todayKey;
  const openWageEditor = () => {
    if (!detailRow) return;
    setWageForm({
      name: detailRow.name || "",
      labourType: detailRow.labourType || "",
      wageType: detailRow.wageType || "daily",
      workingHours: String(detailRow.workingHours || 8),
      wage: String(detailRow.wage || ""),
      overtimeWage: String(detailRow.overtimeWage || ""),
    });
    setEditingWage(true);
  };
  const saveLabourChanges = async () => {
    if (!detailRow || updatingLabour) return;
    const name = (wageForm?.name ?? detailRow.name ?? "").trim();
    const wage = Number(wageForm?.wage ?? detailRow.wage ?? 0);
    const workingHours = Number(wageForm?.workingHours ?? detailRow.workingHours ?? 8);
    const overtimeWage = Number(wageForm?.overtimeWage ?? detailRow.overtimeWage ?? 0);
    if (!name || !(wage > 0) || !(workingHours > 0 && workingHours <= 24) || overtimeWage < 0) {
      showPopup({ title: "Check labour details", message: "Enter a name, a wage greater than 0, working hours up to 24, and a valid overtime wage.", variant: "error" });
      return;
    }
    const updates = {
      name,
      labourType: (wageForm?.labourType ?? detailRow.labourType ?? "").trim(),
      wageType: wageForm?.wageType ?? detailRow.wageType ?? "daily",
      wage,
      workingHours,
      overtimeWage,
    };
    setUpdatingLabour(true);
    try {
      const response = await updateLabour(detailRow.id || detailRow._id, updates);
      const saved = { ...detailRow, ...response.labour, ...response.summary };
      setDetailRow(saved);
      setList((current) => ({
        ...current,
        labour: current.labour.map((item) => (item._id || item.id) === (detailRow.id || detailRow._id)
          ? { ...item, ...response.labour, ...response.summary }
          : item),
      }));
      setEditingWage(false);
      showPopup({ title: "Labour updated", message: `${name}'s details were saved.`, variant: "success" });
    } catch (error) {
      showPopup({ title: "Labour not updated", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setUpdatingLabour(false);
    }
  };

  // `silent` refreshes keep the list on screen and don't report a failure.
  const loadList = useCallback(async ({ silent = false } = {}) => {
    const request = requestRef.current + 1;
    requestRef.current = request;
    const quiet = silent && loadedRef.current;
    if (!quiet) {
      loadedRef.current = false;
      setLoading(true);
      setLoadError("");
    }
    try {
      const data = view === "daily" ? await fetchDailyAttendance(projectId, dateKey) : await fetchPayables(projectId);
      if (requestRef.current !== request) return;
      loadedRef.current = true;
      setList({ labour: data.labour || [], labourOnSite: data.labourOnSite || 0 });
    } catch (error) {
      if (requestRef.current !== request || quiet) return;
      setList(EMPTY_LIST);
      setLoadError(errorMessage(error, view === "daily" ? "Could not load attendance." : "Could not load payables."));
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [projectId, view, dateKey]);

  useEffect(() => {
    loadList();
    return () => { requestRef.current += 1; };
  }, [loadList, reloadKey]);

  // Someone marked attendance, added labour or saved a payment: refresh quietly.
  useEffect(() => {
    if (!socket) return undefined;
    const refresh = (data) => {
      if (String(data?.projectId) !== String(projectId)) return;
      if (view === "daily" && data.date && data.date !== dateKey) return;
      loadList({ silent: true });
    };
    socket.on("attendance:updated", refresh);
    socket.on("labour:updated", refresh);
    return () => {
      socket.off("attendance:updated", refresh);
      socket.off("labour:updated", refresh);
    };
  }, [socket, projectId, view, dateKey, loadList]);

  // The picked button is colored right away and goes back if saving fails.
  const markWorker = async (row, status) => {
    if (isCompleted || saving || row.status === status) return;
    setSaving({ labourId: row.id, status });
    try {
      const data = await markAttendance(projectId, dateKey, [{ labourId: row.id, status }]);
      setList((current) => ({
        labourOnSite: data.labourOnSite,
        labour: current.labour.map((item) => (item._id === row.id ? { ...item, attendanceStatus: status } : item)),
      }));
    } catch (error) {
      showPopup({ title: "Attendance not saved", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setSaving(null);
    }
  };

  const filters = view === "daily" ? ATTENDANCE_FILTERS : PAYABLE_FILTERS;
  const activeFilter = view === "daily" ? attendanceFilter : payableFilter;
  const setActiveFilter = view === "daily" ? setAttendanceFilter : setPayableFilter;

  const visibleRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return list.labour
      .map((labour) => ({
        ...labour,
        id: labour._id,
        meta: labour.labourType || "Labour",
        labourStatus: labour.status, // active or inactive; `status` below is the day's attendance
        status: saving?.labourId === labour._id ? saving.status : labour.attendanceStatus || "",
      }))
      .filter((row) => {
        if (view === "daily" && labourTab === "mine" && String(row.createdBy) !== String(currentUserId)) return false;
        if (query && !`${row.name} ${row.meta}`.toLowerCase().includes(query)) return false;
        if (activeFilter === "all" || saving?.labourId === row.id) return true;
        if (view === "payables") return row.labourStatus === activeFilter;
        return (row.status || "unmarked") === activeFilter;
      });
  }, [view, labourTab, list, saving, search, activeFilter, currentUserId]);

  const openDatePicker = () => {
    const input = dateInputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      try { input.showPicker(); return; } catch { /* fall back to focus */ }
    }
    input.focus();
  };

  const renderRow = (row) => {
    const rowSaving = saving?.labourId === row.id;
    const disabled = isCompleted || Boolean(saving);
    const statusButton = (status, label) => (
      <Button
        size="small"
        variant={row.status === status ? STATUS_VARIANTS[status] : "neutral"}
        aria-pressed={row.status === status}
        disabled={disabled}
        state={rowSaving && saving.status === status ? "running" : undefined}
        onClick={(event) => { event.stopPropagation(); markWorker(row, status); }}
      >
        {label}
      </Button>
    );
    return (
      <li key={row.id} className="project-attendance__row project-attendance__row--clickable" aria-busy={rowSaving || undefined} onClick={() => setDetailRow(row)}>
        <button type="button" className="project-attendance__identity project-attendance__identity--clickable" aria-label={`View ${row.name} labour details`} onClick={() => setDetailRow(row)}>
          <span className="project-attendance__avatar"><Icon variant="worker" size="md" gradient="primary" /></span>
          <div className="project-attendance__identity-text">
            <span className="project-attendance__name">{row.name}</span>
            <span className="project-attendance__meta">{row.meta}</span>
          </div>
        </button>
        <div className="project-attendance__actions" role="group" aria-label={`Attendance for ${row.name}`}>
          {statusButton("present", "Present")}
          {statusButton("halfDay", "Half Day")}
          {statusButton("absent", "Absent")}
        </div>
      </li>
    );
  };

  const openPay = (row) => {
    setPayRow(row);
    setPayForm({ ...EMPTY_PAYMENT, type: row.wageType, date: todayKey });
    setPayErrors({});
  };
  const closePay = () => {
    if (!paying) setPayRow(null);
  };
  const payField = (key) => ({
    value: payForm[key],
    disabled: paying,
    validationState: payErrors[key] ? "error" : undefined,
    validationMessage: payErrors[key],
    onChange: (event) => {
      const { value } = event.target;
      setPayForm((form) => ({ ...form, [key]: value }));
      setPayErrors((errors) => ({ ...errors, [key]: undefined }));
    },
  });

  const savePay = async (event) => {
    event?.preventDefault();
    if (paying) return;
    const isOvertime = payForm.type === "overtime";
    const amount = Number(payForm.amount);
    const hours = Number(payForm.overtimeHours);
    const errors = {};
    if (!payForm.date) errors.date = "Payment date is required.";
    else if (payForm.date > todayKey) errors.date = "Payment date can't be in the future.";
    // Overtime can be recorded now and paid later, so its amount may be 0.
    if (payForm.amount === "" || !(isOvertime ? amount >= 0 : amount > 0)) {
      errors.amount = isOvertime ? "Enter the amount paid, or 0 to pay later." : "Enter an amount greater than 0.";
    }
    if (isOvertime && !(hours > 0)) errors.overtimeHours = "Enter the overtime hours.";
    setPayErrors(errors);
    if (Object.keys(errors).length) return;

    setPaying(true);
    try {
      await addLabourPayment(payRow.id, {
        date: payForm.date,
        type: payForm.type,
        amount,
        ...(isOvertime ? { overtimeHours: hours } : {}),
        remark: payForm.note.trim(),
      });
      showPopup({
        title: amount > 0 ? "Payment saved" : "Overtime saved",
        message: amount > 0 ? `${formatMoney2(amount)} was recorded for ${payRow.name}.` : `${hours} hrs were recorded for ${payRow.name}.`,
        variant: "success",
      });
      setPayRow(null);
      loadList({ silent: true });
    } catch (error) {
      showPopup({ title: "Payment not saved", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setPaying(false);
    }
  };

  const renderPayableRow = (row) => (
    <li key={row.id} className="project-attendance__row">
      <div className="project-attendance__identity">
        <span className="project-attendance__avatar"><Icon variant="worker" size="md" gradient="primary" /></span>
        <div className="project-attendance__identity-text">
          <span className="project-attendance__name">{row.name}</span>
          <span className="project-attendance__meta">
            {[
              row.meta,
              row.labourStatus === "inactive" && "Inactive",
              row.totalDue > 0 && `To pay ${formatMoney(row.totalDue)}`,
              row.advanceLeft > 0 && `Advance left ${formatMoney(row.advanceLeft)}`,
              row.totalPaid > 0 && `Paid ${formatMoney(row.totalPaid)}`,
            ].filter(Boolean).join(" · ")}
          </span>
        </div>
      </div>
      <Button size="compact" variant="neutral" onClick={() => openPay(row)}>Add Paid Amount</Button>
    </li>
  );

  const filterButton = (
    <>
      <Button
        variant="neutral"
        size="small"
        iconOnly
        aria-label={`Filter by status (${filters.find((item) => item.id === activeFilter).label})`}
        aria-haspopup="menu"
        aria-expanded={Boolean(filterAnchor)}
        className={activeFilter !== "all" ? "project-attendance__filter--active" : ""}
        startIcon={<FilterAltOutlinedIcon fontSize="small" />}
        onClick={(event) => setFilterAnchor(event.currentTarget)}
      />
      <Menu anchorEl={filterAnchor} open={Boolean(filterAnchor)} onClose={() => setFilterAnchor(null)}>
        {filters.map((item) => (
          <MenuItem
            key={item.id}
            selected={activeFilter === item.id}
            onClick={() => { setActiveFilter(item.id); setFilterAnchor(null); }}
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
      let message = "No workers match your search or filter.";
      if (!list.labour.length) {
        message = view === "daily" && dateKey !== todayKey
          ? "No workers had joined this project on this day."
          : "No workers have been added to this project yet.";
      }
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

  if (detailRow && editingWage) {
    return <div className="labour-wage-page">
      <FormStepHeader className="labour-wage-page__header" title="Update Labour and wages" backLabel="Back to labour details" backDisabled={updatingLabour} onBack={() => setEditingWage(false)} />
      <div className="labour-wage-page__grid">
        <section><h2>Personal Details</h2><label>Name<input value={wageForm?.name ?? detailRow.name ?? ""} onChange={(event) => setWageForm((form) => ({ ...form, name: event.target.value }))} /></label><label>Labour type<input value={wageForm?.labourType ?? detailRow.labourType ?? ""} onChange={(event) => setWageForm((form) => ({ ...form, labourType: event.target.value }))} /></label></section>
        <section><h2>Wage details</h2><label>Wage type<select value={wageForm?.wageType || "daily"} onChange={(event) => setWageForm((form) => ({ ...form, wageType: event.target.value }))}><option value="daily">Daily</option><option value="monthly">Monthly</option></select></label><label>Working hours<span className="labour-wage-page__input-wrap"><input type="number" min="1" max="24" value={wageForm?.workingHours ?? detailRow.workingHours ?? 8} onChange={(event) => setWageForm((form) => ({ ...form, workingHours: event.target.value }))} /><Icon variant="pencil" size="xs" gradient="primary" /></span></label><label>Labour wage/day<input type="number" min="0" value={wageForm?.wage ?? detailRow.wage ?? ""} onChange={(event) => setWageForm((form) => ({ ...form, wage: event.target.value }))} /></label><label>Overtime wage / hr<input type="number" min="0" value={wageForm?.overtimeWage ?? detailRow.overtimeWage ?? ""} onChange={(event) => setWageForm((form) => ({ ...form, overtimeWage: event.target.value }))} /></label></section>
      </div>
      <BottomActionBar aria-label="Update labour and wages actions"><Button variant="outlined" disabled={updatingLabour} onClick={() => setEditingWage(false)}>Cancel</Button><Button variant="contained" disabled={updatingLabour} state={updatingLabour ? "running" : undefined} onClick={saveLabourChanges}>{updatingLabour ? "Saving…" : "Save"}</Button></BottomActionBar>
    </div>;
  }

  if (detailRow) return <section className="labour-detail">
    <header className="labour-detail__header"><div className="labour-detail__crumb"><RoundIconButton icon="arrow-back" aria-label="Back to attendance" onClick={() => setDetailRow(null)} /><span>Attendance / <b>Labour Details</b></span></div><button type="button" aria-label="Labour actions" onClick={() => setDetailMenuOpen(true)}><Icon variant="more-vert" size="md" gradient={null} /></button></header>
    <div className="labour-detail__cards"><article><div className="labour-detail__identity"><span><Icon variant="worker" size="lg" gradient="primary" /></span><div><b>{detailRow.name}</b><small>{detailRow.labourType || "Labour"}{detailRow.labourStatus === "inactive" ? " · Inactive" : ""}</small></div><Button size="compact" variant="contained" onClick={openWageEditor}>Add wages</Button></div><div className="labour-detail__facts"><span>Daily wage<strong>₹{detailRow.wage || 0}</strong></span><span>Overtime Wage<strong>₹{detailRow.overtimeWage || 0}</strong></span><span>Payable recorded so far<strong>₹{detailRow.totalPaid || 0}</strong></span></div></article><article>Total Due amount<strong>₹{detailRow.totalDue || 0}</strong></article><article>Advance left<strong>₹{detailRow.advanceLeft || 0}</strong></article></div>
    <div className="labour-detail__records"><nav role="tablist" aria-label="Labour history"><button type="button" role="tab" aria-selected={detailTab === "attendance"} className={detailTab === "attendance" ? "is-active" : ""} onClick={() => setDetailTab("attendance")}>Attendance</button><button type="button" role="tab" aria-selected={detailTab === "advance"} className={detailTab === "advance" ? "is-active" : ""} onClick={() => setDetailTab("advance")}>Advance history</button></nav>{detailTab === "attendance" && <div className="labour-detail__duration"><select aria-label="Select duration" value={detailDuration} onChange={(event) => setDetailDuration(event.target.value)}><option value="all">Select duration</option><option value="month">This month</option><option value="week">This week</option></select></div>}<p>No records found</p><small>{detailTab === "attendance" ? "There are no attendance records found for the selected duration." : "There are no advance records found."}</small></div>
    <Dialog open={detailMenuOpen} onClose={() => { setDetailMenuOpen(false); setInactivePending(false); }} title={inactivePending ? `Mark ${detailRow.name} inactive?` : detailRow.name} closeLabel="Close" closeIcon="close" size="xsm" className="labour-detail__dialog" actions={<><Button variant="outlined" onClick={() => { setDetailMenuOpen(false); setInactivePending(false); }}>Cancel</Button><Button variant="contained" onClick={() => { if (inactivePending) { const id = detailRow.id || detailRow._id; const inactive = { ...detailRow, labourStatus: "inactive", status: "inactive" }; setDetailRow(inactive); setList((current) => ({ ...current, labour: current.labour.map((item) => (item._id || item.id) === id ? { ...item, status: "inactive" } : item) })); } setDetailMenuOpen(false); setInactivePending(false); }}>Confirm</Button></>}><div className="labour-detail__menu">{!inactivePending && <><button onClick={() => { setDetailMenuOpen(false); openWageEditor(); }}><Icon variant="pencil" size="sm" gradient={null} /> <span>Update labour and wages</span></button><button disabled={detailRow.labourStatus === "inactive"} onClick={() => setInactivePending(true)}><Icon variant="user" size="sm" gradient={null} /> <span>{detailRow.labourStatus === "inactive" ? "Labour is inactive" : "Mark ‘Labour’ as inactive"}</span></button></>}</div></Dialog>
  </section>;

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
            disabled={Boolean(saving)}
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
              disabled={Boolean(saving)}
              onClick={() => setDateKey((key) => shiftDateKey(key, -1))}
            >
              <ChevronLeftIcon fontSize="small" />
            </button>
            <button type="button" className="project-attendance__date-label" aria-label={`Pick a date, ${formatDateLabel(dateKey)}`} disabled={Boolean(saving)} onClick={openDatePicker}>
              {formatDateLabel(dateKey)}
            </button>
            <Tooltip title={isLatestDay ? "Attendance can't be marked for a future date." : ""}>
              <button
                type="button"
                className="project-attendance__date-step"
                aria-label="Next day"
                aria-disabled={isLatestDay || undefined}
                disabled={Boolean(saving)}
                onClick={() => { if (!isLatestDay) setDateKey((key) => shiftDateKey(key, 1)); }}
              >
                <ChevronRightIcon fontSize="small" />
              </button>
            </Tooltip>
            <input
              ref={dateInputRef}
              type="date"
              className="project-attendance__date-input"
              aria-label="Pick a date"
              tabIndex={-1}
              value={dateKey}
              max={todayKey}
              onChange={(event) => {
                const { value } = event.target;
                if (value && value <= todayKey) setDateKey(value);
              }}
            />
          </div>
        ) : (
          <div className="project-attendance__toolbar-end">{filterButton}</div>
        )}

        <span className="project-attendance__on-site" aria-live="polite">
          Labour on site: {loading || loadError ? "–" : list.labourOnSite}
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

      {view === "daily" && isCompleted && (
        <p className="project-attendance__hint">Project is completed. Attendance is read-only.</p>
      )}

      {renderList(view === "daily" ? renderRow : renderPayableRow)}

      <BottomActionBar floatingOnPhone>
        <Button variant="contained" size="compact" icon="plus-math" disabled={isCompleted} onClick={() => setAddOpen(true)}>
          Add Worker
        </Button>
      </BottomActionBar>

      <Dialog
        open={Boolean(payRow)}
        onClose={closePay}
        title="Add Paid Amount"
        closeLabel="Close"
        closeIcon="close"
        closeDisabled={paying}
        size="xsm"
        actions={<>
          <Button variant="outlined" disabled={paying} onClick={closePay}>Cancel</Button>
          <Button variant="contained" type="submit" form="attendance-pay-form" disabled={paying} state={paying ? "running" : undefined}>Done</Button>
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
            required
            max={todayKey}
            {...payField("date")}
          />
          <Input size="free" select required label="Payment type" {...payField("type")}>
            {PAYMENT_TYPES.map((type) => (
              <option key={type.id} value={type.id} disabled={type.id === "overtime" && !payRow?.overtimeWage}>
                {type.id === "overtime" && !payRow?.overtimeWage ? "Overtime (no overtime wage set)" : type.label}
              </option>
            ))}
          </Input>
          {payForm.type === "overtime" && (
            <Input
              size="free"
              type="number"
              min="0"
              step="any"
              required
              label="Overtime hours"
              suffix="hrs"
              {...payField("overtimeHours")}
            />
          )}
          <dl className="project-attendance__pay-summary">
            <div><dt>To pay:</dt><dd>{formatMoney2(payRow?.totalDue)}</dd></div>
            <div><dt>Last paid Amount:</dt><dd>{formatMoney2(payRow?.lastPaidAmount)}</dd></div>
            <div><dt>Last paid Date:</dt><dd>{payRow?.lastPaidDate ? formatPaidDate(payRow.lastPaidDate) : "-"}</dd></div>
          </dl>
          <Input
            size="free"
            type="number"
            min="0"
            required
            label="Paid Amount"
            aria-label="Paid amount in rupees"
            placeholder="₹ Enter amount"
            step="any"
            {...payField("amount")}
          />
          <Input
            size="free"
            type="textarea"
            rows={3}
            label="Remark"
            placeholder="Enter reason for payment.E.g.paid advance..."
            maxLength={200}
            {...payField("note")}
          />
        </form>
      </Dialog>
    </section>
  );
}
