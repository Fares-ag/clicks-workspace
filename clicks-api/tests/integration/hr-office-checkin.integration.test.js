/**
 * The office check-in button of the admin portal and the finance portal
 * (13 Dec 2026):
 *  - there is no button until HR switches "Office check-in" on, and none for
 *    a login with no staff file;
 *  - the first check-in of the day stands, check-out needs a check-in;
 *  - HR sees the day on the attendance page, marked as a check-in.
 * Every person here is made up.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedFinanceUser, seedAdmin } = require("../helpers/seed");
const { adminToken } = require("../helpers/tokens");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const financeSession = require("../../clicks-admin-api/src/services/financeSession");

const { HrUser, HrEmployee, HrAttendanceDay } = models;

let app;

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
});

async function setUp() {
  const manager = await HrUser.create({
    name: "Sample Manager",
    email: "hr-manager@test.local",
    password: bcrypt.hashSync("hr-portal-pass-1", 4),
    role: "manager",
    countryCode: "QA",
  });
  const hr = { Authorization: `Bearer ${hrAuth.tokenFor(manager)}` };
  const finance = await seedFinanceUser("finance-pass-123", { role: "operator" });
  const admin = await seedAdmin({ role: "Job Dispatcher" });
  const brought = await request(app).post("/api/hr/staff/bring-in").set(hr);
  expect(brought.status).toBe(200);
  return {
    hr,
    finance,
    admin,
    financeAuth: { Authorization: `Bearer ${financeSession.accessTokenFor(finance)}` },
    adminAuth: { Authorization: `Bearer ${adminToken("Job Dispatcher", String(admin._id))}` },
  };
}

const switchOn = (hr, on = true) =>
  request(app)
    .put("/api/hr/settings")
    .set(hr)
    .send({ switches: { block_on_leave: false, block_expired_documents: false, expired_grace_days: 7, office_check_in: on } });

describe("office check-in", () => {
  it("has no button until HR switches it on", async () => {
    const { financeAuth, adminAuth } = await setUp();

    const finance = await request(app).get("/api/finance/office-attendance").set(financeAuth);
    expect(finance.status).toBe(200);
    expect(finance.body).toEqual({ enabled: false });
    const admin = await request(app).get("/api/office-attendance").set(adminAuth);
    expect(admin.body).toEqual({ enabled: false });

    const refused = await request(app).post("/api/finance/office-attendance").set(financeAuth).send({ action: "in" });
    expect(refused.status).toBe(404);
    expect(refused.body.code).toBe("NOT_ENABLED");
    expect(await HrAttendanceDay.countDocuments({})).toBe(0);
  });

  it("needs a sign-in", async () => {
    expect((await request(app).get("/api/office-attendance")).status).toBe(401);
    expect((await request(app).get("/api/finance/office-attendance")).status).toBe(401);
    expect((await request(app).post("/api/office-attendance").send({ action: "in" })).status).toBe(401);
  });

  it("keeps the first check-in of the day, and checks out after it", async () => {
    const { hr, finance, financeAuth } = await setUp();
    expect((await switchOn(hr)).status).toBe(200);

    const before = await request(app).get("/api/finance/office-attendance").set(financeAuth);
    expect(before.body).toEqual({ enabled: true, checked_in_at: null, checked_out_at: null });

    const early = await request(app).post("/api/finance/office-attendance").set(financeAuth).send({ action: "out" });
    expect(early.status).toBe(409);
    expect(early.body.code).toBe("NOT_CHECKED_IN");

    const bad = await request(app).post("/api/finance/office-attendance").set(financeAuth).send({ action: "lunch" });
    expect(bad.status).toBe(400);

    const first = await request(app).post("/api/finance/office-attendance").set(financeAuth).send({ action: "in" });
    expect(first.status).toBe(200);
    expect(first.body.checked_in_at).toBeTruthy();
    const again = await request(app).post("/api/finance/office-attendance").set(financeAuth).send({ action: "in" });
    expect(again.body.checked_in_at).toBe(first.body.checked_in_at);

    const out = await request(app).post("/api/finance/office-attendance").set(financeAuth).send({ action: "out" });
    expect(out.status).toBe(200);
    expect(out.body.checked_out_at).toBeTruthy();
    expect(out.body.checked_in_at).toBe(first.body.checked_in_at);

    // One row for the person and the day, in their own country.
    const employee = await HrEmployee.findOne({ financeUser: finance._id }).lean();
    const rows = await HrAttendanceDay.find({}).lean();
    expect(rows).toHaveLength(1);
    expect(String(rows[0].employee)).toBe(String(employee._id));
    expect(rows[0].countryCode).toBe("QA");
  });

  it("shows the check-in on HR's attendance page, for the admin portal too", async () => {
    const { hr, admin, adminAuth } = await setUp();
    await switchOn(hr);

    const checked = await request(app).post("/api/office-attendance").set(adminAuth).send({ action: "in" });
    expect(checked.status).toBe(200);

    const employee = await HrEmployee.findOne({ admin: admin._id }).lean();
    const page = await request(app).get("/api/hr/attendance").set(hr);
    expect(page.status).toBe(200);
    expect(page.body.office_check_in).toBe(true);
    const row = page.body.rows.find((r) => String(r.id || r.employee_id || r.employee) === String(employee._id));
    expect(row).toBeTruthy();
    expect(row.source).toBe("check_in");
    expect(row.first).toMatch(/^\d{2}:\d{2}$/);
    expect(["present", "late"]).toContain(row.state);

    // Switched off again: the button goes, the day already recorded stays.
    await switchOn(hr, false);
    expect((await request(app).get("/api/office-attendance").set(adminAuth)).body).toEqual({ enabled: false });
    expect(await HrAttendanceDay.countDocuments({})).toBe(1);
  });

  it("has no button for a login with no staff file", async () => {
    const { hr } = await setUp();
    await switchOn(hr);
    const later = await seedFinanceUser("finance-pass-123", { role: "operator" });
    const auth = { Authorization: `Bearer ${financeSession.accessTokenFor(later)}` };
    expect((await request(app).get("/api/finance/office-attendance").set(auth)).body).toEqual({ enabled: false });
  });
});
