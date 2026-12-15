const admin = require("../utils/firebase");
const User = require("../models/user");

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

module.exports = {
    sendToUser,
    sendToUsers,
    sendToTopic,
    projectUrlForRole
};