const TaskIssueTag = require("../models/TaskIssueTag");
const {
    ensureOrganizationDefaultsSafely,
    resolveIssueTags
} = require("../utils/organizationDefaults");

// GET ISSUE TAGS: the ready-made list plus the organization's own tags.
exports.getTaskIssueTags = async (req, res) => {
    try {
        const organizationId = req.user.organizationId;

        // Add the ready-made tags the first time the organization opens the list.
        await ensureOrganizationDefaultsSafely(organizationId);

        const tags = await TaskIssueTag.find({ organizationId, isActive: true })
            .select("name")
            .collation({ locale: "en", strength: 2 })
            .sort({ name: 1 })
            .lean();

        return res.status(200).json({
            success: true,
            count: tags.length,
            tags
        });
    } catch (error) {
        console.error("Get Task Issue Tags Error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to fetch issue tags."
        });
    }
};

// CREATE ISSUE TAG ("Add your own"). Returns the existing tag when the
// name is already on the list in any upper or lower case.
exports.createTaskIssueTag = async (req, res) => {
    try {
        const organizationId = req.user.organizationId;
        const [name] = await resolveIssueTags({
            organizationId,
            userId: req.user.User_id,
            tags: [req.body.name]
        });

        const tag = await TaskIssueTag.findOne({ organizationId, name })
            .select("name")
            .lean();

        return res.status(201).json({
            success: true,
            message: "Issue tag saved.",
            tag
        });
    } catch (error) {
        console.error("Create Task Issue Tag Error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save the issue tag."
        });
    }
};
