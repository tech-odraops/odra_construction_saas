const crypto = require("crypto");
const admin = require("../utils/firebase");
const User = require("../models/user");
const { userRoom } = require("../utils/socketRooms");
const { saveInboxNotifications } = require("./notificationInbox.service");

const buildDataPayload = (data = {}) => {
    return Object.keys(data).reduce((acc, key) => {
        acc[key] = String(data[key]);
        return acc;
    }, {});
};

// Pushes are sent data-only. When a message carries a "notification" block,
// the Firebase service worker SDK shows its own notification AND calls
// onBackgroundMessage, which shows a second one (duplicate pushes). Its own
// notification also ignores clicks when there is no absolute HTTPS link.
// Data-only messages leave display and click handling to
// public/firebase-messaging-sw.js, which uses data.url for the click.
const buildMessage = ({ title, body, data = {} }) => ({
    data: buildDataPayload({
        ...data,
        title: title || "ODRAOPS",
        body: body || ""
    }),
    webpush: {
        headers: { Urgency: "high" }
    }
});

// Role-aware project page link. Optional query, e.g. { tab: "Material" }.
const projectUrlForRole = (role, projectId, query = {}) => {
    const base = role === "Site Engineer"
        ? `/site-engineer/projects/${projectId}`
        : `/founder/project/${projectId}`;
    const search = new URLSearchParams(
        Object.entries(query).filter(([, value]) => value !== undefined && value !== null && value !== "")
    ).toString();
    return search ? `${base}?${search}` : base;
};

/*Send notification to a single user*/
const sendToUser = async ({
    token,
    title,
    body,
    data = {}
}) => {

    if (!token) return;
    try {
        const message = {
            token,
            ...buildMessage({ title, body, data })
        };
        return await admin.messaging().send(message);
    } catch (err) {
        console.error("FCM sendToUser Error:", err.code);
        if (
            err.code === "messaging/registration-token-not-registered" ||
            err.code === "messaging/invalid-registration-token"
        ) {
            console.log("Removing invalid FCM Token...");
            await User.updateOne(
                { fcmToken: token },
                {
                    $set: {
                        fcmToken: null
                    }
                }
            );

        }

    }
};

/*Send notification to multiple users*/
const sendToUsers = async ({
    tokens = [],
    title,
    body,
    data = {}
}) => {

    try {
        const validTokens = tokens.filter(Boolean);
        if (!validTokens.length) return;
        const message = {
            ...buildMessage({ title, body, data }),
            tokens: validTokens
        };
        const response = await admin.messaging().sendEachForMulticast(message);
        const invalidTokens = [];
        response.responses.forEach((resp, index) => {

            if (!resp.success) {
                const code = resp.error?.code;
                if (
                    code === "messaging/registration-token-not-registered" ||
                    code === "messaging/invalid-registration-token"
                ) {
                    invalidTokens.push(validTokens[index]);
                }
            }

        });

        if (invalidTokens.length) {
            await User.updateMany(
                {
                    fcmToken: {
                        $in: invalidTokens
                    }
                },
                {
                    $set: {
                        fcmToken: null
                    }
                }
            );

        }
        return response;
        
    } catch (err) {
        console.error("FCM sendToUsers Error:", err);
    }

};

/*Broadcast notification using Topic*/
const sendToTopic = async ({
    topic,
    title,
    body,
    data = {}
}) => {
    try {
        const message = {
            topic,
            ...buildMessage({ title, body, data })
        };
        return await admin.messaging().send(message);
    } catch (err) {
        console.error("FCM sendToTopic Error:", err);
    }

};

/*
 * Push (FCM) + in-app toast + notification center entry for one action.
 * - Recipients are re-checked here: active users of the actor's organization only.
 * - The actor never gets their own notification.
 * - The socket event "notification:new" shows the in-app toast. The same
 *   notificationId rides on the push, so an open app shows only one toast.
 * - url is a string or (role) => string, for role-specific pages.
 * Never throws: a failed notification must not fail the action.
 */
const notifyUsers = async ({
    io,
    organizationId,
    userIds = [],
    excludeUserId,
    type,
    title,
    body,
    url,
    data = {}
}) => {
    try {
        if (!organizationId) return;
        const exclude = excludeUserId ? String(excludeUserId) : null;
        const ids = [...new Set(
            userIds
                .map(id => (id && typeof id === "object" && id._id ? id._id : id))
                .filter(Boolean)
                .map(String)
        )].filter(id => id !== exclude);
        if (!ids.length) return;

        const recipients = await User.find({
            _id: { $in: ids },
            organizationId,
            status: "active"
        }).select("_id role fcmToken").lean();
        if (!recipients.length) return;

        const notificationId = crypto.randomUUID();
        const urlFor = role => (typeof url === "function" ? url(role) : url) || "";

        // Notification center entry for each recipient (kept even without a push token).
        await saveInboxNotifications({
            io,
            organizationId,
            entries: recipients.map(user => ({ userId: user._id, url: urlFor(user.role) })),
            type,
            title,
            body,
            projectId: data.projectId
        });
        const tokensByUrl = new Map();

        recipients.forEach(user => {
            const target = urlFor(user.role);
            if (io) {
                io.to(userRoom(user._id)).emit("notification:new", {
                    notificationId,
                    type,
                    title,
                    body,
                    url: target
                });
            }
            if (user.fcmToken) {
                if (!tokensByUrl.has(target)) tokensByUrl.set(target, []);
                tokensByUrl.get(target).push(user.fcmToken);
            }
        });

        await Promise.allSettled(
            [...tokensByUrl].map(([target, tokens]) =>
                sendToUsers({
                    tokens,
                    title,
                    body,
                    data: { ...data, type, notificationId, url: target }
                })
            )
        );
    } catch (error) {
        console.error(`Notification "${type}" failed:`, error.message);
    }
};

module.exports = {
    notifyUsers,
    sendToUser,
    sendToUsers,
    sendToTopic,
    projectUrlForRole
};