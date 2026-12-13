/**
 * HR's go-online rules, through the technician app's own route (13 Dec 2026):
 *  - with the HR switches off (the default) nothing changes for a technician,
 *    even with an expired licence or an approved leave;
 *  - with them on, a long-expired licence or an approved leave today refuses
 *    "Online" with a reason the app can show, and the technician stays offline;
 *  - going offline is never touched.
 * Every person here is made up.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { technicianToken, bearer } = require("../helpers/tokens");
const { seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const gate = require("../../clicks-shared/services/hrOnlineGate");

const { HrUser, Technician } = models;
const DAY_MS = 24 * 3600 * 1000;
const TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Qatar",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

let techApp;
let adminApp;

beforeAll(async () => {
  await connectTestDb();
  process.env.HR_TWO_STEP = "optional";
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  gate.clearCache();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
});

async function setUp(technicianFields = {}) {
  const manager = await HrUser.create({
    name: "Sample Manager",
    email: "hr-manager@test.local",
    password: bcrypt.hashSync("hr-portal-pass-1", 4),
    role: "manager",
    countryCode: "QA",
  });
  const hr = { Authorization: `Bearer ${hrAuth.tokenFor(manager)}` };
  const tech = await seedTechnician({ currentStatus: "Offline", ...technicianFields });
  await request(adminApp).post("/api/hr/staff/bring-in").set(hr);
  const file = (await request(adminApp).get("/api/hr/staff").set(hr)).body.staff[0];
  return { hr, tech, file, auth: bearer(technicianToken(tech._id)) };
}

const goOnline = (auth) => request(techApp).patch("/api/technicians/status").set(auth).send({ status: "Online" });
const goOffline = (auth) => request(techApp).patch("/api/technicians/status").set(auth).send({ status: "Offline" });
const statusOf = async (tech) => (await Technician.findById(tech._id).select("currentStatus").lean()).currentStatus;

async function switchOn(hr, switches) {
  const saved = await request(adminApp)
    .put("/api/hr/settings")
    .set(hr)
    .send({ switches: { block_on_leave: false, block_expired_documents: false, expired_grace_days: 7, ...switches } });
  expect(saved.status).toBe(200);
  gate.clearCache();
}

async function approvedLeaveToday(hr, file) {
  const made = await request(adminApp)
    .post("/api/hr/leave")
    .set(hr)
    .send({ employee_id: file.id, type: "annual", from: TODAY, to: TODAY });
  expect(made.status).toBe(201);
  const id = made.body.leave.id;
  await request(adminApp).post(`/api/hr/leave/${id}/decision`).set(hr).send({ action: "manager_approve" });
  const done = await request(adminApp).post(`/api/hr/leave/${id}/decision`).set(hr).send({ action: "approve" });
  expect(done.status).toBe(200);
}

describe("HR's go-online rules in the technician app", () => {
  test("switched off, an expired licence and an approved leave change nothing", async () => {
    const { hr, tech, file, auth } = await setUp({ drivingLicenseExpiration: new Date(Date.now() - 20 * DAY_MS) });
    await approvedLeaveToday(hr, file);

    const res = await goOnline(auth);
    expect(res.status).toBe(200);
    expect(await statusOf(tech)).toBe("Online");
  });

  test("switched on, a licence expired past the days of warning refuses Online", async () => {
    const { hr, tech, auth } = await setUp({ drivingLicenseExpiration: new Date(Date.now() - 20 * DAY_MS) });
    await switchOn(hr, { block_expired_documents: true });

    const refused = await goOnline(auth);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("HR_DOCUMENT_EXPIRED");
    expect(typeof refused.body.error).toBe("string");
    expect(refused.body.error.length).toBeGreaterThan(10);
    expect(await statusOf(tech)).toBe("Offline");

    // Renewed: the new date on the technician's account lets them in.
    await Technician.updateOne({ _id: tech._id }, { $set: { drivingLicenseExpiration: new Date(Date.now() + 300 * DAY_MS) } });
    expect((await goOnline(auth)).status).toBe(200);
    expect(await statusOf(tech)).toBe("Online");
  });

  test("switched on, an approved leave today refuses Online, and Offline still works", async () => {
    const { hr, tech, file, auth } = await setUp();
    await switchOn(hr, { block_on_leave: true });

    expect((await goOnline(auth)).status).toBe(200);
    expect((await goOffline(auth)).status).toBe(200);

    await approvedLeaveToday(hr, file);
    gate.clearCache();
    const refused = await goOnline(auth);
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("HR_ON_LEAVE");
    expect(await statusOf(tech)).toBe("Offline");
  });
});
