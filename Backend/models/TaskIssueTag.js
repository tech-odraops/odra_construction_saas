const mongoose = require("mongoose");
const { Schema } = mongoose;

// Tags a task issue can carry: the ready-made list seeded for every
// organization plus the ones its members add.
const taskIssueTagSchema = new Schema(
    {
        organizationId: {
            type: Schema.Types.ObjectId,
            ref: "Organization",
            required: true,
            index: true
        },

        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 50
        },

        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        isActive: {
            type: Boolean,
            default: true
        }
    },
    { timestamps: true }
);

// One tag per name in an organization, ignoring upper and lower case.
taskIssueTagSchema.index(
    { organizationId: 1, name: 1 },
    { unique: true, collation: { locale: "en", strength: 2 } }
);

module.exports = mongoose.model("TaskIssueTag", taskIssueTagSchema);
