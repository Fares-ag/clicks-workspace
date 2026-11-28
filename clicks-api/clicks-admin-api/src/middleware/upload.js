const multer = require("multer");

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const MAX_FILE_BYTES = Number(process.env.UPLOAD_MAX_BYTES || 5 * 1024 * 1024); // 5MB

/**
 * Without file storage a picture is kept inside the database record, as text.
 * A technician carries up to five of them (photo, two permit sides, two licence
 * sides) and a MongoDB record holds at most 16 MB, so each is capped well
 * below the upload limit.
 */
const INLINE_MAX_BYTES = Number(process.env.UPLOAD_INLINE_MAX_BYTES || 2 * 1024 * 1024); // 2MB

function megabytes(bytes) {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

/** An upload this API refuses, answered as a 400 the website can show as is. */
function uploadRefusal(message, code, field) {
  const err = new Error(message);
  err.uploadRefusal = true;
  err.status = 400;
  err.body = { message, code, ...(field ? { field } : {}) };
  return err;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      return cb(
        uploadRefusal(
          `"${file.originalname || file.fieldname}" is not a picture or PDF. Use a JPG, PNG, WEBP, GIF or PDF file.`,
          "UNSUPPORTED_FILE_TYPE",
          file.fieldname
        )
      );
    }
    cb(null, true);
  },
});

/**
 * The answer for an upload multer (or the type check above) refused, or null
 * for any other error. These used to reach the shared error handler, which
 * answers "Internal server error" with a 500, so a wrong field name or a large
 * photo looked like a server fault and the whole form was lost.
 */
function uploadErrorBody(err) {
  if (!err) return null;
  if (err.uploadRefusal) return err.body;
  if (!(err instanceof multer.MulterError)) return null;
  const field = err.field || undefined;
  switch (err.code) {
    case "LIMIT_FILE_SIZE":
      return {
        message: `A file is too large. Each file can be up to ${megabytes(MAX_FILE_BYTES)}.`,
        code: "FILE_TOO_LARGE",
        field,
      };
    case "LIMIT_UNEXPECTED_FILE":
      return {
        message: `This form does not take a file called "${err.field}".`,
        code: "UNEXPECTED_FILE_FIELD",
        field,
      };
    case "LIMIT_FILE_COUNT":
      return { message: "Too many files in one upload.", code: "TOO_MANY_FILES", field };
    default:
      return { message: `The upload was refused: ${err.message}.`, code: err.code || "UPLOAD_REFUSED", field };
  }
}

/** Answers a refused upload with a readable 400; any other error goes on as before. */
function withReadableErrors(middleware) {
  return function readableUploadErrors(req, res, next) {
    middleware(req, res, (err) => {
      if (!err) return next();
      const body = uploadErrorBody(err);
      if (body) return res.status(400).json(body);
      return next(err);
    });
  };
}

/**
 * multer waits on the request's own stream, and whatever runs after it can
 * come back outside the request's market. Every middleware it hands out is
 * wrapped so the handlers that follow are inside the market again.
 */
function scopeKeeping(instance) {
  const { keepCountryScope } = require("../../../clicks-shared/utils/countryContext");
  const wrapped = {};
  for (const method of ["single", "array", "fields", "any", "none"]) {
    wrapped[method] = (...args) => keepCountryScope(withReadableErrors(instance[method](...args)));
  }
  // Helpers hung on the instance (withClearErrors and the like) stay available.
  for (const key of Object.keys(instance)) {
    if (!(key in wrapped)) wrapped[key] = instance[key];
  }
  return wrapped;
}

function hasFileStorage() {
  return !!(process.env.AZURE_STORAGE_CONNECTION_STRING && process.env.AZURE_BLOB_CONTAINER);
}

function inlinePicture(file) {
  if (file.size > INLINE_MAX_BYTES) {
    throw uploadRefusal(
      `"${file.originalname || file.fieldname}" is ${megabytes(file.size)}. Pictures up to ${megabytes(
        INLINE_MAX_BYTES
      )} can be saved: please use a smaller or compressed picture.`,
      "PICTURE_TOO_LARGE",
      file.fieldname
    );
  }
  return `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
}

/**
 * Saves one uploaded file and returns the address to store on the record.
 *
 * Production has no file storage configured (no AZURE_* variables), so
 * uploadBufferToAzure threw "Azure Blob Storage is not configured" and every
 * technician or vehicle document added from the website failed with a 500.
 * Pictures are now kept inside the record as a data: address, the way the
 * technician app's own uploads already are; a PDF needs real file storage and
 * is refused with a 400 that says so. With storage configured, files go there
 * as before, and a picture falls back to the record if the upload fails.
 */
async function storeUpload(file, blobName) {
  if (!file?.buffer) {
    throw uploadRefusal("The uploaded file was empty.", "EMPTY_FILE", file?.fieldname);
  }
  const isPicture = String(file.mimetype || "").startsWith("image/");
  if (hasFileStorage()) {
    try {
      const { uploadBufferToAzure } = require("../utils/azureStorage");
      return await uploadBufferToAzure(file.buffer, blobName, file.mimetype);
    } catch (err) {
      if (!isPicture) throw err;
      console.error("File storage upload failed; keeping the picture in the record:", err.message);
    }
  }
  if (isPicture) return inlinePicture(file);
  throw uploadRefusal(
    `"${file.originalname || file.fieldname}" is a PDF. PDF files cannot be saved yet: upload a photo or scan as a JPG or PNG picture.`,
    "FILE_STORAGE_UNAVAILABLE",
    file.fieldname
  );
}

module.exports = Object.assign(scopeKeeping(upload), {
  storeUpload,
  uploadErrorBody,
  uploadRefusal,
  INLINE_MAX_BYTES,
  MAX_FILE_BYTES,
});
