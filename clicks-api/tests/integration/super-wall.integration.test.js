/**
 * Head office wall screen: the extra layers it draws (the year month by month,
 * the kinds of work, the jobs on the road now, five-star words) and the phone
 * "telescope" that points it. Nothing on it may name or reach a person.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedSource, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const { Admin, Country, HeadOfficeSetting, Job } = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { clearInsightsCache } = require("../../clicks-admin-api/src/controllers/superInsightsController");
const { cleanReview, familyOf } = require("../../clicks-admin-api/src/services/superInsights");

const SUPER_ID = "507f1f77bcf86cd799439011";
const QA_ADMIN_ID = "507f1f77bcf86cd799439033";
const DOHA = { lat: 25.2854, lng: 51.531 };
const WAKRA = { lat: 25.17, lng: 51.6 };
const DAY = 24 * 3600 * 1000;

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
  registry.clearCountryCache();
  const person = { phone: "+97466600001", password: "x".repeat(20), isActive: true };
  await Admin.create([
    { ...person, _id: SUPER_ID, firstName: "Head", lastName: "Office", role: "Super Admin", countryCode: "QA", email: "super@test.local" },
    { ...person, _id: QA_ADMIN_ID, firstName: "Doha", lastName: "Admin", role: "Admin", countryCode: "QA", email: "qa@test.local" },
  ]);
});

const asSuper = () => bearer(adminToken("Super Admin", SUPER_ID));
const asCountryAdmin = () => bearer(adminToken("Admin", QA_ADMIN_ID));
const day = (d) => d.toISOString().slice(0, 10);

let seq = 0;
async function job({ at = new Date(Date.now() - 3600 * 1000), pin = DOHA, type = "Flat Tire", status = "completed", technician = null, extra = {} } = {}) {
  seq += 1;
  const customer = await seedCustomer({ phone_number: `+9745550${String(1000 + seq)}`, email: `c${seq}@test.local` });
  const source = await seedSource();
  const made = await Job.create({
    countryCode: "QA",
    currency: "QAR",
    legalName: "Sanad RSA",
    customer_id: customer._id,
    clientName: `Client ${seq}`,
    clientMobileNumber: customer.phone_number,
    issue: "Something",
    location: `${pin.lat},${pin.lng}`,
    locationCoordinates: { type: "Point", coordinates: [pin.lng, pin.lat] },
    dateTime: at,
    jobType: type,
    price: 100,
    source: source._id,
    job_status: status,
    payment_status: status === "completed" ? "paid" : "unpaid",
    assignedTechnician: technician ? technician._id : undefined,
    ...extra,
  });
  await Job.collection.updateOne({ _id: made._id }, { $set: { createdAt: at } });
  return made;
}

describe("the kind of work a job is", () => {
  test.each([
    ["Towing", "rescue"],
    ["Jump start", "rescue"],
    ["Car Wash", "wash"],
    ["Inspection", "inspection"],
    ["Mechanical", "repair"],
    ["Gearbox", "repair"],
    ["Body Work", "repair"],
    [undefined, "rescue"],
  ])("%s is %s", (type, kind) => {
    expect(familyOf(type)).toBe(kind);
  });
});

describe("a customer's words on the wall", () => {
  test("phone numbers, emails and links are taken out", () => {
    const words = cleanReview("Great service, call me on +974 5555 1234 or mail ahmed@mail.com, see www.x.com");
    expect(words).not.toMatch(/\d{4}/);
    expect(words).not.toMatch(/@/);
    expect(words).not.toMatch(/www/);
    expect(words).toMatch(/^Great service/);
  });

  test("Arabic digits are numbers too", () => {
    expect(cleanReview("خدمة ممتازة ٥٥٥٥١٢٣٤ شكرا")).not.toMatch(/[٠-٩]{4}/);
  });

  test("long words are cut short on a word, and very short ones are dropped", () => {
    const long = cleanReview("very ".repeat(60));
    expect(long.length).toBeLessThanOrEqual(141);
    expect(long.endsWith("…")).toBe(true);
    expect(cleanReview("ok")).toBe("");
  });
});

describe("GET /api/super/insights/wall", () => {
  test("head office only", async () => {
    const res = await request(app).get("/api/super/insights/wall").set(asCountryAdmin());
    expect(res.status).toBe(403);
  });

  test("the year by month and by kind, adding up to the heat map's jobs", async () => {
    const now = Date.now();
    await job({ at: new Date(now - 40 * DAY), type: "Towing" });
    await job({ at: new Date(now - 40 * DAY), type: "Car Wash" });
    await job({ at: new Date(now - 2 * DAY), type: "Mechanical", pin: WAKRA });
    await job({ at: new Date(now - 3600 * 1000), type: "Inspection", pin: WAKRA });
    // No place: not on the map, so not on the wall either.
    await job({ at: new Date(now - 3600 * 1000), extra: { locationCoordinates: undefined } });

    const range = { from: day(new Date(now - 200 * DAY)), to: day(new Date(now + DAY)) };
    const [wall, heat] = await Promise.all([
      request(app).get("/api/super/insights/wall").query(range).set(asSuper()),
      request(app).get("/api/super/insights/map/heat").query(range).set(asSuper()),
    ]);
    expect(wall.status).toBe(200);
    const qa = wall.body.countries.find((c) => c.code === "QA");
    const heatQa = heat.body.countries.find((c) => c.code === "QA");
    const total = qa.cells.reduce((n, c) => n + c.jobs, 0);
    expect(total).toBe(4);
    expect(total).toBe(heatQa.jobs);
    expect(qa.kinds).toEqual({ rescue: 1, repair: 1, wash: 1, inspection: 1 });
    expect(qa.months.length).toBeGreaterThanOrEqual(2);
    for (const c of qa.cells) {
      expect(Object.values(c.months).reduce((n, v) => n + v, 0)).toBe(c.jobs);
      expect(Object.values(c.kinds).reduce((n, v) => n + v, 0)).toBe(c.jobs);
    }
  });

  test("jobs on the road now: who has each and how long ago it was made, nothing about the customer", async () => {
    const tech = await seedTechnician();
    await job({ status: "en_route", technician: tech, at: new Date(Date.now() - 20 * 60000) });
    await job({ status: "pending", at: new Date(Date.now() - 50 * 60000), pin: WAKRA });
    // Open but old: one of the jobs left open for weeks, not drawn.
    await job({ status: "assigned", at: new Date(Date.now() - 30 * DAY) });
    await job({ status: "completed", at: new Date(Date.now() - 10 * 60000) });

    const res = await request(app).get("/api/super/insights/wall").set(asSuper());
    const qa = res.body.countries.find((c) => c.code === "QA");
    expect(qa.live).toHaveLength(2);
    const road = qa.live.find((j) => j.status === "en_route");
    expect(road.technician).toBe(String(tech._id));
    expect(road.made_minutes_ago).toBeGreaterThanOrEqual(19);
    const waiting = qa.live.find((j) => j.status === "pending");
    expect(waiting.technician).toBeNull();
    const text = JSON.stringify(qa.live);
    expect(text).not.toMatch(/Client|\+974|clientName|location"/);
  });

  test("the live part: jobs just finished are in it for their flare, the year of cells is not", async () => {
    const tech = await seedTechnician();
    await job({ status: "completed", technician: tech, extra: { completed_at: new Date(Date.now() - 5 * 60000) } });
    await job({ status: "completed", technician: tech, extra: { completed_at: new Date(Date.now() - 90 * 60000) } });
    const res = await request(app).get("/api/super/insights/wall/live").set(asSuper());
    expect(res.status).toBe(200);
    const qa = res.body.countries.find((c) => c.code === "QA");
    expect(qa.cells).toEqual([]);
    expect(qa.live).toHaveLength(1);
    expect(qa.live[0].status).toBe("completed");
    expect(qa.ever.jobs).toBe(2);
    const refused = await request(app).get("/api/super/insights/wall/live").set(asCountryAdmin());
    expect(refused.status).toBe(403);
  });

  test("a booking for later is not a customer waiting now", async () => {
    await job({ status: "pending", at: new Date(Date.now() - 10 * 60000), extra: { dateTime: new Date(Date.now() + 3 * DAY) } });
    await job({ status: "pending", at: new Date(Date.now() - 10 * 60000), extra: { dateTime: new Date(Date.now() - 10 * 60000) } });
    const res = await request(app).get("/api/super/insights/wall").set(asSuper());
    const qa = res.body.countries.find((c) => c.code === "QA");
    expect(qa.live).toHaveLength(1);
  });

  test("milestones: every job and customer ever, and the busiest day before today", async () => {
    const now = Date.now();
    await job({ at: new Date(now - 400 * DAY) });
    await job({ at: new Date(now - 10 * DAY) });
    await job({ at: new Date(now - 10 * DAY) });
    await job({ at: new Date(now - 5 * DAY) });
    const res = await request(app).get("/api/super/insights/wall").set(asSuper());
    const qa = res.body.countries.find((c) => c.code === "QA");
    // The job of 400 days ago is older than the year the stars show, and still counts.
    expect(qa.ever.jobs).toBe(4);
    expect(qa.ever.customers).toBe(4);
    expect(qa.ever.record_day.jobs).toBe(2);
  });

  test("five-star words from the last two weeks, cleaned, without the customer", async () => {
    const rated = { rating: 5, rated_at: new Date(Date.now() - DAY) };
    await job({ extra: { ...rated, rating_description: "Fast and kind, thank you! Call 55551234" } });
    await job({ extra: { ...rated, rating: 4, rating_description: "Fine but slow" } });
    await job({ extra: { ...rated, rated_at: new Date(Date.now() - 30 * DAY), rating_description: "Old praise from last month" } });
    await job({ extra: { ...rated, rating_description: "" } });

    const res = await request(app).get("/api/super/insights/wall").set(asSuper());
    const qa = res.body.countries.find((c) => c.code === "QA");
    expect(qa.reviews).toHaveLength(1);
    expect(qa.reviews[0].words).toBe("Fast and kind, thank you! Call");
    expect(JSON.stringify(qa.reviews)).not.toMatch(/Client|5555/);
  });
});

describe("the phone telescope", () => {
  test("a head-office phone points the wall, and the wall reads it while it is fresh", async () => {
    const empty = await request(app).get("/api/super/wall/aim").set(asSuper());
    expect(empty.status).toBe(200);
    expect(empty.body.aim).toBeNull();

    const set = await request(app).post("/api/super/wall/aim").set(asSuper()).send({ country: "QA", lat: 25.3, lng: 51.5, km: 4 });
    expect(set.status).toBe(200);
    const read = await request(app).get("/api/super/wall/aim").set(asSuper());
    expect(read.body.aim).toMatchObject({ country: "QA", lat: 25.3, lng: 51.5, km: 4, fresh: true, by_name: "Head Office" });

    // The budget row is a different row and is untouched.
    expect(await HeadOfficeSetting.countDocuments({ key: "group" })).toBe(0);

    const off = await request(app).post("/api/super/wall/aim").set(asSuper()).send({ off: true });
    expect(off.body.aim).toBeNull();
  });

  test("an old aim is not fresh", async () => {
    await HeadOfficeSetting.create({ key: "wall", wallAim: { country: "QA", lat: 25.3, lng: 51.5, km: 4, at: new Date(Date.now() - 60000) } });
    const read = await request(app).get("/api/super/wall/aim").set(asSuper());
    expect(read.body.aim.fresh).toBe(false);
  });

  test("a place is needed, the width is held to sense, and others are refused", async () => {
    const none = await request(app).post("/api/super/wall/aim").set(asSuper()).send({ lat: 0, lng: 0 });
    expect(none.status).toBe(400);
    const wide = await request(app).post("/api/super/wall/aim").set(asSuper()).send({ lat: 25.3, lng: 51.5, km: 99999 });
    expect(wide.body.aim.km).toBe(200);
    const other = await request(app).post("/api/super/wall/aim").set(asCountryAdmin()).send({ lat: 25.3, lng: 51.5 });
    expect(other.status).toBe(403);
  });
});

test("the country list is unchanged by the wall", async () => {
  const before = await Country.countDocuments();
  await request(app).get("/api/super/insights/wall").set(asSuper());
  expect(await Country.countDocuments()).toBe(before);
});
