/**
 * Logins of the insurance and dealership portal: invitations, password links,
 * team changes and the "one active owner" rule. Used by the portal
 * (controllers/insurerAccountController.js) and by Sanad's admin side
 * (controllers/insurerAdminController.js, insurerAdminAccountController.js).
 *
 * A password link is a one-use token sent by email; only its SHA-256 is kept.
 *   reset   /reset-password?token=…  30 minutes
 *   invite  /set-password?token=…    7 days
 * The portal's address comes from INSURANCE_PORTAL_URL (default
 * https://insurance.clicks.qa); a dealership's links use DEALER_PORTAL_URL
 * (default https://dealers.clicks.qa), where the portal shows dealer words.
 */
const crypto = require("crypto");
const { InsurerUser } = require("../../../clicks-shared/models");
const { sendMail } = require("../../../clicks-shared/services/mailer");
const { rolesFor, roleLabel, kindOf } = require("../../../clicks-shared/services/insurerRights");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const { hashPassword } = require("../utils/authUtils");

const MIN_PASSWORD = 10;
const RESET_MS = 30 * 60 * 1000;
const INVITE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED = 5;
const PAUSE_MS = 15 * 60 * 1000;

function refuse(status, code, message, extra) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.extra = extra;
  return err;
}

const portalUrl = (insurer) =>
  String(
    kindOf(insurer) === "dealer"
      ? process.env.DEALER_PORTAL_URL || "https://dealers.clicks.qa"
      : process.env.INSURANCE_PORTAL_URL || "https://insurance.clicks.qa",
  ).replace(/\/+$/, "");
const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");
/** A password nobody knows: an invited login cannot sign in before it sets its own. */
const unusablePassword = () => hashPassword(crypto.randomBytes(32).toString("hex"));
const bump = (user) => {
  user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
};

function checkNewPassword(password) {
  if (!password || password.length < MIN_PASSWORD) {
    throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
  }
}

/** Puts a fresh one-use link on the login (not saved here) and returns its address. */
function newLink(user, purpose, insurer) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (purpose === "invite" ? INVITE_MS : RESET_MS));
  user.passwordLink = { hash: hashToken(token), purpose, expiresAt };
  const page = purpose === "invite" ? "set-password" : "reset-password";
  return { token, url: `${portalUrl(insurer)}/${page}?token=${encodeURIComponent(token)}`, expiresAt };
}

/** The login a link belongs to, while the link still works; null otherwise. */
async function loginOfLink(token) {
  const text = String(token || "").trim();
  if (text.length < 20 || text.length > 200) return null;
  const user = await InsurerUser.findOne({ "passwordLink.hash": hashToken(text) }).select("+passwordLink.hash");
  if (!user || !user.passwordLink?.expiresAt || user.passwordLink.expiresAt < new Date()) return null;
  return user;
}

const portalName = (insurer) => (kindOf(insurer) === "dealer" ? "Sanad RSA dealer portal" : "Sanad RSA insurance portal");

async function sendInvitation(user, insurer, { inviter = "" } = {}) {
  const link = newLink(user, "invite", insurer);
  user.invitedAt = user.invitedAt || new Date();
  if (inviter) user.invitedBy = inviter;
  await user.save();
  const label = roleLabel(user.role, kindOf(insurer));
  const mail = await sendMail({
    to: user.email,
    subject: `You are invited to the ${portalName(insurer)}`,
    text: [
      `Hello ${user.name},`,
      "",
      `${inviter || "Sanad RSA"} added you to ${insurer.name} on the ${portalName(insurer)}, as ${label}.`,
      "",
      "Choose your password here. The link works for 7 days and only once:",
      link.url,
      "",
      `Then sign in at ${portalUrl(insurer)} with this email address.`,
      "",
      "If you did not expect this email, you can ignore it.",
    ].join("\n"),
  });
  return { sent: Boolean(mail.sent), reason: mail.sent ? null : mail.reason || "NOT_SENT", url: link.url, expiresAt: link.expiresAt };
}

async function sendReset(user, insurer) {
  const link = newLink(user, "reset", insurer);
  await user.save();
  const mail = await sendMail({
    to: user.email,
    subject: "Reset your Sanad RSA portal password",
    text: [
      `Hello ${user.name},`,
      "",
      `Someone asked to reset the password of your login for ${insurer.name} on the ${portalName(insurer)}.`,
      "",
      "Choose a new password here. The link works for 30 minutes and only once:",
      link.url,
      "",
      "If you did not ask for this, ignore this email: your password stays as it is.",
    ].join("\n"),
  });
  return { sent: Boolean(mail.sent), reason: mail.sent ? null : mail.reason || "NOT_SENT" };
}

/** What a team list shows of a login. No key, hash or link is ever in it. */
function shownLogin(user, insurer, now = new Date()) {
  const kind = kindOf(insurer);
  const invited = Boolean(user.invitedAt && !user.passwordSetAt);
  const status = user.isActive === false ? "off" : invited ? "invited" : "active";
  const paused = user.lockedUntil && new Date(user.lockedUntil) > now ? user.lockedUntil : null;
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone || "",
    role: user.role,
    role_label: roleLabel(user.role, kind),
    isActive: user.isActive !== false,
    status,
    status_text: status === "off" ? "Switched off" : status === "invited" ? "Invited" : "Active",
    two_step: Boolean(user.twoStep?.enabledAt),
    invited_at: user.invitedAt || null,
    invitation_ended:
      invited && user.passwordLink?.purpose === "invite" && user.passwordLink.expiresAt
        ? new Date(user.passwordLink.expiresAt) < now
        : false,
    paused_until: paused,
    lastLoginAt: user.lastLoginAt || null,
  };
}

const roleChoices = (insurer) => rolesFor(kindOf(insurer)).map((key) => ({ key, label: roleLabel(key, kindOf(insurer)) }));

/** Owners who can sign in today, other than `exceptId`. */
function otherActiveOwners(insurerId, exceptId) {
  return InsurerUser.countDocuments({
    insurer_id: insurerId,
    _id: { $ne: exceptId },
    role: "owner",
    isActive: true,
    $or: [{ invitedAt: null }, { passwordSetAt: { $ne: null } }],
  });
}

/**
 * Adds a login. With a password (Sanad's office only) it can sign in at once;
 * without one it is invited by email.
 * @returns {{ user, invitation: object|null }}
 */
async function addLogin(req, insurer, body, { inviter, allowPassword = false } = {}) {
  const { str, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
  const name = str(body?.name, { maxLength: 120 }).trim();
  const email = normaliseEmail(body?.email);
  const role = str(body?.role, { maxLength: 20 }) || "staff";
  const password = allowPassword ? str(body?.password, { maxLength: 200 }) : "";
  if (!name || !email) throw refuse(400, "MISSING", "A name and an email are needed");
  if (!rolesFor(kindOf(insurer)).includes(role)) throw refuse(400, "BAD_ROLE", "Choose a role from the list");
  if (password) checkNewPassword(password);
  if (await InsurerUser.exists({ email })) throw refuse(409, "EMAIL_TAKEN", "A login with that email already exists");
  let user;
  try {
    user = await InsurerUser.create({
      insurer_id: insurer._id,
      name,
      email,
      phone: str(body?.phone, { maxLength: 40 }).trim(),
      role,
      password: password ? hashPassword(password) : unusablePassword(),
      ...(password ? {} : { invitedAt: new Date(), invitedBy: inviter || "" }),
    });
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, "EMAIL_TAKEN", "A login with that email already exists");
    throw err;
  }
  const label = roleLabel(role, kindOf(insurer));
  let invitation = null;
  if (!password) invitation = await sendInvitation(user, insurer, { inviter });
  await recordInsurerActivity(req, {
    insurerId: insurer._id,
    action: password ? "team.added" : "team.invited",
    details: { role, role_label: label, email_sent: invitation ? invitation.sent : undefined },
    target: { kind: "login", id: user._id, name: user.name },
  });
  return { user, invitation };
}

/**
 * Changes a login's name, role or on/off. Switching off or a new role ends
 * its sign-ins. On the portal (`bySanad` false) nobody changes their own role
 * or switches themselves off, and the account keeps one active owner.
 */
async function changeLogin(req, insurer, user, body, { bySanad = false, selfId = null } = {}) {
  const { str } = require("../../../clicks-shared/utils/coerce");
  const kind = kindOf(insurer);
  const isSelf = selfId && String(selfId) === String(user._id);
  const recorded = [];
  const target = () => ({ kind: "login", id: user._id, name: user.name });

  if (body?.name !== undefined) {
    const name = str(body.name, { maxLength: 120 }).trim();
    if (!name) throw refuse(400, "MISSING", "A name is needed");
    if (name !== user.name) {
      recorded.push({ action: "team.renamed", details: { from: user.name, to: name } });
      user.name = name;
    }
  }
  let nextRole = user.role;
  if (body?.role !== undefined && body.role !== user.role) {
    const role = str(body.role, { maxLength: 20 });
    if (!rolesFor(kind).includes(role)) throw refuse(400, "BAD_ROLE", "Choose a role from the list");
    if (isSelf && !bySanad) throw refuse(400, "OWN_ROLE", "You cannot change your own role. Ask another account owner.");
    nextRole = role;
  }
  let nextActive = user.isActive !== false;
  if (body?.isActive !== undefined && Boolean(body.isActive) !== nextActive) {
    if (isSelf && !bySanad) throw refuse(400, "OWN_LOGIN", "You cannot switch off your own login");
    nextActive = Boolean(body.isActive);
  }
  const losesOwner = user.role === "owner" && user.isActive !== false && (nextRole !== "owner" || !nextActive);
  if (losesOwner && !bySanad && (await otherActiveOwners(insurer._id, user._id)) === 0) {
    throw refuse(409, "LAST_OWNER", `${insurer.name} needs at least one active ${roleLabel("owner", kind).toLowerCase()}. Make someone else one first.`);
  }
  if (nextRole !== user.role) {
    recorded.push({
      action: "team.role_changed",
      details: { from: user.role, to: nextRole, from_label: roleLabel(user.role, kind), to_label: roleLabel(nextRole, kind) },
    });
    user.role = nextRole;
    bump(user);
  }
  if (nextActive !== (user.isActive !== false)) {
    recorded.push({ action: nextActive ? "team.switched_on" : "team.switched_off" });
    user.isActive = nextActive;
    if (!nextActive) bump(user);
  }
  await user.save();
  for (const row of recorded) {
    await recordInsurerActivity(req, { insurerId: insurer._id, ...row, target: target() });
  }
  return recorded.map((r) => r.action);
}

/** Lost phone: the login sets two-step up again at its next sign-in. */
async function resetTwoStep(req, insurer, user) {
  user.set("twoStep", { secret: null, pending: null, enabledAt: null, lastCounter: null });
  bump(user);
  await user.save();
  await recordInsurerActivity(req, {
    insurerId: insurer._id,
    action: "two_step.reset",
    target: { kind: "login", id: user._id, name: user.name },
  });
}

async function resendInvitation(req, insurer, user, { inviter } = {}) {
  if (!user.invitedAt || user.passwordSetAt) {
    throw refuse(409, "NOT_INVITED", "This login already has a password. They can use Forgot password on the sign-in page.");
  }
  if (user.isActive === false) throw refuse(409, "LOGIN_OFF", "Switch the login on first");
  const invitation = await sendInvitation(user, insurer, { inviter });
  await recordInsurerActivity(req, {
    insurerId: insurer._id,
    action: "team.invitation_resent",
    details: { email_sent: invitation.sent },
    target: { kind: "login", id: user._id, name: user.name },
  });
  return invitation;
}

/**
 * What the answer says about an invitation. The link itself is only given
 * when no email could be sent, and only to someone allowed to pass it on.
 */
function invitationAnswer(invitation, user, { showLink }) {
  if (!invitation) return null;
  if (invitation.sent) {
    return { sent: true, message: `We emailed ${user.email} a link to choose a password. It works for 7 days.` };
  }
  return {
    sent: false,
    ...(showLink ? { link: invitation.url, expires_at: invitation.expiresAt } : {}),
    message: showLink
      ? `Email is not set up yet, so no email was sent. Copy this link and send it to ${user.name} yourself. It works for 7 days and only once.`
      : "Email is not set up yet, so no email was sent. Ask your account owner to send the invitation.",
  };
}

module.exports = {
  MIN_PASSWORD,
  MAX_FAILED,
  PAUSE_MS,
  refuse,
  portalUrl,
  hashToken,
  checkNewPassword,
  loginOfLink,
  sendInvitation,
  sendReset,
  shownLogin,
  roleChoices,
  otherActiveOwners,
  addLogin,
  changeLogin,
  resetTwoStep,
  resendInvitation,
  invitationAnswer,
  bump,
};
