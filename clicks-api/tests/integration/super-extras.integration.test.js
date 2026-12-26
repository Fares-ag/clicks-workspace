/**
 * Head office, the rest: a head-office action filed under the country it is
 * about, dollar rates that keep their month, the group budget, prices side by
 * side, marketing, announcements and the daily summary.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const { seedCustomer, seedSource, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  Admin,
  AdminAuditLog,
  Country,
  CountryCost,
  HeadOfficeSetting,
  Job,
  Lead,
} = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { clearInsightsCache } = require("../../clicks-admin-api/src/controllers/superInsightsController");
const { usdRateForMonth, countryInMonth, money } = require("../../clicks-shared/services/currencyUsd");
const extras = require("../../clicks-admin-api/src/services/superExtras");

const SUPER_ID = "507f1f77bcf86cd799439011";
const EG_ADMIN_ID = "507f1f77bcf86cd799439022";
const QA_ADMIN_ID = "507f1f77bcf86cd799439033";
const PIN = { QA: { lat: 25.2854, lng: 51.531 }, EG: { lat: 30.03, lng: 31.47 }, AE: { lat: 24.45, lng: 54.38 } };
const CURRENCY = { QA: "QAR", EG: "EGP", AE: "AED" };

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
  const person = { phone: "+97466600001", password: "x".repeat(20), isActive: true };
  await Admin.create([
    { ...person, _id: SUPER_ID, firstName: "Head", lastName: "Office", role: "Super Admin", countryCode: "QA", email: "super@test.local" },
    { ...person, _id: EG_ADMIN_ID, firstName: "Egypt", lastName: "Admin", role: "Admin", countryCode: "EG", email: "eg@test.local" },
    { ...person, _id: QA_ADMIN_ID, firstName: "Doha", lastName: "Dispatcher", role: "Job Dispatcher", countryCode: "QA", email: "qa@test.local" },
  ]);
});

const asSuper = () => bearer(adminToken("Super Admin", SUPER_ID));
const asEgypt = () => bearer(adminToken("Admin", EG_ADMIN_ID));
const asQatar = () => bearer(adminToken("Job Dispatcher", QA_ADMIN_ID));
const get = (path, headers = asSuper()) => request(app).get(path).set(headers);
const send = (method, path, body, headers = asSuper()) => request(app)[method](path).set(headers).send(body);
const thisMonth = () => new Date().toISOString().slice(0, 7);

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
    completed_at: new Date(at.getTime() + 50 * 60000),
    paid_at: new Date(at.getTime() + 50 * 60000),
    ...extra,
  });
  await Job.collection.updateOne({ _id: made._id }, { $set: { createdAt: at } });
  return made;
}

describe("The feed puts a head-office action under the country it is about", () => {
  test("publishing Egypt's zone from head office is listed under Egypt, not Qatar", async () => {
    const egypt = await Country.findOne({ code: "EG" }).lean();
    await AdminAuditLog.collection.insertMany([
      // Filed under Qatar, where the Super Admin works; about Egypt.
      { countryCode: "QA", admin_id: new mongoose.Types.ObjectId(SUPER_ID), admin_role: "Super Admin", action: "zone.publish", entity_type: "Country", entity_id: egypt._id, changes: { zone_name: "New Cairo" }, at: new Date() },
      { countryCode: "QA", admin_id: new mongoose.Types.ObjectId(SUPER_ID), admin_role: "Super Admin", action: "admin_country_enter", entity_type: "Admin", entity_id: new mongoose.Types.ObjectId(SUPER_ID), changes: { country: { to: "AE" } }, at: new Date(Date.now() - 1000) },
      { countryCode: "QA", admin_id: new mongoose.Types.ObjectId(QA_ADMIN_ID), admin_role: "Job Dispatcher", action: "job.cancel", entity_type: "Job", entity_id: new mongoose.Types.ObjectId(), changes: null, at: new Date(Date.now() - 2000) },
    ]);
    const res = await get("/api/super/insights/sensitive");
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r) => [r.action, r.country, r.country_name])).toEqual([
      ["zone.publish", "EG", "Egypt"],
      ["admin_country_enter", "AE", "United Arab Emirates"],
      ["job.cancel", "QA", "Qatar"],
    ]);
    const egyptOnly = await get("/api/super/insights/sensitive?countries=EG");
    expect(egyptOnly.body.rows.map((r) => r.action)).toEqual(["zone.publish"]);
  });
});

describe("Shift cover also times arrival", () => {
  test("a job made with its technician already chosen is still timed to arrival", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    const tech = await seedTechnician({ countryCode: "QA", email: "qa-arr@test.local" });
    const at = new Date(Date.now() - 24 * 3600 * 1000);
    at.setUTCHours(15, 0, 0, 0);
    for (let i = 0; i < 3; i += 1) {
      // Assigned at the moment it was made: a wait of 0 minutes.
      await job("QA", { customer, source, technician: tech, at: new Date(at.getTime() + i * 60000), extra: { assigned_at: new Date(at.getTime() + i * 60000) } });
    }
    const qa = (await get("/api/super/insights/shift-cover")).body.countries.find((c) => c.code === "QA");
    const weekday = new Date(at.getTime() + 3 * 3600 * 1000).getUTCDay();
    expect(qa.timed_jobs).toBe(3);
    expect(qa.overall_minutes).toBe(0);
    expect(qa.arrived_jobs).toBe(3);
    expect(qa.arrive_minutes[weekday][18]).toBe(25);
    expect(qa.overall_arrive_minutes).toBe(25);
    expect(qa.slowest_arrivals[0]).toMatchObject({ weekday, hour: 18, minutes: 25, jobs: 3 });
  });
});

describe("A dollar rate keeps its month", () => {
  test("the rate for a month is the last one set on or before it", () => {
    const egypt = { currency: "EGP", usdRate: 60, usdRateHistory: [{ from: "0000-00", rate: 50 }, { from: "2026-11", rate: 60 }] };
    expect(usdRateForMonth(egypt, "2026-10")).toBe(50);
    expect(usdRateForMonth(egypt, "2026-11")).toBe(60);
    expect(usdRateForMonth(egypt, "2027-03")).toBe(60);
    expect(money(3000, countryInMonth(egypt, "2026-10")).usd).toBe(60);
    expect(money(3000, countryInMonth(egypt, "2026-11")).usd).toBe(50);
    // No history kept: the rate in force, as before.
    expect(usdRateForMonth({ currency: "QAR" }, "2020-01")).toBe(3.64);
  });

  test("changing the rate starts this month; months already reported keep theirs", async () => {
    const changed = await send("patch", "/api/countries/EG", { usdRate: 60 });
    expect(changed.status).toBe(200);
    expect(changed.body.country.usdRateHistory).toEqual([
      { from: thisMonth(), rate: 60 },
      { from: "0000-00", rate: 50 },
    ]);
    // Changed again in the same month: this month takes the newest.
    const again = await send("patch", "/api/countries/EG", { usdRate: 62 });
    expect(again.body.country.usdRateHistory).toEqual([
      { from: thisMonth(), rate: 62 },
      { from: "0000-00", rate: 50 },
    ]);
    registry.clearCountryCache();
    clearInsightsCache();

    const customer = await seedCustomer();
    const source = await seedSource();
    await job("EG", { customer, source, price: 6200 });
    const now = (await get(`/api/super/insights/financials?month=${thisMonth()}`)).body.countries.find((c) => c.code === "EG");
    expect(now.usd_rate).toBe(62);
    expect(now.revenue).toMatchObject({ amount: 6200, usd: 100 });
    const earlier = (await get("/api/super/insights/financials?month=2025-01")).body.countries.find((c) => c.code === "EG");
    expect(earlier.usd_rate).toBe(50);
  });
});

describe("The group budget", () => {
  test("head office sets it in dollars; the month shows how far along the group is", async () => {
    expect((await send("put", "/api/super/settings/budget", { monthlyRevenueUsd: 400 }, asEgypt())).status).toBe(403);
    expect((await send("put", "/api/super/settings/budget", { monthlyRevenueUsd: -5 })).status).toBe(400);
    const saved = await send("put", "/api/super/settings/budget", { monthlyRevenueUsd: 400, monthlyProfitUsd: "", monthlyJobs: 10 });
    expect(saved.status).toBe(200);
    expect(saved.body.budget).toEqual({ monthlyRevenueUsd: 400, monthlyProfitUsd: null, monthlyJobs: 10 });

    const customer = await seedCustomer();
    const source = await seedSource();
    await job("QA", { customer, source, price: 364 });
    await job("EG", { customer, source, price: 5000 });
    const month = (await get(`/api/super/insights/financials?month=${thisMonth()}`)).body;
    expect(month.budget.revenue).toMatchObject({ target: 400, actual: 200, reached: 50 });
    expect(month.budget.jobs).toMatchObject({ target: 10, actual: 2, reached: 20 });
    expect(month.budget.profit).toBeNull();
    expect(month.budget.running).toBe(true);
    expect(month.budget.revenue.forecast).toBeGreaterThanOrEqual(200);
    // A finished month is not projected.
    const past = (await get("/api/super/insights/financials?month=2025-01")).body;
    expect(past.budget.revenue).toMatchObject({ actual: 0, forecast: 0 });
  });
});

describe("Prices side by side", () => {
  test("what customers paid per service in each country, with the gap in dollars", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    await job("QA", { customer, source, price: 364 });
    await job("QA", { customer, source, price: 728 });
    await job("EG", { customer, source, price: 5000 });
    await job("EG", { customer, source, price: 2500, extra: { jobType: "Battery Replacement" } });
    const res = await get("/api/super/insights/prices");
    expect(res.status).toBe(200);
    expect(res.body.services.map((s) => [s.service, s.jobs])).toEqual([
      ["Flat Tire", 3],
      ["Battery Replacement", 1],
    ]);
    const tyre = res.body.services[0];
    expect(tyre.cells.QA).toMatchObject({ jobs: 2, average: { amount: 546, currency: "QAR", usd: 150 }, low: { amount: 364 }, high: { amount: 728 } });
    expect(tyre.cells.EG.average).toMatchObject({ amount: 5000, currency: "EGP", usd: 100 });
    expect(tyre.cells.AE).toBeNull();
    expect(tyre.spread_usd).toBe(50);
    expect(res.body.services[1].spread_usd).toBeNull();
    expect((await get("/api/super/insights/prices", asEgypt())).status).toBe(403);
  });
});

describe("Marketing", () => {
  test("what each source brought, against the marketing cost written for the months", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    const won = await job("QA", { customer, source, price: 364 });
    const lead = (status, extra = {}) => ({ countryCode: "QA", source: source._id, status, createdAt: new Date(Date.now() - 3600 * 1000), ...extra });
    await Lead.collection.insertMany([lead("converted", { job_id: won._id }), lead("lost"), lead("new"), lead("new")]);
    await CountryCost.collection.insertOne({ countryCode: "QA", month: thisMonth(), category: "marketing", amount: 182, createdAt: new Date() });
    await CountryCost.collection.insertOne({ countryCode: "QA", month: thisMonth(), category: "rent", amount: 9999, createdAt: new Date() });

    const res = await get(`/api/super/insights/marketing?from=${thisMonth()}-01&to=${new Date().toISOString().slice(0, 10)}`);
    expect(res.status).toBe(200);
    const qa = res.body.countries.find((c) => c.code === "QA");
    expect(qa).toMatchObject({ leads: 4, converted: 1, conversion: 25 });
    expect(qa.revenue).toMatchObject({ amount: 364, usd: 100 });
    // Rent is not marketing.
    expect(qa.spend).toMatchObject({ amount: 182, usd: 50 });
    expect(qa.cost_per_lead).toMatchObject({ amount: 45.5 });
    expect(qa.cost_per_job).toMatchObject({ amount: 182 });
    expect(qa.back_per_unit_spent).toBe(2);
    expect(qa.sources).toHaveLength(1);
    expect(qa.sources[0]).toMatchObject({ leads: 4, converted: 1, lost: 1, conversion: 25 });
    expect(res.body.total).toMatchObject({ leads: 4, converted: 1, revenue_usd: 100, spend_usd: 50 });
    expect(res.body.countries.find((c) => c.code === "EG").cost_per_lead).toBeNull();
  });
});

describe("Announcements", () => {
  test("head office writes them; each country's staff see their own and the ones for everyone", async () => {
    expect((await send("post", "/api/super/announcements", { title: "Hello" }, asEgypt())).status).toBe(403);
    expect((await send("post", "/api/super/announcements", { title: "x" })).status).toBe(400);
    expect((await send("post", "/api/super/announcements", { title: "For nowhere", countries: ["ZZ"] })).status).toBe(400);

    const egypt = await send("post", "/api/super/announcements", { title: "Cairo training on Sunday", body: "Bring your tablet.", countries: ["eg"], tone: "important", days: 7 });
    expect(egypt.status).toBe(201);
    expect(egypt.body).toMatchObject({ countries: ["EG"], tone: "important", by: "Head Office", active: true });
    const all = await send("post", "/api/super/announcements", { title: "New receipt layout from Monday" });
    expect(all.status).toBe(201);

    const seenInEgypt = (await get("/api/announcements", asEgypt())).body.announcements.map((a) => a.title);
    expect(seenInEgypt).toEqual(["New receipt layout from Monday", "Cairo training on Sunday"]);
    const seenInQatar = (await get("/api/announcements", asQatar())).body.announcements.map((a) => a.title);
    expect(seenInQatar).toEqual(["New receipt layout from Monday"]);
    expect((await request(app).get("/api/announcements")).status).toBe(401);

    // Taken down: gone for staff, still in head office's list as ended.
    expect((await send("delete", `/api/super/announcements/${all.body.id}`)).status).toBe(200);
    expect((await get("/api/announcements", asQatar())).body.announcements).toEqual([]);
    const list = (await get("/api/super/announcements")).body.announcements;
    expect(list.map((a) => [a.title, a.active])).toEqual([
      ["New receipt layout from Monday", false],
      ["Cairo training on Sunday", true],
    ]);
    expect((await send("delete", "/api/super/announcements/000000000000000000000000")).status).toBe(404);
  });
});

describe("The daily summary by email", () => {
  test("head office names who gets it; it cannot be switched on with nobody to send to", async () => {
    expect((await send("put", "/api/super/settings/digest", { enabled: true, to: [] })).status).toBe(400);
    expect((await send("put", "/api/super/settings/digest", { enabled: true, to: "not-an-address" })).status).toBe(400);
    expect((await send("put", "/api/super/settings/digest", { enabled: true, to: "a@b.co", hour: 30 })).status).toBe(400);
    const saved = await send("put", "/api/super/settings/digest", { enabled: true, to: "Owner@Sanad.test, ops@sanad.test", hour: 7 });
    expect(saved.status).toBe(200);
    expect(saved.body.digest).toMatchObject({ enabled: true, to: ["owner@sanad.test", "ops@sanad.test"], hour: 7, mail_ready: false });
    expect((await get("/api/super/settings", asEgypt())).status).toBe(403);
    // No mail account on the test server: sending says so plainly.
    const now = await send("post", "/api/super/settings/digest/send-now", {});
    expect(now.status).toBe(400);
    expect(now.body.message).toMatch(/no mail account/);
  });

  test("it goes out once a day, at or after its hour by Qatar's clock, whoever checks", async () => {
    await send("put", "/api/super/settings/digest", { enabled: true, to: "owner@sanad.test", hour: 7 });
    const sent = [];
    const fake = async (to) => {
      sent.push(to);
      return { sent: to.length };
    };
    // 03:30 UTC is 06:30 in Qatar: too early.
    expect((await extras.sendDigestIfDue(new Date("2026-11-27T03:30:00Z"), fake)).due).toBe(false);
    // 04:10 UTC is 07:10 in Qatar: due. Two instances check at once; one sends.
    const [a, b] = await Promise.all([
      extras.sendDigestIfDue(new Date("2026-11-27T04:10:00Z"), fake),
      extras.sendDigestIfDue(new Date("2026-11-27T04:10:00Z"), fake),
    ]);
    expect([a.due, b.due].filter(Boolean)).toHaveLength(1);
    expect(sent).toEqual([["owner@sanad.test"]]);
    expect((await extras.sendDigestIfDue(new Date("2026-11-27T09:00:00Z"), fake)).due).toBe(false);
    // The next day it goes again.
    expect((await extras.sendDigestIfDue(new Date("2026-11-28T04:10:00Z"), fake)).due).toBe(true);
    expect(sent).toHaveLength(2);
    const row = await HeadOfficeSetting.findOne({ key: "group" }).lean();
    expect(row.digest.lastSentDay).toBe("2026-11-28");

    // Switched off: never due.
    await send("put", "/api/super/settings/digest", { enabled: false, to: "owner@sanad.test" });
    expect((await extras.sendDigestIfDue(new Date("2026-11-29T04:10:00Z"), fake)).due).toBe(false);
  });
});
