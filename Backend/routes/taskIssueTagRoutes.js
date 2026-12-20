const express = require("express");
const { body, validationResult } = require("express-validator");

const taskIssueTagController = require("../controllers/taskIssueTagController");
const { authen } = require("../middleware/tokenValidatorsMiddleware");
const { validateRoles } = require("../middleware/roles");

const router = express.Router();

const validateCreateTaskIssueTag = [
    body("name")
        .isString()
        .withMessage("Tag name must be text")
        .bail()
        .trim()
        .notEmpty()
        .withMessage("Tag name is required")
        .bail()
        .isLength({ max: 50 })
        .withMessage("Tag name cannot exceed 50 characters")
];

const handleValidationErrors = (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
        const details = errors.array();
        return res.status(400).json({
            success: false,
            message: details[0]?.msg || "Validation failed.",
            errors: details.map(error => ({ field: error.path, message: error.msg }))
        });
    }
    return next();
};

/**
 * @openapi
 * /task-issue-tags:
 *   get:
 *     tags:
 *       - Task Issue Tags
 *     summary: Get issue tags
 *     description: Returns the ready-made issue tags plus the tags added by the authenticated user's organization, sorted by name. The ready-made tags are added the first time an organization opens the list.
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
 *   post:
 *     tags:
 *       - Task Issue Tags
 *     summary: Add an issue tag
 *     description: Adds a custom tag to the organization's list ("Add your own"). If the name already exists in any case, the existing tag is returned. Tags saved on an issue are also added to the list automatically.
 *     security:
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *                 maxLength: 50
 *                 example: Water leakage
 *     responses:
 *       "201":
 *         description: Tag saved. Body has success, message and tag (with _id and name).
 *       "400":
 *         description: Validation failed.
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

router.post(
    "/",
    authen,
    validateRoles(["Founder", "Site Engineer"]),
    validateCreateTaskIssueTag,
    handleValidationErrors,
    taskIssueTagController.createTaskIssueTag
);

module.exports = router;
