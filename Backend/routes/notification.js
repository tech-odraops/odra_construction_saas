const express = require("express");
const router = express.Router();

const { authen } = require("../middleware/tokenValidatorsMiddleware");
const notificationController = require("../controllers/notificationController");

/**
 * @openapi
 * /notification/fcm-token:
 *   post:
 *     tags:
 *       - Notifications
 *     summary: Save the authenticated user's Firebase Cloud Messaging token
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - fcmToken
 *             properties:
 *               fcmToken:
 *                 type: string
 *     responses:
 *       "200":
 *         description: FCM token saved.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/SuccessMessage"
 *       "400":
 *         description: FCM token is missing.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.post(
    "/fcm-token",
    authen,
    notificationController.saveFCMToken
);

/**
 * @openapi
 * /notification:
 *   get:
 *     tags:
 *       - Notifications
 *     summary: List the signed-in user's notification center entries, newest first
 *     description: Only the caller's own entries in their own organization are returned. Entries are kept for 90 days.
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 50
 *           default: 20
 *       - in: query
 *         name: before
 *         description: Cursor. Return entries created before this time (the createdAt of the last entry already loaded).
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       "200":
 *         description: A page of notifications and the unread count.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 notifications:
 *                   type: array
 *                   items:
 *                     $ref: "#/components/schemas/InboxNotification"
 *                 hasMore:
 *                   type: boolean
 *                 unreadCount:
 *                   type: integer
 *       "400":
 *         description: before is not a valid date.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 * components:
 *   schemas:
 *     InboxNotification:
 *       type: object
 *       properties:
 *         _id:
 *           type: string
 *         type:
 *           type: string
 *           description: e.g. chat, task_created, task_overdue, project_created, issue_created, inventory, dpr
 *         title:
 *           type: string
 *         body:
 *           type: string
 *         url:
 *           type: string
 *           description: In-app path to open when the entry is clicked.
 *         projectId:
 *           type: string
 *           nullable: true
 *         readAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 */
router.get("/", authen, notificationController.listNotifications);

/**
 * @openapi
 * /notification/read-all:
 *   patch:
 *     tags:
 *       - Notifications
 *     summary: Mark all of the signed-in user's notifications as read
 *     responses:
 *       "200":
 *         description: All marked read.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 unreadCount:
 *                   type: integer
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.patch("/read-all", authen, notificationController.markAllNotificationsRead);

/**
 * @openapi
 * /notification/{id}/read:
 *   patch:
 *     tags:
 *       - Notifications
 *     summary: Mark one of the signed-in user's notifications as read
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: Marked read.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 notification:
 *                   $ref: "#/components/schemas/InboxNotification"
 *                 unreadCount:
 *                   type: integer
 *       "400":
 *         description: Invalid id.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Not found, or not the caller's notification.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
router.patch("/:id/read", authen, notificationController.markNotificationRead);

module.exports = router;