const multer = require("multer");

const storage = multer.memoryStorage();

const ALLOWED_MIME = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "application/octet-stream",
]);

const uploadXlsx = multer({
  storage,
  limits: {
    fileSize: Number(process.env.IMPORT_XLSX_MAX_BYTES || 20 * 1024 * 1024), // 20MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || "").toLowerCase();
    const isXlsx = name.endsWith(".xlsx") || name.endsWith(".xls");
    if (isXlsx && (ALLOWED_MIME.has(file.mimetype) || file.mimetype === "application/octet-stream")) {
      return cb(null, true);
    }
    if (ALLOWED_MIME.has(file.mimetype) && isXlsx) {
      return cb(null, true);
    }
    return cb(new Error("Only Excel files (.xlsx) are allowed"));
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

module.exports = scopeKeeping(uploadXlsx);
