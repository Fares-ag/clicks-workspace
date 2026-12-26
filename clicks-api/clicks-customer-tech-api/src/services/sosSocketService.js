const mongoose = require("../../../clicks-shared/mongoose");
const jwt = require("jsonwebtoken");
const {
  Admin,
  SOSRequest,
  ServiceRequest,
  Technician,
  Job,
  Customer,
  CustomerVehicle,
} = require("../../../clicks-shared/models");
const { broadcastMs, inCallTimeoutMs } = require("../utils/sosTimeout");
const {
  setTechnicianStatus,
  autoOfflineIfStillOnline,
} = require("../../../clicks-shared/services/technicianOnlineHours");
const { getPresenceMode, createTechPresence } = require("./techPresence");
const { runtimeStats, ensureEventLoopMonitor } = require("../utils/runtimeStats");
const { attachSocketEventGuard, socketEventGuardStats } = require("../utils/socketEventGuard");
const { socketServerGuardStats } = require("../utils/socketServerOptions");
const { technicianActivityThrottleSize } = require("../../../clicks-shared/services/technicianActivityLog");
const { acquireLease, PROCESS_HOLDER } = require("../../../clicks-shared/services/opsLease");
const { createPresenceGrace, clusterEmit } = require("./sharedPresence");
const crypto = require("crypto");
const {
  assertJobAccess,
  assertSosAccess,
  assertVehicleOwner,
  sameId,
} = require("../utils/ownership");
const { parseJobLocation } = require("../../../clicks-shared/utils/parseJobLocation");
const { distanceBetween } = require("../../../clicks-shared/utils/geoDistance");
const {
  jobStartMaxMeters,
  jobArriveMaxMeters,
} = require("../../../clicks-shared/utils/jobProximity");
const {
  applyTechnicianLocationWrite,
  parseCoordinatePair,
} = require("../../../clicks-shared/utils/technicianLocationWrite");
const { captureException } = require("../../../clicks-shared/middleware/sentry");
const {
  recordTechnicianActivity,
} = require("../../../clicks-shared/services/technicianActivityLog");
const { durationEnv } = require("../../../clicks-shared/utils/durationEnv");
const {
  applyTechnicianAppLifecycle,
  recordTechnicianDisconnectActivity,
} = require("../../../clicks-shared/utils/technicianAppLifecycle");
const { sendAdminDispatchPush } = require("./fcmService");
const {
  recordAdminNotificationFireAndForget,
  recordTechnicianNotificationFireAndForget,
} = require("./notificationRecordService");
const {
  notifyCustomer,
  setCustomerNotifyTransport,
} = require("../../../clicks-shared/services/notifyCustomer");

const isDev = process.env.NODE_ENV === "development";
function devLog(...args) {
  if (isDev) console.log(...args);
}

function socketTechnicianUser(socket) {
  if (!socket?.user?.id) return null;
  return { id: socket.user.id, role: "technician" };
}

function assertSocketJobAccess(job, socket) {
  const user = socketTechnicianUser(socket);
  if (!user) return false;
  return assertJobAccess(job, user);
}

/**
 * Admin JWT roles are exactly the Admin model's role enum. The business, finance
 * and partner portals mint tokens with the SAME JWT_SECRET, so the /admin
 * namespace must match against this allow-list only — never fall through to
 * "any role that isn't customer/technician".
 */
const ADMIN_ROLES = new Set([
  "Super Admin",
  "Admin",
  "Country GM",
  "Job Dispatcher",
  "Coordinator",
  "Call Center Agent",
]);

function isAllowedAdminRole(role) {
  if (role == null) return false;
  return ADMIN_ROLES.has(String(role));
}

/**
 * Every role an admin-site login may sign in with (the Admin model's enum).
 * Only the first look at a token: someone whose home role has no socket (a
 * Mobile Support Specialist) may still be a dispatcher in another country.
 * The role that decides is the one in the socket's country.
 */
const ADMIN_LOGIN_ROLES = new Set([...ADMIN_ROLES, "Mobile Support Specialist"]);

/**
 * The country an admin socket works in and the role it has there, or a
 * refusal. Same rule as X-Country on the admin API
 * (clicks-admin-api/src/middleware/auth.js): no country asked = home; a
 * Super Admin may ask for any country that exists; anyone else only for one
 * on their list, with their role there (a Super Admin keeps the role it signed
 * in with). `admin` is the database row (role, countryCode, access).
 */
async function adminSocketMarket(admin, decodedRole, askedCountry) {
  const registry = require("../../../clicks-shared/services/countryRegistry");
  const staffAccess = require("../../../clicks-shared/services/staffAccess");
  const home = registry.countryCodeOf(admin);
  const asked = registry.normalizeCode(askedCountry);
  const market = asked ? staffAccess.pickCountry("admin", admin, asked) : home;
  if (!market) return { refused: "COUNTRY_NOT_ALLOWED" };
  if (market !== home && !(await registry.getCountry(market))) return { refused: "Unauthorized" };
  const role = staffAccess.isGlobal("admin", admin)
    ? decodedRole
    : staffAccess.roleIn("admin", admin, market);
  if (!isAllowedAdminRole(role)) {
    return { refused: role ? "Unauthorized" : "COUNTRY_NOT_ALLOWED" };
  }
  return { market, role };
}

/** The token's sign-in version is the admin's current one (missing = 0). */
function adminTokenVersionMatches(decoded, admin) {
  return (Number(decoded?.authTokenVersion) || 0) === (Number(admin?.authTokenVersion) || 0);
}

function attachNamespaceAuth(namespace, expectedRole) {
  namespace.use(async (socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (!token) return next(new Error("Unauthorized"));
    if (!process.env.JWT_SECRET) return next(new Error("Unauthorized"));
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      let adminCountryRole = null;
      if (expectedRole === "admin") {
        // `decoded.id` must be present: mongoose strips undefined filter values,
        // so Admin.exists({_id: undefined, ...}) would match the first active admin.
        if (!decoded.id || !ADMIN_LOGIN_ROLES.has(String(decoded.role))) {
          return next(new Error("Unauthorized"));
        }
        // The role claim alone is forgeable across portals that share JWT_SECRET —
        // confirm the subject really is an active Admin document.
        const admin = await Admin.findOne({ _id: decoded.id, isActive: true })
          .select("role countryCode access authTokenVersion")
          .lean();
        if (!admin) return next(new Error("Unauthorized"));
        // A sign-in that was revoked (password change, sign out everywhere,
        // head office switching the account off) is refused here as on REST
        // (clicks-admin-api/src/middleware/auth.js). Missing counts as 0.
        if (!adminTokenVersionMatches(decoded, admin)) {
          return next(new Error("Unauthorized"));
        }
        // The market this socket is in, and the role it works with there.
        const chosen = await adminSocketMarket(
          admin,
          decoded.role,
          socket.handshake.auth?.country || socket.handshake.query?.country
        );
        if (chosen.refused) return next(new Error(chosen.refused));
        socket.countryCode = chosen.market;
        adminCountryRole = chosen.role;
      } else if (decoded.role !== expectedRole) {
        return next(new Error("Unauthorized"));
      } else if (expectedRole === "customer") {
        // Same checks as REST `authenticate` (scenario 14): a blocked or
        // deleted customer, or a token revoked by a password reset, must not
        // keep a live socket. The distinct message lets the app stop
        // retrying and show "contact support" instead of reconnecting forever.
        if (!decoded.id) return next(new Error("Unauthorized"));
        const customer = await Customer.findById(decoded.id).select(
          "status deleted_at token_version"
        );
        if (!customer || customer.deleted_at || customer.status !== "Active") {
          return next(new Error("ACCOUNT_INACTIVE"));
        }
        const tv = Number.isFinite(Number(decoded.tv)) ? Number(decoded.tv) : 0;
        const current = Number.isFinite(Number(customer.token_version))
          ? Number(customer.token_version)
          : 0;
        if (tv !== current) return next(new Error("TOKEN_REVOKED"));
      } else if (expectedRole === "technician") {
        // Mirror requireApprovedTechnician, which guards the REST location
        // endpoint. Without this a rejected, pending or deactivated technician
        // was 403'd on PATCH /location but could still open this socket, write
        // currentLocation, and paint a live marker on the admin map — and the
        // isActive:true filter in the sweeps meant nothing reconciled them off.
        if (!decoded.id) return next(new Error("Unauthorized"));
        const technician = await Technician.findById(decoded.id).select(
          "applicationStatus isActive countryCode"
        );
        if (
          !technician ||
          technician.isActive === false ||
          technician.applicationStatus !== "Approved"
        ) {
          return next(new Error("Unauthorized"));
        }
        // Hired into one market; everything this socket does stays in it.
        socket.countryCode =
          require("../../../clicks-shared/services/countryRegistry").countryCodeOf(technician);
      }
      // An admin socket's permission checks (a refund decision...) read the
      // role in its country; `homeRole` is the one it signed in with.
      socket.user = adminCountryRole
        ? { ...decoded, homeRole: decoded.role, role: adminCountryRole }
        : decoded;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });
}

/**
 * Calculate distance between two coordinates using Haversine formula
 * @param {Number} lat1 
 * @param {Number} lon1 
 * @param {Number} lat2 
 * @param {Number} lon2 
 * @returns {Number} Distance in kilometers
 */
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Initialize Socket.IO for SOS functionality
 * @param {Server} io - Socket.IO server instance
 */
const DEFAULT_LOCATION_STALE_MS = durationEnv("TECH_LOCATION_STALE_MS", 60000);

function locationAgeMs(lastLocationAt) {
  if (!lastLocationAt) return Infinity;
  return Date.now() - new Date(lastLocationAt).getTime();
}

function isLocationStale(lastLocationAt, staleMs = DEFAULT_LOCATION_STALE_MS) {
  return locationAgeMs(lastLocationAt) >= staleMs;
}

/** App-alive signal. Falls back to GPS time for technicians who predate lastHeartbeatAt. */
function isPresenceStale(technician, staleMs = DEFAULT_LOCATION_STALE_MS) {
  return locationAgeMs(technician?.lastHeartbeatAt || technician?.lastLocationAt) >=
    staleMs;
}

function presenceStaleMongoFilter(cutoff) {
  return {
    $or: [
      { lastHeartbeatAt: { $lt: cutoff } },
      { lastHeartbeatAt: null, lastLocationAt: { $lt: cutoff } },
      { lastHeartbeatAt: null, lastLocationAt: null },
    ],
  };
}

function coordsFromTechnician(technician) {
  const [longitude = 0, latitude = 0] =
    technician?.currentLocation?.coordinates || [0, 0];
  return { latitude, longitude };
}

function buildAdminTechnicianPayload(technician) {
  const { latitude, longitude } = coordsFromTechnician(technician);
  const v = technician.assignedVehicle;
  const lastLocationAt = technician.lastLocationAt
    ? new Date(technician.lastLocationAt).toISOString()
    : null;
  const lastHeartbeatAt = technician.lastHeartbeatAt
    ? new Date(technician.lastHeartbeatAt).toISOString()
    : null;
  return {
    technician_id: technician._id.toString(),
    firstName: technician.firstName,
    lastName: technician.lastName,
    phone: technician.phone,
    profilePicture: technician.profilePicture,
    currentStatus: technician.currentStatus,
    location: { latitude, longitude },
    lastLocationAt,
    lastHeartbeatAt,
    locationStale: isLocationStale(technician.lastLocationAt),
    presenceStale: isPresenceStale(technician),
    vehicle: v
      ? {
          _id: v._id,
          make: v.make?.makeName || v.make || "",
          model: v.model?.modelName || v.model || "",
          plateNumber: v.plateNumber,
        }
      : null,
  };
}

/**
 * The customer's booked services, small enough for the dispatcher's SOS popup
 * ("this customer already has a booking"). Never fails the SOS.
 */
async function slimUpcomingBookings(customerId) {
  try {
    const {
      upcomingBookingsForCustomer,
    } = require("../../../clicks-shared/utils/customerBookingGuard");
    const rows = await upcomingBookingsForCustomer(String(customerId));
    return (rows || []).slice(0, 5).map((b) => ({
      id: String(b._id || b.id || ""),
      service_type: b.service_type || "",
      scheduled_for: b.scheduled_for || null,
      overdue: !!b.overdue,
    }));
  } catch (err) {
    console.error("upcoming bookings for SOS popup not loaded:", err.message);
    return [];
  }
}

/** "Fares Ahmed" from a technician document, or "". */
function technicianName(technician) {
  if (!technician) return "";
  return `${technician.firstName || ""} ${technician.lastName || ""}`.trim();
}

function initializeSOSSocket(io) {
  // Customer namespace
  const customerNamespace = io.of("/customer");
  // Technician namespace
  const technicianNamespace = io.of("/technician");
  // Admin namespace
  const adminNamespace = io.of("/admin");

  attachNamespaceAuth(customerNamespace, "customer");
  attachNamespaceAuth(technicianNamespace, "technician");
  attachNamespaceAuth(adminNamespace, "admin");
  // Log-only by default (SOCKET_EVENT_LIMIT_MODE): counts chatty-event bursts.
  attachSocketEventGuard(customerNamespace);
  attachSocketEventGuard(technicianNamespace);

  // ---------------------------------------------------------------------
  // Markets. Staff only hear about their own market's SOS, jobs, bookings
  // and technicians.
  //
  // Room names the clients know are unchanged: a client never names a room,
  // the server puts each socket in its market's rooms when it connects. And
  // while only one market exists, events go to the whole admin namespace
  // exactly as before, with no extra work.
  // ---------------------------------------------------------------------
  const countryRegistry = require("../../../clicks-shared/services/countryRegistry");
  const countryContext = require("../../../clicks-shared/utils/countryContext");
  const adminMarketRoom = (code) => `market:${code}`;
  const liveMapMarketRoom = (code) => `live-map:${code}`;

  // If the list of markets cannot be read, the last answer stands (one market
  // until proven otherwise), so a database blip never silences a live SOS.
  let knownSeveralMarkets = false;
  async function severalMarkets() {
    try {
      knownSeveralMarkets = (await countryRegistry.listCountries()).length > 1;
    } catch (err) {
      console.error("market list unavailable, using the last answer:", err.message);
    }
    return knownSeveralMarkets;
  }

  // Which market an event or a technician belongs to (shared lookups).
  const {
    marketOfEvent: marketOfAdminEvent,
    marketOfTechnician,
    rememberTechnicianMarket,
  } = require("../../../clicks-shared/services/eventMarket");

  /** Tells the admins of the market the event belongs to. */
  function emitToAdmins(event, payload) {
    severalMarkets()
      .then(async (several) => {
        if (!several) return adminNamespace.emit(event, payload);
        const code = await marketOfAdminEvent(payload);
        return adminNamespace.to(adminMarketRoom(code)).emit(event, payload);
      })
      .catch((err) => {
        // Never fall back to telling everyone: that is the leak this prevents.
        console.error(`emitToAdmins(${event}) failed:`, err.message);
        captureException(err);
      });
  }

  /** The Live Map feed of the market each technician works in. */
  function emitToLiveMap(event, payload) {
    severalMarkets()
      .then(async (several) => {
        if (!several) return liveMap().emit(event, payload);
        if (Array.isArray(payload?.updates)) {
          const byMarket = new Map();
          for (const update of payload.updates) {
            const code = await marketOfTechnician(update.technician_id);
            if (!byMarket.has(code)) byMarket.set(code, []);
            byMarket.get(code).push(update);
          }
          for (const [code, updates] of byMarket) {
            adminNamespace.to(liveMapMarketRoom(code)).emit(event, { ...payload, updates });
          }
          return undefined;
        }
        const technicianId = payload?.technician_id || payload?._id || payload?.id;
        const code = technicianId
          ? await marketOfTechnician(technicianId)
          : countryRegistry.DEFAULT_COUNTRY_CODE;
        return adminNamespace.to(liveMapMarketRoom(code)).emit(event, payload);
      })
      .catch((err) => {
        console.error(`emitToLiveMap(${event}) failed:`, err.message);
        captureException(err);
      });
  }

  /** Every event this socket sends is handled inside the socket's market. */
  function keepSocketInMarket(socket) {
    const code = socket.countryCode || countryRegistry.DEFAULT_COUNTRY_CODE;
    socket.use((_packet, next) => countryContext.runInCountryScope(code, () => next()));
    return code;
  }

  /** Per-user Socket.IO rooms (`user:${jwtUserId}`) — Redis-adapter safe across instances. */
  /** Grace timers so brief reconnects don't yank Offline on Live Map */
  const technicianOfflineTimers = new Map(); // technician_id -> timeout
  /** Dedup On Job stale broadcasts (cleared on fresh location) */
  const staleLocationEmittedFor = new Set();

  function userRoom(userId) {
    return `user:${String(userId)}`;
  }

  async function userHasLiveSockets(namespace, userId) {
    try {
      const sockets = await namespace.in(userRoom(userId)).fetchSockets();
      return sockets.length > 0;
    } catch (err) {
      console.error("fetchSockets failed:", err.message);
      captureException(err);
      return false;
    }
  }

  function emitToUser(namespace, userId, event, payload) {
    namespace.to(userRoom(userId)).emit(event, payload);
  }

  // TECH_PRESENCE_MODE (see techPresence.js). "legacy" keeps the
  // userHasLiveSockets() answers exactly as before; "single" answers from this
  // process's rooms, so a Redis blip cannot make a connected technician look
  // gone, and a doubt is "unknown" — never a reason to Offline anyone.
  const PRESENCE_MODE = getPresenceMode();
  const PRESENCE_LEGACY = PRESENCE_MODE === "legacy";
  const PRESENCE_UNKNOWN_RETRY_MS = durationEnv("TECH_PRESENCE_UNKNOWN_RETRY_MS", 10000);
  // A second technician `register` on the same socket inside this window is a
  // duplicate. Off (0) unless set: every register is handled, as before.
  // 5000 is the value the scaling runbook recommends.
  const REGISTER_DEDUPE_MS = Math.max(0, Number(process.env.TECH_REGISTER_DEDUPE_MS ?? 0) || 0);
  const techPresence = createTechPresence({
    namespace: technicianNamespace,
    mode: PRESENCE_MODE,
    captureException,
    userRoom,
  });
  if (!PRESENCE_LEGACY) techPresence.start();
  /** Presence outcomes since boot, for /api/health/sockets and socket_stats. */
  const presenceCounters = { autoOffline: 0, restoredAfterAutoOffline: 0 };

  /** @returns {Promise<"present" | "absent" | "unknown">} */
  async function technicianPresence(technicianId) {
    if (PRESENCE_LEGACY) {
      return (await userHasLiveSockets(technicianNamespace, technicianId))
        ? "present"
        : "absent";
    }
    return techPresence.probe(String(technicianId));
  }

  // Every customer-facing transition goes through clicks-shared notifyCustomer
  // (inbox -> this socket room -> push). This process owns the socket server
  // and the customer FCM app, so it is the local delivery transport.
  setCustomerNotifyTransport({
    emit: (customerId, event, payload) =>
      emitToUser(customerNamespace, String(customerId), event, payload),
    push: (customerId, push) =>
      require("./fcmService").sendCustomerPush(String(customerId), push),
    onEvent: (customerId, event, payload) =>
      require("./liveActivityPush").onCustomerEvent(String(customerId), event, payload),
  });

  const pendingExpireTimers = new Map(); // sosId -> timeout
  const inCallExpireTimers = new Map(); // sosId -> timeout
  const DISCONNECT_OFFLINE_MS = Number(process.env.TECH_DISCONNECT_OFFLINE_MS || 30000);
  // How long without a location heartbeat before we consider the tech truly gone (force-quit).
  const LOCATION_STALE_MS = durationEnv("TECH_LOCATION_STALE_MS", 60000);

  // TECH_PRESENCE_MODE=shared (several replicas). One id per socket layer:
  // the lease holder for the presence sweeps and the owner stamp on grace
  // markers. The marker outlives the local grace + follow-up timers, so a
  // replica that dies mid-grace still blocks the others' sweeps until then.
  const PRESENCE_SHARED = PRESENCE_MODE === "shared";
  const INSTANCE_ID = `${PROCESS_HOLDER}:${crypto.randomBytes(3).toString("hex")}`;
  const presenceGrace = createPresenceGrace({
    enabled: PRESENCE_SHARED,
    instanceId: INSTANCE_ID,
    ttlMs: durationEnv(
      "TECH_GRACE_MARKER_TTL_MS",
      DISCONNECT_OFFLINE_MS + LOCATION_STALE_MS + 15000
    ),
  });
  let presenceStopped = false;

  /**
   * shared: an On Job stale badge is deduped per (technician, last heartbeat).
   * A fresh fix seen by another replica changes the heartbeat, so a later
   * staleness is a new key and is announced again without any cross-replica
   * "clear" message. Other modes keep the plain technician id.
   */
  function staleKey(technicianId, t) {
    const id = String(technicianId);
    if (!PRESENCE_SHARED) return id;
    const at = t?.lastHeartbeatAt || t?.lastLocationAt;
    return `${id}:${at ? new Date(at).getTime() : 0}`;
  }

  function clearSosTimers(sosId) {
    const key = String(sosId);
    if (pendingExpireTimers.has(key)) {
      clearTimeout(pendingExpireTimers.get(key));
      pendingExpireTimers.delete(key);
    }
    if (inCallExpireTimers.has(key)) {
      clearTimeout(inCallExpireTimers.get(key));
      inCallExpireTimers.delete(key);
    }
  }

  /**
   * The customer cancels their own SOS. One rule for both ways in: the
   * `cancelSOS` socket event and POST /api/sos/:id/cancel, which the app
   * falls back to when its socket is down.
   *
   * Nothing is told to anyone until the caller runs `announce()`, so the
   * caller can answer the customer first.
   *
   * @returns {Promise<
   *   { ok: true, payload: object, announce: () => void } |
   *   { ok: false, status: number, payload: { message: string, code: string } }
   * >}
   */
  async function cancelSosByCustomer({ sosId, user, reason } = {}) {
    const trimmedReason = typeof reason === "string" ? reason.trim() : "";

    if (
      !trimmedReason ||
      trimmedReason === "cancelled_by_customer" ||
      trimmedReason === "other"
    ) {
      return {
        ok: false,
        status: 400,
        payload: {
          message: "Cancellation reason is required",
          code: "SOS_CANCEL_REASON_REQUIRED",
        },
      };
    }

    const customerId = String(user.id);
    const sos = await SOSRequest.findOneAndUpdate(
      {
        _id: sosId,
        customer_id: customerId,
        status: { $in: ["pending", "in_call"] },
        job_id: null,
      },
      {
        $set: {
          status: "cancelled",
          outcome: "cancelled",
          cancel_reason: trimmedReason.slice(0, 500),
        },
      },
      { new: true }
    );

    if (!sos) {
      const current = sosId
        ? await SOSRequest.findById(sosId).select("customer_id status job_id")
        : null;
      const own = current && assertSosAccess(current, user);
      return {
        ok: false,
        status: 409,
        payload: {
          message:
            own && current.job_id
              ? "A technician has already been dispatched for this SOS"
              : "SOS cannot be cancelled at this stage",
          code: own && current.job_id ? "SOS_JOB_CREATED" : "SOS_NOT_CANCELLABLE",
          ...(own ? { sos_id: String(current._id), status: current.status } : {}),
          ...(own && current.job_id ? { job_id: String(current.job_id) } : {}),
        },
      };
    }

    clearSosTimers(sos._id);
    const cancelledPayload = {
      sos_id: sos._id.toString(),
      status: "cancelled",
      cancel_reason: trimmedReason,
    };
    return {
      ok: true,
      payload: cancelledPayload,
      announce: () => {
        emitToUser(customerNamespace, customerId, "sosCancelled", cancelledPayload);
        require("./liveActivityPush").onCustomerEvent(
          String(customerId),
          "sosCancelled",
          cancelledPayload
        );
        emitToAdmins("sosCancelled", {
          sos_id: sos._id.toString(),
          customer_id: String(sos.customer_id),
          cancel_reason: trimmedReason,
        });
        recordAdminNotificationFireAndForget({
          type: "sos.cancelled",
          title: "SOS cancelled",
          body: trimmedReason || "A customer cancelled their SOS request.",
          data: { sos_id: sos._id.toString() },
        });
      },
    };
  }

  async function markSosExpired(sos, message) {
    // Kept for explicit cancel/admin tools — auto-expiry is disabled.
    // SOS stays pending/in_call until claimed, cancelled, or converted to a job.
    if (!sos || !["pending", "in_call"].includes(sos.status)) return false;
    if (sos.status === "in_call" && sos.job_id) return false;

    sos.status = "expired";
    if (message) sos.cancel_reason = message;
    await sos.save();
    clearSosTimers(sos._id);

    const customerId = String(sos.customer_id);
    const payload = {
      sos_id: sos._id.toString(),
      message:
        message ||
        "No dispatcher accepted your SOS request in time. Please try again or call support.",
    };
    await notifyCustomer(customerId, "sosExpired", payload);
    emitToAdmins("sosExpired", payload);
    recordAdminNotificationFireAndForget({
      type: "sos.expired",
      title: "SOS expired",
      body: payload.message || "An SOS request expired.",
      data: { sos_id: payload.sos_id },
    });
    return true;
  }

  function schedulePendingExpiry(_sos) {
    // No-op: customer sees a 60s "we'll contact you" promise timer in the app,
    // but the SOS request itself never auto-expires.
  }

  function scheduleInCallExpiry(_sos) {
    // No-op: in_call SOS also stays until job creation or customer cancel.
  }

  async function sweepStaleSos() {
    // Auto-expiry disabled — nothing to sweep for pending/in_call timeouts.
  }

  // Boot / periodic hook retained (no-op) for compatibility
  sweepStaleSos();
  setInterval(sweepStaleSos, 60 * 1000).unref?.();

  // On Job force-quit: emit stale (not Offline) when heartbeat exceeds window.
  // A live technician socket means the process is still up even if GPS and the
  // Dart 12s timer have gone quiet in the background — refresh presence so
  // dispatch does not show Disconnected for an app sitting in Recents.
  const ON_JOB_STALE_SWEEP_MS = 30000;
  async function sweepStaleOnJobTechnicians() {
    try {
      const cutoff = new Date(Date.now() - LOCATION_STALE_MS);
      const staleOnJob = await Technician.find({
        currentStatus: "On Job",
        isActive: true,
        ...presenceStaleMongoFilter(cutoff),
      }).select("_id lastLocationAt lastHeartbeatAt currentLocation");
      for (const t of staleOnJob) {
        const id = t._id.toString();
        const presence = await technicianPresence(id);
        if (presence === "present") {
          await refreshPresenceFromLiveSocket(t);
          continue;
        }
        if (presence === "unknown") continue;
        // shared: another replica's disconnect timer still owns this one.
        if (PRESENCE_SHARED && (await presenceGrace.state(id)) !== "clear") continue;
        const key = staleKey(id, t);
        if (!staleLocationEmittedFor.has(key)) {
          emitAdminTechnicianLocationStale(id, t.lastLocationAt, key);
        }
      }
    } catch (err) {
      console.error("On Job stale location sweep failed:", err);
      captureException(err);
    }
  }

  /**
   * Non-legacy sweeps never overlap: a run that outlives its interval (a slow
   * or stalled Redis/Mongo) used to be joined by the next one, and the pile
   * all fired together on recovery. The lease makes "one sweeper" hold across
   * replicas too; on a single replica it is always ours.
   */
  function guardedSweep(name, intervalMs, sweep) {
    if (PRESENCE_LEGACY) {
      const run = () => sweep();
      run.release = async () => {};
      return run;
    }
    let running = false;
    let held = null;
    const run = async function runGuardedSweep() {
      if (running || presenceStopped) return;
      running = true;
      try {
        held = await acquireLease(name, Math.max(5000, intervalMs - 5000), {
          holder: INSTANCE_ID,
        });
        if (!held) return;
        await sweep();
      } catch (err) {
        console.error(`[presence] ${name} failed:`, err);
        captureException(err);
      } finally {
        running = false;
      }
    };
    // Shutdown hands the sweep to the next replica at once instead of after
    // the lease expires.
    run.release = async () => {
      const lease = held;
      held = null;
      if (lease) await lease.release();
    };
    return run;
  }

  const runOnJobStaleSweep = guardedSweep(
    "tech-onjob-sweep",
    ON_JOB_STALE_SWEEP_MS,
    sweepStaleOnJobTechnicians
  );
  const onJobSweepTimer = setInterval(runOnJobStaleSweep, ON_JOB_STALE_SWEEP_MS);
  onJobSweepTimer.unref?.();

  // Durable offline reconciliation. The disconnect grace timers live only in this
  // process, so a restart/redeploy loses them and strands the technician at
  // "Online" forever (dispatchable, and still accruing online hours). Re-derive
  // presence from the DB: Online + no live socket anywhere + no heartbeat.
  // "On Job" is deliberately excluded — that flow surfaces a stale location
  // instead of flipping the technician Offline mid-job.
  const OFFLINE_SWEEP_MS = durationEnv("TECH_OFFLINE_SWEEP_MS", 60000);
  // A reconnect undoes an auto-Offline only this soon after it. A technician
  // swept Offline days ago who opens the app has not come back on shift: on
  // 28 Nov one auto-Offlined on 27 Nov was put back Online (dispatchable) just
  // by opening the app.
  const AUTO_OFFLINE_RESTORE_MS = durationEnv("TECH_AUTO_OFFLINE_RESTORE_MS", 60 * 60 * 1000);

  /**
   * Auto-Offline: the technician did not choose this, we inferred it from a
   * missing socket or a stale heartbeat. Stamp autoOfflineAt so a later
   * reconnect can undo it.
   */
  async function markTechnicianAutoOffline(technicianOrId) {
    if (!PRESENCE_LEGACY) {
      // One atomic Online->Offline with a stale heartbeat: never overwrites
      // On Job, never double-accrues. null = someone else won or the
      // technician is alive — the caller must not announce an Offline.
      const id = technicianOrId?._id || technicianOrId;
      const flipped = await autoOfflineIfStillOnline(id, { staleMs: LOCATION_STALE_MS });
      if (flipped) {
        presenceCounters.autoOffline += 1;
        // The decision is made: no replica needs to wait on this grace now.
        presenceGrace.clear(id);
      }
      return flipped;
    }
    const tech = await setTechnicianStatus(technicianOrId, "Offline");
    if (!tech) return null;
    await Technician.updateOne({ _id: tech._id }, { autoOfflineAt: new Date() });
    presenceCounters.autoOffline += 1;
    return tech;
  }

  /**
   * A technician whose socket comes back after we auto-Offlined them was never
   * really off shift — a tunnel or a backgrounded app is not a shift change.
   * Without this they stay Offline and undispatchable until they happen to
   * notice and toggle manually, which is invisible to both them and dispatch.
   */
  async function restoreAutoOfflinedTechnician(technicianId) {
    try {
      const tech = await Technician.findById(technicianId).select(
        "currentStatus autoOfflineAt"
      );
      if (!tech || !tech.autoOfflineAt) return;

      if (tech.currentStatus !== "Offline") {
        // Something already moved them on (e.g. a job assignment) — just clear.
        await Technician.updateOne({ _id: technicianId }, { autoOfflineAt: null });
        return;
      }

      const offlineForMs = Date.now() - new Date(tech.autoOfflineAt).getTime();
      if (!(offlineForMs <= AUTO_OFFLINE_RESTORE_MS)) {
        // Too long ago to be a signal gap: they stay Offline until they go
        // Online themselves, and this old stamp is not undone later either.
        await Technician.updateOne({ _id: technicianId }, { autoOfflineAt: null });
        devLog(`Technician ${technicianId} auto-Offline too old to restore — left Offline`);
        return;
      }

      await setTechnicianStatus(technicianId, "Online");
      // The reconnecting socket is the app-alive signal: stamp it before
      // announcing them, or the Live Map is told they are back AND stale.
      await Technician.updateOne(
        { _id: technicianId },
        { autoOfflineAt: null, lastHeartbeatAt: new Date() }
      );
      presenceCounters.restoredAfterAutoOffline += 1;
      await emitAdminTechnicianPresence(technicianId, "Online");
      devLog(`Technician ${technicianId} restored to Online after reconnect`);
    } catch (err) {
      console.error("Failed to restore auto-offlined technician:", err);
      captureException(err);
    }
  }

  async function sweepGhostOnlineTechnicians() {
    try {
      const cutoff = new Date(Date.now() - LOCATION_STALE_MS);
      const ghosts = await Technician.find({
        currentStatus: "Online",
        isActive: true,
        ...presenceStaleMongoFilter(cutoff),
      });
      for (const tech of ghosts) {
        const technicianId = tech._id.toString();
        // A disconnect timer in this process is already on the case.
        if (technicianOfflineTimers.has(technicianId)) continue;
        const presence = await technicianPresence(technicianId);
        if (presence === "present") {
          await refreshPresenceFromLiveSocket(tech);
          continue;
        }
        if (presence === "unknown") continue;
        // shared: a disconnect timer on another replica owns this decision
        // (or Redis cannot tell us it doesn't).
        if (PRESENCE_SHARED && (await presenceGrace.state(technicianId)) !== "clear") continue;
        if (!(await markTechnicianAutoOffline(tech))) continue;
        await emitAdminTechnicianPresence(technicianId, "Offline");
        devLog(`Technician ${technicianId} marked Offline by reconciliation sweep`);
      }
    } catch (err) {
      console.error("Ghost Online technician sweep failed:", err);
      captureException(err);
    }
  }

  const runGhostSweep = guardedSweep(
    "tech-ghost-sweep",
    OFFLINE_SWEEP_MS,
    sweepGhostOnlineTechnicians
  );
  const ghostSweepTimer = setInterval(runGhostSweep, OFFLINE_SWEEP_MS);
  ghostSweepTimer.unref?.();

  // Keep presence fresh for every technician whose app still holds a socket.
  //
  // The two sweeps above also do this, but only for technicians ALREADY past
  // the stale window, and they run on that same period: a technician refreshed
  // by one pass is a few milliseconds short of the cutoff on the next, so the
  // rescue lands every second pass and the heartbeat age swings 0..2x the
  // window. The Live Map then shows a connected technician as disconnected
  // about half the time. This pass refreshes at half the window, on a shorter
  // period, so a connected app never reaches the threshold at all.
  //
  // It only ever refreshes. It never marks anyone stale or Offline — those
  // decisions stay with the sweeps above, on their existing timing.
  const PRESENCE_REFRESH_SWEEP_MS = durationEnv("TECH_PRESENCE_REFRESH_SWEEP_MS", 20000);

  async function refreshPresenceForConnectedTechnicians() {
    // Nothing to do (and nothing worth alerting on) while the database is down.
    if (Technician.db?.readyState !== 1) return;
    try {
      const cutoff = new Date(Date.now() - Math.floor(LOCATION_STALE_MS / 2));
      const quiet = await Technician.find({
        currentStatus: { $in: ["Online", "On Job"] },
        isActive: true,
        ...presenceStaleMongoFilter(cutoff),
      }).select("_id lastLocationAt lastHeartbeatAt currentLocation");
      for (const tech of quiet) {
        // Legacy: the same fetchSockets() answer as before. Other modes: only
        // a definite "present" refreshes (this pass never Offlines anyone).
        if ((await technicianPresence(tech._id.toString())) === "present") {
          await refreshPresenceFromLiveSocket(tech);
        }
      }
    } catch (err) {
      console.error("Connected technician presence refresh failed:", err);
      captureException(err);
    }
  }

  const runPresenceRefreshSweep = guardedSweep(
    "tech-presence-refresh",
    PRESENCE_REFRESH_SWEEP_MS,
    refreshPresenceForConnectedTechnicians
  );
  const presenceRefreshSweepTimer = setInterval(
    runPresenceRefreshSweep,
    PRESENCE_REFRESH_SWEEP_MS
  );
  presenceRefreshSweepTimer.unref?.();

  function emitAdminTechnicianLocationStale(technician_id, lastLocationAt, key) {
    const id = technician_id.toString();
    // shared keys never get the plain-id delete; keep the set bounded.
    if (PRESENCE_SHARED && staleLocationEmittedFor.size > 1000) staleLocationEmittedFor.clear();
    staleLocationEmittedFor.add(key || id);
    emitToLiveMap("technicianLocationStale", {
      technician_id: id,
      lastLocationAt: lastLocationAt
        ? new Date(lastLocationAt).toISOString()
        : null,
      locationStale: true,
      presenceStale: true,
    });
  }

  const ADMIN_MAP_BATCH_MS = durationEnv("ADMIN_MAP_BATCH_MS", 2000);
  // Every fix used to go out twice — once immediately as technicianLocationUpdate
  // and again inside the ≤2s batch — so the admin client applied and re-rendered
  // each move twice, and an out-of-order pair could rubber-band a marker
  // backwards. The Live Map consumes technicianLocationBatch, so the duplicate
  // is now off by default; set ADMIN_MAP_LEGACY_EVENTS=true to roll back.
  const ADMIN_MAP_LEGACY_EVENTS =
    String(process.env.ADMIN_MAP_LEGACY_EVENTS ?? "false") === "true";
  /**
   * Admins watching the Live Map.
   *
   * Location and presence were broadcast namespace-wide, so every admin session
   * received the entire fleet's coordinates, phone numbers and vehicle plates on
   * every page — including the second notification socket that has no location
   * handlers at all. Only sockets that explicitly join get the feed now.
   */
  const LIVE_MAP_ROOM = "live-map";
  // Deploy escape hatch: an admin bundle from before joinLiveMap existed never
  // joins the room, so scoping the feed would leave its map blank. Set
  // LIVE_MAP_ROOM_SCOPED=false to fan out namespace-wide until the web client
  // has rolled out, then remove the override.
  const LIVE_MAP_ROOM_SCOPED =
    String(process.env.LIVE_MAP_ROOM_SCOPED ?? "true") === "true";
  const liveMap = () =>
    LIVE_MAP_ROOM_SCOPED ? adminNamespace.to(LIVE_MAP_ROOM) : adminNamespace;

  const adminLocationBatch = new Map();
  /**
   * Technicians we have already broadcast as Offline.
   *
   * A location fix arriving after that must not be fanned out to the admin map:
   * the batch flush lands up to ADMIN_MAP_BATCH_MS later, so an Offline event
   * was routinely followed by a trailing location for the same technician,
   * which the Live Map rendered as a resurrected marker.
   */
  const offlineTechnicians = new Set();

  /**
   * shared: every replica batches the fixes it receives, so every replica's
   * offlineTechnicians must hear about each Offline/Online decision, newest
   * decision first-class (an older one arriving late is ignored).
   */
  const mapStateAt = new Map(); // technician_id -> ms of the decision applied
  function applyMapState(id, state, at) {
    if ((mapStateAt.get(id) || 0) > at) return false;
    mapStateAt.set(id, at);
    if (state === "offline") {
      adminLocationBatch.delete(id);
      offlineTechnicians.add(id);
    } else if (state === "online") {
      offlineTechnicians.delete(id);
    }
    return true;
  }
  function shareMapState(id, state) {
    if (!PRESENCE_SHARED) return;
    const at = Date.now();
    mapStateAt.set(id, at);
    clusterEmit(adminNamespace, "presence:mapState", { technician_id: id, state, at });
  }

  function flushAdminLocationBatch() {
    if (adminLocationBatch.size === 0) return;
    const updates = [...adminLocationBatch.values()];
    adminLocationBatch.clear();
    emitToLiveMap("technicianLocationBatch", {
      updates,
      ts: new Date().toISOString(),
    });
  }

  const adminLocationBatchTimer = setInterval(flushAdminLocationBatch, ADMIN_MAP_BATCH_MS);

  /**
   * Read-only snapshot of this process's socket layer. Counts are LOCAL to
   * this instance (namespace.sockets / adapter.rooms), on purpose: they must
   * never wait on Redis. Served at GET /api/health/sockets (internal secret)
   * and logged as socket_stats.
   */
  function namespaceStats(namespace) {
    let registeredUsers = 0;
    for (const room of namespace.adapter?.rooms?.keys() || []) {
      if (room.startsWith("user:")) registeredUsers += 1;
    }
    return { sockets: namespace.sockets.size, registeredUsers };
  }

  function socketStats({ resetRuntime = false } = {}) {
    const { technicianLocationWriteStateSize } = require(
      "../../../clicks-shared/utils/technicianLocationWrite"
    );
    let liveMapSubscribers = 0;
    try {
      liveMapSubscribers = adminNamespace.adapter?.rooms?.get(LIVE_MAP_ROOM)?.size || 0;
    } catch (_) {
      liveMapSubscribers = 0;
    }
    return {
      engineClients: io.engine?.clientsCount ?? null,
      namespaces: {
        customer: namespaceStats(customerNamespace),
        technician: namespaceStats(technicianNamespace),
        admin: { ...namespaceStats(adminNamespace), liveMapSubscribers },
      },
      maps: {
        technicianOfflineTimers: technicianOfflineTimers.size,
        staleLocationEmittedFor: staleLocationEmittedFor.size,
        adminLocationBatch: adminLocationBatch.size,
        offlineTechnicians: offlineTechnicians.size,
        locationWriteState: technicianLocationWriteStateSize(),
        locationLogThrottle: technicianActivityThrottleSize(),
      },
      presence: {
        ...techPresence.stats(),
        ...presenceCounters,
        ...(PRESENCE_SHARED ? { grace: presenceGrace.stats() } : {}),
      },
      guards: { events: socketEventGuardStats(), handshakes: socketServerGuardStats() },
      runtime: runtimeStats({ reset: resetRuntime }),
    };
  }

  ensureEventLoopMonitor();
  // The socket_stats log line is off unless SOCKET_STATS_LOG_MS is set (the
  // runbook uses 60000); /api/health/sockets answers either way.
  const SOCKET_STATS_LOG_MS = Math.max(0, Number(process.env.SOCKET_STATS_LOG_MS ?? 0) || 0);
  if (SOCKET_STATS_LOG_MS > 0 && process.env.NODE_ENV !== "test") {
    const statsLogTimer = setInterval(() => {
      try {
        console.log(
          JSON.stringify({ level: "info", msg: "socket_stats", ...socketStats({ resetRuntime: true }) })
        );
      } catch (err) {
        console.error("socket_stats failed:", err.message);
      }
    }, SOCKET_STATS_LOG_MS);
    statsLogTimer.unref?.();
  }
  adminLocationBatchTimer.unref?.();

  /**
   * Socket still connected, GPS/heartbeat writes have gone quiet. Stamp
   * lastHeartbeatAt only — lastLocationAt stays the real GPS measurement time.
   */
  async function refreshPresenceFromLiveSocket(technician) {
    const id = technician._id.toString();
    const lastHeartbeatAt = new Date();
    await Technician.updateOne({ _id: id }, { lastHeartbeatAt });
    technician.lastHeartbeatAt = lastHeartbeatAt;
    const { latitude, longitude } = coordsFromTechnician(technician);
    if (latitude === 0 && longitude === 0) return;
    emitAdminTechnicianLocation(
      id,
      latitude,
      longitude,
      technician.lastLocationAt,
      lastHeartbeatAt
    );
  }

  function emitAdminTechnicianLocation(
    technician_id,
    latitude,
    longitude,
    lastLocationAt,
    lastHeartbeatAt
  ) {
    const id = technician_id.toString();
    if (offlineTechnicians.has(id)) return;
    staleLocationEmittedFor.delete(id);
    if (PRESENCE_SHARED && staleLocationEmittedFor.size > 0) {
      for (const key of staleLocationEmittedFor) {
        if (key.startsWith(`${id}:`)) staleLocationEmittedFor.delete(key);
      }
    }
    const heardIso = lastHeartbeatAt
      ? new Date(lastHeartbeatAt).toISOString()
      : new Date().toISOString();
    const gpsIso = lastLocationAt
      ? new Date(lastLocationAt).toISOString()
      : heardIso;
    const gpsStale = isLocationStale(gpsIso);

    adminLocationBatch.set(id, {
      technician_id: id,
      latitude,
      longitude,
      updatedAt: heardIso,
      lastLocationAt: gpsIso,
      lastHeartbeatAt: heardIso,
      locationStale: gpsStale,
      presenceStale: false,
    });

    if (ADMIN_MAP_LEGACY_EVENTS) {
      emitToLiveMap("technicianLocationUpdate", {
        technician_id: id,
        latitude,
        longitude,
        updatedAt: heardIso,
        lastLocationAt: gpsIso,
        lastHeartbeatAt: heardIso,
        locationStale: gpsStale,
        presenceStale: false,
      });
    }
  }

  /** On Job techs stay on the map but surface stale when heartbeat stops. */
  function scheduleOnJobStaleCheck(technicianId, locationAge) {
    const checkAndEmit = async () => {
      if ((await technicianPresence(technicianId)) !== "absent") return;
      try {
        const t = await Technician.findById(technicianId).select(
          "currentStatus lastLocationAt lastHeartbeatAt"
        );
        if (!t || t.currentStatus !== "On Job") return;
        if (isPresenceStale(t, LOCATION_STALE_MS)) {
          emitAdminTechnicianLocationStale(
            technicianId,
            t.lastLocationAt,
            staleKey(technicianId, t)
          );
        }
      } catch (err) {
        console.error("On Job stale check failed:", err);
        captureException(err);
      }
    };

    if (locationAge >= LOCATION_STALE_MS) {
      checkAndEmit();
      return;
    }

    const delay = Math.max(0, LOCATION_STALE_MS - locationAge);
    const followUp = setTimeout(async () => {
      technicianOfflineTimers.delete(technicianId);
      await checkAndEmit();
    }, delay);
    followUp.unref?.();
    technicianOfflineTimers.set(technicianId, followUp);
  }

  async function emitAdminTechnicianPresence(technicianId, status) {
    try {
      if (status === "Offline") {
        const id = technicianId.toString();
        // Drop any pending batch entry before announcing the departure,
        // otherwise the next flush re-adds them to the map.
        adminLocationBatch.delete(id);
        offlineTechnicians.add(id);
        shareMapState(id, "offline");
        emitToLiveMap("technicianOffline", { technician_id: id });
        return;
      }

      const technician = await Technician.findById(technicianId)
        .select(
          "firstName lastName phone profilePicture currentStatus currentLocation assignedVehicle lastLocationAt lastHeartbeatAt"
        )
        .populate({
          path: "assignedVehicle",
          select: "plateNumber make model",
          populate: [
            { path: "make", select: "makeName" },
            { path: "model", select: "modelName" },
          ],
        });

      if (!technician) return;

      // Live Map only shows Online / On Job
      if (!["Online", "On Job"].includes(technician.currentStatus)) {
        const offId = technician._id.toString();
        adminLocationBatch.delete(offId);
        offlineTechnicians.add(offId);
        shareMapState(offId, "offline");
        emitToLiveMap("technicianOffline", { technician_id: offId });
        return;
      }

      // Back on the map — allow their location fanout again.
      offlineTechnicians.delete(technician._id.toString());
      shareMapState(technician._id.toString(), "online");

      emitToLiveMap(
        "technicianOnline",
        buildAdminTechnicianPayload(technician)
      );
    } catch (err) {
      console.error("Error emitting admin technician presence:", err);
      captureException(err);
    }
  }

  // shared: messages from the other replicas (serverSideEmit never echoes to
  // the sender, so each handler only ever sees another replica's decision).
  if (PRESENCE_SHARED) {
    // The technician registered on another replica: our disconnect timer for
    // them is moot. Missing this message is safe — the timer still probes
    // the cluster before it acts.
    technicianNamespace.on("presence:cancelGrace", (msg) => {
      const id = msg?.technician_id ? String(msg.technician_id) : null;
      if (!id || !technicianOfflineTimers.has(id)) return;
      clearTimeout(technicianOfflineTimers.get(id));
      technicianOfflineTimers.delete(id);
    });
    adminNamespace.on("presence:mapState", (msg) => {
      const id = msg?.technician_id ? String(msg.technician_id) : null;
      if (!id) return;
      applyMapState(id, msg.state, Number(msg.at) || 0);
    });
  }

  // Admin namespace handlers
  adminNamespace.on("connection", (socket) => {
    devLog("Admin connected:", socket.id);
    socket.join(adminMarketRoom(keepSocketInMarket(socket)));

    socket.on("register", () => {
      const adminId = String(socket.user.id);
      socket.join(userRoom(adminId));
      socket.adminId = adminId;
      devLog(`Admin ${adminId} registered with socket ${socket.id}`);
    });

    // Opt in to the technician location/presence feed. Only the Live Map does.
    socket.on("joinLiveMap", async () => {
      // An admin socket can stay open for a whole shift: before it gets the
      // whole fleet's positions, check the sign-in is still good (account
      // still active, not revoked since the socket connected). A database
      // blip does not lock the map: only a definite "no" refuses.
      try {
        const admin = await Admin.findOne({ _id: socket.user?.id, isActive: true })
          .select("authTokenVersion role countryCode access")
          .lean();
        if (!admin || !adminTokenVersionMatches(socket.user, admin)) {
          socket.emit("error", { message: "Session expired", code: "SESSION_REVOKED" });
          socket.disconnect(true);
          return;
        }
        // Still works in this socket's country (head office may have taken
        // it off their list since the socket connected).
        const staffAccess = require("../../../clicks-shared/services/staffAccess");
        if (!staffAccess.worksIn("admin", admin, socket.countryCode)) {
          socket.emit("error", {
            message: "You do not work in that country",
            code: "COUNTRY_NOT_ALLOWED",
          });
          socket.disconnect(true);
          return;
        }
      } catch (err) {
        console.error("joinLiveMap session check failed:", err.message);
      }
      socket.join(LIVE_MAP_ROOM);
      socket.join(
        liveMapMarketRoom(socket.countryCode || countryRegistry.DEFAULT_COUNTRY_CODE)
      );
      devLog(`Admin ${socket.user?.id} joined the live map feed`);
    });

    socket.on("leaveLiveMap", () => {
      socket.leave(LIVE_MAP_ROOM);
      socket.leave(
        liveMapMarketRoom(socket.countryCode || countryRegistry.DEFAULT_COUNTRY_CODE)
      );
    });

    // Admin claims SOS (Create Job) — first claim wins
    socket.on("sosAccepted", async (data) => {
      try {
        const { sos_id, customer_id } = data;
        const adminId = socket.user?.id;
        devLog(`Admin ${adminId} claiming SOS ${sos_id}`);

        const now = new Date();
        // First claim wins — the guard lives in the update filter so two dispatchers
        // racing on the same SOS cannot both pass a read-then-save check.
        // $min keeps the earliest stamp (and sets it when the field is absent),
        // matching the old `sos.in_call_at || now` semantics.
        const sos = await SOSRequest.findOneAndUpdate(
          {
            _id: sos_id,
            status: { $in: ["pending", "in_call"] },
            $or: [
              { claimed_by: null },
              { claimed_by: { $exists: false } },
              { claimed_by: adminId },
            ],
          },
          {
            // A claim is also a sign of life: the auto-release clock runs
            // from claim_renewed_at (clicks-shared/services/sosEscalation.js).
            $set: { status: "in_call", claimed_by: adminId, claim_renewed_at: now },
            $min: { in_call_at: now, claimed_at: now },
          },
          // strict: false keeps claim_renewed_at where the schema does not list it.
          { new: true, strict: false }
        );

        if (!sos) {
          // Either the SOS is gone/terminal, or another dispatcher won the race.
          const current = await SOSRequest.findById(sos_id).select(
            "status claimed_by customer_id"
          );
          if (
            current &&
            ["pending", "in_call"].includes(current.status) &&
            current.claimed_by &&
            String(current.claimed_by) !== String(adminId)
          ) {
            // Only the loser hears about it. Everyone else already got
            // `sosClaimed` from the winning claim; sending it again made every
            // dispatcher's screen chime for a claim that changed nothing.
            socket.emit("error", {
              message: "SOS already claimed by another dispatcher",
              code: "SOS_ALREADY_CLAIMED",
              sos_id,
              claimed_by: current.claimed_by.toString(),
            });
            return;
          }
          socket.emit("error", {
            message: "SOS is no longer available",
            code: "SOS_UNAVAILABLE",
            sos_id,
          });
          return;
        }

        clearSosTimers(sos._id);
        scheduleInCallExpiry(sos);

        emitToAdmins("sosClaimed", {
          sos_id: sos._id.toString(),
          admin_id: String(adminId),
          customer_id: String(sos.customer_id),
        });

        // Always the SOS's own customer, never a client-supplied id.
        await notifyCustomer(String(sos.customer_id), "sosInCall", {
          sos_id: sos._id.toString(),
          status: "in_call",
          claimed_at: sos.claimed_at,
          message:
            "An operator is reviewing your request and will call you shortly",
        });
      } catch (err) {
        console.error("Error handling sosAccepted:", err);
        captureException(err);
        socket.emit("error", { message: "Failed to claim SOS" });
      }
    });

    // A dispatcher's screen says "I just handled this" (declined a booking,
    // decided a hold request) so the same popup comes down on every other
    // dispatcher's screen at once. The admin API has no socket of its own.
    // Nothing is taken on trust: the row is read here and the popup is only
    // withdrawn when the booking or the hold request really is no longer open.
    socket.on("adminHandled", async (data, ack) => {
      const reply = (payload) => {
        if (typeof ack === "function") {
          try {
            ack(payload);
          } catch (_) {
            /* ignore */
          }
        }
      };
      try {
        const kind = String(data?.kind || "");
        const id = String(data?.id || "");
        if (!mongoose.isValidObjectId(id)) return reply({ ok: false, code: "BAD_ID" });
        if (kind === "service_request") {
          const sr = await ServiceRequest.findById(id).select("status job_id").lean();
          if (!sr || (sr.status === "pending" && !sr.job_id)) {
            return reply({ ok: false, code: "STILL_OPEN" });
          }
          emitToAdmins("serviceRequestCancelled", {
            service_request_id: id,
            status: sr.status,
            job_id: sr.job_id ? String(sr.job_id) : null,
            handled: true,
          });
          return reply({ ok: true });
        }
        if (kind === "hold_request") {
          const job = await Job.findById(id).select("hold_request job_status").lean();
          if (!job || job.hold_request?.status === "pending") {
            return reply({ ok: false, code: "STILL_OPEN" });
          }
          emitToAdmins("holdRequestResolved", {
            job_id: id,
            status: job.hold_request?.status || null,
            job_status: job.job_status,
          });
          return reply({ ok: true });
        }
        return reply({ ok: false, code: "UNKNOWN_KIND" });
      } catch (err) {
        console.error("Error handling adminHandled:", err);
        captureException(err);
        return reply({ ok: false, code: "FAILED" });
      }
    });

    // Admin cancels job mid-job — same shared service as the REST endpoint
    // (POST /api/jobs/:id/cancel on the admin API). A paid job needs a refund
    // decision: { refund: "full"|"partial"|"none", refund_amount?, reason }.
    socket.on("adminCancelJob", async (data, ack) => {
      const reply = (payload) => {
        if (typeof ack === "function") {
          try {
            ack(payload);
          } catch (_) {
            /* ignore */
          }
        }
      };
      try {
        const { job_id, reason, refund, refund_amount, refund_reason } = data || {};
        // Same rule as the REST endpoint: only a full admin takes a refund
        // decision on a paid job (dispatchers cannot move money).
        if (refund && !["Super Admin", "Admin"].includes(String(socket.user?.role || ""))) {
          const denied = {
            message: "Only an admin can take a refund decision on a paid job",
            code: "REFUND_DECISION_FORBIDDEN",
            job_id,
          };
          socket.emit("error", denied);
          reply({ ok: false, ...denied });
          return;
        }
        devLog(`Admin cancelling job ${job_id}`);
        const { cancelJob } = require("../../../clicks-shared/services/cancelJob");
        const result = await cancelJob({
          jobId: job_id,
          actor: "admin",
          actorId: socket.user?.id,
          reason:
            (typeof reason === "string" && reason.trim()) || "Cancelled by admin",
          refund: refund
            ? {
                decision: refund,
                amount: refund_amount,
                reason: refund_reason || reason,
              }
            : undefined,
          notifier: {
            technicianPresence: (techId, status) =>
              emitAdminTechnicianPresence(techId, status),
            technicianJobEvent: (techId, event, payload) =>
              notifyTechnicianJobEvent(techId, event, payload),
          },
        });

        const confirmation = {
          ...(result.payload || {
            job_id: String(job_id),
            status: "cancelled",
          }),
          already_cancelled: !!result.alreadyCancelled,
          message: "Job cancelled successfully",
        };
        socket.emit("jobCancelled", confirmation);
        reply({ ok: true, ...confirmation });
        devLog(`Job ${job_id} cancelled by admin`);
      } catch (err) {
        if (!err.status || err.status >= 500) {
          console.error("Error cancelling job:", err);
          captureException(err);
        }
        const payload = {
          message: err.status ? err.message : "Failed to cancel job",
          code: err.code || "JOB_CANCEL_FAILED",
          job_id: data?.job_id,
        };
        socket.emit("error", payload);
        reply({ ok: false, ...payload });
      }
    });

    socket.on("disconnect", () => {
      if (socket.adminId) {
        devLog(`Admin ${socket.adminId} disconnected`);
      }
    });
  });

  // Customer namespace handlers
  customerNamespace.on("connection", (socket) => {
    devLog("Customer connected:", socket.id);

    // Customer registers their ID (from JWT — ignore client-supplied id)
    socket.on("register", () => {
      const customerId = String(socket.user.id);
      socket.join(userRoom(customerId));
      socket.customerId = customerId;
      devLog(`Customer ${customerId} registered with socket ${socket.id}`);
    });

    // Creating an SOS lives in handleCreateSOS (below), so the plain HTTP
    // route (POST /api/sos) runs exactly the same code.
    socket.on("createSOS", (data, ack) => handleCreateSOS(socket, data, ack));

    // Customer cancels SOS. Conditional update (scenario 43): only an open
    // SOS with no job can be cancelled, so a job created a moment earlier
    // wins and the customer is told instead of being sent Home.
    socket.on("cancelSOS", async (data, ack) => {
      const reply = (payload) => {
        if (typeof ack === "function") {
          try {
            ack(payload);
          } catch (_) {
            /* ignore */
          }
        }
      };
      try {
        const { sos_id, reason } = data || {};
        const result = await cancelSosByCustomer({
          sosId: sos_id,
          user: socket.user,
          reason,
        });
        if (!result.ok) {
          socket.emit("error", result.payload);
          reply({ ok: false, ...result.payload });
          return;
        }
        reply({ ok: true, ...result.payload });
        result.announce();
      } catch (err) {
        console.error("Error cancelling SOS:", err);
        captureException(err);
        const payload = { message: "Failed to cancel SOS", details: err.message };
        socket.emit("error", payload);
        reply({ ok: false, ...payload });
      }
    });

    socket.on("disconnect", () => {
      if (socket.customerId) {
        devLog(`Customer ${socket.customerId} disconnected`);
      }
    });
  });

    // Customer creates SOS request. `socket` is the customer's socket, or a
    // stand-in with the same `user` when the request came over HTTP.
    //
    // Handshake (scenario 30): the client passes an ack callback and waits up
    // to 10 s for it; `sosCreated` also goes to the customer's room so every
    // device (and a reconnected socket) hears it. Idempotency (scenario 29):
    // a repeat with the same client_request_id, or a second device racing
    // into the unique "one live SOS" index, resolves to the existing SOS.
    async function handleCreateSOS(socket, data, ack) {
      const reply = (payload) => {
        if (typeof ack === "function") {
          try {
            ack(payload);
          } catch (_) {
            /* client went away */
          }
        }
      };
      const emitSosError = (payload) => {
        socket.emit("error", payload);
        socket.emit("sosError", payload);
        reply({ ok: false, ...payload });
      };

      try {
        const { getLaunchFlags } = require("../utils/featureFlags");

        if (!getLaunchFlags().publicSos) {
          emitSosError({
            message: "SOS is temporarily disabled",
            code: "LAUNCH_PUBLIC_SOS_OFF",
          });
          return;
        }

        const customer_id = String(socket.user.id);
        // A socket that never sent `register` still gets the room events.
        socket.join(userRoom(customer_id));
        socket.customerId = customer_id;

        const body = data && typeof data === "object" ? data : {};
        const {
          customer_vehicle_id,
          latitude,
          longitude,
          skip_vehicle: skipVehicleRaw,
          service_type: serviceTypeRaw,
        } = body;
        const clientRequestId =
          typeof body.client_request_id === "string" &&
          body.client_request_id.trim()
            ? body.client_request_id.trim().slice(0, 64)
            : null;
        const skipVehicle =
          skipVehicleRaw === true ||
          skipVehicleRaw === "true" ||
          (!customer_vehicle_id && skipVehicleRaw !== false);
        const service_type =
          typeof serviceTypeRaw === "string" && serviceTypeRaw.trim()
            ? serviceTypeRaw.trim()
            : null;
        // CarPlay, Siri, the lock screen and the watches (utils/sosCarRules).
        const sosCarRules = require("../../../clicks-shared/utils/sosCarRules");
        const source = sosCarRules.normalizeSosSource(body.source);
        const reportedIssue = sosCarRules.normalizeSosIssue(body.issue);
        const locationUnknown = sosCarRules.isLocationUnknownSos(body);

        devLog("Received createSOS:", {
          customer_id,
          customer_vehicle_id,
          latitude,
          longitude,
          skipVehicle,
          service_type,
          clientRequestId,
        });

        const sosCreatedPayload = async (sos, extra = {}) => {
          const { isHighDemand } = require("../../../clicks-shared/utils/sosBusy");
          const highDemand = await isHighDemand().catch(() => false);
          return {
            sos_id: sos._id.toString(),
            status: sos.status,
            expires_at: sos.broadcast_expires_at,
            client_request_id: sos.client_request_id || null,
            outstanding_balance: sos.outstanding_balance || 0,
            outstanding_job_ids: (sos.outstanding_job_ids || []).map(String),
            high_demand: highDemand,
            ...extra,
          };
        };

        // Replay of a request we already accepted: same answer, no new SOS.
        if (clientRequestId) {
          const replay = await SOSRequest.findOne({
            customer_id,
            client_request_id: clientRequestId,
          });
          if (replay) {
            const payload = await sosCreatedPayload(replay, { duplicate: true });
            reply({ ok: true, ...payload });
            if (["pending", "in_call"].includes(replay.status)) {
              emitToUser(customerNamespace, customer_id, "sosCreated", payload);
            }
            return;
          }
        }

        if (!locationUnknown && !sosCarRules.hasCoordinates(latitude, longitude)) {
          emitSosError({
            message: "Location is required to create an SOS",
            code: "SOS_LOCATION_REQUIRED",
          });
          return;
        }

        // The market of an SOS is where its pin is; with no pin, the market
        // the customer last used.
        let sosCountry;
        try {
          if (locationUnknown) {
            const owner = await Customer.findById(customer_id).select("lastMarketCode").lean();
            sosCountry =
              (await countryRegistry.getCountry(
                sosCarRules.marketCodeWithoutPin(owner, countryRegistry.DEFAULT_COUNTRY_CODE)
              )) || (await countryRegistry.getCountry(countryRegistry.DEFAULT_COUNTRY_CODE));
          } else {
            const { countryFromPoint } = require("../../../clicks-shared/utils/serviceAreas");
            try {
              sosCountry = (await countryFromPoint(latitude, longitude, "sos")).country;
              require("../utils/customerMarket").rememberCustomerMarket(
                socket.user.id,
                sosCountry.code
              );
            } catch (placeErr) {
              // A few listed customers may ask from anywhere: their SOS goes
              // to the market they last used (utils/sosAnywhere).
              const { sosAnywhereMarket } = require("../../../clicks-shared/utils/sosAnywhere");
              sosCountry = await sosAnywhereMarket(customer_id, placeErr);
              if (!sosCountry) throw placeErr;
            }
          }
          // SOS can be on in one market and off in another.
          const marketSos = countryRegistry.marketFlags(
            sosCountry,
            require("../utils/featureFlags").getLaunchFlags()
          ).publicSos;
          if (!marketSos) {
            emitSosError({
              message: "SOS is temporarily disabled",
              code: "LAUNCH_PUBLIC_SOS_OFF",
            });
            return;
          }
        } catch (coverageErr) {
          emitSosError({
            message: coverageErr.message,
            code: coverageErr.code || "OUTSIDE_COVERAGE",
          });
          return;
        }

        const activeSosError = (activeSos) => ({
          message: "You already have an active SOS request",
          code: "SOS_ALREADY_ACTIVE",
          sos_id: activeSos._id.toString(),
          status: activeSos.status,
          expires_at: activeSos.broadcast_expires_at,
        });

        const activeSos = await SOSRequest.findOne({
          customer_id,
          status: { $in: ["pending", "in_call"] },
        });
        if (activeSos) {
          emitSosError(activeSosError(activeSos));
          return;
        }

        // Throttle (scenario 36): every create pages every dispatcher.
        const throttleMax = Number(process.env.SOS_CREATE_MAX_PER_WINDOW || 3);
        const throttleWindowMs = durationEnv("SOS_CREATE_WINDOW_MS", 10 * 60 * 1000);
        const recentCount = await SOSRequest.countDocuments({
          customer_id,
          createdAt: { $gte: new Date(Date.now() - throttleWindowMs) },
        });
        if (Number.isFinite(throttleMax) && recentCount >= throttleMax) {
          recordAdminNotificationFireAndForget({
            type: "sos.throttled",
            title: "SOS throttled",
            body: `A customer hit the SOS limit (${throttleMax} in ${Math.round(
              throttleWindowMs / 60000
            )} min).`,
            data: { customer_id },
          });
          emitSosError({
            message:
              "You've sent several SOS requests in a short time. Please call us if you still need help.",
            code: "SOS_THROTTLED",
          });
          return;
        }

        try {
          const {
            assertCustomerCanCreateSos,
          } = require("../../../clicks-shared/utils/customerBookingGuard");
          await assertCustomerCanCreateSos({
            customerId: customer_id,
            customerVehicleId: customer_vehicle_id,
            skipVehicle,
          });
        } catch (bookErr) {
          emitSosError({
            message: bookErr.message,
            code: bookErr.code || "LIVE_JOB_ACTIVE",
          });
          return;
        }

        const pendingImmediateService = await ServiceRequest.findOne({
          customer_id,
          timing: "immediate",
          status: "pending",
        });
        if (pendingImmediateService) {
          emitSosError({
            message: "You already have a pending service request",
            code: "SERVICE_REQUEST_ALREADY_ACTIVE",
            service_request_id: pendingImmediateService._id.toString(),
          });
          return;
        }

        const customer = await Customer.findById(customer_id);
        if (!customer) {
          console.error('Customer not found:', customer_id);
          emitSosError({ message: 'Customer not found' });
          return;
        }

        let vehicle = null;
        if (!skipVehicle) {
          if (!customer_vehicle_id) {
            emitSosError({
              message: "Please select a vehicle or choose Skip vehicle",
              code: "SOS_VEHICLE_REQUIRED",
            });
            return;
          }
          vehicle = await CustomerVehicle.findById(customer_vehicle_id)
            .populate("vehicle_make")
            .populate("vehicle_model");
          if (!vehicle || !assertVehicleOwner(vehicle, socket.user)) {
            console.error("Vehicle not found:", customer_vehicle_id);
            emitSosError({
              message: "Vehicle not found",
              code: "SOS_VEHICLE_NOT_FOUND",
            });
            return;
          }
        }

        // Unpaid balance never blocks the SOS (scenario 91) — dispatch sees
        // it and the technician can collect it.
        const {
          outstandingBalanceForCustomer,
        } = require("../../../clicks-shared/utils/customerBookingGuard");
        const outstanding = await outstandingBalanceForCustomer(customer_id).catch(
          () => ({ outstanding_balance: 0, outstanding_job_ids: [] })
        );

        const accuracyRaw = Number(body.accuracy_m);
        const accuracyM =
          Number.isFinite(accuracyRaw) && accuracyRaw >= 0 ? accuracyRaw : null;
        const fixTimeRaw = body.fix_time ? new Date(body.fix_time) : null;
        const fixTime =
          fixTimeRaw && !Number.isNaN(fixTimeRaw.getTime()) ? fixTimeRaw : null;
        const locationSource = ["gps", "manual_pin"].includes(body.location_source)
          ? body.location_source
          : null;
        const createdVia = ["wear_os", "apple_watch"].includes(body.created_via)
          ? body.created_via
          : "app";

        const expiresAt = new Date(Date.now() + broadcastMs());
        const {
          stampBusinessHours,
        } = require("../../../clicks-shared/utils/qatarBusinessHours");
        // Office hours on the SOS's own market clock (Cairo for Egypt).
        const hours = stampBusinessHours(new Date(), sosCountry?.timezone);

        const sos = new SOSRequest({
          countryCode: sosCountry.code,
          customer_id,
          ...(vehicle ? { customer_vehicle_id: vehicle._id } : {}),
          ...(locationUnknown
            ? { location_unknown: true }
            : {
                location: {
                  type: "Point",
                  coordinates: [Number(longitude), Number(latitude)],
                },
              }),
          source,
          reported_issue: reportedIssue,
          status: "pending",
          ...(service_type ? { service_type } : {}),
          broadcast_started_at: new Date(),
          broadcast_expires_at: expiresAt,
          after_hours: hours.after_hours,
          next_open_at: hours.next_open_at,
          client_request_id: clientRequestId,
          accuracy_m: accuracyM,
          fix_time: fixTime,
          location_source: locationSource,
          created_via: createdVia,
          outstanding_balance: outstanding.outstanding_balance,
          outstanding_job_ids: outstanding.outstanding_job_ids,
        });

        try {
          await sos.save();
        } catch (saveErr) {
          if (saveErr?.code !== 11000) throw saveErr;
          // Lost the race to another device / a replay: hand back the winner.
          const winner =
            (clientRequestId &&
              (await SOSRequest.findOne({
                customer_id,
                client_request_id: clientRequestId,
              }))) ||
            (await SOSRequest.findOne({
              customer_id,
              status: { $in: ["pending", "in_call"] },
            }));
          if (
            winner &&
            clientRequestId &&
            winner.client_request_id === clientRequestId
          ) {
            const payload = await sosCreatedPayload(winner, { duplicate: true });
            reply({ ok: true, ...payload });
            emitToUser(customerNamespace, customer_id, "sosCreated", payload);
            return;
          }
          if (winner) {
            emitSosError(activeSosError(winner));
            return;
          }
          throw saveErr;
        }
        schedulePendingExpiry(sos);

        const createdPayload = await sosCreatedPayload(sos);
        reply({ ok: true, ...createdPayload });
        emitToUser(customerNamespace, customer_id, "sosCreated", createdPayload);

        const sosData = {
          sos_id: sos._id.toString(),
          customer_id: customer._id.toString(),
          customer_vehicle_id: vehicle ? vehicle._id.toString() : null,
          skip_vehicle: !vehicle,
          customer: {
            id: customer._id.toString(),
            name: `${customer.first_name || ''} ${customer.last_name || ''}`.trim() || 'Unknown',
            phone: customer.phone_number || 'Unknown'
          },
          vehicle: vehicle
            ? {
                id: vehicle._id.toString(),
                make: vehicle.vehicle_make?.makeName || "Unknown",
                model: vehicle.vehicle_model?.modelName || "Unknown",
                year: vehicle.year || "Unknown",
                color: vehicle.vehicle_color || "Unknown",
                plate: vehicle.plate_number || "Unknown",
              }
            : {
                id: null,
                make: "Not provided",
                model: "—",
                year: "—",
                color: "—",
                plate: "—",
              },
          location: locationUnknown
            ? {
                latitude: null,
                longitude: null,
                coordinates: "",
                accuracy_m: null,
                fix_time: null,
                source: null,
              }
            : {
                latitude: Number(latitude),
                longitude: Number(longitude),
                coordinates: `${latitude}, ${longitude}`,
                accuracy_m: accuracyM,
                fix_time: fixTime,
                source: locationSource,
              },
          location_unknown: locationUnknown,
          priority: locationUnknown ? "urgent" : "normal",
          source,
          reported_issue: reportedIssue,
          created_via: createdVia,
          service_type,
          expires_at: expiresAt,
          status: "pending",
          escalation_level: 0,
          outstanding_balance: outstanding.outstanding_balance,
          outstanding_job_ids: outstanding.outstanding_job_ids.map(String),
          // The dispatcher's popup shows these; it used to read them from a
          // payload that never carried them.
          after_hours: !!hours.after_hours,
          next_open_at: hours.next_open_at || null,
          upcoming_bookings: await slimUpcomingBookings(customer._id),
          createdAt: sos.createdAt,
        };

        devLog(`Broadcasting SOS ${sos._id} to admin namespace`);
        emitToAdmins('newSOSRequest', sosData);
        recordAdminNotificationFireAndForget({
          type: "sos.new",
          title: "New SOS request",
          body: sosData.customer?.name
            ? `SOS from ${sosData.customer.name}`
            : "A customer submitted a new SOS request.",
          data: {
            sos_id: String(sos._id),
            customer_id: String(customer_id),
          },
        });
        sendAdminDispatchPush("admin_sos", {
          sos_id: String(sos._id),
          customer_id: String(customer_id),
          ...(locationUnknown ? { location_unknown: "1", priority: "urgent" } : {}),
        }).catch((err) => {
          console.error("[fcm] admin SOS push failed:", err.message);
        });

        if (locationUnknown) {
          emitToAdmins("sosLocationUnknown", {
            sos_id: String(sos._id),
            customer_id: String(customer_id),
            customer: sosData.customer,
            vehicle: sosData.vehicle,
            source,
            priority: "urgent",
            action: "call_customer",
          });
          recordAdminNotificationFireAndForget({
            type: "sos.location_unknown",
            title: "URGENT: call the customer, SOS has no location",
            body: `${sosData.customer?.name || "A customer"} (${
              sosData.customer?.phone || "no phone"
            }) sent an SOS from the car with no GPS fix. Call now to find where they are.`,
            data: {
              sos_id: String(sos._id),
              customer_id: String(customer_id),
              priority: "urgent",
            },
          });
        }

      } catch (err) {
        console.error("Error creating SOS:", err);
        captureException(err);
        const payload = { message: "Failed to create SOS request", details: err.message };
        socket.emit("error", payload);
        reply({ ok: false, code: "SOS_CREATE_FAILED", ...payload });
      }
    }

  /**
   * Creates an SOS over plain HTTP (POST /api/sos): a watch, or the app when
   * its socket is down. Same rules and same answers as the `createSOS` socket
   * event, because it runs the same handler.
   *
   * @returns {Promise<object>} the handler's answer: `{ ok: true, sos_id, ... }`
   *   or `{ ok: false, code, message }`.
   */
  function createSosOverHttp({ user, body } = {}) {
    return new Promise((resolve) => {
      let answered = false;
      const answer = (payload) => {
        if (answered) return;
        answered = true;
        resolve(payload);
      };
      const standIn = { id: "http", user, emit() {}, join() {} };
      handleCreateSOS(standIn, body, answer)
        .catch((err) => {
          captureException(err);
        })
        .then(() =>
          answer({ ok: false, code: "SOS_CREATE_FAILED", message: "Failed to create SOS request" })
        );
    });
  }

  // Technician namespace handlers
  technicianNamespace.on("connection", (socket) => {
    devLog("Technician connected:", socket.id);
    rememberTechnicianMarket(socket.user.id, keepSocketInMarket(socket));

    // Technician registers their ID (from JWT — ignore client-supplied id)
    socket.on("register", async (data) => {
      const technicianId = String(socket.user.id);
      // Cancel pending offline mark from a brief disconnect
      if (technicianOfflineTimers.has(technicianId)) {
        clearTimeout(technicianOfflineTimers.get(technicianId));
        technicianOfflineTimers.delete(technicianId);
      }
      socket.join(userRoom(technicianId));
      socket.technicianId = technicianId;
      const wantsLifecycle = Boolean(data && typeof data === "object" && data.lifecycle === true);
      // The app's socket client fires both onConnect and onReconnect on every
      // reconnect, so each one arrives as two registers on the same socket.
      // The second within the window has nothing new to do (the room and the
      // timer are handled above): skip the duplicate activity row, restore
      // check and presence write. Old app builds benefit too.
      const now = Date.now();
      const lastRegisterAt = socket.data.techRegisteredAt || 0;
      if (REGISTER_DEDUPE_MS > 0 && now - lastRegisterAt < REGISTER_DEDUPE_MS) {
        if (wantsLifecycle && !socket.data.techLifecycleMarked) {
          socket.data.techLifecycleMarked = true;
          Technician.updateOne({ _id: technicianId }, { appLifecycleCapable: true }).catch(
            (err) => {
              console.error("Failed to mark technician lifecycle-capable:", err);
              captureException(err);
            }
          );
        }
        devLog(`Technician ${technicianId} duplicate register on ${socket.id} ignored`);
        return;
      }
      socket.data.techRegisteredAt = now;
      if (wantsLifecycle) socket.data.techLifecycleMarked = true;
      devLog(`Technician ${technicianId} registered with socket ${socket.id}`);
      if (PRESENCE_SHARED) {
        // Another replica may be holding this technician's disconnect grace.
        // Cancel it, then make the heartbeat fresh BEFORE the restore below:
        // that replica's auto-Offline is one atomic write that needs a stale
        // heartbeat, so it now misses — and if it already landed, the
        // restore sees autoOfflineAt and puts them back Online.
        clusterEmit(technicianNamespace, "presence:cancelGrace", {
          technician_id: technicianId,
        });
        try {
          await Technician.updateOne(
            { _id: technicianId, currentStatus: { $in: ["Online", "On Job"] } },
            { lastHeartbeatAt: new Date() }
          );
        } catch (err) {
          console.error("Failed to stamp heartbeat on technician register:", err);
          captureException(err);
        }
        presenceGrace.clear(technicianId);
      }
      // The app opens this socket when it comes to the foreground, so register
      // is the closest signal there is to "opened the app".
      recordTechnicianActivity({
        technicianId,
        event: "session.app_opened",
        message: "Opened the technician app",
        metadata: { socket_id: socket.id, transport: socket.conn?.transport?.name },
      });
      // The grace timer only covers a disconnect this process is still holding.
      // A longer outage, or a redeploy, already flipped them Offline in the DB.
      await restoreAutoOfflinedTechnician(technicianId);
      if (data && typeof data === "object" && data.lifecycle === true) {
        try {
          await Technician.updateOne(
            { _id: technicianId },
            { appLifecycleCapable: true }
          );
        } catch (err) {
          console.error("Failed to mark technician lifecycle-capable:", err);
          captureException(err);
        }
      }
      // Reconnect / FGS wake: the socket itself is the app-alive signal.
      try {
        const tech = await Technician.findById(technicianId).select(
          "currentStatus currentLocation lastLocationAt lastHeartbeatAt"
        );
        if (tech && ["Online", "On Job"].includes(tech.currentStatus)) {
          await refreshPresenceFromLiveSocket(tech);
        }
      } catch (err) {
        console.error("Failed to refresh presence on technician register:", err);
        captureException(err);
      }
    });

    socket.on("appLifecycle", async (data) => {
      try {
        const technicianId = String(socket.user.id);
        await applyTechnicianAppLifecycle({
          Technician,
          technicianId,
          state: data?.state,
          recordTechnicianActivity,
        });
      } catch (err) {
        console.error("Error recording technician app lifecycle:", err);
        captureException(err);
      }
    });

    socket.on("updateLocation", async (data) => {
      try {
        const technician_id = String(socket.user.id);
        if (!data || typeof data !== "object") return;
        const { latitude, longitude, job_id, accuracy, fix_time } = data;
        if (!parseCoordinatePair(latitude, longitude)) {
          return;
        }

        const result = await applyTechnicianLocationWrite({
          Technician,
          technicianId: technician_id,
          latitude,
          longitude,
          accuracy,
          fixTime: fix_time,
          onAdminBroadcast: emitAdminTechnicianLocation,
        });

        if (!result.ok) return;

        // Throttled by the recorder — the app streams a fix every few seconds.
        if (result.coordsChanged) {
          recordTechnicianActivity({
            technicianId: technician_id,
            event: "location.updated",
            message: "Location ping while online",
            latitude: result.lat,
            longitude: result.lng,
            metadata: { source: "socket" },
          });
        }

        if (result.coordsChanged && job_id) {
          // Every moving fix lands here: read only the two ids the check and
          // the emit need, not the whole job (inline signatures and photos).
          const job = await Job.findById(job_id)
            .select("assignedTechnician customer_id")
            .lean();
          if (
            job &&
            assertSocketJobAccess(job, socket) &&
            job.customer_id
          ) {
            emitToUser(customerNamespace, job.customer_id.toString(), "locationUpdate", {
              job_id,
              latitude: result.lat,
              longitude: result.lng,
              timestamp: result.lastLocationAt || new Date(),
            });
            require("./liveActivityPush").onTechnicianLocation({
              customerId: job.customer_id.toString(),
              jobId: String(job_id),
            });
          }
        }

        if (result.coordsChanged) {
          devLog(
            `Technician ${technician_id} location updated: [${result.lat}, ${result.lng}]`
          );
        }
      } catch (err) {
        console.error("Error updating technician location:", err);
        captureException(err);
      }
    });

    // Technician starts en route to customer (assigned → en_route)
    socket.on("startEnRoute", async (data) => {
      try {
        const { job_id } = data;
        devLog(`Technician starting en route for job ${job_id}`);

        const job = await Job.findById(job_id)
          .populate('assignedTechnician', 'firstName lastName phone profilePicture currentLocation');

        if (!job) {
          socket.emit("error", { message: "Job not found" });
          return;
        }
        if (!assertSocketJobAccess(job, socket)) {
          socket.emit("error", { message: "Forbidden" });
          return;
        }

        // Job must be in "accepted" status to start en route
        if (job.job_status !== "accepted") {
          socket.emit("error", { message: `Cannot start en route from status: ${job.job_status}` });
          return;
        }

        // CAS: a REST call racing this one cannot both move the job (and so
        // cannot both notify the customer).
        const enRouteAt = new Date();
        const moved = await Job.updateOne(
          { _id: job._id, job_status: "accepted" },
          { $set: { job_status: "en_route", en_route_at: enRouteAt } }
        );
        if (!moved.modifiedCount) {
          socket.emit("error", { message: "Job status changed — refresh and try again" });
          return;
        }
        job.job_status = "en_route";
        job.en_route_at = enRouteAt;

        // Confirm to technician
        socket.emit("enRouteConfirmed", {
          job_id,
          status: "en_route",
          en_route_at: job.en_route_at
        });

        // An insurer's case: its portal hears the technician set off (never throws).
        await require("../../../clicks-shared/services/insurerAlerts").notifyInsurerCase(job, "on_the_way");

        notifyAdminJobStatus({
          job_id: String(job._id),
          status: "en_route",
          job_reference: job.job_reference,
          clientName: job.clientName,
          technician_id: job.assignedTechnician?._id
            ? String(job.assignedTechnician._id)
            : undefined,
          en_route_at: job.en_route_at,
        });

        // Notify customer
        if (job.customer_id) {
          await notifyCustomer(job.customer_id.toString(), "technicianEnRoute", {
            job_id: String(job._id),
            status: "en_route",
            en_route_at: job.en_route_at,
            technician: (() => {
              const tech = job.assignedTechnician;
              if (!tech) return undefined;
              const payload = {
                name: `${tech.firstName} ${tech.lastName}`,
                phone: tech.phone,
                photo: tech.profilePicture,
              };
              const coords = tech.currentLocation?.coordinates;
              if (Array.isArray(coords) && coords.length >= 2) {
                const lng = Number(coords[0]);
                const lat = Number(coords[1]);
                if (
                  Number.isFinite(lat) &&
                  Number.isFinite(lng) &&
                  !(lat === 0 && lng === 0)
                ) {
                  payload.latitude = lat;
                  payload.longitude = lng;
                }
              }
              return payload;
            })(),
          });
          devLog(`Customer ${job.customer_id} notified: technician en route`);
        }
      } catch (err) {
        console.error("Error starting en route:", err);
        captureException(err);
        socket.emit("error", { message: "Failed to start en route" });
      }
    });

    // ⚡ Technician marks as arrived (en_route → arrived)
    socket.on("markArrived", async (data) => {
      try {
        const { job_id, latitude, longitude, lat, lng } = data || {};
        devLog(`Technician marking arrived for job ${job_id}`);

        const job = await Job.findById(job_id);

        if (!job) {
          socket.emit("error", { message: "Job not found" });
          return;
        }
        if (!assertSocketJobAccess(job, socket)) {
          socket.emit("error", { message: "Forbidden" });
          return;
        }

        // Job must be in "en_route" status
        if (job.job_status !== "en_route") {
          socket.emit("error", { message: `Cannot mark arrived from status: ${job.job_status}` });
          return;
        }

        // The same rule as REST POST /api/jobs/:id/arrive: arrival counts
        // only near the customer's pin (own jobs and jobs with no pin aside).
        if (!sameId(job.created_by_technician, job.assignedTechnician)) {
          let jobPoint = null;
          const coords = job.locationCoordinates?.coordinates;
          if (
            Array.isArray(coords) &&
            coords.length >= 2 &&
            !(Number(coords[0]) === 0 && Number(coords[1]) === 0)
          ) {
            jobPoint = { lat: Number(coords[1]), lng: Number(coords[0]) };
          } else {
            jobPoint = parseJobLocation(job.location);
          }
          if (jobPoint) {
            const sentLat = latitude ?? lat;
            const sentLng = longitude ?? lng;
            let techLat = sentLat == null || sentLat === "" ? NaN : Number(sentLat);
            let techLng = sentLng == null || sentLng === "" ? NaN : Number(sentLng);
            if (!Number.isFinite(techLat) || !Number.isFinite(techLng)) {
              const tech = await Technician.findById(socket.user.id).select("currentLocation");
              const tc = tech?.currentLocation?.coordinates;
              if (Array.isArray(tc) && tc.length >= 2 && !(Number(tc[0]) === 0 && Number(tc[1]) === 0)) {
                techLng = Number(tc[0]);
                techLat = Number(tc[1]);
              }
            }
            if (!Number.isFinite(techLat) || !Number.isFinite(techLng)) {
              socket.emit("error", {
                message: "Your location is needed to mark the arrival. Turn on location and try again.",
              });
              return;
            }
            const maxMeters = jobArriveMaxMeters();
            const distanceMeters = Math.round(
              distanceBetween({ lat: techLat, lng: techLng }, jobPoint)
            );
            if (distanceMeters > maxMeters) {
              socket.emit("error", {
                message: `You are marked as arrived within ${maxMeters}m of the job location`,
                distanceMeters,
                maxMeters,
              });
              return;
            }
          }
        }

        const arrivedAt = new Date();
        const moved = await Job.updateOne(
          { _id: job._id, job_status: "en_route" },
          { $set: { job_status: "arrived", arrived_at: arrivedAt } }
        );
        if (!moved.modifiedCount) {
          socket.emit("error", { message: "Job status changed — refresh and try again" });
          return;
        }
        job.job_status = "arrived";
        job.arrived_at = arrivedAt;

        // Confirm to technician
        socket.emit("arrivedConfirmed", {
          job_id,
          status: "arrived",
          arrived_at: job.arrived_at,
          message: "Arrival marked successfully"
        });

        // An insurer's case: its portal hears the technician arrived (never throws).
        await require("../../../clicks-shared/services/insurerAlerts").notifyInsurerCase(job, "arrived");

        notifyAdminJobStatus({
          job_id: String(job._id),
          status: "arrived",
          job_reference: job.job_reference,
          clientName: job.clientName,
          technician_id: job.assignedTechnician
            ? String(job.assignedTechnician)
            : undefined,
          arrived_at: job.arrived_at,
        });

        // Notify customer
        if (job.customer_id) {
          await notifyCustomer(job.customer_id.toString(), "technicianArrived", {
            job_id: String(job._id),
            status: "arrived",
            arrived_at: job.arrived_at,
          });
          devLog(`Customer ${job.customer_id} notified: technician arrived`);
        }
      } catch (err) {
        console.error("Error marking arrived:", err);
        captureException(err);
        socket.emit("error", { message: "Failed to mark as arrived" });
      }
    });

    // ⚡ Technician starts job (arrived → in_progress)
    // Prefer REST POST /api/jobs/:id/start — this handler mirrors the same gates.
    socket.on("startJob", async (data) => {
      try {
        const { job_id, latitude, longitude, lat, lng } = data || {};
        devLog(`Technician starting job ${job_id}`);

        const job = await Job.findById(job_id);

        if (!job) {
          socket.emit("error", { message: "Job not found" });
          return;
        }
        if (!assertSocketJobAccess(job, socket)) {
          socket.emit("error", { message: "Forbidden" });
          return;
        }

        // Job must be in "arrived" status
        if (job.job_status !== "arrived") {
          socket.emit("error", { message: `Cannot start job from status: ${job.job_status}` });
          return;
        }

        // A tow the owner has not agreed to, or a car the police have not released.
        const towStop = await require("../../../clicks-shared/services/towPermission").towStopReasonFor(job);
        if (towStop) {
          socket.emit("error", { message: towStop, code: "TOW_NOT_ALLOWED" });
          return;
        }

        // Self-created jobs skip GPS proximity (creator === assignee).
        const isOwnJob = sameId(job.created_by_technician, job.assignedTechnician);

        if (!isOwnJob) {
          const maxMeters = jobStartMaxMeters();
          let jobPoint = null;
          const coords = job.locationCoordinates?.coordinates;
          if (Array.isArray(coords) && coords.length >= 2) {
            jobPoint = { lat: Number(coords[1]), lng: Number(coords[0]) };
          } else {
            jobPoint = parseJobLocation(job.location);
          }
          if (!jobPoint) {
            socket.emit("error", {
              message: "Job location coordinates are missing; cannot verify proximity",
            });
            return;
          }

          let techLat = Number(latitude ?? lat);
          let techLng = Number(longitude ?? lng);
          if (!Number.isFinite(techLat) || !Number.isFinite(techLng)) {
            const tech = await Technician.findById(socket.user.id).select("currentLocation");
            const tc = tech?.currentLocation?.coordinates;
            if (Array.isArray(tc) && tc.length >= 2) {
              techLng = Number(tc[0]);
              techLat = Number(tc[1]);
            }
          }
          if (!Number.isFinite(techLat) || !Number.isFinite(techLng)) {
            socket.emit("error", { message: "Technician location is required to start the job" });
            return;
          }

          const distanceMeters = Math.round(
            distanceBetween({ lat: techLat, lng: techLng }, jobPoint)
          );
          if (distanceMeters > maxMeters) {
            socket.emit("error", {
              message: `You must be within ${maxMeters}m of the job location to start`,
              distanceMeters,
              maxMeters,
            });
            return;
          }
        }

        const startedAt = new Date();
        const moved = await Job.updateOne(
          { _id: job._id, job_status: "arrived" },
          { $set: { job_status: "in_progress", started_at: startedAt } }
        );
        if (!moved.modifiedCount) {
          socket.emit("error", { message: "Job status changed — refresh and try again" });
          return;
        }
        job.job_status = "in_progress";
        job.started_at = startedAt;

        // Confirm to technician
        socket.emit("jobStartedConfirmed", {
          job_id,
          status: "in_progress",
          started_at: job.started_at,
          message: "Job started successfully"
        });

        notifyAdminJobStatus({
          job_id: String(job._id),
          status: "in_progress",
          job_reference: job.job_reference,
          clientName: job.clientName,
          technician_id: job.assignedTechnician
            ? String(job.assignedTechnician)
            : undefined,
          started_at: job.started_at,
        });

        // Notify customer
        if (job.customer_id) {
          await notifyCustomer(job.customer_id.toString(), "jobStarted", {
            job_id: String(job._id),
            status: "in_progress",
            started_at: job.started_at,
            issue: job.issue || "",
          });
          devLog(`Customer ${job.customer_id} notified: job started`);
        }
      } catch (err) {
        console.error("Error starting job:", err);
        captureException(err);
        socket.emit("error", { message: "Failed to start job" });
      }
    });

    // ⚡ Technician confirms payment received (in_progress or legacy completed unpaid)
    // REST confirmPayment is source of truth for payment + receipt; this handler
    // is notify-only when payment_status is already paid. Tech stays On Job until complete.
    socket.on("paymentReceived", async (data) => {
      try {
        const { job_id } = data || {};
        devLog(`Technician confirming payment for job ${job_id}`);

        const job = await Job.findById(job_id)
          .populate("assignedTechnician", "firstName lastName phone profilePicture")
          .populate("customer_id", "first_name last_name phone_number email");

        if (!job) {
          socket.emit("error", { message: "Job not found" });
          return;
        }
        if (!assertSocketJobAccess(job, socket)) {
          socket.emit("error", { message: "Forbidden" });
          return;
        }

        if (!["in_progress", "completed"].includes(job.job_status)) {
          socket.emit("error", {
            message: `Cannot mark payment from status: ${job.job_status}. Job must be in progress (or completed unpaid).`,
          });
          return;
        }

        const buildReceiptData = () => ({
          job_id,
          customer: job.customer_id
            ? {
                name: `${job.customer_id.first_name} ${job.customer_id.last_name}`,
                phone: job.customer_id.phone_number,
                email: job.customer_id.email,
              }
            : null,
          technician: job.assignedTechnician
            ? {
                name: `${job.assignedTechnician.firstName} ${job.assignedTechnician.lastName}`,
                phone: job.assignedTechnician.phone,
              }
            : null,
          total_amount: job.price,
          payment_method: job.payment_method,
          paid_at: job.paid_at,
        });

        // Already paid through REST confirmPayment, which notified the customer:
        // confirm to the technician only. Notifying here again sent a second
        // "paid" push with job.price instead of pricing.total (scenario 71).
        if (job.payment_status === "paid") {
          const receiptData = buildReceiptData();
          socket.emit("paymentConfirmed", {
            job_id,
            job_status: job.job_status,
            payment_status: "paid",
            receipt: receiptData,
            message: "Payment already confirmed",
          });
          return;
        }

        // Not paid yet: this socket never takes payment. It used to mark the job
        // paid with any method, skipping the cash-only rule, the pending-card
        // check, the payment ledger and the receipt. Payment goes through REST
        // POST /api/jobs/:id/payment (the technician app calls it first).
        socket.emit("error", {
          message: "Confirm payment in the app first; this job is not marked paid.",
          code: "USE_REST_CONFIRM_PAYMENT",
          job_id,
        });
      } catch (err) {
        console.error("Error confirming payment:", err);
        captureException(err);
        socket.emit("error", { message: "Failed to confirm payment" });
      }
    });

    socket.on("disconnect", (reason) => {
      if (socket.technicianId) {
        const technicianId = socket.technicianId;
        devLog(`Technician ${technicianId} disconnected`);
        recordTechnicianDisconnectActivity({
          Technician,
          technicianId,
          reason,
          socketId: socket.id,
          recordTechnicianActivity,
        }).catch((err) => {
          console.error("Failed to record technician disconnect activity:", err);
          captureException(err);
        });

        // Grace window: if the tech reconnects quickly (or their REST heartbeats keep arriving)
        // we don't want to flip them Offline. Check lastHeartbeatAt before acting.
        if (technicianOfflineTimers.has(technicianId)) {
          clearTimeout(technicianOfflineTimers.get(technicianId));
        }
        const graceElapsed = async () => {
          technicianOfflineTimers.delete(technicianId);
          // If the tech reconnected via socket (any instance), leave them alone.
          const presence = await technicianPresence(technicianId);
          if (presence === "present") return;
          if (presence === "unknown") {
            // Not sure the technician is gone: never Offline on a doubt.
            if (!technicianOfflineTimers.has(technicianId)) {
              const retry = setTimeout(graceElapsed, PRESENCE_UNKNOWN_RETRY_MS);
              retry.unref?.();
              technicianOfflineTimers.set(technicianId, retry);
              presenceGrace.arm(technicianId);
            }
            return;
          }
          try {
            const tech = await Technician.findById(technicianId);
            if (!tech) return;
            if (tech.currentStatus === "Offline") {
              await emitAdminTechnicianPresence(technicianId, "Offline");
              return;
            }
            const locationAge = locationAgeMs(
              tech.lastHeartbeatAt || tech.lastLocationAt
            );

            // On Job: never auto-Offline — surface stale location instead.
            if (tech.currentStatus === "On Job") {
              scheduleOnJobStaleCheck(technicianId, locationAge);
              return;
            }

            // If a REST heartbeat arrived recently the app is still alive in background —
            // keep them Online. We'll re-check in LOCATION_STALE_MS.
            if (locationAge < LOCATION_STALE_MS) {
              devLog(`Technician ${technicianId} socket gone but REST heartbeat fresh (${Math.round(locationAge / 1000)}s ago) — keeping Online`);
              // Schedule a follow-up check after stale window expires.
              const followUpElapsed = async () => {
                technicianOfflineTimers.delete(technicianId);
                const followPresence = await technicianPresence(technicianId);
                if (followPresence === "present") return;
                if (followPresence === "unknown") {
                  if (!technicianOfflineTimers.has(technicianId)) {
                    const retry = setTimeout(followUpElapsed, PRESENCE_UNKNOWN_RETRY_MS);
                    retry.unref?.();
                    technicianOfflineTimers.set(technicianId, retry);
                    presenceGrace.arm(technicianId);
                  }
                  return;
                }
                try {
                  const t2 = await Technician.findById(technicianId);
                  if (!t2 || t2.currentStatus === "On Job") {
                    if (t2?.currentStatus === "On Job") {
                      const ageOnJob = locationAgeMs(
                        t2.lastHeartbeatAt || t2.lastLocationAt
                      );
                      scheduleOnJobStaleCheck(technicianId, ageOnJob);
                    }
                    return;
                  }
                  const age2 = locationAgeMs(
                    t2.lastHeartbeatAt || t2.lastLocationAt
                  );
                  if (age2 < LOCATION_STALE_MS) return; // still heartbeating
                  if (!(await markTechnicianAutoOffline(t2))) return;
                  await emitAdminTechnicianPresence(technicianId, "Offline");
                  devLog(`Technician ${technicianId} marked Offline after heartbeat stale`);
                } catch (err) {
                  console.error("Failed to mark technician Offline on follow-up:", err);
                  captureException(err);
                }
              };
              const followUp = setTimeout(followUpElapsed, LOCATION_STALE_MS);
              followUp.unref?.();
              technicianOfflineTimers.set(technicianId, followUp);
              presenceGrace.arm(technicianId);
              return;
            }
            // No fresh heartbeat — app is gone (force-quit / crash). Mark Offline now.
            if (!(await markTechnicianAutoOffline(tech))) return;
            await emitAdminTechnicianPresence(technicianId, "Offline");
            devLog(`Technician ${technicianId} marked Offline after disconnect grace (no heartbeat)`);
          } catch (err) {
            console.error("Failed to mark technician Offline after disconnect:", err);
            captureException(err);
          }
        };
        const timer = setTimeout(graceElapsed, DISCONNECT_OFFLINE_MS);
        timer.unref?.();
        technicianOfflineTimers.set(technicianId, timer);
        // shared: tell the other replicas' sweeps this decision is ours.
        presenceGrace.arm(technicianId);
      }
    });
  });

  // ==================== HELPER FUNCTIONS ====================

  // Notify technician of new job assignment (called from /api/sos/notify-technician)
  async function notifyAssignedTechnician(jobId) {
    try {
      devLog(`notifyAssignedTechnician called with jobId: ${jobId}`);
      
      // Fetch job with all populated fields (+ fcm_token for push)
      const job = await Job.findById(jobId)
        .populate(
          "assignedTechnician",
          "firstName lastName phone profilePicture fcm_token currentLocation"
        )
        .populate('customer_id', 'first_name last_name phone_number')
        .populate({
          path: 'customer_vehicle_id',
          populate: [
            { path: 'vehicle_make' },
            { path: 'vehicle_model' }
          ]
        });

      if (!job) {
        devLog('Job not found:', jobId);
        return false;
      }

      if (!job.assignedTechnician) {
        devLog('No technician assigned to job:', jobId);
        return false;
      }

      const technicianId = job.assignedTechnician._id.toString();
      devLog(`Notifying technician ${technicianId} via user room...`);

      const customerName = job.customer_id
        ? `${job.customer_id.first_name || ''} ${job.customer_id.last_name || ''}`.trim()
        : (job.clientName || '');

      // Which assignment this is. The app keys its "already handled" list by
      // job id + assigned_at, so a job given back to the same technician
      // later rings again instead of passing as a repeat of the old alert.
      const assignedAtRaw = job.assigned_at || job.updatedAt;
      const assignedAt = assignedAtRaw ? new Date(assignedAtRaw).toISOString() : null;

      // Build job data to send to technician
      const jobData = {
        job_id: job._id.toString(),
        assigned_at: assignedAt,
        sos_id: job.sos_request_id?.toString() || null,
        customer: {
          id: job.customer_id?._id?.toString() || null,
          name: customerName,
          phone: job.customer_id?.phone_number || job.clientMobileNumber
        },
        vehicle: job.customer_vehicle_id ? {
          make: job.customer_vehicle_id.vehicle_make?.makeName || 'Unknown',
          model: job.customer_vehicle_id.vehicle_model?.modelName || 'Unknown',
          year: job.customer_vehicle_id.year || 'Unknown',
          color: job.customer_vehicle_id.vehicle_color || 'Unknown',
          plate: job.customer_vehicle_id.plate_number || 'Unknown'
        } : null,
        location: job.location,
        // The pin as well as the address: the app works out the drive time,
        // draws its map and marks arrival by GPS from the pin, and until
        // its next refresh this event was all it had.
        locationCoordinates: job.locationCoordinates || undefined,
        // What dispatch typed beside the pin (address, villa, gate) and the
        // customer's note: the pin alone lost both (dispatcher QA, 28 Nov).
        location_label: job.location_label || "",
        customer_note: job.customer_note || "",
        issue: job.issue,
        price: job.price,
        dateTime: job.dateTime,
        status: job.job_status
      };
      
      // History line for the app's Notifications list. Not awaited: the live
      // event and the push below must never wait for it.
      recordTechnicianNotificationFireAndForget({
        technicianId,
        type: "job.assigned",
        title: "New job",
        // Not what the job is: the technician sees that once they accept it
        // (owner, 2 Dec 2026), and this row is listed before that.
        body: customerName || "",
        data: { job_id: jobData.job_id },
        dedupeKey: `tech:${technicianId}:assigned:${jobData.job_id}:${new Date(
          job.assigned_at || job.updatedAt || 0
        ).getTime()}`,
      });

      let socketOk = false;

      if (!PRESENCE_LEGACY) {
        // A room emit to nobody is harmless; skipping it on a presence doubt
        // can lose the assignment. Always emit, report presence for the log.
        emitToUser(technicianNamespace, technicianId, "newJobAssigned", jobData);
        socketOk = (await technicianPresence(technicianId)) === "present";
      } else if (await userHasLiveSockets(technicianNamespace, technicianId)) {
        emitToUser(technicianNamespace, technicianId, "newJobAssigned", jobData);
        devLog(`✅ Technician ${technicianId} notified via socket room ${userRoom(technicianId)}`);
        devLog('Job data sent:', JSON.stringify(jobData, null, 2));
        socketOk = true;
      } else {
        devLog(`❌ Technician ${technicianId} is not connected (no sockets in room)`);
      }

      // Always attempt FCM so background / killed devices wake
      try {
        const { sendJobAssignedPush } = require("./fcmService");
        await sendJobAssignedPush(job.assignedTechnician, {
          type: "job_assigned",
          job_id: jobData.job_id,
          assigned_at: assignedAt,
          issue: jobData.issue || "",
          location: typeof jobData.location === "string"
            ? jobData.location
            : JSON.stringify(jobData.location || ""),
          price: jobData.price != null ? String(jobData.price) : "",
          customer_name: customerName,
          status: jobData.status || "assigned",
        });
      } catch (fcmErr) {
        console.error("[fcm] notifyAssignedTechnician push error:", fcmErr.message);
        captureException(fcmErr);
      }

      // Notify customer so waiting / service-request screens can advance
      if (job.customer_id?._id || job.customer_id) {
        const customerId = (job.customer_id._id || job.customer_id).toString();
        const tech = job.assignedTechnician;
        await notifyCustomerTechnicianAssigned(customerId, {
          job_id: job._id.toString(),
          sos_id: job.sos_request_id ? String(job.sos_request_id) : undefined,
          status: job.job_status,
          // Dedupe: a retried notify-technician for the same assignment is a no-op.
          assigned_at: job.assigned_at || job.updatedAt,
          technician: {
            name: `${tech.firstName || ""} ${tech.lastName || ""}`.trim(),
            phone: tech.phone,
            photo: tech.profilePicture,
            latitude: tech.currentLocation?.coordinates?.[1],
            longitude: tech.currentLocation?.coordinates?.[0],
          },
        });
      }

      return socketOk;
    } catch (error) {
      console.error("Error notifying technician:", error);
      captureException(error);
      return false;
    }
  }

  async function notifyJobReassigned(jobId, previousTechnicianId, { reason } = {}) {
    try {
      const prevId = String(previousTechnicianId || "").trim();
      if (!prevId) return false;

      // Say which job and why, in words (it used to read "Reason:
      // technician_unavailable" with no job named).
      const { JOB_REASSIGN_REASON_LABELS } = require("../../../clicks-shared/constants/jobReassignReasons");
      let jobText = "this job";
      try {
        const job = await Job.findById(jobId).select("jobType clientName job_reference").lean();
        if (job) {
          const what = [job.jobType, "job"].filter(Boolean).join(" ");
          const ref = job.job_reference ? ` (Job ID ${job.job_reference})` : "";
          const who = job.clientName ? ` for ${String(job.clientName).trim()}` : "";
          jobText = `the ${what}${who}${ref}`;
        }
      } catch {
        /* the notice still goes out without the job's name */
      }
      const reasonLabel = JOB_REASSIGN_REASON_LABELS[reason] || String(reason || "").trim();
      const noticeTitle = "Job moved by the office";
      const noticeBody = `The office moved ${jobText} to another technician.${
        reasonLabel ? ` Reason: ${reasonLabel}.` : ""
      }`;

      const payload = {
        job_id: String(jobId),
        reason: reason || "",
        message: noticeBody,
      };

      recordTechnicianNotificationFireAndForget({
        technicianId: prevId,
        type: "job.reassigned",
        title: noticeTitle,
        body: noticeBody,
        data: { job_id: payload.job_id },
      });

      if (!PRESENCE_LEGACY || (await userHasLiveSockets(technicianNamespace, prevId))) {
        emitToUser(technicianNamespace, prevId, "jobReassigned", payload);
        devLog(`jobReassigned emitted to technician ${prevId}`);
      }

      const tech = await Technician.findById(prevId)
        .select("fcm_token firstName lastName")
        .lean();
      if (tech?.fcm_token) {
        try {
          const { sendJobReassignedPush } = require("./fcmService");
          await sendJobReassignedPush(tech, {
            job_id: payload.job_id,
            reason: payload.reason,
            title: noticeTitle,
            body: noticeBody,
          });
        } catch (fcmErr) {
          console.error("[fcm] job_reassigned push error:", fcmErr.message);
        }
      }

      // The customer hears about the new technician from notify-technician
      // (notifyAssignedTechnician), which jobReassign calls right after this.
      // Notifying here too sent every reassignment twice.
      return true;
    } catch (error) {
      console.error("Error notifying job reassignment:", error);
      captureException(error);
      return false;
    }
  }

  /**
   * Customer notification for any transition (inbox -> socket room -> push),
   * via clicks-shared notifyCustomer. Never throws to the caller: the state
   * change already happened.
   */
  async function notifyCustomerJobEvent(customerId, event, data = {}, opts = {}) {
    try {
      if (!customerId || !event) return false;
      const result = await notifyCustomer(String(customerId), event, data || {}, opts);
      return !result?.skipped;
    } catch (error) {
      console.error(`Error notifying customer of ${event}:`, error);
      captureException(error);
      return false;
    }
  }

  async function notifyCustomerTechnicianAssigned(customerId, data) {
    return notifyCustomerJobEvent(customerId, "technicianAssigned", data);
  }

  async function notifyCustomerTechnicianAccepted(customerId, data) {
    return notifyCustomerJobEvent(customerId, "technicianAccepted", data);
  }

  /**
   * The admin API reports every change of hands on an SOS here (POST
   * /api/sos/notify-claim): a claim, a take-over, a hand-back ("Release"), a
   * close or a schedule. What dispatch is told is read from the SOS itself,
   * not from the request, so a late or retried call never contradicts it:
   *   in_call          -> sosClaimed (and the customer hears "in call")
   *   pending          -> sosClaimReleased: back in the queue, alert everyone
   *   anything else    -> sosHandled: take the popup down everywhere
   */
  async function notifySosClaimed({ sos_id, admin_id, customer_id }) {
    const sos = await SOSRequest.findById(sos_id);
    if (!sos) return false;

    clearSosTimers(sos._id);
    const customerId = String(customer_id || sos.customer_id);

    if (sos.status === "pending") {
      const now = new Date();
      const {
        unclaimedSeconds,
      } = require("../../../clicks-shared/services/sosEscalation");
      emitToAdmins("sosClaimReleased", {
        sos_id: String(sos_id),
        customer_id: customerId,
        previous_admin_id: admin_id ? String(admin_id) : null,
        status: "pending",
        reason: "handed_back",
        age_seconds: Math.max(
          0,
          Math.round((now.getTime() - new Date(sos.createdAt).getTime()) / 1000)
        ),
        waiting_seconds: unclaimedSeconds(sos.toObject(), now),
        escalation_level: sos.escalation_level || 0,
        outstanding_balance: sos.outstanding_balance || 0,
      });
      recordAdminNotificationFireAndForget({
        type: "sos.claim_released",
        title: "SOS handed back",
        body: "A dispatcher handed an SOS back to the queue. Take it from the SOS inbox.",
        data: { sos_id: String(sos_id), previous_admin_id: admin_id ? String(admin_id) : undefined },
      });
      sendAdminDispatchPush("admin_sos", {
        sos_id: String(sos_id),
        customer_id: customerId,
        claim_released: "1",
      }).catch((err) => {
        console.error("[fcm] admin SOS hand-back push failed:", err.message);
      });
      return true;
    }

    if (sos.status !== "in_call") {
      emitToAdmins("sosHandled", {
        sos_id: String(sos_id),
        customer_id: customerId,
        status: sos.status,
        job_id: sos.job_id ? String(sos.job_id) : null,
        admin_id: admin_id ? String(admin_id) : null,
      });
      return true;
    }

    if (!sos.job_id) {
      scheduleInCallExpiry(sos);
    }

    // The holder as stored, not as reported: a claim that was taken over or
    // handed back and re-claimed before this call landed names the new one.
    const holder = String(sos.claimed_by || admin_id || "");
    emitToAdmins("sosClaimed", {
      sos_id: String(sos_id),
      admin_id: holder,
      customer_id: customerId,
    });
    recordAdminNotificationFireAndForget({
      type: "sos.claimed",
      title: "SOS claimed",
      body: "An operator claimed an SOS request.",
      data: {
        sos_id: String(sos_id),
        admin_id: holder,
        customer_id: customerId,
      },
    });

    const sosPayload = {
      sos_id: String(sos_id),
      status: "in_call",
      claimed_at: sos.claimed_at,
      message:
        "An operator is reviewing your request and will call you shortly",
    };
    await notifyCustomerJobEvent(String(sos.customer_id), "sosInCall", sosPayload);
    return true;
  }

  async function notifySosOutcome({ sos_id, customer_id, event, payload } = {}) {
    const target = String(customer_id || "");
    const name = String(event || "").trim();
    if (!target || !name) return false;
    const data = { sos_id, ...(payload || {}) };
    await notifyCustomerJobEvent(target, name, data);
    return true;
  }

  /**
   * Every cancel of a job with a technician goes through clicks-shared
   * cancelJob, which tells the technician through notifyTechnicianJobEvent
   * (directly in this API, through /api/sos/notify-job-cancelled from the
   * admin API). The socket reaches an open app only; a closed or background
   * one still has the new-job alert ringing. This data-only push takes it
   * down. Not awaited, and a failure never reaches the cancel.
   */
  function sendJobCancelledPushFireAndForget(technicianId, jobId) {
    Promise.resolve()
      .then(async () => {
        const { sendJobCancelledPush } = require("./fcmService");
        if (typeof sendJobCancelledPush !== "function") return;
        const tech = await Technician.findById(technicianId).select("fcm_token").lean();
        if (!tech?.fcm_token) return;
        await sendJobCancelledPush(tech, { job_id: jobId });
      })
      .catch((err) => {
        console.error("[fcm] job_cancelled push error:", err?.message || err);
      });
  }

  async function notifyTechnicianJobEvent(technicianId, event, data) {
    try {
      if (!technicianId || !event) return false;
      emitToUser(technicianNamespace, String(technicianId), event, data);
      if (event === "jobCancelled" && data?.job_id) {
        // One line per cancelled job, however many times the cancel is reported.
        recordTechnicianNotificationFireAndForget({
          technicianId: String(technicianId),
          type: "job.cancelled",
          title: "Job cancelled",
          body: data.reason ? `Reason: ${data.reason}` : "",
          data: { job_id: String(data.job_id) },
          dedupeKey: `tech:${technicianId}:cancelled:${data.job_id}`,
        });
        sendJobCancelledPushFireAndForget(String(technicianId), String(data.job_id));
      }
      return true;
    } catch (error) {
      console.error(`Error emitting ${event} to technician:`, error);
      captureException(error);
      return false;
    }
  }

  /** Business portal → admin: partner request as Lead. */
  function notifyAdminBusinessLead(payload) {
    try {
      devLog(
        `Broadcasting business lead ${payload?.lead_id} to admin namespace`
      );
      emitToAdmins("newBusinessLead", payload);
      recordAdminNotificationFireAndForget({
        type: "lead.new",
        title: "New business lead",
        body: payload.business_name
          ? `Lead from ${payload.business_name}`
          : "A new business lead was submitted.",
        data: {
          lead_id: payload.lead_id ? String(payload.lead_id) : undefined,
          job_id: payload.job_id ? String(payload.job_id) : undefined,
          business_id: payload.business_id ? String(payload.business_id) : undefined,
        },
      });
      return true;
    } catch (error) {
      console.error("Error emitting newBusinessLead to admin:", error);
      captureException(error);
      return false;
    }
  }

  /** @deprecated Prefer notifyAdminBusinessLead. */
  function notifyAdminBusinessJob(payload) {
    try {
      devLog(
        `Broadcasting business job ${payload?.job_id || payload?.lead_id} to admin namespace`
      );
      if (payload?.lead_id) {
        emitToAdmins("newBusinessLead", payload);
        recordAdminNotificationFireAndForget({
          type: "lead.new",
          title: "New business lead",
          body: "A new business lead was submitted.",
          data: {
            lead_id: String(payload.lead_id),
            job_id: payload.job_id ? String(payload.job_id) : undefined,
          },
        });
      } else {
        emitToAdmins("newBusinessJob", payload);
        recordAdminNotificationFireAndForget({
          type: "job.business",
          title: "New business job",
          body: "A new business job was submitted.",
          data: {
            job_id: payload.job_id ? String(payload.job_id) : undefined,
            lead_id: payload.lead_id ? String(payload.lead_id) : undefined,
          },
        });
      }
      return true;
    } catch (error) {
      console.error("Error emitting newBusinessJob to admin:", error);
      captureException(error);
      return false;
    }
  }

  /** Technician-app created job → admin intake badge. */
  function notifyAdminTechnicianJob(payload) {
    try {
      devLog(
        `Broadcasting technician job ${payload?.job_id} to admin namespace`
      );
      emitToAdmins("newTechnicianJob", payload);
      recordAdminNotificationFireAndForget({
        type: "job.tech_created",
        title: "New technician job",
        body: payload.clientName
          ? `Job for ${payload.clientName}`
          : "A technician created a new job.",
        data: {
          job_id: payload.job_id ? String(payload.job_id) : undefined,
          technician_id: payload.technician_id
            ? String(payload.technician_id)
            : undefined,
        },
      });
      return true;
    } catch (error) {
      console.error("Error emitting newTechnicianJob to admin:", error);
      captureException(error);
      return false;
    }
  }

  /**
   * The job number and the technician's name, for the hold-request popup: the
   * caller sends only ids, and the popup showed the raw database id.
   */
  async function withHoldRequestLabels(payload = {}) {
    if (payload.job_reference && payload.technician_name) return payload;
    try {
      const [job, technician] = await Promise.all([
        payload.job_id && mongoose.isValidObjectId(String(payload.job_id))
          ? Job.findById(String(payload.job_id)).select("job_reference clientName").lean()
          : null,
        payload.technician_id && mongoose.isValidObjectId(String(payload.technician_id))
          ? Technician.findById(String(payload.technician_id)).select("firstName lastName").lean()
          : null,
      ]);
      return {
        ...payload,
        job_reference: payload.job_reference || job?.job_reference || null,
        clientName: payload.clientName || job?.clientName || "",
        technician_name: payload.technician_name || technicianName(technician) || null,
      };
    } catch (err) {
      console.error("hold request labels not loaded:", err.message);
      return payload;
    }
  }

  /** Technician hold request → admin review queue. */
  async function notifyAdminHoldRequest(rawPayload) {
    try {
      devLog(
        `Broadcasting hold request for job ${rawPayload?.job_id} to admin namespace`
      );
      const payload = await withHoldRequestLabels(rawPayload);
      emitToAdmins("holdRequestPending", payload);
      recordAdminNotificationFireAndForget({
        type: "job.hold_request",
        title: "Hold request pending",
        body: payload.clientName
          ? `${payload.clientName} — review hold request`
          : "A technician requested to place a job on hold.",
        data: {
          job_id: payload.job_id ? String(payload.job_id) : undefined,
          technician_id: payload.technician_id
            ? String(payload.technician_id)
            : undefined,
        },
      });
      return true;
    } catch (error) {
      console.error("Error emitting holdRequestPending to admin:", error);
      captureException(error);
      return false;
    }
  }

  function notifyAdminServiceRequest(payload) {
    try {
      devLog(
        `Broadcasting service request ${payload?.id || payload?._id} to admin namespace`
      );
      emitToAdmins("newServiceRequest", payload);
      // The same alert is raised again when a booking has waited too long
      // (`unanswered`) or the customer moved it to another time.
      const who = payload.customer?.name || "A customer";
      recordAdminNotificationFireAndForget({
        type: "service_request.new",
        title: payload.unanswered
          ? "Service request still waiting"
          : payload.rescheduled
            ? "Service request rescheduled"
            : "New service request",
        body: payload.unanswered
          ? `${who} has waited ${payload.waiting_minutes} min for a reply.`
          : payload.rescheduled
            ? `${who} changed the time of a booking.`
            : payload.customer?.name
              ? `Service request from ${payload.customer.name}`
              : "A customer submitted a new service request.",
        data: {
          service_request_id: String(
            payload?.service_request_id || payload?.id || payload?._id || ""
          ),
          customer_id: payload.customer_id ? String(payload.customer_id) : undefined,
          lead_id: payload.lead_id ? String(payload.lead_id) : undefined,
        },
      });
      sendAdminDispatchPush("admin_service_request", {
        service_request_id: String(
          payload?.service_request_id || payload?.id || payload?._id || ""
        ),
        customer_id: String(payload?.customer_id || ""),
      }).catch((err) => {
        console.error("[fcm] admin service-request push failed:", err.message);
      });
      return true;
    } catch (error) {
      console.error("Error emitting newServiceRequest to admin:", error);
      captureException(error);
      return false;
    }
  }

  /** Technician lifecycle (en_route / arrived / in_progress / accepted) → admin UIs. */
  function notifyAdminJobStatus(payload) {
    try {
      if (!payload?.job_id || !payload?.status) return false;
      emitToAdmins("jobStatusUpdated", payload);
      return true;
    } catch (error) {
      console.error("Error emitting jobStatusUpdated to admin:", error);
      captureException(error);
      return false;
    }
  }

  function notifyAdminServiceRequestCancelled(payload) {
    try {
      emitToAdmins("serviceRequestCancelled", payload);
      recordAdminNotificationFireAndForget({
        type: "service_request.cancelled",
        title: "Service request cancelled",
        body: "A customer cancelled a service request.",
        data: {
          service_request_id: String(
            payload?.service_request_id || payload?.id || payload?._id || ""
          ),
        },
      });
      return true;
    } catch (error) {
      console.error("Error emitting serviceRequestCancelled to admin:", error);
      captureException(error);
      return false;
    }
  }

  /**
   * A technician handed a job back (scenario 48): the job is pending again.
   * Dispatch needs to re-assign it; the customer hears "finding another
   * technician" rather than silence.
   */
  async function notifyJobRedispatch({
    job_id,
    customer_id,
    technician_id,
    sos_id,
    reason,
    released_at,
  } = {}) {
    try {
      const payload = {
        job_id: String(job_id || ""),
        sos_id: sos_id ? String(sos_id) : null,
        previous_technician_id: technician_id ? String(technician_id) : null,
        reason: reason || "",
        status: "pending",
      };
      emitToAdmins("jobNeedsRedispatch", payload);
      emitToAdmins("jobStatusUpdated", { ...payload, status: "pending" });
      recordAdminNotificationFireAndForget({
        type: "job.redispatch",
        title: "Job needs a new technician",
        body: reason
          ? `The technician cancelled: ${String(reason).slice(0, 120)}`
          : "The technician cancelled and the job is back in the queue.",
        data: { job_id: payload.job_id, sos_id: payload.sos_id || undefined },
      });
      Promise.resolve()
        .then(() =>
          sendAdminDispatchPush("admin_sos", {
            job_id: payload.job_id,
            redispatch: "1",
          })
        )
        .catch((err) => {
          console.error("[fcm] admin redispatch push failed:", err.message);
        });
      if (customer_id) {
        const customerPayload = {
          job_id: payload.job_id,
          sos_id: payload.sos_id,
          status: "pending",
          released_at: released_at || undefined,
          message: "Your technician couldn't continue. We're finding another technician for you.",
        };
        await notifyCustomerJobEvent(String(customer_id), "jobReassigning", customerPayload);
      }
      return true;
    } catch (error) {
      console.error("Error notifying job redispatch:", error);
      captureException(error);
      return false;
    }
  }

  /** Delivery side of the SOS escalation sweeper (clicks-shared/services/sosEscalation). */
  const sosEscalationNotifier = {
    adminAlert: (event, payload) => {
      emitToAdmins(event, payload);
    },
    adminPush: (type, payload) => sendAdminDispatchPush(type, payload),
    recordAdminNotification: (row) => recordAdminNotificationFireAndForget(row),
    customerEvent: (customerId, event, payload) =>
      notifyCustomerJobEvent(String(customerId), event, payload),
    sendSms: async (to, message) => {
      const { sendSMS } = require("./smsService");
      return sendSMS(to, message);
    },
  };

  return {
    customerNamespace,
    technicianNamespace,
    adminNamespace,
    notifyJobRedispatch,
    sosEscalationNotifier,
    notifyAssignedTechnician,
    notifyJobReassigned,
    notifyCustomerTechnicianAssigned,
    notifyCustomerTechnicianAccepted,
    notifyCustomerJobEvent,
    notifyAdminTechnicianPresence: emitAdminTechnicianPresence,
    notifyAdminTechnicianLocation: emitAdminTechnicianLocation,
    notifySosClaimed,
    notifySosOutcome,
    cancelSosByCustomer,
    createSosOverHttp,
    notifyTechnicianJobEvent,
    notifyAdminBusinessLead,
    notifyAdminBusinessJob,
    notifyAdminTechnicianJob,
    notifyAdminJobStatus,
    notifyAdminHoldRequest,
    notifyAdminServiceRequest,
    notifyAdminServiceRequestCancelled,
    stopAdminLocationBatchTimer: () => clearInterval(adminLocationBatchTimer),
    socketStats,
    /**
     * Shutdown, before the sockets are disconnected: no sweep may run on a
     * replica that is dropping all its sockets, and releasing the leases lets
     * the next replica sweep at once. The disconnects that follow arm grace
     * markers (shared), which cover technicians while they reconnect elsewhere.
     */
    stopPresence: async () => {
      presenceStopped = true;
      clearInterval(onJobSweepTimer);
      clearInterval(ghostSweepTimer);
      clearInterval(presenceRefreshSweepTimer);
      techPresence.stop();
      await Promise.all([
        runOnJobStaleSweep.release(),
        runGhostSweep.release(),
        runPresenceRefreshSweep.release(),
      ]);
    },
    __presence: {
      mode: PRESENCE_MODE,
      instanceId: INSTANCE_ID,
      grace: presenceGrace,
      stats: () => techPresence.stats(),
      stop: () => techPresence.stop(),
      checkServerCount: () => techPresence.checkServerCount(),
      technicianPresence,
      runGhostSweepOnce: () => runGhostSweep(),
      runOnJobSweepOnce: () => runOnJobStaleSweep(),
      runPresenceRefreshOnce: () => runPresenceRefreshSweep(),
      pendingTimerCount: () => technicianOfflineTimers.size,
    },
  };
}

module.exports = { initializeSOSSocket };
