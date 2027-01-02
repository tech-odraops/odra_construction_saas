const mongoose = require("mongoose");

const User = require("../models/user");
const Project = require("../models/project");
const Organization = require("../models/Organization");
const Task = require("../models/Task");
const TaskIssue = require("../models/TaskIssue");
const TaskProgress = require("../models/TaskProgress");
const Asset = require("../models/Asset");
const Labour = require("../models/Labour");
const LabourAttendance = require("../models/LabourAttendance");
const LabourPayment = require("../models/LabourPayment");
const Report = require("../models/report");
const ProjectReport = require("../models/ProjectReport");
const InventoryLocation = require("../models/InventoryLocation");
const InventoryIndent = require("../models/InventoryIndent");
const InventoryPurchaseOrder = require("../models/InventoryPurchaseOrder");
const InventoryGoodsReceipt = require("../models/InventoryGoodsReceipt");
const InventoryTransfer = require("../models/InventoryTransfer");
const InventoryStockMovement = require("../models/InventoryStockMovement");

const { emitToRooms, userRoom, projectRoom } = require("../utils/socketRooms");
const { notifyUsers, projectUrlForRole } = require("../services/notification.service");

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const listToText = (parts) => (
    parts.length <= 1
        ? parts.join("")
        : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
);

// What the Site Engineer has created in the project, and what they still own.
// A Site Engineer can leave a project only when both lists are empty.
const findProjectWork = async ({ organizationId, projectId, userId }) => {
    const locations = await InventoryLocation.find({ organizationId, projectId }).select("_id").lean();
    const locationIds = locations.map(location => location._id);
    const inLocations = { $in: locationIds };

    const [
        tasks, issues, progress, indents, purchaseOrders, receipts, transfers,
        stockEntries, reports, projectReports, labour, attendance, payments, files, ownedIndents, ownedIssues
    ] = await Promise.all([
        Task.countDocuments({ organizationId, projectId, createdBy: userId }),
        TaskIssue.countDocuments({ organizationId, projectId, raisedBy: userId }),
        TaskProgress.countDocuments({ organizationId, projectId, updatedBy: userId }),
        InventoryIndent.countDocuments({ organizationId, locationId: inLocations, requestedBy: userId, status: { $ne: "deleted" } }),
        InventoryPurchaseOrder.countDocuments({ organizationId, locationId: inLocations, createdBy: userId }),
        InventoryGoodsReceipt.countDocuments({ organizationId, locationId: inLocations, $or: [{ createdBy: userId }, { receivedBy: userId }] }),
        InventoryTransfer.countDocuments({
            organizationId,
            requestedBy: userId,
            $or: [{ sourceLocationId: inLocations }, { destinationLocationId: inLocations }]
        }),
        InventoryStockMovement.countDocuments({
            organizationId,
            createdBy: userId,
            $or: [{ projectId }, { locationId: inLocations }]
        }),
        Report.countDocuments({ organizationId, projectId, siteEngineerId: userId }),
        ProjectReport.countDocuments({ organizationId, projectId, createdBy: userId }),
        Labour.countDocuments({ organizationId, projectId, createdBy: userId }),
        LabourAttendance.countDocuments({ organizationId, projectId, markedBy: userId }),
        LabourPayment.countDocuments({ organizationId, projectId, createdBy: userId }),
        Asset.countDocuments({ organizationId, projectId, uploaderId: userId }),
        // Indents and issues must always have someone assigned.
        InventoryIndent.countDocuments({ organizationId, locationId: inLocations, assignedTo: userId, status: "open" }),
        TaskIssue.countDocuments({ organizationId, projectId, assignedTo: userId, status: { $in: ["Open", "In Progress"] } })
    ]);

    const created = [
        [tasks, "task"],
        [issues, "issue"],
        [progress, "progress update"],
        [indents, "indent"],
        [purchaseOrders, "PO"],
        [receipts, "GRN"],
        [transfers, "transfer"],
        [stockEntries, "material stock entry"],
        [reports + projectReports, "report"],
        [labour, "labour record"],
        [attendance, "attendance record"],
        [payments, "labour payment"],
        [files, "file"]
    ].filter(([count]) => count > 0).map(([count, word]) => plural(count, word));

    const owned = [
        [ownedIndents, "open indent"],
        [ownedIssues, "open issue"]
    ].filter(([count]) => count > 0).map(([count, word]) => plural(count, word));

    return { created, owned };
};

const blockedMessage = (name, { created, owned }) => {
    if (created.length) {
        return `Can't remove ${name}: they have created ${listToText(created)} in this project.`;
    }
    return `Can't remove ${name}: they still own ${listToText(owned)} in this project. Assign these to someone else first.`;
};

// Checks the Founder and loads the project and the Site Engineer on it.
const loadRemoval = async (req, res) => {
    const requesterId = req.user?.User_id;
    const organizationId = req.user?.organizationId;
    const { projectId } = req.params;
    const { userId } = req.body || {};

    if (
        !mongoose.isValidObjectId(requesterId) ||
        !mongoose.isValidObjectId(organizationId) ||
        !mongoose.isValidObjectId(projectId)
    ) {
        res.status(400).json({ success: false, message: "Invalid project or authentication information." });
        return null;
    }

    if (!mongoose.isValidObjectId(userId)) {
        res.status(400).json({ success: false, message: "A valid Site Engineer is required." });
        return null;
    }

    if (req.user.role !== "Founder") {
        res.status(403).json({ success: false, message: "Only the Founder can remove Site Engineers from a project." });
        return null;
    }

    const organization = await Organization.findOne({ _id: organizationId, status: "active" }).select("ownerId");
    if (!organization || organization.ownerId.toString() !== requesterId.toString()) {
        res.status(403).json({ success: false, message: "Only the organization's Founder can manage its projects." });
        return null;
    }

    const [requester, project, member] = await Promise.all([
        User.findOne({ _id: requesterId, organizationId, status: "active" }).select("_id name"),
        Project.findOne({ _id: projectId, organizationId, contractor: requesterId }),
        User.findOne({ _id: userId, organizationId, role: "Site Engineer" }).select("_id name email role")
    ]);

    if (!requester) {
        res.status(403).json({ success: false, message: "Your active organization membership could not be verified." });
        return null;
    }

    if (!project) {
        res.status(404).json({ success: false, message: "Project not found in your organization." });
        return null;
    }

    if (project.status === "Completed") {
        res.status(400).json({ success: false, message: "Completed projects are read only." });
        return null;
    }

    if (!member || !(project.siteEngineers || []).some(id => id.toString() === member._id.toString())) {
        res.status(404).json({ success: false, message: "This Site Engineer is not on the project." });
        return null;
    }

    return { organizationId, requester, project, member };
};

// Takes the Site Engineer off the project and its tasks (in a transaction).
const detachFromProject = async ({ organizationId, project, member, session }) => {
    await Project.updateOne(
        { _id: project._id, organizationId },
        { $pull: { siteEngineers: member._id } },
        { session }
    );
    await User.updateOne(
        { _id: member._id, organizationId },
        { $pull: { assignedProjects: project._id } },
        { session }
    );
    await Task.updateMany(
        { organizationId, projectId: project._id, assignees: member._id },
        { $pull: { assignees: member._id } },
        { session }
    );
};

const leaveProjectRooms = (io, member, project) => {
    if (!io) return;
    io.in(userRoom(member._id)).socketsLeave(projectRoom(project._id));
    emitToRooms(io, "project:unassigned", { projectId: project._id }, { userIds: [member._id] });
};

// POST /site-members/projects/:projectId/remove  { userId }
exports.removeSiteMember = async (req, res) => {
    let session;
    try {
        const loaded = await loadRemoval(req, res);
        if (!loaded) return;
        const { organizationId, requester, project, member } = loaded;

        const work = await findProjectWork({ organizationId, projectId: project._id, userId: member._id });
        if (work.created.length || work.owned.length) {
            return res.status(409).json({
                success: false,
                message: blockedMessage(member.name || "this Site Engineer", work),
                created: work.created,
                assigned: work.owned
            });
        }

        session = await mongoose.startSession();
        await session.withTransaction(() => detachFromProject({ organizationId, project, member, session }));

        const io = req.app.get("io");
        leaveProjectRooms(io, member, project);
        notifyUsers({
            io,
            organizationId,
            userIds: [member._id],
            excludeUserId: requester._id,
            type: "project_unassigned",
            title: "Removed from a project",
            body: `${requester.name || "The Founder"} removed you from ${project.title}.`,
            url: role => (role === "Site Engineer" ? "/site-engineer/projects" : "/founder/project"),
            data: { projectId: String(project._id) }
        });

        return res.status(200).json({
            success: true,
            message: `${member.name || "Site Engineer"} was removed from the project.`,
            projectId: project._id,
            memberId: member._id
        });
    } catch (error) {
        console.error("Remove Site Member Error:", error);
        return res.status(500).json({ success: false, message: "Could not remove the Site Engineer." });
    } finally {
        if (session) await session.endSession();
    }
};

// POST /site-members/projects/:projectId/move  { userId, targetProjectId }
exports.moveSiteMember = async (req, res) => {
    let session;
    try {
        const { targetProjectId } = req.body || {};
        if (!mongoose.isValidObjectId(targetProjectId)) {
            return res.status(400).json({ success: false, message: "Choose the project to move the Site Engineer to." });
        }
        if (String(targetProjectId) === String(req.params.projectId)) {
            return res.status(400).json({ success: false, message: "Choose a different project." });
        }

        const loaded = await loadRemoval(req, res);
        if (!loaded) return;
        const { organizationId, requester, project, member } = loaded;

        const memberIsActive = await User.exists({ _id: member._id, organizationId, status: "active" });
        if (!memberIsActive) {
            return res.status(400).json({ success: false, message: "Only active Site Engineers can be moved to another project." });
        }

        const target = await Project.findOne({ _id: targetProjectId, organizationId, contractor: requester._id });
        if (!target) {
            return res.status(404).json({ success: false, message: "The project to move to was not found in your organization." });
        }
        if (target.status === "Completed") {
            return res.status(400).json({ success: false, message: "You can't move a Site Engineer to a completed project." });
        }
        if ((target.siteEngineers || []).some(id => id.toString() === member._id.toString())) {
            return res.status(409).json({ success: false, message: `${member.name || "This Site Engineer"} is already on ${target.title}.` });
        }

        const work = await findProjectWork({ organizationId, projectId: project._id, userId: member._id });
        if (work.created.length || work.owned.length) {
            return res.status(409).json({
                success: false,
                message: blockedMessage(member.name || "this Site Engineer", work),
                created: work.created,
                assigned: work.owned
            });
        }

        session = await mongoose.startSession();
        await session.withTransaction(async () => {
            await detachFromProject({ organizationId, project, member, session });
            await Project.updateOne(
                { _id: target._id, organizationId },
                { $addToSet: { siteEngineers: member._id } },
                { session }
            );
            await User.updateOne(
                { _id: member._id, organizationId },
                { $addToSet: { assignedProjects: target._id } },
                { session }
            );
        });

        const io = req.app.get("io");
        leaveProjectRooms(io, member, project);
        if (io) {
            const refreshed = await Project.findById(target._id).lean();
            emitToRooms(io, "project:assigned", {
                newProject: refreshed,
                contractorName: requester.name || "Founder"
            }, { userIds: [member._id] });
        }
        notifyUsers({
            io,
            organizationId,
            userIds: [member._id],
            excludeUserId: requester._id,
            type: "project_assigned",
            title: "Moved to another project",
            body: `${requester.name || "The Founder"} moved you from ${project.title} to ${target.title}.`,
            url: role => projectUrlForRole(role, String(target._id)),
            data: { projectId: String(target._id) }
        });

        return res.status(200).json({
            success: true,
            message: `${member.name || "Site Engineer"} was moved to ${target.title}.`,
            projectId: project._id,
            targetProjectId: target._id,
            memberId: member._id
        });
    } catch (error) {
        console.error("Move Site Member Error:", error);
        return res.status(500).json({ success: false, message: "Could not move the Site Engineer." });
    } finally {
        if (session) await session.endSession();
    }
};
