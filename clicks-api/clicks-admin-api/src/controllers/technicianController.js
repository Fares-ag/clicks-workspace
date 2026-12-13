const bcrypt = require("bcryptjs");
const {
  settlementBalanceLinkEnabled,
} = require("../../../clicks-shared/services/technicianCashBalance");
const Technician = require("../models/Technician");
// The models' own mongoose: ids built here go into their aggregations.
const mongoose = Technician.base;
const Job = require("../models/Job");
const TechnicianEarnings = require("../models/TechnicianEarnings");
const Receipt = require("../models/Receipt");
const Vehicle = require("../../../clicks-shared/models/Vehicle");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { getCachedPayload } = require("../../../clicks-shared/utils/payloadCache");
const {
  getSlimTechnicianRoster,
  invalidateTechnicianRoster,
  refreshTechnicianRoster,
} = require("../../../clicks-shared/utils/adminLookups");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const { digitsOnly, normalizeSearchName } = require("../../../clicks-shared/utils/searchFields");
const { num } = require("../../../clicks-shared/utils/coerce");
const { perMarketState } = require("../../../clicks-shared/utils/countryContext");
const { storeUpload } = require("../middleware/upload");
const { FULL_ACCESS } = require("../middleware/rbac");
const { addSASToTechnician, addSASToTechnicians } = require("../utils/sasHelper");
const { recordAudit, serializeAuditValue } = require("../utils/auditLog");
const { OFFLINE_BLOCKING_STATUSES } = require("../../../clicks-shared/constants/jobStatuses");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { setTechnicianStatus } = require("../../../clicks-shared/services/technicianOnlineHours");
const { postToTechApi } = require("../utils/techApiNotify");

/** Admin, Super Admin and Country GM. Everyone else on these routes is an ops role. */
function isFullAdminRequest(req) {
  return FULL_ACCESS.has(req.user?.role);
}

/** The four scans kept with `select: false`: only full admins are sent them. */
const DOCUMENT_FIELDS = [
  "workPermitFront",
  "workPermitBack",
  "drivingLicenseFront",
  "drivingLicenseBack",
];

/**
 * Upload field -> where it is kept on the technician. Both spellings the
 * website has used are taken: Add Technician sent licenseFront/licenseBack and
 * profileImage, Edit Technician sent drivingLicenseFront/drivingLicenseBack,
 * and an upload under a name the route did not list failed the whole save.
 */
const TECHNICIAN_FILE_FIELDS = {
  profileImage: "profilePicture",
  profilePicture: "profilePicture",
  workPermitFront: "workPermitFront",
  workPermitBack: "workPermitBack",
  licenseFront: "drivingLicenseFront",
  licenseBack: "drivingLicenseBack",
  drivingLicenseFront: "drivingLicenseFront",
  drivingLicenseBack: "drivingLicenseBack",
};

/** For the routes: every file field create, edit and upload-documents take. */
const TECHNICIAN_UPLOAD_FIELDS = Object.keys(TECHNICIAN_FILE_FIELDS).map((name) => ({
  name,
  maxCount: 1,
}));

/** Saves each uploaded file and returns { storedField: address }. */
async function storeTechnicianFiles(files, technicianId) {
  const stored = {};
  for (const [field, list] of Object.entries(files || {})) {
    const target = TECHNICIAN_FILE_FIELDS[field];
    const file = Array.isArray(list) ? list[0] : null;
    if (!target || !file) continue;
    const ext = String(file.originalname || "").split(".").pop() || "bin";
    stored[target] = await storeUpload(
      file,
      `technician-docs/${technicianId}_${target}_${Date.now()}.${ext}`
    );
  }
  return stored;
}

/** The stored fields an upload in this request would change. */
function uploadedTargets(files) {
  return [
    ...new Set(
      Object.entries(files || {})
        .filter(([field, list]) => TECHNICIAN_FILE_FIELDS[field] && Array.isArray(list) && list[0])
        .map(([field]) => TECHNICIAN_FILE_FIELDS[field])
    ),
  ];
}

/**
 * An expiry date from the form: a calendar day ("2026-11-15") is kept as that
 * day's UTC midnight, the way the date inputs have always stored it.
 * undefined when not given, null when it is not a date.
 */
function expiryDate(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const text = String(value).trim();
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  const date = day
    ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])))
    : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sameDay(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);
}

/** The two expiry fields, under the names Edit and Add Technician have each sent. */
const EXPIRY_FIELDS = [
  ["workPermitExpiration", "workPermitExpiry"],
  ["drivingLicenseExpiration", "licenseExpiry"],
];

function trimmedText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function expertiseFrom(value) {
  if (value === undefined) return undefined;
  // FormData sends one value per field, so a single expertise arrives as a string.
  return (Array.isArray(value) ? value : [value]).map(String).filter(Boolean);
}

/**
 * What a technician answer may carry. Never the password hash or the push
 * token; the document scans only to full admins.
 */
function technicianForResponse(technician, req) {
  if (!technician) return technician;
  const out = technician.toObject ? technician.toObject() : { ...technician };
  delete out.password;
  delete out.fcm_token;
  if (!isFullAdminRequest(req)) {
    for (const field of DOCUMENT_FIELDS) delete out[field];
  }
  return out;
}

const APPLICATION_STATUSES = ["Approved", "Rejected", "Pending"];

const TRUE_VALUES = new Set([true, "true", "1"]);

/**
 * A technician's money (cash held, earnings, job totals) is for full admins
 * only; job counts are for everyone who may open the page.
 */
const PERFORMANCE_MONEY_FIELDS = ["totalEarnings", "cashBalance"];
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

// No profile photo: it is read every few seconds here, and a photo saved
// inside the record made each read take seconds. See getAvatars below.
const LIVE_MAP_FIELDS =
  "firstName lastName phone currentStatus isActive assignedVehicle currentLocation lastLocationAt lastHeartbeatAt";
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

/**
 * The search box. It used to look only at search_name (first + last name, set
 * when the record was first saved) by prefix, so a surname, an email or a
 * renamed technician was never found; the fallback that looked at the names
 * could not run. Now any of: full name, first name, last name, phone, email.
 * The technician list is small, so the unindexed name matches cost nothing.
 */
function technicianSearchFilter(rawTerm) {
  const term = String(rawTerm || "").trim();
  if (!term) return null;
  const escaped = escapeRegex(term);
  const startsWith = new RegExp(`^${escaped}`, "i");
  const or = [
    { search_name: new RegExp(`^${escapeRegex(normalizeSearchName(term))}`) },
    { firstName: startsWith },
    { lastName: startsWith },
    { email: new RegExp(escaped, "i") },
  ];
  const words = term.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    // "Omar Kh": first name and surname, even when search_name is out of date.
    or.push({
      firstName: new RegExp(`^${escapeRegex(words[0])}`, "i"),
      lastName: new RegExp(`^${escapeRegex(words.slice(1).join(" "))}`, "i"),
    });
  }
  const digits = term.replace(/\D/g, "");
  if (digits.length >= 3 && digits.length >= term.replace(/[\s+()-]/g, "").length) {
    or.push({ search_phone: new RegExp(`^${escapeRegex(digitsOnly(digits))}`) });
    or.push({ phone: new RegExp(escapeRegex(digits)) });
  }
  return { $or: or };
}

/**
 * The filtered and searched technician list, straight from MongoDB.
 *
 * It was served from a 30 s payload cache that hands out the old copy for up
 * to 150 s, and its key was built with JSON.stringify of a query holding
 * regular expressions, which all print as "{}", so two different searches
 * could get each other's answer. Status (Online / On Job) is written by the
 * tech API, so a status filter must read now. Same cure as the assignment
 * roster: a 2 s memo that only merges a burst of identical requests.
 */
const LIST_MEMO_MS = 2000;
const LIST_MEMO_MAX_KEYS = 100;
const listMemoState = perMarketState(() => new Map());

function clearListMemo() {
  listMemoState.clearAll();
}

function memoisedListRead(key, load) {
  const memo = listMemoState.value;
  const hit = memo.get(key);
  if (hit?.pending) return hit.pending;
  if (hit && Date.now() - hit.at < LIST_MEMO_MS) return Promise.resolve(hit.value);
  if (memo.size >= LIST_MEMO_MAX_KEYS) memo.clear();
  const entry = { at: 0, value: null, pending: null };
  entry.pending = load().then(
    (value) => {
      if (memo.get(key) === entry) Object.assign(entry, { at: Date.now(), value, pending: null });
      return value;
    },
    (err) => {
      if (memo.get(key) === entry) memo.delete(key);
      throw err;
    }
  );
  memo.set(key, entry);
  return entry.pending;
}

/** Every in-process copy of technician data, after any write to it. */
function clearTechnicianReadMemos() {
  invalidateTechnicianRoster();
  clearLiveMapMemo();
  clearAssignmentRosterMemo();
  clearListMemo();
}

const LIST_FIELDS =
  "firstName lastName phone applicationStatus currentStatus isActive assignedVehicle expertise";

/**
 * The pictures saved inside a technician's record (profile photo, the app's
 * home picture) are up to 0.5 MB of text each. A read that does not show them
 * leaves them out: the primary sends large answers very slowly.
 */
const WITHOUT_PICTURES = "-profilePicture -homeHeroUrl";

// GET /api/technicians/avatars: every technician photo of this market, by id.
// The lists and the map carry no photo; the website asks for them here once.
async function getAvatars(req, res) {
  try {
    const { getTechnicianAvatars } = require("../../../clicks-shared/utils/technicianAvatars");
    const { avatars, etag } = await getTechnicianAvatars();
    // The browser keeps the photos and asks only whether they changed: the
    // answer is then a few bytes (304), not every photo again.
    res.set("Cache-Control", "private, no-cache");
    res.set("ETag", etag);
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    res.json({ avatars });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technician photos" });
  }
}

async function getTechnicians(req, res) {
  try {
    const { page = 1, limit = 10, search = "" } = req.query;
    // Strings only: ?currentStatus[$ne]=x would otherwise reach MongoDB as an operator.
    const currentStatus = typeof req.query.currentStatus === "string" ? req.query.currentStatus : "";
    const applicationStatus =
      typeof req.query.applicationStatus === "string" ? req.query.applicationStatus : "";
    const limitNum = capAdminLimit(limit, 10, 100);
    const pageNum = Math.max(1, Math.floor(Number(page)) || 1);
    const query = {};

    const rawTerm = String(search || "").trim().slice(0, 64);
    if (rawTerm) Object.assign(query, technicianSearchFilter(rawTerm));
    if (currentStatus) query.currentStatus = currentStatus;
    if (applicationStatus) query.applicationStatus = applicationStatus;

    const unfiltered = !rawTerm && !currentStatus && !applicationStatus;
    if (unfiltered) {
      const roster = await getSlimTechnicianRoster();
      const skip = (pageNum - 1) * limitNum;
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

    const memoKey = JSON.stringify([pageNum, limitNum, rawTerm, currentStatus, applicationStatus]);
    const payload = await memoisedListRead(memoKey, async () => {
      const [technicians, total] = await Promise.all([
        Technician.find(query)
          .select(LIST_FIELDS)
          .populate({
            path: "assignedVehicle",
            select: "plateNumber make model",
            populate: [
              { path: "make", select: "makeName" },
              { path: "model", select: "modelName" },
            ],
          })
          .sort({ _id: 1 })
          .skip((pageNum - 1) * limitNum)
          .limit(limitNum)
          .lean(),
        Technician.countDocuments(query),
      ]);
      return { technicians: addSASToTechnicians(technicians), total };
    });

    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technicians", error: err.message });
  }
}

/** The answer for a failed write; only a real fault (500) is reported to Sentry. */
function writeErrorResponse(err, req, res, fallbackMessage) {
  if (err?.uploadRefusal) return res.status(400).json(err.body);
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0] || "";
    return res.status(409).json({
      message: field === "email" ? "Email already exists" : "This is already used by another technician",
      code: "DUPLICATE",
      field,
    });
  }
  if (err?.name === "ValidationError" || err?.name === "CastError") {
    return res.status(400).json({ message: err.message, code: "INVALID_FIELD" });
  }
  captureHandledError(err, req);
  return res.status(500).json({ message: fallbackMessage, error: err?.message });
}

// POST /api/technicians — full admins (see routes/technicians.js)
async function createTechnician(req, res) {
  try {
    const body = req.body || {};
    const firstName = trimmedText(body.firstName);
    const lastName = trimmedText(body.lastName);
    const email = trimmedText(body.email);
    const phone = trimmedText(body.phone);
    const password = typeof body.password === "string" ? body.password : "";
    if (!firstName || !lastName || !email || !phone || !password) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    // Add Technician sends workPermitExpiry / licenseExpiry; the record names
    // them workPermitExpiration / drivingLicenseExpiration. The dates were
    // read under the record's names only and so were never saved.
    const expiries = {};
    for (const [field, alias] of EXPIRY_FIELDS) {
      const date = expiryDate(body[field] ?? body[alias]);
      if (date === null) {
        return res.status(400).json({ message: `${field} is not a date`, code: "INVALID_DATE", field });
      }
      if (date) expiries[field] = date;
    }

    const exists = await Technician.findOne({ email }).select("_id").lean();
    if (exists) return res.status(409).json({ message: "Email already exists" });
    const hashedPassword = looksHashed(password) ? password : await bcrypt.hash(password, 10);

    // The id is chosen first so the files can be named after it.
    const _id = new mongoose.Types.ObjectId();
    // The photo and the four documents were never read from the upload, so a
    // technician added from the website had none, though the form demanded them.
    const files = await storeTechnicianFiles(req.files, _id);

    const technician = await Technician.create({
      _id,
      // Hired into the market of the admin who adds them.
      countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
      firstName,
      lastName,
      email,
      phone,
      password: hashedPassword,
      expertise: expertiseFrom(body.expertise) || [],
      ...files,
      ...expiries,
      // A vehicle is given through Assign Vehicle, which keeps both sides of
      // the link: setting it here wrote only the technician's side.
      applicationStatus: "Pending",
      currentStatus: "Offline",
      isActive: true,
    });
    clearTechnicianReadMemos();
    await recordAudit({
      req,
      action: "technician.create",
      entityType: "technician",
      entityId: technician._id,
      changes: { email, phone, documents: Object.keys(files), ...serializeAuditValue(expiries) },
    });
    // The answer used to include the bcrypt hash of the new password.
    res.status(201).json({ technician: technicianForResponse(technician, req) });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to create technician");
  }
}

const PICTURE_FIELDS = ["profilePicture", "homeHeroUrl"];

/** Which of the given files are on record, without reading the files themselves. */
async function filesOnRecord(technicianId, fields = DOCUMENT_FIELDS) {
  const [row] = await Technician.aggregate([
    { $match: { _id: new mongoose.Types.ObjectId(String(technicianId)) } },
    {
      $project: Object.fromEntries(
        fields.map((field) => [
          field,
          { $gt: [{ $strLenBytes: { $ifNull: [`$${field}`, ""] } }, 0] },
        ])
      ),
    },
  ]);
  return Object.fromEntries(fields.map((field) => [field, !!row?.[field]]));
}

/**
 * The pictures and scans kept inside a technician's record: megabytes of
 * text. Read apart from the rest of the record, and from a replica when there
 * is one: a replica sends them about 14 times faster than the primary (3 Dec
 * 2026), and the technician page took minutes for someone with four scans.
 */
async function readTechnicianFiles(technicianId, full) {
  const fields = [...PICTURE_FIELDS, ...(full ? DOCUMENT_FIELDS : [])];
  const row = await Technician.findById(technicianId)
    .select(fields.map((field) => (DOCUMENT_FIELDS.includes(field) ? `+${field}` : field)).join(" "))
    .read("secondaryPreferred")
    .lean();
  const files = {};
  for (const field of fields) {
    if (row && row[field] != null) files[field] = row[field];
  }
  return files;
}

// GET /api/technicians/:id
//   ?files=0  the record without its pictures and scans, at once; the website
//             then asks GET /api/technicians/:id/files for those.
async function getTechnicianById(req, res) {
  try {
    const full = isFullAdminRequest(req);
    const withFiles = req.query.files !== "0";
    // The scans are `select: false`, and "-password" alone kept them out, so
    // the Documents section always said "No document" even to an admin.
    const [light, files] = await Promise.all([
      Technician.findById(req.params.id).select(`-password -fcm_token ${WITHOUT_PICTURES}`).lean(),
      withFiles ? readTechnicianFiles(req.params.id, full) : null,
    ]);
    if (!light) return res.status(404).json({ message: "Technician not found" });
    const technician = { ...light, ...(files || {}) };

    const onFile =
      full && withFiles
        ? Object.fromEntries(DOCUMENT_FIELDS.map((field) => [field, !!technician[field]]))
        : await filesOnRecord(
            technician._id,
            withFiles ? DOCUMENT_FIELDS : [...DOCUMENT_FIELDS, ...PICTURE_FIELDS]
          );
    const out = technicianForResponse(full && withFiles ? addSASToTechnician(technician) : technician, req);
    out.documentsOnFile = Object.fromEntries(DOCUMENT_FIELDS.map((field) => [field, !!onFile[field]]));
    if (!withFiles) {
      out.picturesOnFile = Object.fromEntries(PICTURE_FIELDS.map((field) => [field, !!onFile[field]]));
    }
    res.json({ technician: out });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technician", error: err.message });
  }
}

// GET /api/technicians/:id/files: the photo and home picture, and for a full
// admin the four scans. The technician page shows first and these fill in.
async function getTechnicianFiles(req, res) {
  try {
    const full = isFullAdminRequest(req);
    const [exists, files] = await Promise.all([
      Technician.exists({ _id: req.params.id }),
      readTechnicianFiles(req.params.id, full),
    ]);
    if (!exists) return res.status(404).json({ message: "Technician not found" });
    // Signed links for files that are links; a file kept as text is left as it is.
    res.json({ files: full ? addSASToTechnician(files) : files });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technician files", error: err.message });
  }
}

/**
 * The 409 for deactivating someone who is on a job, or null.
 * Deactivating locks the technician out of the app on their next request.
 * Doing that to someone who is on a job strands them mid-job with a customer,
 * and takes them off the Live Map. Make it a deliberate choice.
 */
async function activeJobConflict(technicianId) {
  const openJob = await Job.findOne({
    assignedTechnician: technicianId,
    job_status: { $in: OFFLINE_BLOCKING_STATUSES },
  })
    .select("_id job_status job_reference")
    .lean();
  if (!openJob) return null;
  return {
    code: "TECHNICIAN_HAS_ACTIVE_JOB",
    message:
      "This technician has a job in progress. Deactivating now locks them out of the app immediately.",
    job_id: String(openJob._id),
    job_status: openJob.job_status,
    job_reference: openJob.job_reference || "",
  };
}

const UPDATE_FIELDS_READ =
  "firstName lastName email phone expertise applicationStatus rejectionReason currentStatus isActive assignedVehicle workPermitExpiration drivingLicenseExpiration";

/**
 * PUT /api/technicians/:id
 *
 * Who may change what (owner's rule, 28 Nov):
 *   - every ops role: first and last name, phone, expertise;
 *   - Admin / Super Admin / Country GM only: email, password, photo and
 *     documents with their expiry dates, and approving or rejecting an
 *     application. A dispatcher used to be able to set a password and sign in
 *     to the technician app with it, and to approve an applicant with no
 *     documents, with no trace;
 *   - never here: currentStatus (the technician's app sets it) and
 *     assignedVehicle (Assign Vehicle keeps both sides of the link);
 *   - isActive goes through the same checks as the activation switch.
 * A field sent with the value it already has is not a change, so an older
 * page that always sends the email still saves a dispatcher's name edit.
 */
async function updateTechnician(req, res) {
  try {
    const technicianId = req.params.id;
    const body = req.body || {};
    const full = isFullAdminRequest(req);
    const current = await Technician.findById(technicianId).select(UPDATE_FIELDS_READ).lean();
    if (!current) return res.status(404).json({ message: "Technician not found" });

    if (body.currentStatus !== undefined && body.currentStatus !== current.currentStatus) {
      return res.status(400).json({
        message: "A technician's status is set by their app and cannot be changed here.",
        code: "FIELD_HAS_OWN_ROUTE",
        field: "currentStatus",
      });
    }
    if (
      body.assignedVehicle !== undefined &&
      String(body.assignedVehicle || "") !== String(current.assignedVehicle || "")
    ) {
      return res.status(400).json({
        message: "Use Assign Vehicle to change a technician's vehicle.",
        code: "FIELD_HAS_OWN_ROUTE",
        field: "assignedVehicle",
      });
    }

    const updateData = {};
    const adminOnly = [];

    // Everyone with access to the page.
    for (const field of ["firstName", "lastName", "phone"]) {
      const value = trimmedText(body[field]);
      if (value && value !== current[field]) updateData[field] = value;
    }
    const expertise = expertiseFrom(body.expertise);
    if (expertise && JSON.stringify(expertise) !== JSON.stringify(current.expertise || [])) {
      updateData.expertise = expertise;
    }

    // Full admins only.
    const email = trimmedText(body.email);
    if (email && email !== current.email) {
      adminOnly.push("email");
      updateData.email = email;
    }
    if (typeof body.password === "string" && body.password) adminOnly.push("password");
    const uploads = uploadedTargets(req.files);
    adminOnly.push(...uploads);
    for (const [field, alias] of EXPIRY_FIELDS) {
      const date = expiryDate(body[field] ?? body[alias]);
      if (date === null) {
        return res.status(400).json({ message: `${field} is not a date`, code: "INVALID_DATE", field });
      }
      if (date && !sameDay(date, current[field])) {
        adminOnly.push(field);
        updateData[field] = date;
      }
    }
    if (body.applicationStatus !== undefined && body.applicationStatus !== current.applicationStatus) {
      if (!APPLICATION_STATUSES.includes(body.applicationStatus)) {
        return res.status(400).json({
          message: `applicationStatus must be one of ${APPLICATION_STATUSES.join(", ")}`,
          code: "INVALID_FIELD",
          field: "applicationStatus",
        });
      }
      adminOnly.push("applicationStatus");
      updateData.applicationStatus = body.applicationStatus;
    }
    if (
      body.rejectionReason !== undefined &&
      (body.rejectionReason || null) !== (current.rejectionReason || null)
    ) {
      adminOnly.push("rejectionReason");
      updateData.rejectionReason = body.rejectionReason || null;
    }

    if (!full && adminOnly.length) {
      return res.status(403).json({
        message:
          "Only an Admin can change a technician's email, password, photo or documents, or approve an application.",
        code: "ADMIN_ONLY_FIELDS",
        fields: adminOnly,
      });
    }

    // The activation switch's own checks, so the form is not a way round them.
    let activation = null;
    if (body.isActive !== undefined) {
      const nextActive = TRUE_VALUES.has(body.isActive);
      const wasActive = current.isActive !== false;
      if (nextActive !== wasActive) {
        const forced = TRUE_VALUES.has(body.force);
        if (!nextActive && !forced) {
          const conflict = await activeJobConflict(current._id);
          if (conflict) return res.status(409).json(conflict);
        }
        activation = { from: wasActive, to: nextActive, forced: !nextActive && forced };
        updateData.isActive = nextActive;
      }
    }

    if (updateData.email) {
      const taken = await Technician.findOne({ email: updateData.email, _id: { $ne: current._id } })
        .select("_id")
        .lean();
      if (taken) return res.status(409).json({ message: "Email already exists", code: "DUPLICATE", field: "email" });
    }
    if (adminOnly.includes("password")) {
      updateData.password = looksHashed(body.password) ? body.password : await bcrypt.hash(body.password, 10);
    }
    // Files last: nothing is stored for a request refused above.
    Object.assign(updateData, await storeTechnicianFiles(req.files, current._id));

    let technician = Object.keys(updateData).length
      ? await Technician.findByIdAndUpdate(
          current._id,
          { $set: updateData },
          { new: true, runValidators: true }
        ).select(WITHOUT_PICTURES)
      : await Technician.findById(current._id).select(WITHOUT_PICTURES);
    if (!technician) return res.status(404).json({ message: "Technician not found" });

    if (activation && !activation.to) {
      await takeDeactivatedTechnicianOffShift(technician._id, req);
      technician = (await Technician.findById(technician._id).select(WITHOUT_PICTURES)) || technician;
    }
    // The technician list is served from an in-process roster; without this an
    // edit did not show in the table for up to ten minutes.
    clearTechnicianReadMemos();

    const audited = {};
    for (const field of [
      "firstName",
      "lastName",
      "phone",
      "expertise",
      "email",
      "workPermitExpiration",
      "drivingLicenseExpiration",
    ]) {
      if (field in updateData) {
        audited[field] = {
          from: serializeAuditValue(current[field]),
          to: serializeAuditValue(updateData[field]),
        };
      }
    }
    if (updateData.password) audited.password = "changed";
    if (uploads.length) audited.documents = uploads;
    if (Object.keys(audited).length) {
      await recordAudit({
        req,
        action: "technician.update",
        entityType: "technician",
        entityId: technician._id,
        changes: audited,
      });
    }
    if ("applicationStatus" in updateData || "rejectionReason" in updateData) {
      const status = updateData.applicationStatus || current.applicationStatus;
      await recordAudit({
        req,
        action: `technician.application_${String(status).toLowerCase()}`,
        entityType: "technician",
        entityId: technician._id,
        changes: {
          applicationStatus: { from: current.applicationStatus, to: status },
          rejectionReason: updateData.rejectionReason ?? current.rejectionReason ?? null,
          documentsOnFile: await filesOnRecord(technician._id),
        },
      });
    }
    if (activation) {
      await recordAudit({
        req,
        action: activation.to ? "technician.activate" : "technician.deactivate",
        entityType: "technician",
        entityId: technician._id,
        changes: {
          isActive: { from: activation.from, to: activation.to },
          currentStatus: technician.currentStatus,
          forced: activation.forced,
          via: "edit",
        },
      });
    }

    res.json({ technician: technicianForResponse(technician, req) });
  } catch (err) {
    writeErrorResponse(err, req, res, "Failed to update technician");
  }
}

// DELETE /api/technicians/:id
async function deleteTechnician(req, res) {
  try {
    const technician = await Technician.findByIdAndDelete(req.params.id);
    if (!technician) return res.status(404).json({ message: "Technician not found" });
    // A deleted technician must not keep a vehicle on the vehicle's side.
    await Vehicle.updateMany(
      { assignedTechnician: technician._id },
      { $unset: { assignedTechnician: 1 } }
    );
    clearTechnicianReadMemos();
    await recordAudit({
      req,
      action: "technician.delete",
      entityType: "technician",
      entityId: technician._id,
      changes: { email: technician.email, name: `${technician.firstName} ${technician.lastName}` },
    });
    res.json({ message: "Technician deleted" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to delete technician", error: err.message });
  }
}

// POST /api/technicians/:id/upload-documents — full admins (see routes/technicians.js)
async function uploadDocuments(req, res) {
  try {
    const technicianId = req.params.id;
    const current = await Technician.findById(technicianId).select("_id").lean();
    if (!current) return res.status(404).json({ message: "Technician not found" });

    const updateData = {};
    for (const [field, alias] of EXPIRY_FIELDS) {
      const date = expiryDate(req.body?.[field] ?? req.body?.[alias]);
      if (date === null) {
        return res.status(400).json({ message: `${field} is not a date`, code: "INVALID_DATE", field });
      }
      if (date) updateData[field] = date;
    }
    const uploads = uploadedTargets(req.files);
    if (!uploads.length && !Object.keys(updateData).length) {
      return res.status(400).json({ message: "No files uploaded" });
    }
    const urls = await storeTechnicianFiles(req.files, current._id);
    Object.assign(updateData, urls);

    const technician = await Technician.findByIdAndUpdate(
      current._id,
      { $set: updateData },
      { new: true }
    ).select(WITHOUT_PICTURES);
    if (!technician) return res.status(404).json({ message: "Technician not found" });
    clearTechnicianReadMemos();
    await recordAudit({
      req,
      action: "technician.update",
      entityType: "technician",
      entityId: technician._id,
      changes: {
        documents: uploads,
        ...serializeAuditValue(
          Object.fromEntries(EXPIRY_FIELDS.map(([field]) => [field, updateData[field]]).filter(([, v]) => v))
        ),
      },
    });

    res.json({
      documentUrls: Object.fromEntries(uploads.map((field) => [field, !!urls[field]])),
      technician: technicianForResponse(technician, req),
    });
  } catch (err) {
    writeErrorResponse(err, req, res, "Upload failed");
  }
}

// GET /api/technicians/:id/performance
async function getPerformance(req, res) {
  try {
    const technician = await Technician.findById(req.params.id).select("performance").lean();
    if (!technician) return res.status(404).json({ message: "Technician not found" });
    const performance = technician.performance ? { ...technician.performance } : technician.performance;
    if (performance && !isFullAdminRequest(req)) {
      for (const field of PERFORMANCE_MONEY_FIELDS) delete performance[field];
    }
    res.json({ performance });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch performance", error: err.message });
  }
}

async function toggleActiveStatus(req, res) {
  try {
    const technician = await Technician.findById(req.params.id).select(WITHOUT_PICTURES);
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
      return res.json({ technician: technicianForResponse(technician, req), unchanged: true });
    }

    if (!nextActive && req.body?.force !== true) {
      const conflict = await activeJobConflict(technician._id);
      if (conflict) return res.status(409).json(conflict);
    }

    technician.isActive = nextActive;
    await technician.save();
    if (!nextActive) {
      await takeDeactivatedTechnicianOffShift(technician._id, req);
    }
    clearTechnicianReadMemos();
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
      technician: technicianForResponse(
        nextActive
          ? technician
          : (await Technician.findById(technician._id).select(WITHOUT_PICTURES)) || technician,
        req
      ),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to toggle active status", error: err.message });
  }
}

function moneyText(amount) {
  const { currentCurrencyShort } = require("../../../clicks-shared/utils/countryContext");
  return `${currentCurrencyShort()} ${(Number(amount) || 0).toLocaleString()}`;
}

// GET /api/technicians/:id/stats - Get technician job statistics
async function getTechnicianStats(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid technician id" });
    }
    // Job.aggregate does not cast, and the string id from the address never
    // matched the stored ObjectId: Total Price and Profit were always 0.
    const technicianId = new mongoose.Types.ObjectId(String(id));
    const full = isFullAdminRequest(req);

    const [completedJobs, ongoingJobs, assignedVehicles, totalsRows, earnings] = await Promise.all([
      Job.countDocuments({ assignedTechnician: technicianId, job_status: "completed" }),
      Job.countDocuments({
        assignedTechnician: technicianId,
        job_status: { $in: ["assigned", "accepted", "en_route", "arrived", "in_progress"] },
      }),
      Vehicle.countDocuments({ assignedTechnician: technicianId }),
      full
        ? Job.aggregate([
            { $match: { assignedTechnician: technicianId, job_status: "completed" } },
            {
              $group: {
                _id: null,
                totalPrice: { $sum: { $ifNull: ["$price", 0] } },
                auditedJobs: { $sum: { $cond: [{ $eq: ["$finance_status", "audited"] }, 1, 0] } },
                auditedCost: {
                  $sum: {
                    $cond: [
                      { $eq: ["$finance_status", "audited"] },
                      { $ifNull: ["$finance_cost_total", 0] },
                      0,
                    ],
                  },
                },
                auditedProfit: {
                  $sum: {
                    $cond: [
                      { $eq: ["$finance_status", "audited"] },
                      { $ifNull: ["$finance_net_profit", 0] },
                      0,
                    ],
                  },
                },
              },
            },
          ])
        : [],
      full ? TechnicianEarnings.findOne({ technician_id: technicianId }).lean() : null,
    ]);

    const stats = {
      totalCompletedJobs: completedJobs,
      ongoingJobs,
      assignedVehicles,
    };
    if (full) {
      // Costs exist only once finance has audited a job (finance portal), so
      // cost and profit are the audited jobs' figures, and say how many those are.
      const totals = totalsRows[0] || {};
      Object.assign(stats, {
        totalPrice: moneyText(totals.totalPrice),
        totalCost: moneyText(totals.auditedCost),
        totalProfit: moneyText(totals.auditedProfit),
        financeAuditedJobs: totals.auditedJobs || 0,
        cashBalance: earnings?.cash_balance || 0,
      });
    }
    res.json({ stats });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technician stats", error: err.message });
  }
}

/** The labels every admin page uses (clicks-interface utils/jobStatusLabels.js). */
const JOB_STATUS_LABELS = {
  pending: "Pending",
  assigned: "Assigned",
  accepted: "Accepted",
  en_route: "En route",
  arrived: "Arrived",
  in_progress: "In progress",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
  paid: "Paid",
  confirmed: "Confirmed",
};

// GET /api/technicians/:id/recent-jobs - Get recent jobs
async function getRecentJobs(req, res) {
  try {
    const { id } = req.params;
    const limit = capAdminLimit(req.query.limit, 10, 50);
    const full = isFullAdminRequest(req);

    const jobs = await Job.find({ assignedTechnician: id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select(
        "job_reference dateTime createdAt job_status location locationCoordinates price finance_status finance_cost_total finance_net_profit"
      )
      .lean();

    const formattedJobs = jobs.map((job) => {
      const audited = job.finance_status === "audited";
      const row = {
        id: job._id.toString().slice(-8).toUpperCase(),
        // The Job ID the technician entered at completion is what every other
        // admin surface labels a job with; _id rides along so the client can
        // build the same "#" + last-6 fallback for jobs that never captured one.
        _id: job._id.toString(),
        job_reference: job.job_reference || "",
        date: job.dateTime || job.createdAt,
        job_status: job.job_status,
        // Cancelled and on-hold jobs used to show as "Ongoing".
        status: JOB_STATUS_LABELS[job.job_status] || String(job.job_status || ""),
        location: job.location || "Unknown",
        locationCoordinates: job.locationCoordinates,
        price: moneyText(job.price),
      };
      if (full) {
        // A job's cost is known once finance has audited it.
        row.financeAudited = audited;
        row.cost = audited ? moneyText(job.finance_cost_total) : null;
        row.profit = audited ? moneyText(job.finance_net_profit) : null;
      }
      return row;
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

/**
 * The vehicle–technician link is kept on both sides: Vehicle.assignedTechnician
 * and Technician.assignedVehicle. The vehicle page used to change only the
 * vehicle's side, so a van moved from Khalid to Omar there still sat on
 * Khalid's record, Omar had none, and the Technicians list, the Live Map and
 * the job forms went on showing Khalid with it. Every assignment now goes
 * through these three functions (Assign Vehicle on the Technicians page, the
 * vehicle's own Edit and Unassign, adding a vehicle), which always change
 * both sides.
 *
 * Two people assigning the same vehicle at once: the technician's side is
 * written first, then the vehicle's side is changed with a compare-and-set on
 * the technician it held when read. The second one is refused rather than
 * both "winning", whether it arrives before, between or after the two writes.
 *
 * Each answers { ok: true } or { ok: false, status, body }.
 */
function linkRefusal(status, body) {
  return { ok: false, status, body };
}

function fullName(technician) {
  return `${technician?.firstName || ""} ${technician?.lastName || ""}`.trim();
}

async function linkVehicleToTechnician({ vehicleId, technicianId, takeFromHolder = false }) {
  if (!mongoose.isValidObjectId(vehicleId) || !mongoose.isValidObjectId(technicianId)) {
    return linkRefusal(400, { message: "Invalid vehicle or technician id" });
  }
  const [vehicle, technician] = await Promise.all([
    Vehicle.findById(vehicleId).select("assignedTechnician").lean(),
    Technician.findById(technicianId).select("firstName lastName").lean(),
  ]);
  if (!vehicle) return linkRefusal(404, { message: "Vehicle not found" });
  if (!technician) return linkRefusal(404, { message: "Technician not found" });
  const wanted = String(technicianId);

  // Who has the vehicle now. Either side counts; a name on the vehicle whose
  // technician no longer points back at it is a leftover and is not a holder.
  let holder = await Technician.findOne({ assignedVehicle: vehicle._id, _id: { $ne: technician._id } })
    .select("firstName lastName")
    .lean();
  const recorded = vehicle.assignedTechnician ? String(vehicle.assignedTechnician) : null;
  if (!holder && recorded && recorded !== wanted) {
    holder = await Technician.findOne({ _id: recorded, assignedVehicle: vehicle._id })
      .select("firstName lastName")
      .lean();
  }
  if (holder && !takeFromHolder) {
    return linkRefusal(409, {
      message: "Vehicle is already assigned to another technician",
      code: "VEHICLE_ASSIGNED",
      assignedTo: fullName(holder),
      technicianId: holder._id,
    });
  }

  // The technician's side first, in one step that also says which vehicle they had.
  // Written before the vehicle is claimed: a request for the same vehicle that
  // arrives between the two writes then finds a holder and is refused. The other
  // way round, it found a name on the vehicle with no technician pointing back,
  // took that for a leftover, and both requests "won".
  const before = await Technician.findOneAndUpdate(
    { _id: technician._id },
    { $set: { assignedVehicle: vehicle._id } },
    { new: false, projection: { assignedVehicle: 1 } }
  ).lean();
  if (!before) return linkRefusal(404, { message: "Technician not found" });

  const claimed = await Vehicle.findOneAndUpdate(
    { _id: vehicle._id, assignedTechnician: vehicle.assignedTechnician ?? null },
    { $set: { assignedTechnician: technician._id } },
    { new: true, projection: { _id: 1 } }
  ).lean();
  if (!claimed) {
    // Someone else took the vehicle first: the technician gets back what they had
    // (the winner's own tidying may already have cleared this vehicle from them).
    // If what they had was this same vehicle, it has just gone to someone else.
    const had = before.assignedVehicle && String(before.assignedVehicle) !== String(vehicle._id) ? before.assignedVehicle : null;
    await Technician.updateOne(
      { _id: technician._id, assignedVehicle: { $in: [vehicle._id, null] } },
      { $set: { assignedVehicle: had } }
    );
    clearTechnicianReadMemos();
    return linkRefusal(409, {
      message: "This vehicle was just changed by someone else. Refresh and try again.",
      code: "VEHICLE_CHANGED",
    });
  }
  const previousVehicleId = before.assignedVehicle ? String(before.assignedVehicle) : null;

  await Promise.all([
    // Nobody else keeps this vehicle on their record.
    Technician.updateMany(
      { assignedVehicle: vehicle._id, _id: { $ne: technician._id } },
      { $set: { assignedVehicle: null } }
    ),
    // The technician's previous vehicle, and any other leftover naming them, is free.
    Vehicle.updateMany(
      { assignedTechnician: technician._id, _id: { $ne: vehicle._id } },
      { $unset: { assignedTechnician: 1 } }
    ),
  ]);
  clearTechnicianReadMemos();
  return {
    ok: true,
    previousVehicleId,
    takenFrom: holder ? { _id: holder._id, name: fullName(holder) } : null,
  };
}

/** Takes a technician's vehicle away, on both sides. */
async function unlinkTechnicianVehicle(technicianId) {
  if (!mongoose.isValidObjectId(technicianId)) {
    return linkRefusal(400, { message: "Invalid technician id" });
  }
  const before = await Technician.findOneAndUpdate(
    { _id: technicianId },
    { $set: { assignedVehicle: null } },
    { new: false, projection: { assignedVehicle: 1 } }
  ).lean();
  if (!before) return linkRefusal(404, { message: "Technician not found" });
  await Vehicle.updateMany(
    { assignedTechnician: before._id },
    { $unset: { assignedTechnician: 1 } }
  );
  clearTechnicianReadMemos();
  return { ok: true, previousVehicleId: before.assignedVehicle ? String(before.assignedVehicle) : null };
}

/** Takes a vehicle's technician away, on both sides. */
async function unlinkVehicle(vehicleId) {
  if (!mongoose.isValidObjectId(vehicleId)) {
    return linkRefusal(400, { message: "Invalid vehicle id" });
  }
  const before = await Vehicle.findOneAndUpdate(
    { _id: vehicleId },
    { $unset: { assignedTechnician: 1 } },
    { new: false, projection: { assignedTechnician: 1 } }
  ).lean();
  if (!before) return linkRefusal(404, { message: "Vehicle not found" });
  await Technician.updateMany({ assignedVehicle: before._id }, { $set: { assignedVehicle: null } });
  clearTechnicianReadMemos();
  return {
    ok: true,
    previousTechnicianId: before.assignedTechnician ? String(before.assignedTechnician) : null,
  };
}

// PATCH /api/technicians/:id/assign-vehicle  { vehicleId, reassign? }
async function assignVehicle(req, res) {
  try {
    const { id } = req.params;
    const vehicleId = req.body?.vehicleId;
    const unassign = !vehicleId || vehicleId === "null";
    const result = unassign
      ? await unlinkTechnicianVehicle(id)
      : await linkVehicleToTechnician({
          vehicleId,
          technicianId: id,
          // Sent after the "already assigned to X, reassign?" confirmation:
          // moves the vehicle in one step instead of unassign-then-assign.
          takeFromHolder: req.body?.reassign === true,
        });
    if (!result.ok) return res.status(result.status).json(result.body);

    await recordAudit({
      req,
      action: unassign ? "technician.vehicle_unassign" : "technician.vehicle_assign",
      entityType: "technician",
      entityId: id,
      changes: {
        assignedVehicle: { from: result.previousVehicleId || null, to: unassign ? null : String(vehicleId) },
        ...(result.takenFrom ? { takenFrom: String(result.takenFrom._id) } : {}),
      },
    });

    const updatedTech = await Technician.findById(id).select(WITHOUT_PICTURES).populate("assignedVehicle");
    res.json({ technician: technicianForResponse(updatedTech, req) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to assign vehicle", error: err.message });
  }
}

module.exports = {
  TECHNICIAN_UPLOAD_FIELDS,
  technicianSearchFilter,
  getTechnicians,
  getLiveMapTechnicians,
  getAssignmentRoster,
  getAvatars,
  getTechnicianFiles,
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
  assignVehicle,
  // Shared with the vehicle routes, so both sides of the link always move together.
  linkVehicleToTechnician,
  unlinkTechnicianVehicle,
  unlinkVehicle,
  clearTechnicianReadMemos,
};
