/**
 * Head office (Super Admin only): prices side by side, marketing,
 * announcements, the group budget and the daily summary. The work is in
 * services/superExtras.js.
 */
const extras = require("../services/superExtras");
const { Admin } = require("../../../clicks-shared/models");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { clearInsightsCache } = require("./superInsightsController");

const guard = (message, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message });
  }
};

async function who(req) {
  const self = await Admin.findById(req.user.id).select("firstName lastName").lean();
  return { id: req.user.id, name: self ? `${self.firstName || ""} ${self.lastName || ""}`.trim() : "" };
}

const prices = guard("Failed to load the prices", async (req, res) => res.json(await extras.pricesAnswer(req.query || {})));
const marketing = guard("Failed to load marketing", async (req, res) => res.json(await extras.marketingAnswer(req.query || {})));

// GET /api/announcements: what the caller's country should see now (any staff).
const current = guard("Failed to load announcements", async (req, res) => {
  res.json({ announcements: await extras.currentAnnouncements(req.country?.code || "QA") });
});

const listAnnouncements = guard("Failed to load announcements", async (req, res) => res.json(await extras.listAnnouncements()));

const createAnnouncement = guard("The announcement was not sent", async (req, res) => {
  const made = await extras.createAnnouncement(req.body || {}, await who(req));
  if (made.error) return res.status(400).json({ message: made.error });
  await recordAudit({
    req,
    action: "announcement.create",
    entityType: "Announcement",
    entityId: made.id,
    changes: { name: made.title, countries: made.countries },
  });
  return res.status(201).json(made);
});

const endAnnouncement = guard("The announcement was not taken down", async (req, res) => {
  const gone = await extras.endAnnouncement(req.params.id);
  if (gone.error) return res.status(gone.status || 400).json({ message: gone.error });
  await recordAudit({ req, action: "announcement.end", entityType: "Announcement", entityId: gone.id, changes: { name: gone.title } });
  return res.json(gone);
});

const settings = guard("Failed to load the settings", async (req, res) => res.json(await extras.settings()));

const setBudget = guard("The budget was not saved", async (req, res) => {
  const out = await extras.setBudget(req.body || {}, await who(req));
  if (out.error) return res.status(400).json({ message: out.error });
  clearInsightsCache();
  await recordAudit({ req, action: "group.budget.update", entityType: "HeadOfficeSetting", entityId: req.user.id, changes: out.budget });
  return res.json(out);
});

const setDigest = guard("The daily summary was not saved", async (req, res) => {
  const out = await extras.setDigest(req.body || {}, await who(req));
  if (out.error) return res.status(400).json({ message: out.error });
  await recordAudit({
    req,
    action: "group.digest.update",
    entityType: "HeadOfficeSetting",
    entityId: req.user.id,
    changes: { status: out.digest.enabled ? "on" : "off", asked: out.digest.to.length },
  });
  return res.json(out);
});

// POST /api/super/settings/digest/send-now: sends it once, to check it arrives.
const sendDigestNow = guard("The summary was not sent", async (req, res) => {
  const to = (await extras.settings()).digest.to;
  const out = await extras.sendDigest(to);
  if (out.error) return res.status(400).json({ message: out.error });
  return res.json(out);
});

module.exports = {
  prices,
  marketing,
  current,
  listAnnouncements,
  createAnnouncement,
  endAnnouncement,
  settings,
  setBudget,
  setDigest,
  sendDigestNow,
};
