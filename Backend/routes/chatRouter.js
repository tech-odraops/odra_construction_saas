const express = require('express');
const chatRouter = express.Router();
const {getProjectChats, getUnreadCount, markChatRead, getConversations, createConversation, leaveConversation, searchChat, startDirectConversation, addConversationMembers} = require('../controllers/getProjectChats');
const {authen} = require('../middleware/tokenValidatorsMiddleware');
const {validateRoles} = require('../middleware/roles');
const parseChatAttachment = require('../middleware/chatAttachmentUpload');
const {uploadChatAttachment} = require('../controllers/getProjectChats');

/**
 * @openapi
 * /chat/{projectId}:
 *   get:
 *     tags:
 *       - Chat
 *     summary: Get project chat messages
 *     description: Founder or site engineer assigned to the project. Messages are
 *       returned in chronological order within the selected page. Without
 *       conversationId the default project chat is returned.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *       - name: conversationId
 *         in: query
 *         description: Group conversation ID. The user must be a participant.
 *         schema:
 *           type: string
 *       - name: page
 *         in: query
 *         description: Zero-based page index.
 *         schema:
 *           type: integer
 *           default: 0
 *           minimum: 0
 *       - name: limit
 *         in: query
 *         description: Number of messages per page.
 *         schema:
 *           type: integer
 *           default: 20
 *           minimum: 1
 *     responses:
 *       "200":
 *         description: Chat messages.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 chats:
 *                   type: array
 *                   items:
 *                     $ref: "#/components/schemas/ChatMessage"
 *                 message:
 *                   type: string
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed, project access denied, or conversation access denied.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
chatRouter.get('/:projectId',authen,validateRoles(["Founder", "Site Engineer"]),getProjectChats);
/**
 * @openapi
 * /chat/{projectId}/conversations:
 *   get:
 *     tags:
 *       - Chat
 *     summary: List chat conversations for a project
 *     description: Founder or site engineer assigned to the project. Returns the
 *       default project chat (with a null _id) followed by the group and direct
 *       conversations the user takes part in, newest first (type tells them apart), plus the active site engineers
 *       assigned to the project who can be added to a group.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *     responses:
 *       "200":
 *         description: Conversations and selectable members.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 members:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       _id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       role:
 *                         type: string
 *                         example: Site Engineer
 *                 conversations:
 *                   type: array
 *                   description: The first entry is always the default project chat.
 *                   items:
 *                     oneOf:
 *                       - type: object
 *                         properties:
 *                           _id:
 *                             type: string
 *                             nullable: true
 *                             example: null
 *                           name:
 *                             type: string
 *                             example: Project chat
 *                           isDefault:
 *                             type: boolean
 *                             example: true
 *                       - $ref: "#/components/schemas/ChatConversation"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed or project access denied.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 *   post:
 *     tags:
 *       - Chat
 *     summary: Create a group conversation
 *     description: Founder or site engineer assigned to the project. The creator is
 *       added as a participant automatically. Participants must be active site
 *       engineers assigned to the project. Repeating the same request returns the
 *       existing group with status 200 instead of creating a duplicate. Not
 *       allowed on completed projects.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - participantIds
 *             properties:
 *               name:
 *                 type: string
 *                 maxLength: 80
 *                 example: Foundation team
 *               participantIds:
 *                 type: array
 *                 minItems: 1
 *                 description: User IDs of site engineers assigned to the project,
 *                   excluding the creator.
 *                 items:
 *                   type: string
 *     responses:
 *       "200":
 *         description: An identical group already existed and is returned.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ChatConversationResponse"
 *       "201":
 *         description: Group created.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ChatConversationResponse"
 *       "400":
 *         description: Missing or too long name, or no valid participants.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed, project access denied, or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
chatRouter.get('/:projectId/conversations',authen,validateRoles(["Founder", "Site Engineer"]),getConversations);
chatRouter.post('/:projectId/conversations',authen,validateRoles(["Founder", "Site Engineer"]),createConversation);
chatRouter.post('/:projectId/conversations/:conversationId/members',authen,validateRoles(["Founder", "Site Engineer"]),addConversationMembers);
/**
 * @openapi
 * /chat/{projectId}/search:
 *   get:
 *     tags:
 *       - Chat
 *     summary: Search people and groups in a project chat
 *     description: Founder or site engineer assigned to the project. Returns the
 *       project's founder and active assigned site engineers whose name matches q
 *       (the caller is left out), and the group conversations the caller takes
 *       part in whose name matches q. Matching is case-insensitive and partial.
 *       An empty q lists everyone and every group. Each list is capped at 20.
 *       Each person carries the ID of the caller's existing direct chat with them,
 *       or null when there is none yet.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *       - name: q
 *         in: query
 *         description: Text to match against person and group names.
 *         schema:
 *           type: string
 *           maxLength: 80
 *     responses:
 *       "200":
 *         description: Matching people and groups.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 people:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       _id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       role:
 *                         type: string
 *                         example: Site Engineer
 *                       conversationId:
 *                         type: string
 *                         nullable: true
 *                         description: Existing direct chat with this person, if any.
 *                 groups:
 *                   type: array
 *                   items:
 *                     $ref: "#/components/schemas/ChatConversation"
 *       "400":
 *         description: Invalid project ID or search text longer than 80 characters.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed or project access denied.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
chatRouter.get('/:projectId/search',authen,validateRoles(["Founder", "Site Engineer"]),searchChat);
/**
 * @openapi
 * /chat/{projectId}/direct:
 *   post:
 *     tags:
 *       - Chat
 *     summary: Open a one-to-one chat
 *     description: Founder or site engineer assigned to the project. Opens a direct
 *       chat with the project's founder or an active site engineer assigned to the
 *       project. If the two people already have a direct chat in this project it is
 *       returned with status 200, so the call is safe to repeat. A new direct chat
 *       cannot be started on a completed project, but an existing one is still
 *       returned. Send and read messages with the returned _id as conversationId,
 *       as for groups. Direct chats have no name and cannot be left.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId
 *             properties:
 *               userId:
 *                 type: string
 *                 description: The person to chat with.
 *     responses:
 *       "200":
 *         description: The existing direct chat.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ChatConversationResponse"
 *       "201":
 *         description: Direct chat created.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ChatConversationResponse"
 *       "400":
 *         description: Invalid project or user ID, or the user is the caller.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed, project access denied, or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: The person is not an active founder or site engineer on this project.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
chatRouter.post('/:projectId/direct',authen,validateRoles(["Founder", "Site Engineer"]),startDirectConversation);
/**
 * @openapi
 * /chat/{projectId}/unread:
 *   get:
 *     tags:
 *       - Chat
 *     summary: Get unread chat message count
 *     description: Founder or site engineer. Counts messages sent by other users that
 *       the current user has not read, in the default project chat and in the group
 *       and direct conversations the user takes part in.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *     responses:
 *       "200":
 *         description: Unread count.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 count:
 *                   type: integer
 *                 message:
 *                   type: string
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
chatRouter.get('/:projectId/unread',authen,validateRoles(["Founder", "Site Engineer"]),getUnreadCount);
/**
 * @openapi
 * /chat/{projectId}/read:
 *   post:
 *     tags:
 *       - Chat
 *     summary: Mark other participants' messages as read
 *     description: Founder or site engineer assigned to the project. Marks messages
 *       in the default project chat, or in the given group conversation, as read.
 *       Each sender is notified through the chat:read Socket.IO event.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               conversationId:
 *                 type: string
 *                 description: Group conversation ID. Omit for the default project chat.
 *     responses:
 *       "200":
 *         description: Messages marked read.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 messageIds:
 *                   type: array
 *                   description: IDs of the messages that were marked read.
 *                   items:
 *                     type: string
 *                 message:
 *                   type: string
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed, project access denied, or conversation access denied.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
chatRouter.post('/:projectId/read',authen,validateRoles(["Founder", "Site Engineer"]),markChatRead);
/**
 * @openapi
 * /chat/{projectId}/attachments:
 *   post:
 *     tags:
 *       - Chat
 *     summary: Send a chat message with an attachment
 *     description: Founder or site engineer assigned to the project. Send either a
 *       file (max 50 MB; JPEG, PNG, WebP, MP4, WebM, MP3, PDF, DOC, DOCX or XLS) or
 *       the assetId of an existing project image. Not allowed on completed projects.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: Required unless assetId is sent.
 *               assetId:
 *                 type: string
 *                 description: ID of a project image asset. Used only when no file is sent.
 *               message:
 *                 type: string
 *                 description: Optional text sent with the attachment.
 *               conversationId:
 *                 type: string
 *                 description: Group conversation ID. Omit for the default project chat.
 *     responses:
 *       "201":
 *         description: Message created; attachments include a temporary signed URL.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 chat:
 *                   $ref: "#/components/schemas/ChatMessage"
 *       "400":
 *         description: No file or asset was sent.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed, project or conversation access denied, or project is completed.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Project image not found.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         description: Upload failed, or the file type or size was rejected.
 */
chatRouter.post('/:projectId/attachments',authen,validateRoles(["Founder", "Site Engineer"]),parseChatAttachment.single('file'),uploadChatAttachment);
/**
 * @openapi
 * /chat/{projectId}/conversations/{conversationId}/leave:
 *   delete:
 *     tags:
 *       - Chat
 *     summary: Leave a group conversation
 *     description: Removes the current user from the group's participants. The
 *       route's role check currently admits only Founder; site engineers get 403.
 *     parameters:
 *       - $ref: "#/components/parameters/projectId"
 *       - name: conversationId
 *         in: path
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       "200":
 *         description: User left the group.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/SuccessMessage"
 *       "401":
 *         $ref: "#/components/responses/Unauthorized"
 *       "403":
 *         description: Role not allowed or project access denied.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "404":
 *         description: Group not found, the user already left, or the conversation is a direct chat (direct chats cannot be left).
 *         content:
 *           application/json:
 *             schema:
 *               $ref: "#/components/schemas/ErrorResponse"
 *       "500":
 *         $ref: "#/components/responses/InternalServerError"
 */
chatRouter.delete('/:projectId/conversations/:conversationId/leave',authen,validateRoles("Founder", "Site Engineer"),leaveConversation);

module.exports = chatRouter;
