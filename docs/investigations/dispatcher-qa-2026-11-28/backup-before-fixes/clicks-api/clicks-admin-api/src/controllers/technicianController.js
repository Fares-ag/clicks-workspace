const bcrypt = require("bcryptjs");
const {
  settlementBalanceLinkEnabled,
} = require("../../../clicks-shared/services/technicianCashBalance");
const Technician = require("../models/Technician");
const Job = require("../models/Job");
const TechnicianEarnings = require("../models/TechnicianEarnings");
const Receipt = require("../models/Receipt");
const Vehicle = require("../../../clicks-shared/models/Vehicle");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { cachedCount } = require("../../../clicks-shared/utils/cachedCount");
const { getCachedPayload } = require("../../../clicks-shared/utils/payloadCache");
const {
  getSlimTechnicianRoster,
  invalidateTechnicianRoster,
  refreshTechnicianRoster,
} = require("../../../clicks-shared/utils/adminLookups");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const { buildPrefixSearchFilter } = require("../../../clicks-shared/utils/searchFields");
const { num } = require("../../../clicks-shared/utils/coerce");
const { uploadBufferToAzure } = require("../utils/azureStorage");
const { addSASToTechnician, addSASToTechnicians } = require("../utils/sasHelper");
const { recordAudit } = require("../utils/auditLog");
const { OFFLINE_BLOCKING_STATUSES } = require("../../../clicks-shared/constants/jobStatuses");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { setTechnicianStatus } = require("../../../clicks-shared/services/technicianOnlineHours");
const { postToTechApi } = require("../utils/techApiNotify");

/**
 * A deactivated technician is taken off shift at once, not on their next
 * request:
 *   - Online -> Offline through the helper the app's own Offline switch uses
 *     (setTechnicianStatus), so their online hours are closed; a technician
 *     On Job keeps that status, the job is still theirs;
 *   - the push token is dropped, so no new-job alert reaches the phone;
 *   - the tech API drops their live sockets (a new one is refused already).
 * Never fails the office's action.
 */
async function takeDeactivatedTechnicianOffShift(technicianId, req) {
  try {
    const current = await Technician.findById(technicianId).select("currentStatus").lean();
    if (current?.currentStatus === "Online") {
      await setTechnicianStatus(technicianId, "Offline");
    }
    // A deliberate Offline, like the app's switch: a reconnect must not undo it.
    await Technician.updateOne(
      { _id: technicianId },
      { $set: { fcm_token: null, autoOfflineAt: null } }
    );
  } catch (err) {
    console.error("Taking a deactivated technician off shift failed:", err.message);
    captureHandledError(err, req);
  }
  await postToTechApi("/api/technicians/internal/disconnect", {
    technician_id: String(technicianId),
  });
}

function looksHashed(password) {
  return typeof password === "string" && /^\$2[aby]?\$/.test(password);
}

const {
  durationEnv,
} = require("../../../clicks-shared/utils/durationEnv");

// A non-numeric override used to yield NaN, and `age >= NaN` is false — which
// silently marked the ENTIRE fleet permanently fresh. "0" was swallowed too.
const LOCATION_STALE_MS = durationEnv("TECH_LOCATION_STALE_MS", 60000);

function isLocationStaleForMap(lastLocationAt) {
  if (!lastLocationAt) return true;
  return Date.now() - new Date(lastLocationAt).getTime() >= LOCATION_STALE_MS;
}

function isPresenceStaleForMap(lastHeartbeatAt, lastLocationAt) {
  if (lastHeartbeatAt) return isLocationStaleForMap(lastHeartbeatAt);
  return isLocationStaleForMap(lastLocationAt);
}

function toLiveMapTechnician(t) {
  const [longitude = 0, latitude = 0] = t.currentLocation?.coordinates || [0, 0];
  const v = t.assignedVehicle;
  const lastLocationAt = t.lastLocationAt
    ? new Date(t.lastLocationAt).toISOString()
    : null;
  const lastHeartbeatAt = t.lastHeartbeatAt
    ? new Date(t.lastHeartbeatAt).toISOString()
    : null;
  return {
    _id: t._id,
    firstName: t.firstName,
    lastName: t.lastName,
    phone: t.phone,
    currentStatus: t.currentStatus,
    profilePicture: t.profilePicture,
    location: { latitude, longitude },
    lastLocationAt,
    lastHeartbeatAt,
    locationStale: isLocationStaleForMap(t.lastLocationAt),
    presenceStale: isPresenceStaleForMap(t.lastHeartbeatAt, t.lastLocationAt),
    vehicle: v
      ? {
          _id: v._id,
          make: v.make?.makeName || "",
          model: v.model?.modelName || "",
          plateNumber: v.plateNumber,
        }
      : null,
  };
}

const LIVE_MAP_FIELDS =
  "firstName lastName phone profilePicture currentStatus isActive assignedVehicle currentLocation lastLocationAt lastHeartbeatAt";
/** Coalesces a burst of admin tabs into one read. Short enough to be invisible. */
const LIVE_MAP_MEMO_MS = 2000;
// One copy per market.
const liveMapState = require("../../../clicks-shared/utils/countryContext").perMarketState(() => ({ at: 0, technicians: null, pending: null }));

/** Drop the burst memo: after an admin edit, and between tests. */
function clearLiveMapMemo() {
  liveMapState.clearAll();
}

/**
 * Who is Online / On Job right now, straight from MongoDB.
 *
 * This used to be filtered out of the in-process technician roster, which is
 * kept for ten minutes and is only invalidated by admin edits in THIS process.
 * Status, position and heartbeat are written every few seconds by the tech
 * API — a different process — so the map was handed a snapshot up to ten
 * minutes old: technicians who had just come Online were missing, ones who
 * had gone Offline lingered as "disconnected", and pins sat at old positions.
 * The roster is right for names and assignment lists; it is wrong for
 * anything that moves.
 *
 * getCachedPayload is deliberately not used either: it serves a stale value
 * for at least two minutes past its TTL.
 */
async function loadLiveMapTechnicians() {
  const live = await Technician.find({
    currentStatus: { $in: ["Online", "On Job"] },
    isActive: { $ne: false },
  })
    .select(LIVE_MAP_FIELDS)
    .lean();
  const vehicleIds = [
    ...new Set(
      live
        .map((t) => t.assignedVehicle)
        .filter(Boolean)
        .map((id) => String(id))
    ),
  ];
  const vehicles = vehicleIds.length
    ? await Vehicle.find({ _id: { $in: vehicleIds } })
        .select("plateNumber make model")
        .populate("make", "makeName")
        .populate("model", "modelName")
        .lean()
    : [];
  const vehicleById = new Map(vehicles.map((v) => [String(v._id), v]));
  return live.map((t) =>
    toLiveMapTechnician({
      ...t,
      assignedVehicle: t.assignedVehicle
        ? vehicleById.get(String(t.assignedVehicle)) || null
        : null,
    })
  );
}

async function getFreshLiveMapTechnicians() {
  if (liveMapState.value.technicians && Date.now() - liveMapState.value.at < LIVE_MAP_MEMO_MS) {
    return liveMapState.value.technicians;
  }
  if (liveMapState.value.pending) return liveMapState.value.pending;
  const pending = loadLiveMapTechnicians()
    .then((technicians) => {
      liveMapState.value = { at: Date.now(), technicians, pending: null };
      return technicians;
    })
    .catch((err) => {
      // Never serve the previous snapshot in place of a failed read.
      liveMapState.value = { at: 0, technicians: null, pending: null };
      throw err;
    });
  liveMapState.value.pending = pending;
  return pending;
}

// GET /api/technicians/live-map
async function getLiveMapTechnicians(req, res) {
  try {
    const technicians = await getFreshLiveMapTechnicians();

    res.json({ technicians });
  } catch (err) {
    // Do not hand driver internals to the browser.
    console.error("live-map fetch failed:", err);
    captureHandledError(err, req);
    res.status(500).json({
      message: "Failed to fetch live map technicians",
    });
  }
}

const ASSIGNMENT_ROSTER_FIELDS =
  "firstName lastName currentStatus applicationStatus isActive expertise assignedVehicle";
/** Coalesces a burst of form loads into one read. Short enough to be invisible. */
const ASSIGNMENT_ROSTER_MEMO_MS = 2000;
// One copy per market.
const assignmentRosterState = require("../../../clicks-shared/utils/countryContext").perMarketState(() => ({ at: 0, technicians: null, pending: null }));

/** Drop the burst memo after an admin edit, so the edit shows on the next read. */
function clearAssignmentRosterMemo() {
  assignmentRosterState.clearAll();
}

/**
 * Who can be given a job right now, straight from MongoDB.
 *
 * This list fills the "Assigned Technician" field, which only offers Online
 * and On Job technicians. It used to come from the in-process roster (kept ten
 * minutes) behind a 30 s payload cache. Status is written by the tech API, a
 * different process, every time an app reconnects or drops, so a technician
 * who was Online again was missing from the field for up to ten minutes, and
 * one who had gone Offline was still offered. Measured on production: about
 * nine minutes each way. Same fault, same cure, as the Live Map above.
 *
 * Only the vehicle labels (plate, make, model) are still cached: they do not
 * move, and reading them costs three more round trips.
 */
async function loadAssignmentRoster() {
  const active = (
    await Technician.find({ isActive: { $ne: false } })
      .select(ASSIGNMENT_ROSTER_FIELDS)
      .lean()
  ).sort((a, b) => {
    const nameA = `${a.firstName || ""} ${a.lastName || ""}`.trim();
    const nameB = `${b.firstName || ""} ${b.lastName || ""}`.trim();
    return nameA.localeCompare(nameB);
  });
  const vehicleIds = [
    ...new Set(
      active
        .map((t) => t.assignedVehicle)
        .filter(Boolean)
        .map((id) => String(id))
    ),
  ].sort();
  const vehicles = vehicleIds.length
    ? await getCachedPayload(
        `clicks:admin:payload:assignment-vehicles:${vehicleIds.join(",")}`,
        30000,
        () =>
          Vehicle.find({ _id: { $in: vehicleIds } })
            .select("plateNumber make model year")
            .populate("make", "makeName name")
            .populate("model", "modelName name")
            .lean()
      )
    : [];
  const vehicleById = new Map(vehicles.map((v) => [String(v._id), v]));
  return active.map((t) => ({
    _id: t._id,
    firstName: t.firstName,
    lastName: t.lastName,
    currentStatus: t.currentStatus,
    applicationStatus: t.applicationStatus,
    expertise: t.expertise || [],
    assignedVehicle: t.assignedVehicle
      ? vehicleById.get(String(t.assignedVehicle)) || null
      : null,
  }));
}

async function getFreshAssignmentRoster() {
  if (
    assignmentRosterState.value.technicians &&
    Date.now() - assignmentRosterState.value.at < ASSIGNMENT_ROSTER_MEMO_MS
  ) {
    return assignmentRosterState.value.technicians;
  }
  if (assignmentRosterState.value.pending) return assignmentRosterState.value.pending;
  const pending = loadAssignmentRoster()
    .then((technicians) => {
      // An admin edit that landed while this read was in flight wins.
      if (assignmentRosterState.value.pending === pending) {
        assignmentRosterState.value = { at: Date.now(), technicians, pending: null };
      }
      return technicians;
    })
    .catch((err) => {
      // Never serve the previous list in place of a failed read.
      if (assignmentRosterState.value.pending === pending) clearAssignmentRosterMemo();
      throw err;
    });
  assignmentRosterState.value.pending = pending;
  return pending;
}

// GET /api/technicians/assignment-roster — slim list for job/vehicle assignment UIs
async function getAssignmentRoster(req, res) {
  try {
    const technicians = await getFreshAssignmentRoster();

    res.json({ technicians });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch assignment roster", error: err.message });
  }
}

async function getTechnicians(req, res) {
  try {
    const { page = 1, limit = 10, search = "", currentStatus, applicationStatus } = req.query;
    const limitNum = capAdminLimit(limit, 10, 100);
    const query = {};
    
    const rawTerm = String(search || "").trim().slice(0, 64);
    if (rawTerm) {
      const searchFilter = buildPrefixSearchFilter(rawTerm, {
        phoneField: "search_phone",
        nameField: "search_name",
      });
      if (searchFilter) {
        Object.assign(query, searchFilter);
      } else {
        const term = escapeRegex(rawTerm);
        const rx = new RegExp(term, "i");
        query.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }];
      }
    }
    
    if (currentStatus) {
      query.currentStatus = currentStatus;
    }
    
    if (applicationStatus) {
      query.applicationStatus = applicationStatus;
    }

    const unfiltered = !rawTerm && !currentStatus && !applicationStatus;
    if (unfiltered) {
      const roster = await getSlimTechnicianRoster();
      const skip = (page - 1) * limitNum;
      const slice = roster.slice(skip, skip + limitNum);
      const vehicleIds = [
        ...new Set(
          slice
            .map((t) => t.assignedVehicle)
            .filter(Boolean)
            .map((id) => String(id))
        ),
      ];
      // Status moves every time a technician's app reconnects or drops, and
      // the tech API writes it without telling this process. The roster copy
      // can be ten minutes old, so read these three fields now. Runs beside
      // the vehicle read, so the list is no slower.
      const [vehicles, livePresence] = await Promise.all([
        vehicleIds.length
          ? Vehicle.find({ _id: { $in: vehicleIds } })
              .select("plateNumber make model")
              .populate("make", "makeName")
              .populate("model", "modelName")
              .lean()
          : [],
        slice.length
          ? Technician.find({ _id: { $in: slice.map((t) => t._id) } })
              .select("currentStatus applicationStatus isActive")
              .lean()
          : [],
      ]);
      const vehicleById = new Map(vehicles.map((v) => [String(v._id), v]));
      const presenceById = new Map(livePresence.map((p) => [String(p._id), p]));
      const technicians = slice.map((t) => {
        const live = presenceById.get(String(t._id));
        return {
          ...t,
          ...(live
            ? {
                currentStatus: live.currentStatus,
                applicationStatus: live.applicationStatus,
                isActive: live.isActive,
              }
            : {}),
          assignedVehicle: t.assignedVehicle
            ? vehicleById.get(String(t.assignedVehicle)) || t.assignedVehicle
            : null,
        };
      });
      return res.json({
        technicians: addSASToTechnicians(technicians),
        total: roster.length,
      });
    }
    
    const cacheKey = `clicks:admin:payload:tech-list:${page}:${limitNum}:${JSON.stringify(query)}`;
    const payload = await getCachedPayload(cacheKey, 30000, async () => {
      const techniciansPromise = Technician.find(query)
        .select(
          "firstName lastName phone applicationStatus currentStatus isActive assignedVehicle profilePicture expertise"
        )
        .populate({
          path: "assignedVehicle",
          select: "plateNumber make model",
          populate: [
            { path: "make", select: "makeName" },
            { path: "model", select: "modelName" },
          ],
        })
        .skip((page - 1) * limitNum)
        .limit(limitNum)
        .lean();
      const totalPromise = cachedCount(Technician, query, {
        ttlMs: 15000,
        key: `techs:${JSON.stringify(query)}`,
      });
      const [technicians, total] = await Promise.all([techniciansPromise, totalPromise]);
      return {
        technicians: addSASToTechnicians(technicians),
        total,
      };
    });

    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technicians", error: err.message });
  }
}

// POST /api/technicians
async function createTechnician(req, res) {
  console.log("Creating technician with data:", req);
  try {
    const {
      firstName,
      lastName,
      email,
      phone,
      password,
      workPermitFront,
      workPermitBack,
      workPermitExpiration,
      drivingLicenseFront,
      drivingLicenseBack,
      drivingLicenseExpiration,
      assignedVehicle
    } = req.body;
    
    // Handle expertise array from FormData
    const expertise = req.body.expertise 
      ? (Array.isArray(req.body.expertise) ? req.body.expertise : [req.body.expertise])
      : [];
    
    if (!firstName || !lastName || !email || !phone || !password) {
      return res.status(400).json({ message: "Missing required fields" });
    }
    const exists = await Technician.findOne({ email });
    if (exists) return res.status(409).json({ message: "Email already exists" });
    const hashedPassword = looksHashed(password)
      ? password
      : await bcrypt.hash(password, 10);
    const technician = await Technician.create({
      // Hired into the market of the admin who adds them.
      countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
      firstName,
      lastName,
      email,
      phone,
      password: hashedPassword,
      expertise,
      workPermitFront,
      workPermitBack,
      workPermitExpiration,
      drivingLicenseFront,
      drivingLicenseBack,
      drivingLicenseExpiration,
      assignedVehicle,
      applicationStatus: "Pending",
      currentStatus: "Offline",
      isActive: true
    });
    invalidateTechnicianRoster();
    clearAssignmentRosterMemo();
    res.status(201).json({ technician });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to create technician", error: err.message });
  }
}

// GET /api/technicians/:id
async function getTechnicianById(req, res) {
  try {
    const technician = await Technician.findById(req.params.id)
      .select("-password")
      .lean();
    if (!technician) return res.status(404).json({ message: "Technician not found" });
    
    // Add SAS tokens to sensitive documents
    const technicianWithSAS = addSASToTechnician(technician);
    
    res.json({ technician: technicianWithSAS });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technician", error: err.message });
  }
}

// PUT /api/technicians/:id
async function updateTechnician(req, res) {
  try {
    const technicianId = req.params.id;
    const updateData = {};

    // Handle text fields from FormData
    if (req.body.firstName) updateData.firstName = req.body.firstName;
    if (req.body.lastName) updateData.lastName = req.body.lastName;
    if (req.body.email) updateData.email = req.body.email;
    if (req.body.phone) updateData.phone = req.body.phone;
    if (req.body.password) {
      updateData.password = looksHashed(req.body.password)
        ? req.body.password
        : await bcrypt.hash(req.body.password, 10);
    }
    
    // Handle expertise array from FormData
    if (req.body.expertise) {
      // FormData can send multiple values with same key, multer puts them in an array
      updateData.expertise = Array.isArray(req.body.expertise) 
        ? req.body.expertise 
        : [req.body.expertise];
    }

    // Handle file uploads
    if (req.files) {
      for (const [field, files] of Object.entries(req.files)) {
        if (files && files[0]) {
          const file = files[0];
          const ext = file.originalname.split(".").pop();
          const blobName = `technician-docs/${technicianId}_${field}_${Date.now()}.${ext}`;
          updateData[field] = await uploadBufferToAzure(file.buffer, blobName, file.mimetype);
        }
      }
    }

    // Handle date fields
    if (req.body.workPermitExpiration) {
      updateData.workPermitExpiration = req.body.workPermitExpiration;
    }
    if (req.body.drivingLicenseExpiration) {
      updateData.drivingLicenseExpiration = req.body.drivingLicenseExpiration;
    }

    // Application / availability status (JSON approve/reject flow)
    if (req.body.applicationStatus) {
      updateData.applicationStatus = req.body.applicationStatus;
    }
    if (req.body.rejectionReason !== undefined) {
      updateData.rejectionReason = req.body.rejectionReason;
    }
    if (req.body.currentStatus) {
      updateData.currentStatus = req.body.currentStatus;
    }
    if (req.body.isActive !== undefined) {
      updateData.isActive =
        req.body.isActive === true ||
        req.body.isActive === "true" ||
        req.body.isActive === "1";
    }
    if (req.body.assignedVehicle !== undefined) {
      updateData.assignedVehicle = req.body.assignedVehicle || null;
    }

    // Deactivation through the edit form: the same as the switch, once.
    const deactivating =
      updateData.isActive === false &&
      (await Technician.findById(technicianId).select("isActive").lean())?.isActive !== false;

    let technician = await Technician.findByIdAndUpdate(
      technicianId,
      updateData,
      { new: true, runValidators: false }
    );
    
    if (!technician) return res.status(404).json({ message: "Technician not found" });
    if (deactivating) {
      await takeDeactivatedTechnicianOffShift(technician._id, req);
      technician = (await Technician.findById(technician._id)) || technician;
    }
    // The technician list is served from an in-process roster; without this an
    // edit did not show in the table for up to ten minutes.
    invalidateTechnicianRoster();
    clearLiveMapMemo();
    clearAssignmentRosterMemo();
    res.json({ technician });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update technician", error: err.message });
  }
}

// DELETE /api/technicians/:id
async function deleteTechnician(req, res) {
  try {
    const technician = await Technician.findByIdAndDelete(req.params.id);
    if (!technician) return res.status(404).json({ message: "Technician not found" });
    invalidateTechnicianRoster();
    clearLiveMapMemo();
    clearAssignmentRosterMemo();
    res.json({ message: "Technician deleted" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to delete technician", error: err.message });
  }
}

// POST /api/technicians/:id/upload-documents
async function uploadDocuments(req, res) {
  try {
    const technicianId = req.params.id;
    if (!req.files) return res.status(400).json({ message: "No files uploaded" });

    const urls = {};
    for (const [field, file] of Object.entries(req.files)) {
      const ext = file[0].originalname.split(".").pop();
      const blobName = `technician-docs/${technicianId}_${field}_${Date.now()}.${ext}`;
      urls[field] = await uploadBufferToAzure(file[0].buffer, blobName, file[0].mimetype);
    }

    // Add expiry dates if provided
    const updateData = { ...urls };
    if (req.body.workPermitExpiration) {
      updateData.workPermitExpiration = req.body.workPermitExpiration;
    }
    if (req.body.drivingLicenseExpiration) {
      updateData.drivingLicenseExpiration = req.body.drivingLicenseExpiration;
    }

    const technician = await Technician.findByIdAndUpdate(
      technicianId,
      updateData,
      { new: true }
    );
    if (!technician) return res.status(404).json({ message: "Technician not found" });

    res.json({ documentUrls: urls, technician });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Upload failed", error: err.message });
  }
}

// GET /api/technicians/:id/performance
async function getPerformance(req, res) {
  try {
    const technician = await Technician.findById(req.params.id);
    if (!technician) return res.status(404).json({ message: "Technician not found" });
    res.json({ performance: technician.performance });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch performance", error: err.message });
  }
}

async function toggleActiveStatus(req, res) {
  try {
    const technician = await Technician.findById(req.params.id);
    if (!technician) return res.status(404).json({ message: "Technician not found" });

    const wasActive = technician.isActive !== false;
    // Callers should say which state they want. A bare flip is not safe to
    // repeat: the technician list is cached, so the switch did not appear to
    // move, the admin clicked again, and the account flipped straight back —
    // or was left off without anyone meaning it. Old clients that send no
    // body still get the flip.
    const requested = req.body?.isActive;
    const nextActive = typeof requested === "boolean" ? requested : !wasActive;

    if (nextActive === wasActive) {
      return res.json({ technician, unchanged: true });
    }

    // Deactivating locks the technician out of the app on their next request.
    // Doing that to someone who is on a job strands them mid-job with a
    // customer, and takes them off the Live Map. Make it a deliberate choice.
    if (!nextActive && req.body?.force !== true) {
      const openJob = await Job.findOne({
        assignedTechnician: technician._id,
        job_status: { $in: OFFLINE_BLOCKING_STATUSES },
      })
        .select("_id job_status job_reference")
        .lean();
      if (openJob) {
        return res.status(409).json({
          code: "TECHNICIAN_HAS_ACTIVE_JOB",
          message:
            "This technician has a job in progress. Deactivating now locks them out of the app immediately.",
          job_id: String(openJob._id),
          job_status: openJob.job_status,
          job_reference: openJob.job_reference || "",
        });
      }
    }

    technician.isActive = nextActive;
    await technician.save();
    if (!nextActive) {
      await takeDeactivatedTechnicianOffShift(technician._id, req);
    }
    invalidateTechnicianRoster();
    clearLiveMapMemo();
    clearAssignmentRosterMemo();
    await refreshTechnicianRoster();

    // This switch decides whether someone can work. It used to leave no trace.
    await recordAudit({
      req,
      action: nextActive ? "technician.activate" : "technician.deactivate",
      entityType: "technician",
      entityId: technician._id,
      changes: {
        isActive: { from: wasActive, to: nextActive },
        currentStatus: technician.currentStatus,
        forced: !nextActive && req.body?.force === true,
      },
    });

    // Deactivating changed the status and the push token after the save.
    res.json({
      technician: nextActive ? technician : (await Technician.findById(technician._id)) || technician,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to toggle active status", error: err.message });
  }
}

// GET /api/technicians/:id/stats - Get technician job statistics
async function getTechnicianStats(req, res) {
  try {
    const { id } = req.params;
    
    // Get earnings data
    const earnings = await TechnicianEarnings.findOne({ technician_id: id });
    
    // Get job counts with correct field names
    const completedJobs = await Job.countDocuments({ 
      assignedTechnician: id, 
      job_status: "completed"
    });
    
    const ongoingJobs = await Job.countDocuments({ 
      assignedTechnician: id, 
      job_status: { $in: ["assigned", "accepted", "en_route", "arrived", "in_progress"] } 
    });
    
    // Get assigned vehicle count
    const assignedVehicles = await Vehicle.countDocuments({ assignedTechnician: id });
    
    // Calculate total earnings from completed jobs via aggregation
    const priceAgg = await Job.aggregate([
      { $match: { assignedTechnician: id, job_status: "completed" } },
      { $group: { _id: null, total: { $sum: { $ifNull: ["$price", 0] } } } },
    ]);
    const totalPrice = priceAgg[0]?.total || 0;
    
    // Job model has no cost field yet — profit equals gross earnings
    const totalCost = 0;
    const totalProfit = totalPrice;
    
    res.json({
      stats: {
        totalCompletedJobs: completedJobs,
        ongoingJobs: ongoingJobs,
        assignedVehicles: assignedVehicles,
        totalCost: `${require("../../../clicks-shared/utils/countryContext").currentCurrencyShort()} ${totalCost.toLocaleString()}`,
        totalPrice: `${require("../../../clicks-shared/utils/countryContext").currentCurrencyShort()} ${totalPrice.toLocaleString()}`,
        totalProfit: `${require("../../../clicks-shared/utils/countryContext").currentCurrencyShort()} ${totalProfit.toLocaleString()}`,
        cashBalance: earnings?.cash_balance || 0
      }
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technician stats", error: err.message });
  }
}

// GET /api/technicians/:id/recent-jobs - Get recent jobs
async function getRecentJobs(req, res) {
  try {
    const { id } = req.params;
    const { limit = 10 } = req.query;
    
    const jobs = await Job.find({ assignedTechnician: id })
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .populate('customer_id', 'firstName lastName')
      .populate('customer_vehicle_id');
    
    const formattedJobs = jobs.map(job => {
      // Map job_status to display status
      let displayStatus = 'Ongoing';
      if (job.job_status === 'completed') {
        displayStatus = 'Completed';
      } else if (job.job_status === 'pending') {
        displayStatus = 'Pending';
      }
      
      return {
        id: job._id.toString().slice(-8).toUpperCase(),
        // The Job ID the technician entered at completion is what every other
        // admin surface labels a job with; _id rides along so the client can
        // build the same "#" + last-6 fallback for jobs that never captured one.
        _id: job._id.toString(),
        job_reference: job.job_reference || "",
        date: job.dateTime || job.createdAt,
        status: displayStatus,
        location: job.location || 'Unknown',
        price: `${require("../../../clicks-shared/utils/countryContext").currentCurrencyShort()} ${job.price || 0}`,
        cost: `${require("../../../clicks-shared/utils/countryContext").currentCurrencyShort()} 0`, // Placeholder since cost not in Job model
        profit: job.price || 0
      };
    });
    
    res.json({ jobs: formattedJobs });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch recent jobs", error: err.message });
  }
}

// GET /api/technicians/:id/settlements - Get balance settlements
async function getSettlements(req, res) {
  try {
    const { id } = req.params;
    const { limit = 10 } = req.query;
    
    // Get receipts for settled balances
    const receipts = await Receipt.find({ 
      technician_id: id,
      payment_status: 'confirmed'
    })
      .sort({ issued_at: -1 })
      .limit(Number(limit));
    
    const settlements = receipts.map(receipt => ({
      date: receipt.issued_at,
      amount: `${require("../../../clicks-shared/utils/countryContext").currentCurrencyShort()} ${receipt.total_amount.toLocaleString()}`,
      receipt: receipt._id
    }));
    
    res.json({ settlements });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch settlements", error: err.message });
  }
}

// POST /api/technicians/:id/settle-balance - Create settlement
async function settleBalance(req, res) {
  try {
    // Cash is settled in the finance portal, which takes the amount received
    // off this balance when a settlement is closed. Settling here as well
    // would take the same cash off twice.
    if (settlementBalanceLinkEnabled()) {
      return res.status(409).json({
        message:
          "Technician cash is now settled in the finance portal (Settlements). Closing a settlement there updates this balance.",
        code: "SETTLE_IN_FINANCE_PORTAL",
      });
    }

    const { id } = req.params;
    const { notes } = req.body;

    // Reject negatives / NaN / objects before anything touches the ledger:
    // `cash_balance < -5000` is false, so an unvalidated negative would pass the
    // sufficiency check and then *raise* the balance.
    const amount = num(req.body?.amount);
    if (amount === null || amount <= 0) {
      return res.status(400).json({ message: "amount must be a positive number" });
    }

    // Get technician earnings
    const earnings = await TechnicianEarnings.findOne({ technician_id: id });
    if (!earnings) {
      return res.status(404).json({ message: "Earnings record not found" });
    }

    // Check and debit in one conditional update so two concurrent settlements
    // cannot both pass on the same stale balance (read-modify-write lost update).
    const updated = await TechnicianEarnings.findOneAndUpdate(
      { technician_id: id, cash_balance: { $gte: amount } },
      { $inc: { cash_balance: -amount } },
      { new: true }
    );
    if (!updated) {
      return res.status(400).json({ message: "Insufficient balance" });
    }

    // Create receipt for settlement
    let receipt;
    try {
      receipt = await Receipt.create({
        countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
        currency: req.country.currency,
        legalName: req.country.legalName,
        technician_id: id,
        job_id: null, // No job associated with settlements
        total_amount: amount,
        payment_status: 'confirmed',
        notes: notes || 'Cash balance settlement',
        issued_at: new Date()
      });
    } catch (receiptErr) {
      // Put the money back rather than leaving a debit with no settlement record.
      await TechnicianEarnings.updateOne(
        { technician_id: id },
        { $inc: { cash_balance: amount } }
      );
      throw receiptErr;
    }

    res.json({
      message: "Balance settled successfully",
      receipt,
      newBalance: updated.cash_balance
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to settle balance", error: err.message });
  }
}

// PATCH /api/technicians/:id/assign-vehicle
async function assignVehicle(req, res) {
  try {
    const { id } = req.params;
    const { vehicleId } = req.body;
    
    const technician = await Technician.findById(id);
    if (!technician) {
      return res.status(404).json({ message: "Technician not found" });
    }

    const Vehicle = require("../models/Vehicle");

    // Handle unassignment (null or empty vehicleId)
    if (!vehicleId || vehicleId === "null" || vehicleId === "") {
      // Unassign current vehicle if technician has one
      if (technician.assignedVehicle) {
        await Vehicle.findByIdAndUpdate(technician.assignedVehicle, { assignedTechnician: null });
      }
      await Technician.findByIdAndUpdate(
        id,
        { assignedVehicle: null },
        { new: true, runValidators: false }
      );
      clearAssignmentRosterMemo();
      const updatedTech = await Technician.findById(id).populate('assignedVehicle');
      return res.json({ technician: updatedTech });
    }

    // Every validation that can abort the request runs BEFORE either side of the
    // link is touched — otherwise a 409 leaves the technician pointing at a
    // vehicle whose assignedTechnician was already cleared.
    const vehicle = await Vehicle.findById(vehicleId);
    if (!vehicle) {
      return res.status(404).json({ message: "Vehicle not found" });
    }

    // Check if vehicle is already assigned to another technician
    const existingAssignment = await Technician.findOne({
      assignedVehicle: vehicleId,
      _id: { $ne: id }
    });

    if (existingAssignment) {
      return res.status(409).json({
        message: "Vehicle is already assigned to another technician",
        assignedTo: `${existingAssignment.firstName} ${existingAssignment.lastName}`,
        technicianId: existingAssignment._id
      });
    }

    // Validations passed — now unassign the technician's current vehicle
    if (
      technician.assignedVehicle &&
      technician.assignedVehicle.toString() !== String(vehicleId)
    ) {
      await Vehicle.findByIdAndUpdate(technician.assignedVehicle, { assignedTechnician: null });
    }

    // Also check and clear vehicle's assignedTechnician if it exists
    if (vehicle.assignedTechnician && vehicle.assignedTechnician.toString() !== id) {
      // Clear the vehicle's previous technician assignment
      await Vehicle.findByIdAndUpdate(vehicleId, { assignedTechnician: null });
    }

    // Assign new vehicle to technician
    await Technician.findByIdAndUpdate(
      id,
      { assignedVehicle: vehicleId },
      { new: true, runValidators: false }
    );
    
    // Update the vehicle to assign this technician
    await Vehicle.findByIdAndUpdate(vehicleId, { assignedTechnician: id });
    clearAssignmentRosterMemo();
    
    const updatedTech = await Technician.findById(id).populate('assignedVehicle');
    res.json({ technician: updatedTech });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to assign vehicle", error: err.message });
  }
}

module.exports = {
  getTechnicians,
  getLiveMapTechnicians,
  getAssignmentRoster,
  createTechnician,
  getTechnicianById,
  updateTechnician,
  deleteTechnician,
  uploadDocuments,
  getPerformance,
  toggleActiveStatus,
  getTechnicianStats,
  getRecentJobs,
  getSettlements,
  settleBalance,
  assignVehicle
};
