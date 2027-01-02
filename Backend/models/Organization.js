
const mongoose = require("mongoose");

const organizationSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },


        // S3 object key for the organisation logo
        logoKey: {
            type: String,
            default: null
        },

        logoThumbnailKey: {
            type: String,
            default: null
        },

        // Hex colour used on generated documents; null means the default colour.
        brandColor: {
            type: String,
            trim: true,
            lowercase: true,
            match: /^#[0-9a-f]{6}$/,
            default: null
        },

        // Unique customer subdomain, e.g. "abc" for abc.yourdomain.com.
        // Optional for now so existing organizations remain compatible.
        slug: {
            type: String,
            trim: true,
            lowercase: true,
            match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
            unique: true,
            sparse: true
        },

        ownerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        status: {
            type: String,
            enum: ["onboarding", "active", "suspended"],
            default: "active",
            required: true
        },

        // Initial feature availability.
        // Project limits will be enforced separately.
        enabledModules: {
            siteProjectManagement: {
                type: Boolean,
                default: true
            },
            taskManagement: {
                type: Boolean,
                default: false
            },
            reports: {
                type: Boolean,
                default: false
            },
            materialManagement: {
                type: Boolean,
                default: true
            },
            attendance: {
                type: Boolean,
                default: false
            },
            payables: {
                type: Boolean,
                default: false
            }
        },

        taskSequence: {
            type: Number,
            default: 0,
            min: 0
        },

        // Version of the ready-made task categories, units, issue tags
        // and asset folders already added for this organization (utils/organizationDefaults.js).
        defaultListsVersion: {
            type: Number,
            default: 0,
            min: 0
        },

        // Picked on purchase orders; the PO stores a copy of the text.
        billingAddresses: [
            {
                label: { type: String, trim: true, required: true },
                address: { type: String, trim: true, required: true },
                gstin: { type: String, trim: true, uppercase: true, default: "" }
            }
        ],

    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("Organization", organizationSchema);
