/**
 * Pushes head office's alerts to QTree HQ, the head office phone app.
 *
 * Every two minutes one server instance (a Mongo lease, as the other
 * sweepers do) works out the alerts of every country with the same function
 * as the website's Alerts page (superFinance.alertsAnswer), and:
 *
 *   urgent    pushed at once to every phone that wants urgent alerts. The same
 *             alert (country + kind) is not pushed again until it has cleared
 *             and come back, or an hour has passed.
 *   warning   new ones are gathered and pushed as one notice, at most once
 *             every 30 minutes ("2 things to look at"). A warning is told
 *             once; it is told again only after it has cleared and come back.
 *   note      never pushed.
 *
 * Once a day it also pushes the morning summary (yesterday's jobs and
 * revenue, and how many things need head office), built from the daily
 * summary email's numbers. It does not need the mail account.
 *
 * Quiet hours are each phone's own, by Qatar's clock: during them only an
 * urgent alert goes through, and only if the phone asked for that.
 *
 * What has been pushed is kept in Mongo (HqPushState), so a restart or a
 * second instance does not push it again. A push carries the country, the
 * alert's title and its detail, which are counts and sums only: never a
 * customer's name, phone number or address.
 *
 * Does nothing while no phone is registered, or while the server has no
 * Firebase account (FIREBASE_SERVICE_ACCOUNT_JSON).
 */
const { HeadOfficeSetting, HqDevice, HqPushState } = require("../../../clicks-shared/models");
const { acquireLease } = require("../../../clicks-shared/services/opsLease");

const WATCH_EVERY_MS = 2 * 60 * 1000;
/** Held a little under the interval, so the next tick of any instance can take it. */
const LEASE_MS = 100 * 1000;
const URGENT_REPEAT_MS = 60 * 60 * 1000;
const WARNINGS_EVERY_MS = 30 * 60 * 1000;
/** How long a row of sent-state is kept after it was last seen. */
const KEEP_MS = 3 * 24 * 3600 * 1000;
const SUMMARY_HOUR = 8;
/** The morning summary is not sent late: a server started in the evening skips the day. */
const SUMMARY_WINDOW_HOURS = 3;
const QATAR_OFFSET_MS = 3 * 3600 * 1000;
const INVALID_TOKEN = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

function messaging() {
  return require("./partnerFcmService").initFirebase();
}

/**
 * Sends one message to many phones through Firebase. Answers
 * `{ sent, failed, invalid }`, `invalid` being the tokens Firebase no longer
 * knows. Throws only when Firebase could not be reached at all.
 */
async function fcmSend(tokens, message) {
  const fcm = messaging();
  if (!fcm) return { sent: 0, failed: tokens.length, invalid: [], error: "Push is not set up" };
  let sent = 0;
  let failed = 0;
  const invalid = [];
  for (let i = 0; i < tokens.length; i += 500) {
    const chunk = tokens.slice(i, i + 500);
    const res = await fcm.sendEachForMulticast({ tokens: chunk, ...message });
    sent += res.successCount;
    failed += res.failureCount;
    res.responses.forEach((r, n) => {
      if (!r.success && INVALID_TOKEN.has(r.error?.code)) invalid.push(chunk[n]);
    });
  }
  return { sent, failed, invalid };
}

/** The Firebase message: urgent rings on the "hq_urgent" channel, the rest on "hq_updates". */
function fcmMessage({ title, body, data, urgent }) {
  const strings = {};
  for (const [k, v] of Object.entries(data || {})) strings[k] = v == null ? "" : String(v);
  return {
    notification: { title: String(title).slice(0, 120), body: String(body || "").slice(0, 240) },
    data: strings,
    android: {
      priority: urgent ? "high" : "normal",
      notification: { channelId: urgent ? "hq_urgent" : "hq_updates", sound: "default" },
    },
    apns: {
      headers: { "apns-priority": urgent ? "10" : "5" },
      payload: { aps: { sound: "default", ...(urgent ? { "interruption-level": "time-sensitive" } : {}) } },
    },
  };
}

/** Pushes to the given phones and takes off the ones Firebase says are gone. */
async function pushTo(devices, message, send) {
  if (!devices.length) return { sent: 0, removed: 0 };
  let result;
  try {
    result = (await send(devices.map((d) => d.token), message)) || {};
  } catch (err) {
    // Firebase could not be reached: nothing is marked sent, the next look tries again.
    return { sent: 0, removed: 0, error: String(err?.message || err).slice(0, 200) };
  }
  let removed = 0;
  if (result.invalid?.length) {
    removed = (await HqDevice.deleteMany({ token: { $in: result.invalid } })).deletedCount || 0;
  }
  return { sent: result.sent || 0, removed, error: result.error };
}

// ---------------------------------------------------------------------------
// Who wants what, and when
// ---------------------------------------------------------------------------

const qatarClock = (now) => new Date(now.getTime() + QATAR_OFFSET_MS).toISOString().slice(11, 16);

/** Whether `now` falls in the phone's quiet hours (Qatar time). Equal times: none. */
function inQuietHours(prefs = {}, now = new Date()) {
  const from = prefs.quietFrom || "23:00";
  const to = prefs.quietTo || "07:00";
  if (from === to) return false;
  const t = qatarClock(now);
  return from < to ? t >= from && t < to : t >= from || t < to;
}

/** Whether a phone gets a push of this kind now: "urgent", "warning" or "summary". */
function wants(device, what, now = new Date()) {
  const prefs = device.prefs || {};
  const quiet = inQuietHours(prefs, now);
  if (what === "urgent") return prefs.urgent !== false && (!quiet || prefs.urgentInQuiet !== false);
  if (what === "warning") return prefs.warnings !== false && !quiet;
  if (what === "summary") return prefs.summary !== false && !quiet;
  return false;
}

// ---------------------------------------------------------------------------
// The alerts
// ---------------------------------------------------------------------------

const keyOf = (prefix, alert) => `${prefix}|${alert.country}|${alert.kind}`;
const line = (alert) => `${alert.country_name}: ${alert.title}`;

async function statesFor(prefix) {
  const rows = await HqPushState.find({ _id: { $regex: `^${prefix}\\|` } }).lean();
  return new Map(rows.map((r) => [r._id, r]));
}

const setState = (id, fields, now) =>
  HqPushState.updateOne({ _id: id }, { $set: { ...fields, expiresAt: new Date(now.getTime() + KEEP_MS) } }, { upsert: true });

async function pushUrgent(alerts, devices, now, send) {
  const states = await statesFor("urgent");
  const pushed = [];
  const seen = new Set();
  for (const alert of alerts) {
    const id = keyOf("urgent", alert);
    seen.add(id);
    const state = states.get(id);
    const due = !state || !state.present || !state.pushedAt || now - new Date(state.pushedAt) >= URGENT_REPEAT_MS;
    if (!due) {
      await setState(id, { present: true }, now);
      continue;
    }
    const to = devices.filter((d) => wants(d, "urgent", now));
    // Nobody can be told now (all quiet): it stays due for the next look.
    if (!to.length) continue;
    const message = fcmMessage({
      title: line(alert),
      body: alert.detail,
      data: { type: "alert", kind: alert.kind, country: alert.country, severity: "urgent" },
      urgent: true,
    });
    const result = await pushTo(to, message, send);
    if (result.error) continue;
    await setState(id, { present: true, pushedAt: now }, now);
    pushed.push({ key: `${alert.country}|${alert.kind}`, to: to.length, sent: result.sent });
  }
  // Gone now: when it comes back it is new again.
  for (const [id, state] of states) {
    if (!seen.has(id) && state.present) await setState(id, { present: false }, now);
  }
  return pushed;
}

async function pushWarnings(alerts, devices, now, send) {
  const states = await statesFor("warning");
  const seen = new Set();
  const waiting = [];
  for (const alert of alerts) {
    const id = keyOf("warning", alert);
    seen.add(id);
    const state = states.get(id);
    if (!state || !state.present) {
      await setState(id, { present: true, notified: false }, now);
      waiting.push({ id, alert });
    } else {
      await setState(id, { present: true }, now);
      if (!state.notified) waiting.push({ id, alert });
    }
  }
  for (const [id, state] of states) {
    if (!seen.has(id) && state.present) await setState(id, { present: false, notified: false }, now);
  }
  if (!waiting.length) return null;
  const batch = await HqPushState.findById("warnings").lean();
  if (batch?.pushedAt && now - new Date(batch.pushedAt) < WARNINGS_EVERY_MS) return null;
  const to = devices.filter((d) => wants(d, "warning", now));
  if (!to.length) return null;
  const countries = [...new Set(waiting.map((w) => w.alert.country))];
  const message = fcmMessage({
    title: waiting.length === 1 ? "1 thing to look at" : `${waiting.length} things to look at`,
    body: waiting.map((w) => line(w.alert)).join(" · "),
    data: { type: "alert", kind: waiting.length === 1 ? waiting[0].alert.kind : "warnings", country: countries.length === 1 ? countries[0] : "", severity: "warning" },
    urgent: false,
  });
  const result = await pushTo(to, message, send);
  if (result.error) return null;
  await HqPushState.updateMany({ _id: { $in: waiting.map((w) => w.id) } }, { $set: { notified: true } });
  await setState("warnings", { pushedAt: now }, now);
  return { keys: waiting.map((w) => `${w.alert.country}|${w.alert.kind}`), to: to.length, sent: result.sent };
}

/**
 * One look at the alerts. `send` and `alerts` can be handed in (tests);
 * otherwise Firebase and the live alerts are used.
 */
async function watchAlerts({ now = new Date(), send = null, alerts = null } = {}) {
  if (!send && !messaging()) return { skipped: "push is not set up" };
  if (!(await HqDevice.exists({}))) return { skipped: "no phones" };
  const lease = await acquireLease("hq-alert-watcher", LEASE_MS, { now });
  if (!lease) return { skipped: "another instance looked" };
  const list = alerts || (await require("./superFinance").alertsAnswer({})).alerts;
  const devices = await HqDevice.find({}).select("token prefs").lean();
  const urgent = await pushUrgent(list.filter((a) => a.severity === "urgent"), devices, now, send || fcmSend);
  const warnings = await pushWarnings(list.filter((a) => a.severity === "warning"), devices, now, send || fcmSend);
  return { urgent, warnings };
}

// ---------------------------------------------------------------------------
// The morning summary
// ---------------------------------------------------------------------------

/** The hour it goes out: the daily summary email's hour when that is on, else 08:00. */
async function summaryHour() {
  const row = await HeadOfficeSetting.findOne({ key: "group" }).select("digest").lean();
  const hour = row?.digest?.hour;
  return row?.digest?.enabled && Number.isInteger(hour) ? hour : SUMMARY_HOUR;
}

function summaryText(d) {
  const jobs = d.total?.jobs || 0;
  const usd = `$${Math.round(d.total?.revenue_usd || 0).toLocaleString("en")}`;
  const needs = (d.alerts?.urgent || 0) + (d.alerts?.warning || 0);
  const tail = needs === 0 ? "nothing needs you" : needs === 1 ? "1 thing needs you" : `${needs} things need you`;
  return `Yesterday: ${jobs === 1 ? "1 job" : `${jobs.toLocaleString("en")} jobs`}, ${usd} · ${tail}`;
}

/**
 * Pushes the morning summary if it is due and nobody has yet. The Qatar day
 * is claimed in one insert, so with several instances it goes out once.
 */
async function sendMorningSummaryIfDue({ now = new Date(), send = null, digest = null } = {}) {
  if (!send && !messaging()) return { due: false };
  const local = new Date(now.getTime() + QATAR_OFFSET_MS);
  const hour = await summaryHour();
  const h = local.getUTCHours();
  if (h < hour || h >= hour + SUMMARY_WINDOW_HOURS) return { due: false };
  const devices = await HqDevice.find({ "prefs.summary": { $ne: false } }).select("token prefs").lean();
  if (!devices.length) return { due: false };
  const day = local.toISOString().slice(0, 10);
  try {
    await HqPushState.create({ _id: `summary|${day}`, pushedAt: now, expiresAt: new Date(now.getTime() + KEEP_MS) });
  } catch (err) {
    if (err?.code === 11000) return { due: false };
    throw err;
  }
  const d = digest || (await require("./superFinance").digest());
  const to = devices.filter((dev) => wants(dev, "summary", now));
  const message = fcmMessage({ title: "Morning summary", body: summaryText(d), data: { type: "summary", day: d.day || "" }, urgent: false });
  const result = await pushTo(to, message, send || fcmSend);
  return { due: true, day, to: to.length, sent: result.sent, body: message.notification.body, error: result.error };
}

// ---------------------------------------------------------------------------
// The timer
// ---------------------------------------------------------------------------

function startHqAlertWatcher() {
  const tick = async () => {
    try {
      const out = await watchAlerts();
      const told = (out.urgent?.length || 0) + (out.warnings ? 1 : 0);
      if (told) console.log(`[qtree-hq] pushed ${out.urgent.length} urgent, ${out.warnings ? out.warnings.keys.length : 0} warnings`);
    } catch (err) {
      console.error("[qtree-hq] alert push failed:", err.message);
    }
    try {
      const out = await sendMorningSummaryIfDue();
      if (out.due) console.log(`[qtree-hq] morning summary pushed to ${out.to} phones`);
    } catch (err) {
      console.error("[qtree-hq] morning summary failed:", err.message);
    }
  };
  const handle = setInterval(tick, WATCH_EVERY_MS);
  // Never keeps the process alive on its own.
  if (typeof handle.unref === "function") handle.unref();
  return handle;
}

module.exports = {
  startHqAlertWatcher,
  watchAlerts,
  sendMorningSummaryIfDue,
  inQuietHours,
  wants,
  fcmMessage,
  fcmSend,
  summaryText,
  WATCH_EVERY_MS,
  URGENT_REPEAT_MS,
  WARNINGS_EVERY_MS,
};
