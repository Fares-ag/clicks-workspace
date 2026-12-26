/**
 * Firebase Cloud Messaging — technician urgent jobs + customer job/SOS updates.
 * Graceful no-op when service account JSON env vars are unset.
 */
const CUSTOMER_APP = "customer-fcm";

let messaging = null;
let customerMessaging = null;
let initAttempted = false;
let customerInitAttempted = false;
let warnedMissing = false;
let warnedCustomerMissing = false;

const {
  CUSTOMER_EVENT_NAMES,
  customerCopyForEvent,
} = require("../../../clicks-shared/constants/customerEvents");

/** Events that warrant a customer push (every inbox event; never locationUpdate). */
const CUSTOMER_PUSH_EVENTS = new Set(CUSTOMER_EVENT_NAMES);

/** Must match clicks-user `FCMNotificationService` channel id. */
const CUSTOMER_CHANNEL_ID = "clicks_customer_channel";

function initFirebase() {
  if (initAttempted) return messaging;
  initAttempted = true;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || !String(raw).trim()) {
    if (!warnedMissing) {
      warnedMissing = true;
      console.warn(
        "[fcm] FIREBASE_SERVICE_ACCOUNT_JSON not set — technician push disabled"
      );
    }
    return null;
  }

  try {
    // eslint-disable-next-line global-require
    const admin = require("firebase-admin");
    const cred = JSON.parse(raw);
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(cred),
      });
    }
    messaging = admin.messaging();
    console.log("[fcm] firebase-admin initialized (technician)");
  } catch (err) {
    console.error("[fcm] init failed:", err.message);
    messaging = null;
  }
  return messaging;
}

function initCustomerFirebase() {
  if (customerInitAttempted) return customerMessaging;
  customerInitAttempted = true;

  const raw = process.env.FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON;
  if (!raw || !String(raw).trim()) {
    if (!warnedCustomerMissing) {
      warnedCustomerMissing = true;
      console.warn(
        "[fcm] FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON not set — customer push disabled"
      );
    }
    return null;
  }

  try {
    // eslint-disable-next-line global-require
    const admin = require("firebase-admin");
    const cred = JSON.parse(raw);
    let app;
    try {
      app = admin.app(CUSTOMER_APP);
    } catch (_) {
      app = admin.initializeApp(
        { credential: admin.credential.cert(cred) },
        CUSTOMER_APP
      );
    }
    customerMessaging = app.messaging();
    console.log("[fcm] firebase-admin initialized (customer)");
  } catch (err) {
    console.error("[fcm] customer init failed:", err.message);
    customerMessaging = null;
  }
  return customerMessaging;
}

function stringifyPushValue(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function isoDateOrNull(value) {
  if (value === undefined || value === null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function buildPushData(payload) {
  const data = {};
  Object.entries(payload || {}).forEach(([k, v]) => {
    const s = stringifyPushValue(v);
    if (s !== null) data[k] = s;
  });
  return data;
}

function customerPushCopyForEvent(event, data = {}) {
  const copy = customerCopyForEvent(event, data);
  return { title: copy.title, body: copy.body };
}

/** FCM data values must be strings and the whole message under 4 KB. */
function scalarPushData(payload = {}) {
  const out = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (v == null) continue;
    if (typeof v === "object") continue;
    out[k] = String(v).slice(0, 500);
  }
  return out;
}

/**
 * One job's (or SOS's) notifications share a tray entry and an iOS thread:
 * Android replaces by `tag`, iOS groups by `thread-id` and replaces by
 * `apns-collapse-id` (scenario 73: 6–8 tray entries per job became one).
 */
function customerPushGroupKey(push = {}) {
  const jobId = push.job_id || push.data?.job_id;
  if (jobId) return `job_${jobId}`;
  const sosId = push.sos_id || push.data?.sos_id;
  if (sosId) return `sos_${sosId}`;
  const ticketId = push.data?.ticket_id;
  if (ticketId) return `ticket_${ticketId}`;
  return "clicks";
}

/**
 * The customer push (scenario 69): `notification` + `apns` alert blocks so
 * iOS shows it while the app is backgrounded or closed, an Android
 * notification on the customer channel with a per-job tag, and the data block
 * the app routes on. Pure — exported for the payload-shape test.
 *
 * `opts.language` "ar" puts the Arabic text in the blocks the phone shows by
 * itself (lock screen, tray). The data block always carries both languages:
 * an open app picks its own.
 */
function buildCustomerPushMessage(token, push = {}, opts = {}) {
  const event = push.event || push.type || "";
  const fallback = customerPushCopyForEvent(event, push.data || {});
  const title = String(push.title || fallback.title || "Clicks").slice(0, 120);
  const body = String(push.body || fallback.body || "").slice(0, 400);
  const arabic = opts.language === "ar" && String(push.title_ar || "").trim() !== "";
  const shownTitle = arabic ? String(push.title_ar).slice(0, 120) : title;
  const shownBody = arabic ? String(push.body_ar || "").slice(0, 400) : body;
  const group = customerPushGroupKey(push);
  const data = {
    ...scalarPushData(push.data),
    type: String(push.type || event),
    event: String(event),
    title,
    body,
    title_ar: String(push.title_ar || ""),
    body_ar: String(push.body_ar || ""),
    job_id: String(push.job_id || push.data?.job_id || ""),
    sos_id: String(push.sos_id || push.data?.sos_id || ""),
    notification_id: String(push.notification_id || ""),
    channelId: CUSTOMER_CHANNEL_ID,
    group,
  };
  return {
    token,
    notification: { title: shownTitle, body: shownBody },
    data,
    android: {
      priority: "high",
      collapseKey: group,
      notification: {
        channelId: CUSTOMER_CHANNEL_ID,
        tag: group,
        sound: "default",
        priority: "high",
        defaultVibrateTimings: true,
      },
    },
    apns: {
      headers: {
        "apns-priority": "10",
        "apns-push-type": "alert",
        "apns-collapse-id": group.slice(0, 64),
      },
      payload: {
        aps: {
          alert: { title: shownTitle, body: shownBody },
          sound: "default",
          "content-available": 1,
          "thread-id": group,
        },
      },
    },
  };
}

async function invalidateCustomerToken(customerId, failedToken) {
  if (!customerId || !failedToken) return;
  try {
    const { Customer } = require("../../../clicks-shared/models");
    // Conditional (scenario 70): a late "not-registered" for a token that has
    // since rotated must not wipe the customer's NEW, valid token.
    await Customer.updateOne(
      { _id: customerId, fcm_token: failedToken },
      { $unset: { fcm_token: 1 } }
    );
  } catch (_) {
    /* ignore */
  }
}

/**
 * Customer push for a job/SOS/support event. Called by notifyCustomer()
 * after the inbox row is written. `push` is { event, title, body, title_ar,
 * body_ar, job_id, sos_id, notification_id, data }.
 */
async function sendCustomerPush(customer, push = {}) {
  const msg = initCustomerFirebase();
  if (!msg) return false;

  const event = push?.event || push?.type || "";
  if (event && !CUSTOMER_PUSH_EVENTS.has(event)) {
    return false;
  }

  let token =
    typeof customer === "string" && customer.length > 80
      ? customer
      : null;
  let customerId =
    typeof customer === "object" && customer?._id
      ? customer._id
      : typeof customer === "string" && customer.length <= 24
        ? customer
        : null;

  let language = typeof customer === "object" && customer ? customer.app_language : undefined;
  if (!token) {
    if (typeof customer === "object") {
      token = customer.fcm_token || customer.fcmToken;
      customerId = customerId || customer._id;
    } else if (customerId) {
      try {
        const { Customer } = require("../../../clicks-shared/models");
        const doc = await Customer.findById(customerId).select("fcm_token app_language").lean();
        token = doc?.fcm_token;
        language = doc?.app_language;
      } catch (_) {
        /* ignore */
      }
    }
  }

  if (!token) {
    console.log("[fcm] no fcm_token for customer — skip push");
    return false;
  }

  const message = buildCustomerPushMessage(token, push, { language });
  try {
    await msg.send(message);
    console.log(
      `[fcm] customer push sent (${event || message.data.type}) job=${message.data.job_id || "?"}`
    );
    return true;
  } catch (err) {
    console.error("[fcm] customer send failed:", err.message);
    if (
      err.code === "messaging/registration-token-not-registered" ||
      err.code === "messaging/invalid-registration-token"
    ) {
      await invalidateCustomerToken(customerId, token);
    }
    return false;
  }
}

/**
 * Must match clicks-technician `kJobUrgentChannelId`. v5 (28 Nov 2026) carries
 * Sanad's own new-job sound. Older apps have no v5 channel, so Android posts
 * the push on their manifest default (v4) and they ring as before.
 */
const TECH_JOB_URGENT_CHANNEL = "clicks_job_urgent_v5";

/**
 * Must match clicks-technician `kJobUpdatesChannelId`: ordinary notices about
 * a job (reassigned), at normal importance and with no alarm sound.
 */
const TECH_JOB_UPDATES_CHANNEL = "clicks_job_updates_v1";

function formatJobAssignedLocation(raw) {
  if (raw == null || raw === "") return "";
  if (typeof raw === "object") {
    try {
      return JSON.stringify(raw);
    } catch (_) {
      return "";
    }
  }
  let location = String(raw).trim();
  if (location.startsWith("LatLng(") && location.endsWith(")")) {
    location = location.slice(7, -1).trim();
  }
  return location;
}

// Said on the new-job alert instead of what the job is.
const JOB_ASSIGNED_BODY = "Accept the job to see what it is.";

function buildJobAssignedNotificationCopy() {
  // The alert says only that a job came. Where the customer is shows in the
  // app once the technician starts en route (owner, 27 Nov 2026), and what
  // the job is once they accept it (owner, 2 Dec 2026), so neither is
  // written on the lock screen.
  return {
    title: "New job assigned",
    title_ar: "مهمة جديدة",
    body: JOB_ASSIGNED_BODY,
  };
}

/**
 * Hybrid notification+data push for a newly assigned job.
 * OS shows the tray/heads-up alert when the app is backgrounded or killed;
 * data payload still hydrates Accept / session when the app opens.
 * Foreground UX remains client-owned (insistent local channel + alarm).
 */
async function sendJobAssignedPush(technician, jobPayload) {
  const msg = initFirebase();
  if (!msg) return false;

  const token =
    typeof technician === "string"
      ? technician
      : technician?.fcm_token || technician?.fcmToken;
  if (!token) {
    console.log("[fcm] no fcm_token for technician — skip push");
    return false;
  }

  const copy = buildJobAssignedNotificationCopy();
  const data = buildPushData({
    ...(jobPayload || {}),
    // Technician apps up to 1.2.9 write the alarm's text from `issue`: they
    // get the same sentence instead of the job's issue. Newer apps write
    // their own words and do not read it.
    issue: copy.body,
    // Nor the type under another name, should a caller pass one.
    jobType: undefined,
    job_type: undefined,
    service: undefined,
    // Which assignment the alert is for (the app keys "already handled" by job
    // id + assigned_at). An ISO string: a Date would go out JSON-quoted.
    assigned_at: isoDateOrNull(jobPayload && jobPayload.assigned_at),
    type: (jobPayload && jobPayload.type) || "job_assigned",
    channelId: TECH_JOB_URGENT_CHANNEL,
    title: copy.title,
    body: copy.body,
    title_ar: copy.title_ar,
  });
  const jobId = data.job_id || "";

  const androidNotification = {
    channelId: TECH_JOB_URGENT_CHANNEL,
    sound: "job_urgent",
    priority: "max",
    visibility: "public",
    defaultVibrateTimings: true,
  };
  if (jobId) {
    androidNotification.tag = jobId;
  }

  try {
    await msg.send({
      token,
      notification: {
        title: copy.title,
        body: copy.body,
      },
      data,
      android: {
        priority: "high",
        notification: androidNotification,
      },
      apns: {
        headers: {
          "apns-priority": "10",
        },
        payload: {
          aps: {
            alert: {
              title: copy.title,
              body: copy.body,
            },
            sound: "default",
            "content-available": 1,
          },
        },
      },
    });
    console.log(`[fcm] job_assigned push sent for job ${jobId || "?"}`);
    return true;
  } catch (err) {
    console.error("[fcm] send failed:", err.message);
    if (
      err.code === "messaging/registration-token-not-registered" ||
      err.code === "messaging/invalid-registration-token"
    ) {
      try {
        const { Technician } = require("../../../clicks-shared/models");
        const id =
          typeof technician === "object" && technician?._id
            ? technician._id
            : null;
        if (id) {
          await Technician.findByIdAndUpdate(id, { fcm_token: null });
        }
      } catch (_) {
        /* ignore */
      }
    }
    return false;
  }
}

/**
 * Partner accrual credit push (+QAR credited).
 */
async function sendPartnerAccrualPush(partner, amountQar) {
  const msg = initFirebase();
  if (!msg) return false;

  const token = partner?.fcm_token;
  if (!token) {
    console.log("[fcm] no fcm_token for partner — skip push");
    return false;
  }

  const amount = Math.round(Number(amountQar) || 0);
  const titleEn = "Clicks Partner";
  const bodyEn = `+QAR ${amount} credited`;

  try {
    await msg.send({
      token,
      notification: {
        title: titleEn,
        body: bodyEn,
      },
      data: {
        type: "partner_accrual",
        amount: String(amount),
        title_en: titleEn,
        body_en: bodyEn,
        title_ar: "كليكس بارتنر",
        body_ar: `+${amount} ر.ق تم إضافتها`,
        channelId: "clicks_partner_accrual",
      },
      android: {
        priority: "high",
        notification: {
          channelId: "clicks_partner_accrual",
          sound: "default",
        },
      },
    });
    console.log(`[fcm] partner accrual push sent (+QAR ${amount})`);
    return true;
  } catch (err) {
    console.error("[fcm] partner send failed:", err.message);
    if (
      err.code === "messaging/registration-token-not-registered" ||
      err.code === "messaging/invalid-registration-token"
    ) {
      try {
        const Partner = require("../../../clicks-shared/models/Partner");
        if (partner?._id) {
          await Partner.findByIdAndUpdate(partner._id, { fcm_token: null });
        }
      } catch (_) {
        /* ignore */
      }
    }
    return false;
  }
}

/**
 * Ops admin roles that receive dispatch push alerts: the role a person holds
 * in the alert's country (someone in several countries may be a dispatcher in
 * one and not in another).
 */
const ADMIN_OPS_ROLES = [
  "Super Admin",
  "Admin",
  "Job Dispatcher",
  "Coordinator",
  "Call Center Agent",
];

/** Super Admins hear every country's alerts, as they always have. */
const ADMIN_DISPATCH_RULE = { superAdminsEverywhere: true };

const ADMIN_DISPATCH_CHANNEL = "clicks_admin_dispatch_v1";

const ADMIN_DISPATCH_COPY = {
  admin_sos: {
    title: "New SOS request",
    body: "A customer needs immediate assistance.",
  },
  admin_service_request: {
    title: "New service request",
    body: "A customer submitted a service request.",
  },
};

/**
 * Who gets a dispatch alert, and what each of them is shown.
 *
 * The alert's country comes from its payload (countryCode, else the SOS, job,
 * booking or ticket it is about: services/eventMarket.js). It goes to the
 * active staff with a phone token who work in that country with an ops role
 * there, and to every Super Admin. Someone who works in two or more
 * countries (and a Super Admin, once there is more than one country) sees
 * the country's name in front of the title: "Egypt · New SOS request".
 *
 * Returns [{ _id, fcm_token, title, body, data }].
 */
async function adminDispatchRecipients(type, payload = {}) {
  const { Admin } = require("../../../clicks-shared/models");
  const { marketOfEvent } = require("../../../clicks-shared/services/eventMarket");
  const registry = require("../../../clicks-shared/services/countryRegistry");
  const staffAccess = require("../../../clicks-shared/services/staffAccess");
  const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
  const { adminsWithRoleIn } = require("../../../clicks-shared/services/adminCountryStaff");

  const copy = ADMIN_DISPATCH_COPY[type] || {
    // A caller with its own words (a support ticket) has them used.
    title: (payload && payload.title) || "Clicks Admin",
    body: (payload && payload.body) || "You have a new dispatch alert.",
  };
  const code = await marketOfEvent(payload || {});
  const admins = await runUnscoped(() =>
    Admin.find({
      isActive: true,
      fcm_token: { $exists: true, $nin: [null, ""] },
      ...adminsWithRoleIn(code, ADMIN_OPS_ROLES, ADMIN_DISPATCH_RULE),
    })
      .select("_id fcm_token role countryCode access")
      .lean()
  );
  if (!admins.length) return [];

  const country = await registry.getCountry(code);
  const countryName = country?.names?.en || code;
  const severalCountries = (await runUnscoped(() => registry.listCountries())).length > 1;
  return admins.map((admin) => {
    const marked = staffAccess.isGlobal("admin", admin)
      ? severalCountries
      : staffAccess.isMultiCountry("admin", admin);
    const title = marked ? `${countryName} · ${copy.title}` : copy.title;
    return {
      _id: admin._id,
      fcm_token: admin.fcm_token,
      title,
      body: copy.body,
      data: buildPushData({
        ...(payload || {}),
        type,
        channelId: ADMIN_DISPATCH_CHANNEL,
        // Which country the alert belongs to (the Sanad Admin app reads `countryCode`).
        countryCode: code,
        country_code: code,
        title,
        body: copy.body,
      }),
    };
  });
}

/**
 * Push dispatch alerts to the ops staff of the alert's country (and head
 * office) with registered FCM tokens (see adminDispatchRecipients).
 * Fire-and-forget — socket remains the primary realtime path.
 */
async function sendAdminDispatchPush(type, payload = {}) {
  const msg = initFirebase();
  if (!msg) return false;

  let admins;
  try {
    admins = await adminDispatchRecipients(type, payload);
  } catch (err) {
    console.error("[fcm] admin dispatch query failed:", err.message);
    return false;
  }

  if (!admins.length) {
    console.log("[fcm] no admin fcm_token — skip dispatch push");
    return false;
  }

  let sent = 0;
  await Promise.all(
    admins.map(async (admin) => {
      const { data } = admin;
      try {
        await msg.send({
          token: admin.fcm_token,
          notification: {
            title: admin.title,
            body: admin.body,
          },
          data,
          android: {
            priority: "high",
            notification: {
              channelId: ADMIN_DISPATCH_CHANNEL,
              sound: "default",
              priority: "high",
            },
          },
        });
        sent += 1;
      } catch (err) {
        console.error("[fcm] admin dispatch send failed:", err.message);
        if (
          err.code === "messaging/registration-token-not-registered" ||
          err.code === "messaging/invalid-registration-token"
        ) {
          try {
            const { Admin } = require("../../../clicks-shared/models");
            await Admin.findByIdAndUpdate(admin._id, { fcm_token: null });
          } catch (_) {
            /* ignore */
          }
        }
      }
    })
  );

  if (sent > 0) {
    console.log(`[fcm] admin dispatch push sent (${type}) to ${sent} device(s)`);
  }
  return sent > 0;
}

async function sendJobReassignedPush(technician, { job_id, reason, title: givenTitle, body: givenBody }) {
  const msg = initFirebase();
  if (!msg) return false;

  const token =
    typeof technician === "string"
      ? technician
      : technician?.fcm_token || technician?.fcmToken;
  if (!token) return false;

  const title = givenTitle || "Job reassigned";
  const body = givenBody || "This job was moved to another technician.";
  const data = buildPushData({
    type: "job_reassigned",
    job_id: job_id || "",
    reason: reason || "",
    title,
    body,
  });

  try {
    await msg.send({
      token,
      notification: { title, body },
      data,
      android: {
        priority: "high",
        // Without a channel Android posted this on the app's default channel,
        // which carries the 36-second new-job alarm: a "Job reassigned" notice
        // played the whole alarm at alarm volume. Apps before the job-updates
        // channel fall back to their own default, as before.
        notification: {
          channelId: TECH_JOB_UPDATES_CHANNEL,
          priority: "default",
        },
      },
    });
    return true;
  } catch (err) {
    console.error("[fcm] job_reassigned send failed:", err.message);
    return false;
  }
}

/**
 * A job this technician held was cancelled (every cancel path: clicks-shared
 * cancelJob -> notifyTechnicianJobEvent). Data only, high priority: the app
 * wakes in the background and takes down a new-job alert still ringing for
 * the job. It shows nothing itself.
 */
async function sendJobCancelledPush(technician, { job_id } = {}) {
  const msg = initFirebase();
  if (!msg) return false;

  const token =
    typeof technician === "string"
      ? technician
      : technician?.fcm_token || technician?.fcmToken;
  if (!token || !job_id) return false;

  try {
    await msg.send({
      token,
      data: buildPushData({ type: "job_cancelled", job_id: String(job_id) }),
      android: { priority: "high" },
      // iOS delivers a data-only push to the app only as a background push.
      apns: {
        headers: { "apns-push-type": "background", "apns-priority": "5" },
        payload: { aps: { "content-available": 1 } },
      },
    });
    return true;
  } catch (err) {
    console.error("[fcm] job_cancelled send failed:", err.message);
    return false;
  }
}

/** What an office change says to a technician whose app is in the background. */
function jobUpdatedCopy(reason = "") {
  const r = String(reason || "");
  // Reasons the admin API sends: edited:<fields>, held, resumed,
  // hold_approved, hold_rejected, completed, sent_to_garage, garage_ready,
  // deleted.
  if (r === "hold_rejected") return { title: "Hold not approved", body: "The office did not approve your hold request. Carry on with the job." };
  if (r === "held" || r === "hold_approved") return { title: "Job on hold", body: "The office put your job on hold." };
  if (r === "resumed") return { title: "Job resumed", body: "The office resumed your job. Open the app to continue." };
  if (r === "completed") return { title: "Job completed", body: "The office completed your job." };
  if (r === "sent_to_garage") return { title: "Car sent to the garage", body: "The office recorded the car at the garage; the job is on hold." };
  if (r === "garage_ready") return { title: "Car ready at the garage", body: "The car is ready. Open the app to continue the job." };
  if (r === "deleted") return { title: "Job removed", body: "The office removed a job you had." };
  if (/location|pin/.test(r)) {
    return { title: "Job place changed", body: "The office changed where to go. Open the app to see the new place." };
  }
  if (/dateTime/.test(r)) return { title: "Job time changed", body: "The office changed the time of your job." };
  return { title: "Job updated", body: "The office updated your job. Open the app to see it." };
}

/**
 * An office change to a job this technician holds (place, time, hold,
 * resume, completion…). The live socket only reaches an app that is open; a
 * technician driving with Maps in front heard nothing until they came back
 * (dispatcher QA, 28 Nov). This shows a notification in the background; an
 * open app ignores it (it already had the socket event) and reloads the job.
 */
async function sendJobUpdatedPush(technician, { job_id, reason } = {}) {
  const msg = initFirebase();
  if (!msg) return false;
  const token =
    typeof technician === "string"
      ? technician
      : technician?.fcm_token || technician?.fcmToken;
  if (!token || !job_id) return false;
  const copy = jobUpdatedCopy(reason);
  try {
    await msg.send({
      token,
      notification: { title: copy.title, body: copy.body },
      data: buildPushData({
        type: "job_updated",
        job_id: String(job_id),
        reason: String(reason || "").slice(0, 60),
        title: copy.title,
        body: copy.body,
      }),
      android: { priority: "high", notification: { tag: `job_updated_${job_id}` } },
      apns: { headers: { "apns-priority": "10" }, payload: { aps: { alert: copy, sound: "default" } } },
    });
    return true;
  } catch (err) {
    console.error("[fcm] job_updated send failed:", err.message);
    return false;
  }
}

/**
 * A message about a technician's job papers or salary advance, already in the
 * language of their app. Same channel and weight as a money request.
 */
async function sendTechnicianNoticePush(technician, { type, title, body, data = {} } = {}) {
  const msg = initFirebase();
  const token = technician?.fcm_token;
  if (!msg || !token || !title) return false;
  try {
    await msg.send({
      token,
      notification: { title, body: body || "" },
      data: buildPushData({
        ...Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value ?? "")])),
        type,
        title,
        body: body || "",
      }),
      android: {
        priority: "high",
        notification: { channelId: TECH_JOB_UPDATES_CHANNEL, priority: "default", tag: `${type}_${data.job_id || data.advance_id || data.number || ""}` },
      },
      apns: {
        headers: { "apns-priority": "10" },
        payload: { aps: { alert: { title, body: body || "" }, sound: "default" } },
      },
    });
    return true;
  } catch (err) {
    console.error(`[fcm] ${type} send failed:`, err.message);
    return false;
  }
}

/**
 * Finance approved, sent or refused a technician's money request. A visible
 * notice on the job-updates channel (never the new-job alarm); an open app
 * also gets the socket event and reloads the request.
 */
async function sendMoneyRequestPush(technician, { request_id, status, title, body } = {}) {
  const msg = initFirebase();
  if (!msg) return false;
  const token =
    typeof technician === "string"
      ? technician
      : technician?.fcm_token || technician?.fcmToken;
  if (!token || !request_id || !title) return false;
  try {
    await msg.send({
      token,
      notification: { title, body: body || "" },
      data: buildPushData({
        type: "money_request_updated",
        request_id: String(request_id),
        status: String(status || ""),
        title,
        body: body || "",
      }),
      android: {
        priority: "high",
        notification: {
          channelId: TECH_JOB_UPDATES_CHANNEL,
          priority: "default",
          tag: `money_request_${request_id}`,
        },
      },
      apns: {
        headers: { "apns-priority": "10" },
        payload: { aps: { alert: { title, body: body || "" }, sound: "default" } },
      },
    });
    return true;
  } catch (err) {
    console.error("[fcm] money_request_updated send failed:", err.message);
    return false;
  }
}

/**
 * A package the technician sold was paid, or finance confirmed or refused
 * its Fawran transfer. The app reloads the sale when it gets the event.
 */
async function sendPackageSalePush(technician, { sale_id, status, title, body } = {}) {
  const msg = initFirebase();
  if (!msg) return false;
  const token =
    typeof technician === "string"
      ? technician
      : technician?.fcm_token || technician?.fcmToken;
  if (!token || !sale_id || !title) return false;
  try {
    await msg.send({
      token,
      notification: { title, body: body || "" },
      data: buildPushData({
        type: "package_sale_updated",
        sale_id: String(sale_id),
        status: String(status || ""),
        title,
        body: body || "",
      }),
      android: {
        priority: "high",
        notification: {
          channelId: TECH_JOB_UPDATES_CHANNEL,
          priority: "default",
          tag: `package_sale_${sale_id}`,
        },
      },
      apns: {
        headers: { "apns-priority": "10" },
        payload: { aps: { alert: { title, body: body || "" }, sound: "default" } },
      },
    });
    return true;
  } catch (err) {
    console.error("[fcm] package_sale_updated send failed:", err.message);
    return false;
  }
}

module.exports = {
  sendJobAssignedPush,
  sendPackageSalePush,
  sendJobReassignedPush,
  sendJobCancelledPush,
  sendJobUpdatedPush,
  sendMoneyRequestPush,
  sendTechnicianNoticePush,
  jobUpdatedCopy,
  sendPartnerAccrualPush,
  sendCustomerPush,
  sendAdminDispatchPush,
  adminDispatchRecipients,
  customerPushCopyForEvent,
  buildCustomerPushMessage,
  customerPushGroupKey,
  CUSTOMER_CHANNEL_ID,
  initFirebase,
  initCustomerFirebase,
  CUSTOMER_PUSH_EVENTS,
};
