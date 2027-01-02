import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import BusinessRoundedIcon from "@mui/icons-material/BusinessRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import Groups2OutlinedIcon from "@mui/icons-material/Groups2Outlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import { getActiveIssues, getOverallCompletion, getStockAlerts, getTaskProgress } from "../../services/projectDashboardService";
import { fetchDailyAttendance } from "../../services/labourService";
import { fetchProjectReports } from "../../services/projectReportService";
import { formatShortDate } from "../../utils/formatShortDate";
import { indiaToday } from "../../utils/labourFormat";
import { REPORT_TYPE_LABELS, reportPeriodLabel } from "../../utils/projectReportContent";
import Button from "../../Components/atoms/Button/Button";
import RoundIconButton from "../../Components/atoms/RoundIconButton/RoundIconButton";
import Skeleton from "../../Components/atoms/Skeleton/Skeleton";
import StatusChips from "../../Components/atoms/StatusChips/StatusChips";
import Tooltip from "../../Components/atoms/Tooltip/Tooltip";
import "./ProjectOverviewMobile.css";

const formatDate = (value) => (value ? new Date(value).toLocaleDateString("en-GB") : "—");
const personName = (person, fallback) => (typeof person === "object" && person?.name) || fallback;

const relativeTime = (value) => {
  if (!value) return "";
  const minutes = Math.round((new Date(value) - Date.now()) / 60000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
  return rtf.format(Math.round(hours / 24), "day");
};

const daysLeftText = (completion, projectStatus) => {
  if (projectStatus === "Completed") return "Project completed";
  const days = completion?.daysLeft;
  if (days === null || days === undefined) return "No end date";
  if (days < 0) return `${Math.abs(days)} ${Math.abs(days) === 1 ? "Day" : "Days"} Overdue`;
  return `${days} ${days === 1 ? "Day" : "Days"} Left`;
};

const fetchLatestReport = (projectId) => fetchProjectReports(projectId, { limit: 1 });
const fetchTodayAttendance = (projectId) => fetchDailyAttendance(projectId, indiaToday());

// Short, because the card has one narrow line for it.
const attendanceText = ({ counts, labour }) => {
  if (!labour.length) return "No workers added";
  const marked = counts.present + counts.halfDay + counts.absent;
  return marked ? `${marked} of ${labour.length} marked` : "Not marked yet";
};

function RecentReport({ section, onViewAll, onOpenReport }) {
  const report = section.data?.reports[0];

  return (
    <section className="project-mobile__card project-mobile__section project-mobile__recent-report" aria-labelledby="project-mobile-report" aria-busy={section.loading}>
      <div className="project-mobile__section-heading">
        <h2 id="project-mobile-report">Recent Reports</h2>
        <button type="button" className="project-mobile__link" onClick={onViewAll}>
          View All Reports <span aria-hidden="true">→</span>
        </button>
      </div>
      {section.loading ? (
        <div className="project-mobile__rows">{[0, 1].map((item) => <Skeleton key={item} width="100%" />)}</div>
      ) : section.error ? (
        <SectionError message={section.error} onRetry={section.retry} />
      ) : !report ? (
        <p className="project-mobile__empty">No reports created yet.</p>
      ) : (
        <button type="button" className="project-mobile__report" onClick={() => onOpenReport(report)}>
          <span className="project-mobile__project-icon" aria-hidden="true"><DescriptionOutlinedIcon /></span>
          <span className="project-mobile__report-body">
            <span className="project-mobile__report-top">
              <strong>{reportPeriodLabel(report)}</strong>
              <StatusChips variant="compact" tone={report.type === "detailed" ? "blue" : "gray"} label={REPORT_TYPE_LABELS[report.type]} />
            </span>
            <small className="project-mobile__report-meta">
              Created by {personName(report.createdBy, "a former member")} on {formatShortDate(report.createdAt)}
            </small>
          </span>
        </button>
      )}
    </section>
  );
}

const TASK_CHIPS = {
  Completed: { status: "completed", label: "Completed" },
  "In Progress": { tone: "orange", label: "In Progress" },
  Pending: { tone: "gray", label: "Pending" },
};

const STOCK_CHIPS = {
  out: { tone: "red", label: "Out of Stock" },
  below: { tone: "orange", label: "Low Stock" },
  above: { tone: "green", label: "Adequate" },
  none: { tone: "gray", label: "No Alert Set" },
};

const percentOf = (value, total) => Math.min(100, Math.round((value / total) * 100));

function CompletionRing({ percent }) {
  return (
    <svg className="project-mobile__ring" viewBox="0 0 36 36" role="img" aria-label={`${percent}% complete`}>
      <circle className="project-mobile__ring-track" cx="18" cy="18" r="15.9155" />
      {/* Starts at 12 o'clock; the circumference is 100 user units, so the dash length is the percent. */}
      <circle className="project-mobile__ring-value" cx="18" cy="18" r="15.9155" strokeDasharray={`${percent} 100`} transform="rotate(-90 18 18)" />
      <text x="18" y="20.5" textAnchor="middle" fontSize="8">{percent}%</text>
    </svg>
  );
}

function SectionError({ message, onRetry }) {
  return (
    <div className="project-mobile__error" role="alert">
      <span>{message}</span>
      <Button variant="outlined" size="compact" onClick={onRetry}>Try again</Button>
    </div>
  );
}

// Loads one dashboard section from its own endpoint, with its own loading, error and retry.
// A changed refreshKey loads it again.
function useDashboardSection(fetchSection, projectId, errorMessage, refreshKey) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchSection(projectId)
      .then((section) => {
        if (!active) return;
        if (!section) throw new Error(errorMessage);
        setData(section);
      })
      .catch((requestError) => {
        if (active) setError(requestError?.response?.data?.message || errorMessage);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [fetchSection, projectId, errorMessage, reloadKey, refreshKey]);

  return { data, loading, error, retry: () => setReloadKey((key) => key + 1) };
}

// Project Overview dashboard: one column on phones, the desktop grid from 900px.
export default function ProjectOverviewMobile({ project, projectId, homePath, onOpenTab, onOpenReport, onEdit, membersCard }) {
  const completionSection = useDashboardSection(getOverallCompletion, projectId, "Could not load overall completion.", project?.endDate);
  const taskSection = useDashboardSection(getTaskProgress, projectId, "Could not load task progress.");
  const stockSection = useDashboardSection(getStockAlerts, projectId, "Could not load stock alerts.");
  const issueSection = useDashboardSection(getActiveIssues, projectId, "Could not load active issues.");
  const attendanceSection = useDashboardSection(fetchTodayAttendance, projectId, "Could not load attendance.");
  const reportSection = useDashboardSection(fetchLatestReport, projectId, "Could not load reports.");
  const completion = completionSection.data;
  const taskProgress = taskSection.data;
  const stock = stockSection.data;
  const issues = issueSection.data;
  const attendance = attendanceSection.data;
  const engineers = (Array.isArray(project?.siteEngineers) ? project.siteEngineers : [])
    .map((engineer) => personName(engineer, ""))
    .filter(Boolean);
  const isCompleted = project?.status === "Completed";

  return (
    <div className="project-mobile">
      <header className="project-mobile__header">
        <nav className="project-mobile__breadcrumb" aria-label="Breadcrumb">
          <Link to={homePath}>Dashboard</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{project.title} Project Overview</span>
        </nav>
        <h1 className="project-mobile__title">
          {project.title} <span>Project</span>
        </h1>
        {project.description && <p className="project-mobile__subtitle">{project.description}</p>}
      </header>

      <div className="project-mobile__summary">
      <section className="project-mobile__card project-mobile__project" aria-label="Project details">
        <span className="project-mobile__project-icon"><BusinessRoundedIcon aria-hidden="true" /></span>
        <div className="project-mobile__project-body">
          <div className="project-mobile__project-top">
            <h2>{project.title}</h2>
            <StatusChips status={isCompleted ? "completed" : "ongoing"} label={project.status || "Ongoing"} variant="compact" />
            {onEdit && <RoundIconButton icon="pencil" aria-label="Edit project" onClick={onEdit} />}
          </div>
          <p>Start: {formatDate(project.startDate)} • Target End: {formatDate(project.endDate)}</p>
          <p>
            Founder: {personName(project.contractor, "N/A")}
            {" • "}
            {engineers.length > 1 ? "Site Engineers" : "Site Engineer"}: {engineers.length ? engineers.join(", ") : "N/A"}
          </p>
        </div>
      </section>

          {completionSection.error ? <SectionError message={completionSection.error} onRetry={completionSection.retry} /> : (
          <section className="project-mobile__card project-mobile__completion" aria-label="Overall completion" aria-busy={completionSection.loading}>
            {completionSection.loading ? <Skeleton variant="circle" width="var(--project-mobile-ring-size)" height="var(--project-mobile-ring-size)" /> : <CompletionRing percent={completion.completionPercent} />}
            <div>
              <h2>Overall Completion</h2>
              {completionSection.loading ? <Skeleton width="80%" /> : (
                <p>
                  {completion.completedTasks} / {completion.totalTasks} Tasks Completed • {daysLeftText(completion, project.status)}
                </p>
              )}
            </div>
          </section>
          )}

          <section className="project-mobile__stats" aria-label="Site summary" aria-busy={stockSection.loading || issueSection.loading || attendanceSection.loading}>
            <div className="project-mobile__card project-mobile__stat project-mobile__stat--danger">
              <span className="project-mobile__stat-label"><WarningAmberRoundedIcon aria-hidden="true" />Stock Alerts</span>
              {stockSection.loading ? <Skeleton width="70%" /> : stockSection.error ? <span className="project-mobile__stat-sub">Unavailable</span> : (
                <>
                  <strong>{stock.summary.lowStockCount} Low</strong>
                  <span className="project-mobile__stat-sub">
                    {stock.summary.lowStockNames.length ? stock.summary.lowStockNames.join(" & ") : "All stocked"}
                  </span>
                </>
              )}
            </div>
            <div className="project-mobile__card project-mobile__stat project-mobile__stat--warning">
              <span className="project-mobile__stat-label"><ErrorOutlineRoundedIcon aria-hidden="true" />Active Issues</span>
              {issueSection.loading ? <Skeleton width="70%" /> : issueSection.error ? <span className="project-mobile__stat-sub">Unavailable</span> : (
                <>
                  <strong>{issues.summary.total} Open</strong>
                  <span className="project-mobile__stat-sub">
                    {issues.summary.open} Open, {issues.summary.inProgress} In Progress
                  </span>
                </>
              )}
            </div>
            <div className="project-mobile__card project-mobile__stat project-mobile__stat--muted">
              <span className="project-mobile__stat-label"><Groups2OutlinedIcon aria-hidden="true" />Attendance</span>
              {attendanceSection.loading ? <Skeleton width="70%" /> : attendanceSection.error ? <span className="project-mobile__stat-sub">Unavailable</span> : (
                <>
                  <strong>{attendance.labourOnSite} On Site</strong>
                  <span className="project-mobile__stat-sub">{attendanceText(attendance)}</span>
                </>
              )}
            </div>
          </section>
      </div>

          <section className="project-mobile__card project-mobile__section project-mobile__tasks" aria-labelledby="project-mobile-tasks" aria-busy={taskSection.loading}>
            <div className="project-mobile__section-heading">
              <h2 id="project-mobile-tasks">Task Progress</h2>
              <button type="button" className="project-mobile__link" onClick={() => onOpenTab("Task")}>
                View All Tasks <span aria-hidden="true">→</span>
              </button>
            </div>
            {taskSection.loading ? (
              <div className="project-mobile__rows">{[0, 1, 2].map((item) => <Skeleton key={item} width="100%" />)}</div>
            ) : taskSection.error ? (
              <SectionError message={taskSection.error} onRetry={taskSection.retry} />
            ) : !taskProgress.items.length ? (
              <p className="project-mobile__empty">No tasks yet.</p>
            ) : (
              <>
                <ul className="project-mobile__rows">
                  {taskProgress.items.map((task) => {
                    const chip = TASK_CHIPS[task.status] || TASK_CHIPS.Pending;
                    const tone = task.status === "Completed" ? "done" : task.status === "In Progress" ? "active" : "idle";
                    return (
                      <li key={task._id} className="project-mobile__task">
                        <div className="project-mobile__task-top">
                          <span className="project-mobile__task-title">{task.title}</span>
                          <strong>{task.progressPercent}%</strong>
                        </div>
                        <div className="project-mobile__task-bottom">
                          <span
                            className={`project-mobile__bar project-mobile__bar--${tone}`}
                            role="progressbar"
                            aria-label={`${task.title} progress`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={task.progressPercent}
                          >
                            <span style={{ width: `${task.progressPercent}%` }} />
                          </span>
                          <StatusChips variant="compact" {...chip} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="project-mobile__footer">
                  {taskProgress.summary.completed} Completed • {taskProgress.summary.inProgress} In Progress • {taskProgress.summary.delayed} Delayed
                </p>
              </>
            )}
          </section>

          <section className="project-mobile__card project-mobile__section project-mobile__stock-alerts" aria-labelledby="project-mobile-stock" aria-busy={stockSection.loading}>
            <div className="project-mobile__section-heading">
              <h2 id="project-mobile-stock">Material Stock Alerts</h2>
              {stock && stock.summary.lowStockCount > 0 && (
                <span className="project-mobile__badge">
                  <WarningAmberRoundedIcon aria-hidden="true" />{stock.summary.lowStockCount} Low Stock
                </span>
              )}
            </div>
            {stockSection.loading ? (
              <div className="project-mobile__rows">{[0, 1, 2].map((item) => <Skeleton key={item} width="100%" />)}</div>
            ) : stockSection.error ? (
              <SectionError message={stockSection.error} onRetry={stockSection.retry} />
            ) : !stock.items.length ? (
              <p className="project-mobile__empty">No materials at this site yet.</p>
            ) : (
              <ul className="project-mobile__rows">
                {stock.items.map((item) => {
                  const state = item.isOutOfStock ? "out" : item.alertState;
                  const chip = STOCK_CHIPS[state];
                  const reference = item.estimatedQuantity ?? item.minStockLevel;
                  const fill = reference > 0 ? percentOf(item.availableQuantity, reference) : 100;
                  // The dashed line marks the minimum stock level against the estimated quantity.
                  const marker = item.estimatedQuantity > 0 && item.minStockLevel != null ? percentOf(item.minStockLevel, item.estimatedQuantity) : null;
                  return (
                    <li key={item._id} className={`project-mobile__stock project-mobile__stock--${state}`}>
                      <span className="project-mobile__stock-name">
                        <span className="project-mobile__dot" aria-hidden="true" />
                        <Tooltip title={item.name} truncate>{item.name}</Tooltip>
                      </span>
                      <span className="project-mobile__stock-qty">
                        <strong>{item.availableQuantity}{reference != null ? ` / ${reference}` : ""} {item.unit}</strong>
                        <small>{chip.label}</small>
                      </span>
                      <span className="project-mobile__bar project-mobile__stock-bar" aria-hidden="true">
                        <span style={{ width: `${fill}%` }} />
                        {marker != null && <i className="project-mobile__stock-marker" style={{ insetInlineStart: `${marker}%` }} />}
                      </span>
                      <StatusChips variant="compact" {...chip} />
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="project-mobile__section-footer">
              <button type="button" className="project-mobile__link" onClick={() => onOpenTab("Material")}>
                Reorder Materials <span aria-hidden="true">→</span>
              </button>
            </div>
          </section>

          <section className="project-mobile__card project-mobile__section project-mobile__issues" aria-labelledby="project-mobile-issues" aria-busy={issueSection.loading}>
            <div className="project-mobile__section-heading">
              <h2 id="project-mobile-issues">Active Site Issues</h2>
              {/* Issues belong to a task, so they are logged from the Task tab. */}
              <Button
                icon="plus-math"
                variant="contained"
                size="compact"
                className="project-mobile__issue-action"
                onClick={() => onOpenTab("Task")}
              >
                Log New Issue
              </Button>
            </div>
            {issueSection.loading ? (
              <div className="project-mobile__rows">{[0, 1].map((item) => <Skeleton key={item} width="100%" />)}</div>
            ) : issueSection.error ? (
              <SectionError message={issueSection.error} onRetry={issueSection.retry} />
            ) : !issues.items.length ? (
              <p className="project-mobile__empty">No open issues.</p>
            ) : (
              <ul className="project-mobile__rows">
                {issues.items.map((issue) => (
                  <li key={issue._id} className={`project-mobile__issue${issue.isOverdue ? " project-mobile__issue--overdue" : ""}`}>
                    <span className="project-mobile__dot" aria-hidden="true" />
                    <span className="project-mobile__issue-body">
                      <span>{issue.title}</span>
                      <small>
                        {relativeTime(issue.createdAt)}
                        {issue.assignedTo?.name ? ` • Assigned: ${issue.assignedTo.name}` : ""}
                      </small>
                    </span>
                    <StatusChips
                      variant="compact"
                      tone={issue.isOverdue ? "red" : issue.status === "Open" ? "orange" : "blue"}
                      label={issue.isOverdue ? "Overdue" : issue.status}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

      <RecentReport section={reportSection} onViewAll={() => onOpenTab("Report")} onOpenReport={onOpenReport} />

          {membersCard}
    </div>
  );
}
