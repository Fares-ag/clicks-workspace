/**
 * ActivityKit pushes for the SOS Live Activity on the customer's iPhone
 * (lock screen, and the CarPlay Dashboard on iOS 26).
 *
 * Off unless LIVE_ACTIVITY_PUSH_ENABLED=true. It also needs the APNs token
 * key: APNS_KEY_ID, APNS_TEAM_ID and APNS_PRIVATE_KEY (the .p8 text, "\n"
 * escapes allowed) or APNS_PRIVATE_KEY_PATH. APNS_BUNDLE_ID defaults to the
 * customer app. Never throws to a caller: a status change has already
 * happened, and the app still hears about it through the socket and FCM.
 *
 * The content state matches SanadActivityAttributes.ContentState in the iOS
 * app: { stage, firstName, etaEpoch }. etaEpoch is Unix seconds, so the
 * minutes count down on the phone between pushes.
 */
const http2 = require("http2");
const crypto = require("crypto");
const fs = require("fs");
const { LiveActivityToken, Job } = require("../../../clicks-shared/models");
const { distanceMeters } = require("../../../clicks-shared/utils/geoDistance");

const STAGES = Object.freeze({
  finding: "finding",
  onTheWay: "onTheWay",
  arrived: "arrived",
  done: "done",
  cancelled: "cancelled",
  closed: "closed",
  actionNeeded: "actionNeeded",
});

/** Customer event -> stage. Events not listed do not touch the activity. */
const EVENT_STAGE = Object.freeze({
  technicianAssigned: STAGES.onTheWay,
  technicianAccepted: STAGES.onTheWay,
  technicianEnRoute: STAGES.onTheWay,
  technicianArrived: STAGES.arrived,
  jobStarted: STAGES.arrived,
  jobResumed: STAGES.arrived,
  jobReassigning: STAGES.finding,
  inspectionFeePaid: STAGES.finding,
  inspectionFeeDue: STAGES.actionNeeded,
  inspectionFeeExpired: STAGES.actionNeeded,
  jobCompleted: STAGES.done,
  jobCancelled: STAGES.cancelled,
  sosCancelled: STAGES.cancelled,
  sosClosed: STAGES.closed,
  sosScheduled: STAGES.closed,
  sosExpired: STAGES.closed,
});

const ENDING_STAGES = new Set([STAGES.done, STAGES.cancelled, STAGES.closed]);

/** Same estimate as the watch and the phone: straight line at 40 km/h, at least 1 min. */
const ETA_KMH = 40;
/** A technician fix older than this gives no ETA. */
const FRESH_FIX_MS = 2 * 60 * 1000;
/** Tokens untouched for this long are not pushed to. */
const TOKEN_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** At most one ETA push per job in this window (APNs budgets frequent updates). */
const ETA_MIN_INTERVAL_MS = 60 * 1000;

function isEnabled(env = process.env) {
  return String(env.LIVE_ACTIVITY_PUSH_ENABLED || "").trim().toLowerCase() === "true";
}

function dismissAfterSeconds(env = process.env) {
  const minutes = Number(env.LIVE_ACTIVITY_DISMISS_MINUTES);
  return (Number.isFinite(minutes) && minutes >= 0 ? minutes : 5) * 60;
}

function apnsConfig(env = process.env) {
  let privateKey = env.APNS_PRIVATE_KEY ? String(env.APNS_PRIVATE_KEY).replace(/\\n/g, "\n") : "";
  if (!privateKey && env.APNS_PRIVATE_KEY_PATH) {
    try {
      privateKey = fs.readFileSync(env.APNS_PRIVATE_KEY_PATH, "utf8");
    } catch (_) {
      privateKey = "";
    }
  }
  const config = {
    keyId: String(env.APNS_KEY_ID || "").trim(),
    teamId: String(env.APNS_TEAM_ID || "").trim(),
    bundleId: String(env.APNS_BUNDLE_ID || "com.roya.clicksUser").trim(),
    privateKey,
  };
  config.complete = !!(config.keyId && config.teamId && config.bundleId && config.privateKey);
  return config;
}

// ---- APNs transport --------------------------------------------------------

const HOSTS = {
  production: "https://api.push.apple.com",
  development: "https://api.sandbox.push.apple.com",
};

let cachedJwt = null;

function base64url(input) {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** Provider token, reused for 50 minutes (Apple refuses one older than an hour). */
function providerToken(config, nowMs = Date.now()) {
  if (
    cachedJwt &&
    cachedJwt.keyId === config.keyId &&
    cachedJwt.teamId === config.teamId &&
    nowMs - cachedJwt.at < 50 * 60 * 1000
  ) {
    return cachedJwt.token;
  }
  const header = base64url(JSON.stringify({ alg: "ES256", kid: config.keyId }));
  const claims = base64url(JSON.stringify({ iss: config.teamId, iat: Math.floor(nowMs / 1000) }));
  const signature = crypto
    .sign("sha256", Buffer.from(`${header}.${claims}`), {
      key: config.privateKey,
      dsaEncoding: "ieee-p1363",
    })
    .toString("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  const token = `${header}.${claims}.${signature}`;
  cachedJwt = { token, at: nowMs, keyId: config.keyId, teamId: config.teamId };
  return token;
}

function http2Sender({ host, path, headers, body }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      try {
        client.close();
      } catch (_) {
        /* already closed */
      }
      resolve(result);
    };
    const client = http2.connect(host);
    client.on("error", (err) => done({ status: 0, body: err.message }));
    client.setTimeout(10000, () => done({ status: 0, body: "timeout" }));
    const req = client.request({ ":method": "POST", ":path": path, ...headers });
    let status = 0;
    let text = "";
    req.on("response", (h) => {
      status = Number(h[":status"]) || 0;
    });
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      text += chunk;
    });
    req.on("end", () => done({ status, body: text }));
    req.on("error", (err) => done({ status: 0, body: err.message }));
    req.end(body);
  });
}

let sender = http2Sender;

/** Tests replace the network call. */
function setSender(fn) {
  sender = typeof fn === "function" ? fn : http2Sender;
}

// ---- Content -----------------------------------------------------------------

function firstNameOf(technician) {
  if (!technician) return null;
  const first = technician.firstName || technician.first_name;
  if (first) return String(first).trim().split(/\s+/)[0] || null;
  const name = technician.name ? String(technician.name).trim() : "";
  return name ? name.split(/\s+/)[0] : null;
}

function point(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** Whole minutes to the customer, or null without two good positions. */
function etaMinutes(from, to) {
  if (!from || !to) return null;
  const km = distanceMeters(from.lat, from.lng, to.lat, to.lng) / 1000;
  if (!Number.isFinite(km)) return null;
  return Math.max(1, Math.ceil((km / ETA_KMH) * 60));
}

function etaEpochFor(minutes, nowMs) {
  return minutes == null ? null : Math.floor(nowMs / 1000) + minutes * 60;
}

async function loadJob(jobId) {
  if (!jobId) return null;
  try {
    return await Job.findById(jobId)
      .select("locationCoordinates job_status assignedTechnician sos_request_id")
      .populate("assignedTechnician", "firstName currentLocation lastLocationAt")
      .lean();
  } catch (_) {
    return null;
  }
}

function etaFromJob(job, nowMs) {
  const tech = job?.assignedTechnician;
  if (!tech || typeof tech !== "object") return null;
  const at = tech.lastLocationAt ? new Date(tech.lastLocationAt).getTime() : 0;
  if (!at || nowMs - at > FRESH_FIX_MS) return null;
  return etaMinutes(point(tech.currentLocation?.coordinates), point(job.locationCoordinates?.coordinates));
}

/**
 * The content state for a customer event, or null when the event does not
 * change the activity.
 */
async function contentStateFor(event, payload = {}, nowMs = Date.now()) {
  const stage = EVENT_STAGE[event];
  if (!stage) return null;
  const job = stage === STAGES.onTheWay || stage === STAGES.arrived ? await loadJob(payload.job_id) : null;
  const firstName =
    firstNameOf(job?.assignedTechnician) || firstNameOf(payload.technician) || null;
  const minutes = stage === STAGES.onTheWay ? etaFromJob(job, nowMs) : null;
  return { stage, firstName, etaEpoch: etaEpochFor(minutes, nowMs) };
}

function apsPayload(state, { end = false, nowMs = Date.now(), env = process.env } = {}) {
  const now = Math.floor(nowMs / 1000);
  const aps = {
    timestamp: now,
    event: end ? "end" : "update",
    "content-state": state,
  };
  if (end) aps["dismissal-date"] = now + dismissAfterSeconds(env);
  return { aps };
}

// ---- Sending -----------------------------------------------------------------

let warnedIncomplete = false;
const etaSent = new Map(); // job_id -> { at, epoch }

async function activeTokens(customerId, nowMs = Date.now()) {
  return LiveActivityToken.find({
    customer_id: customerId,
    ended_at: null,
    updatedAt: { $gte: new Date(nowMs - TOKEN_MAX_AGE_MS) },
  }).lean();
}

/** An id (string, ObjectId or populated doc) as 24-hex text, else null. */
function idOf(value) {
  if (!value) return null;
  const text = String(value._id ?? value);
  return /^[a-f0-9]{24}$/i.test(text) ? text : null;
}

/**
 * The SOS and job an event is about. Most job events carry only job_id,
 * while an activity started from the car was registered with the SOS id;
 * the job's sos_request_id links the two. Pass `job` when already loaded.
 */
async function subjectIds({ sosId, jobId, job } = {}) {
  const ids = new Set([idOf(sosId), idOf(jobId)].filter(Boolean));
  if (idOf(jobId) && !idOf(sosId)) {
    const linked =
      job !== undefined
        ? job
        : await Job.findById(idOf(jobId)).select("sos_request_id").lean().catch(() => null);
    const sos = idOf(linked?.sos_request_id);
    if (sos) ids.add(sos);
  }
  return ids;
}

/**
 * Only the activities for this request: a customer can have an SOS open
 * alongside a job on another car, and one request's technician or end must
 * not land on the other's activity. A token registered without an SOS or
 * job id cannot be told apart and still gets every event, as before.
 */
function tokensFor(tokens, ids) {
  return tokens.filter((t) => {
    const own = [idOf(t.sos_id), idOf(t.job_id)].filter(Boolean);
    return own.length === 0 || own.some((id) => ids.has(id));
  });
}

async function sendToTokens(tokens, body, { priority = 10, end = false, env = process.env } = {}) {
  const config = apnsConfig(env);
  if (!config.complete) {
    if (!warnedIncomplete) {
      warnedIncomplete = true;
      console.error("[liveActivity] LIVE_ACTIVITY_PUSH_ENABLED is on but the APNs key is not set");
    }
    return [];
  }
  const jwt = providerToken(config);
  const json = JSON.stringify(body);
  const results = [];
  for (const t of tokens) {
    const host = HOSTS[t.apns_environment] || HOSTS.production;
    let result;
    try {
      result = await sender({
        host,
        path: `/3/device/${t.push_token}`,
        headers: {
          authorization: `bearer ${jwt}`,
          "apns-push-type": "liveactivity",
          "apns-topic": `${config.bundleId}.push-type.liveactivity`,
          "apns-priority": String(priority),
          "content-type": "application/json",
        },
        body: json,
      });
    } catch (err) {
      result = { status: 0, body: err?.message || "send failed" };
    }
    results.push({ activity_id: t.activity_id, status: result.status });
    // 410: the activity is gone. 400 BadDeviceToken: wrong environment or junk.
    const dead = result.status === 410 || (result.status === 400 && /BadDeviceToken/.test(result.body || ""));
    await LiveActivityToken.updateOne(
      { _id: t._id },
      {
        $set: {
          last_push_at: new Date(),
          last_push_status: result.status,
          ...(end || dead ? { ended_at: new Date() } : {}),
        },
      }
    ).catch(() => {});
  }
  return results;
}

/**
 * Hook for every customer notification (clicks-shared notifyCustomer's local
 * delivery). Resolves to the APNs results, [] when nothing was sent.
 */
async function onCustomerEvent(customerId, event, payload = {}, { env = process.env } = {}) {
  try {
    if (!isEnabled(env) || !customerId || !EVENT_STAGE[event]) return [];
    const all = await activeTokens(customerId);
    if (!all.length) return [];
    const tokens = tokensFor(all, await subjectIds({ sosId: payload.sos_id, jobId: payload.job_id }));
    if (!tokens.length) return [];
    const nowMs = Date.now();
    const state = await contentStateFor(event, payload, nowMs);
    if (!state) return [];
    const end = ENDING_STAGES.has(state.stage);
    if (state.stage === STAGES.onTheWay && payload.job_id) {
      etaSent.set(String(payload.job_id), { at: nowMs, epoch: state.etaEpoch });
    }
    return await sendToTokens(tokens, apsPayload(state, { end, nowMs, env }), { priority: 10, end, env });
  } catch (err) {
    console.error(`[liveActivity] ${event} push failed:`, err.message);
    return [];
  }
}

/**
 * A technician on a job moved. Sends a new ETA when it changed by a minute
 * or more, at most once a minute per job, only while they are en route.
 */
async function onTechnicianLocation({ customerId, jobId } = {}, { env = process.env } = {}) {
  try {
    if (!isEnabled(env) || !customerId || !jobId) return [];
    const key = String(jobId);
    const nowMs = Date.now();
    const last = etaSent.get(key);
    if (last && nowMs - last.at < ETA_MIN_INTERVAL_MS) return [];
    const all = await activeTokens(customerId, nowMs);
    if (!all.length) return [];
    const job = await loadJob(jobId);
    if (!job || job.job_status !== "en_route") return [];
    const tokens = tokensFor(all, await subjectIds({ jobId, job }));
    if (!tokens.length) return [];
    const etaEpoch = etaEpochFor(etaFromJob(job, nowMs), nowMs);
    if (etaEpoch == null) return [];
    if (last?.epoch != null && Math.abs(etaEpoch - last.epoch) < 60) return [];
    etaSent.set(key, { at: nowMs, epoch: etaEpoch });
    if (etaSent.size > 5000) etaSent.delete(etaSent.keys().next().value);
    const state = {
      stage: STAGES.onTheWay,
      firstName: firstNameOf(job.assignedTechnician),
      etaEpoch,
    };
    return await sendToTokens(tokens, apsPayload(state, { nowMs, env }), { priority: 5, env });
  } catch (err) {
    console.error("[liveActivity] ETA push failed:", err.message);
    return [];
  }
}

function _resetForTests() {
  etaSent.clear();
  cachedJwt = null;
  warnedIncomplete = false;
  sender = http2Sender;
}

module.exports = {
  STAGES,
  EVENT_STAGE,
  isEnabled,
  apnsConfig,
  contentStateFor,
  apsPayload,
  etaMinutes,
  onCustomerEvent,
  onTechnicianLocation,
  setSender,
  _resetForTests,
};
