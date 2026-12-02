const cron = require("node-cron");
const Task = require("../models/Task");
const Project = require("../models/project");
const User = require("../models/user");
const Organization = require("../models/Organization");
const { emitToRooms } = require("../utils/socketRooms");
const { sendToUsers } = require("../services/notification.service");

const DEFAULT_SCHEDULE = "*/15 * * * *";
// Upper bound on tasks claimed per organization per run; the rest are picked up next run.
const BATCH_LIMIT = 200;

// Candidate filter. organizationId first so the
// { organizationId, endDate, status } index is used.
// `$lt: now` never matches a null endDate.
const buildOverdueQuery = (organizationId, now) => ({
    organizationId,
    endDate: { $lt: now },
    status: { $ne: "Completed" },
    overdueNotifiedAt: null
});

// Atomic claim: only one instance (e.g. under PM2 cluster) can flip
// overdueNotifiedAt from null, so each task alerts once.
const claimOverdueTask = (taskId, organizationId, now) =>
    Task.findOneAndUpdate(
        { _id: taskId, ...buildOverdueQuery(organizationId, now) },
        { $set: { overdueNotifiedAt: now } },
        { new: true }
    ).lean();

// The flag is cleared only when the deadline moves later (or is removed).
const shouldResetOverdueFlag = (previousEndDate, nextEndDate) => {
    if (nextEndDate === undefined) return false;
    if (nextEndDate === null || nextEndDate === "") return true;
    if (!previousEndDate) return true;

    const next = new Date(nextEndDate);
    return !Number.isNaN(next.getTime()) && next > new Date(previousEndDate);
};

// Founders and Site Engineers open projects under different route prefixes.
const taskUrlForRole = (role, projectId, taskId) => {
    const base = role === "Founder"
        ? `/founder/project/${projectId}`
        : `/site-engineer/projects/${projectId}`;
    return `${base}?taskId=${taskId}`;
};

const notifyOverdueTask = async (io, task, organization) => {
    const project = await Project.findOne({
        _id: task.projectId,
        organizationId: organization._id
    }).select("contractor").lean();

    const founderId = project?.contractor || organization.ownerId;
    const candidateIds = [founderId, ...(task.assignees || [])]
        .filter(Boolean)
        .map(String);

    // Tenant isolation: only active users in the task's own organization.
    const recipients = await User.find({
        _id: { $in: [...new Set(candidateIds)] },
        organizationId: organization._id,
        status: "active"
    }).select("_id role fcmToken").lean();

    if (!recipients.length) return;

    const taskId = String(task._id);
    const projectId = String(task.projectId);

    try {
        emitToRooms(io, "task:overdue", {
            taskId,
            taskNumber: task.taskNumber,
            title: task.title,
            projectId,
            endDate: task.endDate,
            organizationId: String(organization._id)
        }, {
            userIds: recipients.map(user => user._id)
        });
    } catch (error) {
        console.error(`Overdue socket emit failed for task ${taskId}:`, error);
    }

    // Group tokens by role-specific URL so a click opens the right page.
    const tokensByUrl = new Map();
    recipients
        .filter(user => user.fcmToken)
        .forEach(user => {
            const url = taskUrlForRole(user.role, projectId, taskId);
            if (!tokensByUrl.has(url)) tokensByUrl.set(url, []);
            tokensByUrl.get(url).push(user.fcmToken);
        });

    const results = await Promise.allSettled(
        [...tokensByUrl].map(([url, tokens]) =>
            sendToUsers({
                tokens,
                title: "Task overdue",
                body: `${task.taskNumber} · ${task.title} has passed its end date.`,
                data: {
                    type: "task_overdue",
                    taskId,
                    projectId,
                    url
                }
            })
        )
    );

    results
        .filter(result => result.status === "rejected")
        .forEach(result => console.error(`Overdue FCM failed for task ${taskId}:`, result.reason));
};

const runOverdueTaskCheck = async (io, now = new Date()) => {
    const organizations = await Organization.find({ status: "active" })
        .select("_id ownerId")
        .lean();

    let notified = 0;

    for (const organization of organizations) {
        let candidates = [];
        try {
            candidates = await Task.find(buildOverdueQuery(organization._id, now))
                .select("_id")
                .limit(BATCH_LIMIT)
                .lean();
        } catch (error) {
            console.error(`Overdue query failed for organization ${organization._id}:`, error);
            continue;
        }

        for (const candidate of candidates) {
            try {
                const task = await claimOverdueTask(candidate._id, organization._id, now);
                if (!task) continue; // claimed elsewhere, completed, or rescheduled

                await notifyOverdueTask(io, task, organization);
                notified += 1;
            } catch (error) {
                console.error(`Overdue notification failed for task ${candidate._id}:`, error);
            }
        }
    }

    return notified;
};

const startOverdueTaskJob = (io) => {
    const configured = process.env.OVERDUE_TASK_CRON;
    const schedule = configured && cron.validate(configured) ? configured : DEFAULT_SCHEDULE;

    if (configured && schedule !== configured) {
        console.error(`Invalid OVERDUE_TASK_CRON "${configured}"; using ${DEFAULT_SCHEDULE}.`);
    }

    let running = false;

    return cron.schedule(schedule, async () => {
        if (running) return;
        running = true;
        try {
            const count = await runOverdueTaskCheck(io);
            if (count) console.log(`Overdue task job: notified ${count} task(s).`);
        } catch (error) {
            console.error("Overdue task job failed:", error);
        } finally {
            running = false;
        }
    });
};

module.exports = {
    buildOverdueQuery,
    claimOverdueTask,
    shouldResetOverdueFlag,
    taskUrlForRole,
    runOverdueTaskCheck,
    startOverdueTaskJob
};
