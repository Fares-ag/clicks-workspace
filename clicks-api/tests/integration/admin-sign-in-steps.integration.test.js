/**
 * Signing in to the admin: the password alone for everyone, as before; a new
 * password when head office has asked for one; and a code from an
 * authenticator app for those who turned two-step sign-in on.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { Admin } = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { hashPassword, comparePassword } = require("../../clicks-admin-api/src/utils/authUtils");
const twoStep = require("../../clicks-admin-api/src/utils/twoStep");

const SUPER_ID = "507f1f77bcf86cd799439011";
const OTHER_SUPER_ID = "507f1f77bcf86cd799439012";
const ADMIN_ID = "507f1f77bcf86cd799439022";
const OLD = "Admin123!";
const GOOD = "harbour-lantern-47";

let app;

beforeAll(async () => {
  await connectTestDb();
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  const base = { phone: "+97466600001", password: hashPassword(OLD), isActive: true, countryCode: "QA" };
  await Admin.create([
    { ...base, _id: SUPER_ID, firstName: "Head", lastName: "Office", role: "Super Admin", email: "admin@clicks.local" },
    { ...base, _id: OTHER_SUPER_ID, firstName: "Second", lastName: "Chief", role: "Super Admin", email: "chief@sanad.test" },
    { ...base, _id: ADMIN_ID, firstName: "Doha", lastName: "Dispatcher", role: "Job Dispatcher", email: "dispatch@sanad.test" },
  ]);
});

const signIn = (body) => request(app).post("/api/auth/login").send(body);
const asSuper = () => bearer(adminToken("Super Admin", SUPER_ID));
const asDispatcher = () => bearer(adminToken("Job Dispatcher", ADMIN_ID));
const post = (path, body = {}, headers = asSuper()) => request(app).post(path).set(headers).send(body);
const codeNow = (key, stepsAhead = 0) => twoStep.codeFor(key, twoStep.counterAt() + stepsAhead);

describe("Signing in as before", () => {
  test("email and password give tokens, with no extra step", async () => {
    const res = await signIn({ email: "dispatch@sanad.test", password: OLD });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    expect(res.body.step).toBeUndefined();
    expect(res.body.user).toMatchObject({ role: "Job Dispatcher", email: "dispatch@sanad.test" });
    expect((await signIn({ email: "dispatch@sanad.test", password: "wrong" })).status).toBe(401);
  });
});

describe("A new password asked for by head office", () => {
  test("only head office can ask, and can take the request back", async () => {
    expect((await post(`/api/super/people/${ADMIN_ID}/new-password`, {}, asDispatcher())).status).toBe(403);
    const asked = await post(`/api/super/people/${ADMIN_ID}/new-password`);
    expect(asked.status).toBe(200);
    expect(asked.body).toMatchObject({ asked: true, name: "Doha Dispatcher" });
    expect((await Admin.findById(ADMIN_ID).lean()).mustChangePassword).toBe(true);
    const back = await post(`/api/super/people/${ADMIN_ID}/new-password`, { on: false });
    expect(back.body.asked).toBe(false);
    expect((await signIn({ email: "dispatch@sanad.test", password: OLD })).body.accessToken).toBeTruthy();
    expect((await post("/api/super/people/000000000000000000000000/new-password")).status).toBe(404);
  });

  test("the next sign-in asks for a new password and gives no tokens until a good one is chosen", async () => {
    await post(`/api/super/people/${ADMIN_ID}/new-password`);
    const first = await signIn({ email: "dispatch@sanad.test", password: OLD });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ step: "new_password" });

    for (const [weak, why] of [
      ["short1", /at least 10/],
      ["onlylettershere", /number/],
      ["MyAdmin123!!", /easy to guess/],
      ["dispatch-2026-x", /email/],
      [OLD + "x", /easy to guess/],
    ]) {
      const res = await signIn({ email: "dispatch@sanad.test", password: OLD, newPassword: weak });
      expect([weak, res.status, res.body.step]).toEqual([weak, 400, "new_password"]);
      expect(res.body.message).toMatch(why);
      expect(res.body.accessToken).toBeUndefined();
    }
    // The wrong current password never reaches this step.
    expect((await signIn({ email: "dispatch@sanad.test", password: "nope", newPassword: GOOD })).status).toBe(401);

    const done = await signIn({ email: "dispatch@sanad.test", password: OLD, newPassword: GOOD });
    expect(done.status).toBe(200);
    expect(done.body.accessToken).toBeTruthy();
    const saved = await Admin.findById(ADMIN_ID).select("+password").lean();
    expect(saved.mustChangePassword).toBe(false);
    expect(comparePassword(GOOD, saved.password)).toBe(true);

    expect((await signIn({ email: "dispatch@sanad.test", password: OLD })).status).toBe(401);
    const again = await signIn({ email: "dispatch@sanad.test", password: GOOD });
    expect(again.body.accessToken).toBeTruthy();
    expect(again.body.step).toBeUndefined();
  });

  test("head office can ask every set-up account at once", async () => {
    const res = await post("/api/super/people/new-password/set-up-accounts");
    expect(res.status).toBe(200);
    expect(res.body.asked).toBe(1); // admin@clicks.local only
    expect((await Admin.findById(SUPER_ID).lean()).mustChangePassword).toBe(true);
    expect((await Admin.findById(ADMIN_ID).lean()).mustChangePassword).toBe(false);
    expect((await post("/api/super/people/new-password/set-up-accounts", {}, asDispatcher())).status).toBe(403);
  });

  test("the people list says who has been asked", async () => {
    await post(`/api/super/people/${ADMIN_ID}/new-password`);
    const list = await request(app).get("/api/super/access").set(asSuper());
    const qatar = list.body.countries.find((c) => c.code === "QA");
    expect(qatar.people.find((p) => p.id === ADMIN_ID)).toMatchObject({ new_password_asked: true, two_step: false });
    expect(list.body.head_office.find((p) => p.id === SUPER_ID)).toMatchObject({ new_password_asked: false, two_step: false });
  });
});

describe("Two-step sign-in", () => {
  async function turnOn() {
    const start = await post("/api/auth/two-step/start");
    expect(start.status).toBe(200);
    expect(start.body.key).toMatch(/^[A-Z2-7]{32}$/);
    expect(start.body.link).toContain(`secret=${start.body.key}`);
    // Not in force until a code proves the app has the key.
    expect((await signIn({ email: "admin@clicks.local", password: OLD })).body.accessToken).toBeTruthy();
    expect((await post("/api/auth/two-step/confirm", { code: "000000" })).status).toBe(400);
    const confirm = await post("/api/auth/two-step/confirm", { code: codeNow(start.body.key) });
    expect(confirm.status).toBe(200);
    return start.body.key;
  }

  test("is for head office's own accounts", async () => {
    expect((await request(app).get("/api/auth/two-step").set(asDispatcher())).status).toBe(403);
    expect((await post("/api/auth/two-step/start", {}, asDispatcher())).status).toBe(403);
    expect((await request(app).get("/api/auth/two-step").set(asSuper())).body).toEqual({ enabled: false, enabled_at: null });
  });

  test("once on, the password alone gives no tokens; the app's code does, once", async () => {
    const key = await turnOn();
    expect((await request(app).get("/api/auth/two-step").set(asSuper())).body.enabled).toBe(true);

    const first = await signIn({ email: "admin@clicks.local", password: OLD });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ step: "two_step" });

    const wrong = await signIn({ email: "admin@clicks.local", password: OLD, code: "123456" });
    expect([wrong.status, wrong.body.step, wrong.body.accessToken]).toEqual([401, "two_step", undefined]);
    // A code without the password is nothing.
    expect((await signIn({ email: "admin@clicks.local", password: "nope", code: codeNow(key, 1) })).status).toBe(401);

    // The confirming code was this step's, so the next step's code is the first usable one.
    const next = codeNow(key, 1);
    const ok = await signIn({ email: "admin@clicks.local", password: OLD, code: next });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
    // The same code a second time is refused.
    expect((await signIn({ email: "admin@clicks.local", password: OLD, code: next })).status).toBe(401);

    // The key is not readable in the database, and never sent to anyone.
    const stored = await Admin.findById(SUPER_ID).select("+twoStep.secret").lean();
    expect(stored.twoStep.secret).not.toContain(key);
    const list = await request(app).get("/api/super/access").set(asSuper());
    expect(JSON.stringify(list.body)).not.toContain(key);
    expect(list.body.head_office.find((p) => p.id === SUPER_ID).two_step).toBe(true);
    // Everyone else still signs in with the password alone.
    expect((await signIn({ email: "dispatch@sanad.test", password: OLD })).body.accessToken).toBeTruthy();
  });

  test("it is turned off with a code, or by another Super Admin when the phone is lost", async () => {
    await turnOn();
    expect((await post("/api/auth/two-step/off", { code: "000000" })).status).toBe(400);
    // Nobody resets their own, and nobody outside head office resets anyone's.
    expect((await post(`/api/super/people/${SUPER_ID}/two-step/reset`)).status).toBe(400);
    expect((await post(`/api/super/people/${SUPER_ID}/two-step/reset`, {}, asDispatcher())).status).toBe(403);
    const other = bearer(adminToken("Super Admin", OTHER_SUPER_ID));
    const reset = await post(`/api/super/people/${SUPER_ID}/two-step/reset`, {}, other);
    expect(reset.status).toBe(200);
    expect(reset.body.name).toBe("Head Office");
    expect((await signIn({ email: "admin@clicks.local", password: OLD })).body.accessToken).toBeTruthy();

    // On again, then off by its owner with a code.
    const start = await post("/api/auth/two-step/start");
    await post("/api/auth/two-step/confirm", { code: codeNow(start.body.key) });
    const off = await post("/api/auth/two-step/off", { code: codeNow(start.body.key, 1) });
    expect(off.status).toBe(200);
    expect(off.body.enabled).toBe(false);
    expect((await signIn({ email: "admin@clicks.local", password: OLD })).body.accessToken).toBeTruthy();
  });

  test("both steps together: the code first, then the new password", async () => {
    const key = await turnOn();
    await post(`/api/super/people/${SUPER_ID}/new-password`);
    expect((await signIn({ email: "admin@clicks.local", password: OLD })).body).toEqual({ step: "two_step" });
    const code = codeNow(key, 1);
    const afterCode = await signIn({ email: "admin@clicks.local", password: OLD, code });
    expect(afterCode.body).toEqual({ step: "new_password" });
    // The same code goes again with the new password: it is only used up
    // when the sign-in completes.
    const done = await signIn({ email: "admin@clicks.local", password: OLD, code, newPassword: GOOD });
    expect(done.status).toBe(200);
    expect(done.body.accessToken).toBeTruthy();
    expect((await signIn({ email: "admin@clicks.local", password: GOOD, code })).status).toBe(401);
  });
});
