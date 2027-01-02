import { formatShortDate } from "./formatShortDate";
import { formatMoney2, formatPaidDate } from "./labourFormat";

// Turns a saved report into plain sections (stats and tables), so the report
// page and its PDF always show the same content.

const TASK_TONES = { Completed: "green", "In Progress": "orange", Pending: "gray" };
const ISSUE_TONES = { Open: "red", "In Progress": "orange", Resolved: "green", Closed: "green" };
const MOVEMENT_LABELS = {
  opening: "Opening stock",
  manual_add: "Added",
  grn_in: "Received (GRN)",
  transfer_in: "Transferred in",
  issue_in: "Issued to member",
  issue_return: "Returned by member",
  used: "Used",
  transfer_out: "Transferred out",
  issued: "Issued to member",
  return_to_project: "Returned to project",
  return_to_vendor: "Returned to vendor",
};

export const REPORT_TYPE_LABELS = { detailed: "Detailed", summary: "Summary" };

export const reportPeriodLabel = ({ from, to }) =>
  (from === to ? formatPaidDate(from) : `${formatPaidDate(from)} – ${formatPaidDate(to)}`);

const number = (value) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(value) || 0);
const withUnit = (value, unit) => [number(value), unit].filter(Boolean).join(" ");
const unitName = (unit) => unit?.abbreviation || unit?.name || "";
const taskName = (task) => (task ? [task.taskNumber, task.title].filter(Boolean).join(" · ") : "-");

const taskSection = ({ summary, items }) => ({
  id: "taskUpdate",
  title: "Task Update",
  stats: [
    ["Overall progress", `${number(summary.completionPercent)}%`],
    ["Completed", number(summary.completed)],
    ["In progress", number(summary.inProgress)],
    ["Pending", number(summary.pending)],
    ["Delayed", number(summary.delayed)],
  ],
  empty: "No tasks up to this date.",
  tables: [{
    columns: ["Task", "Status", "Done in period", "Total done", "Progress", "End date"],
    rows: items.map((task) => [
      taskName(task),
      { text: task.isDelayed ? `${task.status}, delayed` : task.status, tone: task.isDelayed ? "red" : TASK_TONES[task.status] },
      withUnit(task.doneInPeriod, unitName(task.unit)),
      task.totalQuantity ? `${number(task.progressQuantity)} of ${withUnit(task.totalQuantity, unitName(task.unit))}` : "-",
      `${number(task.progressPercent)}%`,
      formatShortDate(task.endDate),
    ]),
  }],
});

const issueSection = ({ note, summary, items }) => ({
  id: "issues",
  title: "Issues",
  note,
  stats: [
    ["Raised", number(summary.raised)],
    ["Resolved", number(summary.resolved)],
    ["Still open", number(summary.open)],
    ["Overdue", number(summary.overdue)],
  ],
  empty: "No task issues in this period.",
  tables: [{
    columns: ["Issue", "Task", "Status", "Assigned to", "Raised", "Due"],
    rows: items.map((issue) => [
      { text: issue.title, sub: issue.description || "" },
      taskName(issue.task),
      { text: issue.isOverdue ? `${issue.status}, overdue` : issue.status, tone: issue.isOverdue ? "red" : ISSUE_TONES[issue.status] },
      issue.assignedTo?.name || "-",
      formatShortDate(issue.createdAt),
      formatShortDate(issue.dueDate),
    ]),
  }],
});

const workSection = ({ note, summary, days }) => ({
  id: "workDown",
  title: "Work Down",
  note,
  stats: [
    ["Progress updates", number(summary.updates)],
    ["Tasks worked on", number(summary.tasksWorkedOn)],
    ["No-progress updates", number(summary.noProgressUpdates)],
  ],
  empty: "No progress updates in this period.",
  tables: days ? [{
    columns: ["Date", "Task", "Work done", "Details", "Updated by"],
    rows: days.flatMap((day) => day.items.map((entry) => [
      formatPaidDate(day.date),
      taskName(entry.task),
      entry.noProgress ? "No progress" : withUnit(entry.completedQuantity, entry.unit),
      entry.description || "-",
      entry.updatedBy?.name || "-",
    ])),
  }] : [],
});

const inventorySection = ({ summary, items, days }) => ({
  id: "inventory",
  title: "Inventory",
  stats: [
    ["Materials", number(summary.materials)],
    ["Low stock", number(summary.lowStock)],
    ["Value added", formatMoney2(summary.addedValue)],
    ["Value used", formatMoney2(summary.usedValue)],
  ],
  empty: "No stock at the site in this period.",
  tables: [
    {
      columns: ["Material", "Opening", "Added", "Used", "Transferred", "Issued", "Closing"],
      rows: items.map((item) => [
        { text: item.name, sub: item.isLowStock ? "Low stock" : "" },
        withUnit(item.opening, item.unit),
        number(item.added),
        number(item.used),
        number(item.transferred),
        number(item.issued),
        withUnit(item.closing, item.unit),
      ]),
    },
    ...(days?.length ? [{
      title: "Stock movements",
      columns: ["Date", "Material", "Movement", "Quantity", "Note", "By"],
      rows: days.flatMap((day) => day.items.map((entry) => [
        formatPaidDate(day.date),
        entry.material || "-",
        MOVEMENT_LABELS[entry.type] || entry.type,
        `${entry.direction === "in" ? "+" : "-"}${withUnit(entry.quantity, entry.unit)}`,
        entry.comment || "-",
        entry.createdBy?.name || "-",
      ])),
    }] : []),
  ],
});

const photoSection = ({ total, items }) => ({
  id: "photos",
  title: "Photos",
  stats: [],
  tables: [],
  photos: items,
  photoTotal: total,
  empty: "No photos in this period.",
});

const BUILDERS = {
  taskUpdate: taskSection,
  photos: photoSection,
  issues: issueSection,
  workDown: workSection,
  inventory: inventorySection,
};

// Sections in the order of the form; parts left out of the report are skipped.
export const reportSections = (report) =>
  Object.entries(BUILDERS)
    .filter(([part]) => report.data?.[part])
    .map(([part, build]) => build(report.data[part]));

export const hasRecords = (section) =>
  Boolean(section.photos?.length || section.tables.some((table) => table.rows.length));
