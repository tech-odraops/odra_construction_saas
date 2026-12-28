const express = require("express");
const router = express.Router();
const labourController = require("../controllers/labourController");
const { validateRoles } = require("../middleware/roles");
const { authen } = require("../middleware/tokenValidatorsMiddleware");

// Founder and Site Engineer have the same access. The controller also checks
// that the project is in their organization and that a Site Engineer is on it.
router.use(authen, validateRoles(["Founder", "Site Engineer"]));

/**
 * @openapi
 * /labour/projects/{projectId}:
 *   post:
 *     tags:
 *       - Labour
 *     summary: Add a labourer to a project
 *     description: >
 *       The labourer belongs to this project only. joiningDate defaults to today; a monthly wage is counted from that day.
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/LabourInput"
 *     responses:
 *       "201":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourResponse"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.post("/projects/:projectId", labourController.createLabour);

/**
 * @openapi
 * /labour/projects/{projectId}/attendance:
 *   get:
 *     tags:
 *       - Labour
 *     summary: List labour with their attendance for one day
 *     description: >
 *       The Daily Attendance tab. labourOnSite is Present plus Half Day for the date and ignores the search and filters. attendanceStatus is null when not marked yet.
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: date
 *         required: false
 *         schema: { type: string, format: date }
 *         description: YYYY-MM-DD, India time. Defaults to today; can't be in the future.
 *       - in: query
 *         name: search
 *         required: false
 *         schema: { type: string }
 *         description: Matches the name or labour type.
 *       - in: query
 *         name: mine
 *         required: false
 *         schema: { type: boolean }
 *         description: true lists only labour added by the signed-in user (the My labour tab).
 *       - in: query
 *         name: wageType
 *         required: false
 *         schema: { type: string, enum: [daily, monthly] }
 *         description: Filter by wage type.
 *       - in: query
 *         name: attendanceStatus
 *         required: false
 *         schema: { type: string, enum: [present, halfDay, absent, unmarked] }
 *         description: Filter by the day's attendance.
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourDailyAttendance"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get("/projects/:projectId/attendance", labourController.getDailyAttendance);

/**
 * @openapi
 * /labour/projects/{projectId}/attendance:
 *   put:
 *     tags:
 *       - Labour
 *     summary: Mark or correct attendance for a day
 *     description: >
 *       Send one labourer or many. Only the labour in records is changed, so there is no need to resend the whole day. Emits attendance:updated to the project room.
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/LabourAttendanceInput"
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourAttendanceMarked"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.put("/projects/:projectId/attendance", labourController.markAttendance);

/**
 * @openapi
 * /labour/projects/{projectId}/payables:
 *   get:
 *     tags:
 *       - Labour
 *     summary: List labour with their balances
 *     description: >
 *       The Payables tab. Inactive labour stays in the list so their dues can be cleared; use status to filter. totalDue is To pay in the Add Paid Amount popup.
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: search
 *         required: false
 *         schema: { type: string }
 *         description: Matches the name or labour type.
 *       - in: query
 *         name: mine
 *         required: false
 *         schema: { type: boolean }
 *         description: true lists only labour added by the signed-in user (the My labour tab).
 *       - in: query
 *         name: wageType
 *         required: false
 *         schema: { type: string, enum: [daily, monthly] }
 *         description: Filter by wage type.
 *       - in: query
 *         name: status
 *         required: false
 *         schema: { type: string, enum: [active, inactive] }
 *         description: Filter by labour status. Both are listed by default.
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourPayables"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get("/projects/:projectId/payables", labourController.getPayables);

/**
 * @openapi
 * /labour/{labourId}:
 *   get:
 *     tags:
 *       - Labour
 *     summary: Get labour details and balance
 *     description: >
 *       The Labour Details page.
 *     parameters:
 *       - in: path
 *         name: labourId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourWithSummary"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get("/:labourId", labourController.getLabour);

/**
 * @openapi
 * /labour/{labourId}:
 *   patch:
 *     tags:
 *       - Labour
 *     summary: Update labour and wages
 *     description: >
 *       Send only the fields that change. A wage change applies from today; earlier days keep the old wage.
 *     parameters:
 *       - in: path
 *         name: labourId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/LabourUpdate"
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourWithSummary"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "409":
 *         description: Someone else changed the record at the same time.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.patch("/:labourId", labourController.updateLabour);

/**
 * @openapi
 * /labour/{labourId}/status:
 *   patch:
 *     tags:
 *       - Labour
 *     summary: Mark labour as inactive or active
 *     description: >
 *       Today still counts as a working day. While inactive, attendance can't be marked and a monthly wage stops adding up. The record and dues are kept.
 *     parameters:
 *       - in: path
 *         name: labourId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/LabourStatusInput"
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourResponse"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "409":
 *         description: Someone else changed the record at the same time.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.patch("/:labourId/status", labourController.updateLabourStatus);

/**
 * @openapi
 * /labour/{labourId}/attendance:
 *   get:
 *     tags:
 *       - Labour
 *     summary: List a labourer's attendance for a duration
 *     description: >
 *       The Attendance tab of Labour Details. Defaults to this month so far; at most 366 days.
 *     parameters:
 *       - in: path
 *         name: labourId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: from
 *         required: false
 *         schema: { type: string, format: date }
 *         description: YYYY-MM-DD.
 *       - in: query
 *         name: to
 *         required: false
 *         schema: { type: string, format: date }
 *         description: YYYY-MM-DD.
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourAttendanceHistory"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get("/:labourId/attendance", labourController.getLabourAttendance);

/**
 * @openapi
 * /labour/{labourId}/payments:
 *   get:
 *     tags:
 *       - Labour
 *     summary: List a labourer's payments
 *     description: >
 *       Use type=advance for the Advance history tab. Newest first.
 *     parameters:
 *       - in: path
 *         name: labourId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: type
 *         required: false
 *         schema: { type: string, enum: [daily, monthly, overtime, advance] }
 *         description: Filter by payment type.
 *     responses:
 *       "200":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourPayments"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.get("/:labourId/payments", labourController.getPayments);

/**
 * @openapi
 * /labour/{labourId}/payments:
 *   post:
 *     tags:
 *       - Labour
 *     summary: Add a paid amount
 *     description: >
 *       Any amount is allowed. The balance is everything earned minus everything paid. For overtime, overtimeHours is required and hours × overtime wage is added to what the labourer earned; amount may be 0 to record overtime that is not paid yet. Only an advance can be dated before the joining date. Also allowed for inactive labour and completed projects.
 *     parameters:
 *       - in: path
 *         name: labourId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/LabourPaymentInput"
 *     responses:
 *       "201":
 *         description: Success.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/LabourPaymentSaved"
 *       "400":
 *         description: Invalid input or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "403":
 *         description: Role not allowed, or the Site Engineer is not assigned to the project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project or labour not found in your organization.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.post("/:labourId/payments", labourController.addPayment);

module.exports = router;
