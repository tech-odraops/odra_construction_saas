const express = require("express");

const taskIssueTagController = require("../controllers/taskIssueTagController");
const { authen } = require("../middleware/tokenValidatorsMiddleware");
const { validateRoles } = require("../middleware/roles");

const router = express.Router();

/**
 * @openapi
 * /task-issue-tags:
 *   get:
 *     tags:
 *       - Task Issue Tags
 *     summary: Get issue tags
 *     description: Returns the issue tags of the authenticated user's organization, sorted by name. The ready-made tags are added the first time an organization opens the list. Issues can only use tags from this list; custom tags can't be added.
 *     security:
 *       - cookieAuth: []
 *     responses:
 *       "200":
 *         description: Tags fetched successfully. Body has success, count and tags (each with _id and name).
 *       "401":
 *         description: Authentication required.
 *       "403":
 *         description: Insufficient permissions.
 *       "500":
 *         description: Internal server error.
 */
router.get(
    "/",
    authen,
    validateRoles(["Founder", "Site Engineer"]),
    taskIssueTagController.getTaskIssueTags
);

module.exports = router;
