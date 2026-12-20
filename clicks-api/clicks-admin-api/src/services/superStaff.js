/**
 * Head office (Super Admin only): the staff logins of all three kinds, in
 * every country, and the countries each one works in.
 *
 *   admin    the admin website and the Sanad Admin app
 *   finance  the finance portal and the Sanad Finance app
 *   hr       the HR portal
 *
 * Each kind is its own account (one row per person per portal). A row holds
 * `access: [{countryCode, role}]`, home first (services/staffAccess.js). A
 * Super Admin and an HR head office login have no list: they reach every
 * country. Finance has no such login.
 *
 * Everything here runs unscoped: head office sees every country's rows,
 * whichever country the Super Admin's own request happens to be in. Every
 * change is written to the admin audit log, one row per affected country.
 */
const { Admin, FinanceUser, HrUser } = require("../../../clicks-shared/models");
const {
  DEFAULT_COUNTRY_CODE,
  listCountries,
  normalizeCode,
} = require("../../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { str, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const {
  KINDS,
  GLOBAL_ROLES,
  isGlobal,
  accessOf,
  roleIn,
  cleanAccess,
  applyAccess,
  inCountryFilter,
  withInCountry,
} = require("../../../clicks-shared/services/staffAccess");
const { hashPassword } = require("../utils/authUtils");

const MODELS = { admin: Admin, finance: FinanceUser, hr: HrUser };
const ENTITY = { admin: "Admin", finance: "FinanceUser", hr: "HrUser" };
const KIND_ORDER = { admin: 0, finance: 1, hr: 2 };
const SELECT = {
  admin:
    "firstName lastName email phone role countryCode access isActive createdAt lastLoginAt mustChangePassword twoStep.enabledAt",
  finance: "name email phone role countryCode access isActive createdAt lastLoginAt",
  hr: "name email role countryCode access isActive createdAt lastLoginAt twoStep.enabledAt",
};
const SEARCH_FIELDS = {
  admin: ["firstName", "lastName", "email", "phone"],
  finance: ["name", "email", "phone"],
  hr: ["name", "email"],
};

/** A first password: the same length every portal asks for when one is chosen. */
const MIN_PASSWORD = 10;
const MAX_PASSWORD = 200;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function refuse(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

const isId = (value) => /^[0-9a-f]{24}$/i.test(String(value || ""));
const fullName = (first, last) => `${first || ""} ${last || ""}`.trim();
// Accounts made by the set-up scripts: their passwords are written in the code.
const isSeedAccount = (email) => /@clicks\.local$/i.test(String(email || ""));

function kindOf(raw) {
  const kind = String(raw || "").trim().toLowerCase();
  if (!KINDS.includes(kind)) throw refuse(400, "KIND_INVALID", "Choose admin, finance or hr");
  return kind;
}

/** What head office is told about one login. */
function shape(kind, row) {
  const global = isGlobal(kind, row);
  const list = accessOf(kind, row);
  const out = {
    kind,
    id: String(row._id),
    name: kind === "admin" ? fullName(row.firstName, row.lastName) : row.name || "",
    email: row.email || "",
    phone: row.phone || "",
    active: row.isActive !== false,
    global,
    role: global ? GLOBAL_ROLES[kind] : list[0]?.role || row.role || "",
    countries: global ? [] : list.map((a) => ({ code: a.countryCode, role: a.role })),
    last_sign_in: row.lastLoginAt || null,
    added: row.createdAt || null,
    seed_account: isSeedAccount(row.email),
    // The finance portal has no two-step sign-in; only admin logins are asked for a new password.
    two_step: kind === "finance" ? null : Boolean(row.twoStep?.enabledAt),
    new_password_asked: kind === "admin" ? row.mustChangePassword === true : null,
  };
  if (kind === "admin") {
    out.firstName = row.firstName || "";
    out.lastName = row.lastName || "";
  }
  return out;
}

/** The part of a login an access change is about, for the audit log. */
const accessView = (kind, row) => {
  const p = shape(kind, row);
  return { global: p.global, role: p.role, countries: p.countries };
};

/**
 * The countries a change touches: every country on the list before and
 * after. A global login has no list; its change is filed under its home.
 */
function affectedCountries(...views) {
  const codes = new Set();
  for (const view of views) for (const c of view?.countries || []) codes.add(c.code);
  return [...codes];
}

async function readRow(kind, id) {
  if (!isId(id)) throw refuse(404, "NOT_FOUND", "That person was not found");
  const row = await runUnscoped(() => MODELS[kind].findById(id).select(SELECT[kind]).lean());
  if (!row) throw refuse(404, "NOT_FOUND", "That person was not found");
  return row;
}

/** Throws unless another switched-on Super Admin remains besides `row`. */
async function keepOneSuperAdmin(row, message) {
  const others = await runUnscoped(() =>
    Admin.countDocuments({ role: GLOBAL_ROLES.admin, isActive: { $ne: false }, _id: { $ne: row._id } })
  );
  if (!others) throw refuse(400, "LAST_SUPER_ADMIN", message);
}

function checkPassword(raw) {
  const password = str(raw, { maxLength: MAX_PASSWORD + 1 });
  if (password.length < MIN_PASSWORD) {
    throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
  }
  if (password.length > MAX_PASSWORD) throw refuse(400, "WEAK_PASSWORD", "That password is too long");
  return password;
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

/** Every country, for the website's filters and pickers. */
async function countriesList() {
  const all = await runUnscoped(() => listCountries());
  return all.map((c) => ({
    code: c.code,
    name: { en: c.names?.en || c.code, ar: c.names?.ar || "" },
    active: c.active === true,
  }));
}

/**
 * GET /api/super/people?kind=&country=&q=
 * Everyone of every kind (or one kind), optionally only those who work in a
 * country (global logins left out then), and matching every word of `q`.
 */
async function listPeople(query = {}) {
  const kinds = query.kind ? [kindOf(query.kind)] : KINDS;
  const code = normalizeCode(query.country);
  const words = String(query.q || "")
    .trim()
    .slice(0, 80)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .map((w) => new RegExp(escapeRegex(w), "i"));

  const people = [];
  for (const kind of kinds) {
    const parts = [];
    if (code) {
      parts.push(inCountryFilter(code));
      if (GLOBAL_ROLES[kind]) parts.push({ role: { $ne: GLOBAL_ROLES[kind] } });
    }
    for (const rx of words) parts.push({ $or: SEARCH_FIELDS[kind].map((f) => ({ [f]: rx })) });
    const filter = parts.length ? { $and: parts } : {};
    const rows = await runUnscoped(() => MODELS[kind].find(filter).select(SELECT[kind]).lean());
    people.push(...rows.map((row) => shape(kind, row)));
  }
  people.sort(
    (a, b) =>
      Number(b.global) - Number(a.global) ||
      a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
  );
  return { people, countries: await countriesList() };
}

// ---------------------------------------------------------------------------
// Adding a login
// ---------------------------------------------------------------------------

async function emailTaken(kind, email) {
  // Admin rows from before were not always lower-cased: matched as the admin's own form does.
  const match = kind === "admin" ? { email: new RegExp(`^${escapeRegex(email)}$`, "i") } : { email };
  return Boolean(await runUnscoped(() => MODELS[kind].exists(match)));
}

/**
 * POST /api/super/people
 * { kind, name | firstName+lastName, email, phone, password, global?, countries: [{code, role}] }
 * Returns { person, audit: [{countryCode, changes}] }.
 */
async function createPerson(body = {}) {
  const kind = kindOf(body.kind);
  const email = normaliseEmail(body.email);
  if (!EMAIL.test(email)) throw refuse(400, "EMAIL_INVALID", "Type a working email address");
  const phone = str(body.phone, { maxLength: 40 }).trim();
  const password = checkPassword(body.password);
  const global = body.global === true;
  if (global && !GLOBAL_ROLES[kind]) {
    throw refuse(400, "ACCESS_INVALID", "A finance login works in chosen countries: tick at least one");
  }

  const row = { email, password: hashPassword(password), isActive: true };
  if (kind === "admin") {
    row.firstName = str(body.firstName, { maxLength: 80 }).trim();
    row.lastName = str(body.lastName, { maxLength: 80 }).trim();
    if (!row.firstName || !row.lastName) throw refuse(400, "MISSING", "A first and a last name are needed");
    if (!phone) throw refuse(400, "MISSING", "A phone number is needed");
    row.phone = phone;
    // They choose their own password at the first sign-in.
    row.mustChangePassword = true;
  } else {
    row.name =
      str(body.name, { maxLength: 120 }).trim() ||
      fullName(str(body.firstName, { maxLength: 60 }).trim(), str(body.lastName, { maxLength: 60 }).trim());
    if (!row.name) throw refuse(400, "MISSING", "A name is needed");
    if (kind === "finance") row.phone = phone;
  }

  if (global) {
    row.role = GLOBAL_ROLES[kind];
    // Home on the record only: a global login works from head office.
    const first = Array.isArray(body.countries) && body.countries.length ? await cleanAccess(kind, body.countries) : null;
    row.countryCode = first ? first[0].countryCode : DEFAULT_COUNTRY_CODE;
  } else {
    applyAccess(kind, row, await cleanAccess(kind, body.countries));
  }

  if (await emailTaken(kind, email)) {
    throw refuse(409, "EMAIL_TAKEN", `A ${kind === "admin" ? "admin-site" : kind === "hr" ? "HR" : "finance"} login with that email already exists`);
  }
  if (kind === "hr") await require("./hr/common").ensureIndexes();

  let made;
  try {
    // countryCode is set above, so the model's own stamp is never needed.
    made = await runUnscoped(() => MODELS[kind].create(row));
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, "EMAIL_TAKEN", "A login with that email already exists");
    throw err;
  }
  const person = shape(kind, made.toObject());
  const after = { kind, name: person.name, email: person.email, ...accessView(kind, made.toObject()) };
  const codes = affectedCountries(after);
  return {
    person,
    audit: (codes.length ? codes : [made.countryCode || DEFAULT_COUNTRY_CODE]).map((countryCode) => ({
      countryCode,
      entityType: ENTITY[kind],
      entityId: made._id,
      changes: { before: null, after },
    })),
  };
}

// ---------------------------------------------------------------------------
// Countries and roles
// ---------------------------------------------------------------------------

/**
 * PUT /api/super/people/:kind/:id/access { global?, countries: [{code, role}] }
 * A Super Admin made or unmade is signed out (their sign-in carries the role).
 */
async function setAccess(rawKind, id, body = {}, actorId) {
  const kind = kindOf(rawKind);
  const before = await readRow(kind, id);
  const global = body.global === true;
  if (global && !GLOBAL_ROLES[kind]) {
    throw refuse(400, "ACCESS_INVALID", "A finance login works in chosen countries: tick at least one");
  }
  const wasGlobal = isGlobal(kind, before);
  if (kind === "admin" && String(id) === String(actorId) && !global) {
    throw refuse(400, "NOT_YOURSELF", "You cannot take your own head office access away");
  }
  if (kind === "admin" && wasGlobal && !global && before.isActive !== false) {
    await keepOneSuperAdmin(before, "This is the only Super Admin still on. Add another before changing this one.");
  }

  const update = {};
  if (global) {
    update.$set = { role: GLOBAL_ROLES[kind] };
    update.$unset = { access: 1 };
  } else {
    update.$set = applyAccess(kind, {}, await cleanAccess(kind, body.countries));
  }
  if (kind === "admin" && wasGlobal !== global) update.$inc = { authTokenVersion: 1 };

  const after = await runUnscoped(() =>
    MODELS[kind].findByIdAndUpdate(before._id, update, { new: true, runValidators: true }).select(SELECT[kind]).lean()
  );
  if (!after) throw refuse(404, "NOT_FOUND", "That person was not found");
  const was = accessView(kind, before);
  const now = accessView(kind, after);
  const codes = affectedCountries(was, now);
  return {
    person: shape(kind, after),
    audit: (codes.length ? codes : [after.countryCode || DEFAULT_COUNTRY_CODE]).map((countryCode) => ({
      countryCode,
      entityType: ENTITY[kind],
      entityId: after._id,
      changes: { before: was, after: now, kind, email: after.email },
    })),
  };
}

// ---------------------------------------------------------------------------
// Switching off and on
// ---------------------------------------------------------------------------

/** POST /api/super/people/:kind/:id/active { active } : off signs the person out at once. */
async function setActive(rawKind, id, body = {}, actorId) {
  const kind = kindOf(rawKind);
  if (typeof body.active !== "boolean") throw refuse(400, "ACTIVE_INVALID", "Say active: true or false");
  const on = body.active;
  const before = await readRow(kind, id);
  if (!on && kind === "admin" && String(id) === String(actorId)) {
    throw refuse(400, "NOT_YOURSELF", "You cannot switch your own account off");
  }
  if (!on && kind === "admin" && isGlobal(kind, before) && before.isActive !== false) {
    await keepOneSuperAdmin(before, "This is the only Super Admin still on. Add another before switching this one off.");
  }
  const ends = kind === "admin" ? { authTokenVersion: 1 } : { sessionVersion: 1 };
  const update = on ? { $set: { isActive: true } } : { $set: { isActive: false }, $inc: ends };
  const after = await runUnscoped(() =>
    MODELS[kind].findByIdAndUpdate(before._id, update, { new: true }).select(SELECT[kind]).lean()
  );
  if (!after) throw refuse(404, "NOT_FOUND", "That person was not found");
  const codes = affectedCountries(accessView(kind, after));
  return {
    person: shape(kind, after),
    audit: (codes.length ? codes : [after.countryCode || DEFAULT_COUNTRY_CODE]).map((countryCode) => ({
      countryCode,
      entityType: ENTITY[kind],
      entityId: after._id,
      changes: { before: { active: before.isActive !== false }, after: { active: on }, kind, email: after.email },
    })),
  };
}

// ---------------------------------------------------------------------------
// A new password
// ---------------------------------------------------------------------------

/**
 * POST /api/super/people/:kind/:id/password { password }
 * Ends every sign-in made before. An admin login then chooses its own
 * password at the next sign-in.
 */
async function setPassword(rawKind, id, body = {}, actorId) {
  const kind = kindOf(rawKind);
  const password = checkPassword(body.password);
  const before = await readRow(kind, id);
  if (kind === "admin" && String(id) === String(actorId)) {
    throw refuse(400, "NOT_YOURSELF", "Change your own password from your own sign-in, not from here");
  }
  const update =
    kind === "admin"
      ? { $set: { password: hashPassword(password), mustChangePassword: true }, $inc: { authTokenVersion: 1 } }
      : { $set: { password: hashPassword(password) }, $inc: { sessionVersion: 1 } };
  await runUnscoped(() => MODELS[kind].updateOne({ _id: before._id }, update));
  const codes = affectedCountries(accessView(kind, before));
  return {
    ok: true,
    audit: (codes.length ? codes : [before.countryCode || DEFAULT_COUNTRY_CODE]).map((countryCode) => ({
      countryCode,
      entityType: ENTITY[kind],
      entityId: before._id,
      changes: {
        before: { password: "old" },
        after: { password: "set by head office", sessions: "ended" },
        kind,
        email: before.email,
      },
    })),
  };
}

// ---------------------------------------------------------------------------
// Who works in a country (head office's counts)
// ---------------------------------------------------------------------------

/**
 * The admin-site logins that work in a country, each with `roleHere`, its
 * role there. Super Admins are left out (they are head office's). A login
 * that works in several countries is counted in each of them.
 */
async function adminsWorkingIn(code, { activeOnly = true, select = "" } = {}) {
  const filter = { role: { $ne: GLOBAL_ROLES.admin } };
  if (activeOnly) filter.isActive = { $ne: false };
  const fields = `${select} role countryCode access`.trim();
  const rows = await runUnscoped(() => Admin.find(withInCountry(filter, code)).select(fields).lean());
  return rows
    .map((row) => ({ ...row, roleHere: roleIn("admin", row, code) }))
    .filter((row) => row.roleHere);
}

module.exports = {
  listPeople,
  createPerson,
  setAccess,
  setActive,
  setPassword,
  adminsWorkingIn,
  shape,
  MIN_PASSWORD,
};
