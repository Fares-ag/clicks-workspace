/**
 * HR portal sign-in and the people who can sign in.
 *
 * Two-step sign-in is part of every HR account. The first time a person
 * signs in with their password they are shown a key for their authenticator
 * app and must type a code from it before they get in; from then on every
 * sign-in asks for a code. HR_TWO_STEP=optional (local demos only) lets a
 * password alone in.
 *
 * A manager who loses their phone asks another manager to reset their
 * two-step; the last manager uses scripts/hr-user.js.
 */
const jwt = require("jsonwebtoken");
const { HrUser } = require("../../../../clicks-shared/models");
const { HR_ROLES } = require("../../../../clicks-shared/models/HrUser");
const registry = require("../../../../clicks-shared/services/countryRegistry");
const staffAccess = require("../../../../clicks-shared/services/staffAccess");
const { str, normaliseEmail } = require("../../../../clicks-shared/utils/coerce");
const { hashPassword, comparePassword } = require("../../utils/authUtils");
const twoStep = require("../../utils/twoStep");
const { runUnscoped } = require("../../../../clicks-shared/utils/countryContext");
const { handler, refuse, audit, cc } = require("../../services/hr/common");
const rules = require("../../services/staffLoginRules");

const ACCESS_TTL = "8h";
const SETUP_TTL = "10m";
const SETUP_TYPE = "hr_two_step_setup";
const MIN_PASSWORD = 10;

const twoStepRequired = () => String(process.env.HR_TWO_STEP || "").toLowerCase() !== "optional";

const tokenFor = (user) =>
  jwt.sign(
    { id: String(user._id), role: "hr", email: user.email, sv: Number(user.sessionVersion) || 0 },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TTL }
  );

const setupTokenFor = (user) =>
  jwt.sign({ id: String(user._id), typ: SETUP_TYPE, sv: Number(user.sessionVersion) || 0 }, process.env.JWT_SECRET, {
    expiresIn: SETUP_TTL,
  });

/**
 * The countries the portal may switch between: every active country for head
 * office (as before), the login's own countries when it works in two or more
 * (staffAccess.countriesPayload: home first, with the role in each), else none.
 */
async function switchableCountries(user) {
  if (staffAccess.isGlobal("hr", user)) {
    return (await registry.listActiveCountries()).map((c) => ({ code: c.code, name: c.names?.en || c.code }));
  }
  if (staffAccess.isMultiCountry("hr", user)) return staffAccess.countriesPayload("hr", user);
  return [];
}

/**
 * The person as the portal shows them. `role` is the role in `code` (the
 * country being worked in; the home country when none is given). `country`
 * is the home country.
 */
async function publicUser(user, code = null) {
  const home = staffAccess.homeCodeOf("hr", user);
  const country = await registry.getCountry(home);
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: staffAccess.roleIn("hr", user, code || home) || user.role,
    two_step: Boolean(user.twoStep?.enabledAt),
    country: country
      ? { code: country.code, name: country.names?.en || country.code, currency: country.currency, timezone: country.timezone }
      : { code: home, name: home, currency: "QAR", timezone: "Asia/Qatar" },
    countries: await switchableCountries(user),
  };
}

const withKeys = (query) => query.select("+password +twoStep.secret +twoStep.pending +twoStep.lastCounter");

async function finishSignIn(req, res, user) {
  await HrUser.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }, { timestamps: false });
  req.hrUser = user;
  res.json({ token: tokenFor(user), user: await publicUser(user) });
}

/** POST /auth/login { email, password, code? } */
const login = handler(async (req, res) => {
  if (!process.env.JWT_SECRET) throw refuse(503, "AUTH_NOT_CONFIGURED", "Auth is not configured");
  const email = normaliseEmail(req.body?.email);
  const password = str(req.body?.password, { maxLength: 200 });
  if (!email || !password) throw refuse(400, "MISSING", "Type your email and password");

  const user = await withKeys(HrUser.findOne({ email }));
  const good = user && (await comparePassword(password, user.password));
  if (!good) throw refuse(401, "BAD_LOGIN", "That email or password is not right");
  if (!user.isActive) throw refuse(403, "ACCOUNT_INACTIVE", "This HR account is switched off");

  if (user.twoStep?.enabledAt && user.twoStep.secret) {
    const code = str(req.body?.code, { maxLength: 12 }).trim();
    if (!code) return res.json({ step: "two_step" });
    const counter = twoStep.matchingCounter(twoStep.open(user.twoStep.secret), code, {
      after: user.twoStep.lastCounter ?? null,
    });
    if (counter === null) {
      return res
        .status(401)
        .json({ step: "two_step", code: "BAD_CODE", message: "That code is not right. Use the newest code in your app." });
    }
    await HrUser.updateOne({ _id: user._id }, { $set: { "twoStep.lastCounter": counter } }, { timestamps: false });
    return finishSignIn(req, res, user);
  }

  if (!twoStepRequired()) return finishSignIn(req, res, user);

  // First sign-in: hand out a key and wait for a code from it.
  const key = twoStep.newKey();
  await HrUser.updateOne({ _id: user._id }, { $set: { "twoStep.pending": twoStep.seal(key) } }, { timestamps: false });
  res.json({
    step: "two_step_setup",
    setup_token: setupTokenFor(user),
    key,
    link: twoStep.setupLink(key, user.email),
  });
});

/** POST /auth/two-step/confirm { setup_token, code } */
const confirmTwoStep = handler(async (req, res) => {
  let claims;
  try {
    claims = jwt.verify(String(req.body?.setup_token || ""), process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    throw refuse(401, "SETUP_EXPIRED", "That took too long. Sign in again.");
  }
  if (claims.typ !== SETUP_TYPE) throw refuse(401, "SETUP_EXPIRED", "Sign in again.");
  const user = await withKeys(HrUser.findById(claims.id));
  if (!user || !user.isActive || (Number(claims.sv) || 0) !== (Number(user.sessionVersion) || 0)) {
    throw refuse(401, "SETUP_EXPIRED", "Sign in again.");
  }
  const key = twoStep.open(user.twoStep?.pending);
  const counter = twoStep.matchingCounter(key, str(req.body?.code, { maxLength: 12 }).trim());
  if (counter === null) throw refuse(401, "BAD_CODE", "That code is not right. Use the newest code in your app.");
  await HrUser.updateOne(
    { _id: user._id },
    {
      $set: {
        "twoStep.secret": twoStep.seal(key),
        "twoStep.pending": null,
        "twoStep.enabledAt": new Date(),
        "twoStep.lastCounter": counter,
      },
    },
    { timestamps: false }
  );
  user.twoStep.enabledAt = new Date();
  await finishSignIn(req, res, user);
});

/** GET /me */
const me = handler(async (req, res) => {
  // The role is the one in the country being looked at.
  const user = await publicUser(req.hrUser, req.country?.code);
  if (req.hrRole) user.role = req.hrRole;
  const viewing = req.country
    ? {
        code: req.country.code,
        name: req.country.names?.en || req.country.code,
        currency: req.country.currency,
        timezone: req.country.timezone,
      }
    : user.country;
  res.json({ user, viewing, countries: user.countries });
});

/** POST /auth/password { current, next } */
const changePassword = handler(async (req, res) => {
  const current = str(req.body?.current, { maxLength: 200 });
  const next = str(req.body?.next, { maxLength: 200 });
  if (!next || next.length < MIN_PASSWORD) {
    throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
  }
  // By id, whatever country is being looked at: head office looking at
  // another country is not "in" it, and must still find their own login.
  const user = await runUnscoped(() => HrUser.findById(req.hrUser._id).select("+password"));
  if (!user) throw refuse(401, "SESSION_ENDED", "Sign in again");
  if (!(await comparePassword(current || "", user.password))) {
    throw refuse(401, "BAD_PASSWORD", "Your current password is not right");
  }
  user.password = await hashPassword(next);
  user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
  await user.save();
  await audit(req, "user.password_changed", { subject: user.email });
  res.json({ token: tokenFor(user) });
});

// ------------------------------------------------------- HR logins (manager)

const listed = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role,
  active: user.isActive,
  two_step: Boolean(user.twoStep?.enabledAt),
  last_login_at: user.lastLoginAt,
  created_at: user.createdAt,
});

/** The asking person's role in the country of this request. */
const actorRole = (req) => req.hrRole || req.hrUser?.role || null;

/** A manager hands out manager and officer logins; head office is head office's. */
function roleAllowed(req, role) {
  if (!HR_ROLES.includes(role)) return false;
  return role !== "head_office" || actorRole(req) === "head_office";
}

const EMAIL_TAKEN_MESSAGE =
  "An HR login with that email already exists. Adding an existing person to another country is done by head office.";

/**
 * What this manager may do to a login, in the country they work in.
 *
 * A login may work in several countries with a role in each (head office
 * sets that). A country's manager changes its role in their own country
 * only; its name, password, two-step and switching it off are head office's
 * when it also works in another country, and a head office login is head
 * office's altogether.
 */
function canFor(req, user) {
  const isSelf = String(user._id) === String(req.hrUser?._id);
  const headOffice = staffAccess.isGlobal("hr", user);
  if (headOffice && actorRole(req) !== "head_office") {
    return { edit: false, password: false, remove: false, switch_off: false };
  }
  const sole = headOffice || rules.onlyHere("hr", user, cc());
  return { edit: true, password: sole, remove: false, switch_off: sole && !isSelf };
}

/** A login as the logins page shows it: its role is the one in this country. */
const shownHere = (req, user) => ({ ...listed(user), ...rules.countryFields("hr", user, cc(), canFor(req, user)) });

const listUsers = handler(async (req, res) => {
  // The logins that work in this country: home here, or with it on their list.
  const users = await HrUser.find({}).sort({ createdAt: 1 });
  res.json({ users: users.map((user) => shownHere(req, user)) });
});

const createUser = handler(async (req, res) => {
  const name = str(req.body?.name, { maxLength: 120 }).trim();
  const email = normaliseEmail(req.body?.email);
  const role = str(req.body?.role, { maxLength: 20 }) || "officer";
  const password = str(req.body?.password, { maxLength: 200 });
  if (!name || !email) throw refuse(400, "MISSING", "A name and an email are needed");
  if (!roleAllowed(req, role)) throw refuse(400, "BAD_ROLE", "That role cannot be given here");
  if (!password || password.length < MIN_PASSWORD) {
    throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
  }
  // Emails are one list across every country.
  if (await runUnscoped(() => HrUser.exists({ email }))) {
    throw refuse(409, "EMAIL_TAKEN", EMAIL_TAKEN_MESSAGE);
  }
  let user;
  try {
    user = await HrUser.create({ name, email, role, password: await hashPassword(password), countryCode: cc() });
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, "EMAIL_TAKEN", EMAIL_TAKEN_MESSAGE);
    throw err;
  }
  await audit(req, "user.created", { subject: email, detail: { role } });
  res.status(201).json({ user: shownHere(req, user) });
});

const updateUser = handler(async (req, res) => {
  // Found only when the login works in this country.
  const user = await HrUser.findById(req.params.id);
  if (!user) throw refuse(404, "NOT_FOUND", "That HR login was not found");
  const here = cc();
  const isSelf = String(user._id) === String(req.hrUser._id);
  const headOffice = staffAccess.isGlobal("hr", user);
  if (!headOffice && !staffAccess.worksIn("hr", user, here)) throw refuse(404, "NOT_FOUND", "That HR login was not found");
  // A head office login is head office's to change.
  if (headOffice && actorRole(req) !== "head_office") {
    throw refuse(403, "HEAD_OFFICE_ONLY", "Only head office changes a head office login");
  }
  const changes = {};

  let name = null;
  if (req.body?.name !== undefined) {
    name = str(req.body.name, { maxLength: 120 }).trim();
    if (!name) throw refuse(400, "MISSING", "A name is needed");
  }
  const renames = name !== null && name !== user.name;
  const switches = req.body?.active !== undefined && Boolean(req.body.active) !== user.isActive;
  const resets = req.body?.password !== undefined || req.body?.reset_two_step === true;
  // Who the person is and how they sign in: head office's when they also work elsewhere.
  if ((renames || switches || resets) && !headOffice && !rules.onlyHere("hr", user, here)) {
    throw refuse(403, "HEAD_OFFICE_ONLY", rules.HEAD_OFFICE_ONLY_MESSAGE);
  }

  if (name !== null) {
    user.name = name;
    changes.name = name;
  }
  const roleHere = staffAccess.roleIn("hr", user, here) || user.role;
  if (req.body?.role !== undefined && req.body.role !== roleHere) {
    if (isSelf) throw refuse(400, "OWN_ROLE", "You cannot change your own role");
    if (!roleAllowed(req, req.body.role) || !roleAllowed(req, roleHere)) {
      throw refuse(400, "BAD_ROLE", "That role cannot be given here");
    }
    if (headOffice) {
      user.role = req.body.role;
    } else {
      // This country's role only; the person's other countries keep theirs.
      rules.setRoleIn("hr", user, here, req.body.role);
    }
    changes.role = req.body.role;
  }
  if (req.body?.active !== undefined && Boolean(req.body.active) !== user.isActive) {
    if (isSelf) throw refuse(400, "OWN_ACCOUNT", "You cannot switch off your own login");
    user.isActive = Boolean(req.body.active);
    changes.active = user.isActive;
  }
  if (req.body?.password !== undefined) {
    const password = str(req.body.password, { maxLength: 200 });
    if (!password || password.length < MIN_PASSWORD) {
      throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
    }
    user.password = await hashPassword(password);
    user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
    changes.password = "reset";
  }
  if (req.body?.reset_two_step === true) {
    user.set("twoStep", { secret: null, pending: null, enabledAt: null, lastCounter: null });
    user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
    changes.two_step = "reset";
  }
  await user.save();
  await audit(req, "user.updated", { subject: user.email, detail: changes });
  res.json({ user: shownHere(req, user) });
});

module.exports = {
  login,
  confirmTwoStep,
  me,
  changePassword,
  listUsers,
  createUser,
  updateUser,
  tokenFor,
  twoStepRequired,
  // For the admin portal's HR Users page.
  listed,
  MIN_PASSWORD,
};
