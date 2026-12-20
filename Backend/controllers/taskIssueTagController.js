const TaskIssueTag = require("../models/TaskIssueTag");
const { ensureOrganizationDefaultsSafely } = require("../utils/organizationDefaults");

// GET ISSUE TAGS: the organization's list of tags to pick from.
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
