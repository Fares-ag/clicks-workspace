/**
 * Admin rows written before countries existed have no countryCode at all
 * (found on live, 16 Dec 2026: most office staff). New rows get "QA" from the
 * schema default, so other tests never see such a row. They must keep
 * working as Qatar staff under the several-countries rules.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const { Admin } = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const fcm = jest.requireActual("../../clicks-customer-tech-api/src/services/fcmService");

let adminApp;
const PASSWORD = "legacy-pass-12345";

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});
afterAll(disconnectTestDb);

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await mongoose.connection.db.collection("countries").insertOne({
    _id: "EG", code: "EG", active: true, brandName: "Sanad RSA", legalName: "Sanad RSA",
    names: { en: "Egypt", ar: "مصر" }, timezone: "Africa/Cairo", callingCode: "+20",
    nationalLength: { min: 10, max: 10 }, currency: "EGP", mapCenter: { lat: 30, lng: 31 }, paymentAdapter: "cash_only",
  });
  registry.clearCountryCache();
  const hash = bcrypt.hashSync(PASSWORD, 4);
  // Raw inserts: no countryCode field, as on live.
  await Admin.collection.insertMany([
    { firstName: "Old", lastName: "Dispatcher", email: "old-dispatch@test.local", phone: "+97466000001", password: hash, role: "Job Dispatcher", isActive: true, fcm_token: "tok-old-dispatch" },
    { firstName: "Old", lastName: "Super", email: "old-super@test.local", phone: "+97466000002", password: hash, role: "Super Admin", isActive: true, fcm_token: "tok-old-super" },
    { firstName: "Old", lastName: "GM", email: "old-gm@test.local", phone: "+97466000003", password: hash, role: "Country GM", isActive: true, countryCode: "QA" },
  ]);
});

async function signIn(email) {
  const res = await request(adminApp).post("/api/auth/login").send({ email, password: PASSWORD });
  return res;
}

test("a live-style dispatcher with no saved country signs in and works as Qatar staff", async () => {
  const login = await signIn("old-dispatch@test.local");
  expect(login.status).toBe(200);
  expect(login.body.countries.map((c) => [c.code, c.role])).toEqual([["QA", "Job Dispatcher"]]);
  const auth = { Authorization: `Bearer ${login.body.accessToken}` };

  const jobs = await request(adminApp).get("/api/jobs").set(auth);
  expect(jobs.status).toBe(200);
  // Naming Qatar is fine; naming Egypt is refused.
  expect((await request(adminApp).get("/api/jobs").set({ ...auth, "X-Country": "QA" })).status).toBe(200);
  const egypt = await request(adminApp).get("/api/jobs").set({ ...auth, "X-Country": "EG" });
  expect([egypt.status, egypt.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);

  const me = await request(adminApp).get("/api/auth/me").set(auth);
  expect(me.status).toBe(200);
  const countries = await request(adminApp).get("/api/countries").set(auth);
  expect(countries.body.countries ? countries.body.countries.map((c) => c.code) : countries.body.map((c) => c.code)).toEqual(["QA"]);
});

test("the Qatar GM's staff list includes the live-style dispatcher", async () => {
  const login = await signIn("old-gm@test.local");
  expect(login.status).toBe(200);
  const list = await request(adminApp).get("/api/admins").set({ Authorization: `Bearer ${login.body.accessToken}` });
  expect(list.status).toBe(200);
  const rows = list.body.admins || list.body.data || list.body;
  expect(JSON.stringify(rows)).toContain("old-dispatch@test.local");
  expect(JSON.stringify(rows)).not.toContain("old-super@test.local");
});

test("dispatch alerts for Qatar reach the live-style dispatcher and the Super Admin", async () => {
  const out = await fcm.adminDispatchRecipients("admin_sos", { countryCode: "QA" });
  expect(out.map((r) => r.fcm_token).sort()).toEqual(["tok-old-dispatch", "tok-old-super"]);
  const eg = await fcm.adminDispatchRecipients("admin_sos", { countryCode: "EG" });
  expect(eg.map((r) => r.fcm_token)).toEqual(["tok-old-super"]);
});
