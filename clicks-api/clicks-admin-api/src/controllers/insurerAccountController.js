/**
 * Logins, team and activity history of the insurance and dealership portal.
 *
 * Signing in:
 *   POST /auth/login { email, password }
 *     -> { accessToken, ... }                                   no two-step
 *     -> { step: "two_step", twoStepRequired: true, ticket }    code needed
 *     -> { step: "two_step_setup", twoStepSetupRequired: true, ticket, key, link }
 *        the account requires two-step and this login has none yet
 *   POST /auth/two-step { ticket, code }          -> { accessToken, ... }
 *   POST /auth/two-step/setup { ticket, code }    -> { accessToken, ... }
 * Five wrong passwords (or codes) in a row pause the login for 15 minutes,
 * on top of the per-address limiter of the routes.
 *
 * Password links (services/insurerLogins.js):
 *   POST /auth/forgot { email }        always the same answer
 *   POST /auth/link { token }          what a link is for, while it works
 *   POST /auth/reset { token, password }  sets the password (reset or invitation)
 *
 * Signed in: own two-step (/account/two-step/...), the account's
 * two-step rule, the team (right team.manage) and the activity history
 * (right activity.view).
 */
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { Insurer, InsurerUser } = require("../../../clicks-shared/models");
const { str, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { runUnscoped, runInCountryScope, currentTimezone } = require("../../../clicks-shared/utils/countryContext");
const { can } = require("../../../clicks-shared/services/insurerRights");
const activity = require("../../../clicks-shared/services/insurerActivity");
const { recordInsurerActivity } = activity;
const { generateAccessToken, comparePassword, hashPassword } = require("../utils/authUtils");
const twoStep = require("../utils/twoStep");
const logins = require("../services/insurerLogins");
const portal = require("./insurerPortalController");

const { handler, refuse } = portal;
const TICKET_TTL = "10m";
const zone = () => currentTimezone("Asia/Qatar");
const validId = (id) => mongoose.isValidObjectId(id);
const withKeys = (query) => query.select("+password +twoStep.secret +twoStep.pending +twoStep.lastCounter");
const asActor = (user) => ({ kind: "insurer_user", id: String(user._id), name: user.name });

const WRONG = () => refuse(401, "WRONG_SIGN_IN", "The email or the password is not right");

function clockText(date) {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: zone(), hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  } catch {
    return "";
  }
}

const pausedRefusal = (until) =>
  refuse(
    429,
    "PAUSED",
    `Too many wrong tries. This login is paused for 15 minutes${clockText(until) ? `, until ${clockText(until)}` : ""}. You can also reset your password.`,
    { paused_until: until }
  );

/** One more wrong password or code: counted, recorded, and five in a row pause the login. Always throws. */
async function failedTry(req, user, reason) {
  const after = await InsurerUser.findOneAndUpdate(
    { _id: user._id },
    { $inc: { failedLogins: 1 } },
    { new: true, timestamps: false }
  ).lean();
  const tries = Number(after?.failedLogins) || 0;
  if (tries >= logins.MAX_FAILED) {
    const until = new Date(Date.now() + logins.PAUSE_MS);
    await InsurerUser.updateOne({ _id: user._id }, { $set: { failedLogins: 0, lockedUntil: until } }, { timestamps: false });
    await recordInsurerActivity(req, {
      insurerId: user.insurer_id,
      action: "sign_in_failed",
      actor: asActor(user),
      details: { reason, paused: true },
    });
    throw pausedRefusal(until);
  }
  await recordInsurerActivity(req, {
    insurerId: user.insurer_id,
    action: "sign_in_failed",
    actor: asActor(user),
    details: { reason, tries },
  });
  if (reason === "code") throw refuse(401, "BAD_CODE", "That code is not right. Use the newest code in your app.");
  throw WRONG();
}

async function refuseIfPaused(req, user) {
  if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
    await recordInsurerActivity(req, {
      insurerId: user.insurer_id,
      action: "sign_in_failed",
      actor: asActor(user),
      details: { reason: "paused" },
    });
    throw pausedRefusal(user.lockedUntil);
  }
}

async function activeInsurerOf(user) {
  const insurer = await runUnscoped(() => Insurer.findById(user.insurer_id));
  if (!insurer || !insurer.isActive) {
    throw refuse(403, "INSURER_OFF", "This account is not active. Call Sanad RSA.");
  }
  return insurer;
}

const ticketFor = (user, typ) =>
  jwt.sign(
    { id: String(user._id), typ: `insurer_${typ}`, insurer_id: String(user.insurer_id), tv: Number(user.tokenVersion) || 0 },
    process.env.JWT_SECRET,
    { expiresIn: TICKET_TTL }
  );

/** The login a sign-in ticket is for, with its two-step keys. */
async function loginOfTicket(ticket, typ) {
  let claims;
  try {
    claims = jwt.verify(String(ticket || ""), process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    throw refuse(401, "TICKET_ENDED", "That took too long. Sign in again.");
  }
  if (claims.typ !== `insurer_${typ}` || !validId(claims.id)) throw refuse(401, "TICKET_ENDED", "Sign in again.");
  const user = await withKeys(InsurerUser.findById(claims.id));
  if (!user || !user.isActive || (Number(claims.tv) || 0) !== (Number(user.tokenVersion) || 0)) {
    throw refuse(401, "TICKET_ENDED", "Sign in again.");
  }
  return user;
}

async function finishSignIn(req, res, user, insurer) {
  await InsurerUser.updateOne(
    { _id: user._id },
    { $set: { lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null } },
    { timestamps: false }
  );
  await recordInsurerActivity(req, { insurerId: insurer._id, action: "sign_in", actor: asActor(user) });
  const accessToken = generateAccessToken({
    id: String(user._id),
    role: "insurer",
    insurer_id: String(insurer._id),
    email: user.email,
    tv: Number(user.tokenVersion || 0),
  });
  const country = await require("../../../clicks-shared/services/countryRegistry").countryOf(insurer);
  const body = await runInCountryScope(country, () => portal.profile({ insurer, insurerUser: user }));
  res.json({ accessToken, ...body });
}

// ---------------------------------------------------------------- sign in

/** POST /auth/login { email, password } */
const login = handler(async (req, res) => {
  const email = normaliseEmail(req.body?.email);
  const password = str(req.body?.password, { maxLength: 200 });
  if (!email || !password) throw refuse(400, "MISSING", "Enter your email and your password");
  if (!process.env.JWT_SECRET) throw refuse(503, "NOT_SET_UP", "Sign-in is not set up");

  const user = await withKeys(InsurerUser.findOne({ email }));
  // One answer for a wrong email, a wrong password and a switched-off login.
  if (!user) throw WRONG();
  await refuseIfPaused(req, user);
  if (!comparePassword(password, user.password)) await failedTry(req, user, "password");
  if (!user.isActive) {
    await recordInsurerActivity(req, { insurerId: user.insurer_id, action: "sign_in_failed", actor: asActor(user), details: { reason: "off" } });
    throw WRONG();
  }
  const insurer = await activeInsurerOf(user);

  if (user.twoStep?.enabledAt && user.twoStep.secret) {
    return res.json({ step: "two_step", twoStepRequired: true, ticket: ticketFor(user, "two_step") });
  }
  if (insurer.twoStepRequired) {
    // The account asks every login for two-step: this one sets it up now.
    const key = twoStep.newKey();
    await InsurerUser.updateOne({ _id: user._id }, { $set: { "twoStep.pending": twoStep.seal(key) } }, { timestamps: false });
    return res.json({
      step: "two_step_setup",
      twoStepRequired: true,
      twoStepSetupRequired: true,
      ticket: ticketFor(user, "two_step_setup"),
      key,
      link: twoStep.setupLink(key, user.email),
    });
  }
  return finishSignIn(req, res, user, insurer);
});

/** POST /auth/two-step { ticket, code } */
const signInCode = handler(async (req, res) => {
  const user = await loginOfTicket(req.body?.ticket, "two_step");
  await refuseIfPaused(req, user);
  const insurer = await activeInsurerOf(user);
  const counter = twoStep.matchingCounter(twoStep.open(user.twoStep?.secret), str(req.body?.code, { maxLength: 12 }).trim(), {
    after: user.twoStep?.lastCounter ?? null,
  });
  if (counter === null) await failedTry(req, user, "code");
  await InsurerUser.updateOne({ _id: user._id }, { $set: { "twoStep.lastCounter": counter } }, { timestamps: false });
  return finishSignIn(req, res, user, insurer);
});

/** POST /auth/two-step/setup { ticket, code } : the first code from the app turns two-step on and signs in. */
const signInSetup = handler(async (req, res) => {
  const user = await loginOfTicket(req.body?.ticket, "two_step_setup");
  await refuseIfPaused(req, user);
  const insurer = await activeInsurerOf(user);
  const key = twoStep.open(user.twoStep?.pending);
  if (!key) throw refuse(401, "TICKET_ENDED", "Sign in again.");
  const counter = twoStep.matchingCounter(key, str(req.body?.code, { maxLength: 12 }).trim());
  if (counter === null) await failedTry(req, user, "code");
  await InsurerUser.updateOne(
    { _id: user._id },
    { $set: { "twoStep.secret": twoStep.seal(key), "twoStep.pending": null, "twoStep.enabledAt": new Date(), "twoStep.lastCounter": counter } },
    { timestamps: false }
  );
  await recordInsurerActivity(req, { insurerId: insurer._id, action: "two_step.on", actor: asActor(user) });
  return finishSignIn(req, res, user, insurer);
});

// ---------------------------------------------------------------- password links

const FORGOT_ANSWER = {
  message: "If that email has a login, we have sent it a link to choose a new password. The link works for 30 minutes.",
};

/** POST /auth/forgot { email } : the answer is the same whatever the email. */
const forgot = handler(async (req, res) => {
  const email = normaliseEmail(req.body?.email);
  if (email) {
    const user = await InsurerUser.findOne({ email });
    if (user && user.isActive) {
      const insurer = await runUnscoped(() => Insurer.findById(user.insurer_id));
      if (insurer && insurer.isActive) {
        const sent = await logins.sendReset(user, insurer);
        if (!sent.sent) console.warn(`Insurer portal: password reset email not sent (${sent.reason})`);
        await recordInsurerActivity(req, {
          insurerId: insurer._id,
          action: "password_reset_requested",
          actor: { kind: "system", id: "", name: "Sign-in page" },
          details: { email_sent: sent.sent },
          target: { kind: "login", id: user._id, name: user.name },
        });
      }
    }
  }
  res.json(FORGOT_ANSWER);
});

/** POST /auth/link { token } : what a link is for, so the page can greet the person. */
const checkLink = handler(async (req, res) => {
  const user = await logins.loginOfLink(req.body?.token);
  if (!user || !user.isActive) return res.json({ valid: false });
  const insurer = await runUnscoped(() => Insurer.findById(user.insurer_id).select("name kind isActive").lean());
  if (!insurer || !insurer.isActive) return res.json({ valid: false });
  res.json({ valid: true, purpose: user.passwordLink.purpose, name: user.name, email: user.email, account: insurer.name });
});

/** POST /auth/reset { token, password } : a reset link or an invitation sets the password. */
const resetPassword = handler(async (req, res) => {
  const user = await logins.loginOfLink(req.body?.token);
  if (!user) throw refuse(400, "LINK_ENDED", "This link has ended or was already used. Ask for a new one.");
  if (!user.isActive) throw refuse(403, "LOGIN_OFF", "This login is switched off. Ask your account owner.");
  const password = str(req.body?.password, { maxLength: 200 });
  logins.checkNewPassword(password);
  const purpose = user.passwordLink.purpose;
  user.password = hashPassword(password);
  user.passwordSetAt = new Date();
  user.passwordLink = { hash: null, purpose: null, expiresAt: null };
  user.failedLogins = 0;
  user.lockedUntil = null;
  // Every sign-in made with the old password ends.
  logins.bump(user);
  await user.save();
  await recordInsurerActivity(req, {
    insurerId: user.insurer_id,
    action: purpose === "invite" ? "invitation_accepted" : "password_reset",
    actor: asActor(user),
  });
  res.json({
    message: purpose === "invite" ? "Your password is set. Sign in with your email and your new password." : "Your new password is set. Sign in with it now.",
    email: user.email,
  });
});

// ---------------------------------------------------------------- own two-step

async function me(req) {
  return withKeys(InsurerUser.findById(req.insurerUser._id));
}

/** POST /account/two-step/start : a new key for the app; nothing changes until a code confirms it. */
const startTwoStep = handler(async (req, res) => {
  const user = await me(req);
  if (user.twoStep?.enabledAt) throw refuse(409, "ALREADY_ON", "Two-step sign-in is already on");
  const key = twoStep.newKey();
  await InsurerUser.updateOne({ _id: user._id }, { $set: { "twoStep.pending": twoStep.seal(key) } }, { timestamps: false });
  res.json({ key, link: twoStep.setupLink(key, user.email) });
});

/** POST /account/two-step/confirm { code } */
const confirmTwoStep = handler(async (req, res) => {
  const user = await me(req);
  if (user.twoStep?.enabledAt) throw refuse(409, "ALREADY_ON", "Two-step sign-in is already on");
  const key = twoStep.open(user.twoStep?.pending);
  if (!key) throw refuse(400, "NO_SETUP", "Start again: show a new key first");
  const counter = twoStep.matchingCounter(key, str(req.body?.code, { maxLength: 12 }).trim());
  if (counter === null) throw refuse(400, "BAD_CODE", "That code is not right. Use the newest code in your app.");
  await InsurerUser.updateOne(
    { _id: user._id },
    { $set: { "twoStep.secret": twoStep.seal(key), "twoStep.pending": null, "twoStep.enabledAt": new Date(), "twoStep.lastCounter": counter } },
    { timestamps: false }
  );
  await recordInsurerActivity(req, { action: "two_step.on" });
  res.json({ two_step: true, message: "Two-step sign-in is on. Each sign-in will ask for a code from your app." });
});

/** POST /account/two-step/off { code } */
const stopTwoStep = handler(async (req, res) => {
  if (req.insurer.twoStepRequired) {
    throw refuse(409, "REQUIRED", "Your account needs two-step sign-in for every login, so it cannot be turned off");
  }
  const user = await me(req);
  if (!user.twoStep?.enabledAt) return res.json({ two_step: false });
  const counter = twoStep.matchingCounter(twoStep.open(user.twoStep.secret), str(req.body?.code, { maxLength: 12 }).trim(), {
    after: user.twoStep.lastCounter ?? null,
  });
  if (counter === null) throw refuse(400, "BAD_CODE", "That code is not right. Use the newest code in your app.");
  await InsurerUser.updateOne(
    { _id: user._id },
    { $set: { twoStep: { secret: null, pending: null, enabledAt: null, lastCounter: null } } },
    { timestamps: false }
  );
  await recordInsurerActivity(req, { action: "two_step.off" });
  res.json({ two_step: false, message: "Two-step sign-in is off" });
});

/** PUT /account/two-step-required { required } : the owner asks every login for two-step. */
const setTwoStepRequired = handler(async (req, res) => {
  const required = req.body?.required === true;
  const insurer = await runUnscoped(() => Insurer.findById(req.insurer._id));
  if (required && !req.insurerUser.twoStep?.enabledAt) {
    throw refuse(409, "OWN_FIRST", "Turn on two-step sign-in for yourself first");
  }
  if (Boolean(insurer.twoStepRequired) !== required) {
    insurer.twoStepRequired = required;
    await insurer.save();
    await recordInsurerActivity(req, { action: required ? "two_step.required_on" : "two_step.required_off" });
  }
  res.json({ two_step_required: required });
});

// ---------------------------------------------------------------- team

async function teamLogin(req) {
  const id = str(req.params.userId, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That login was not found");
  const user = await InsurerUser.findOne({ _id: id, insurer_id: req.insurer._id });
  if (!user) throw refuse(404, "NOT_FOUND", "That login was not found");
  return user;
}

const canPassLink = (req) => req.insurerUser?.role === "owner";

/** GET /team */
const listTeam = handler(async (req, res) => {
  const users = await InsurerUser.find({ insurer_id: req.insurer._id }).sort({ createdAt: 1 }).lean();
  res.json({
    logins: users.map((u) => logins.shownLogin(u, req.insurer)),
    roles: logins.roleChoices(req.insurer),
    two_step_required: Boolean(req.insurer.twoStepRequired),
    me: String(req.insurerUser._id),
  });
});

/** POST /team { name, email, role } : invited by email to choose a password. */
const addToTeam = handler(async (req, res) => {
  const { user, invitation } = await logins.addLogin(req, req.insurer, req.body || {}, { inviter: req.insurerUser.name });
  res.status(201).json({
    login: logins.shownLogin(user, req.insurer),
    invitation: logins.invitationAnswer(invitation, user, { showLink: canPassLink(req) }),
  });
});

/** PATCH /team/:userId { name?, role?, isActive? } */
const changeTeamLogin = handler(async (req, res) => {
  const user = await teamLogin(req);
  await logins.changeLogin(req, req.insurer, user, req.body || {}, { selfId: req.insurerUser._id });
  res.json({ login: logins.shownLogin(user, req.insurer) });
});

/** POST /team/:userId/reset-two-step : for a lost phone. */
const resetTeamTwoStep = handler(async (req, res) => {
  const user = await teamLogin(req);
  await logins.resetTwoStep(req, req.insurer, user);
  res.json({
    login: logins.shownLogin(user, req.insurer),
    message: `${user.name} is signed out and will set two-step up again at the next sign-in.`,
  });
});

/** POST /team/:userId/resend */
const resendTeamInvitation = handler(async (req, res) => {
  const user = await teamLogin(req);
  const invitation = await logins.resendInvitation(req, req.insurer, user, { inviter: req.insurerUser.name });
  res.json({
    login: logins.shownLogin(user, req.insurer),
    invitation: logins.invitationAnswer(invitation, user, { showLink: canPassLink(req) }),
  });
});

// ---------------------------------------------------------------- activity

/** GET /activity?person=&kind=&from=&to=&q=&page=&limit= */
const listActivity = handler(async (req, res) => {
  res.json(await activity.listActivity(req.insurer._id, req.query, { timezone: zone(), audience: "insurer" }));
});

function sendSheet(res, filename, name, rows, widths) {
  const XLSX = require("xlsx");
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = widths.map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(book, sheet, name.slice(0, 31));
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
}

const cell = (v) => {
  const text = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
};

function timeText(d) {
  if (!d) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone(),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(d));
    const get = (type) => parts.find((p) => p.type === type)?.value || "";
    return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
  } catch {
    return new Date(d).toISOString();
  }
}

const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "account";

/** The rows of an activity download, the same for the portal and for Sanad. */
function activitySheetRows(rows) {
  const out = [["When", "Who", "What happened", "Kind", "IP address", "Device"]];
  for (const r of rows) out.push([timeText(r.at), cell(r.who.name), cell(r.text), r.group_label, r.ip || "", r.device || ""]);
  return out;
}

/** GET /activity/export : the same filters, as an Excel file. */
const exportActivity = handler(async (req, res) => {
  const rows = await activity.activityForExport(req.insurer._id, req.query, { timezone: zone(), audience: "insurer" });
  await recordInsurerActivity(req, { action: "export.activity", details: { rows: rows.length } });
  const today = timeText(new Date()).slice(0, 10);
  sendSheet(res, `activity-${slug(req.insurer.name)}-${today}.xlsx`, "Activity", activitySheetRows(rows), [17, 24, 70, 14, 16, 20]);
});

module.exports = {
  login,
  signInCode,
  signInSetup,
  forgot,
  checkLink,
  resetPassword,
  startTwoStep,
  confirmTwoStep,
  stopTwoStep,
  setTwoStepRequired,
  listTeam,
  addToTeam,
  changeTeamLogin,
  resetTeamTwoStep,
  resendTeamInvitation,
  listActivity,
  exportActivity,
  // For Sanad's admin side.
  activitySheetRows,
  sendSheet,
  slug,
  timeText,
  can,
};
