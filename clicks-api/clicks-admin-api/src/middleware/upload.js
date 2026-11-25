const multer = require("multer");

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Number(process.env.UPLOAD_MAX_BYTES || 5 * 1024 * 1024), // 5MB
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      return cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
    cb(null, true);
  },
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
