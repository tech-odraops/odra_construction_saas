require('dotenv').config();
const express = require('express')
const app = express();
const port = Number(process.env.PORT) || 8080;
const swaggerUi = require('swagger-ui-express');
const swaggerDocument = require('./swagger');
const connectDb = require("./databaseConnect");
const cors = require('cors')
const helmet = require('helmet')
const { Server } = require('socket.io')
const { createServer } = require('http');
const http = require('http');
const cookieParser = require('cookie-parser');
const reportRoute = require('./routes/reportsRoute');
const projectReportRoutes = require('./routes/projectReportRoutes');
const projectRoute = require('./routes/projectRoutes');
const siteMemberRoutes = require("./routes/siteMemberRoutes");
const labourRoutes = require('./routes/labourRoutes');
const chatRouter = require('./routes/chatRouter');
const workerRoutes = require('./routes/workerRoutes');
const ChatMessage = require("./models/chatMessage");
const ChatConversation = require("./models/chatConversation");
const Project = require("./models/project")
const inventoryWorkflowRoute = require('./routes/inventoryWorkflowRoutes');
const adminRoutes = require("./routes/adminRoutes");
const tokenValidation = require('./routes/tokenValiditiCheaker');
const adminDashboardRoutes = require("./routes/adminDashboardRoutes");
const notificationRoutes = require("./routes/notification");
const testNotificationRoute = require("./routes/testNotification");
const { sendToUser, projectUrlForRole } = require("./services/notification.service");
const { saveInboxNotifications } = require("./services/notificationInbox.service");
const { password } = require("./routes/auth/password");
const User = require("./models/user");
const profileRoutes = require("./routes/profileRoutes");
const assetRoutes = require("./routes/assetRoutes");
const taskCategoryRoutes = require("./routes/taskCategoryRoutes");
const taskUnitRoutes = require("./routes/taskUnitRoutes");
const taskIssueTagRoutes = require("./routes/taskIssueTagRoutes");
const taskRoutes = require("./routes/taskRoutes");
const mongoose = require("mongoose");
const Task = require("./models/Task");
const Organization = require("./models/Organization");
const socketAuth = require("./middleware/socketAuth");
const csrfProtection = require("./middleware/csrfProtection");
const { allowedOrigins } = require("./utils/allowedOrigins");
const {
    userRoom,
    projectRoom,
    taskRoom
} = require("./utils/socketRooms");

// creating http server and mounting socket.io to it
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
    cors: {
        origin: allowedOrigins,
        methods: ["GET", "POST"],
        credentials: true
    }
});
app.set('io', io); // attaching io to app for easy access in routes

// Authenticate every Socket.IO connection
io.use(socketAuth);

// listening for socket coonection & client
io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    try {
        const joined = socket.join(userRoom(socket.data.user.userId));
        if (joined && typeof joined.catch === "function") {
            joined.catch(error => {
                console.error("Personal room join failed:", error);
                socket.disconnect(true);
            });
        }
    } catch (error) {
        console.error("Personal room join failed:", error);
        socket.disconnect(true);
        return;
    }

    // Join an authorized project room
    socket.on("join", async ({ projectId } = {}) => {
        try {
            const { userId, organizationId } = socket.data.user;

            if (!mongoose.isValidObjectId(projectId)) {
                socket.emit("room:error", {
                    message: "Invalid project ID."
                });
                return;
            }

            // Find project only within the authenticated user's organization
            const project = await Project.findOne({
                _id: projectId,
                organizationId
            }).select("contractor siteEngineers status");

            if (!project) {
                socket.emit("room:error", {
                    message: "Project not found or access denied."
                });
                return;
            }

            // Verify project membership
            const hasAccess =
                String(project.contractor) === userId ||
                (project.siteEngineers || []).some(
                    (engineerId) => String(engineerId) === userId
                );

            if (!hasAccess) {
                socket.emit("room:error", {
                    message: "You are not authorized to join this project."
                });
                return;
            }

            // Join the server-generated room name
            const roomName = projectRoom(project._id);
            await socket.join(roomName);

            console.log(`Socket ${socket.id} joined ${roomName}`);

        } catch (error) {
            console.error("Project room join error:", error);

            socket.emit("room:error", {
                message: "Unable to join project room."
            });
        }
    });

    // Leave an authorized project room
    socket.on("leave", async ({ projectId } = {}) => {
        try {
            if (!mongoose.isValidObjectId(projectId)) {
                return;
            }

            const roomName = projectRoom(projectId);

            await socket.leave(roomName);

            console.log(`Socket ${socket.id} left ${roomName}`);

        } catch (error) {
            console.error("Project room leave error:", error);
        }
    });

    // Join an authorized task room
    socket.on("task:join", async ({ taskId } = {}) => {
        try {
            const { userId, organizationId, role } = socket.data.user;

            if (!mongoose.isValidObjectId(taskId)) {
                socket.emit("room:error", {
                    message: "Invalid task ID."
                });
                return;
            }

            const task = await Task.findOne({
                _id: taskId,
                organizationId
            }).select("projectId assignees");

            if (!task) {
                socket.emit("room:error", {
                    message: "Task not found or access denied."
                });
                return;
            }

            const project = await Project.findOne({
                _id: task.projectId,
                organizationId
            }).select("contractor siteEngineers");

            if (!project) {
                socket.emit("room:error", {
                    message: "Parent project not found."
                });
                return;
            }

            let hasAccess = false;

            if (role === "Founder") {
                const organization = await Organization.findOne({
                    _id: organizationId,
                    status: "active"
                }).select("ownerId");

                hasAccess =
                    organization &&
                    organization.ownerId.toString() === userId &&
                    project.contractor.toString() === userId;
            }

            if (role === "Site Engineer") {
                hasAccess = task.assignees.some(
                    (assigneeId) => assigneeId.toString() === userId
                );
            }

            if (!hasAccess) {
                socket.emit("room:error", {
                    message: "You are not authorized to join this task."
                });
                return;
            }

            const roomName = taskRoom(task._id);

            await socket.join(roomName);

            console.log(`Socket ${socket.id} joined ${roomName}`);

        } catch (error) {
            console.error("Task room join error:", error);

            socket.emit("room:error", {
                message: "Unable to join task room."
            });
        }
    });

    // Leave a task room
    socket.on("task:leave", async ({ taskId } = {}) => {
        try {
            if (!mongoose.isValidObjectId(taskId)) {
                return;
            }

            await socket.leave(taskRoom(taskId));

            console.log(`Socket ${socket.id} left task-${taskId}`);

        } catch (error) {
            console.error("Task room leave error:", error);
        }
    });

    socket.on("chat:new", async ({ projectId, message, conversationId } = {}) => {
        try {
            const { userId, role, organizationId } = socket.data.user;

            // Validate incoming data
            if (
                !mongoose.isValidObjectId(projectId) ||
                typeof message !== "string" ||
                !message.trim() ||
                message.trim().length > 5000
            ) {
                socket.emit("chat:error", {
                    message: "Invalid chat message."
                });
                return;
            }

            // Recheck project membership and status
            const project = await Project.findOne({
                _id: projectId,
                organizationId
            }).select("contractor siteEngineers status");

            if (!project || project.status === "Completed") {
                socket.emit("chat:error", {
                    message: "Chat is not available for this project."
                });
                return;
            }

            console.log(project);
            const isFounder = String(project.contractor) === userId;
            const isSiteEngineer = (project.siteEngineers || []).some(
                (engineerId) => String(engineerId) === userId
            );

            if (!isFounder && !isSiteEngineer) {
                socket.emit("chat:error", {
                    message: "You are not authorized to send messages."
                });
                return;
            }

            let conversation = null;
            if (conversationId) {
                if (!mongoose.isValidObjectId(conversationId)) {
                    socket.emit("chat:error", {
                        message: "Conversation not found or access denied."
                    });
                    return;
                }

                conversation = await ChatConversation.findOne({
                    _id: conversationId,
                    projectId,
                    organizationId,
                    participants: userId
                }).select("participants");

                if (!conversation) {
                    socket.emit("chat:error", {
                        message: "Conversation not found or access denied."
                    });
                    return;
                }
            }

            const savedChat = await ChatMessage.create({
                projectId,
                senderId: userId,
                message: message.trim(),
                organizationId,
                conversationId: conversation?._id || null,
                readBy: [userId]
            });
            const chat = await ChatMessage.findById(savedChat._id).populate("senderId", "name email").lean();

            if (conversation) {
                io.to(conversation.participants.map(userRoom)).emit("chat:new", chat);
            } else {
                io.to(projectRoom(projectId))
                    .to(userRoom(userId))
                    .emit("chat:new", chat);
            }

            // Determine notification recipients
            let recipientIds;
            if (conversation) {
                recipientIds = conversation.participants.map(id => id.toString());
            } else if (isFounder) {
                recipientIds = project.siteEngineers.map(
                    (engineerId) => engineerId.toString()
                );
            } else {
                recipientIds = [project.contractor.toString()];
            }

            // Exclude sender and remove duplicate recipients
            recipientIds = [
                ...new Set(recipientIds.filter(id => id !== userId))
            ];

            const sender = await User.findById(userId).select("name");

            // Send push notifications to recipients
            const recipients = await User.find({
                _id: { $in: recipientIds },
                organizationId,
                status: "active"
            }).select("_id role fcmToken");

            // Notification center entry for each recipient; opens the project chat.
            await saveInboxNotifications({
                io,
                organizationId,
                entries: recipients.map(recipient => ({
                    userId: recipient._id,
                    url: projectUrlForRole(recipient.role, projectId.toString(), { chat: "1" })
                })),
                type: "chat",
                title: `New message from ${sender?.name || "a teammate"}`,
                body: message.trim(),
                projectId
            });

            await Promise.allSettled(
                recipients
                    .filter(recipient => recipient.fcmToken)
                    .map(recipient =>
                        sendToUser({
                            token: recipient.fcmToken,
                            title: sender?.name || "New message",
                            body: message.trim(),
                            data: {
                                type: "chat",
                                projectId: projectId.toString(),
                                senderId: userId,
                                receiverId: recipient._id.toString(),
                                conversationId: conversation?._id.toString() || "",
                                // Opens the project page with the chat open.
                                url: projectUrlForRole(recipient.role, projectId.toString(), { chat: "1" })
                            }
                        })
                    )
            );

        } catch (error) {
            console.error("Chat socket error:", error);

            socket.emit("chat:error", {
                message: "Unable to send chat message."
            });
        }
    });

    socket.on('disconnect', () => {
        console.log('A user disconnected');
    })
})

// requiring routes
const { signin } = require('./routes/auth/createUser')
const { googleAuth } = require('./routes/auth/googleAuth');
const { messagePost } = require("./routes/message");
const { logout } = require("./routes/auth/logout");

// Credentialed CORS with an explicit origin list (no wildcard). cors() also
// answers OPTIONS preflight requests.
app.use(cors({
    origin: allowedOrigins,
    credentials: true
}))
app.use(express.json())
app.use(cookieParser())
// Reject state-changing requests from origins other than the allowed frontends.
app.use(csrfProtection)

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Health checkup for the server
/**
 * @openapi
 * /health:
 *   get:
 *     tags:
 *       - Health
 *     summary: Health check
 *     security: []
 *     responses:
 *       "200":
 *         description: Server is healthy.
 *         content:
 *           text/plain:
 *             schema:
 *               type: string
 *               example: OK
 */
app.get("/health", (req, res) => {
    res.status(200).send("OK");
});

// requiring singup and signin
// app.use('/auth', signup);
app.use('/auth', signin);
app.use('/auth', logout);

// founder activation link 
const { activation } = require("./routes/auth/activation");
app.use("/auth", activation);
app.use("/auth", password);

// requiring google auth
app.use('/auth', googleAuth);

// requiring message
app.use('/', messagePost);

// using the project and report routes
app.use('/projects', projectRoute);
app.use('/reports', reportRoute);
app.use('/project-reports', projectReportRoutes);
app.use('/labour', labourRoutes);
app.use('/chat', chatRouter);
app.use('/workers', workerRoutes);
app.use('/inventory', inventoryWorkflowRoute);

// Site Member management 
app.use("/site-members", siteMemberRoutes);

// using admin routes
app.use("/admin", adminRoutes);
app.use("/admin", adminDashboardRoutes);

// requiring tokenValidatorChecker
app.use('/token', tokenValidation);

// using the notification routes
app.use("/notification", notificationRoutes);

// Profile management
app.use("/profile", profileRoutes);

// Project asset management
app.use("/assets", assetRoutes);

// Task Category Management
app.use("/task-categories", taskCategoryRoutes);

// Task Unit Management
app.use("/task-units", taskUnitRoutes);

// Task Issue Tags (ready-made list plus custom tags)
app.use("/task-issue-tags", taskIssueTagRoutes);

// Task Management
app.use("/tasks", taskRoutes);

// for testing porpose
/**
 * @openapi
 * /ping:
 *   get:
 *     tags:
 *       - Health
 *     summary: Ping
 *     security: []
 *     responses:
 *       "200":
 *         description: Server responded.
 *         content:
 *           text/plain:
 *             schema:
 *               type: string
 *               example: OK
 */
app.get("/ping", (req, res) => {
    res.status(200).send("OK");
});

httpServer.listen(port, () => {
    console.log("Connection to backend established")
})

// Overdue task alerts and PO payment reminders: start once the DB is
// connected (io already exists)
const { startOverdueTaskJob } = require("./jobs/overdueTaskJob");
const { startPaymentReminderJob } = require("./jobs/paymentReminderJob");

// connecting to database
connectDb()
    .then(() => {
        startOverdueTaskJob(io);
        startPaymentReminderJob(io);
    })
    .catch((err) => console.error("DB connection failed, scheduled jobs not started:", err));