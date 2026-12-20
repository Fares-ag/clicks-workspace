/**
 * Staff logins in several countries: the admin site (kind "admin").
 *
 * One login holds a list of countries with a role in each
 * (clicks-shared/services/staffAccess.js). A request names its country in
 * X-Country (the admin socket in handshake.auth.country) and runs with the
 * login's role there. Country admins manage the staff of their own country
 * and never touch head office's accounts.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");
const { io: ioClient } = require("socket.io-client");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const { listenServer, closeServer, disconnectAll } = require("../helpers/socket");
const { seedAdmin, seedCustomer, seedSource, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  Admin,
  AdminAuditLog,
  Country,
  Job,
  OpsSetting,
} = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");
const { resetServiceAreasSnapshotForTests } = require("../../clicks-shared/utils/serviceAreas");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");
const { invalidateTechnicianRoster } = require("../../clicks-shared/utils/adminLookups");
const { adminsWithRoleIn, adminRoleHere } = require("../../clicks-shared/services/adminCountryStaff");
// fcmService is mocked for every test; the recipient list is taken from the real one.
const fcm = jest.requireActual("../../clicks-customer-tech-api/src/services/fcmService");

const SUPER_ID = "507f1f77bcf86cd799439011"; // seedAdmin(): Super Admin, home Qatar
const MULTI_ID = "507f1f77bcf86cd7994391a1"; // Admin in Qatar, Job Dispatcher in Egypt
const QA_ADMIN_ID = "507f1f77bcf86cd7994391a2"; // Admin, Qatar only
const EG_ADMIN_ID = "507f1f77bcf86cd7994391a3"; // Admin, Egypt only
const QA_GM_ID = "507f1f77bcf86cd7994391a4"; // Country GM, Qatar
const QA_DISPATCH_ID = "507f1f77bcf86cd7994391a5"; // Job Dispatcher, Qatar only
const EG_ONLY_ID = "507f1f77bcf86cd7994391a6"; // Coordinator, Egypt only
const PASSWORD = "staff-pass-12345";

const EGYPT = {
  code: "EG",
  active: true,
  brandName: "Sanad RSA",
  legalName: "Sanad RSA",
  names: { en: "Egypt", ar: "مصر" },
  timezone: "Africa/Cairo",
  callingCode: "+20",
  nationalLength: { min: 10, max: 10 },
  currency: "EGP",
  mapCenter: { lat: 30.03, lng: 31.47 },
  paymentAdapter: "cash_only",
};
const EMIRATES = {
  ...EGYPT,
  code: "AE",
  names: { en: "United Arab Emirates", ar: "الإمارات" },
  timezone: "Asia/Dubai",
  callingCode: "+971",
  nationalLength: { min: 9, max: 9 },
  currency: "AED",
  mapCenter: { lat: 24.45, lng: 54.38 },
};

let adminApp;
let server;
let baseUrl;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
  await Country.init();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  const stack = await require("../../clicks-customer-tech-api/src/createApp").createTechAppWithSocket();
  server = stack.server;
  ({ baseUrl } = await listenServer(server));
});

afterAll(async () => {
  disconnectAll(openSockets);
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  clearOpsSettingsCache();
  resetServiceAreasSnapshotForTests();
  registry.clearCountryCache();
  clearPayloadCache();
  clearCountCache();
  invalidateTechnicianRoster();
  await registry.seedQatarCountry();
  await Country.create(EGYPT);
  await Country.create(EMIRATES);
  registry.clearCountryCache();
  await seedAdmin(); // the Super Admin
  await staff(MULTI_ID, "multi@test.local", [
    { countryCode: "QA", role: "Admin" },
    { countryCode: "EG", role: "Job Dispatcher" },
  ]);
  await staff(QA_ADMIN_ID, "qa-admin@test.local", [{ countryCode: "QA", role: "Admin" }], { list: false });
  await staff(EG_ADMIN_ID, "eg-admin@test.local", [{ countryCode: "EG", role: "Admin" }], { list: false });
  await staff(QA_GM_ID, "qa-gm@test.local", [{ countryCode: "QA", role: "Country GM" }], { list: false });
  await staff(QA_DISPATCH_ID, "qa-dispatch@test.local", [{ countryCode: "QA", role: "Job Dispatcher" }], {
    list: false,
  });
  await staff(EG_ONLY_ID, "eg-only@test.local", [{ countryCode: "EG", role: "Coordinator" }]);
});

/** A login. `list: false` is a row from before lists: its own country and role only. */
async function staff(_id, email, access, { list = true, extra = {} } = {}) {
  return Admin.create({
    _id,
    firstName: email.split("@")[0],
    lastName: "Tester",
    email,
    phone: "+97466612345",
    password: bcrypt.hashSync(PASSWORD, 4),
    isActive: true,
    countryCode: access[0].countryCode,
    role: access[0].role,
    ...(list ? { access } : {}),
    ...extra,
  });
}

const as = (id, role, country) => ({
  ...bearer(adminToken(role, id)),
  ...(country ? { "X-Country": country } : {}),
});
const multi = (country) => as(MULTI_ID, "Admin", country);
const superAdmin = (country) => as(SUPER_ID, "Super Admin", country);
const qaAdmin = () => as(QA_ADMIN_ID, "Admin");
const egAdmin = () => as(EG_ADMIN_ID, "Admin");
const api = () => request(adminApp);
const listOf = async (headers, query = "?limit=50") =>
  (await api().get(`/api/admins${query}`).set(headers)).body.admins;
const accessOfRow = async (id) =>
  ((await Admin.findById(id).lean()).access || []).map((a) => [a.countryCode, a.role]);

async function rawJob(countryCode) {
  const customer = await seedCustomer({
    phone_number: `+97450${Math.floor(100000 + Math.random() * 899999)}`,
    email: `c-${Math.random().toString(36).slice(2)}@test.local`,
  });
  const source = await seedSource();
  return Job.create({
    countryCode,
    currency: countryCode === "EG" ? "EGP" : "QAR",
    legalName: "Sanad RSA",
    customer_id: customer._id,
    clientName: `Client ${countryCode}`,
    clientMobileNumber: customer.phone_number,
    issue: "Flat tire",
    location: `${JOB_LAT},${JOB_LNG}`,
    locationCoordinates: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    dateTime: new Date(),
    jobType: "Flat tire",
    price: 100,
    source: source._id,
    job_status: "pending",
    payment_status: "unpaid",
  });
}

describe("choosing the country of a request", () => {
  test("one login works in both countries, with the role it holds in each", async () => {
    const qaJob = await rawJob("QA");
    const egJob = await rawJob("EG");

    // Admin Management is for full admins: an Admin in Qatar, not a dispatcher in Egypt.
    expect((await api().get("/api/admins").set(multi())).status).toBe(200);
    expect((await api().get("/api/admins").set(multi("QA"))).status).toBe(200);
    const inEgypt = await api().get("/api/admins").set(multi("EG"));
    expect(inEgypt.status).toBe(403);

    // Dispatch work in Egypt sees Egypt's jobs only; in Qatar, Qatar's.
    const egJobs = await api().get("/api/jobs").set(multi("EG"));
    expect(egJobs.status).toBe(200);
    expect(egJobs.body.jobs.map((j) => String(j._id))).toEqual([String(egJob._id)]);
    clearPayloadCache();
    const qaJobs = await api().get("/api/jobs").set(multi());
    expect(qaJobs.body.jobs.map((j) => String(j._id))).toEqual([String(qaJob._id)]);
    // A row of the other country named in the address is still refused.
    const crossed = await api().get(`/api/jobs/${qaJob._id}`).set(multi("EG"));
    expect([crossed.status, crossed.body.code]).toEqual([403, "COUNTRY_FORBIDDEN"]);

    // Working outside the home country is written down, with the role there.
    await new Promise((r) => setTimeout(r, 50));
    const switched = await AdminAuditLog.find({ action: "admin_country_switch", admin_id: MULTI_ID }).lean();
    expect(switched).toHaveLength(1);
    expect(switched[0]).toMatchObject({ countryCode: "EG", admin_role: "Job Dispatcher" });
    expect(switched[0].changes).toEqual({ country: { from: "QA", to: "EG" } });
  });

  test("the role comes from the database row, never from the token", async () => {
    // A token that claims more than the row gives: still a dispatcher in Egypt.
    const claimsSuper = as(MULTI_ID, "Super Admin", "EG");
    expect((await api().get("/api/admins").set(claimsSuper)).status).toBe(403);
    expect((await api().get("/api/super/comparison").set(as(MULTI_ID, "Super Admin"))).status).toBe(403);
    // A dispatcher's token for an Admin's row: an Admin in Qatar.
    expect((await api().get("/api/admins").set(as(MULTI_ID, "Job Dispatcher"))).status).toBe(200);
  });

  test("a country not on the list is refused with COUNTRY_NOT_ALLOWED", async () => {
    for (const code of ["AE", "ZZ"]) {
      const res = await api().get("/api/jobs").set(multi(code));
      expect([code, res.status, res.body]).toEqual([
        code,
        403,
        { code: "COUNTRY_NOT_ALLOWED", message: "You do not work in that country" },
      ]);
    }
    // A one-country login is refused the same way, instead of being kept at home.
    const dispatcher = as(QA_DISPATCH_ID, "Job Dispatcher", "EG");
    expect((await api().get("/api/jobs").set(dispatcher)).body.code).toBe("COUNTRY_NOT_ALLOWED");
    // Naming the home country is fine.
    expect((await api().get("/api/jobs").set(as(QA_DISPATCH_ID, "Job Dispatcher", "QA"))).status).toBe(200);
    // Head office: any country that exists.
    expect((await api().get("/api/jobs").set(superAdmin("AE"))).status).toBe(200);
    expect((await api().get("/api/jobs").set(superAdmin("ZZ"))).body.code).toBe("COUNTRY_NOT_FOUND");
  });

  test("a country taken off the list is closed from the next request", async () => {
    expect((await api().get("/api/jobs").set(multi("EG"))).status).toBe(200);
    await Admin.updateOne(
      { _id: MULTI_ID },
      { $set: { access: [{ countryCode: "QA", role: "Admin" }] } }
    );
    const res = await api().get("/api/jobs").set(multi("EG"));
    expect([res.status, res.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
    expect((await api().get("/api/jobs").set(multi())).status).toBe(200);
  });
});

describe("what sign-in answers", () => {
  test("login and /auth/me carry the countries, home first; tokens are unchanged", async () => {
    const login = await api().post("/api/auth/login").send({ email: "multi@test.local", password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.countries).toHaveLength(2);
    expect(login.body.countries).toMatchObject([
      {
        code: "QA",
        name: { en: "Qatar", ar: "قطر" },
        currency: "QAR",
        callingCode: "+974",
        active: true,
        role: "Admin",
        home: true,
      },
      {
        code: "EG",
        name: { en: "Egypt", ar: "مصر" },
        currency: "EGP",
        callingCode: "+20",
        active: true,
        role: "Job Dispatcher",
        home: false,
      },
    ]);
    // The token is what it always was: the home role and country.
    const claims = JSON.parse(Buffer.from(login.body.accessToken.split(".")[1], "base64").toString("utf8"));
    expect(claims).toMatchObject({ role: "Admin", countryCode: "QA" });
    expect(login.body.user.role).toBe("Admin");

    const me = await api().get("/api/auth/me").set(bearer(login.body.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.countries.map((c) => [c.code, c.role, c.home])).toEqual([
      ["QA", "Admin", true],
      ["EG", "Job Dispatcher", false],
    ]);
    // In Egypt too (the list is the login's, not the request's).
    const meInEgypt = await api()
      .get("/api/auth/me")
      .set({ ...bearer(login.body.accessToken), "X-Country": "EG" });
    expect(meInEgypt.body.countries.map((c) => c.code)).toEqual(["QA", "EG"]);

    // A row from before lists: its own country. A Super Admin: none.
    const single = await api().post("/api/auth/login").send({ email: "qa-dispatch@test.local", password: PASSWORD });
    expect(single.body.countries.map((c) => [c.code, c.role])).toEqual([["QA", "Job Dispatcher"]]);
    await Admin.updateOne({ _id: SUPER_ID }, { $set: { password: bcrypt.hashSync(PASSWORD, 4) } });
    const superEmail = (await Admin.findById(SUPER_ID).lean()).email;
    const hq = await api().post("/api/auth/login").send({ email: superEmail, password: PASSWORD });
    expect(hq.body.countries).toEqual([]);
  });

  test("/api/countries: staff get their own countries with their role; head office gets all", async () => {
    const mine = await api().get("/api/countries").set(multi());
    expect(mine.status).toBe(200);
    expect(mine.body.countries.map((c) => [c.code, c.role])).toEqual([
      ["QA", "Admin"],
      ["EG", "Job Dispatcher"],
    ]);
    // The same shape as head office's list, plus the role.
    expect(mine.body.countries[1]).toMatchObject({ code: "EG", currency: "EGP", names: { en: "Egypt" } });
    expect((await api().get("/api/countries").set(multi("EG"))).body.countries.map((c) => c.code)).toEqual([
      "QA",
      "EG",
    ]);
    const one = await api().get("/api/countries").set(as(QA_DISPATCH_ID, "Job Dispatcher"));
    expect(one.body.countries.map((c) => [c.code, c.role])).toEqual([["QA", "Job Dispatcher"]]);
    const all = await api().get("/api/countries").set(superAdmin());
    expect(all.body.countries.map((c) => c.code)).toEqual(["AE", "EG", "QA"]);
    expect(all.body.countries[0].role).toBeUndefined();
  });
});

describe("Admin Management inside one country", () => {
  test("the list: this country's logins, each with its role here; never a Super Admin", async () => {
    const inQatar = await listOf(qaAdmin());
    const emails = inQatar.map((a) => a.email).sort();
    expect(emails).toEqual(
      ["multi@test.local", "qa-admin@test.local", "qa-dispatch@test.local", "qa-gm@test.local"].sort()
    );
    const multiInQatar = inQatar.find((a) => a.email === "multi@test.local");
    expect(multiInQatar).toMatchObject({
      role: "Admin",
      countries: [
        { code: "QA", role: "Admin" },
        { code: "EG", role: "Job Dispatcher" },
      ],
      other_countries: ["EG"],
      can: { edit: true, password: false, remove: true, switch_off: false },
    });
    expect(multiInQatar.password).toBeUndefined();
    expect(inQatar.find((a) => a.email === "qa-dispatch@test.local").can).toEqual({
      edit: true,
      password: true,
      remove: true,
      switch_off: true,
    });
    // A Country GM is for head office to change.
    expect(inQatar.find((a) => a.email === "qa-gm@test.local").can).toEqual({
      edit: false,
      password: false,
      remove: false,
      switch_off: false,
    });

    const inEgypt = await listOf(egAdmin());
    expect(inEgypt.map((a) => a.email).sort()).toEqual(
      ["eg-admin@test.local", "eg-only@test.local", "multi@test.local"].sort()
    );
    expect(inEgypt.find((a) => a.email === "multi@test.local")).toMatchObject({
      role: "Job Dispatcher",
      other_countries: ["QA"],
    });

    // Head office working inside a country sees the same, still no Super Admin.
    const hq = await listOf(superAdmin("EG"));
    expect(hq.map((a) => a.role)).not.toContain("Super Admin");
    expect(hq.find((a) => a.email === "multi@test.local").can).toEqual({
      edit: true,
      password: true,
      remove: true,
      switch_off: true,
    });
    expect((await listOf(superAdmin())).some((a) => a.role === "Super Admin")).toBe(false);

    // The role filter is the role in this country.
    const dispatchersInEgypt = await listOf(egAdmin(), "?limit=50&role=Job%20Dispatcher");
    expect(dispatchersInEgypt.map((a) => a.email)).toEqual(["multi@test.local"]);
    const dispatchersInQatar = await listOf(qaAdmin(), "?limit=50&role=Job%20Dispatcher");
    expect(dispatchersInQatar.map((a) => a.email)).toEqual(["qa-dispatch@test.local"]);
  });

  test("by id: another country's login is refused; someone who also works here is not", async () => {
    const foreign = await api().get(`/api/admins/${EG_ONLY_ID}`).set(qaAdmin());
    expect([foreign.status, foreign.body.code]).toEqual([403, "COUNTRY_FORBIDDEN"]);
    const shared = await api().get(`/api/admins/${MULTI_ID}`).set(egAdmin());
    expect(shared.status).toBe(200);
    expect(shared.body.admin).toMatchObject({ role: "Job Dispatcher", other_countries: ["QA"] });
    // A Super Admin is not shown to a country's staff.
    expect((await api().get(`/api/admins/${SUPER_ID}`).set(qaAdmin())).status).toBe(404);
  });

  test("adding people: this country only, never head office's roles, never an existing email", async () => {
    const person = (extra) => ({
      firstName: "New",
      lastName: "Person",
      email: `new-${Math.random().toString(36).slice(2)}@test.local`,
      phone: "+201012345678",
      password: "password-123",
      ...extra,
    });
    for (const role of ["Super Admin", "Country GM"]) {
      const res = await api().post("/api/admins").set(egAdmin()).send(person({ role }));
      expect([role, res.status, res.body.code]).toEqual([role, 403, "ROLE_NOT_ALLOWED"]);
    }
    const elsewhere = await api().post("/api/admins").set(egAdmin()).send(person({ role: "Coordinator", countryCode: "QA" }));
    expect([elsewhere.status, elsewhere.body.code]).toEqual([403, "COUNTRY_FORBIDDEN"]);
    const made = await api()
      .post("/api/admins")
      .set(egAdmin())
      .send(person({ role: "Call Center Agent", email: "cairo-calls@test.local" }));
    expect(made.status).toBe(201);
    expect((await Admin.findOne({ email: "cairo-calls@test.local" }).lean()).countryCode).toBe("EG");
    // Someone who already has a login is added to another country by head office.
    const again = await api()
      .post("/api/admins")
      .set(egAdmin())
      .send(person({ role: "Coordinator", email: "QA-Dispatch@test.local" }));
    expect([again.status, again.body.code]).toEqual([409, "EMAIL_TAKEN"]);
    expect(again.body.message).toMatch(/head office/);
  });

  test("a country admin never changes a Super Admin or a Country GM", async () => {
    const tries = [
      ["put", `/api/admins/${SUPER_ID}`, { firstName: "Changed" }],
      ["put", `/api/admins/${SUPER_ID}`, { password: "new-password-123" }],
      ["put", `/api/admins/${SUPER_ID}/status`, { isActive: false }],
      ["delete", `/api/admins/${SUPER_ID}`, null],
      ["put", `/api/admins/${QA_GM_ID}`, { firstName: "Changed" }],
      ["put", `/api/admins/${QA_GM_ID}/status`, { isActive: false }],
      ["delete", `/api/admins/${QA_GM_ID}`, null],
    ];
    for (const [method, path, body] of tries) {
      const call = api()[method](path).set(qaAdmin());
      const res = body ? await call.send(body) : await call;
      expect([method, path, res.status, res.body.code]).toEqual([method, path, 403, "HEAD_OFFICE_ONLY"]);
    }
    expect(await Admin.countDocuments({ _id: { $in: [SUPER_ID, QA_GM_ID] }, isActive: true })).toBe(2);
    expect((await Admin.findById(QA_GM_ID).lean()).firstName).toBe("qa-gm");
    // Head office can.
    const byHq = await api().put(`/api/admins/${QA_GM_ID}`).set(superAdmin()).send({ firstName: "Renamed" });
    expect(byHq.status).toBe(200);
    expect((await Admin.findById(QA_GM_ID).lean()).firstName).toBe("Renamed");
  });

  test("someone in several countries: only head office changes who they are or switches them off", async () => {
    const tries = [
      { password: "new-password-123" },
      { firstName: "Changed" },
      { email: "changed@test.local" },
      { phone: "+97466699999" },
    ];
    for (const body of tries) {
      const res = await api().put(`/api/admins/${MULTI_ID}`).set(qaAdmin()).send(body);
      expect([Object.keys(body)[0], res.status, res.body]).toEqual([
        Object.keys(body)[0],
        403,
        {
          code: "HEAD_OFFICE_ONLY",
          message: "This person also works in another country. Head office changes this.",
        },
      ]);
    }
    const off = await api().put(`/api/admins/${MULTI_ID}/status`).set(egAdmin()).send({ isActive: false });
    expect([off.status, off.body.code]).toEqual([403, "HEAD_OFFICE_ONLY"]);
    expect((await Admin.findById(MULTI_ID).lean()).isActive).toBe(true);

    // The role in this country can be changed, with the rest of the form sent back unchanged.
    const row = await Admin.findById(MULTI_ID).lean();
    const roleHere = await api().put(`/api/admins/${MULTI_ID}`).set(egAdmin()).send({
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email.toUpperCase(),
      phone: row.phone,
      role: "Call Center Agent",
    });
    expect(roleHere.status).toBe(200);
    expect(roleHere.body.admin.role).toBe("Call Center Agent");
    expect(await accessOfRow(MULTI_ID)).toEqual([
      ["QA", "Admin"],
      ["EG", "Call Center Agent"],
    ]);
    // In the home country: the row's own role follows the list.
    const home = await api().put(`/api/admins/${MULTI_ID}`).set(qaAdmin()).send({ role: "Coordinator" });
    expect(home.status).toBe(200);
    const after = await Admin.findById(MULTI_ID).lean();
    expect([after.countryCode, after.role]).toEqual(["QA", "Coordinator"]);
    expect(await accessOfRow(MULTI_ID)).toEqual([
      ["QA", "Coordinator"],
      ["EG", "Call Center Agent"],
    ]);
    // Their other countries are not changed here.
    const move = await api().put(`/api/admins/${MULTI_ID}`).set(qaAdmin()).send({ countryCode: "EG" });
    expect([move.status, move.body.code]).toEqual([403, "COUNTRY_FORBIDDEN"]);
    const raw = await api()
      .put(`/api/admins/${MULTI_ID}`)
      .set(qaAdmin())
      .send({ access: [{ countryCode: "AE", role: "Admin" }] });
    expect(raw.status).toBe(200);
    expect((await accessOfRow(MULTI_ID)).map((a) => a[0])).toEqual(["QA", "EG"]);
    // Head office, working inside a country, may change who they are.
    const hq = await api().put(`/api/admins/${MULTI_ID}`).set(superAdmin("EG")).send({ firstName: "Hassan" });
    expect(hq.status).toBe(200);
    expect((await Admin.findById(MULTI_ID).lean()).firstName).toBe("Hassan");
  });

  test("deleting someone in several countries takes this country off their list only", async () => {
    const res = await api().delete(`/api/admins/${MULTI_ID}`).set(egAdmin());
    expect(res.status).toBe(200);
    expect(res.body.removed_from).toBe("EG");
    const row = await Admin.findById(MULTI_ID).lean();
    expect(row).toBeTruthy();
    expect(await accessOfRow(MULTI_ID)).toEqual([["QA", "Admin"]]);
    expect([row.countryCode, row.role]).toEqual(["QA", "Admin"]);
    // Gone from Egypt from their next request; Qatar keeps them.
    expect((await api().get("/api/jobs").set(multi("EG"))).body.code).toBe("COUNTRY_NOT_ALLOWED");
    expect((await api().get("/api/jobs").set(multi())).status).toBe(200);
    expect((await listOf(egAdmin())).map((a) => a.email)).not.toContain("multi@test.local");
    await new Promise((r) => setTimeout(r, 50));
    const audit = await AdminAuditLog.findOne({ action: "staff_access_change" }).lean();
    expect(audit).toMatchObject({ countryCode: "EG", entity_type: "Admin" });
    expect(audit.changes.after).toEqual([{ code: "QA", role: "Admin" }]);

    // Someone in this country only is deleted, as before.
    const gone = await api().delete(`/api/admins/${QA_DISPATCH_ID}`).set(qaAdmin());
    expect(gone.status).toBe(200);
    expect(await Admin.exists({ _id: QA_DISPATCH_ID })).toBeNull();
  });

  test("head office inside a country can give Country GM there", async () => {
    const res = await api().put(`/api/admins/${MULTI_ID}`).set(superAdmin("EG")).send({ role: "Country GM" });
    expect(res.status).toBe(200);
    expect(await accessOfRow(MULTI_ID)).toEqual([
      ["QA", "Admin"],
      ["EG", "Country GM"],
    ]);
    // A country admin cannot.
    const byAdmin = await api().put(`/api/admins/${EG_ONLY_ID}`).set(egAdmin()).send({ role: "Country GM" });
    expect([byAdmin.status, byAdmin.body.code]).toEqual([403, "ROLE_NOT_ALLOWED"]);
  });
});

describe("other staff lists include people who also work elsewhere", () => {
  test("ticket assignees, the Dispatcher Logs filter and the onboarding team", async () => {
    const assignees = async (headers) =>
      (await api().get("/api/contact-us/assignees").set(headers)).body.assignees.map((a) => [
        String(a.id),
        a.role,
      ]);
    const inEgypt = await assignees(egAdmin());
    expect(inEgypt).toEqual(expect.arrayContaining([[MULTI_ID, "Job Dispatcher"]]));
    expect(inEgypt.map((a) => a[0])).not.toContain(QA_DISPATCH_ID);
    const inQatar = await assignees(qaAdmin());
    expect(inQatar).toEqual(expect.arrayContaining([[MULTI_ID, "Admin"], [QA_DISPATCH_ID, "Job Dispatcher"]]));
    expect(inQatar.map((a) => a[0])).not.toContain(EG_ONLY_ID);

    const filters = await api().get("/api/admins/staff-activity/filters").set(egAdmin());
    expect(filters.status).toBe(200);
    const listed = Object.fromEntries(filters.body.staff.map((s) => [s.id, s.role]));
    expect(listed[MULTI_ID]).toBe("Job Dispatcher");
    expect(listed[QA_DISPATCH_ID]).toBeUndefined();

    // The onboarding team: an Admin in Qatar is on it there, a dispatcher in Egypt is not.
    const team = async (headers) =>
      (await api().get("/api/onboarding/staff").set(headers)).body.staff.map((s) => s.id);
    expect(await team(qaAdmin())).toEqual(expect.arrayContaining([MULTI_ID, QA_ADMIN_ID, SUPER_ID]));
    const egTeam = await team(egAdmin());
    expect(egTeam).toEqual(expect.arrayContaining([EG_ADMIN_ID, SUPER_ID]));
    expect(egTeam).not.toContain(MULTI_ID);
    expect(egTeam).not.toContain(QA_ADMIN_ID);
  });

  test("the filter helpers agree with the role in each country", async () => {
    const found = async (code, roles, opts) =>
      (await Admin.find(adminsWithRoleIn(code, roles, opts)).lean()).map((a) => String(a._id)).sort();
    expect(await found("EG", ["Job Dispatcher"])).toEqual([MULTI_ID]);
    expect(await found("QA", ["Job Dispatcher"])).toEqual([QA_DISPATCH_ID]);
    expect(await found("EG", ["Super Admin"])).toEqual([]);
    expect(await found("EG", ["Super Admin"], { superAdminsEverywhere: true })).toEqual([SUPER_ID]);
    expect(await found("QA", ["Super Admin"])).toEqual([SUPER_ID]);
    const row = await Admin.findById(MULTI_ID).lean();
    expect([adminRoleHere(row, "QA"), adminRoleHere(row, "EG"), adminRoleHere(row, "AE")]).toEqual([
      "Admin",
      "Job Dispatcher",
      null,
    ]);
  });
});

describe("the admin socket", () => {
  const connect = (token, country) =>
    new Promise((resolve, reject) => {
      const socket = ioClient(`${baseUrl}/admin`, {
        transports: ["websocket"],
        auth: { token, ...(country ? { country } : {}) },
        forceNew: true,
        reconnection: false,
      });
      openSockets.push(socket);
      socket.once("connect", () => resolve(socket));
      socket.once("connect_error", (err) => {
        socket.disconnect();
        reject(err);
      });
    });
  /** A refund decision is an admin's, not a dispatcher's: tells which role the socket has. */
  const refundAnswer = (socket) =>
    new Promise((resolve) => {
      socket.emit(
        "adminCancelJob",
        { job_id: new mongoose.Types.ObjectId().toString(), refund: "full", reason: "test" },
        resolve
      );
    });

  test("works in the country it asks for, with the role it has there", async () => {
    const token = adminToken("Admin", MULTI_ID);
    const inEgypt = await connect(token, "EG");
    expect((await refundAnswer(inEgypt)).code).toBe("REFUND_DECISION_FORBIDDEN");
    const inQatar = await connect(token, "QA");
    expect((await refundAnswer(inQatar)).code).not.toBe("REFUND_DECISION_FORBIDDEN");
    const atHome = await connect(token);
    expect((await refundAnswer(atHome)).code).not.toBe("REFUND_DECISION_FORBIDDEN");

    // A country not on the list is refused.
    await expect(connect(token, "AE")).rejects.toThrow("COUNTRY_NOT_ALLOWED");
    // A one-country login asking for another country too.
    await expect(connect(adminToken("Job Dispatcher", QA_DISPATCH_ID), "EG")).rejects.toThrow(
      "COUNTRY_NOT_ALLOWED"
    );
    // Head office: any country that exists.
    const hq = await connect(adminToken("Super Admin", SUPER_ID), "AE");
    expect(hq.connected).toBe(true);
    await expect(connect(adminToken("Super Admin", SUPER_ID), "ZZ")).rejects.toThrow("Unauthorized");
  });

  test("someone whose home role has no socket may use it where they dispatch", async () => {
    await Admin.create({
      _id: "507f1f77bcf86cd7994391b1",
      firstName: "Support",
      lastName: "Dispatch",
      email: "support-dispatch@test.local",
      phone: "+97466612346",
      password: bcrypt.hashSync(PASSWORD, 4),
      isActive: true,
      countryCode: "QA",
      role: "Mobile Support Specialist",
      access: [
        { countryCode: "QA", role: "Mobile Support Specialist" },
        { countryCode: "EG", role: "Job Dispatcher" },
      ],
    });
    const token = adminToken("Mobile Support Specialist", "507f1f77bcf86cd7994391b1");
    await expect(connect(token)).rejects.toThrow("Unauthorized");
    const inEgypt = await connect(token, "EG");
    expect(inEgypt.connected).toBe(true);
  });
});

describe("phone alerts for dispatch", () => {
  beforeEach(async () => {
    const tokens = {
      [SUPER_ID]: "tok-super",
      [MULTI_ID]: "tok-multi",
      [QA_DISPATCH_ID]: "tok-qa-dispatch",
      [EG_ADMIN_ID]: "tok-eg-admin",
      [EG_ONLY_ID]: "tok-eg-coordinator",
      [QA_GM_ID]: "tok-qa-gm",
    };
    for (const [id, token] of Object.entries(tokens)) {
      await Admin.updateOne({ _id: id }, { $set: { fcm_token: token } });
    }
    // A specialist in Egypt: not an ops role, no alert.
    await staff("507f1f77bcf86cd7994391c1", "eg-mss@test.local", [
      { countryCode: "EG", role: "Mobile Support Specialist" },
    ], { extra: { fcm_token: "tok-eg-mss" } });
  });

  const recipients = async (payload) =>
    Object.fromEntries(
      (await fcm.adminDispatchRecipients("admin_sos", payload)).map((r) => [r.fcm_token, r.title])
    );

  test("go to the country's ops staff and head office, marked with the country for people in several", async () => {
    const egypt = await recipients({ countryCode: "EG" });
    expect(egypt).toEqual({
      "tok-super": "Egypt · New SOS request",
      "tok-multi": "Egypt · New SOS request",
      "tok-eg-admin": "New SOS request",
      "tok-eg-coordinator": "New SOS request",
    });
    const qatar = await recipients({ countryCode: "QA" });
    expect(qatar).toEqual({
      "tok-super": "Qatar · New SOS request",
      "tok-multi": "Qatar · New SOS request",
      "tok-qa-dispatch": "New SOS request",
    });
    // A Country GM gets no dispatch alerts, as before.
    expect(qatar["tok-qa-gm"]).toBeUndefined();

    // The country is read from what the alert is about.
    const job = await rawJob("EG");
    expect(Object.keys(await recipients({ job_id: String(job._id) })).sort()).toEqual(
      Object.keys(egypt).sort()
    );
    // The data carries the country and the same title.
    const [first] = await fcm.adminDispatchRecipients("admin_sos", { countryCode: "EG" });
    expect(first.data).toMatchObject({
      countryCode: "EG",
      country_code: "EG",
      type: "admin_sos",
      title: first.title,
    });
  });

  test("with one country, nothing is marked", async () => {
    await Country.deleteMany({ code: { $in: ["EG", "AE"] } });
    await Admin.updateOne({ _id: MULTI_ID }, { $set: { access: [{ countryCode: "QA", role: "Admin" }] } });
    registry.clearCountryCache();
    const titles = Object.values(await recipients({ countryCode: "QA" }));
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((t) => t === "New SOS request")).toBe(true);
  });
});
