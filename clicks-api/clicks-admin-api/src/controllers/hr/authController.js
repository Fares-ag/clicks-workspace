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
const { str, normaliseEmail } = require("../../../../clicks-shared/utils/coerce");
const { hashPassword, comparePassword } = require("../../utils/authUtils");
const twoStep = require("../../utils/twoStep");
const { runUnscoped } = require("../../../../clicks-shared/utils/countryContext");
const { handler, refuse, audit, cc } = require("../../services/hr/common");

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

async function publicUser(user) {
  const code = registry.countryCodeOf(user);
  const country = await registry.getCountry(code);
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    two_step: Boolean(user.twoStep?.enabledAt),
    country: country
      ? { code: country.code, name: country.names?.en || country.code, currency: country.currency, timezone: country.timezone }
      : { code, name: code, currency: "QAR", timezone: "Asia/Qatar" },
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
  const user = await publicUser(req.hrUser);
  const viewing = req.country
    ? {
        code: req.country.code,
        name: req.country.names?.en || req.country.code,
        currency: req.country.currency,
        timezone: req.country.timezone,
      }
    : user.country;
  let countries = [];
  if (req.hrUser.role === "head_office") {
    countries = (await registry.listActiveCountries()).map((c) => ({ code: c.code, name: c.names?.en || c.code }));
  }
  res.json({ user, viewing, countries });
});

/** POST /auth/password { current, next } */
const changePassword = handler(async (req, res) => {
  const current = str(req.body?.current, { maxLength: 200 });
  const next = str(req.body?.next, { maxLength: 200 });
  if (!next || next.length < MIN_PASSWORD) {
    throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
  }
  const user = await HrUser.findById(req.hrUser._id).select("+password");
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

/** A manager hands out manager and officer logins; head office is head office's. */
function roleAllowed(req, role) {
  if (!HR_ROLES.includes(role)) return false;
  return role !== "head_office" || req.hrUser.role === "head_office";
}

const listUsers = handler(async (_req, res) => {
  const users = await HrUser.find({}).sort({ createdAt: 1 });
  res.json({ users: users.map(listed) });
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
    throw refuse(409, "EMAIL_TAKEN", "An HR login with that email already exists");
  }
  let user;
  try {
    user = await HrUser.create({ name, email, role, password: await hashPassword(password), countryCode: cc() });
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, "EMAIL_TAKEN", "An HR login with that email already exists");
    throw err;
  }
  await audit(req, "user.created", { subject: email, detail: { role } });
  res.status(201).json({ user: listed(user) });
});

const updateUser = handler(async (req, res) => {
  const user = await HrUser.findById(req.params.id);
  if (!user) throw refuse(404, "NOT_FOUND", "That HR login was not found");
  const isSelf = String(user._id) === String(req.hrUser._id);
  const changes = {};

  if (req.body?.name !== undefined) {
    const name = str(req.body.name, { maxLength: 120 }).trim();
    if (!name) throw refuse(400, "MISSING", "A name is needed");
    user.name = name;
    changes.name = name;
  }
  if (req.body?.role !== undefined && req.body.role !== user.role) {
    if (isSelf) throw refuse(400, "OWN_ROLE", "You cannot change your own role");
    if (!roleAllowed(req, req.body.role) || !roleAllowed(req, user.role)) {
      throw refuse(400, "BAD_ROLE", "That role cannot be given here");
    }
    user.role = req.body.role;
    changes.role = user.role;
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
  res.json({ user: listed(user) });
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
