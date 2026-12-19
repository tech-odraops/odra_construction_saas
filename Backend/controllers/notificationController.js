const User = require("../models/user");

exports.saveFCMToken = async (req, res) => {
    try {
        const { fcmToken } = req.body;
        if (!fcmToken) {
            return res.status(400).json({
                success: false,
                message: "FCM token is required"
            });
        }
        // One browser has one token. If another account signed in on this
        // browser before, drop the token from it so pushes are not delivered
        // twice to this device, or to the wrong person.
        await User.updateMany(
            { fcmToken, _id: { $ne: req.user.User_id } },
            { $set: { fcmToken: null } }
        );
        await User.findByIdAndUpdate(
            req.user.User_id,
            {
                fcmToken
            }
        );
        return res.status(200).json({
            success: true,
            message: "FCM Token Saved Successfully"
        });

    } catch (err) {
        console.error("Save FCM Token Error:", err);
        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });

    }
};

// ---- Notification center (bell) ----
// Every query is scoped to the signed-in user AND their organization from the
// verified auth cookie; nothing from the request picks whose entries are read.

const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const { toClient } = require("../services/notificationInbox.service");

const PAGE_DEFAULT = 20;
const PAGE_MAX = 50;

const ownerFilter = req => ({
    userId: req.user.User_id,
    organizationId: req.user.organizationId
});

const requireOrgUser = (req, res) => {
    if (req.user?.User_id && req.user?.organizationId) return true;
    res.status(403).json({ success: false, message: "Notifications are not available for this account" });
    return false;
};

// GET /notification?limit=20&before=<ISO date>
exports.listNotifications = async (req, res) => {
    try {
        if (!requireOrgUser(req, res)) return;
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || PAGE_DEFAULT, 1), PAGE_MAX);
        const filter = ownerFilter(req);

        if (req.query.before !== undefined) {
            const before = new Date(req.query.before);
            if (Number.isNaN(before.getTime())) {
                return res.status(400).json({ success: false, message: "before must be a valid date" });
            }
            filter.createdAt = { $lt: before };
        }

        const [rows, unreadCount] = await Promise.all([
            Notification.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean(),
            Notification.countDocuments({ ...ownerFilter(req), readAt: null })
        ]);

        return res.status(200).json({
            success: true,
            notifications: rows.slice(0, limit).map(toClient),
            hasMore: rows.length > limit,
            unreadCount
        });
    } catch (error) {
        console.error("List notifications error:", error.message);
        return res.status(500).json({ success: false, message: "Internal Server Error" });
    }
};

// PATCH /notification/:id/read
exports.markNotificationRead = async (req, res) => {
    try {
        if (!requireOrgUser(req, res)) return;
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid notification id" });
        }
        const filter = { _id: req.params.id, ...ownerFilter(req) };
        // Keep the first read time if it was already read.
        await Notification.updateOne({ ...filter, readAt: null }, { $set: { readAt: new Date() } });
        const notification = await Notification.findOne(filter).lean();
        if (!notification) {
            return res.status(404).json({ success: false, message: "Notification not found" });
        }
        const unreadCount = await Notification.countDocuments({ ...ownerFilter(req), readAt: null });
        return res.status(200).json({ success: true, notification: toClient(notification), unreadCount });
    } catch (error) {
        console.error("Mark notification read error:", error.message);
        return res.status(500).json({ success: false, message: "Internal Server Error" });
    }
};

// PATCH /notification/read-all
exports.markAllNotificationsRead = async (req, res) => {
    try {
        if (!requireOrgUser(req, res)) return;
        await Notification.updateMany(
            { ...ownerFilter(req), readAt: null },
            { $set: { readAt: new Date() } }
        );
        return res.status(200).json({ success: true, unreadCount: 0 });
    } catch (error) {
        console.error("Mark all notifications read error:", error.message);
        return res.status(500).json({ success: false, message: "Internal Server Error" });
    }
};
