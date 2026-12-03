// Owner, 3 Dec 2026: the Job Management snapshot shows today's data unless
// dates are picked in the filter. The status cards and Unpaid used to count
// every job ever (569 "Open", 799 "Unpaid"); now they count the jobs scheduled
// today, and tapping a card lists those same jobs.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedAdmin, seedCustomer, seedTechnician, seedCustomerJob } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const { Job } = require("../../clicks-shared/models");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");

const DAY_MS = 24 * 60 * 60 * 1000;
const QATAR_MS = 3 * 60 * 60 * 1000;

/** Noon in Qatar, `days` from today. */
function qatarNoon(days = 0) {
  const shifted = new Date(Date.now() + QATAR_MS);
  shifted.setUTCHours(12, 0, 0, 0);
  return new Date(shifted.getTime() - QATAR_MS + days * DAY_MS);
}

/** A Qatar calendar date, as the filter sends it. */
function qatarDate(days = 0) {
  return new Date(qatarNoon(days).getTime() + QATAR_MS).toISOString().slice(0, 10);
}

let adminApp;
let ids;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  clearPayloadCache();
  clearCountCache();
  await seedAdmin();
  const technician = await seedTechnician();
  const customer = await seedCustomer();
  const job = async (status, scheduled, extra = {}) => {
    const created = await seedCustomerJob({ customer, technician, jobStatus: status });
    await Job.updateOne({ _id: created._id }, { $set: { dateTime: scheduled, ...extra } });
    return String(created._id);
  };
  ids = {
    today: await job("accepted", qatarNoon(0)),
    old: await job("accepted", qatarNoon(-5)),
    tomorrow: await job("pending", qatarNoon(1)),
    // Booked days ago, finished today: still today's completion.
    finishedToday: await job("completed", qatarNoon(-5), {
      completed_at: new Date(),
      payment_status: "paid",
    }),
  };
});

const admin = () => bearer(adminToken("Super Admin"));
const stats = async (query = "") =>
  (await request(adminApp).get(`/api/jobs/stats${query}`).set(admin()).expect(200)).body;
const list = async (query = "") =>
  (await request(adminApp).get(`/api/jobs${query}`).set(admin()).expect(200)).body;

describe("Jobs snapshot: today unless dates are picked", () => {
  test("with no dates, every card is today's", async () => {
    const body = await stats();
    expect(body.scopedByDate).toBe(false);
    expect(body.scopedByFilters).toBe(false);
    expect(body.jobs.open).toBe(1);
    expect(body.jobs.accepted).toBe(1);
    expect(body.jobs.pending).toBe(0);
    expect(body.jobs.unpaid).toBe(1);
    expect(body.jobs.completedToday).toBe(1);
    expect(body.jobs.createdToday).toBe(4);
  });

  test("tapping a card with no dates lists the same jobs it counted", async () => {
    const open = await list("?kpi=open");
    expect(open.total).toBe(1);
    expect(open.jobs.map((j) => String(j._id))).toEqual([ids.today]);

    const unpaid = await list("?kpi=unpaid");
    expect(unpaid.jobs.map((j) => String(j._id))).toEqual([ids.today]);

    const done = await list("?kpi=completedToday");
    expect(done.jobs.map((j) => String(j._id))).toEqual([ids.finishedToday]);
  });

  test("picked dates replace today, for the cards and for the list", async () => {
    const range = `?dateFrom=${qatarDate(-5)}&dateTo=${qatarDate(1)}`;
    const body = await stats(range);
    expect(body.scopedByDate).toBe(true);
    expect(body.jobs.open).toBe(3);
    expect(body.jobs.pending).toBe(1);
    expect(body.jobs.unpaid).toBe(3);

    const open = await list(`${range}&kpi=open`);
    expect(open.total).toBe(3);
  });

  test("the job list without a card still shows every job", async () => {
    const all = await list();
    expect(all.total).toBe(4);
  });
});
