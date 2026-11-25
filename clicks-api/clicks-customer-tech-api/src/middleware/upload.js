const multer = require("multer");

const storage = multer.memoryStorage();

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const MAX_FILE_BYTES = Number(process.env.UPLOAD_MAX_BYTES || 5 * 1024 * 1024); // 5MB

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) {
      return cb(null, true);
    }
    const name = file.originalname || "";
    // Flutter / Android photo pickers often send application/octet-stream
    // (or image/jpg) instead of a real image MIME.
    if (
      file.mimetype === "application/octet-stream" ||
      file.mimetype === "image/jpg" ||
      file.mimetype === "image/heic" ||
      file.mimetype === "image/heif"
    ) {
      if (/\.png$/i.test(name) || file.fieldname === "signature") {
        file.mimetype = "image/png";
        return cb(null, true);
      }
      if (/\.webp$/i.test(name)) {
        file.mimetype = "image/webp";
        return cb(null, true);
      }
      if (/\.gif$/i.test(name)) {
        file.mimetype = "image/gif";
        return cb(null, true);
      }
      if (/\.(jpe?g|heic|heif)$/i.test(name) || file.fieldname === "homeHero") {
        file.mimetype = "image/jpeg";
        return cb(null, true);
      }
    }
    return cb(new Error(`Unsupported file type: ${file.mimetype}`));
  },
});

/**
 * Wrap an upload middleware so a refused file answers with a reason the app
 * can show, instead of falling through to the generic 500 handler.
 *   too large        -> 413 { code: "FILE_TOO_LARGE", field }
 *   wrong file type  -> 400 { code: "UNSUPPORTED_FILE_TYPE" }
 *   other upload fault -> 400 { code: "UPLOAD_REFUSED" }
 */
upload.withClearErrors = (middleware) => (req, res, next) =>
  middleware(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") {
      const mb = Math.floor(MAX_FILE_BYTES / (1024 * 1024));
      return res.status(413).json({
        error: `A photo is too large. Each photo must be under ${mb} MB.`,
        code: "FILE_TOO_LARGE",
        field: err.field || null,
      });
    }
    if (/^Unsupported file type/.test(err.message || "")) {
      return res.status(400).json({
        error: "That file type is not accepted. Use a JPG or PNG photo.",
        code: "UNSUPPORTED_FILE_TYPE",
      });
    }
    if (err.name === "MulterError") {
      return res.status(400).json({
        error: "The upload was refused. Please choose the photos again.",
        code: "UPLOAD_REFUSED",
        details: err.message,
      });
    }
    return next(err);
  });

/**
 * multer waits on the request's own stream, and whatever runs after it can
 * come back outside the request's market. Every middleware it hands out is
 * wrapped so the handlers that follow are inside the market again.
 */
function scopeKeeping(instance) {
  const { keepCountryScope } = require("../../../clicks-shared/utils/countryContext");
  const wrapped = {};
  for (const method of ["single", "array", "fields", "any", "none"]) {
    wrapped[method] = (...args) => keepCountryScope(instance[method](...args));
  }
  // Helpers hung on the instance (withClearErrors and the like) stay available.
  for (const key of Object.keys(instance)) {
    if (!(key in wrapped)) wrapped[key] = instance[key];
  }
  return wrapped;
}

module.exports = scopeKeeping(upload);
