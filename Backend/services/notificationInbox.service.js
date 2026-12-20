const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const { userRoom } = require("../utils/socketRooms");

const TITLE_MAX = 200;
const BODY_MAX = 500;

const clip = (value, max) => {
    const text = String(value || "").trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

// Only same-site paths are stored, so a click can never leave the app.
const safePath = url => (typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "");

const toClient = doc => ({
    _id: String(doc._id),
    type: doc.type,
    title: doc.title,
    body: doc.body,
    url: doc.url,
    projectId: doc.projectId ? String(doc.projectId) : null,
    readAt: doc.readAt || null,
    createdAt: doc.createdAt
});

/*
 * Saves one notification-center entry per recipient and pushes it live to the
 * recipient's socket room ("inbox:new").
 * - entries: [{ userId, url }]. Callers pass recipients they already checked
 *   are active users of organizationId.
 * Never throws: a failed save must not fail the action.
 */
const saveInboxNotifications = async ({
    io,
    organizationId,
    entries = [],
    type,
    title,
    body,
    projectId
}) => {
    try {
        if (!organizationId || !type || !title) return [];
        const seen = new Set();
        const docs = entries
            .filter(entry => entry && entry.userId && mongoose.isValidObjectId(String(entry.userId)))
            .filter(entry => {
                const id = String(entry.userId);
                if (seen.has(id)) return false;
                seen.add(id);
                return true;
            })
            .map(entry => ({
                organizationId,
                userId: entry.userId,
                type,
                title: clip(title, TITLE_MAX),
                body: clip(body, BODY_MAX),
                url: safePath(entry.url),
                projectId: projectId && mongoose.isValidObjectId(String(projectId)) ? projectId : null
            }));
        if (!docs.length) return [];

        const saved = await Notification.insertMany(docs, { ordered: false });
        if (io) {
            saved.forEach(doc => {
                io.to(userRoom(doc.userId)).emit("inbox:new", toClient(doc));
            });
        }
        return saved;
    } catch (error) {
        console.error(`Saving "${type}" notifications failed:`, error.message);
        return [];
    }
};

module.exports = {
    saveInboxNotifications,
    toClient
};
