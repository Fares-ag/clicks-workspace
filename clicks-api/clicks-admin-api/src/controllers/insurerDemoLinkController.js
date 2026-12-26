/**
 * Private links to the insurance portal's demo (models/InsurerDemoLink.js).
 *
 * Admin side (full admins, routes/insurers.js):
 *   GET  /api/insurers/demo-links                 the list, never a token
 *   POST /api/insurers/demo-links { label, days } a new link, shown once: { link, demoLink }
 *   POST /api/insurers/demo-links/:linkId/revoke  ends a link now
 *
 * Public (routes/insurerPortal.js, under the sign-in rate limit):
 *   POST /api/insurer/demo/open { token }  -> { valid: true } or { valid: false }
 *
 * The link is <INSURANCE_PORTAL_URL>/demo#<token>. The token sits after "#",
 * so browsers never send it to a server or in a Referer header. The demo runs
 * in the browser on made-up data: opening it issues no sign-in and returns
 * nothing else.
 */
const crypto = require("crypto");
const { InsurerDemoLink, Admin } = require("../../../clicks-shared/models");
const { str, num, objectId } = require("../../../clicks-shared/utils/coerce");
const { recordAudit } = require("../utils/auditLog");
const { handler, refuse } = require("./insurerPortalController");

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;

const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");
const portalUrl = () => String(process.env.INSURANCE_PORTAL_URL || "https://insurance.clicks.qa").replace(/\/+$/, "");

function statusOf(row, now = new Date()) {
  if (row.revokedAt) return "revoked";
  if (row.expiresAt && row.expiresAt <= now) return "ended";
  return "live";
}

function shown(row, names = {}) {
  return {
    id: String(row._id),
    label: row.label,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt || null,
    opens: row.opens || 0,
    lastOpenedAt: row.lastOpenedAt || null,
    createdBy: row.createdBy ? names[String(row.createdBy)] || "" : "",
    status: statusOf(row),
  };
}

async function adminNames(rows) {
  const ids = [...new Set(rows.map((r) => r.createdBy && String(r.createdBy)).filter(Boolean))];
  if (!ids.length) return {};
  const admins = await Admin.find({ _id: { $in: ids } }).select("firstName lastName email").lean();
  const names = {};
  for (const a of admins) names[String(a._id)] = [a.firstName, a.lastName].filter(Boolean).join(" ") || a.email || "";
  return names;
}

const listLinks = handler(async (_req, res) => {
  const rows = await InsurerDemoLink.find({}).sort({ createdAt: -1 }).limit(200).lean();
  const names = await adminNames(rows);
  res.json({ links: rows.map((r) => shown(r, names)) });
});

const createLink = handler(async (req, res) => {
  const label = str(req.body?.label, { maxLength: 500 }).trim();
  if (!label) throw refuse(400, "LABEL_REQUIRED", "Say who the link is for");
  if (label.length > 120) throw refuse(400, "LABEL_TOO_LONG", "Keep the name to 120 characters");
  const rawDays = req.body?.days;
  const days = rawDays === undefined || rawDays === null || rawDays === "" ? DEFAULT_DAYS : num(rawDays, { min: 1, max: MAX_DAYS, integer: true });
  if (days === null) throw refuse(400, "BAD_DAYS", `Choose 1 to ${MAX_DAYS} days`);

  const token = crypto.randomBytes(32).toString("base64url");
  const row = await InsurerDemoLink.create({
    label,
    tokenHash: hashToken(token),
    createdBy: objectId(req.user?.id) || null,
    expiresAt: new Date(Date.now() + days * DAY_MS),
  });
  await recordAudit({ req, action: "insurer_demo_link.created", entityType: "InsurerDemoLink", entityId: row._id, changes: { label, days } });
  const names = await adminNames([row]);
  res.status(201).json({ link: `${portalUrl()}/demo#${token}`, demoLink: shown(row.toObject(), names) });
});

const revokeLink = handler(async (req, res) => {
  const id = objectId(req.params.linkId);
  if (!id) throw refuse(404, "NOT_FOUND", "That demo link was not found");
  const row = await InsurerDemoLink.findById(id);
  if (!row) throw refuse(404, "NOT_FOUND", "That demo link was not found");
  if (!row.revokedAt) {
    row.revokedAt = new Date();
    await row.save();
    await recordAudit({ req, action: "insurer_demo_link.revoked", entityType: "InsurerDemoLink", entityId: row._id, changes: { label: row.label } });
  }
  const names = await adminNames([row]);
  res.json({ demoLink: shown(row.toObject(), names) });
});

/**
 * Public: may this link open the demo? One database call whatever the answer
 * (the hash of any text, looked up with the link's live conditions), so an
 * unknown, ended or revoked link answers the same way and in the same time.
 */
const openDemo = async (req, res) => {
  try {
    const token = str(req.body?.token, { maxLength: 200 }).trim();
    const now = new Date();
    const row = await InsurerDemoLink.findOneAndUpdate(
      { tokenHash: hashToken(token), revokedAt: null, expiresAt: { $gt: now } },
      { $inc: { opens: 1 }, $set: { lastOpenedAt: now } },
      { new: false, projection: { _id: 1 } }
    ).lean();
    res.set("Cache-Control", "no-store");
    res.json({ valid: Boolean(row) });
  } catch (err) {
    console.error("Insurer demo link error:", err);
    res.set("Cache-Control", "no-store");
    res.json({ valid: false });
  }
};

module.exports = { listLinks, createLink, revokeLink, openDemo, hashToken };
