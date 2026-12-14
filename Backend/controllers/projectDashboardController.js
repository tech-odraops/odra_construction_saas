const mongoose = require("mongoose");
const Project = require("../models/project");
const Task = require("../models/Task");
const TaskIssue = require("../models/TaskIssue");
const InventoryItem = require("../models/inventoryItem");
const { getProjectLocation } = require("../utils/inventoryWorkflow");
const { stockAlertState } = require("../utils/inventoryWorkflowRules");

const DEFAULT_LIST_LIMIT = 5;
const MAX_LIST_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const UNRESOLVED_ISSUE_STATUSES = ["Open", "In Progress"];

// Founder must own the project; a Site Engineer must be assigned to it.
const canViewProject = (project, user) => {
    const userId = String(user?.User_id || "");
    if (!userId) return false;
    if (user.role === "Founder") return String(project.contractor) === userId;
    if (user.role === "Site Engineer") {
        return (project.siteEngineers || []).some((id) => String(id) === userId);
    }
    return false;
};

// Same rule as the task list: completed tasks are 100%, others use reported quantity.
const taskProgressPercent = (task) => {
    if (task.status === "Completed") return 100;
    if (!(task.totalQuantity > 0)) return 0;
    return Math.min(100, Math.round(((task.progressQuantity || 0) / task.totalQuantity) * 100));
};

// Same rule as the overdue job: past endDate and not completed.
const isTaskDelayed = (task, now) =>
    Boolean(task.endDate) && new Date(task.endDate) < now && task.status !== "Completed";

// Whole calendar days (UTC) from today to the end date; negative once overdue.
const daysUntil = (date, now) => {
    if (!date) return null;
    const startOfDay = (value) => {
        const d = new Date(value);
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    };
    return Math.round((startOfDay(date) - startOfDay(now)) / DAY_MS);
};

const buildTaskSections = (tasks, limit, now) => {
    const summary = { total: tasks.length, completed: 0, inProgress: 0, pending: 0, delayed: 0 };
    let percentTotal = 0;

    const rows = tasks.map((task) => {
        const progressPercent = taskProgressPercent(task);
        const delayed = isTaskDelayed(task, now);
        percentTotal += progressPercent;
        if (task.status === "Completed") summary.completed += 1;
        else if (task.status === "In Progress") summary.inProgress += 1;
        else summary.pending += 1;
        if (delayed) summary.delayed += 1;

        return {
            _id: task._id,
            taskNumber: task.taskNumber,
            title: task.title,
            status: task.status,
            progressPercent,
            isDelayed: delayed,
            progressQuantity: task.progressQuantity || 0,
            totalQuantity: task.totalQuantity ?? null,
            unit: task.progressUnitId
                ? { name: task.progressUnitId.name, abbreviation: task.progressUnitId.abbreviation }
                : null,
            startDate: task.startDate,
            endDate: task.endDate
        };
    });

    return {
        completionPercent: tasks.length ? Math.round(percentTotal / tasks.length) : 0,
        summary,
        items: rows.slice(0, limit)
    };
};

const buildStockSection = (rows, limit) => {
    const items = rows.map((row) => {
        const alertState = stockAlertState(row);
        return {
            _id: row._id,
            materialId: row.materialId?._id || row.materialId || null,
            name: row.materialId?.name || row.name || "",
            category: row.materialId?.category || "",
            unit: row.materialId?.unit || row.unit || "",
            availableQuantity: row.availableQuantity || 0,
            minStockLevel: row.minStockLevel ?? null,
            estimatedQuantity: row.estimatedQuantity ?? null,
            alertState,
            isLowStock: alertState === "below",
            isOutOfStock: (row.availableQuantity || 0) <= 0
        };
    });

    // Low stock first (emptiest relative to its alert level), then the rest by name.
    const fillRatio = (item) => item.availableQuantity / item.minStockLevel;
    items.sort((a, b) => {
        if (a.isLowStock !== b.isLowStock) return a.isLowStock ? -1 : 1;
        if (a.isLowStock) return fillRatio(a) - fillRatio(b);
        return a.name.localeCompare(b.name);
    });

    const lowStock = items.filter((item) => item.isLowStock);
    return {
        summary: {
            totalMaterials: items.length,
            lowStockCount: lowStock.length,
            outOfStockCount: items.filter((item) => item.isOutOfStock).length,
            lowStockNames: lowStock.slice(0, 3).map((item) => item.name)
        },
        items: items.slice(0, limit)
    };
};

const buildIssueSection = (issues, limit, now) => {
    const summary = { total: issues.length, open: 0, inProgress: 0, overdue: 0 };
    const items = issues.map((issue) => {
        const overdue = Boolean(issue.dueDate) && new Date(issue.dueDate) < now;
        if (issue.status === "Open") summary.open += 1;
        else summary.inProgress += 1;
        if (overdue) summary.overdue += 1;
        return {
            _id: issue._id,
            title: issue.title,
            status: issue.status,
            tags: issue.tags || [],
            dueDate: issue.dueDate,
            isOverdue: overdue,
            createdAt: issue.createdAt,
            assignedTo: issue.assignedTo ? { _id: issue.assignedTo._id, name: issue.assignedTo.name } : null,
            task: issue.taskId
                ? { _id: issue.taskId._id, title: issue.taskId.title, taskNumber: issue.taskId.taskNumber }
                : null
        };
    });
    return { summary, items: items.slice(0, limit) };
};

const fetchTasks = (project, organizationId) =>
    Task.find({ projectId: project._id, organizationId })
        .select("taskNumber title status progressQuantity totalQuantity progressUnitId startDate endDate createdAt")
        .populate("progressUnitId", "name abbreviation")
        .sort({ startDate: 1, createdAt: 1 })
        .lean();

const fetchActiveIssues = (project, organizationId) =>
    TaskIssue.find({
        projectId: project._id,
        organizationId,
        status: { $in: UNRESOLVED_ISSUE_STATUSES }
    })
        .select("title status tags dueDate createdAt assignedTo taskId")
        .populate("assignedTo", "name")
        .populate("taskId", "title taskNumber")
        .sort({ createdAt: -1 })
        .lean();

// Stock at the project's site location; none until that location exists.
const fetchSiteStock = async (project, organizationId) => {
    const location = await getProjectLocation(project);
    if (!location) return [];
    return InventoryItem.find({ organizationId, locationId: location._id })
        .select("materialId name unit availableQuantity minStockLevel estimatedQuantity")
        .populate("materialId", "name unit category")
        .lean();
};

const projectSummary = (project) => ({
    _id: project._id,
    title: project.title,
    status: project.status,
    startDate: project.startDate,
    endDate: project.endDate
});

const buildOverallCompletion = (project, taskSections, now) => {
    const daysLeft = daysUntil(project.endDate, now);
    return {
        completionPercent: taskSections.completionPercent,
        completedTasks: taskSections.summary.completed,
        totalTasks: taskSections.summary.total,
        daysLeft,
        isOverdue: project.status !== "Completed" && daysLeft !== null && daysLeft < 0
    };
};

// Validates the request and loads the project the caller may view. Sends the error response itself
// and returns null when the request cannot continue.
const loadDashboardContext = async (req, res) => {
    const { projectId } = req.params;
    const organizationId = req.user?.organizationId;
    if (!mongoose.isValidObjectId(projectId)) {
        res.status(400).json({ success: false, message: "Invalid project ID." });
        return null;
    }

    let limit = DEFAULT_LIST_LIMIT;
    if (req.query.limit !== undefined) {
        limit = Number(req.query.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) {
            res.status(400).json({
                success: false,
                message: `limit must be a whole number from 1 to ${MAX_LIST_LIMIT}.`
            });
            return null;
        }
    }

    const project = await Project.findOne({ _id: projectId, organizationId })
        .select("title status startDate endDate contractor siteEngineers organizationId")
        .lean();
    if (!project) {
        res.status(404).json({ success: false, message: "Project not found." });
        return null;
    }
    if (!canViewProject(project, req.user)) {
        res.status(403).json({ success: false, message: "You cannot access this project." });
        return null;
    }
    return { project, organizationId, limit, now: new Date() };
};

// Wraps a section handler with the shared validation, access check and error response.
const dashboardHandler = (label, build) => async (req, res) => {
    try {
        const context = await loadDashboardContext(req, res);
        if (!context) return undefined;
        const body = await build(context);
        return res.status(200).json({
            success: true,
            project: projectSummary(context.project),
            ...body,
            generatedAt: context.now
        });
    } catch (error) {
        console.error(`Get project dashboard ${label} error:`, error);
        return res.status(500).json({ success: false, message: `Could not load the project ${label}.` });
    }
};

// GET /projects/:projectId/dashboard: every card in one response.
exports.getProjectDashboard = dashboardHandler("dashboard", async ({ project, organizationId, limit, now }) => {
    const [tasks, issues, stockRows] = await Promise.all([
        fetchTasks(project, organizationId),
        fetchActiveIssues(project, organizationId),
        fetchSiteStock(project, organizationId)
    ]);
    const taskSections = buildTaskSections(tasks, limit, now);
    return {
        overallCompletion: buildOverallCompletion(project, taskSections, now),
        taskProgress: { summary: taskSections.summary, items: taskSections.items },
        stockAlerts: buildStockSection(stockRows, limit),
        activeIssues: buildIssueSection(issues, limit, now)
    };
});

// GET /projects/:projectId/dashboard/overall-completion
exports.getOverallCompletion = dashboardHandler("overall completion", async ({ project, organizationId, limit, now }) => {
    const taskSections = buildTaskSections(await fetchTasks(project, organizationId), limit, now);
    return { overallCompletion: buildOverallCompletion(project, taskSections, now) };
});

// GET /projects/:projectId/dashboard/task-progress
exports.getTaskProgress = dashboardHandler("task progress", async ({ project, organizationId, limit, now }) => {
    const taskSections = buildTaskSections(await fetchTasks(project, organizationId), limit, now);
    return { taskProgress: { summary: taskSections.summary, items: taskSections.items } };
});

// GET /projects/:projectId/dashboard/stock-alerts
exports.getStockAlerts = dashboardHandler("stock alerts", async ({ project, organizationId, limit }) => ({
    stockAlerts: buildStockSection(await fetchSiteStock(project, organizationId), limit)
}));

// GET /projects/:projectId/dashboard/active-issues
exports.getActiveIssues = dashboardHandler("active issues", async ({ project, organizationId, limit, now }) => ({
    activeIssues: buildIssueSection(await fetchActiveIssues(project, organizationId), limit, now)
}));
