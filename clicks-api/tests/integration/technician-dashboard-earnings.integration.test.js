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

async function seedCompletedJob({ technician, source, price, paymentStatus, at, refunded = 0, audit }) {
  const finance = audit
    ? {
        finance_status: "audited",
        finance_revenue: audit.revenue,
        finance_net_profit: audit.profit,
        finance_audited_at: audit.at || new Date(),
      }
    : {};
  return Job.create({
    ...finance,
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

describe("technician dashboard earnings: audited gross profit only (owner, 7 Dec 2026)", () => {
  test("finished and paid jobs finance has not audited count for nothing, anywhere", async () => {
    const tech = await seedTechnician();
    const source = await seedSource();
    const weekStart = startOfQatarWeekSunday();
    for (let i = 0; i < 5; i += 1) {
      await seedCompletedJob({
        technician: tech, source, price: 200, paymentStatus: "paid",
        at: new Date(weekStart.getTime() + (i + 1) * 60 * 60 * 1000),
      });
    }
    const paid = await seedCompletedJob({
      technician: tech, source, price: 100, paymentStatus: "paid", at: addDays(weekStart, -60),
    });
    await RepairProcedure.create({
      job_id: paid._id, technician_id: tech._id, description: "Battery", quantity: 2, price: 150,
    });

    const p = await dashboard(tech);
    expect(p.completedJobs).toBe(6);
    expect(p.weeklyCompletedJobs).toBe(5);
    expect(p.totalEarnings).toBe(0);
    expect(p.totalEarningsBasis).toBe("audited_gross_profit");
    expect(p.jobsAwaitingAudit).toBe(6);
    expect(p.weeklyEarningsTotal).toBe(0);
    expect(p.earningsData).toHaveLength(7);
    expect(p.earningsData.every((d) => d.amount === 0)).toBe(true);
    // The paid total is no longer sent at all.
    expect(p.paidJobsTotal).toBeUndefined();
  });

  test("an audited job shows its gross profit on the day it was done, refund taken off", async () => {
    const tech = await seedTechnician();
    const source = await seedSource();
    const weekStart = startOfQatarWeekSunday();
    const monday = addDays(weekStart, 1);

    await seedCompletedJob({
      technician: tech, source, price: 200, paymentStatus: "paid",
      at: new Date(monday.getTime() + 2 * 60 * 60 * 1000),
      audit: { revenue: 200, profit: 120 },
    });
    await seedCompletedJob({
      technician: tech, source, price: 300, paymentStatus: "partially_refunded", refunded: 50,
      at: new Date(monday.getTime() + 5 * 60 * 60 * 1000),
      audit: { revenue: 300, profit: 200 },
    });
    // Done the same day, not audited: not on the chart.
    await seedCompletedJob({
      technician: tech, source, price: 900, paymentStatus: "paid",
      at: new Date(monday.getTime() + 6 * 60 * 60 * 1000),
    });

    const p = await dashboard(tech);
    expect(p.earningsData[1].amount).toBe(270);
    expect(p.weeklyEarningsTotal).toBe(270);
    expect(p.totalEarnings).toBe(270);
    expect(p.auditedJobs).toBe(2);
    expect(p.jobsAwaitingAudit).toBe(1);
  });

  test("another technician's audited jobs are not counted", async () => {
    const tech = await seedTechnician();
    const other = await seedTechnician({ email: "other@test.local", phone: "+97455500002" });
    const source = await seedSource();
    await seedCompletedJob({
      technician: other, source, price: 900, paymentStatus: "paid",
      at: addDays(startOfQatarWeekSunday(), 1), audit: { revenue: 900, profit: 600 },
    });

    const p = await dashboard(tech);
    expect(p.totalEarnings).toBe(0);
    expect(p.weeklyEarningsTotal).toBe(0);
  });

  test("a job done just after midnight in Qatar on Sunday counts on this week's first day", async () => {
    const tech = await seedTechnician();
    const source = await seedSource();
    const weekStart = startOfQatarWeekSunday();

    // 00:30 on Sunday in Qatar is 21:30 UTC on Saturday.
    await seedCompletedJob({
      technician: tech, source, price: 120, paymentStatus: "paid",
      at: new Date(weekStart.getTime() + 30 * 60 * 1000),
      audit: { revenue: 120, profit: 90 },
    });
    // 23:30 on Saturday in Qatar: last week, though audited now.
    await seedCompletedJob({
      technician: tech, source, price: 80, paymentStatus: "paid",
      at: new Date(weekStart.getTime() - 30 * 60 * 1000),
      audit: { revenue: 80, profit: 50 },
    });

    const p = await dashboard(tech);
    expect(p.earningsData).toHaveLength(7);
    expect(p.earningsData[0].date).toBe(weekStart.toISOString());
    expect(p.earningsData[0].amount).toBe(90);
    expect(p.weeklyEarningsTotal).toBe(90);
    expect(p.weeklyCompletedJobs).toBe(1);
    expect(p.totalEarnings).toBe(140);
  });
});
