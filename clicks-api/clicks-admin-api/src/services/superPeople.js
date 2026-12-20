/**
 * Head office: finding a person or a job in any country, who can sign in
 * where, and the running costs head office keeps per country.
 *
 * Search and the access list only read. Running costs are the one thing
 * head office writes here; each row belongs to one country and one month.
 */
const {
  Admin,
  Customer,
  CountryCost,
  FinanceUser,
  HrUser,
  Job,
  Technician,
} = require("../../../clicks-shared/models");
const { getCountry } = require("../../../clicks-shared/services/countryRegistry");
const { accessOf, isGlobal, roleIn } = require("../../../clicks-shared/services/staffAccess");
const { adminsWorkingIn } = require("./superStaff");
const { runInCountryScope, runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { money: moneyNow, sumUsd, countryInMonth } = require("../../../clicks-shared/services/currencyUsd");
const { eachCountry, parseOnly, head } = require("./superInsights");

const fullName = (first, last) => `${first || ""} ${last || ""}`.trim();

// ---------------------------------------------------------------------------
// Search everywhere
// ---------------------------------------------------------------------------

const MIN_SEARCH = 3;
const PER_KIND = 8;

/**
 * A customer, a technician or a job in any country, by name, phone number or
 * job reference. Every word must match. Each hit says which country it is in.
 */
async function search(query = {}) {
  const text = String(query.q || "").trim().slice(0, 80);
  if (text.length < MIN_SEARCH) return { q: text, too_short: true, min: MIN_SEARCH, customers: [], countries: [] };
  const words = text.split(/\s+/).filter(Boolean).slice(0, 5);
  const rx = words.map((w) => new RegExp(escapeRegex(w), "i"));
  const whole = new RegExp(escapeRegex(text), "i");
  const every = (fields) => ({ $and: rx.map((r) => ({ $or: fields.map((f) => ({ [f]: r })) })) });

  // A customer is one account everywhere: listed once, with where they signed up.
  const customers = await runUnscoped(() =>
    Customer.find(every(["first_name", "last_name", "phone_number", "email"]))
      .select("first_name last_name phone_number countryCode createdAt")
      .limit(PER_KIND)
      .lean()
  );
  const countries = await eachCountry(async (country) => {
    const [jobs, technicians] = await Promise.all([
      Job.find({ $or: [{ job_reference: whole }, { clientMobileNumber: whole }, every(["clientName"])] })
        .sort({ createdAt: -1 })
        .limit(PER_KIND)
        .select("job_reference clientName clientMobileNumber jobType job_status createdAt")
        .lean(),
      Technician.find(every(["firstName", "lastName", "phone", "email"]))
        .select("firstName lastName phone isActive currentStatus")
        .limit(PER_KIND)
        .lean(),
    ]);
    return {
      ...head(country),
      jobs: jobs.map((j) => ({
        id: String(j._id),
        reference: j.job_reference || String(j._id).slice(-8).toUpperCase(),
        customer: j.clientName || "",
        phone: j.clientMobileNumber || "",
        service: j.jobType || "",
        status: j.job_status,
        made: j.createdAt,
      })),
      technicians: technicians.map((t) => ({
        id: String(t._id),
        name: fullName(t.firstName, t.lastName) || "Technician",
        phone: t.phone || "",
        active: t.isActive !== false,
        status: t.currentStatus || "",
      })),
    };
  });
  return {
    q: text,
    too_short: false,
    customers: customers.map((c) => ({
      id: String(c._id),
      name: fullName(c.first_name, c.last_name),
      phone: c.phone_number,
      country: c.countryCode || "QA",
      joined: c.createdAt,
    })),
    countries: countries.filter((c) => c.jobs.length || c.technicians.length),
    found:
      customers.length + countries.reduce((n, c) => n + c.jobs.length + c.technicians.length, 0),
  };
}

// ---------------------------------------------------------------------------
// Who can sign in where
// ---------------------------------------------------------------------------

// Accounts made by the set-up scripts. Their passwords are written in the
// code, so each should be given a password of its own or switched off.
const isSeedAccount = (email) => /@clicks\.local$/i.test(String(email || ""));

const ROLE_WORDS = {
  finance: { admin: "Finance admin", operator: "Finance operator" },
  hr: { manager: "HR manager", officer: "HR officer", head_office: "HR head office" },
};

/**
 * One login as a country (or head office) lists it. `code` is the country it
 * is listed under: its role there is shown. `countries` names every country
 * it works in, with its role in each ([] for a Super Admin or HR head office).
 */
const person = (kind, code = null) => (row) => {
  const global = isGlobal(kind, row);
  const role = global || !code ? row.role : roleIn(kind, row, code) || row.role;
  return {
    id: String(row._id),
    kind,
    name: kind === "admin" ? fullName(row.firstName, row.lastName) : row.name || "",
    role: kind === "admin" ? role : ROLE_WORDS[kind][role] || `${kind === "hr" ? "HR" : "Finance"} ${role || "user"}`,
    email: row.email || "",
    active: row.isActive !== false,
    added: row.createdAt || null,
    last_sign_in: row.lastLoginAt || null,
    seed_account: isSeedAccount(row.email),
    // Admin accounts only: the finance and HR portals have their own sign-in.
    new_password_asked: kind === "admin" ? row.mustChangePassword === true : null,
    two_step: kind === "admin" ? Boolean(row.twoStep?.enabledAt) : null,
    global,
    countries: global ? [] : accessOf(kind, row).map((a) => ({ code: a.countryCode, role: a.role })),
  };
};

const ADMIN_FIELDS = "firstName lastName role email isActive createdAt lastLoginAt mustChangePassword twoStep.enabledAt countryCode access";
const PORTAL_FIELDS = "name role email isActive createdAt lastLoginAt countryCode access";
// The order Mongo sorted in before: role, then first name.
const byRoleThenName = (a, b) =>
  a.roleHere < b.roleHere ? -1 : a.roleHere > b.roleHere ? 1 : a.firstName < b.firstName ? -1 : a.firstName > b.firstName ? 1 : 0;

async function access() {
  const [headOffice, hrHeadOffice] = await Promise.all([
    runUnscoped(() => Admin.find({ role: "Super Admin" }).select(ADMIN_FIELDS).lean()),
    runUnscoped(() => HrUser.find({ role: "head_office" }).select(PORTAL_FIELDS).sort({ name: 1 }).lean()),
  ]);
  const countries = await eachCountry(async (country) => {
    // Inside the country's scope the finance and HR lists already include
    // the logins that work here from another home country.
    const [admins, finance, hr] = await Promise.all([
      adminsWorkingIn(country.code, { activeOnly: false, select: ADMIN_FIELDS }),
      FinanceUser.find({}).select(PORTAL_FIELDS).sort({ name: 1 }).lean(),
      HrUser.find({ role: { $ne: "head_office" } }).select(PORTAL_FIELDS).sort({ name: 1 }).lean(),
    ]);
    const people = [
      ...admins.sort(byRoleThenName).map(person("admin", country.code)),
      ...finance.map(person("finance", country.code)),
      ...hr.map(person("hr", country.code)),
    ];
    return { ...head(country), people, active: people.filter((p) => p.active).length };
  });
  const top = [...headOffice.map(person("admin")), ...hrHeadOffice.map(person("hr"))];
  // A login that works in several countries is listed in each, counted once.
  const everyone = [
    ...new Map([...top, ...countries.flatMap((c) => c.people)].map((p) => [`${p.kind}:${p.id}`, p])).values(),
  ];
  return {
    at: new Date().toISOString(),
    // Sign-ins are recorded from the day this list was added.
    recorded_since: "2026-11-26",
    head_office: top,
    countries,
    counts: {
      people: everyone.length,
      active: everyone.filter((p) => p.active).length,
      seed_accounts: everyone.filter((p) => p.seed_account && p.active).length,
    },
  };
}

// ---------------------------------------------------------------------------
// Running costs per country
// ---------------------------------------------------------------------------

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const thisMonth = () => new Date().toISOString().slice(0, 7);
const monthOf = (raw) => (MONTH.test(String(raw || "")) ? String(raw) : thisMonth());

/** One country's running costs for a month (inside that country's scope). */
async function costsOf(country, month) {
  // A month's costs at that month's dollar rate.
  const money = (value) => moneyNow(value, countryInMonth(country, month));
  const rows = await CountryCost.find({ month }).sort({ createdAt: 1 }).lean();
  const total = rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);
  return {
    ...head(country),
    total: money(total),
    rows: rows.map((r) => ({
      id: String(r._id),
      category: r.category,
      amount: money(Number(r.amount) || 0),
      note: r.note || "",
      added_by: r.created_by_name || "",
      added: r.createdAt,
    })),
  };
}

/** The sum only, for the profit and loss (inside the country's scope). */
async function costTotal(month) {
  const rows = await CountryCost.aggregate([{ $match: { month } }, { $group: { _id: null, total: { $sum: "$amount" } } }]);
  return rows[0]?.total || 0;
}

async function costs(query = {}) {
  const month = monthOf(query.month);
  const countries = await eachCountry((country) => costsOf(country, month), { only: parseOnly(query.countries) });
  const total = sumUsd(countries.map((c) => c.total));
  return { month, categories: CountryCost.CATEGORIES, total: { usd: total.usd, complete: total.complete }, countries };
}

/** Adds a cost to one country's month. Answers `{ error }` for a bad request. */
async function addCost(code, body = {}, admin = {}) {
  const country = await runUnscoped(() => getCountry(String(code || "").toUpperCase()));
  if (!country) return { error: "That country does not exist", status: 404 };
  const month = String(body.month || "");
  if (!MONTH.test(month)) return { error: "The month must look like 2026-11" };
  if (!CountryCost.CATEGORIES.includes(body.category)) return { error: "Choose what the cost is for" };
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return { error: "The amount must be more than zero" };
  const note = String(body.note || "").trim().slice(0, 200);
  const row = await runInCountryScope(country, () =>
    CountryCost.create({
      countryCode: country.code,
      month,
      category: body.category,
      amount: Math.round(amount * 100) / 100,
      note,
      created_by: admin.id || null,
      created_by_name: admin.name || "",
    })
  );
  return { id: String(row._id), country: country.code, month };
}

async function removeCost(id) {
  if (!/^[0-9a-f]{24}$/i.test(String(id || ""))) return { error: "That cost does not exist", status: 404 };
  const row = await runUnscoped(() => CountryCost.findByIdAndDelete(id));
  if (!row) return { error: "That cost does not exist", status: 404 };
  return { id: String(row._id), country: row.countryCode, month: row.month, amount: row.amount, category: row.category };
}

/** Head office asks one admin (or takes the request back) to choose a new password at their next sign-in. */
async function askNewPassword(id, on) {
  if (!/^[0-9a-f]{24}$/i.test(String(id || ""))) return { error: "That person does not exist", status: 404 };
  const row = await runUnscoped(() =>
    Admin.findByIdAndUpdate(id, { $set: { mustChangePassword: on === true } }, { new: true })
      .select("firstName lastName email countryCode mustChangePassword")
      .lean()
  );
  if (!row) return { error: "That person does not exist", status: 404 };
  return { id: String(row._id), name: fullName(row.firstName, row.lastName), country: row.countryCode || "QA", asked: row.mustChangePassword === true };
}

/** Head office asks every switched-on set-up account at once. */
async function askSeedAccounts() {
  const rows = await runUnscoped(() => Admin.find({ isActive: { $ne: false } }).select("email").lean());
  const ids = rows.filter((r) => isSeedAccount(r.email)).map((r) => r._id);
  if (ids.length) await runUnscoped(() => Admin.updateMany({ _id: { $in: ids } }, { $set: { mustChangePassword: true } }));
  return { asked: ids.length };
}

/** Turns off another Super Admin's two-step sign-in (their phone is lost). Never your own. */
async function resetTwoStep(id, byId) {
  if (!/^[0-9a-f]{24}$/i.test(String(id || ""))) return { error: "That person does not exist", status: 404 };
  if (String(id) === String(byId)) {
    return { error: "Turn your own two-step sign-in off with a code from your app", status: 400 };
  }
  const row = await runUnscoped(() =>
    Admin.findByIdAndUpdate(
      id,
      { $set: { "twoStep.secret": null, "twoStep.pending": null, "twoStep.enabledAt": null, "twoStep.lastCounter": null } },
      { new: true }
    )
      .select("firstName lastName countryCode")
      .lean()
  );
  if (!row) return { error: "That person does not exist", status: 404 };
  return { id: String(row._id), name: fullName(row.firstName, row.lastName), country: row.countryCode || "QA" };
}

module.exports = {
  search,
  access,
  costs,
  costsOf,
  costTotal,
  addCost,
  removeCost,
  askNewPassword,
  askSeedAccounts,
  resetTwoStep,
  MIN_SEARCH,
};
