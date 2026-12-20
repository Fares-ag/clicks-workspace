/**
 * Head office makes and manages staff logins of all three kinds (admin site,
 * finance, HR), each working in one or more countries with a role in each
 * (16 Dec 2026, "Staff logins in several countries").
 *
 *  - only a Super Admin reaches these endpoints;
 *  - a login is made with its countries and a role per country, or as a
 *    global one (Super Admin, HR head office);
 *  - an email is used once per kind of login;
 *  - countries and roles change, switching off and a new password end the
 *    person's sign-ins where they should;
 *  - every change is in the admin audit log, one row per affected country;
 *  - head office's lists count a person in every country they work in.
 * Every person here is made up.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { Admin, AdminAuditLog, Country, FinanceUser, HrAuditLog, HrUser } = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { generateAccessToken, comparePassword } = require("../../clicks-admin-api/src/utils/authUtils");
const { clearInsightsCache } = require("../../clicks-admin-api/src/controllers/superInsightsController");

const SUPER_ID = "507f1f77bcf86cd799439011";
const EG_ADMIN_ID = "507f1f77bcf86cd799439022";
const FIRST = "first-pass-2026";

let app;

const tokenFor = (id, role, version = 0) =>
  ({ Authorization: `Bearer ${generateAccessToken({ id: String(id), role, authTokenVersion: version })}` });
const asSuper = () => tokenFor(SUPER_ID, "Super Admin");
const asEgypt = () => tokenFor(EG_ADMIN_ID, "Admin");

const list = (query = "", headers = asSuper()) => request(app).get(`/api/super/people${query}`).set(headers);
const make = (body, headers = asSuper()) => request(app).post("/api/super/people").set(headers).send(body);
const access = (kind, id, body, headers = asSuper()) =>
  request(app).put(`/api/super/people/${kind}/${id}/access`).set(headers).send(body);
const active = (kind, id, on, headers = asSuper()) =>
  request(app).post(`/api/super/people/${kind}/${id}/active`).set(headers).send({ active: on });
const password = (kind, id, value, headers = asSuper()) =>
  request(app).post(`/api/super/people/${kind}/${id}/password`).set(headers).send({ password: value });

const adminBody = (extra = {}) => ({
  kind: "admin",
  firstName: "Noor",
  lastName: "Example",
  email: "noor@test.local",
  phone: "+97455500001",
  password: FIRST,
  countries: [
    { code: "QA", role: "Admin" },
    { code: "EG", role: "Job Dispatcher" },
  ],
  ...extra,
});
const financeBody = (extra = {}) => ({
  kind: "finance",
  name: "Layla Books",
  email: "layla.books@test.local",
  phone: "+97455500002",
  password: FIRST,
  countries: [
    { code: "QA", role: "admin" },
    { code: "AE", role: "operator" },
  ],
  ...extra,
});
const hrBody = (extra = {}) => ({
  kind: "hr",
  name: "Samir People",
  email: "samir.hr@test.local",
  password: FIRST,
  countries: [
    { code: "EG", role: "manager" },
    { code: "QA", role: "officer" },
  ],
  ...extra,
});

const financeSignIn = (email, pass = FIRST) => request(app).post("/api/finance/auth/login").send({ email, password: pass });
const hrSignIn = (email, pass = FIRST) => request(app).post("/api/hr/auth/login").send({ email, password: pass });
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const auditOf = (action, id) =>
  AdminAuditLog.find({ action, entity_id: id }).sort({ countryCode: 1 }).lean();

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
  await Country.updateMany({ code: { $in: ["EG", "AE"] } }, { $set: { active: true } });
  registry.clearCountryCache();
  clearInsightsCache();
  process.env.HR_TWO_STEP = "optional";
  const person ={ phone: "+97466600001", password: "x".repeat(20), isActive: true };
  await Admin.create([
    { ...person, _id: SUPER_ID, firstName: "Head", lastName: "Office", role: "Super Admin", countryCode: "QA", email: "super@test.local" },
    { ...person, _id: EG_ADMIN_ID, firstName: "Egypt", lastName: "Admin", role: "Admin", countryCode: "EG", email: "eg@test.local" },
  ]);
});

describe("Only head office", () => {
  test("a country's admin is refused every one of these, a Super Admin is not", async () => {
    const egypt = asEgypt();
    expect((await list("", egypt)).status).toBe(403);
    expect((await make(adminBody(), egypt)).status).toBe(403);
    expect((await access("admin", EG_ADMIN_ID, { countries: [{ code: "EG", role: "Admin" }] }, egypt)).status).toBe(403);
    expect((await active("admin", EG_ADMIN_ID, false, egypt)).status).toBe(403);
    expect((await password("admin", EG_ADMIN_ID, "another-pass-1", egypt)).status).toBe(403);
    // Nothing was made or changed.
    expect(await Admin.countDocuments({})).toBe(2);
    expect((await Admin.findById(EG_ADMIN_ID).lean()).isActive).toBe(true);
    expect((await list()).status).toBe(200);
    // The admin-only routes from before still answer.
    expect((await request(app).post(`/api/super/people/${EG_ADMIN_ID}/new-password`).set(asSuper()).send({})).status).toBe(200);
    expect((await request(app).get(`/api/super/people/${EG_ADMIN_ID}/devices`).set(asSuper())).status).toBe(200);
  });
});

describe("Adding logins", () => {
  test("an admin-site login with a role in Qatar and another in Egypt", async () => {
    const res = await make(adminBody({ email: "Noor@Test.local" }));
    expect(res.status).toBe(201);
    expect(res.body.person).toMatchObject({
      kind: "admin",
      name: "Noor Example",
      firstName: "Noor",
      lastName: "Example",
      email: "noor@test.local",
      phone: "+97455500001",
      active: true,
      global: false,
      role: "Admin",
      countries: [
        { code: "QA", role: "Admin" },
        { code: "EG", role: "Job Dispatcher" },
      ],
      new_password_asked: true,
      two_step: false,
    });
    const row = await Admin.findById(res.body.person.id).select("+password").lean();
    expect(row).toMatchObject({ countryCode: "QA", role: "Admin", mustChangePassword: true, isActive: true });
    expect(row.access).toEqual([
      { countryCode: "QA", role: "Admin" },
      { countryCode: "EG", role: "Job Dispatcher" },
    ]);
    expect(comparePassword(FIRST, row.password)).toBe(true);
    // The password is never answered back.
    expect(JSON.stringify(res.body)).not.toContain(row.password);

    // One audit row per country it works in.
    const rows = await auditOf("staff_create", row._id);
    expect(rows.map((r) => r.countryCode)).toEqual(["EG", "QA"]);
    expect(rows[0]).toMatchObject({ entity_type: "Admin", admin_id: expect.anything() });
    expect(String(rows[0].admin_id)).toBe(SUPER_ID);
    expect(rows[0].changes.before).toBeNull();
    expect(rows[0].changes.after).toMatchObject({ kind: "admin", email: "noor@test.local", global: false });
    expect(JSON.stringify(rows)).not.toContain(FIRST);
  });

  test("a finance login in two countries signs in to its home country's books", async () => {
    const res = await make(financeBody());
    expect(res.status).toBe(201);
    expect(res.body.person).toMatchObject({
      kind: "finance",
      name: "Layla Books",
      role: "admin",
      global: false,
      countries: [
        { code: "QA", role: "admin" },
        { code: "AE", role: "operator" },
      ],
      two_step: null,
      new_password_asked: null,
    });
    const row = await FinanceUser.findById(res.body.person.id).lean();
    expect(row).toMatchObject({ countryCode: "QA", role: "admin", isActive: true });
    expect(row.access.map((a) => a.countryCode)).toEqual(["QA", "AE"]);
    const signIn = await financeSignIn("layla.books@test.local");
    expect(signIn.status).toBe(200);
    expect(signIn.body.accessToken).toBeTruthy();
    expect((await auditOf("staff_create", row._id)).map((r) => r.countryCode)).toEqual(["AE", "QA"]);
  });

  test("an HR login in two countries", async () => {
    const res = await make(hrBody());
    expect(res.status).toBe(201);
    expect(res.body.person).toMatchObject({
      kind: "hr",
      role: "manager",
      global: false,
      countries: [
        { code: "EG", role: "manager" },
        { code: "QA", role: "officer" },
      ],
      two_step: false,
    });
    const row = await HrUser.findById(res.body.person.id).lean();
    expect(row).toMatchObject({ countryCode: "EG", role: "manager" });
    expect((await hrSignIn("samir.hr@test.local")).status).toBe(200);
    expect((await auditOf("staff_create", row._id)).map((r) => r.countryCode)).toEqual(["EG", "QA"]);
    // HR sees it in its own log too, in both countries, with who did it.
    const hrLog = await HrAuditLog.find({ subject: "samir.hr@test.local", "actor.kind": "admin" }).sort({ countryCode: 1 }).lean();
    expect(hrLog.map((r) => [r.countryCode, r.action, r.actor.kind, r.actor.name])).toEqual([
      ["EG", "user.created", "admin", "Head Office"],
      ["QA", "user.created", "admin", "Head Office"],
    ]);
    expect(JSON.stringify(hrLog)).not.toContain(FIRST);
  });

  test("a Super Admin and an HR head office login reach every country, with no list", async () => {
    const chief = await make(adminBody({ email: "chief@test.local", global: true, countries: [] }));
    expect(chief.status).toBe(201);
    expect(chief.body.person).toMatchObject({ global: true, role: "Super Admin", countries: [] });
    const row = await Admin.findById(chief.body.person.id).lean();
    expect(row.role).toBe("Super Admin");
    expect(row.access).toBeUndefined();
    expect(row.countryCode).toBe("QA");
    expect(row.mustChangePassword).toBe(true);

    const hq = await make(hrBody({ email: "hq.hr@test.local", global: true }));
    expect(hq.status).toBe(201);
    expect(hq.body.person).toMatchObject({ kind: "hr", global: true, role: "head_office", countries: [] });
    const hrRow = await HrUser.findById(hq.body.person.id).lean();
    expect(hrRow.role).toBe("head_office");
    expect(hrRow.access).toBeUndefined();
    // Filed under its home: a global login has no list of countries.
    expect((await auditOf("staff_create", hrRow._id)).map((r) => r.countryCode)).toEqual(["EG"]);

    // Finance has no head office login.
    const finance = await make(financeBody({ email: "fin.hq@test.local", global: true }));
    expect([finance.status, finance.body.code]).toEqual([400, "ACCESS_INVALID"]);
  });

  test("bad requests are refused with a reason", async () => {
    const cases = [
      [{ ...adminBody(), kind: "boss" }, "KIND_INVALID"],
      [adminBody({ countries: [] }), "ACCESS_EMPTY"],
      [adminBody({ countries: [{ code: "QA", role: "Super Admin" }] }), "ACCESS_INVALID"],
      [adminBody({ countries: [{ code: "ZZ", role: "Admin" }] }), "COUNTRY_NOT_FOUND"],
      [financeBody({ countries: [{ code: "QA", role: "manager" }] }), "ACCESS_INVALID"],
      [hrBody({ countries: [{ code: "QA", role: "admin" }] }), "ACCESS_INVALID"],
      [adminBody({ password: "short" }), "WEAK_PASSWORD"],
      [adminBody({ email: "not-an-email" }), "EMAIL_INVALID"],
      [adminBody({ lastName: "" }), "MISSING"],
      [adminBody({ phone: "" }), "MISSING"],
      [hrBody({ name: "" }), "MISSING"],
    ];
    for (const [body, code] of cases) {
      const res = await make(body);
      expect([code, res.status, res.body.code]).toEqual([code, 400, code]);
    }
    expect(await Admin.countDocuments({})).toBe(2);
    expect(await FinanceUser.countDocuments({})).toBe(0);
    expect(await HrUser.countDocuments({})).toBe(0);
  });

  test("an email is used once for each kind of login", async () => {
    expect((await make(adminBody())).status).toBe(201);
    const again = await make(adminBody({ email: "NOOR@test.local", countries: [{ code: "AE", role: "Admin" }] }));
    expect([again.status, again.body.code]).toEqual([409, "EMAIL_TAKEN"]);
    // An existing admin from before, in any letters.
    const old = await make(adminBody({ email: "EG@test.local" }));
    expect([old.status, old.body.code]).toEqual([409, "EMAIL_TAKEN"]);
    // The same person may have a finance and an HR login with the same email.
    expect((await make(financeBody({ email: "noor@test.local" }))).status).toBe(201);
    expect((await make(hrBody({ email: "noor@test.local" }))).status).toBe(201);
    expect((await make(financeBody({ email: "noor@test.local" }))).body.code).toBe("EMAIL_TAKEN");
    expect((await make(hrBody({ email: "Noor@Test.local" }))).body.code).toBe("EMAIL_TAKEN");
  });
});

describe("The people list", () => {
  test("everyone of every kind, with countries and roles, filtered by kind, country and words", async () => {
    await make(adminBody());
    await make(financeBody());
    await make(hrBody());
    await make(hrBody({ email: "hq.hr@test.local", name: "Huda Head", global: true }));

    const all = await list();
    expect(all.status).toBe(200);
    expect(all.body.countries.map((c) => c.code)).toEqual(["AE", "EG", "QA"]);
    expect(all.body.countries.find((c) => c.code === "EG")).toMatchObject({ name: { en: "Egypt", ar: "مصر" }, active: true });
    const who = all.body.people.map((p) => [p.kind, p.name, p.global]);
    // Global logins first.
    expect(who.slice(0, 2)).toEqual(
      expect.arrayContaining([
        ["admin", "Head Office", true],
        ["hr", "Huda Head", true],
      ])
    );
    expect(who).toHaveLength(6);
    const noor = all.body.people.find((p) => p.email === "noor@test.local");
    expect(noor.countries).toEqual([
      { code: "QA", role: "Admin" },
      { code: "EG", role: "Job Dispatcher" },
    ]);
    // An admin from before has its own country as its list.
    expect(all.body.people.find((p) => p.id === EG_ADMIN_ID).countries).toEqual([{ code: "EG", role: "Admin" }]);

    const names = async (q) => (await list(q)).body.people.map((p) => p.name).sort();
    expect(await names("?kind=finance")).toEqual(["Layla Books"]);
    expect(await names("?kind=hr")).toEqual(["Huda Head", "Samir People"]);
    // In Egypt: the Egyptian admin, Noor (dispatcher there) and Samir (HR manager there). No global logins.
    expect(await names("?country=EG")).toEqual(["Egypt Admin", "Noor Example", "Samir People"]);
    expect(await names("?country=AE")).toEqual(["Layla Books"]);
    expect(await names("?country=QA&kind=admin")).toEqual(["Noor Example"]);
    expect(await names("?q=noor%20example")).toEqual(["Noor Example"]);
    expect(await names("?q=55500002")).toEqual(["Layla Books"]);
    expect((await list("?kind=boss")).status).toBe(400);
  });
});

describe("Changing countries and roles", () => {
  test("add a country, take one away, change a role, make global and back", async () => {
    const id = (await make(adminBody())).body.person.id;

    // Add the Emirates, change the Egypt role.
    const more = await access("admin", id, {
      countries: [
        { code: "QA", role: "Admin" },
        { code: "EG", role: "Country GM" },
        { code: "AE", role: "Coordinator" },
      ],
    });
    expect(more.status).toBe(200);
    expect(more.body.person.countries).toEqual([
      { code: "QA", role: "Admin" },
      { code: "EG", role: "Country GM" },
      { code: "AE", role: "Coordinator" },
    ]);
    let rows = await auditOf("staff_access_change", id);
    expect(rows.map((r) => r.countryCode)).toEqual(["AE", "EG", "QA"]);
    expect(rows[0].changes.before.countries).toHaveLength(2);
    expect(rows[0].changes.after.countries).toHaveLength(3);

    // Take Qatar away: the next country becomes home, and the row says so.
    const fewer = await access("admin", id, { countries: [{ code: "EG", role: "Country GM" }, { code: "AE", role: "Coordinator" }] });
    expect(fewer.status).toBe(200);
    let row = await Admin.findById(id).lean();
    expect(row).toMatchObject({ countryCode: "EG", role: "Country GM" });
    expect(row.access.map((a) => a.countryCode)).toEqual(["EG", "AE"]);
    // Qatar is among the affected countries of both changes: it lost a person in the second.
    rows = await auditOf("staff_access_change", id);
    expect(rows.filter((r) => r.countryCode === "QA")).toHaveLength(2);

    // Made a Super Admin: no list, and signed out so the new role is in the next sign-in.
    const token = tokenFor(id, "Country GM", 0);
    expect((await request(app).get("/api/auth/me").set(token)).status).toBe(200);
    const global = await access("admin", id, { global: true });
    expect(global.status).toBe(200);
    expect(global.body.person).toMatchObject({ global: true, role: "Super Admin", countries: [] });
    row = await Admin.findById(id).lean();
    expect(row.role).toBe("Super Admin");
    expect(row.access).toBeUndefined();
    expect(row.authTokenVersion).toBe(1);
    expect((await request(app).get("/api/auth/me").set(token)).status).toBe(401);

    // And back to one country.
    const back = await access("admin", id, { countries: [{ code: "AE", role: "Admin" }] });
    expect(back.status).toBe(200);
    row = await Admin.findById(id).lean();
    expect(row).toMatchObject({ role: "Admin", countryCode: "AE", authTokenVersion: 2 });

    // Bad lists change nothing.
    expect((await access("admin", id, { countries: [] })).body.code).toBe("ACCESS_EMPTY");
    expect((await access("admin", id, { countries: [{ code: "AE", role: "Super Admin" }] })).body.code).toBe("ACCESS_INVALID");
    expect((await access("admin", "000000000000000000000000", { countries: [{ code: "AE", role: "Admin" }] })).status).toBe(404);
    expect((await access("boss", id, { countries: [{ code: "AE", role: "Admin" }] })).status).toBe(400);
    expect((await Admin.findById(id).lean()).countryCode).toBe("AE");
  });

  test("finance and HR lists change; finance cannot be made global; HR can", async () => {
    const fin = (await make(financeBody())).body.person.id;
    const changed = await access("finance", fin, { countries: [{ code: "AE", role: "admin" }, { code: "EG", role: "operator" }] });
    expect(changed.status).toBe(200);
    expect(await FinanceUser.findById(fin).lean()).toMatchObject({ countryCode: "AE", role: "admin" });
    expect((await access("finance", fin, { global: true })).body.code).toBe("ACCESS_INVALID");
    // Qatar lost the person, Egypt gained them, the Emirates changed role: all three are filed.
    expect((await auditOf("staff_access_change", fin)).map((r) => r.countryCode)).toEqual(["AE", "EG", "QA"]);

    const hr = (await make(hrBody())).body.person.id;
    const hq = await access("hr", hr, { global: true });
    expect(hq.body.person).toMatchObject({ global: true, role: "head_office", countries: [] });
    const row = await HrUser.findById(hr).lean();
    expect(row.role).toBe("head_office");
    expect(row.access).toBeUndefined();
    const down = await access("hr", hr, { countries: [{ code: "QA", role: "officer" }] });
    expect(down.body.person).toMatchObject({ global: false, role: "officer", countries: [{ code: "QA", role: "officer" }] });
  });

  test("head office keeps at least one Super Admin, and you cannot demote yourself", async () => {
    const self = await access("admin", SUPER_ID, { countries: [{ code: "QA", role: "Admin" }] });
    expect([self.status, self.body.code]).toEqual([400, "NOT_YOURSELF"]);
    const other = (await make(adminBody({ email: "chief@test.local", global: true }))).body.person.id;
    // Two Super Admins: the other may be made a country admin.
    expect((await access("admin", other, { countries: [{ code: "QA", role: "Admin" }] })).status).toBe(200);
    // The only Super Admin left on is never taken away. (Through the website
    // the caller is always another one, so this is the service's own guard.)
    const service = require("../../clicks-admin-api/src/services/superStaff");
    await expect(service.setAccess("admin", SUPER_ID, { countries: [{ code: "QA", role: "Admin" }] }, other)).rejects.toMatchObject({
      status: 400,
      code: "LAST_SUPER_ADMIN",
    });
    await expect(service.setActive("admin", SUPER_ID, { active: false }, other)).rejects.toMatchObject({
      code: "LAST_SUPER_ADMIN",
    });
    expect(await Admin.findById(SUPER_ID).lean()).toMatchObject({ role: "Super Admin", isActive: true });
  });
});

describe("Switching off and on", () => {
  test("off ends the sign-in at once for each kind; on lets them back", async () => {
    const adminId = (await make(adminBody())).body.person.id;
    const finId = (await make(financeBody())).body.person.id;
    const hrId = (await make(hrBody())).body.person.id;

    const adminToken = tokenFor(adminId, "Admin", 0);
    const finToken = bearer((await financeSignIn("layla.books@test.local")).body.accessToken);
    const hrToken = bearer((await hrSignIn("samir.hr@test.local")).body.token);
    expect((await request(app).get("/api/auth/me").set(adminToken)).status).toBe(200);
    expect((await request(app).get("/api/finance/me").set(finToken)).status).toBe(200);
    expect((await request(app).get("/api/hr/me").set(hrToken)).status).toBe(200);

    for (const [kind, id] of [["admin", adminId], ["finance", finId], ["hr", hrId]]) {
      const off = await active(kind, id, false);
      expect([kind, off.status, off.body.person.active]).toEqual([kind, 200, false]);
    }
    expect([401, 403]).toContain((await request(app).get("/api/auth/me").set(adminToken)).status);
    expect([401, 403]).toContain((await request(app).get("/api/finance/me").set(finToken)).status);
    expect([401, 403]).toContain((await request(app).get("/api/hr/me").set(hrToken)).status);
    expect((await financeSignIn("layla.books@test.local")).status).not.toBe(200);
    expect((await hrSignIn("samir.hr@test.local")).status).not.toBe(200);

    // Filed under every country the person works in.
    expect((await auditOf("staff_active", adminId)).map((r) => r.countryCode)).toEqual(["EG", "QA"]);
    const [row] = await auditOf("staff_active", finId);
    expect(row.changes).toMatchObject({ before: { active: true }, after: { active: false } });

    for (const [kind, id] of [["admin", adminId], ["finance", finId], ["hr", hrId]]) {
      expect((await active(kind, id, true)).body.person.active).toBe(true);
    }
    expect((await financeSignIn("layla.books@test.local")).status).toBe(200);
    expect((await hrSignIn("samir.hr@test.local")).status).toBe(200);
    // The admin's old sign-in stays ended: switching off raised its version.
    expect((await request(app).get("/api/auth/me").set(adminToken)).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set(tokenFor(adminId, "Admin", 1))).status).toBe(200);
  });

  test("not yourself, and only true or false", async () => {
    const self = await active("admin", SUPER_ID, false);
    expect([self.status, self.body.code]).toEqual([400, "NOT_YOURSELF"]);
    const odd = await active("admin", EG_ADMIN_ID, "no");
    expect([odd.status, odd.body.code]).toEqual([400, "ACTIVE_INVALID"]);
    expect((await active("finance", "000000000000000000000000", false)).status).toBe(404);
    // Another Super Admin can be switched off by head office.
    const other = (await make(adminBody({ email: "chief@test.local", global: true }))).body.person.id;
    expect((await active("admin", other, false)).body.person).toMatchObject({ global: true, active: false });
    expect((await Admin.findById(SUPER_ID).lean()).isActive).toBe(true);
  });
});

describe("A new password", () => {
  test("ends the old sign-ins of each kind; the admin chooses their own next time", async () => {
    const adminId = (await make(adminBody())).body.person.id;
    const finId = (await make(financeBody())).body.person.id;
    const hrId = (await make(hrBody())).body.person.id;
    await Admin.updateOne({ _id: adminId }, { $set: { mustChangePassword: false } });

    const adminToken = tokenFor(adminId, "Admin", 0);
    const finToken = bearer((await financeSignIn("layla.books@test.local")).body.accessToken);
    const hrToken = bearer((await hrSignIn("samir.hr@test.local")).body.token);

    expect((await password("admin", adminId, "short")).body.code).toBe("WEAK_PASSWORD");
    for (const [kind, id] of [["admin", adminId], ["finance", finId], ["hr", hrId]]) {
      const res = await password(kind, id, "second-pass-2026");
      expect([kind, res.status, res.body]).toEqual([kind, 200, { ok: true }]);
    }
    expect((await request(app).get("/api/auth/me").set(adminToken)).status).toBe(401);
    expect((await request(app).get("/api/finance/me").set(finToken)).status).toBe(401);
    expect((await request(app).get("/api/hr/me").set(hrToken)).status).toBe(401);

    const admin = await Admin.findById(adminId).select("+password").lean();
    expect(admin.mustChangePassword).toBe(true);
    expect(comparePassword("second-pass-2026", admin.password)).toBe(true);
    expect((await financeSignIn("layla.books@test.local")).status).toBe(401);
    expect((await financeSignIn("layla.books@test.local", "second-pass-2026")).status).toBe(200);
    expect((await hrSignIn("samir.hr@test.local", "second-pass-2026")).status).toBe(200);

    const rows = await auditOf("staff_password", hrId);
    expect(rows.map((r) => r.countryCode)).toEqual(["EG", "QA"]);
    expect(JSON.stringify(rows)).not.toContain("second-pass-2026");
    expect((await password("admin", SUPER_ID, "second-pass-2026")).body.code).toBe("NOT_YOURSELF");
    expect((await password("hr", "000000000000000000000000", "second-pass-2026")).status).toBe(404);
  });
});

describe("Head office's lists count a person in each country", () => {
  test("/super/access, /super/staff and the launch checklist", async () => {
    // Admin in Qatar, Country GM in Egypt; finance in Qatar and the Emirates; HR in Egypt and Qatar.
    const noor = (
      await make(adminBody({ countries: [{ code: "QA", role: "Admin" }, { code: "EG", role: "Country GM" }] }))
    ).body.person.id;
    await make(adminBody({ email: "dispatch@test.local", firstName: "Dana", countries: [{ code: "AE", role: "Job Dispatcher" }, { code: "QA", role: "Coordinator" }] }));
    await make(financeBody());
    await make(hrBody());

    const accessList = (await request(app).get("/api/super/access").set(asSuper())).body;
    const of = (code) => accessList.countries.find((c) => c.code === code);
    const inQatar = of("QA").people.find((p) => p.id === noor);
    const inEgypt = of("EG").people.find((p) => p.id === noor);
    expect(inQatar).toMatchObject({ role: "Admin", countries: [{ code: "QA", role: "Admin" }, { code: "EG", role: "Country GM" }] });
    expect(inEgypt).toMatchObject({ role: "Country GM" });
    expect(of("AE").people.map((p) => [p.name, p.role])).toEqual(
      expect.arrayContaining([
        ["Dana Example", "Job Dispatcher"],
        ["Layla Books", "Finance operator"],
      ])
    );
    expect(of("QA").people.map((p) => [p.name, p.role])).toEqual(
      expect.arrayContaining([
        ["Layla Books", "Finance admin"],
        ["Samir People", "HR officer"],
        ["Dana Example", "Coordinator"],
      ])
    );
    expect(of("EG").people.find((p) => p.name === "Samir People").role).toBe("HR manager");
    // Counted once: Head Office, Egypt Admin, Noor, Dana, Layla, Samir.
    expect(accessList.counts.people).toBe(6);

    const staff = (await request(app).get("/api/super/staff").set(asSuper())).body.countries;
    const team = (code) => staff.find((c) => c.code === code);
    expect(team("QA").admins.map((a) => a.email)).toEqual(["noor@test.local"]);
    expect(team("QA").dispatchers).toBe(1);
    expect(team("EG").country_gms.map((a) => a.email)).toEqual(["noor@test.local"]);
    expect(team("EG").admins.map((a) => a.email)).toEqual(["eg@test.local"]);
    expect(team("AE").dispatchers).toBe(1);
    expect(team("AE").finance_users.map((u) => u.email)).toEqual(["layla.books@test.local"]);
    expect(team("QA").finance_users.map((u) => u.email)).toEqual(["layla.books@test.local"]);
    expect(team("EG").finance_users).toEqual([]);

    const launch = (await request(app).get("/api/super/insights/launch").set(asSuper())).body.countries;
    const step = (code, key) => launch.find((c) => c.code === code).steps.find((s) => s.key === key);
    expect(step("EG", "gm").done).toBe(true);
    expect(step("QA", "gm").done).toBe(false);
    expect(step("AE", "finance").done).toBe(true);
    expect(step("EG", "finance").done).toBe(false);

    // Switched off: no longer counted as working there.
    await active("admin", noor, false);
    const after = (await request(app).get("/api/super/staff").set(asSuper())).body.countries;
    expect(after.find((c) => c.code === "EG").country_gms).toEqual([]);
  });
});
