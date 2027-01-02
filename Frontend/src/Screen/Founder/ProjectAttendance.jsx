import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Menu, MenuItem } from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import Button from "../../Components/atoms/Button/Button";
import Input from "../../Components/atoms/Input/Input";
import Dialog from "../../Components/atoms/Dialog/Dialog";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import { Icon } from "../../Components/atoms/Icon/Icon";
import BottomActionBar from "../../Components/molecules/BottomActionBar/BottomActionBar";
import usePopup from "../../contexts/usePopup";
import CreateLabourForm from "./CreateLabourForm";
import LabourDetails from "./LabourDetails";
import { selectUserId } from "../../redux/slices/authSlice";
import { addLabourPayment, fetchDailyAttendance, fetchPayables, markAttendance, updateLabour } from "../../services/labourService";
import {
  errorMessage, formatDateLabel, formatMoney, formatMoney2, formatPaidDate, indiaToday, shiftDateKey,
} from "../../utils/labourFormat";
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

const EMPTY_PAYMENT = { type: "daily", amount: "", overtimeHours: "", overtimeWage: "", date: "", note: "" };
const EMPTY_LIST = { labour: [], labourOnSite: 0 };

// Picked status colors (Button atom soft variants).
const STATUS_VARIANTS = { present: "soft-green", halfDay: "soft-orange", absent: "soft-red" };

function LoadingRows() {
  return (
    <ul className="project-attendance__list" aria-label="Loading workers" aria-busy="true">
      {[0, 1, 2].map((key) => (
        <li key={key} className="project-attendance__row">
          <div className="project-attendance__identity">
            <span className="project-attendance__avatar"><Icon variant="worker" size="md" gradient="primary" /></span>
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
  const [detailId, setDetailId] = useState(null); // labourer open in Labour Details
  const dateInputRef = useRef(null);
  const requestRef = useRef(0);
  const loadedRef = useRef(false);

  const isCompleted = project?.status === "Completed";
  const isLatestDay = dateKey >= todayKey;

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
      <li key={row.id} className="project-attendance__row project-attendance__row--clickable" aria-busy={rowSaving || undefined} onClick={() => setDetailId(row.id)}>
        <button type="button" className="project-attendance__identity project-attendance__identity--clickable" aria-label={`View ${row.name} labour details`} onClick={() => setDetailId(row.id)}>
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
      // The allowed dates depend on the type.
      setPayErrors((errors) => ({ ...errors, [key]: undefined, ...(key === "type" ? { date: undefined } : {}) }));
    },
  });

  const savePay = async (event) => {
    event?.preventDefault();
    if (paying) return;
    const isOvertime = payForm.type === "overtime";
    const amount = Number(payForm.amount);
    const hours = Number(payForm.overtimeHours);
    const needsOvertimeWage = isOvertime && !payRow.overtimeWage;
    const overtimeWage = Number(payForm.overtimeWage);
    const errors = {};
    if (!payForm.date) errors.date = "Payment date is required.";
    else if (payForm.date > todayKey) errors.date = "Payment date can't be in the future.";
    // Only an advance can be given before the labourer joined.
    else if (payForm.type !== "advance" && payForm.date < payRow.joiningDate) {
      errors.date = `${payRow.name} joined on ${formatPaidDate(payRow.joiningDate)}. Only an advance can be dated earlier.`;
    }
    // The backend applies a new wage from today, so it can't price overtime on an earlier date.
    else if (needsOvertimeWage && payForm.date !== todayKey) errors.date = "A new overtime wage starts today. Select today's date.";
    if (needsOvertimeWage && !(overtimeWage > 0)) errors.overtimeWage = "Enter an overtime wage greater than 0.";
    // Overtime can be recorded now and paid later, so its amount may be 0.
    if (payForm.amount === "" || !(isOvertime ? amount >= 0 : amount > 0)) {
      errors.amount = isOvertime ? "Enter the amount paid, or 0 to pay later." : "Enter an amount greater than 0.";
    }
    if (isOvertime && !(hours > 0)) errors.overtimeHours = "Enter the overtime hours.";
    setPayErrors(errors);
    if (Object.keys(errors).length) return;

    setPaying(true);
    let wageSaved = false;
    try {
      if (needsOvertimeWage) {
        await updateLabour(payRow.id, { overtimeWage });
        wageSaved = true;
        // If the payment below fails, a retry must not set the wage again.
        setPayRow((row) => ({ ...row, overtimeWage }));
      }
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
      showPopup({ title: wageSaved ? "Overtime wage saved, but payment not saved" : "Payment not saved", message: errorMessage(error, "Please try again."), variant: "error" });
    } finally {
      setPaying(false);
    }
  };

  const renderPayableRow = (row) => (
    <li key={row.id} className="project-attendance__row">
      <button type="button" className="project-attendance__identity project-attendance__identity--clickable" aria-label={`View ${row.name} labour details`} onClick={() => setDetailId(row.id)}>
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
      </button>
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
        startIcon={<Icon variant="filter" size="sm" gradient={null} />}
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
        onSaved={() => { setAddOpen(false); setReloadKey((key) => key + 1); }}
      />
    );
  }

  if (detailId) {
    return (
      <LabourDetails
        labourId={detailId}
        readOnly={isCompleted}
        socket={socket}
        onBack={() => setDetailId(null)}
        onChanged={() => loadList({ silent: true })}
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
            min={payForm.type === "advance" ? undefined : payRow?.joiningDate}
            max={todayKey}
            {...payField("date")}
          />
          <Input size="free" select required label="Payment type" {...payField("type")}>
            {PAYMENT_TYPES.map((type) => (
              <option key={type.id} value={type.id} disabled={type.id === "overtime" && !payRow?.overtimeWage && isCompleted}>
                {type.id === "overtime" && !payRow?.overtimeWage && isCompleted ? "Overtime (no overtime wage set)" : type.label}
              </option>
            ))}
          </Input>
          {payForm.type === "overtime" && !payRow?.overtimeWage && (
            <Input
              size="free"
              type="number"
              min="0"
              step="any"
              required
              label="Overtime wage / hr"
              aria-label="Overtime wage per hour in rupees"
              placeholder="₹ Enter overtime wage"
              {...payField("overtimeWage")}
            />
          )}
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
            rows={2}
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
