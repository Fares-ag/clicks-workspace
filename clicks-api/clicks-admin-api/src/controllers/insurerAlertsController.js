/**
 * The insurance portal's alerts (14 Dec 2026): the bell's list, marking
 * alerts read, each login's own choices, and the account's defaults (owner).
 * The rules are in clicks-shared/services/insurerAlerts.js.
 */
const { InsurerUser, Insurer } = require("../../../clicks-shared/models");
const alerts = require("../../../clicks-shared/services/insurerAlerts");
const { can } = require("../../../clicks-shared/services/insurerRights");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const { handler, refuse } = require("./insurerPortalController");

function settingsOf(user, insurer) {
  return {
    events: alerts.eventList(insurer && insurer.kind),
    channels: alerts.CHANNELS,
    prefs: alerts.effectivePrefs(user, insurer),
    defaults: alerts.accountDefaults(insurer),
    custom: Boolean(user.alertPrefs && Object.keys(user.alertPrefs).length),
    can_edit_defaults: can(user.role, "alerts.account"),
    email_on: require("../../../clicks-shared/services/mailer").isMailConfigured(),
    has_email: Boolean(user.email),
    has_phone: String(user.phone || "").replace(/\D/g, "").length >= 7,
  };
}

/** GET /alerts?page=&limit=&unread=1 */
const list = handler(async (req, res) => {
  const out = await alerts.listAlerts(req.insurerUser, req.insurer, {
    page: req.query.page,
    limit: req.query.limit,
    unreadOnly: req.query.unread === "1" || req.query.unread === "true",
  });
  res.json(out);
});

/** POST /alerts/read { ids: [...] } or { all: true } */
const read = handler(async (req, res) => {
  const b = req.body || {};
  if (b.all !== true && !Array.isArray(b.ids)) throw refuse(400, "MISSING", "Say which alerts to mark as read");
  const marked = await alerts.markRead(req.insurerUser, req.insurer, { ids: b.ids, all: b.all === true });
  const { unread } = await alerts.listAlerts(req.insurerUser, req.insurer, { limit: 1 });
  res.json({ marked, unread });
});

/** GET /alerts/settings : this login's own choices. */
const getSettings = handler(async (req, res) => {
  res.json(settingsOf(req.insurerUser, req.insurer));
});

/** PUT /alerts/settings { prefs: { event: { portal, email, text } } } or { reset: true } */
const saveSettings = handler(async (req, res) => {
  const b = req.body || {};
  const user = req.insurerUser;
  let saved = null;
  if (b.reset !== true) {
    if (!b.prefs || typeof b.prefs !== "object") throw refuse(400, "MISSING", "Send the alert choices to save");
    // The whole table is kept: a login's choices stay as they were set.
    saved = alerts.effectivePrefs({ alertPrefs: alerts.cleanPrefs(b.prefs) }, req.insurer);
  }
  await InsurerUser.updateOne({ _id: user._id }, { $set: { alertPrefs: saved } });
  user.alertPrefs = saved;
  await recordInsurerActivity(req, {
    action: "alerts.settings_changed",
    details: { reset: saved === null },
    target: { kind: "login", id: String(user._id), name: user.name },
  });
  res.json(settingsOf(user, req.insurer));
});

/** GET /alerts/account-defaults (account owner) */
const getDefaults = handler(async (req, res) => {
  res.json({ events: alerts.eventList(req.insurer && req.insurer.kind), channels: alerts.CHANNELS, defaults: alerts.accountDefaults(req.insurer) });
});

/** PUT /alerts/account-defaults { defaults: { event: { portal, email, text } } } (account owner) */
const saveDefaults = handler(async (req, res) => {
  const b = req.body || {};
  if (!b.defaults || typeof b.defaults !== "object") throw refuse(400, "MISSING", "Send the account's alert defaults to save");
  const defaults = alerts.effectivePrefs({ alertPrefs: alerts.cleanPrefs(b.defaults) }, { alertDefaults: null });
  await Insurer.updateOne({ _id: req.insurer._id }, { $set: { alertDefaults: defaults } });
  req.insurer.alertDefaults = defaults;
  await recordInsurerActivity(req, {
    action: "alerts.defaults_changed",
    target: { kind: "account", id: String(req.insurer._id), name: req.insurer.name },
  });
  res.json({ events: alerts.eventList(req.insurer && req.insurer.kind), channels: alerts.CHANNELS, defaults: alerts.accountDefaults(req.insurer) });
});

module.exports = { list, read, getSettings, saveSettings, getDefaults, saveDefaults };
