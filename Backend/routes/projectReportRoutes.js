const express = require("express");
const router = express.Router();
const controller = require("../controllers/projectReportController");
const reportPhotoUpload = require("../middleware/reportPhotoUpload");
const { validateRoles } = require("../middleware/roles");
const { authen } = require("../middleware/tokenValidatorsMiddleware");

// Founder and Site Engineer. The controller also checks that the project is in
// their organization and that a Site Engineer is assigned to it.
router.use(authen, validateRoles(["Founder", "Site Engineer"]));

/**
 * @openapi
 * /project-reports/projects/{projectId}:
 *   post:
 *     tags: [Project Reports]
 *     summary: Create and save a report for a date range
 *     description: >
 *       Collects the selected parts from the project's records and saves them as a snapshot. There is no approval step.
 *       Send multipart/form-data to add photos, otherwise JSON. Notes and photos are used only when their part is selected.
 *     parameters: [{ $ref: "#/components/parameters/projectId" }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: "#/components/schemas/ProjectReportInput" }
 *         multipart/form-data:
 *           schema:
 *             allOf:
 *               - $ref: "#/components/schemas/ProjectReportInput"
 *               - type: object
 *                 properties:
 *                   photos:
 *                     type: array
 *                     maxItems: 10
 *                     description: JPG, PNG or WEBP, up to 10 MB each.
 *                     items: { type: string, format: binary }
 *     responses:
 *       "201":
 *         description: Report saved.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 report: { $ref: "#/components/schemas/ProjectReport" }
 *       "400": { description: "Invalid type, dates, parts or photo type." }
 *       "401": { $ref: "#/components/responses/Unauthorized" }
 *       "403": { description: Site Engineer is not assigned to the project. }
 *       "404": { description: Project not found in your organization. }
 *       "413": { description: A photo is larger than 10 MB. }
 *       "500": { $ref: "#/components/responses/InternalServerError" }
 *   get:
 *     tags: [Project Reports]
 *     summary: List a project's saved reports, newest first
 *     description: The report content (data) is left out; open one report to get it.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *       - { in: query, name: page, schema: { type: integer, default: 1, minimum: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 20, minimum: 1, maximum: 100 } }
 *     responses:
 *       "200":
 *         description: Saved reports.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 reports:
 *                   type: array
 *                   items: { $ref: "#/components/schemas/ProjectReportHeader" }
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page: { type: integer }
 *                     limit: { type: integer }
 *                     total: { type: integer }
 *                     pages: { type: integer }
 *       "401": { $ref: "#/components/responses/Unauthorized" }
 *       "403": { description: Site Engineer is not assigned to the project. }
 *       "404": { description: Project not found in your organization. }
 *       "500": { $ref: "#/components/responses/InternalServerError" }
 */
router.post("/projects/:projectId", reportPhotoUpload, controller.createReport);
router.get("/projects/:projectId", controller.listReports);

/**
 * @openapi
 * /project-reports/organization-logo:
 *   get:
 *     tags: [Project Reports]
 *     summary: Get your organization's logo for the report PDF
 *     description: The logo from the Organization Profile as a PNG data URL of at most 600 by 600 px.
 *     responses:
 *       "200":
 *         description: The logo, or null when none was uploaded.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 logo: { type: string, nullable: true, example: "data:image/png;base64,..." }
 *       "401": { $ref: "#/components/responses/Unauthorized" }
 *       "500": { $ref: "#/components/responses/InternalServerError" }
 */
// Before /:reportId, which would match this path too.
router.get("/organization-logo", controller.getOrganizationLogo);

/**
 * @openapi
 * /project-reports/{reportId}:
 *   parameters:
 *     - { in: path, name: reportId, required: true, schema: { type: string } }
 *   get:
 *     tags: [Project Reports]
 *     summary: Open a saved report
 *     responses:
 *       "200":
 *         description: The saved snapshot. Photo links expire after 15 minutes.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 report: { $ref: "#/components/schemas/ProjectReport" }
 *       "401": { $ref: "#/components/responses/Unauthorized" }
 *       "403": { description: Site Engineer is not assigned to the project. }
 *       "404": { description: Report not found in your organization. }
 *       "500": { $ref: "#/components/responses/InternalServerError" }
 *   delete:
 *     tags: [Project Reports]
 *     summary: Delete a saved report
 *     description: The Founder can delete any report; a Site Engineer only their own. Photos uploaded for the report are removed too.
 *     responses:
 *       "200": { description: Report deleted. }
 *       "401": { $ref: "#/components/responses/Unauthorized" }
 *       "403": { description: Not the creator, or not assigned to the project. }
 *       "404": { description: Report not found in your organization. }
 *       "500": { $ref: "#/components/responses/InternalServerError" }
 */
router.get("/:reportId", controller.getReport);
router.delete("/:reportId", controller.deleteReport);

module.exports = router;
