const cron = require("node-cron");
const Organization = require("../models/Organization");
const InventoryPurchaseOrder = require("../models/InventoryPurchaseOrder");
const InventoryLocation = require("../models/InventoryLocation");
const { notifyUsers, projectUrlForRole } = require("../services/notification.service");

// Every day at 09:00 India time.
const DEFAULT_SCHEDULE = "0 9 * * *";
const TIME_ZONE = "Asia/Kolkata";
const REMINDER_DAYS_BEFORE = 3;
const BATCH_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
// Draft POs aren't placed yet and cancelled ones are never paid.
const REMINDED_STATUSES = ["open", "closed"];

// Payment dates are stored as midnight UTC of the chosen day.
const todayInIndia = (now) => {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
    return new Date(`${day}T00:00:00.000Z`);
};

// POs paid within the next REMINDER_DAYS_BEFORE days (today included)
// that haven't had a reminder for their current date.
const buildReminderQuery = (organizationId, now) => {
    const today = todayInIndia(now);
    return {
        organizationId,
        status: { $in: REMINDED_STATUSES },
        expectedPaymentDate: {
            $gte: today,
            $lte: new Date(today.getTime() + REMINDER_DAYS_BEFORE * DAY_MS)
        },
        paymentReminderSentAt: null
    };
};

const formatDay = (date) => new Intl.DateTimeFormat("en-IN", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "UTC"
}).format(date);

const runPaymentReminderCheck = async (io, now = new Date()) => {
    const organizations = await Organization.find({ status: "active" }).select("_id ownerId").lean();
    let reminded = 0;

    for (const organization of organizations) {
        let candidates = [];
        try {
            candidates = await InventoryPurchaseOrder.find(buildReminderQuery(organization._id, now))
                .select("_id")
                .limit(BATCH_LIMIT)
                .lean();
        } catch (error) {
            console.error(`Payment reminder query failed for organization ${organization._id}:`, error);
            continue;
        }

        for (const candidate of candidates) {
            try {
                // Atomic claim so each date is reminded once, even with several servers.
                const order = await InventoryPurchaseOrder.findOneAndUpdate(
                    { _id: candidate._id, ...buildReminderQuery(organization._id, now) },
                    { $set: { paymentReminderSentAt: now } },
                    { new: true }
                ).select("poNumber vendorSnapshot totalAmount expectedPaymentDate locationId").lean();
                if (!order) continue;

                const location = await InventoryLocation.findOne({
                    _id: order.locationId,
                    organizationId: organization._id
                }).select("projectId").lean();
                const projectId = location?.projectId ? String(location.projectId) : "";
                const amount = Number(order.totalAmount || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

                // Only the Founder is reminded.
                await notifyUsers({
                    io,
                    organizationId: organization._id,
                    userIds: [organization.ownerId],
                    type: "po_payment_due",
                    title: "Payment due soon",
                    body: `${order.poNumber}${order.vendorSnapshot?.name ? ` · ${order.vendorSnapshot.name}` : ""}: ₹${amount} is due on ${formatDay(order.expectedPaymentDate)}.`,
                    url: role => (projectId ? projectUrlForRole(role, projectId, { tab: "Material" }) : "/founder/material"),
                    data: { projectId, purchaseOrderId: String(order._id) }
                });
                reminded += 1;
            } catch (error) {
                console.error(`Payment reminder failed for purchase order ${candidate._id}:`, error);
            }
        }
    }

    return reminded;
};

const startPaymentReminderJob = (io) => {
    const configured = process.env.PAYMENT_REMINDER_CRON;
    const schedule = configured && cron.validate(configured) ? configured : DEFAULT_SCHEDULE;

    if (configured && schedule !== configured) {
        console.error(`Invalid PAYMENT_REMINDER_CRON "${configured}"; using ${DEFAULT_SCHEDULE}.`);
    }

    let running = false;

    return cron.schedule(schedule, async () => {
        if (running) return;
        running = true;
        try {
            const count = await runPaymentReminderCheck(io);
            if (count) console.log(`Payment reminder job: reminded ${count} purchase order(s).`);
        } catch (error) {
            console.error("Payment reminder job failed:", error);
        } finally {
            running = false;
        }
    }, { timezone: TIME_ZONE });
};

module.exports = {
    REMINDER_DAYS_BEFORE,
    buildReminderQuery,
    todayInIndia,
    runPaymentReminderCheck,
    startPaymentReminderJob
};
