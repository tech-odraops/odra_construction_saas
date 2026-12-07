const multer = require("multer");

const IMAGE_AND_PDF_MAX_SIZE = 10 * 1024 * 1024;
const VIDEO_MAX_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 10;

const ALLOWED_MIME_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "application/pdf"
]);

const maxSizeFor = (mimeType) => (mimeType.startsWith("video/") ? VIDEO_MAX_SIZE : IMAGE_AND_PDF_MAX_SIZE);

const parser = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, callback) => (
        ALLOWED_MIME_TYPES.has(file.mimetype)
            ? callback(null, true)
            : callback(new Error("Attachments must be images, videos or PDF files."), false)
    ),
    limits: { fileSize: VIDEO_MAX_SIZE, files: MAX_FILES }
}).array("attachments", MAX_FILES);

// Parses up to 10 attachments; images and PDF up to 10 MB, videos up to 50 MB.
const inventoryAttachmentUpload = (req, res, next) => {
    if (!req.is("multipart/form-data")) return next();
    parser(req, res, (error) => {
        if (!error) {
            const oversized = (req.files || []).find((file) => file.size > maxSizeFor(file.mimetype));
            if (!oversized) return next();
            return res.status(413).json({
                success: false,
                message: `${oversized.originalname} is too large. Images and PDF may be up to 10 MB, videos up to 50 MB.`
            });
        }
        const tooMany = error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE";
        return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
            success: false,
            message: tooMany ? `Up to ${MAX_FILES} attachments are allowed.` : error.message
        });
    });
};

module.exports = inventoryAttachmentUpload;
module.exports.MAX_FILES = MAX_FILES;
module.exports.ALLOWED_MIME_TYPES = ALLOWED_MIME_TYPES;
