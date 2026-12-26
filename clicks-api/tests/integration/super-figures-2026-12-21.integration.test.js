/**
 * Head office figures that the 21 Dec 2026 audit found wrong on live data,
 * kept right:
 *  - a technician who never settled is late two weeks after their oldest
 *    cash job, not from day one;
 *  - with no settlement ever closed, the cash figure is named for what it is;
 *  - "unpaid" is money a customer owes: a job with no payment method, or one
 *    paid through Pay Later, is not counted as owed;
 *  - today's slow-service alerts use the middle job's time, and a job given
 *    its technician the moment it was made waited 0 minutes;
 *  - a customer is a phone number on the country's jobs;
 *  - the launch chart counts each job on the day it happened.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedSource, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  Admin,
  Country,
  Job,
  TechnicianEarnings,
  TechnicianEarningEntry,
  TechnicianSettlement,
} = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { clearInsightsCache } = require("../../clicks-admin-api/src/controllers/superInsightsController");

const SUPER_ID = "507f1f77bcf86cd799439011";
const PIN = { QA: { lat: 25.2854, lng: 51.531 }, EG: { lat: 30.03, lng: 31.47 }, AE: { lat: 24.45, lng: 54.38 } };
const CURRENCY = { QA: "QAR", EG: "EGP", AE: "AED" };
const DAY = 24 * 3600 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);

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
  clearInsightsCache();
  await registry.seedQatarCountry();
  await registry.seedStagingMarkets();
  await Country.updateMany({ code: { $in: ["EG", "AE"] } }, { $set: { active: true } });
  await Country.updateOne({ code: "EG" }, { $set: { usdRate: 50 } });
  registry.clearCountryCache();
  await Admin.create({
    _id: SUPER_ID,
    phone: "+97466600001",
    password: "x".repeat(20),
    isActive: true,
    firstName: "Head",
    lastName: "Office",
    role: "Super Admin",
    countryCode: "QA",
    email: "super@test.local",
  });
});

const get = (path) => request(app).get(path).set(bearer(adminToken("Super Admin", SUPER_ID)));
const of = (body, code) => body.countries.find((c) => c.code === code);
const alertsOf = async (code) => {
  clearInsightsCache();
  return (await get("/api/super/insights/alerts")).body.alerts.filter((a) => a.country === code);
};

async function job(code, { customer, source, technician = null, price = 100, at = new Date(Date.now() - 3600 * 1000), extra = {} }) {
  const pin = PIN[code];
  const made = await Job.create({
    countryCode: code,
    currency: CURRENCY[code],
    legalName: "Sanad RSA",
    customer_id: customer._id,
    clientName: `Client ${code}`,
    clientMobileNumber: customer.phone_number,
    issue: "Flat tyre",
    location: `${pin.lat},${pin.lng}`,
    locationCoordinates: { type: "Point", coordinates: [pin.lng, pin.lat] },
    dateTime: at,
    jobType: "Flat Tire",
    price,
    source: source._id,
    job_status: "completed",
    payment_status: "paid",
    payment_method: "cash",
    assignedTechnician: technician ? technician._id : undefined,
    assigned_at: new Date(at.getTime() + 5 * 60000),
    arrived_at: new Date(at.getTime() + 25 * 60000),
    started_at: new Date(at.getTime() + 27 * 60000),
    completed_at: new Date(at.getTime() + 50 * 60000),
    paid_at: new Date(at.getTime() + 50 * 60000),
    ...extra,
  });
  await Job.collection.updateOne({ _id: made._id }, { $set: { createdAt: at, updatedAt: at } });
  return made;
}

/** A cash job the technician was credited for, `days` ago. */
async function creditedCash(code, technician, days, { customer, source, price = 400 }) {
  const done = await job(code, { customer, source, technician, price, at: ago(days) });
  await TechnicianEarningEntry.collection.insertOne({
    technician_id: technician._id,
    job_id: done._id,
    amount: price,
    applied: true,
    created_at: ago(days),
    countryCode: code,
  });
  return done;
}

describe("Cash with technicians", () => {
  test("a technician who never settled is not late until two weeks after their oldest cash job", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    // Egypt on 21 Dec 2026: joined five days ago, cash from 2 days ago.
    const fresh = await seedTechnician({ countryCode: "EG", email: "eg-new@test.local", firstName: "New", lastName: "Starter" });
    await creditedCash("EG", fresh, 2, { customer, source, price: 400 });
    await creditedCash("EG", fresh, 0.1, { customer, source, price: 1300 });
    await TechnicianEarnings.collection.insertOne({ technician_id: fresh._id, countryCode: "EG", cash_balance: 1700 });

    const egypt = await alertsOf("EG");
    expect(egypt.find((a) => a.kind === "cash_not_settled")).toBeUndefined();
    expect(egypt.find((a) => a.kind === "cash_no_settlements")).toBeUndefined();

    const chase = of((await get("/api/super/insights/cash-chase")).body, "EG");
    expect(chase.technicians[0]).toMatchObject({ name: "New Starter", last_settled: null, days_holding: 2, overdue: false });
    expect(chase.settlements_recorded).toBe(0);

    const month = new Date().toISOString().slice(0, 7);
    const fin = of((await get(`/api/super/insights/financials?month=${month}`)).body, "EG");
    expect(fin.cash).toMatchObject({ technicians_holding: 1, overdue_technicians: 0, settlements_recorded: 0 });
    expect(fin.cash.with_technicians).toMatchObject({ amount: 1700, currency: "EGP" });
  });

  test("with no settlement ever closed, the alert says so instead of 'not settled for two weeks'", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    const old = await seedTechnician({ countryCode: "EG", email: "eg-old@test.local", firstName: "Old", lastName: "Hand" });
    await creditedCash("EG", old, 40, { customer, source, price: 900 });
    await TechnicianEarnings.collection.insertOne({ technician_id: old._id, countryCode: "EG", cash_balance: 900 });

    const egypt = await alertsOf("EG");
    expect(egypt.find((a) => a.kind === "cash_not_settled")).toBeUndefined();
    const note = egypt.find((a) => a.kind === "cash_no_settlements");
    expect(note).toMatchObject({ severity: "note", title: "No cash settlements are recorded" });
    expect(note.detail).toMatch(/^EGP 900 \(\$18\) in cash payments since \w{3} \d{4}, with 1 technician\./);
    expect(note.detail).toMatch(/finance closes settlements in the finance portal/);
  });

  test("where settlements are closed, a technician last settled three weeks ago is late", async () => {
    const late = await seedTechnician({ countryCode: "QA", email: "qa-late@test.local", firstName: "Late", lastName: "Payer" });
    const ok = await seedTechnician({ countryCode: "QA", email: "qa-ok@test.local", firstName: "On", lastName: "Time" });
    await TechnicianEarnings.collection.insertMany([
      { technician_id: late._id, countryCode: "QA", cash_balance: 364 },
      { technician_id: ok._id, countryCode: "QA", cash_balance: 100 },
    ]);
    await TechnicianSettlement.collection.insertMany([
      { technician_id: late._id, countryCode: "QA", status: "closed", closed_at: ago(21) },
      { technician_id: ok._id, countryCode: "QA", status: "closed", closed_at: ago(3) },
    ]);
    const qatar = await alertsOf("QA");
    const warning = qatar.find((a) => a.kind === "cash_not_settled");
    expect(warning).toMatchObject({ severity: "warning", title: "1 technician holds cash and has not settled for two weeks" });
    expect(warning.detail).toMatch(/^QAR 364/);
    expect(qatar.find((a) => a.kind === "cash_no_settlements")).toBeUndefined();
  });
});

describe("Unpaid finished jobs", () => {
  test("only jobs with a payment method recorded are owed; no method and Pay Later are apart", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    const finished = ago(45);
    const unpaid = (extra) => ({ payment_status: "unpaid", paid_at: undefined, completed_at: finished, ...extra });
    const owed = await job("QA", { customer, source, price: 200, at: finished, extra: unpaid({ payment_method: "card" }) });
    await job("QA", { customer, source, price: 300, at: finished, extra: unpaid({ payment_method: undefined }) });
    await job("QA", { customer, source, price: 500, at: finished, extra: unpaid({ payment_method: undefined, finance_status: "audited" }) });
    await job("QA", { customer, source, price: 700, at: finished, extra: unpaid({ payment_method: "pay_later" }) });

    const qatar = await alertsOf("QA");
    expect(qatar.find((a) => a.kind === "unpaid")).toMatchObject({ title: "1 finished job unpaid for over 30 days" });
    expect(qatar.find((a) => a.kind === "unpaid").detail).toMatch(/^QAR 200/);
    const note = qatar.find((a) => a.kind === "payment_not_recorded");
    expect(note).toMatchObject({ severity: "note", title: "2 finished jobs have no payment recorded" });
    expect(note.detail).toMatch(/^QAR 800 .*finance has not checked 1 of them\.$/);

    const month = new Date().toISOString().slice(0, 7);
    const fin = (await get(`/api/super/insights/financials?month=${month}`)).body;
    const qa = of(fin, "QA");
    expect(qa.unpaid).toMatchObject({ jobs: 1, amount: { amount: 200, currency: "QAR" } });
    expect(qa.unpaid.not_recorded).toMatchObject({ jobs: 2, amount: { amount: 800 }, not_checked: 1 });
    expect(qa.unpaid.pay_later).toMatchObject({ jobs: 1, amount: { amount: 700 } });
    expect(fin.total.not_recorded_jobs).toBe(2);

    const chase = of((await get("/api/super/insights/cash-chase")).body, "QA");
    expect(chase.unpaid_jobs.map((j) => j.id)).toEqual([String(owed._id)]);
    expect(chase.payment_not_recorded).toMatchObject({ jobs: 2, amount: { amount: 800 } });
  });
});

describe("Today's slow-service alerts", () => {
  test("the middle job's time, so one very late job does not make the day urgent", async () => {
    await Country.updateOne({ code: "QA" }, { $set: { targets: { assignMinutes: 5, arriveMinutes: 25 } } });
    registry.clearCountryCache();
    const customer = await seedCustomer();
    const source = await seedSource();
    const tech = await seedTechnician({ countryCode: "QA", email: "qa-day@test.local" });
    const at = new Date(Date.now() - 5 * 60000);
    // Given their technician the moment they were made (stamped a moment
    // before the save), then 20, 22, 25, 28 and 243 minutes to arrive.
    for (const arrive of [20, 22, 25, 28, 243]) {
      await job("QA", {
        customer,
        source,
        technician: tech,
        at,
        extra: { assigned_at: new Date(at.getTime() - 300), arrived_at: new Date(at.getTime() + arrive * 60000) },
      });
    }
    let qatar = await alertsOf("QA");
    // Average 67.6 minutes ("urgent") before; the middle job took 25.
    expect(qatar.find((a) => a.kind === "slow_arrive")).toBeUndefined();
    // Every job was assigned at once: 0 minutes, not left out.
    expect(qatar.find((a) => a.kind === "slow_assign")).toBeUndefined();

    await Country.updateOne({ code: "QA" }, { $set: { targets: { assignMinutes: 5, arriveMinutes: 10 } } });
    registry.clearCountryCache();
    qatar = await alertsOf("QA");
    const slow = qatar.find((a) => a.kind === "slow_arrive");
    expect(slow).toMatchObject({ severity: "urgent", title: "Taking 25 minutes to arrive today; the target is 10" });
    expect(slow.detail).toBe("The middle time of today's 5 jobs that got that far: half took longer, half less.");
  });
});

describe("Customers and the launch chart", () => {
  test("a customer is a phone number on the country's jobs, written the same way or not", async () => {
    const app1 = await seedCustomer({ phone_number: "+974 5000 1111", email: "a@test.local" });
    const source = await seedSource();
    const office = { _id: null, phone_number: "97450001111" };
    const other = { _id: null, phone_number: "+97450002222" };
    await job("QA", { customer: app1, source, at: ago(40) });
    await job("QA", { customer: office, source, at: ago(1) });
    await job("QA", { customer: other, source, at: ago(1) });

    const res = await get("/api/super/insights/customers?days=30");
    const qa = of(res.body, "QA");
    // Two people: one came back (two finished jobs), one is new this month.
    expect(qa.customers).toMatchObject({ total: 2, new: 1, active: 2, served_ever: 2, repeat_customers: 1, repeat_rate: 50 });
    const perDay = qa.new_per_day.reduce((n, d) => n + d.new_customers, 0);
    expect(perDay).toBe(1);
  });

  test("the launch chart counts a job brought over from the old system on its own day", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    // Saved yesterday by the import, but it happened 300 days ago.
    const long = ago(300);
    const imported = await job("QA", { customer, source, at: ago(1), extra: { dateTime: long } });
    expect(imported).toBeTruthy();
    const ops = of((await get("/api/super/insights/operations")).body, "QA");
    const qatarDay = (d) => new Date(d.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    expect(ops.launch.first_job).toBe(qatarDay(long));
    expect(ops.launch.weeks[0]).toEqual({ week: 1, jobs: 1 });
    expect(ops.launch.weeks.reduce((n, w) => n + w.jobs, 0)).toBe(1);
  });
});
