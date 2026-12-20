/**
 * Finance and HR logins that work in several countries (16 Dec 2026).
 *
 * A login holds a list of countries with a role in each
 * (clicks-shared/services/staffAccess.js). Here:
 *  - finance: the sign-in answer lists the markets; X-Country picks the
 *    market of a request; the role is the one in that market; a market not
 *    on the list is refused; taking a market off the list counts from the
 *    next request; finance people's names still show;
 *  - the finance phone alerts: a person in two markets hears from both, each
 *    alert named with its market;
 *  - HR: /me lists the countries; x-hr-country picks one of them; the role
 *    is the one there; head office changes its password while looking at
 *    another country;
 *  - the admin site's Finance Users and HR Users pages, and the HR portal's
 *    own logins page: a country's admins change a multi-country person's
 *    role for their own country only, and leave the rest to head office.
 * Every person here is made up.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedTechnician, seedCompletedJob } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const watcher = require("../../clicks-admin-api/src/services/financeAlertWatcher");
const { generateAccessToken } = require("../../clicks-admin-api/src/utils/authUtils");

const { Admin, Country, FinanceDevice, FinanceUser, HrUser, Job, MoneyRequest, Refund } = models;

const PASSWORD = "staff-countries-pass-1";
const TOKEN_A = "fcm-finance-multi-en-aaaaaaaa-0001";
const TOKEN_B = "fcm-finance-qa-only-bbbbbbbb-0002";
const TOKEN_C = "fcm-finance-eg-only-cccccccc-0003";
const TOKEN_D = "fcm-finance-multi-ar-dddddddd-0004";

let app;
let seq = 0;

beforeAll(async () => {
  await connectTestDb();
  process.env.HR_TWO_STEP = "optional";
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await registry.seedStagingMarkets();
  await Country.updateOne({ code: "EG" }, { $set: { active: true } });
  registry.clearCountryCache();
  process.env.HR_TWO_STEP = "optional";
});

const qatarDay = (at = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

// ---------------------------------------------------------------- people

async function financeLogin({ name, role = "operator", countryCode = "QA", access } = {}) {
  seq += 1;
  return FinanceUser.create({
    name: name || `Finance ${seq}`,
    email: `finance-${seq}@test.local`,
    phone: `+9747770${String(1000 + seq)}`,
    password: bcrypt.hashSync(PASSWORD, 4),
    role,
    countryCode,
    ...(access ? { access } : {}),
    isActive: true,
  });
}

/** Admin in Qatar, operator in Egypt: the home (first entry) is Qatar. */
const qatarAdminEgyptOperator = (extra = {}) =>
  financeLogin({
    name: "Maryam Books",
    role: "admin",
    countryCode: "QA",
    access: [
      { countryCode: "QA", role: "admin" },
      { countryCode: "EG", role: "operator" },
    ],
    ...extra,
  });

async function hrLogin({ name, role = "officer", countryCode = "QA", access } = {}) {
  seq += 1;
  return HrUser.create({
    name: name || `HR ${seq}`,
    email: `hr-${seq}@test.local`,
    password: bcrypt.hashSync(PASSWORD, 4),
    role,
    countryCode,
    ...(access ? { access } : {}),
  });
}

/** Manager in Qatar, officer in Egypt. */
const qatarManagerEgyptOfficer = () =>
  hrLogin({
    name: "Noura People",
    role: "manager",
    countryCode: "QA",
    access: [
      { countryCode: "QA", role: "manager" },
      { countryCode: "EG", role: "officer" },
    ],
  });

async function staff(role, countryCode = "QA") {
  seq += 1;
  return Admin.create({
    firstName: role.split(" ")[0],
    lastName: `Tester${seq}`,
    role,
    countryCode,
    email: `staff-${seq}@test.local`,
    phone: `+9746660${String(1000 + seq)}`,
    password: "x".repeat(20),
    isActive: true,
  });
}

const asAdmin = (admin, country) => ({
  Authorization: `Bearer ${generateAccessToken({
    id: String(admin._id),
    role: admin.role,
    email: admin.email,
    authTokenVersion: 0,
  })}`,
  ...(country ? { "X-Country": country } : {}),
});

const asHr = (user, country) => ({
  Authorization: `Bearer ${hrAuth.tokenFor(user)}`,
  ...(country ? { "x-hr-country": country } : {}),
});

async function financeSignIn(user) {
  const res = await request(app).post("/api/finance/auth/login").send({ email: user.email, password: PASSWORD });
  expect(res.status).toBe(200);
  return res.body;
}

const asFinance = (token, country) => ({
  Authorization: `Bearer ${token}`,
  ...(country ? { "X-Country": country } : {}),
});

// ================================================================ finance

describe("a finance login in two countries", () => {
  test("sign-in lists both markets; X-Country picks one and the role is the one there", async () => {
    const user = await qatarAdminEgyptOperator();
    const signedIn = await financeSignIn(user);

    // A sign-in starts at home.
    expect(signedIn.user.role).toBe("admin");
    expect(signedIn.market).toMatchObject({ code: "QA", currency: "QAR" });
    expect(signedIn.markets).toEqual([
      expect.objectContaining({ code: "QA", role: "admin", home: true, currency: "QAR", name: { en: "Qatar", ar: "قطر" } }),
      expect.objectContaining({ code: "EG", role: "operator", home: false, currency: "EGP", name: { en: "Egypt", ar: "مصر" } }),
    ]);

    const token = signedIn.accessToken;
    const home = await request(app).get("/api/finance/me").set(asFinance(token));
    expect(home.status).toBe(200);
    expect([home.body.market.code, home.body.user.role]).toEqual(["QA", "admin"]);
    expect(home.body.markets.map((m) => [m.code, m.role])).toEqual([
      ["QA", "admin"],
      ["EG", "operator"],
    ]);

    const egypt = await request(app).get("/api/finance/me").set(asFinance(token, "EG"));
    expect(egypt.status).toBe(200);
    expect(egypt.body.market).toMatchObject({ code: "EG", currency: "EGP" });
    expect(egypt.body.user.role).toBe("operator");

    // A finance-admin page: open in Qatar, where they are admin; refused in Egypt.
    expect((await request(app).get("/api/finance/payroll").set(asFinance(token, "QA"))).status).toBe(200);
    const refused = await request(app).get("/api/finance/payroll").set(asFinance(token, "EG"));
    expect(refused.status).toBe(403);

    // A country not on the list.
    const elsewhere = await request(app).get("/api/finance/me").set(asFinance(token, "AE"));
    expect([elsewhere.status, elsewhere.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
    expect(elsewhere.body.message).toBe("You do not work in that country");
  });

  test("each request keeps that market's books, and taking a market away counts from the next request", async () => {
    const user = await qatarAdminEgyptOperator();
    const token = (await financeSignIn(user)).accessToken;
    const today = qatarDay();
    const deposit = (country, amount) =>
      request(app)
        .post("/api/finance/cashbox/movements")
        .set(asFinance(token, country))
        .send({ type: "deposit", amount, date: today, reference: `dep-${country}` });
    expect((await deposit("EG", 700)).status).toBe(201);
    expect((await deposit("QA", 300)).status).toBe(201);

    const box = async (headers) => (await request(app).get("/api/finance/cashbox").set(headers)).body.movements;
    const inEgypt = await box(asFinance(token, "EG"));
    expect(inEgypt.map((m) => [m.reference, m.by])).toEqual([["dep-EG", "Maryam Books"]]);
    const inQatar = await box(asFinance(token));
    expect(inQatar.map((m) => m.reference)).toEqual(["dep-QA"]);

    // Head office takes Egypt off the list: the very next request is refused.
    await FinanceUser.updateOne({ _id: user._id }, { $set: { access: [{ countryCode: "QA", role: "admin" }] } });
    const after = await request(app).get("/api/finance/cashbox").set(asFinance(token, "EG"));
    expect([after.status, after.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
    expect((await request(app).get("/api/finance/me").set(asFinance(token))).body.markets.map((m) => m.code)).toEqual(["QA"]);

    // Egypt's own finance person still sees who made the deposit.
    const egyptOnly = await financeLogin({ name: "Karim Books", countryCode: "EG" });
    const egyptToken = (await financeSignIn(egyptOnly)).accessToken;
    const seen = await box(asFinance(egyptToken));
    expect(seen.map((m) => [m.reference, m.by])).toEqual([["dep-EG", "Maryam Books"]]);
    // And cannot borrow Qatar's books.
    const borrowed = await request(app).get("/api/finance/cashbox").set(asFinance(egyptToken, "QA"));
    expect([borrowed.status, borrowed.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
  });

  test("a finance person's name shows on the jobs of each of their markets", async () => {
    const user = await qatarAdminEgyptOperator();
    const token = (await financeSignIn(user)).accessToken;
    const tech = await seedTechnician({ email: "tech-eg@test.local", phone: "+97455501234" });
    const job = await seedCompletedJob({ technician: tech });
    await Job.collection.updateOne({ _id: job._id }, { $set: { countryCode: "EG" } });

    // Not Qatar's job.
    const fromQatar = await request(app)
      .post(`/api/finance/jobs/${job._id}/issues`)
      .set(asFinance(token))
      .send({ type: "missing_manual_invoice" });
    expect(fromQatar.status).toBe(404);

    const flagged = await request(app)
      .post(`/api/finance/jobs/${job._id}/issues`)
      .set(asFinance(token, "EG"))
      .send({ type: "missing_manual_invoice" });
    expect(flagged.status).toBe(200);
    expect(flagged.body.openIssues[0].raised_by).toMatchObject({ name: "Maryam Books" });
  });

  test("a single-country finance login works as before", async () => {
    const user = await financeLogin({ role: "operator", countryCode: "EG" });
    const signedIn = await financeSignIn(user);
    expect(signedIn.market.code).toBe("EG");
    expect(signedIn.markets.map((m) => [m.code, m.role, m.home])).toEqual([["EG", "operator", true]]);
    const me = await request(app).get("/api/finance/me").set(asFinance(signedIn.accessToken));
    expect([me.body.market.code, me.body.user.role]).toEqual(["EG", "operator"]);
    expect((await request(app).get("/api/finance/payroll").set(asFinance(signedIn.accessToken))).status).toBe(403);
  });
});

// ======================================================== finance alerts

describe("finance phone alerts for a person in two markets", () => {
  function stubSender() {
    const messages = [];
    const send = async (tokens, message) => {
      messages.push({ tokens: [...tokens], ...message });
      return { sent: tokens.length, invalid: [] };
    };
    return { send, messages };
  }

  test("each market's alerts reach them, named with the market; single-market phones are as before", async () => {
    const multi = await qatarAdminEgyptOperator();
    const qatarOnly = await financeLogin({ role: "operator", countryCode: "QA" });
    const egyptOnly = await financeLogin({ role: "admin", countryCode: "EG" });
    // The phone was registered from Qatar: it still hears Egypt.
    await FinanceDevice.create({ financeUser: multi._id, token: TOKEN_A, platform: "android", countryCode: "QA" });
    await FinanceDevice.create({ financeUser: multi._id, token: TOKEN_D, platform: "android", countryCode: "QA", language: "ar" });
    await FinanceDevice.create({ financeUser: qatarOnly._id, token: TOKEN_B, platform: "android", countryCode: "QA" });
    await FinanceDevice.create({ financeUser: egyptOnly._id, token: TOKEN_C, platform: "android", countryCode: "EG" });

    const tech = await seedTechnician({ firstName: "Khalid", lastName: "Hassan" });
    const [qaRequest, egRequest] = await MoneyRequest.insertMany([
      { number: 501, technician_id: tech._id, purpose: "job_part", amount_requested: 350, status: "waiting", countryCode: "QA" },
      { number: 502, technician_id: tech._id, purpose: "job_part", amount_requested: 200, status: "waiting", countryCode: "EG" },
    ]);
    const [egRefund] = await Refund.insertMany([
      {
        kind: "membership",
        amount: 150,
        currency: "EGP",
        reason: "Cancelled",
        status: "requested",
        requested_by: { type: "admin", name: "Omar Admin" },
        countryCode: "EG",
      },
    ]);
    const { send, messages } = stubSender();

    const out = await watcher.watchFinanceAlerts({ send });
    expect(out.pushed).toEqual(
      expect.arrayContaining([
        { kind: "money_request", market: "QA", events: 1, to: 3, sent: 3 },
        { kind: "money_request", market: "EG", events: 1, to: 3, sent: 3 },
        // Refunds go to the market's finance admins: the two-market person is an operator in Egypt.
        { kind: "refund", market: "EG", events: 1, to: 1, sent: 1 },
      ])
    );

    const to = (token, type, id) => messages.filter((m) => m.tokens.includes(token) && m.data.type === type && m.data.id === String(id));
    // The two-market person: every title names its market, in each phone's language.
    expect(to(TOKEN_A, "money_request", qaRequest._id)[0].notification.title).toBe("Qatar · New money request · QAR 350");
    expect(to(TOKEN_A, "money_request", egRequest._id)[0].notification.title).toBe("Egypt · New money request · EGP 200");
    expect(to(TOKEN_A, "money_request", egRequest._id)[0].data).toEqual({ type: "money_request", id: String(egRequest._id), country: "EG" });
    expect(to(TOKEN_D, "money_request", egRequest._id)[0].notification.title).toBe("مصر · طلب مبلغ جديد · ٢٠٠ ج.م");
    expect(to(TOKEN_A, "refund", egRefund._id)).toHaveLength(0);
    // One-market phones: exactly as before.
    expect(to(TOKEN_B, "money_request", qaRequest._id)[0].notification.title).toBe("New money request · QAR 350");
    expect(to(TOKEN_B, "money_request", qaRequest._id)[0].data).toEqual({ type: "money_request", id: String(qaRequest._id) });
    expect(to(TOKEN_B, "money_request", egRequest._id)).toHaveLength(0);
    expect(to(TOKEN_C, "money_request", egRequest._id)[0].notification.title).toBe("New money request · EGP 200");
    expect(to(TOKEN_C, "refund", egRefund._id)[0].notification.title).toBe("Refund to approve · EGP 150");
    // A named phone and a plain phone never share a message.
    for (const m of messages) {
      const named = m.tokens.some((t) => t === TOKEN_A || t === TOKEN_D);
      expect(named ? m.tokens.every((t) => t === TOKEN_A || t === TOKEN_D) : true).toBe(true);
    }
  });
});

// ===================================================================== HR

describe("an HR login in two countries", () => {
  test("sign-in and /me list the countries; x-hr-country picks one and the role is the one there", async () => {
    const user = await qatarManagerEgyptOfficer();
    const signIn = await request(app).post("/api/hr/auth/login").send({ email: user.email, password: PASSWORD });
    expect(signIn.status).toBe(200);
    expect(signIn.body.user.role).toBe("manager");
    expect(signIn.body.user.countries.map((c) => [c.code, c.role, c.home])).toEqual([
      ["QA", "manager", true],
      ["EG", "officer", false],
    ]);
    const token = signIn.body.token;
    const headers = (country) => ({ Authorization: `Bearer ${token}`, ...(country ? { "x-hr-country": country } : {}) });

    const home = await request(app).get("/api/hr/me").set(headers());
    expect(home.status).toBe(200);
    expect(home.body.viewing.code).toBe("QA");
    expect(home.body.user.role).toBe("manager");
    expect(home.body.countries.map((c) => [c.code, c.role])).toEqual([
      ["QA", "manager"],
      ["EG", "officer"],
    ]);

    const egypt = await request(app).get("/api/hr/me").set(headers("EG"));
    expect([egypt.body.viewing.code, egypt.body.user.role]).toEqual(["EG", "officer"]);

    // Managing HR logins is a manager's: theirs in Qatar, not in Egypt.
    expect((await request(app).get("/api/hr/users").set(headers("QA"))).status).toBe(200);
    expect((await request(app).get("/api/hr/users").set(headers("EG"))).status).toBe(403);
    // Pay is a manager's too.
    expect((await request(app).get("/api/hr/payroll").set(headers())).status).toBe(200);
    expect((await request(app).get("/api/hr/payroll").set(headers("EG"))).status).toBe(403);
    // An officer still keeps Egypt's staff files, filed in Egypt.
    const made = await request(app).post("/api/hr/staff").set(headers("EG")).send({ name: "Egypt Person" });
    expect(made.status).toBe(201);
    expect(made.body.staff.staff_no).toMatch(/^EG-/);
    expect((await request(app).get("/api/hr/staff").set(headers())).body.staff.map((s) => s.name)).toEqual([]);

    const elsewhere = await request(app).get("/api/hr/me").set(headers("AE"));
    expect([elsewhere.status, elsewhere.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);

    // Egypt taken off the list: refused at the next request.
    await HrUser.updateOne({ _id: user._id }, { $set: { access: [{ countryCode: "QA", role: "manager" }] } });
    const after = await request(app).get("/api/hr/me").set(headers("EG"));
    expect([after.status, after.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
    expect((await request(app).get("/api/hr/me").set(headers())).body.countries).toEqual([]);
  });

  test("a one-country HR login cannot name another country; head office can, and changes its password from there", async () => {
    const egypt = await hrLogin({ role: "manager", countryCode: "EG" });
    const borrowed = await request(app).get("/api/hr/staff").set(asHr(egypt, "QA"));
    expect([borrowed.status, borrowed.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
    const own = await request(app).get("/api/hr/me").set(asHr(egypt));
    expect([own.body.viewing.code, own.body.user.role, own.body.countries]).toEqual(["EG", "manager", []]);

    const head = await hrLogin({ role: "head_office", countryCode: "QA" });
    const looking = await request(app).get("/api/hr/me").set(asHr(head, "EG"));
    expect([looking.body.viewing.code, looking.body.user.role]).toEqual(["EG", "head_office"]);
    expect(looking.body.countries.map((c) => c.code).sort()).toEqual(["EG", "QA"]);

    const changed = await request(app)
      .post("/api/hr/auth/password")
      .set(asHr(head, "EG"))
      .send({ current: PASSWORD, next: "a-brand-new-pass-1" });
    expect(changed.status).toBe(200);
    expect(changed.body.token).toBeTruthy();
    const again = await request(app).post("/api/hr/auth/login").send({ email: head.email, password: "a-brand-new-pass-1" });
    expect(again.status).toBe(200);
  });
});

// ======================================================= managing logins

describe("a country's admins and a person who works in two countries", () => {
  test("Finance Users: the role changes for this country only; the rest is head office's", async () => {
    const qatarAdmin = await staff("Admin", "QA");
    const egyptAdmin = await staff("Admin", "EG");
    const boss = await staff("Super Admin", "QA");
    const multi = await qatarAdminEgyptOperator();
    const single = await financeLogin({ name: "Qatar Only", role: "operator", countryCode: "QA" });

    const listOf = async (who, country) =>
      (await request(app).get("/api/finance-users").set(asAdmin(who, country))).body.users;
    const inQatar = (await listOf(qatarAdmin)).find((u) => u.email === multi.email);
    expect(inQatar).toMatchObject({
      role: "admin",
      countries: [
        { code: "QA", role: "admin" },
        { code: "EG", role: "operator" },
      ],
      other_countries: ["EG"],
      can: { edit: true, password: false, remove: false, switch_off: false },
    });
    expect(inQatar.password).toBeUndefined();
    expect((await listOf(qatarAdmin)).find((u) => u.email === single.email).can).toEqual({
      edit: true,
      password: true,
      remove: false,
      switch_off: true,
    });
    const inEgypt = (await listOf(egyptAdmin)).find((u) => u.email === multi.email);
    expect(inEgypt).toMatchObject({ role: "operator", other_countries: ["QA"] });
    expect((await listOf(egyptAdmin)).map((u) => u.email)).not.toContain(single.email);

    // Egypt's admin makes them an admin in Egypt; Qatar keeps its own.
    const promoted = await request(app)
      .patch(`/api/finance-users/${multi._id}`)
      .set(asAdmin(egyptAdmin))
      .send({ role: "admin", name: multi.name, phone: multi.phone });
    expect(promoted.status).toBe(200);
    expect(promoted.body.user.role).toBe("admin");
    // Qatar's admin makes them an operator in Qatar.
    expect((await request(app).patch(`/api/finance-users/${multi._id}`).set(asAdmin(qatarAdmin)).send({ role: "operator" })).status).toBe(200);
    const row = await FinanceUser.findById(multi._id).lean();
    expect(row.access).toEqual([
      { countryCode: "QA", role: "operator" },
      { countryCode: "EG", role: "admin" },
    ]);
    expect([row.countryCode, row.role]).toEqual(["QA", "operator"]);

    // Name, phone, password and switching off: head office's.
    for (const call of [
      request(app).patch(`/api/finance-users/${multi._id}`).set(asAdmin(qatarAdmin)).send({ name: "Another Name" }),
      request(app).patch(`/api/finance-users/${multi._id}`).set(asAdmin(egyptAdmin)).send({ phone: "+201000000000" }),
      request(app).patch(`/api/finance-users/${multi._id}`).set(asAdmin(qatarAdmin)).send({ isActive: false }),
      request(app).post(`/api/finance-users/${multi._id}/reset-password`).set(asAdmin(egyptAdmin)).send({ password: "another-pass-1" }),
    ]) {
      const res = await call;
      expect([res.status, res.body.code]).toEqual([403, "HEAD_OFFICE_ONLY"]);
      expect(res.body.message).toBe("This person also works in another country. Head office changes this.");
    }
    const unchanged = await FinanceUser.findById(multi._id).lean();
    expect([unchanged.name, unchanged.isActive]).toEqual(["Maryam Books", true]);

    // Someone in this country only: as before.
    expect((await request(app).patch(`/api/finance-users/${single._id}`).set(asAdmin(qatarAdmin)).send({ name: "Renamed" })).status).toBe(200);
    expect((await request(app).post(`/api/finance-users/${single._id}/reset-password`).set(asAdmin(qatarAdmin)).send({ password: "another-pass-1" })).status).toBe(200);

    // Head office keeps its powers inside the country.
    const reset = await request(app)
      .post(`/api/finance-users/${multi._id}/reset-password`)
      .set(asAdmin(boss, "QA"))
      .send({ password: "head-office-pass-1" });
    expect(reset.status).toBe(200);

    // An email that already signs in is head office's to add to another country.
    const taken = await request(app)
      .post("/api/finance-users")
      .set(asAdmin(egyptAdmin))
      .send({ name: "Copy", email: single.email, password: "another-pass-1" });
    expect([taken.status, taken.body.code]).toEqual([409, "EMAIL_TAKEN"]);
    // A new login is made in this country only.
    const made = await request(app)
      .post("/api/finance-users")
      .set(asAdmin(egyptAdmin))
      .send({ name: "New Egypt", email: "new-eg@test.local", password: "another-pass-1", role: "admin" });
    expect(made.status).toBe(201);
    expect(made.body.user).toMatchObject({ role: "admin", countries: [{ code: "EG", role: "admin" }], other_countries: [] });
    expect((await FinanceUser.findOne({ email: "new-eg@test.local" }).lean()).countryCode).toBe("EG");
  });

  test("HR Users: the role changes for this country only; name, password, two-step and switching off are head office's", async () => {
    const qatarAdmin = await staff("Admin", "QA");
    const egyptAdmin = await staff("Country GM", "EG");
    const boss = await staff("Super Admin", "QA");
    const multi = await qatarManagerEgyptOfficer();

    const listOf = async (who) => (await request(app).get("/api/hr-users").set(asAdmin(who))).body.users;
    expect((await listOf(qatarAdmin)).find((u) => u.email === multi.email)).toMatchObject({
      role: "manager",
      countries: [
        { code: "QA", role: "manager" },
        { code: "EG", role: "officer" },
      ],
      other_countries: ["EG"],
      can: { edit: true, password: false, remove: false, switch_off: false },
    });
    expect((await listOf(egyptAdmin)).find((u) => u.email === multi.email)).toMatchObject({ role: "officer", other_countries: ["QA"] });

    const promoted = await request(app).patch(`/api/hr-users/${multi._id}`).set(asAdmin(egyptAdmin)).send({ role: "manager" });
    expect([promoted.status, promoted.body.user.role]).toEqual([200, "manager"]);
    expect((await HrUser.findById(multi._id).lean()).access).toEqual([
      { countryCode: "QA", role: "manager" },
      { countryCode: "EG", role: "manager" },
    ]);
    // Head office stays a Super Admin's to give.
    const headOffice = await request(app).patch(`/api/hr-users/${multi._id}`).set(asAdmin(qatarAdmin)).send({ role: "head_office" });
    expect([headOffice.status, headOffice.body.code]).toEqual([403, "HEAD_OFFICE_ONLY"]);

    for (const call of [
      request(app).patch(`/api/hr-users/${multi._id}`).set(asAdmin(qatarAdmin)).send({ name: "Another Name" }),
      request(app).patch(`/api/hr-users/${multi._id}`).set(asAdmin(egyptAdmin)).send({ active: false }),
      request(app).post(`/api/hr-users/${multi._id}/reset-password`).set(asAdmin(qatarAdmin)).send({ password: "another-long-pass-1" }),
      request(app).post(`/api/hr-users/${multi._id}/reset-two-step`).set(asAdmin(egyptAdmin)),
    ]) {
      const res = await call;
      expect([res.status, res.body.code]).toEqual([403, "HEAD_OFFICE_ONLY"]);
    }
    expect((await HrUser.findById(multi._id).lean()).isActive).toBe(true);

    const reset = await request(app)
      .post(`/api/hr-users/${multi._id}/reset-password`)
      .set(asAdmin(boss, "QA"))
      .send({ password: "head-office-pass-1" });
    expect(reset.status).toBe(200);

    const taken = await request(app)
      .post("/api/hr-users")
      .set(asAdmin(egyptAdmin))
      .send({ name: "Copy", email: multi.email, password: "another-long-pass-1" });
    expect([taken.status, taken.body.code]).toEqual([409, "EMAIL_TAKEN"]);
  });

  test("the HR portal's own logins page follows the same rules", async () => {
    const qatarManager = await hrLogin({ role: "manager", countryCode: "QA" });
    const multi = await hrLogin({
      name: "Two Countries",
      role: "officer",
      countryCode: "QA",
      access: [
        { countryCode: "QA", role: "officer" },
        { countryCode: "EG", role: "officer" },
      ],
    });
    const head = await hrLogin({ role: "head_office", countryCode: "QA" });

    const list = (await request(app).get("/api/hr/users").set(asHr(qatarManager))).body.users;
    expect(list.find((u) => u.email === multi.email)).toMatchObject({
      role: "officer",
      other_countries: ["EG"],
      can: { edit: true, password: false, remove: false, switch_off: false },
    });
    expect(list.find((u) => u.email === head.email).can).toEqual({ edit: false, password: false, remove: false, switch_off: false });

    const promoted = await request(app).patch(`/api/hr/users/${multi._id}`).set(asHr(qatarManager)).send({ role: "manager" });
    expect([promoted.status, promoted.body.user.role]).toEqual([200, "manager"]);
    expect((await HrUser.findById(multi._id).lean()).access).toEqual([
      { countryCode: "QA", role: "manager" },
      { countryCode: "EG", role: "officer" },
    ]);
    for (const body of [{ name: "Renamed" }, { active: false }, { password: "another-long-pass-1" }, { reset_two_step: true }]) {
      const res = await request(app).patch(`/api/hr/users/${multi._id}`).set(asHr(qatarManager)).send(body);
      expect([JSON.stringify(body), res.status, res.body.code]).toEqual([JSON.stringify(body), 403, "HEAD_OFFICE_ONLY"]);
    }
    // Head office's own login is head office's.
    const touch = await request(app).patch(`/api/hr/users/${head._id}`).set(asHr(qatarManager)).send({ active: false });
    expect([touch.status, touch.body.code]).toEqual([403, "HEAD_OFFICE_ONLY"]);
  });
});
