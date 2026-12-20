/**
 * Head office (Super Admin only): staff logins of all three kinds (admin
 * site, finance, HR), the countries each works in and the role in each.
 * The work is in services/superStaff.js; this answers and writes the audit
 * log, one row per affected country.
 *
 *   GET  /api/super/people?kind=&country=&q=
 *   POST /api/super/people
 *   PUT  /api/super/people/:kind/:id/access
 *   POST /api/super/people/:kind/:id/active
 *   POST /api/super/people/:kind/:id/password
 */
const staff = require("../services/superStaff");
const { Admin, HrAuditLog } = require("../../../clicks-shared/models");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

function answerError(res, req, err, fallback) {
  const status = Number(err?.status) || 500;
  if (status < 500) {
    return res.status(status).json({ message: err.message, ...(err.code ? { code: err.code } : {}) });
  }
  captureHandledError(err, req);
  return res.status(500).json({ message: fallback });
}

// What the HR portal's own log calls each change (hrUsersAdminController does the same).
const HR_ACTIONS = { staff_create: "user.created" };

async function writeAudit(req, action, rows = []) {
  for (const row of rows) {
    await recordAudit({
      req,
      action,
      entityType: row.entityType,
      entityId: row.entityId,
      changes: row.changes,
      countryCode: row.countryCode,
    });
  }
  // An HR login changed by head office is also in the HR portal's own log,
  // so HR sees who did it. Never fails the change.
  const hrRows = rows.filter((row) => row.entityType === "HrUser");
  if (!hrRows.length) return;
  try {
    const admin = await Admin.findById(req.user?.id).select("firstName lastName").lean();
    const name = [admin?.firstName, admin?.lastName].filter(Boolean).join(" ") || req.user?.email || "Head office";
    for (const row of hrRows) {
      const { before, after, email } = row.changes || {};
      await runUnscoped(() =>
        HrAuditLog.create({
          countryCode: row.countryCode,
          actor: { id: String(req.user?.id || ""), name, role: req.user?.role || "", kind: "admin" },
          action: HR_ACTIONS[action] || "user.updated",
          subject: email || after?.email || "",
          detail: { by: "head office", change: action, before, after },
          ip: String(req.ip || "").slice(0, 64),
        })
      );
    }
  } catch (err) {
    console.error("HR audit log write failed:", err.message);
  }
}

// GET /api/super/people?kind=admin|finance|hr&country=EG&q=text
async function list(req, res) {
  try {
    res.json(await staff.listPeople(req.query || {}));
  } catch (err) {
    answerError(res, req, err, "Failed to load the people");
  }
}

// POST /api/super/people
async function create(req, res) {
  try {
    const out = await staff.createPerson(req.body || {});
    await writeAudit(req, "staff_create", out.audit);
    res.status(201).json({ person: out.person });
  } catch (err) {
    answerError(res, req, err, "The login was not added");
  }
}

// PUT /api/super/people/:kind/:id/access { global?, countries: [{code, role}] }
async function setAccess(req, res) {
  try {
    const out = await staff.setAccess(req.params.kind, req.params.id, req.body || {}, req.user?.id);
    await writeAudit(req, "staff_access_change", out.audit);
    res.json({ person: out.person });
  } catch (err) {
    answerError(res, req, err, "The countries were not saved");
  }
}

// POST /api/super/people/:kind/:id/active { active }
async function setActive(req, res) {
  try {
    const out = await staff.setActive(req.params.kind, req.params.id, req.body || {}, req.user?.id);
    await writeAudit(req, "staff_active", out.audit);
    res.json({ person: out.person });
  } catch (err) {
    answerError(res, req, err, "The login was not changed");
  }
}

// POST /api/super/people/:kind/:id/password { password }
async function setPassword(req, res) {
  try {
    const out = await staff.setPassword(req.params.kind, req.params.id, req.body || {}, req.user?.id);
    await writeAudit(req, "staff_password", out.audit);
    res.json({ ok: true });
  } catch (err) {
    answerError(res, req, err, "The password was not set");
  }
}

module.exports = { list, create, setAccess, setActive, setPassword };
