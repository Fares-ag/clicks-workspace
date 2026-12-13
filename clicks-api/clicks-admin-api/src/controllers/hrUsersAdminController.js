/**
 * HR logins, made from the admin portal, as finance logins are (13 Dec 2026).
 *
 * A full admin (Super Admin, Admin, Country GM) adds the HR managers and
 * officers of the country they work in, edits them, switches them off,
 * resets a password, and resets two-step sign-in for someone who lost their
 * phone. A Super Admin works for another country by switching to it in the
 * portal. Only a Super Admin gives, changes or takes away a head office login.
 *
 * A new login sets up two-step sign-in the first time it signs in to the HR
 * portal. Every change is written to the admin audit log and to the HR audit
 * log, so HR can see which admin did it.
 */
const { Admin, HrUser, HrAuditLog } = require("../../../clicks-shared/models");
const { HR_ROLES } = require("../../../clicks-shared/models/HrUser");
const { str, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { hashPassword } = require("../utils/authUtils");
const { recordAudit } = require("../utils/auditLog");
const { handler, refuse, cc, ensureIndexes } = require("../services/hr/common");
const { listed, MIN_PASSWORD } = require("./hr/authController");

const SUPER_ADMIN = "Super Admin";

/** Managers and officers from any full admin; head office only from a Super Admin. */
function roleAllowed(req, role) {
  if (!HR_ROLES.includes(role)) return false;
  return role !== "head_office" || req.user?.role === SUPER_ADMIN;
}

function checkPassword(password) {
  if (!password || password.length < MIN_PASSWORD) {
    throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
  }
}

async function findLogin(req) {
  // Only this country's logins are found (the request is in its market).
  const user = await HrUser.findById(req.params.id);
  if (!user) throw refuse(404, "NOT_FOUND", "That HR login was not found");
  // A head office login is a Super Admin's to change.
  if (!roleAllowed(req, user.role)) {
    throw refuse(403, "HEAD_OFFICE_ONLY", "Only a Super Admin can change a head office login");
  }
  return user;
}

/** Both audit logs: admin's own, and HR's, where HR sees what was done to its logins. */
async function logChange(req, action, user, detail) {
  await recordAudit({
    req,
    action: `hr_user.${action}`,
    entityType: "HrUser",
    entityId: user._id,
    changes: { email: user.email, ...detail },
  });
  const admin = await Admin.findById(req.user.id).select("firstName lastName").lean();
  const name = [admin?.firstName, admin?.lastName].filter(Boolean).join(" ") || req.user.email || "Admin";
  await HrAuditLog.create({
    countryCode: cc(),
    actor: { id: String(req.user.id), name, role: req.user.role || "", kind: "admin" },
    action: `user.${action}`,
    subject: user.email,
    detail,
    ip: String(req.ip || "").slice(0, 64),
  });
}

const listHrUsers = handler(async (_req, res) => {
  await ensureIndexes();
  const users = await HrUser.find({}).sort({ createdAt: 1 });
  res.json({ users: users.map(listed) });
});

const createHrUser = handler(async (req, res) => {
  await ensureIndexes();
  const name = str(req.body?.name, { maxLength: 120 }).trim();
  const email = normaliseEmail(req.body?.email);
  const role = str(req.body?.role, { maxLength: 20 }) || "officer";
  const password = str(req.body?.password, { maxLength: 200 });
  if (!name || !email) throw refuse(400, "MISSING", "A name and an email are needed");
  if (!roleAllowed(req, role)) {
    throw refuse(403, "HEAD_OFFICE_ONLY", "Only a Super Admin can give a head office login");
  }
  checkPassword(password);
  // One HR login per email, whichever country it is in.
  if (await runUnscoped(() => HrUser.exists({ email }))) {
    throw refuse(409, "EMAIL_TAKEN", "An HR login with that email already exists");
  }
  let user;
  try {
    user = await HrUser.create({ name, email, role, password: await hashPassword(password), countryCode: cc() });
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, "EMAIL_TAKEN", "An HR login with that email already exists");
    throw err;
  }
  await logChange(req, "created", user, { role });
  res.status(201).json({ user: listed(user) });
});

/** PATCH /:id { name?, role?, active? } */
const updateHrUser = handler(async (req, res) => {
  const user = await findLogin(req);
  const changes = {};
  if (req.body?.name !== undefined) {
    const name = str(req.body.name, { maxLength: 120 }).trim();
    if (!name) throw refuse(400, "MISSING", "A name is needed");
    if (name !== user.name) changes.name = name;
    user.name = name;
  }
  if (req.body?.role !== undefined && req.body.role !== user.role) {
    if (!roleAllowed(req, req.body.role)) {
      throw refuse(403, "HEAD_OFFICE_ONLY", "Only a Super Admin can give a head office login");
    }
    user.role = req.body.role;
    changes.role = user.role;
  }
  if (req.body?.active !== undefined && Boolean(req.body.active) !== user.isActive) {
    user.isActive = Boolean(req.body.active);
    changes.active = user.isActive;
    // Switching a login off ends its sign-ins at once.
    if (!user.isActive) user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
  }
  await user.save();
  if (Object.keys(changes).length) await logChange(req, "updated", user, changes);
  res.json({ user: listed(user) });
});

/** POST /:id/reset-password { password } */
const resetHrUserPassword = handler(async (req, res) => {
  const password = str(req.body?.password, { maxLength: 200 });
  checkPassword(password);
  const user = await findLogin(req);
  user.password = await hashPassword(password);
  // Ends every sign-in made with the old password.
  user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
  await user.save();
  await logChange(req, "updated", user, { password: "reset" });
  res.json({ message: "Password reset", user: listed(user) });
});

/** POST /:id/reset-two-step: for someone who lost their phone. They set it up again at their next sign-in. */
const resetHrUserTwoStep = handler(async (req, res) => {
  const user = await findLogin(req);
  user.set("twoStep", { secret: null, pending: null, enabledAt: null, lastCounter: null });
  user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
  await user.save();
  await logChange(req, "updated", user, { two_step: "reset" });
  res.json({ message: "Two-step sign-in reset", user: listed(user) });
});

module.exports = {
  listHrUsers,
  createHrUser,
  updateHrUser,
  resetHrUserPassword,
  resetHrUserTwoStep,
};
