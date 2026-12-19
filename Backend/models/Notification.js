const mongoose = require("mongoose");
const { Schema } = mongoose;

// One in-app notification for one recipient (the bell's notification center).
// Entries are deleted automatically after NOTIFICATION_TTL_DAYS.
const NOTIFICATION_TTL_DAYS = 90;

const notificationSchema = new Schema(
    {
        organizationId: {
            type: Schema.Types.ObjectId,
            ref: "Organization",
            required: true
        },
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        type: {
            type: String,
            required: true,
            trim: true
        },
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200
        },
        body: {
            type: String,
            default: "",
            trim: true,
            maxlength: 500
        },
        // In-app path to open on click, e.g. /founder/project/<id>?taskId=<id>.
        url: {
            type: String,
            default: ""
        },
        projectId: {
            type: Schema.Types.ObjectId,
            ref: "Project",
            default: null
        },
        readAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

notificationSchema.index({ userId: 1, organizationId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, organizationId: 1, readAt: 1 });
notificationSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: NOTIFICATION_TTL_DAYS * 24 * 60 * 60 }
);

module.exports = mongoose.model("Notification", notificationSchema);
module.exports.NOTIFICATION_TTL_DAYS = NOTIFICATION_TTL_DAYS;
