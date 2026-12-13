/**
 * HR logins made from the admin portal (13 Dec 2026), as finance logins are:
 *  - a full admin adds, edits and switches off the HR logins of their own
 *    country; office staff below full admin are refused;
 *  - the login signs in to the HR portal, and sets up two-step there;
 *  - only a Super Admin gives or changes a head office login;
 *  - a password reset, a two-step reset and switching off end the person's
 *    sign-ins;
 *  - each country's admins see their own country's HR logins only;
 *  - every change is in the admin audit log and the HR audit log.
 * Every person here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { generateAccessToken } = require("../../clicks-admin-api/src/utils/authUtils");

const { Admin, AdminAuditLog, HrUser, HrAuditLog, Country } = models;

const PASSWORD = "hr-login-pass-1";
let app;
let seq = 0;

async function staff(role, countryCode = "QA") {
  seq += 1;
  return Admin.create({
    firstName: role.split(" ")[0],
    lastName: `Tester${seq}`,
    role,
    countryCode,
    email: `staff-${seq}-${Date.now()}@test.local`,
    phone: `+9746660${String(1000 + seq)}`,
    password: "x".repeat(20),
    isActive: true,
  });
}

const as = (admin) => ({
  Authorization: `Bearer ${generateAccessToken({
    id: String(admin._id),
    role: admin.role,
    email: admin.email,
    authTokenVersion: 0,
  })}`,
});

const add = (who, body) =>
  request(app)
    .post("/api/hr-users")
    .set(as(who))
    .send({ name: "Mona Example", email: `hr-${(seq += 1)}@test.local`, password: PASSWORD, ...body });

const hrSignIn = (email, password = PASSWORD) => request(app).post("/api/hr/auth/login").send({ email, password });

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

describe("HR logins from the admin portal", () => {
  test("an admin adds an HR manager who can then sign in to the HR portal", async () => {
    const admin = await staff("Admin");
    const made = await add(admin, { name: "Mona Example", email: "Mona.HR@Test.local", role: "manager" });
    expect(made.status).toBe(201);
    expect(made.body.user).toMatchObject({
      name: "Mona Example",
      email: "mona.hr@test.local",
      role: "manager",
      active: true,
      two_step: false,
    });
    expect(made.body.user.password).toBeUndefined();

    const stored = await HrUser.findOne({ email: "mona.hr@test.local" }).select("+password").lean();
    expect(stored.countryCode).toBe("QA");
    expect(stored.password).not.toBe(PASSWORD);

    const signIn = await hrSignIn("mona.hr@test.local");
    expect(signIn.status).toBe(200);
    expect(signIn.body.user).toMatchObject({ role: "manager", country: { code: "QA" } });

    const list = await request(app).get("/api/hr-users").set(as(admin));
    expect(list.status).toBe(200);
    expect(list.body.users.map((u) => u.email)).toEqual(["mona.hr@test.local"]);
  });

  test("with two-step required, the new login is asked to set it up at its first sign-in", async () => {
    const admin = await staff("Country GM");
    const made = await add(admin, { email: "first@test.local" });
    expect(made.status).toBe(201);
    expect(made.body.user.role).toBe("officer");
    process.env.HR_TWO_STEP = "";
    const signIn = await hrSignIn("first@test.local");
    expect(signIn.body.step).toBe("two_step_setup");
    expect(signIn.body.token).toBeUndefined();
  });

  test("office staff below full admin cannot see or add HR logins", async () => {
    for (const role of ["Job Dispatcher", "Call Center Agent"]) {
      const person = await staff(role);
      expect((await request(app).get("/api/hr-users").set(as(person))).status).toBe(403);
      expect((await add(person, {})).status).toBe(403);
    }
    expect(await HrUser.countDocuments({})).toBe(0);
    expect((await request(app).get("/api/hr-users")).status).toBe(401);
  });

  test("a short password, a missing name and a taken email are refused", async () => {
    const admin = await staff("Admin");
    const short = await add(admin, { password: "short-1" });
    expect([short.status, short.body.code]).toEqual([400, "WEAK_PASSWORD"]);
    const nameless = await add(admin, { name: "  " });
    expect([nameless.status, nameless.body.code]).toEqual([400, "MISSING"]);
    const badRole = await add(admin, { role: "boss" });
    expect(badRole.status).toBe(403);

    expect((await add(admin, { email: "taken@test.local" })).status).toBe(201);
    // The same email cannot be given a second login, even in another country.
    const egypt = await staff("Country GM", "EG");
    const again = await add(egypt, { email: "TAKEN@test.local" });
    expect([again.status, again.body.code]).toEqual([409, "EMAIL_TAKEN"]);
  });

  test("only a Super Admin gives or changes a head office login", async () => {
    const admin = await staff("Admin");
    const boss = await staff("Super Admin");

    const refused = await add(admin, { role: "head_office" });
    expect([refused.status, refused.body.code]).toEqual([403, "HEAD_OFFICE_ONLY"]);

    const officer = (await add(admin, {})).body.user;
    const promote = await request(app).patch(`/api/hr-users/${officer.id}`).set(as(admin)).send({ role: "head_office" });
    expect(promote.status).toBe(403);
    expect((await HrUser.findById(officer.id).lean()).role).toBe("officer");

    const head = await add(boss, { role: "head_office", email: "head@test.local" });
    expect(head.status).toBe(201);
    const id = head.body.user.id;
    for (const call of [
      request(app).patch(`/api/hr-users/${id}`).set(as(admin)).send({ active: false }),
      request(app).post(`/api/hr-users/${id}/reset-password`).set(as(admin)).send({ password: "another-pass-123" }),
      request(app).post(`/api/hr-users/${id}/reset-two-step`).set(as(admin)),
    ]) {
      const res = await call;
      expect([res.status, res.body.code]).toEqual([403, "HEAD_OFFICE_ONLY"]);
    }
    expect((await HrUser.findById(id).lean()).isActive).toBe(true);

    const off = await request(app).patch(`/api/hr-users/${id}`).set(as(boss)).send({ active: false });
    expect([off.status, off.body.user.active]).toEqual([200, false]);
  });

  test("editing, switching off, a password reset and a two-step reset", async () => {
    const admin = await staff("Admin");
    const made = (await add(admin, { email: "edit@test.local" })).body.user;

    const edit = await request(app)
      .patch(`/api/hr-users/${made.id}`)
      .set(as(admin))
      .send({ name: "Mona Renamed", role: "manager" });
    expect(edit.status).toBe(200);
    expect(edit.body.user).toMatchObject({ name: "Mona Renamed", role: "manager", active: true });

    // A password reset ends the sign-in made with the old one.
    const token = (await hrSignIn("edit@test.local")).body.token;
    const hr = { Authorization: `Bearer ${token}` };
    expect((await request(app).get("/api/hr/me").set(hr)).status).toBe(200);
    const short = await request(app).post(`/api/hr-users/${made.id}/reset-password`).set(as(admin)).send({ password: "short" });
    expect(short.status).toBe(400);
    const reset = await request(app)
      .post(`/api/hr-users/${made.id}/reset-password`)
      .set(as(admin))
      .send({ password: "brand-new-pass-1" });
    expect(reset.status).toBe(200);
    expect((await request(app).get("/api/hr/me").set(hr)).status).toBe(401);
    expect((await hrSignIn("edit@test.local")).status).toBe(401);
    expect((await hrSignIn("edit@test.local", "brand-new-pass-1")).status).toBe(200);

    // A lost phone: two-step is cleared, to be set up again at the next sign-in.
    await HrUser.updateOne({ _id: made.id }, { $set: { "twoStep.enabledAt": new Date(), "twoStep.secret": "S" } });
    expect((await request(app).get("/api/hr-users").set(as(admin))).body.users[0].two_step).toBe(true);
    const cleared = await request(app).post(`/api/hr-users/${made.id}/reset-two-step`).set(as(admin));
    expect([cleared.status, cleared.body.user.two_step]).toEqual([200, false]);
    const row = await HrUser.findById(made.id).select("+twoStep.secret").lean();
    expect(row.twoStep.secret).toBeNull();

    // Switched off: the open sign-in ends and no new one is let in.
    const live = { Authorization: `Bearer ${(await hrSignIn("edit@test.local", "brand-new-pass-1")).body.token}` };
    const off = await request(app).patch(`/api/hr-users/${made.id}`).set(as(admin)).send({ active: false });
    expect([off.status, off.body.user.active]).toEqual([200, false]);
    expect((await request(app).get("/api/hr/me").set(live)).status).toBe(403);
    const shut = await hrSignIn("edit@test.local", "brand-new-pass-1");
    expect([shut.status, shut.body.code]).toEqual([403, "ACCOUNT_INACTIVE"]);
  });

  test("each country's admins see and change their own country's HR logins only", async () => {
    const qatar = await staff("Admin", "QA");
    const egypt = await staff("Country GM", "EG");
    const qa = (await add(qatar, { email: "qa-hr@test.local" })).body.user;
    const eg = (await add(egypt, { email: "eg-hr@test.local" })).body.user;
    expect((await HrUser.findById(eg.id).lean()).countryCode).toBe("EG");

    const qaList = (await request(app).get("/api/hr-users").set(as(qatar))).body.users.map((u) => u.email);
    const egList = (await request(app).get("/api/hr-users").set(as(egypt))).body.users.map((u) => u.email);
    expect(qaList).toEqual(["qa-hr@test.local"]);
    expect(egList).toEqual(["eg-hr@test.local"]);

    const reach = await request(app).patch(`/api/hr-users/${qa.id}`).set(as(egypt)).send({ active: false });
    expect(reach.status).toBe(404);
    expect((await HrUser.findById(qa.id).lean()).isActive).toBe(true);

    // A Super Admin works for Egypt by switching to it.
    const boss = await staff("Super Admin", "QA");
    const there = await request(app).get("/api/hr-users").set({ ...as(boss), "X-Country": "EG" });
    expect(there.body.users.map((u) => u.email)).toEqual(["eg-hr@test.local"]);
  });

  test("every change is written to the admin audit log and the HR audit log", async () => {
    const admin = await staff("Admin");
    const made = (await add(admin, { email: "audit@test.local", role: "manager" })).body.user;
    await request(app).post(`/api/hr-users/${made.id}/reset-two-step`).set(as(admin));

    const adminRows = await AdminAuditLog.find({ entity_type: "HrUser" }).sort({ _id: 1 }).lean();
    expect(adminRows.map((r) => r.action)).toEqual(["hr_user.created", "hr_user.updated"]);
    expect(String(adminRows[0].admin_id)).toBe(String(admin._id));
    expect(JSON.stringify(adminRows)).not.toContain(PASSWORD);

    const hrRows = await HrAuditLog.find({}).sort({ at: 1, _id: 1 }).lean();
    expect(hrRows.map((r) => [r.action, r.subject, r.actor.kind])).toEqual([
      ["user.created", "audit@test.local", "admin"],
      ["user.updated", "audit@test.local", "admin"],
    ]);
    expect(hrRows[0].actor.name).toBe(`${admin.firstName} ${admin.lastName}`);
    expect(hrRows[1].detail).toEqual({ two_step: "reset" });
  });
});
