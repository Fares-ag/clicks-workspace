const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { technicianToken, bearer } = require("../helpers/tokens");
const { seedTechnician, seedSource } = require("../helpers/seed");
const { Job, RepairProcedure } = require("../../clicks-shared/models");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const {
  startOfQatarDay,
  startOfQatarWeekSunday,
  startOfQatarMonth,
  addDays,
} = require("../../clicks-shared/utils/qatarCalendar");

let techApp;

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  clearPayloadCache();
});

afterEach(() => {
  clearPayloadCache();
});

async function seedCompletedJob({ technician, source, price, paymentStatus, at, refunded = 0 }) {
  return Job.create({
    clientName: "Ahmed Mohamed",
    clientMobileNumber: "+97450000001",
    issue: "Flat tire",
    location: "25.2854,51.531",
    dateTime: at,
    jobType: "Flat tire",
    assignedTechnician: technician._id,
    price,
    source: source._id,
    job_status: "completed",
    payment_status: paymentStatus,
    completed_at: at,
    paid_at: paymentStatus === "unpaid" ? undefined : at,
    refunded_amount: refunded,
  });
}

async function dashboard(tech) {
  const res = await request(techApp)
    .get("/api/technicians/dashboard")
    .set(bearer(technicianToken(tech._id)));
  expect(res.status).toBe(200);
  return res.body.performance;
}

describe("Qatar calendar boundaries", () => {
  test("a day starts at 21:00 UTC of the day before", () => {
    // 22:30 UTC on Saturday 21 Nov is 01:30 on Sunday 22 Nov in Qatar.
    const lateSaturdayUtc = new Date("2026-11-21T22:30:00.000Z");
    expect(startOfQatarDay(lateSaturdayUtc).toISOString()).toBe("2026-11-21T21:00:00.000Z");
    expect(startOfQatarWeekSunday(lateSaturdayUtc).toISOString()).toBe(
      "2026-11-21T21:00:00.000Z"
    );
    // 20:59 UTC on Saturday is still Saturday in Qatar: the week began the Sunday before.
    expect(
      startOfQatarWeekSunday(new Date("2026-11-21T20:59:00.000Z")).toISOString()
    ).toBe("2026-11-14T21:00:00.000Z");
  });

  test("a month starts at midnight in Qatar on the 1st", () => {
    // 22:00 UTC on 30 Nov is 01:00 on 1 Dec in Qatar.
    const at = new Date("2026-11-30T22:00:00.000Z");
    expect(startOfQatarMonth(at).toISOString()).toBe("2026-11-30T21:00:00.000Z");
    expect(startOfQatarMonth(at, -1).toISOString()).toBe("2026-10-31T21:00:00.000Z");
    expect(addDays(startOfQatarMonth(at), 1).toISOString()).toBe("2026-12-01T21:00:00.000Z");
  });
});

describe("technician dashboard earnings", () => {
  test("counts paid jobs with their repair lines, less refunds; leaves out unpaid and refunded jobs", async () => {
    const tech = await seedTechnician();
    const source = await seedSource();
    const weekStart = startOfQatarWeekSunday();
    const longAgo = addDays(weekStart, -60);

    const paid = await seedCompletedJob({
      technician: tech, source, price: 100, paymentStatus: "paid", at: longAgo,
    });
    await RepairProcedure.create({
      job_id: paid._id,
      technician_id: tech._id,
      description: "Battery",
      quantity: 2,
      price: 150,
    });
    await seedCompletedJob({
      technician: tech, source, price: 200, paymentStatus: "partially_refunded", at: longAgo, refunded: 50,
    });
    await seedCompletedJob({
      technician: tech, source, price: 500, paymentStatus: "unpaid", at: longAgo,
    });
    await seedCompletedJob({
      technician: tech, source, price: 700, paymentStatus: "refunded", at: longAgo, refunded: 700,
    });

    const p = await dashboard(tech);
    // (100 + 2 x 150) + (200 - 50) = 550
    expect(p.totalEarnings).toBe(550);
    expect(p.completedJobs).toBe(4);
    expect(p.weeklyEarningsTotal).toBe(0);
  });

  test("another technician's jobs are not counted", async () => {
    const tech = await seedTechnician();
    const other = await seedTechnician({ email: "other@test.local", phone: "+97455500002" });
    const source = await seedSource();
    const at = addDays(startOfQatarWeekSunday(), -10);
    await seedCompletedJob({ technician: other, source, price: 900, paymentStatus: "paid", at });

    const p = await dashboard(tech);
    expect(p.totalEarnings).toBe(0);
  });

  test("a job paid just after midnight in Qatar on Sunday counts in this week's first day", async () => {
    const tech = await seedTechnician();
    const source = await seedSource();
    const weekStart = startOfQatarWeekSunday();

    // 00:30 on Sunday in Qatar is 21:30 UTC on Saturday: the old UTC cut put it in last week.
    await seedCompletedJob({
      technician: tech, source, price: 120, paymentStatus: "paid",
      at: new Date(weekStart.getTime() + 30 * 60 * 1000),
    });
    // 23:30 on Saturday in Qatar: last week.
    await seedCompletedJob({
      technician: tech, source, price: 80, paymentStatus: "paid",
      at: new Date(weekStart.getTime() - 30 * 60 * 1000),
    });

    const p = await dashboard(tech);
    expect(p.earningsData).toHaveLength(7);
    expect(p.earningsData[0].date).toBe(weekStart.toISOString());
    expect(p.earningsData[0].amount).toBe(120);
    expect(p.weeklyEarningsTotal).toBe(120);
    expect(p.weeklyCompletedJobs).toBe(1);
    expect(p.totalEarnings).toBe(200);
  });
});
