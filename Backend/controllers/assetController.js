const mongoose = require("mongoose");
const path = require("path");

const Asset = require("../models/Asset");
const AssetFolder = require("../models/AssetFolder");
const { ensureOrganizationDefaultsSafely } = require("../utils/organizationDefaults");
const Organization = require("../models/Organization");
const Project = require("../models/project");
const Task = require("../models/Task");
const User = require("../models/user");
const {
    deleteImage,
    getImageBuffer,
    getImageUrl,
    uploadFile,
    uploadImageWithThumbnail
} = require("../services/s3Service");

const FILE_TYPE_BY_EXTENSION = {
    ".pdf": "pdf",
    ".xlsx": "xlsx",
    ".docx": "docx",
    ".txt": "text",
    ".md": "md"
};
// Images have no stored type, so they are filtered by the uploaded file's name.
const IMAGE_NAME_PATTERNS = {
    jpg: /\.jpe?g$/i,
    png: /\.png$/i,
    webp: /\.webp$/i
};
const FILE_MIME_BY_EXTENSION = {
    ".pdf": ["application/pdf"],
    ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ".txt": ["text/plain"],
    ".md": ["text/markdown", "text/plain"]
};
const ASSET_SORTS = {
    newest: { createdAt: -1, _id: -1 },
    name: { originalName: 1, _id: 1 },
    size: { sizeMB: -1, _id: -1 }
};
const MAX_ASSET_IMAGE_SIZE = 10 * 1024 * 1024;

const parseTags = (value) => {
    if (value === undefined) return [];

    let tags = value;
    if (typeof value === "string") {
        try {
            tags = JSON.parse(value);
        } catch {
            throw Object.assign(new Error("Tags must be a JSON array of strings."), {
                statusCode: 400
            });
        }
    }

    if (!Array.isArray(tags) || tags.length > 20 ||
        tags.some(tag => typeof tag !== "string" || !tag.trim() || tag.trim().length > 50)) {
        throw Object.assign(new Error("Tags must contain up to 20 non-empty strings of at most 50 characters."), {
            statusCode: 400
        });
    }

    return [...new Set(tags.map(tag => tag.trim()))];
};

const isValidImageContent = (file) => {
    const buffer = file?.buffer;
    if (!Buffer.isBuffer(buffer)) return false;

    if (file.mimetype === "image/jpeg") {
        return buffer.length >= 3 &&
            buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (file.mimetype === "image/png") {
        return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
        ]));
    }
    if (file.mimetype === "image/webp") {
        return buffer.length >= 12 &&
            buffer.toString("ascii", 0, 4) === "RIFF" &&
            buffer.toString("ascii", 8, 12) === "WEBP";
    }
    return false;
};

const isValidFileContent = (file, extension) => {
    const buffer = file?.buffer;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;

    if (extension === ".pdf") {
        return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    }
    if (extension === ".xlsx" || extension === ".docx") {
        return buffer.length >= 4 &&
            buffer[0] === 0x50 && buffer[1] === 0x4b &&
            buffer[2] === 0x03 && buffer[3] === 0x04;
    }

    const text = buffer.toString("utf8");
    return !text.includes("\u0000") && Buffer.from(text, "utf8").equals(buffer);
};

const findAccessibleProject = async (projectId, user) => {
    const project = await Project.findOne({
        _id: projectId,
        organizationId: user.organizationId
    }).select("contractor siteEngineers");

    if (!project) {
        return { error: { status: 404, message: "Project not found." } };
    }

    if (user.role === "Founder") {
        const organization = await Organization.findOne({
            _id: user.organizationId,
            ownerId: user.User_id,
            status: "active"
        }).select("_id");

        if (!organization || project.contractor.toString() !== user.User_id) {
            return { error: { status: 403, message: "You cannot access this project." } };
        }
    } else if (
        user.role !== "Site Engineer" ||
        !project.siteEngineers.some(engineerId => engineerId.toString() === user.User_id)
    ) {
        return { error: { status: 403, message: "You are not assigned to this project." } };
    }

    return { project };
};

const findAccessibleProjects = async (user) => {
    const filter = { organizationId: user.organizationId };

    if (user.role === "Founder") {
        const organization = await Organization.findOne({
            _id: user.organizationId,
            ownerId: user.User_id,
            status: "active"
        }).select("_id");

        if (!organization) {
            return { error: { status: 403, message: "You cannot access these projects." } };
        }
        filter.contractor = user.User_id;
    } else if (user.role === "Site Engineer") {
        filter.siteEngineers = user.User_id;
    } else {
        return { error: { status: 403, message: "You cannot access these projects." } };
    }

    return { projects: await Project.find(filter).select("_id title") };
};

const checkTaskAccess = async (taskId, project, user) => {
    if (!taskId) return { task: null };

    const task = await Task.findOne({
        _id: taskId,
        projectId: project._id,
        organizationId: user.organizationId
    }).select("assignees");

    if (!task) {
        return { error: { status: 404, message: "Task not found in this project." } };
    }

    if (user.role === "Site Engineer" &&
        !task.assignees.some(assigneeId => assigneeId.toString() === user.User_id)) {
        return { error: { status: 403, message: "You are not assigned to this task." } };
    }

    return { task };
};

const toAssetResponse = async (asset) => {
    const response = {
        assetId: asset._id,
        assetType: asset.assetType,
        originalName: asset.originalName,
        projectId: asset.projectId,
        taskId: asset.taskId,
        folderId: asset.folderId || null,
        uploaderId: asset.uploaderId,
        projectFounderId: asset.projectFounderId,
        tags: asset.tags,
        sizeMB: asset.sizeMB,
        uploadedOn: asset.uploadedOn
    };

    if (asset.assetType === "file") {
        response.fileType = asset.fileType;
        response.fileUrl = await getImageUrl(asset.fileKey);
    } else {
        response.imageUrl = await getImageUrl(asset.imageKey);
        response.thumbnailUrl = asset.imageThumbnailKey
            ? await getImageUrl(asset.imageThumbnailKey)
            : null;
    }

    return response;
};

const validateAssetContext = async (req, res) => {
    const { projectId, taskId } = req.body || {};
    if (!mongoose.isValidObjectId(projectId)) {
        res.status(400).json({
            success: false,
            message: "A valid projectId is required."
        });
        return null;
    }
    if (taskId && !mongoose.isValidObjectId(taskId)) {
        res.status(400).json({
            success: false,
            message: "taskId must be a valid ID."
        });
        return null;
    }

    const access = await findAccessibleProject(projectId, req.user);
    if (access.error) {
        res.status(access.error.status).json({
            success: false,
            message: access.error.message
        });
        return null;
    }

    const taskAccess = await checkTaskAccess(taskId, access.project, req.user);
    if (taskAccess.error) {
        res.status(taskAccess.error.status).json({
            success: false,
            message: taskAccess.error.message
        });
        return null;
    }

    let tags;
    try {
        tags = parseTags(req.body.tags);
    } catch (error) {
        res.status(error.statusCode || 400).json({
            success: false,
            message: error.message
        });
        return null;
    }

    return {
        project: access.project,
        task: taskAccess.task,
        tags
    };
};

exports.uploadAsset = async (req, res) => {
    let uploadedKeys = [];

    try {
        const user = req.user;
        if (!req.file || !isValidImageContent(req.file)) {
            return res.status(400).json({
                success: false,
                message: "A valid JPG, PNG or WEBP image is required."
            });
        }
        const context = await validateAssetContext(req, res);
        if (!context) return;

        const upload = await uploadImageWithThumbnail({
            file: req.file,
            folder: `organizations/${user.organizationId}/projects/${context.project._id}/assets`,
            maxFileSize: MAX_ASSET_IMAGE_SIZE,
            thumbnailSize: 512,
            thumbnailQuality: 75
        });
        uploadedKeys = [upload.key, upload.thumbnailKey];

        const asset = await Asset.create({
            assetType: "image",
            imageKey: upload.key,
            imageThumbnailKey: upload.thumbnailKey,
            originalName: req.file.originalname,
            projectId: context.project._id,
            taskId: context.task?._id || null,
            uploaderId: user.User_id,
            projectFounderId: context.project.contractor,
            organizationId: user.organizationId,
            tags: context.tags,
            sizeMB: req.file.size / (1024 * 1024),
            uploadedOn: new Date()
        });

        uploadedKeys = [];
        return res.status(201).json({
            success: true,
            message: "Asset uploaded successfully.",
            asset: await toAssetResponse(asset)
        });
    } catch (error) {
        console.error("Upload asset error:", error);

        if (uploadedKeys.length) {
            const cleanup = await Promise.allSettled(uploadedKeys.map(deleteImage));
            cleanup.filter(result => result.status === "rejected")
                .forEach(result => console.error("Uploaded asset cleanup failed:", result.reason));
        }

        return res.status(500).json({
            success: false,
            message: "Could not upload asset."
        });
    }
};

exports.uploadFileAsset = async (req, res) => {
    let uploadedKey = null;

    try {
        const file = req.file;
        const extension = file?.originalname
            ? path.extname(file.originalname).toLowerCase()
            : "";
        const fileType = FILE_TYPE_BY_EXTENSION[extension];
        if (!file || !fileType ||
            !FILE_MIME_BY_EXTENSION[extension].includes(file.mimetype) ||
            !isValidFileContent(file, extension)) {
            return res.status(400).json({
                success: false,
                message: "A valid PDF, XLSX, DOCX, TXT or MD file is required."
            });
        }

        const context = await validateAssetContext(req, res);
        if (!context) return;

        const folderId = req.body.folderId || null;
        if (folderId) {
            const folder = mongoose.isValidObjectId(folderId) &&
                await AssetFolder.exists({ _id: folderId, organizationId: req.user.organizationId });
            if (!folder) {
                return res.status(404).json({ success: false, message: "Folder not found." });
            }
        }

        const { key } = await uploadFile({
            file,
            folder: `organizations/${req.user.organizationId}/projects/${context.project._id}/assets`
        });
        uploadedKey = key;

        const asset = await Asset.create({
            assetType: "file",
            fileKey: key,
            fileType,
            folderId,
            originalName: file.originalname,
            projectId: context.project._id,
            taskId: context.task?._id || null,
            uploaderId: req.user.User_id,
            projectFounderId: context.project.contractor,
            organizationId: req.user.organizationId,
            tags: context.tags,
            sizeMB: file.size / (1024 * 1024),
            uploadedOn: new Date()
        });

        uploadedKey = null;
        return res.status(201).json({
            success: true,
            message: "File uploaded successfully.",
            asset: await toAssetResponse(asset)
        });
    } catch (error) {
        console.error("Upload asset file error:", error);
        if (uploadedKey) {
            try {
                await deleteImage(uploadedKey);
            } catch (cleanupError) {
                console.error("Uploaded asset file cleanup failed:", cleanupError);
            }
        }
        return res.status(500).json({
            success: false,
            message: "Could not upload file."
        });
    }
};

exports.listAssets = async (req, res) => {
    try {
        const { projectId, taskId, folderId } = req.query;
        const page = req.query.page === undefined ? 1 : Number(req.query.page);
        const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
        const { assetType, fileType, search, sort = "newest" } = req.query;

        if ((projectId && !mongoose.isValidObjectId(projectId)) ||
            (taskId && !mongoose.isValidObjectId(taskId)) ||
            (folderId && folderId !== "none" && !mongoose.isValidObjectId(folderId)) ||
            !Number.isInteger(page) || page < 1 ||
            !Number.isInteger(limit) || limit < 1 || limit > 100 ||
            (assetType && !["image", "file"].includes(assetType)) ||
            (fileType && ![...Object.values(FILE_TYPE_BY_EXTENSION), ...Object.keys(IMAGE_NAME_PATTERNS)].includes(fileType)) ||
            typeof sort !== "string" || !Object.hasOwn(ASSET_SORTS, sort) ||
            (search !== undefined &&
                (typeof search !== "string" || search.length > 100))) {
            return res.status(400).json({
                success: false,
                message: "Invalid projectId, taskId, folderId, assetType, fileType, search, sort, page, or limit."
            });
        }

        let projects;
        if (projectId) {
            const access = await findAccessibleProject(projectId, req.user);
            if (access.error) {
                return res.status(access.error.status).json({
                    success: false,
                    message: access.error.message
                });
            }
            projects = [access.project];
        } else {
            const access = await findAccessibleProjects(req.user);
            if (access.error) {
                return res.status(access.error.status).json({
                    success: false,
                    message: access.error.message
                });
            }
            projects = access.projects;
        }

        if (taskId) {
            const task = await Task.findOne({
                _id: taskId,
                organizationId: req.user.organizationId
            }).select("projectId");

            if (!task) {
                return res.status(404).json({
                    success: false,
                    message: "Task not found."
                });
            }

            let project = projects.find(
                item => item._id.toString() === task.projectId.toString()
            );
            if (!project && !projectId) {
                const access = await findAccessibleProject(task.projectId, req.user);
                if (access.error) {
                    return res.status(access.error.status).json({
                        success: false,
                        message: access.error.message
                    });
                }
                project = access.project;
                projects = [project];
            }
            if (!project) {
                return res.status(404).json({
                    success: false,
                    message: "Task not found in this project."
                });
            }

            const taskAccess = await checkTaskAccess(taskId, project, req.user);
            if (taskAccess.error) {
                return res.status(taskAccess.error.status).json({
                    success: false,
                    message: taskAccess.error.message
                });
            }
        }

        if (projects.length === 0) {
            return res.status(200).json({
                success: true,
                assets: [],
                total: 0,
                page,
                limit
            });
        }

        const filter = {
            organizationId: req.user.organizationId,
            projectId: { $in: projects.map(project => project._id) }
        };
        if (taskId) filter.taskId = taskId;
        // null also matches files saved before folders existed.
        if (folderId) filter.folderId = folderId === "none" ? null : folderId;
        if (assetType) filter.assetType = assetType;
        if (Object.hasOwn(IMAGE_NAME_PATTERNS, fileType || "")) {
            filter.originalName = IMAGE_NAME_PATTERNS[fileType];
        } else if (fileType) {
            filter.fileType = fileType;
        }
        if (search) {
            const searchPattern = new RegExp(
                search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
                "i"
            );
            filter.$or = [
                { originalName: searchPattern },
                { tags: searchPattern },
            ];
        }

        const query = Asset.find(filter);
        // Without this, "beam" would come after "Zone".
        if (sort === "name") query.collation({ locale: "en", strength: 2 });
        const [assets, total] = await Promise.all([
            query
                .sort(ASSET_SORTS[sort])
                .skip((page - 1) * limit)
                .limit(limit),
            Asset.countDocuments(filter)
        ]);

        const uploaders = assets.length
            ? await User.find({ _id: { $in: assets.map(asset => asset.uploaderId) } }).select("name").lean()
            : [];
        const uploaderNames = new Map(uploaders.map(user => [String(user._id), user.name]));

        return res.status(200).json({
            success: true,
            assets: await Promise.all(assets.map(async (asset) => ({
                ...await toAssetResponse(asset),
                uploaderName: uploaderNames.get(String(asset.uploaderId)) || null
            }))),
            total,
            page,
            limit
        });
    } catch (error) {
        console.error("List assets error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not fetch assets."
        });
    }
};

// Loads an asset of a project the user can access. Changing it is for the Founder or its uploader.
const findAsset = async (assetId, user, { toChange = false } = {}) => {
    const asset = mongoose.isValidObjectId(assetId)
        ? await Asset.findOne({ _id: assetId, organizationId: user.organizationId })
        : null;
    if (!asset) return { error: { status: 404, message: "Asset not found." } };
    const access = await findAccessibleProject(asset.projectId, user);
    if (access.error) return { error: access.error };
    if (toChange && user.role === "Site Engineer" && asset.uploaderId.toString() !== user.User_id) {
        return { error: { status: 403, message: "Only the uploader or project Founder can change this file." } };
    }
    return { asset };
};

// The extension always stays the same, so the name keeps matching the content.
exports.renameAsset = async (req, res) => {
    try {
        const { asset, error } = await findAsset(req.params.assetId, req.user, { toChange: true });
        if (error) return res.status(error.status).json({ success: false, message: error.message });
        if (asset.assetType !== "file") {
            return res.status(400).json({ success: false, message: "Only files can be renamed." });
        }
        const extension = path.extname(asset.originalName || "") ||
            Object.keys(FILE_TYPE_BY_EXTENSION).find(key => FILE_TYPE_BY_EXTENSION[key] === asset.fileType);
        let name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        if (name.toLowerCase().endsWith(extension.toLowerCase())) name = name.slice(0, -extension.length).trim();
        if (!name || /[\\/:*?"<>|\u0000-\u001f]/.test(name) || name.length + extension.length > 255) {
            return res.status(400).json({
                success: false,
                message: "Enter a file name without any of these characters: \\ / : * ? \" < > |"
            });
        }
        asset.originalName = `${name}${extension}`;
        await asset.save();
        return res.status(200).json({ success: true, originalName: asset.originalName });
    } catch (error) {
        console.error("Rename asset error:", error);
        return res.status(500).json({ success: false, message: "Could not rename the file." });
    }
};

// Sends the file itself, so the browser can share it. Signed URLs expire and can't be read by scripts.
exports.downloadAsset = async (req, res) => {
    try {
        const { asset, error } = await findAsset(req.params.assetId, req.user);
        if (error) return res.status(error.status).json({ success: false, message: error.message });
        if (asset.assetType !== "file") {
            return res.status(400).json({ success: false, message: "Only files can be downloaded here." });
        }
        const { buffer } = await getImageBuffer(asset.fileKey);
        const extension = Object.keys(FILE_TYPE_BY_EXTENSION).find(key => FILE_TYPE_BY_EXTENSION[key] === asset.fileType);
        res.setHeader("Content-Type", FILE_MIME_BY_EXTENSION[extension][0]);
        res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(asset.originalName || `file${extension}`)}`);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store");
        return res.status(200).send(buffer);
    } catch (error) {
        console.error("Download asset error:", error);
        return res.status(500).json({ success: false, message: "Could not download the file." });
    }
};

const readFolderName = (value) => {
    const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
    return name && name.length <= 60 ? name : null;
};

const toFolderResponse = (folder, { count = 0, sizeMB = 0 } = {}) => ({
    folderId: folder._id,
    name: folder.name,
    createdBy: folder.createdBy,
    isDefault: Boolean(folder.isDefault),
    fileCount: count,
    totalSizeMB: sizeMB
});

const folderError = (res, error, message) => {
    if (error.code === 11000) {
        return res.status(409).json({ success: false, message: "A folder with this name already exists." });
    }
    console.error(`${message}:`, error);
    return res.status(500).json({ success: false, message });
};

// Loads a folder of the user's organization that they may rename or delete.
const findManageableFolder = async (folderId, user) => {
    const access = await findAccessibleProjects(user);
    if (access.error) return { error: { status: 403, message: "You cannot manage these folders." } };
    const folder = mongoose.isValidObjectId(folderId)
        ? await AssetFolder.findOne({ _id: folderId, organizationId: user.organizationId })
        : null;
    if (!folder) return { error: { status: 404, message: "Folder not found." } };
    if (user.role !== "Founder" && folder.createdBy.toString() !== user.User_id) {
        return { error: { status: 403, message: "Only the folder's creator or the Founder can change it." } };
    }
    return { folder };
};

// File counts cover only the projects the user can access, or the one given as projectId.
exports.listFolders = async (req, res) => {
    try {
        const { projectId } = req.query;
        if (projectId && !mongoose.isValidObjectId(projectId)) {
            return res.status(400).json({ success: false, message: "Invalid projectId." });
        }
        const access = projectId
            ? await findAccessibleProject(projectId, req.user)
            : await findAccessibleProjects(req.user);
        if (access.error) {
            return res.status(access.error.status).json({ success: false, message: access.error.message });
        }
        await ensureOrganizationDefaultsSafely(req.user.organizationId);
        const projects = projectId ? [access.project] : access.projects;
        const [folders, counts] = await Promise.all([
            AssetFolder.find({ organizationId: req.user.organizationId }).sort({ createdAt: 1, _id: 1 }),
            // aggregate() doesn't cast strings to ObjectIds.
            Asset.aggregate([
                {
                    $match: {
                        organizationId: new mongoose.Types.ObjectId(String(req.user.organizationId)),
                        projectId: { $in: projects.map(project => project._id) },
                        assetType: "file",
                        folderId: { $ne: null }
                    }
                },
                { $group: { _id: "$folderId", count: { $sum: 1 }, sizeMB: { $sum: "$sizeMB" } } }
            ])
        ]);
        const totalsById = new Map(counts.map(item => [String(item._id), item]));
        return res.status(200).json({
            success: true,
            folders: folders.map(folder => toFolderResponse(folder, totalsById.get(String(folder._id))))
        });
    } catch (error) {
        return folderError(res, error, "Could not fetch folders.");
    }
};

exports.createFolder = async (req, res) => {
    try {
        const name = readFolderName(req.body?.name);
        if (!name) {
            return res.status(400).json({ success: false, message: "Folder name is required and can have up to 60 characters." });
        }
        const access = await findAccessibleProjects(req.user);
        if (access.error) {
            return res.status(access.error.status).json({ success: false, message: "You cannot create folders." });
        }
        const folder = await AssetFolder.create({
            organizationId: req.user.organizationId,
            name,
            nameKey: name.toLowerCase(),
            createdBy: req.user.User_id
        });
        return res.status(201).json({ success: true, folder: toFolderResponse(folder) });
    } catch (error) {
        return folderError(res, error, "Could not create the folder.");
    }
};

exports.renameFolder = async (req, res) => {
    try {
        const name = readFolderName(req.body?.name);
        if (!name) {
            return res.status(400).json({ success: false, message: "Folder name is required and can have up to 60 characters." });
        }
        const { folder, error } = await findManageableFolder(req.params.folderId, req.user);
        if (error) return res.status(error.status).json({ success: false, message: error.message });
        folder.name = name;
        folder.nameKey = name.toLowerCase();
        await folder.save();
        return res.status(200).json({ success: true, message: "Folder renamed." });
    } catch (error) {
        return folderError(res, error, "Could not rename the folder.");
    }
};

// Files are kept; they only leave the folder.
exports.deleteFolder = async (req, res) => {
    try {
        const { folder, error } = await findManageableFolder(req.params.folderId, req.user);
        if (error) return res.status(error.status).json({ success: false, message: error.message });
        await Asset.updateMany(
            { organizationId: req.user.organizationId, folderId: folder._id },
            { $set: { folderId: null } }
        );
        await folder.deleteOne();
        return res.status(200).json({ success: true, message: "Folder deleted." });
    } catch (error) {
        return folderError(res, error, "Could not delete the folder.");
    }
};

exports.deleteAsset = async (req, res) => {
    try {
        const { assetId } = req.params;
        if (!mongoose.isValidObjectId(assetId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid asset ID."
            });
        }

        const asset = await Asset.findOne({
            _id: assetId,
            organizationId: req.user.organizationId
        });
        if (!asset) {
            return res.status(404).json({
                success: false,
                message: "Asset not found."
            });
        }

        const access = await findAccessibleProject(asset.projectId, req.user);
        if (access.error) {
            return res.status(access.error.status).json({
                success: false,
                message: access.error.message
            });
        }
        if (req.user.role === "Site Engineer" &&
            asset.uploaderId.toString() !== req.user.User_id) {
            return res.status(403).json({
                success: false,
                message: "Only the uploader or project Founder can delete this asset."
            });
        }

        try {
            await deleteImage(asset.fileKey || asset.imageKey);
            if (asset.imageThumbnailKey) await deleteImage(asset.imageThumbnailKey);
        } catch (error) {
            console.error("Delete asset from S3 error:", error);
            return res.status(502).json({
                success: false,
                message: "Could not delete the asset from storage. Please retry."
            });
        }

        await asset.deleteOne();
        return res.status(200).json({
            success: true,
            message: "Asset deleted successfully."
        });
    } catch (error) {
        console.error("Delete asset error:", error);
        return res.status(500).json({
            success: false,
            message: "Could not delete asset."
        });
    }
};
