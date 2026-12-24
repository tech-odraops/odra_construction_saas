const multer = require("multer");

const MAX_PHOTOS = 10;
const MAX_PHOTO_SIZE = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

const parser = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, callback) => (
    ALLOWED_MIME_TYPES.includes(file.mimetype)
      ? callback(null, true)
      : callback(new Error("Only JPG, PNG and WEBP photos are allowed"))
  ),
  limits: { fileSize: MAX_PHOTO_SIZE, files: MAX_PHOTOS }
}).array("photos", MAX_PHOTOS);

// Parses optional site photos; JSON requests pass straight through.
const reportPhotoUpload = (req, res, next) => {
  if (!req.is("multipart/form-data")) return next();
  return parser(req, res, (error) => {
    if (!error) return next();
    const messages = {
      LIMIT_FILE_SIZE: "Each photo can be up to 10 MB",
      LIMIT_FILE_COUNT: `Up to ${MAX_PHOTOS} photos are allowed`,
      LIMIT_UNEXPECTED_FILE: `Up to ${MAX_PHOTOS} photos are allowed`
    };
    return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
      success: false,
      message: messages[error.code] || error.message
    });
  });
};

module.exports = reportPhotoUpload;
module.exports.MAX_PHOTO_SIZE = MAX_PHOTO_SIZE;
