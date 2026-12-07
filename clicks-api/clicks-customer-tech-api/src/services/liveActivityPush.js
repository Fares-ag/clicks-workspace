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
 * app: { stage, firstName, etaEpoch, vehicle? }. etaEpoch is Unix seconds,
 * so the minutes count down on the phone between pushes. vehicle is the
 * technician's truck ("Toyota Hilux · 12345"), sent only when known.
 *
 * Besides updates it:
 *  - starts the activity itself (push-to-start, iOS 18) when a technician
 *    sets off on a job the phone has no activity for: a hotline call or a
 *    dispatcher's job. Once per job per phone.
 *  - alerts once when the technician is about 2 minutes away and once when
 *    they arrive: the lock screen lights up and CarPlay shows it.
 *  - catches a newly registered activity up with its job. iOS hands over
 *    the token of a server-started activity only once the customer taps
 *    Allow on it, which can be minutes later; until then it would show its
 *    first screen. For the customer who never taps, the start carries a
 *    stale date, after which the app shows that the status is not updating.
 */
const http2 = require("http2");
const crypto = require("crypto");
const fs = require("fs");
const {
  LiveActivityToken,
  LiveActivityStartToken,
  Job,
  Customer,
} = require("../../../clicks-shared/models");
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

/**
 * Events that start an activity on a phone that has none for the job: the
 * technician is really coming. Not assignment, which can be hours ahead of
 * a booked visit.
 */
const START_EVENTS = new Set(["technicianEnRoute", "technicianArrived"]);

/** The type and attributes of SanadActivityAttributes in the iOS app. */
const ATTRIBUTES_TYPE = "SanadActivityAttributes";

/** Same estimate as the watch and the phone: straight line at 40 km/h, at least 1 min. */
const ETA_KMH = 40;
/** A technician fix older than this gives no ETA. */
const FRESH_FIX_MS = 2 * 60 * 1000;
/** Tokens untouched for this long are not pushed to. */
const TOKEN_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** At most one ETA push per job in this window (APNs budgets frequent updates). */
const ETA_MIN_INTERVAL_MS = 60 * 1000;
/** "About 2 minutes away" alert at this ETA or less. */
const NEAR_MINUTES = 2;
/** Inside this ETA every location is checked, so the near alert is not a minute late. */
const NEAR_WATCH_SECONDS = 4 * 60;
/** Push-to-start tokens tried per customer (their newest phones). */
const MAX_START_TOKENS = 5;
/** A server-started activity nobody allowed goes stale this long after its ETA... */
const STALE_AFTER_ETA_SECONDS = 10 * 60;
/** ...or this long after it started, when there is no ETA. */
const STALE_WITHOUT_ETA_SECONDS = 30 * 60;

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
      .select(
        "locationCoordinates job_status assignedTechnician sos_request_id licensePlate customer_id inspection_fee.status"
      )
      .populate({
        path: "assignedTechnician",
        select: "firstName currentLocation lastLocationAt assignedVehicle",
        populate: {
          path: "assignedVehicle",
          select: "plateNumber make model",
          populate: [
            { path: "make", select: "makeName" },
            { path: "model", select: "modelName" },
          ],
        },
      })
      .lean();
  } catch (_) {
    return null;
  }
}

/** "Toyota Hilux · 12345", or null when the truck is not known. */
function vehicleLine(technician) {
  const v = technician?.assignedVehicle;
  if (!v || typeof v !== "object") return null;
  const name = [v.make?.makeName, v.model?.modelName]
    .map((part) => (part ? String(part).trim() : ""))
    .filter(Boolean)
    .join(" ");
  const plate = v.plateNumber ? String(v.plateNumber).trim() : "";
  const line = [name, plate].filter(Boolean).join(" · ");
  return line ? line.slice(0, 60) : null;
}

/** The full content state: an update replaces the old one, so every field is sent each time. */
function stateOf(stage, job, { firstName = null, etaEpoch = null } = {}) {
  const state = { stage, firstName, etaEpoch };
  const vehicle = stage === STAGES.onTheWay || stage === STAGES.arrived ? vehicleLine(job?.assignedTechnician) : null;
  if (vehicle) state.vehicle = vehicle;
  return state;
}

/** The stage a job is at, as the app reads it from GET /api/jobs/customer/session. */
function stageOfJob(job) {
  if (job.job_status === "completed") return STAGES.done;
  if (job.job_status === "cancelled") return STAGES.cancelled;
  const fee = job.inspection_fee?.status;
  if (fee === "due" || fee === "expired") return STAGES.actionNeeded;
  if (job.job_status === "pending") return job.assignedTechnician ? STAGES.onTheWay : STAGES.finding;
  if (["assigned", "accepted", "en_route"].includes(job.job_status)) return STAGES.onTheWay;
  return STAGES.arrived;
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
async function contentStateFor(event, payload = {}, nowMs = Date.now(), loaded) {
  const stage = EVENT_STAGE[event];
  if (!stage) return null;
  const needsJob = stage === STAGES.onTheWay || stage === STAGES.arrived;
  const job = needsJob ? (loaded !== undefined ? loaded : await loadJob(payload.job_id)) : null;
  const firstName =
    firstNameOf(job?.assignedTechnician) || firstNameOf(payload.technician) || null;
  const minutes = stage === STAGES.onTheWay ? etaFromJob(job, nowMs) : null;
  return stateOf(stage, job, { firstName, etaEpoch: etaEpochFor(minutes, nowMs) });
}

// ---- Alerts --------------------------------------------------------------------

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function arabicDigits(text) {
  return String(text).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}

function minutesLeft(state, nowMs) {
  if (state?.etaEpoch == null) return null;
  return Math.max(1, Math.ceil((state.etaEpoch * 1000 - nowMs) / 60000));
}

/**
 * The words of an alert: "near" (about 2 minutes away), "arrived", or
 * "start" (the activity appears by itself, so it must say why). In the
 * language the customer's app is set to.
 */
function alertFor(kind, state, language = "en", nowMs = Date.now()) {
  const ar = language === "ar";
  const say = (en, arabic) => (ar ? arabic : en);
  const name = state?.firstName || null;
  const vehicle = state?.vehicle || null;
  const lookFor = vehicle ? say(`Look for ${vehicle}`, `ابحث عن ${vehicle}`) : null;
  const minutes = minutesLeft(state, nowMs);
  let title;
  let body;
  if (kind === "near") {
    const one = minutes != null && minutes <= 1;
    title = say(
      `${name || "Your technician"} is about ${one ? "a minute" : "2 minutes"} away`,
      `${name || "الفني"} على بعد ${one ? "دقيقة" : "دقيقتين"} تقريبًا`
    );
    body = lookFor || say("Turn on your hazard lights so they can spot you.", "شغّل أضواء التحذير ليسهل عليه إيجادك.");
  } else if (kind === "arrived" || state?.stage === STAGES.arrived) {
    title = name ? say(`${name} has arrived`, `وصل ${name}`) : say("Your technician has arrived", "وصل الفني");
    body = lookFor || say("Your technician has arrived at your location.", "وصل الفني إلى موقعك.");
  } else {
    title = name
      ? say(`${name} is on the way`, `${name} في الطريق إليك`)
      : say("Your technician is on the way", "الفني في الطريق إليك");
    const away = minutes != null ? say(`About ${minutes} min away`, `يصل خلال ${minutes} د تقريبًا`) : null;
    body =
      [away, vehicle].filter(Boolean).join(" · ") ||
      say("Follow it on your Lock Screen and in CarPlay.", "تابع الطلب على شاشة القفل وفي CarPlay.");
  }
  return { title, body: ar ? arabicDigits(body) : body, sound: "default" };
}

async function customerLanguage(customerId) {
  try {
    const customer = await Customer.findById(customerId).select("app_language").lean();
    return customer?.app_language === "ar" ? "ar" : "en";
  } catch (_) {
    return "en";
  }
}

function apsPayload(state, { end = false, alert = null, nowMs = Date.now(), env = process.env } = {}) {
  const now = Math.floor(nowMs / 1000);
  const aps = {
    timestamp: now,
    event: end ? "end" : "update",
    "content-state": state,
  };
  if (end) aps["dismissal-date"] = now + dismissAfterSeconds(env);
  if (alert) aps.alert = alert;
  return { aps };
}

/**
 * Starts the activity from the server. Apple requires the alert and the
 * attributes; input-push-token asks iOS 18 for an update token, which the
 * app registers like one of its own once the customer allows the activity.
 * The stale date is for the customer who never does: an update clears it,
 * so only an activity the server cannot reach ever goes stale.
 */
function startPayload(state, attributes, alert, { nowMs = Date.now() } = {}) {
  const now = Math.floor(nowMs / 1000);
  const stale =
    state.etaEpoch != null ? Math.floor(state.etaEpoch) + STALE_AFTER_ETA_SECONDS : now + STALE_WITHOUT_ETA_SECONDS;
  return {
    aps: {
      timestamp: now,
      event: "start",
      "stale-date": stale,
      "content-state": state,
      "attributes-type": ATTRIBUTES_TYPE,
      attributes,
      "input-push-token": 1,
      alert,
    },
  };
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

/** The APNs key and provider token, or null (logged once) when the key is not set. */
function apnsReady(env) {
  const config = apnsConfig(env);
  if (!config.complete) {
    if (!warnedIncomplete) {
      warnedIncomplete = true;
      console.error("[liveActivity] LIVE_ACTIVITY_PUSH_ENABLED is on but the APNs key is not set");
    }
    return null;
  }
  return { config, jwt: providerToken(config) };
}

async function pushOne(token, json, { config, jwt }, priority) {
  try {
    return await sender({
      host: HOSTS[token.apns_environment] || HOSTS.production,
      path: `/3/device/${token.push_token}`,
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
    return { status: 0, body: err?.message || "send failed" };
  }
}

/** 410: the activity or token is gone. 400 BadDeviceToken: wrong environment or junk. */
function isDead(result) {
  return result.status === 410 || (result.status === 400 && /BadDeviceToken/.test(result.body || ""));
}

async function sendToTokens(tokens, body, { priority = 10, end = false, env = process.env } = {}) {
  const ready = apnsReady(env);
  if (!ready) return [];
  const json = JSON.stringify(body);
  const results = [];
  for (const t of tokens) {
    const result = await pushOne(t, json, ready, priority);
    results.push({ activity_id: t.activity_id, status: result.status });
    const dead = isDead(result);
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
 * The tokens that may still show this alert, each claimed so the alert is
 * shown once per activity even when events repeat or race.
 */
async function claimAlert(tokens, kind) {
  const claimed = [];
  for (const t of tokens) {
    const result = await LiveActivityToken.updateOne(
      { _id: t._id, alerts_sent: { $ne: kind } },
      { $push: { alerts_sent: kind } }
    ).catch(() => null);
    if (result?.modifiedCount) claimed.push(t);
  }
  return claimed;
}

/**
 * Sends `state` to every token; the ones that claim `alertKind` get the
 * alert with it (with `alertOnly`, the others get nothing). Resolves to the
 * APNs results.
 */
async function sendUpdate(
  tokens,
  state,
  { alertKind = null, alertOnly = false, customerId, priority, end = false, nowMs, env }
) {
  const alerting = alertKind ? await claimAlert(tokens, alertKind) : [];
  const quiet = alertOnly ? [] : tokens.filter((t) => !alerting.includes(t));
  const results = [];
  if (alerting.length) {
    const alert = alertFor(alertKind, state, await customerLanguage(customerId), nowMs);
    results.push(
      ...(await sendToTokens(alerting, apsPayload(state, { end, alert, nowMs, env }), { priority: 10, end, env }))
    );
  }
  if (quiet.length) {
    results.push(...(await sendToTokens(quiet, apsPayload(state, { end, nowMs, env }), { priority, end, env })));
  }
  return results;
}

/**
 * Starts the activity on the customer's phones that have none for this job
 * (the app sent nothing: the job came from the hotline or a dispatcher).
 * Each phone is claimed per job first, so a repeated event never starts a
 * second one. A failed send gives the claim back for the next event.
 */
async function startActivity(customerId, event, payload, { nowMs, env }) {
  const jobId = idOf(payload.job_id);
  if (!jobId) return [];
  const phones = await LiveActivityStartToken.find({ customer_id: customerId })
    .sort({ updatedAt: -1 })
    .limit(MAX_START_TOKENS)
    .lean();
  if (!phones.length) return [];
  const job = await loadJob(jobId);
  if (!job) return [];
  const state = await contentStateFor(event, payload, nowMs, job);
  if (!state || ENDING_STAGES.has(state.stage)) return [];
  const ready = apnsReady(env);
  if (!ready) return [];
  const sosId = idOf(job.sos_request_id) || idOf(payload.sos_id);
  const attributes = { sosId: sosId || jobId, plate: String(job.licensePlate || "").slice(0, 32), jobId };
  const alert = alertFor("start", state, await customerLanguage(customerId), nowMs);
  const json = JSON.stringify(startPayload(state, attributes, alert, { nowMs }));

  const results = [];
  for (const phone of phones) {
    const claim = await LiveActivityStartToken.updateOne(
      { _id: phone._id, started_job_ids: { $ne: job._id } },
      { $push: { started_job_ids: { $each: [job._id], $slice: -50 } } }
    ).catch(() => null);
    if (!claim?.modifiedCount) continue;
    const result = await pushOne(phone, json, ready, 10);
    results.push({ start_token: String(phone._id), status: result.status });
    if (isDead(result)) {
      await LiveActivityStartToken.deleteOne({ _id: phone._id }).catch(() => {});
    } else {
      await LiveActivityStartToken.updateOne(
        { _id: phone._id },
        {
          $set: { last_push_at: new Date(), last_push_status: result.status },
          ...(result.status === 200 ? {} : { $pull: { started_job_ids: job._id } }),
        }
      ).catch(() => {});
    }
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
    const nowMs = Date.now();
    const all = await activeTokens(customerId, nowMs);
    const tokens = all.length
      ? tokensFor(all, await subjectIds({ sosId: payload.sos_id, jobId: payload.job_id }))
      : [];
    if (!tokens.length) {
      return START_EVENTS.has(event) ? await startActivity(customerId, event, payload, { nowMs, env }) : [];
    }
    const state = await contentStateFor(event, payload, nowMs);
    if (!state) return [];
    const end = ENDING_STAGES.has(state.stage);
    let alertKind = null;
    if (event === "technicianArrived") alertKind = "arrived";
    else if (event === "technicianEnRoute" && (minutesLeft(state, nowMs) ?? Infinity) <= NEAR_MINUTES) {
      alertKind = "near"; // set off from close by
    }
    if (state.stage === STAGES.onTheWay && payload.job_id) {
      const key = String(payload.job_id);
      const near = alertKind === "near" || !!etaSent.get(key)?.near;
      etaSent.set(key, { at: nowMs, epoch: state.etaEpoch, near });
    }
    return await sendUpdate(tokens, state, { alertKind, customerId, priority: 10, end, nowMs, env });
  } catch (err) {
    console.error(`[liveActivity] ${event} push failed:`, err.message);
    return [];
  }
}

/**
 * A phone registered an activity's token (routes/liveActivityRoutes), new
 * or changed. Sends what its job is at now, so an activity that could not
 * be reached until this moment shows the present: the technician's stage,
 * the ETA, an alert it missed, or its end. Nothing for an SOS with no job
 * yet: the activity already says "finding".
 */
async function onTokenRegistered(customerId, activityId, { env = process.env } = {}) {
  try {
    if (!isEnabled(env) || !customerId || !activityId) return [];
    const token = await LiveActivityToken.findOne({
      customer_id: customerId,
      activity_id: activityId,
      ended_at: null,
    }).lean();
    if (!token) return [];
    let jobId = idOf(token.job_id);
    if (!jobId && idOf(token.sos_id)) {
      const linked = await Job.findOne({ sos_request_id: token.sos_id }).select("_id").sort({ createdAt: -1 }).lean();
      jobId = idOf(linked?._id);
    }
    const job = await loadJob(jobId);
    // The ids come from the phone: only the customer's own job is told.
    if (!job || String(job.customer_id) !== String(customerId)) return [];
    const stage = stageOfJob(job);
    if (stage === STAGES.finding) return [];
    const nowMs = Date.now();
    const enRoute = job.job_status === "en_route";
    const minutes = enRoute ? etaFromJob(job, nowMs) : null;
    const state = stateOf(stage, job, {
      firstName: firstNameOf(job.assignedTechnician),
      etaEpoch: etaEpochFor(minutes, nowMs),
    });
    let alertKind = null;
    if (job.job_status === "arrived") alertKind = "arrived";
    else if (enRoute && minutes != null && minutes <= NEAR_MINUTES) alertKind = "near";
    if (enRoute && !etaSent.has(String(job._id))) {
      etaSent.set(String(job._id), { at: nowMs, epoch: state.etaEpoch, near: alertKind === "near" });
    }
    return await sendUpdate([token], state, {
      alertKind,
      customerId,
      priority: 10,
      end: ENDING_STAGES.has(stage),
      nowMs,
      env,
    });
  } catch (err) {
    console.error("[liveActivity] catch-up push failed:", err.message);
    return [];
  }
}

/**
 * A technician on a job moved. Sends a new ETA when it changed by a minute
 * or more, at most once a minute per job, only while they are en route.
 * Once the ETA is about 2 minutes it alerts, once per activity; in the last
 * few minutes every location is checked so the alert is on time.
 */
async function onTechnicianLocation({ customerId, jobId } = {}, { env = process.env } = {}) {
  try {
    if (!isEnabled(env) || !customerId || !jobId) return [];
    const key = String(jobId);
    const nowMs = Date.now();
    const last = etaSent.get(key);
    const closing = last?.epoch != null && !last.near && last.epoch - nowMs / 1000 <= NEAR_WATCH_SECONDS;
    if (last && nowMs - last.at < ETA_MIN_INTERVAL_MS && !closing) return [];
    const all = await activeTokens(customerId, nowMs);
    if (!all.length) return [];
    const job = await loadJob(jobId);
    if (!job || job.job_status !== "en_route") return [];
    const tokens = tokensFor(all, await subjectIds({ jobId, job }));
    if (!tokens.length) return [];
    const minutes = etaFromJob(job, nowMs);
    const etaEpoch = etaEpochFor(minutes, nowMs);
    if (etaEpoch == null) return [];
    const near = minutes <= NEAR_MINUTES && !last?.near;
    const changed = last?.epoch == null || Math.abs(etaEpoch - last.epoch) >= 60;
    if (!near && !changed) return [];
    // Inside the throttle window only the near alert may go out.
    if (!near && last && nowMs - last.at < ETA_MIN_INTERVAL_MS) return [];
    etaSent.set(key, { at: nowMs, epoch: etaEpoch, near: !!last?.near || near });
    if (etaSent.size > 5000) etaSent.delete(etaSent.keys().next().value);
    const state = stateOf(STAGES.onTheWay, job, { firstName: firstNameOf(job.assignedTechnician), etaEpoch });
    return await sendUpdate(tokens, state, {
      alertKind: near ? "near" : null,
      alertOnly: !changed,
      customerId,
      priority: 5,
      nowMs,
      env,
    });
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
  START_EVENTS,
  isEnabled,
  apnsConfig,
  contentStateFor,
  apsPayload,
  startPayload,
  alertFor,
  vehicleLine,
  etaMinutes,
  onCustomerEvent,
  onTechnicianLocation,
  onTokenRegistered,
  setSender,
  _resetForTests,
};
