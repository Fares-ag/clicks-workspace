const Vehicle = require("../models/Vehicle");
const Technician = require("../models/Technician");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { storeUpload } = require("../middleware/upload");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

// The models' own mongoose, for id checks.
const mongoose = Vehicle.base;

/**
 * Assigning a technician changes both sides of the link; that lives with the
 * technician routes (linkVehicleToTechnician and friends). Required when used:
 * the technician controller does not load this file, so there is no cycle.
 */
function technicianLinks() {
  return require("./technicianController");
}

/**
 * What PUT /api/vehicles/:id may write. It used to save the whole body, so any
 * field could be set, the market (countryCode) included. assignedTechnician is
 * handled apart, through the link functions.
 */
const EDITABLE_FIELDS = [
  "make",
  "model",
  "type",
  "year",
  "plateNumber",
  "vinNumber",
  "color",
  "estimaraExpiration",
];
const VEHICLE_FILE_FIELDS = ["vehicleImage", "estimaraFront", "estimaraBack"];

/** The technician as a vehicle answer shows them: never the whole record. */
const TECHNICIAN_SUMMARY = "firstName lastName email phone profilePicture currentStatus";

function editableFieldsFrom(body = {}) {
  const out = {};
  for (const field of EDITABLE_FIELDS) {
    if (body[field] === undefined) continue;
    const value = typeof body[field] === "string" ? body[field].trim() : body[field];
    if (field === "estimaraExpiration" || field === "type") {
      // Optional fields can be cleared.
      out[field] = value === "" || value === "null" ? null : value;
    } else if (value !== "" && value !== null) {
      out[field] = value;
    }
  }
  return out;
}

async function storeVehicleFiles(files, prefix) {
  const stored = {};
  for (const field of VEHICLE_FILE_FIELDS) {
    const file = files?.[field]?.[0];
    if (!file) continue;
    const ext = String(file.originalname || "").split(".").pop() || "bin";
    stored[field] = await storeUpload(file, `vehicle-docs/${prefix}_${field}_${Date.now()}.${ext}`);
  }
  return stored;
}

/**
 * A plate or VIN already on another vehicle, in any market: both are unique
 * across the whole database, so a clash in another market still fails the save.
 */
async function duplicateOf({ plateNumber, vinNumber }, exceptId) {
  const checks = [
    ["plateNumber", plateNumber, "Plate number already exists"],
    ["vinNumber", vinNumber, "VIN number already exists"],
  ];
  for (const [field, value, message] of checks) {
    if (!value) continue;
    const filter = { [field]: String(value) };
    if (exceptId) filter._id = { $ne: exceptId };
    const hit = await runUnscoped(() => Vehicle.findOne(filter).select("_id").lean());
    if (hit) return { message, code: "DUPLICATE", field };
  }
  return null;
}

/** The answer for a failed write; only a real fault (500) is reported to Sentry. */
function writeErrorResponse(err, req, res, fallbackMessage) {
  if (err?.uploadRefusal) return res.status(400).json(err.body);
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0] || "";
    const message =
      field === "plateNumber"
        ? "Plate number already exists"
        : field === "vinNumber"
          ? "VIN number already exists"
          : "This is already used by another vehicle";
    return res.status(409).json({ message, code: "DUPLICATE", field });
  }
  if (err?.name === "ValidationError" || err?.name === "CastError") {
    return res.status(400).json({ message: err.message, code: "INVALID_FIELD" });
  }
  captureHandledError(err, req);
  return res.status(500).json({ message: fallbackMessage, error: err?.message });
}

/** Mongoose's own casting, before anything is written: a bad id or year is a 400. */
function castOrThrow(fields) {
  if (typeof Vehicle.castObject === "function" && Object.keys(fields).length) {
    Vehicle.castObject(fields);
  }
}

function technicianIdFrom(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "" || value === "null") return null;
  return String(value);
}

async function vehicleForResponse(id) {
  return Vehicle.findById(id)
    .populate("make")
    .populate("model")
    .populate("assignedTechnician", TECHNICIAN_SUMMARY)
    .lean();
}

// GET /api/vehicles
async function getVehicles(req, res) {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const limitNum = capAdminLimit(limit, 10, 100);
    const pageNum = Math.max(1, Math.floor(Number(page)) || 1);
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 64) : "";

    const query = {};
    if (search) {
      // Escaped: a "(" in the box used to be a 500.
      const rx = new RegExp(escapeRegex(search), "i");
      query.$or = [{ plateNumber: rx }, { vinNumber: rx }, { color: rx }];
    }
    if (status !== undefined && status !== "") {
      query.isActive = status === "Active" || status === "true" || status === true;
    }

    // Read now. It was served from a 20 s cache that hands out the old copy
    // for up to two minutes, so a switch, an edit or an assignment seemed not
    // to have happened. The fleet is a few dozen vehicles.
    const [vehicles, total] = await Promise.all([
      Vehicle.find(query)
        .select("plateNumber make model year color isActive assignedTechnician vinNumber estimaraExpiration vehicleImage")
        .populate("make", "makeName")
        .populate("model", "modelName")
        .populate("assignedTechnician", "firstName lastName profilePicture")
        .sort({ _id: 1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
      Vehicle.countDocuments(query),
    ]);
    res.json({ vehicles, total });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch vehicles", error: err.message });
  }
}

// POST /api/vehicles
async function createVehicle(req, res) {
  try {
    const fields = editableFieldsFrom(req.body);
    const { make, model, year, plateNumber, vinNumber, color } = fields;
    if (!make || !model || !year || !plateNumber || !vinNumber || !color) {
      return res.status(400).json({ message: "Missing required fields" });
    }
    const technicianId = technicianIdFrom(req.body?.assignedTechnician);
    if (technicianId && !mongoose.isValidObjectId(technicianId)) {
      return res.status(400).json({ message: "Invalid technician id", code: "INVALID_FIELD" });
    }
    castOrThrow(fields);
    const duplicate = await duplicateOf(fields);
    if (duplicate) return res.status(409).json(duplicate);

    const files = await storeVehicleFiles(req.files, `new_${Date.now()}`);
    const vehicle = await Vehicle.create({
      countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
      ...fields,
      ...files,
    });

    // Both sides of the link, never only the vehicle's.
    let assignment = null;
    if (technicianId) {
      const result = await technicianLinks().linkVehicleToTechnician({
        vehicleId: vehicle._id,
        technicianId,
        takeFromHolder: true,
      });
      if (!result.ok) assignment = result.body.message;
    }
    res.status(201).json({
      vehicle: await vehicleForResponse(vehicle._id),
      ...(assignment ? { assignmentError: assignment } : {}),
    });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to create vehicle");
  }
}

// GET /api/vehicles/:id
async function getVehicleById(req, res) {
  try {
    // The technician was populated whole: push token, position and all.
    const vehicle = await vehicleForResponse(req.params.id);
    if (!vehicle) return res.status(404).json({ message: "Vehicle not found" });
    res.json({ vehicle });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to fetch vehicle");
  }
}

// PUT /api/vehicles/:id
async function updateVehicle(req, res) {
  try {
    const current = await Vehicle.findById(req.params.id).select("_id assignedTechnician").lean();
    if (!current) return res.status(404).json({ message: "Vehicle not found" });

    const update = editableFieldsFrom(req.body);
    const technicianId = technicianIdFrom(req.body?.assignedTechnician);
    if (technicianId && !mongoose.isValidObjectId(technicianId)) {
      return res.status(400).json({ message: "Invalid technician id", code: "INVALID_FIELD" });
    }
    castOrThrow(update);
    const duplicate = await duplicateOf(update, current._id);
    if (duplicate) return res.status(409).json(duplicate);
    Object.assign(update, await storeVehicleFiles(req.files, String(current._id)));

    // The technician, on both sides. Choosing a technician on the vehicle's
    // own page is the decision to move the vehicle to them, so whoever had it
    // loses it, and the technician's previous vehicle is freed. An empty
    // choice clears it (empty values used to be skipped by the form).
    if (technicianId) {
      const result = await technicianLinks().linkVehicleToTechnician({
        vehicleId: current._id,
        technicianId,
        takeFromHolder: true,
      });
      if (!result.ok) return res.status(result.status).json(result.body);
    } else if (technicianId === null) {
      const result = await technicianLinks().unlinkVehicle(current._id);
      if (!result.ok) return res.status(result.status).json(result.body);
    }

    if (Object.keys(update).length) {
      await Vehicle.updateOne({ _id: current._id }, { $set: update }, { runValidators: true });
      // Lists that show the vehicle's plate and model read it again.
      technicianLinks().clearTechnicianReadMemos();
    }
    res.json({ vehicle: await vehicleForResponse(current._id) });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to update vehicle");
  }
}

// DELETE /api/vehicles/:id
async function deleteVehicle(req, res) {
  try {
    const vehicle = await Vehicle.findByIdAndDelete(req.params.id);
    if (!vehicle) return res.status(404).json({ message: "Vehicle not found" });
    // Nobody keeps a deleted vehicle on their record.
    await Technician.updateMany({ assignedVehicle: vehicle._id }, { $set: { assignedVehicle: null } });
    technicianLinks().clearTechnicianReadMemos();
    res.json({ message: "Vehicle deleted" });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to delete vehicle");
  }
}

// POST /api/vehicles/:id/upload-documents
async function uploadDocuments(req, res) {
  try {
    const vehicleId = req.params.id;
    const current = await Vehicle.findById(vehicleId).select("_id").lean();
    if (!current) return res.status(404).json({ message: "Vehicle not found" });
    const urls = await storeVehicleFiles(req.files, String(current._id));
    if (!Object.keys(urls).length) return res.status(400).json({ message: "No files uploaded" });

    await Vehicle.updateOne({ _id: current._id }, { $set: urls });
    // Which files were saved; the addresses themselves can be whole pictures.
    res.json({ documentUrls: Object.fromEntries(Object.keys(urls).map((field) => [field, true])) });
  } catch (err) {
    writeErrorResponse(err, req, res, "Upload failed");
  }
}

// PATCH /api/vehicles/:id/toggle-active  { isActive }
async function toggleActiveStatus(req, res) {
  try {
    const vehicle = await Vehicle.findById(req.params.id).select("isActive").lean();
    if (!vehicle) return res.status(404).json({ message: "Vehicle not found" });

    const wasActive = vehicle.isActive !== false;
    // The wanted state, as the technician switch does: a bare flip undid
    // itself on a double click or a retry. Old clients with no body still flip.
    const requested = req.body?.isActive;
    const nextActive = typeof requested === "boolean" ? requested : !wasActive;
    if (nextActive === wasActive) {
      return res.json({ vehicle: await vehicleForResponse(vehicle._id), unchanged: true });
    }
    await Vehicle.updateOne({ _id: vehicle._id }, { $set: { isActive: nextActive } });
    res.json({ vehicle: await vehicleForResponse(vehicle._id) });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to toggle vehicle status");
  }
}

// PATCH /api/vehicles/:id/unassign-technician
async function unassignTechnician(req, res) {
  try {
    // Both sides: this used to clear only the vehicle's.
    const result = await technicianLinks().unlinkVehicle(req.params.id);
    if (!result.ok) return res.status(result.status).json(result.body);
    res.json({
      message: "Technician unassigned successfully",
      vehicle: await vehicleForResponse(req.params.id),
    });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to unassign technician");
  }
}

module.exports = {
  getVehicles,
  createVehicle,
  getVehicleById,
  updateVehicle,
  deleteVehicle,
  uploadDocuments,
  toggleActiveStatus,
  unassignTechnician
};
