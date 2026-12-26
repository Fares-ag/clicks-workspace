/**
 * The activity history of an insurer's (or dealership's) account.
 *
 *   recordInsurerActivity(req, { action, details, target, insurerId?, actor?, summary? })
 *
 * Call it after anything worth knowing later: a sign-in, a case opened, cars
 * uploaded, a file downloaded, a team change, an alert setting changed. It
 * never throws and never slows a request by more than one insert.
 *
 * Who did it comes from the request: a portal login (req.insurerUser), one
 * of Sanad's staff (req.user from the admin portal), or the system. The
 * account is req.insurer unless insurerId is given.
 *
 * A new kind of action needs no change here: give it a `summary` sentence
 * and an action name that starts with its group ("alerts.changed").
 */
const mongoose = require("mongoose");

const GROUPS = {
  sign_in: "Sign-in",
  security: "Security",
  cases: "Cases",
  cars: "Covered cars",
  garages: "Garages and tow rules",
  downloads: "Downloads",
  team: "Team",
  alerts: "Alerts",
  account: "Account",
  other: "Other",
};

const n = (v) => Number(v) || 0;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** What each action says in the history. `t` is the target, `d` the details. */
const ACTIONS = {
  sign_in: { group: "sign_in", text: () => "Signed in" },
  sign_in_failed: {
    group: "sign_in",
    text: (d) => {
      if (d?.paused) return "Too many wrong tries: the login is paused for 15 minutes";
      if (d?.reason === "code") return "Typed a wrong two-step code";
      if (d?.reason === "paused") return "Tried to sign in while the login was paused";
      if (d?.reason === "off") return "Tried to sign in to a switched-off login";
      return "Typed a wrong password";
    },
  },
  password_reset_requested: { group: "security", text: (_d, t) => `A password reset link was asked for ${t?.name || "a login"}` },
  password_reset: { group: "security", text: () => "Set a new password from a reset link" },
  invitation_accepted: { group: "team", text: () => "Accepted the invitation and chose a password" },
  "two_step.on": { group: "security", text: () => "Turned on two-step sign-in" },
  "two_step.off": { group: "security", text: () => "Turned off two-step sign-in" },
  "two_step.reset": { group: "security", text: (_d, t) => `Reset two-step sign-in for ${t?.name || "a login"}` },
  "two_step.required_on": { group: "security", text: () => "Made two-step sign-in required for every login" },
  "two_step.required_off": { group: "security", text: () => "Made two-step sign-in optional" },
  "case.opened": {
    group: "cases",
    text: (d, t) => `Opened case ${t?.name || ""}${d?.plate ? ` for ${d.plate}` : ""}`.replace(/\s+/g, " ").trim(),
  },
  "case.opened_by_sanad": {
    group: "cases",
    text: (d, t) => `Sanad's office opened case ${t?.name || ""}${d?.plate ? ` for ${d.plate}` : ""}`.replace(/\s+/g, " ").trim(),
  },
  "cars.added": { group: "cars", text: (_d, t) => `Added the car ${t?.name || ""}`.trim() },
  "cars.changed": { group: "cars", text: (_d, t) => `Changed the car ${t?.name || ""}`.trim() },
  "cars.imported": {
    group: "cars",
    text: (d) =>
      `Uploaded a list of cars: ${n(d?.added)} added, ${n(d?.updated)} changed, ${n(d?.rejected)} not taken`,
  },
  "cars.cancelled": { group: "cars", text: (_d, t) => `Took the car ${t?.name || ""} off cover`.replace(/\s+/g, " ") },
  "cars.restored": { group: "cars", text: (_d, t) => `Put the car ${t?.name || ""} back on cover`.replace(/\s+/g, " ") },
  "export.cars": { group: "downloads", text: (d) => `Downloaded the covered cars (${plural(n(d?.rows), "row", "rows")})` },
  "export.cars_template": { group: "downloads", text: () => "Downloaded the empty list of cars" },
  "export.report": { group: "downloads", text: (d) => `Downloaded the cases from ${d?.from || "?"} to ${d?.to || "?"}` },
  "export.statement": { group: "downloads", text: (d) => `Downloaded the statement for ${d?.month || "a month"}` },
  "export.activity": { group: "downloads", text: () => "Downloaded the activity history" },
  "team.invited": { group: "team", text: (d, t) => `Invited ${t?.name || "someone"} as ${d?.role_label || "a team member"}` },
  "team.added": { group: "team", text: (d, t) => `Added ${t?.name || "someone"} as ${d?.role_label || "a team member"}` },
  "team.invitation_resent": { group: "team", text: (_d, t) => `Sent the invitation to ${t?.name || "someone"} again` },
  "team.role_changed": {
    group: "team",
    text: (d, t) => `Changed ${t?.name || "a login"}'s role from ${d?.from_label || d?.from} to ${d?.to_label || d?.to}`,
  },
  "team.switched_off": { group: "team", text: (_d, t) => `Switched off ${t?.name || "a login"}'s login` },
  "team.switched_on": { group: "team", text: (_d, t) => `Switched on ${t?.name || "a login"}'s login` },
  "team.renamed": { group: "team", text: (d) => `Renamed ${d?.from || "a login"} to ${d?.to || ""}`.trim() },
  "team.password_set_by_sanad": { group: "team", text: (_d, t) => `Sanad set a new password for ${t?.name || "a login"}` },
  "alerts.changed": { group: "alerts", text: () => "Changed the alert settings" },
  "account.created": { group: "account", text: () => "Sanad opened the account" },
  "account.changed": {
    group: "account",
    text: (d) => `Sanad changed the account's terms${d?.fields?.length ? `: ${d.fields.join(", ")}` : ""}`,
  },
  // The monthly report (services/insurerMonthlyReport.js).
  "account.report_settings": {
    group: "account",
    text: (d) =>
      d?.enabled
        ? "Changed the monthly report settings: sent by email each month"
        : "Changed the monthly report settings: not sent by email",
  },
  "account.report_logo": {
    group: "account",
    text: (d) => (d?.removed ? "Removed the logo from the monthly report" : "Uploaded a logo for the monthly report"),
  },
  "export.monthly_cases": { group: "downloads", text: (d) => `Downloaded the cases of the monthly report for ${d?.month || "a month"}` },
};

function groupOf(action) {
  if (ACTIONS[action]) return ACTIONS[action].group;
  const head = String(action || "").split(".")[0];
  return GROUPS[head] ? head : "other";
}

function summaryOf(action, details, target) {
  try {
    const known = ACTIONS[action];
    if (known) return String(known.text(details || {}, target || {})).slice(0, 400);
  } catch {
    // fall through
  }
  return String(action || "").replace(/[._]/g, " ");
}

function ipOf(req) {
  const forwarded = req?.headers?.["x-forwarded-for"];
  if (forwarded) return String(forwarded).split(",")[0].trim().slice(0, 64);
  return String(req?.ip || "").slice(0, 64);
}

async function sanadStaffName(id) {
  try {
    if (!mongoose.isValidObjectId(id)) return "Sanad staff";
    const Admin = require("../models/Admin");
    const admin = await Admin.findById(id).select("firstName lastName email").lean();
    if (!admin) return "Sanad staff";
    return `${admin.firstName || ""} ${admin.lastName || ""}`.trim() || admin.email || "Sanad staff";
  } catch {
    return "Sanad staff";
  }
}

async function actorOf(req) {
  if (req?.insurerUser) {
    return { kind: "insurer_user", id: String(req.insurerUser._id), name: req.insurerUser.name || "" };
  }
  if (req?.user && req.user.role !== "insurer" && (req.user.id || req.user._id)) {
    const id = String(req.user.id || req.user._id);
    return { kind: "sanad_staff", id, name: await sanadStaffName(id) };
  }
  return { kind: "system", id: "", name: "System" };
}

const cleanTarget = (t) =>
  t ? { kind: String(t.kind || "").slice(0, 40), id: String(t.id || "").slice(0, 60), name: String(t.name || "").slice(0, 200) } : undefined;

/**
 * Adds one row to the account's history. Never throws: a history that cannot
 * be written must not stop the work it describes.
 * @returns {Promise<object|null>} the row, or null when it was not written
 */
async function recordInsurerActivity(req, { action, details = null, target = null, insurerId, actor, summary } = {}) {
  try {
    const InsurerAuditLog = require("../models/InsurerAuditLog");
    const insurer_id = insurerId || req?.insurer?._id;
    if (!insurer_id || !action) return null;
    const who = actor || (await actorOf(req));
    const t = cleanTarget(target);
    return await InsurerAuditLog.create({
      insurer_id,
      actor: { kind: who.kind || "system", id: String(who.id || ""), name: String(who.name || "").slice(0, 200) },
      action: String(action).slice(0, 80),
      group: groupOf(action),
      summary: String(summary || summaryOf(action, details, t)).slice(0, 400),
      details,
      ...(t ? { target: t } : {}),
      ip: ipOf(req),
      userAgent: String(req?.headers?.["user-agent"] || "").slice(0, 300),
      createdAt: new Date(),
    });
  } catch (err) {
    console.error("InsurerAuditLog record failed:", err && err.message);
    return null;
  }
}

/** "Chrome on Windows" from a browser's user agent. */
function deviceOf(ua) {
  const text = String(ua || "");
  if (!text) return "";
  const browser = /Edg\//.test(text)
    ? "Edge"
    : /OPR\//.test(text)
      ? "Opera"
      : /Chrome\//.test(text)
        ? "Chrome"
        : /Firefox\//.test(text)
          ? "Firefox"
          : /Safari\//.test(text)
            ? "Safari"
            : "";
  const system = /iPhone|iPad/.test(text)
    ? "iPhone or iPad"
    : /Android/.test(text)
      ? "Android"
      : /Windows/.test(text)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(text)
          ? "Mac"
          : /Linux/.test(text)
            ? "Linux"
            : "";
  if (browser && system) return `${browser} on ${system}`;
  return browser || system || "Another app";
}

/**
 * A row as it is shown. The insurer sees "Sanad RSA" for our staff, never
 * their names or addresses; Sanad sees everything.
 */
function shownRow(row, { audience = "insurer" } = {}) {
  const sanad = row.actor?.kind === "sanad_staff";
  const forInsurer = audience === "insurer";
  return {
    id: String(row._id),
    at: row.createdAt,
    action: row.action,
    group: row.group || groupOf(row.action),
    group_label: GROUPS[row.group || groupOf(row.action)] || GROUPS.other,
    text: row.summary || summaryOf(row.action, row.details, row.target),
    who: {
      kind: row.actor?.kind || "system",
      id: sanad && forInsurer ? "sanad" : row.actor?.id || "",
      name: sanad && forInsurer ? "Sanad RSA" : row.actor?.name || (row.actor?.kind === "system" ? "System" : ""),
    },
    target: row.target?.name ? { kind: row.target.kind, name: row.target.name } : null,
    ip: sanad && forInsurer ? "" : row.ip || "",
    device: sanad && forInsurer ? "" : deviceOf(row.userAgent),
  };
}

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function badRequest(code, message) {
  const err = new Error(message);
  err.status = 400;
  err.code = code;
  return err;
}

/** The query of a history list: person, kind (a group), from, to, q. */
function activityFilter(insurerId, query = {}, { timezone = "Asia/Qatar", audience = "insurer" } = {}) {
  const cases = require("./insurerCases");
  const filter = { insurer_id: insurerId };
  const person = String(query.person || "").trim().slice(0, 40);
  if (person === "sanad") filter["actor.kind"] = "sanad_staff";
  else if (person === "system") filter["actor.kind"] = "system";
  else if (person) {
    if (!mongoose.isValidObjectId(person)) throw badRequest("BAD_PERSON", "No such person");
    // A person's own rows, and the rows about them (a failed sign-in has no actor).
    filter.$and = [{ $or: [{ "actor.id": person }, { "target.id": person }] }];
  }
  const kind = String(query.kind || "").trim();
  if (kind) {
    if (!GROUPS[kind]) throw badRequest("BAD_KIND", "No such kind of activity");
    filter.group = kind;
  }
  const from = query.from ? cases.dayBounds(timezone, String(query.from).slice(0, 10)) : null;
  const to = query.to ? cases.dayBounds(timezone, String(query.to).slice(0, 10)) : null;
  if ((query.from && !from) || (query.to && !to)) throw badRequest("BAD_DATE", "Dates are written as 2026-12-31");
  if (from && to && to[1] < from[0]) throw badRequest("BAD_DATE", "The last day is before the first day");
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from[0];
    if (to) filter.createdAt.$lte = to[1];
  }
  const q = String(query.q || "").trim().slice(0, 80);
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    const or = [{ summary: rx }, { "target.name": rx }];
    or.push(audience === "insurer" ? { "actor.name": rx, "actor.kind": { $ne: "sanad_staff" } } : { "actor.name": rx });
    filter.$and = [...(filter.$and || []), { $or: or }];
  }
  return filter;
}

/** One page of the history, newest first, with the people to filter by. */
async function listActivity(insurerId, query = {}, { timezone, audience = "insurer" } = {}) {
  const InsurerAuditLog = require("../models/InsurerAuditLog");
  const InsurerUser = require("../models/InsurerUser");
  const filter = activityFilter(insurerId, query, { timezone, audience });
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit)) || 50));
  const [rows, total, logins] = await Promise.all([
    InsurerAuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    InsurerAuditLog.countDocuments(filter),
    InsurerUser.find({ insurer_id: insurerId }).select("name").sort({ name: 1 }).lean(),
  ]);
  return {
    rows: rows.map((r) => shownRow(r, { audience })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    people: [
      ...logins.map((u) => ({ id: String(u._id), name: u.name })),
      { id: "sanad", name: "Sanad RSA" },
      { id: "system", name: "System" },
    ],
    kinds: Object.entries(GROUPS).map(([key, label]) => ({ key, label })),
  };
}

/** Every row the filters give (up to 20,000), for a download. */
async function activityForExport(insurerId, query = {}, { timezone, audience = "insurer" } = {}) {
  const InsurerAuditLog = require("../models/InsurerAuditLog");
  const filter = activityFilter(insurerId, query, { timezone, audience });
  const rows = await InsurerAuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).limit(20000).lean();
  return rows.map((r) => shownRow(r, { audience }));
}

module.exports = {
  recordInsurerActivity,
  listActivity,
  activityForExport,
  activityFilter,
  shownRow,
  deviceOf,
  groupOf,
  summaryOf,
  GROUPS,
  ACTIONS,
};
