/**
 * Head office analytics: every country side by side, money in its own
 * currency and in US dollars, and the group added up in dollars only.
 */
const request = require("supertest");
const xlsx = require("../../clicks-admin-api/node_modules/xlsx");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const { seedCustomer, seedSource, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  Admin,
  Country,
  FinanceUser,
  Job,
  SOSRequest,
  CoverageMiss,
  Lead,
  Technician,
  TechnicianEarnings,
  TechnicianSettlement,
} = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");
const { invalidateTechnicianRoster } = require("../../clicks-shared/utils/adminLookups");
const { clearInsightsCache } = require("../../clicks-admin-api/src/controllers/superInsightsController");
const { money, sumUsd, usdRateOf, usdRateSource } = require("../../clicks-shared/services/currencyUsd");

const SUPER_ID = "507f1f77bcf86cd799439011";
const EG_ADMIN_ID = "507f1f77bcf86cd799439022";
const DOHA = { lat: 25.2854, lng: 51.531 };
const NEW_CAIRO = { lat: 30.03, lng: 31.47 };
const ABU_DHABI = { lat: 24.45, lng: 54.38 };
const PIN = { QA: DOHA, EG: NEW_CAIRO, AE: ABU_DHABI };
const CURRENCY = { QA: "QAR", EG: "EGP", AE: "AED" };

let adminApp;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  clearOpsSettingsCache();
  clearPayloadCache();
  clearCountCache();
  invalidateTechnicianRoster();
  clearInsightsCache();
});

const superAdmin = () => bearer(adminToken("Super Admin", SUPER_ID));
const get = (path, headers = superAdmin()) => request(adminApp).get(path).set(headers);
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => today().slice(0, 7);

/** Qatar, Egypt and the Emirates, all open. Egypt's pound is 50 to the dollar. */
async function threeCountries({ egyptRate = 50 } = {}) {
  await registry.seedQatarCountry();
  await registry.seedStagingMarkets();
  await Country.updateMany({ code: { $in: ["EG", "AE"] } }, { $set: { active: true } });
  if (egyptRate) await Country.updateOne({ code: "EG" }, { $set: { usdRate: egyptRate } });
  registry.clearCountryCache();
  await Admin.create({
    _id: SUPER_ID,
    firstName: "Head",
    lastName: "Office",
    role: "Super Admin",
    countryCode: "QA",
    email: "super@test.local",
    phone: "+97466600001",
    password: "x".repeat(20),
    isActive: true,
  });
}

let jobSeq = 0;
async function job(code, { customer, source, price = 100, status = "completed", technician = null, extra = {} }) {
  jobSeq += 1;
  const pin = PIN[code];
  const at = new Date(Date.now() - 60 * 60 * 1000);
  const made = await Job.create({
    countryCode: code,
    currency: CURRENCY[code],
    legalName: "Sanad RSA",
    customer_id: customer._id,
    clientName: `Client ${code} ${jobSeq}`,
    clientMobileNumber: customer.phone_number,
    issue: "Flat tyre",
    location: `${pin.lat},${pin.lng}`,
    locationCoordinates: { type: "Point", coordinates: [pin.lng, pin.lat] },
    dateTime: at,
    jobType: "Flat Tire",
    price,
    source: source._id,
    job_status: status,
    payment_status: status === "completed" ? "paid" : "unpaid",
    payment_method: status === "completed" ? "cash" : undefined,
    assignedTechnician: technician ? technician._id : undefined,
    assigned_at: technician ? new Date(at.getTime() + 5 * 60000) : undefined,
    arrived_at: technician && status === "completed" ? new Date(at.getTime() + 20 * 60000) : undefined,
    started_at: status === "completed" ? new Date(at.getTime() + 22 * 60000) : undefined,
    completed_at: status === "completed" ? new Date(at.getTime() + 50 * 60000) : undefined,
    paid_at: status === "completed" ? new Date(at.getTime() + 50 * 60000) : undefined,
    cancelled_at: status === "cancelled" ? new Date() : undefined,
    cancelled_by: status === "cancelled" ? "customer" : undefined,
    cancellation_reason: status === "cancelled" ? "Changed my mind" : undefined,
    ...extra,
  });
  // Made an hour ago (or when the test says), not at the moment it was saved.
  await Job.collection.updateOne({ _id: made._id }, { $set: { createdAt: extra.createdAt || at } });
  return made;
}

/** The same value in each country: $100 of work, in its own money. */
async function hundredDollarsEach() {
  const customer = await seedCustomer();
  const source = await seedSource();
  const tech = {
    QA: await seedTechnician({ countryCode: "QA", email: "qa-t@test.local" }),
    EG: await seedTechnician({ countryCode: "EG", email: "eg-t@test.local" }),
    AE: await seedTechnician({ countryCode: "AE", email: "ae-t@test.local" }),
  };
  const made = {
    QA: await job("QA", { customer, source, price: 364, technician: tech.QA }),
    EG: await job("EG", { customer, source, price: 5000, technician: tech.EG }),
    AE: await job("AE", { customer, source, price: 367.25, technician: tech.AE }),
  };
  return { customer, source, tech, made };
}

describe("Dollars", () => {
  test("a pegged currency has a rate of its own; a floating one needs head office to set it", () => {
    expect(usdRateOf({ currency: "QAR" })).toBe(3.64);
    expect(usdRateSource({ currency: "QAR" })).toBe("peg");
    expect(usdRateOf({ currency: "EGP" })).toBeNull();
    expect(usdRateSource({ currency: "EGP" })).toBe("none");
    expect(usdRateOf({ currency: "EGP", usdRate: 50 })).toBe(50);
    expect(usdRateSource({ currency: "EGP", usdRate: 50 })).toBe("set");
    // A rate head office sets wins over a peg.
    expect(usdRateOf({ currency: "QAR", usdRate: 3.65 })).toBe(3.65);

    expect(money(364, { currency: "QAR" })).toEqual({ amount: 364, currency: "QAR", usd: 100 });
    expect(money(5000, { currency: "EGP" })).toEqual({ amount: 5000, currency: "EGP", usd: null });
    // A country with money and no rate is left out of the sum, and the sum says so.
    expect(sumUsd([money(364, { currency: "QAR" }), money(5000, { currency: "EGP" })])).toEqual({
      usd: 100,
      complete: false,
    });
    expect(sumUsd([money(364, { currency: "QAR" }), money(0, { currency: "EGP" })])).toEqual({
      usd: 100,
      complete: true,
    });
  });

  test("head office sets a country's dollar rate and monthly targets; nobody else can", async () => {
    await threeCountries({ egyptRate: null });
    const patch = (body, headers = superAdmin()) =>
      request(adminApp).patch("/api/countries/EG").set(headers).send(body);
    const set = await patch({ usdRate: 49.5, targets: { monthlyRevenue: 250000, monthlyJobs: 400 } });
    expect(set.status).toBe(200);
    expect(set.body.country).toMatchObject({
      usdRate: 49.5,
      usdRateInForce: 49.5,
      usdRateSource: "set",
      targets: { monthlyRevenue: 250000, monthlyJobs: 400 },
    });
    for (const bad of [{ usdRate: 0 }, { usdRate: -3 }, { usdRate: "abc" }, { targets: { monthlyRevenue: -1 } }]) {
      expect([JSON.stringify(bad), (await patch(bad)).status]).toEqual([JSON.stringify(bad), 400]);
    }
    // Taking the rate off again: a floating currency then has none.
    const cleared = await patch({ usdRate: null });
    expect(cleared.body.country).toMatchObject({ usdRate: null, usdRateInForce: null, usdRateSource: "none" });
    // Qatar needs nothing set.
    const all = (await get("/api/countries")).body.countries;
    expect(all.find((c) => c.code === "QA")).toMatchObject({ usdRateInForce: 3.64, usdRateSource: "peg" });

    await Admin.create({
      _id: EG_ADMIN_ID,
      firstName: "Egypt",
      lastName: "Admin",
      role: "Admin",
      countryCode: "EG",
      email: "eg-admin@test.local",
      phone: "+201000000000",
      password: "x".repeat(20),
      isActive: true,
    });
    const byCountryAdmin = await patch({ usdRate: 10 }, bearer(adminToken("Admin", EG_ADMIN_ID)));
    expect(byCountryAdmin.status).toBe(403);
  });
});

describe("Head office analytics", () => {
  test("only head office can open them", async () => {
    await threeCountries();
    await Admin.create({
      _id: EG_ADMIN_ID,
      firstName: "Egypt",
      lastName: "Admin",
      role: "Admin",
      countryCode: "EG",
      email: "eg-admin@test.local",
      phone: "+201000000000",
      password: "x".repeat(20),
      isActive: true,
    });
    const paths = [
      "overview",
      "operations",
      "customers",
      "map/live",
      "map/heat",
      "financials",
      "financials/trend",
      "alerts",
      "digest",
      "stale-jobs",
      "cash-chase",
      "launch",
      "board-pack.xlsx",
    ];
    for (const path of paths) {
      const asCountryAdmin = await get(`/api/super/insights/${path}`, bearer(adminToken("Admin", EG_ADMIN_ID)));
      expect([path, asCountryAdmin.status]).toEqual([path, 403]);
      const asHeadOffice = await get(`/api/super/insights/${path}`);
      expect([path, asHeadOffice.status]).toEqual([path, 200]);
    }
  });

  test("overview: each country in its own money and in dollars, the group in dollars", async () => {
    await threeCountries();
    const { customer, source, tech } = await hundredDollarsEach();
    await job("EG", { customer, source, price: 900, status: "cancelled", technician: tech.EG });

    const res = await get(`/api/super/insights/overview?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    const of = (code) => res.body.countries.find((c) => c.code === code);
    expect(of("QA")).toMatchObject({ name: "Qatar", jobs: 1, completed: 1, revenue: { amount: 364, currency: "QAR", usd: 100 } });
    expect(of("EG")).toMatchObject({ jobs: 2, completed: 1, cancelled: 1, cancel_rate: 50, revenue: { amount: 5000, currency: "EGP", usd: 100 } });
    expect(of("AE")).toMatchObject({ jobs: 1, revenue: { amount: 367.25, currency: "AED", usd: 100 } });
    expect(res.body.total).toMatchObject({ countries: 3, jobs: 4, completed: 3, cancelled: 1, revenue_usd: 300, revenue_usd_complete: true });
    // One point per day asked for, per country and for the group.
    expect(of("EG").series).toHaveLength(1);
    expect(of("EG").series[0]).toMatchObject({ day: today(), jobs: 2, revenue: 5000, revenue_usd: 100 });
    expect(res.body.total.daily).toEqual([expect.objectContaining({ day: today(), jobs: 4, revenue_usd: 300 })]);
    expect(of("QA").minutes_to_assign).toBe(5);
    expect(of("QA").minutes_to_arrive).toBe(15);

    // Narrowed to some countries: the others are not counted.
    const two = await get(`/api/super/insights/overview?from=${today()}&to=${today()}&countries=QA,AE`);
    expect(two.body.countries.map((c) => c.code)).toEqual(["AE", "QA"]);
    expect(two.body.total.revenue_usd).toBe(200);
  });

  test("a country with no dollar rate shows no dollars and is named as missing from the total", async () => {
    await threeCountries({ egyptRate: null });
    await hundredDollarsEach();
    const res = await get(`/api/super/insights/overview?from=${today()}&to=${today()}`);
    const egypt = res.body.countries.find((c) => c.code === "EG");
    expect(egypt.revenue).toEqual({ amount: 5000, currency: "EGP", usd: null });
    expect(res.body.total).toMatchObject({ revenue_usd: 200, revenue_usd_complete: false });

    const money = await get(`/api/super/insights/financials?month=${thisMonth()}`);
    expect(money.body.total).toMatchObject({ complete: false, missing_rate: ["EG"], revenue_usd: 200 });
    const alerts = await get("/api/super/insights/alerts");
    expect(alerts.body.alerts).toEqual(
      expect.arrayContaining([expect.objectContaining({ country: "EG", kind: "no_usd_rate", severity: "warning" })])
    );
  });

  test("operations: the funnel, the busy hours, services, cancellations and who did the work", async () => {
    await threeCountries();
    const { customer, source, tech } = await hundredDollarsEach();
    await job("EG", { customer, source, price: 700, status: "cancelled", technician: tech.EG });
    await job("EG", { customer, source, price: 1000, technician: tech.EG, extra: { jobType: "Towing", rating: 5, rated_at: new Date() } });

    const res = await get(`/api/super/insights/operations?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    const egypt = res.body.countries.find((c) => c.code === "EG");
    const qatar = res.body.countries.find((c) => c.code === "QA");
    expect(egypt.funnel.stages.map((s) => [s.key, s.value])).toEqual([
      ["jobs", 3],
      ["assigned", 3],
      ["arrived", 2],
      ["completed", 2],
      ["paid", 2],
    ]);
    expect(qatar.funnel.stages[0].value).toBe(1);
    // Seven days of twenty-four hours, and every job is in exactly one cell.
    expect(egypt.busy_hours.matrix).toHaveLength(7);
    expect(egypt.busy_hours.matrix.flat().reduce((a, b) => a + b, 0)).toBe(3);
    expect(egypt.services.map((s) => [s.service, s.jobs]).sort()).toEqual([
      ["Flat Tire", 2],
      ["Towing", 1],
    ]);
    expect(egypt.services.find((s) => s.service === "Towing").revenue).toEqual({ amount: 1000, currency: "EGP", usd: 20 });
    expect(egypt.cancellations).toMatchObject({ total: 1 });
    expect(egypt.cancellations.by.find((b) => b.key === "customer").jobs).toBe(1);
    expect(egypt.cancellations.reasons[0]).toMatchObject({ reason: "Changed my mind", jobs: 1 });
    expect(egypt.quality).toMatchObject({ rating: 5, rated: 1 });
    // The work is the country's own technician's; nobody else's is listed.
    expect(egypt.technicians.top).toHaveLength(1);
    expect(egypt.technicians.top[0]).toMatchObject({ id: String(tech.EG._id), completed: 2, cancelled: 1 });
    expect(qatar.technicians.top.map((t) => t.id)).toEqual([String(tech.QA._id)]);
    expect(egypt.launch.weeks[0]).toEqual({ week: 1, jobs: 3 });
  });

  test("customers: new, active, leads, and people who use Sanad in more than one country", async () => {
    await threeCountries();
    const { customer, source } = await hundredDollarsEach();
    const local = await seedCustomer({ phone_number: "+97450099999", email: "local@test.local" });
    await job("QA", { customer: local, source, price: 100 });
    await Lead.collection.insertMany([
      { countryCode: "EG", status: "converted", source: source._id, createdAt: new Date(), updatedAt: new Date() },
      { countryCode: "EG", status: "new", source: source._id, createdAt: new Date(), updatedAt: new Date() },
      { countryCode: "QA", status: "lost", source: source._id, createdAt: new Date(), updatedAt: new Date() },
    ]);

    const res = await get(`/api/super/insights/customers?from=${today()}&to=${today()}`);
    expect(res.status).toBe(200);
    const of = (code) => res.body.countries.find((c) => c.code === code);
    // Both customers signed up in Qatar; each country counts who it served.
    expect(of("QA").customers).toMatchObject({ total: 2, new: 2, active: 2 });
    expect(of("EG").customers).toMatchObject({ total: 0, active: 1 });
    expect(of("EG").leads).toMatchObject({ total: 2, converted: 1, conversion: 50 });
    expect(of("QA").leads).toMatchObject({ total: 1, lost: 1, conversion: 0 });
    expect(of("AE").leads.total).toBe(0);
    // One person has jobs in all three countries; the other in Qatar only.
    expect(res.body.in_more_than_one_country.customers).toBe(1);
    expect(res.body.in_more_than_one_country.pairs).toEqual([{ countries: ["AE", "EG", "QA"], customers: 1 }]);
    expect(String(customer._id)).not.toBe(String(local._id));
  });

  test("the live map: each country's own technicians, waiting SOS and jobs under way", async () => {
    await threeCountries();
    const source = await seedSource();
    const customer = await seedCustomer();
    const place = (pin) => ({ type: "Point", coordinates: [pin.lng, pin.lat] });
    const eg = await seedTechnician({ countryCode: "EG", email: "eg-live@test.local", currentStatus: "Online" });
    const qa = await seedTechnician({ countryCode: "QA", email: "qa-live@test.local", currentStatus: "On Job" });
    await seedTechnician({ countryCode: "QA", email: "qa-nofix@test.local", currentStatus: "Online" });
    await seedTechnician({ countryCode: "AE", email: "ae-off@test.local", currentStatus: "Offline" });
    await Technician.collection.updateOne({ _id: eg._id }, { $set: { currentLocation: place(NEW_CAIRO), lastHeartbeatAt: new Date() } });
    await Technician.collection.updateOne({ _id: qa._id }, { $set: { currentLocation: place(DOHA), lastHeartbeatAt: new Date() } });
    await SOSRequest.collection.insertOne({
      countryCode: "EG",
      customer_id: customer._id,
      status: "pending",
      location: place(NEW_CAIRO),
      createdAt: new Date(Date.now() - 7 * 60000),
      updatedAt: new Date(),
    });
    await job("QA", { customer, source, status: "in_progress", technician: qa });

    const res = await get("/api/super/insights/map/live");
    expect(res.status).toBe(200);
    const of = (code) => res.body.countries.find((c) => c.code === code);
    expect(of("EG").technicians.map((t) => t.id)).toEqual([String(eg._id)]);
    expect(of("EG").technicians[0]).toMatchObject({ status: "Online", lat: NEW_CAIRO.lat, lng: NEW_CAIRO.lng, stale: false });
    expect(of("EG").sos).toHaveLength(1);
    expect(of("EG").sos[0].waiting_minutes).toBeGreaterThanOrEqual(7);
    // The technician with no position is counted, not drawn at 0,0.
    expect(of("QA").technicians.map((t) => t.id)).toEqual([String(qa._id)]);
    expect(of("QA").counts).toMatchObject({ online: 1, on_job: 1, without_position: 1, jobs_under_way: 1 });
    expect(of("AE").technicians).toEqual([]);
    expect(of("EG").zones.map((z) => z.name)).toEqual(["New Cairo"]);
    expect(res.body.total).toMatchObject({ online: 2, on_job: 1, sos_waiting: 1, jobs_under_way: 1 });
  });

  test("the heat maps: demand, speed and lost jobs per country, with the pins refused outside the zone", async () => {
    await threeCountries();
    const { customer, source, tech } = await hundredDollarsEach();
    await job("EG", { customer, source, status: "cancelled", technician: tech.EG });
    await CoverageMiss.create({ countryCode: "EG", kind: "sos", location: { type: "Point", coordinates: [29.92, 31.2] }, at: new Date() });

    const heat = async (query) => (await get(`/api/super/insights/map/heat?from=${today()}&to=${today()}${query}`)).body;
    const demand = await heat("");
    const of = (body, code) => body.countries.find((c) => c.code === code);
    expect(demand.layer).toBe("demand");
    expect(of(demand, "EG")).toMatchObject({ jobs: 2, layer: "demand" });
    expect(of(demand, "EG").points).toHaveLength(1);
    expect(of(demand, "EG").points[0]).toMatchObject({ jobs: 2, weight: 2 });
    expect(of(demand, "EG").points[0].lat).toBeCloseTo(NEW_CAIRO.lat, 3);
    expect(of(demand, "QA").jobs).toBe(1);
    expect(of(demand, "EG").refused_pins).toEqual([{ lat: 31.2, lng: 29.92, kind: "sos" }]);
    expect(of(demand, "QA").refused_pins).toEqual([]);

    const lost = await heat("&layer=lost");
    expect(of(lost, "EG").jobs).toBe(1);
    expect(of(lost, "QA").jobs).toBe(0);
    const response = await heat("&layer=response");
    expect(of(response, "QA").points[0]).toMatchObject({ minutes: 5, weight: 5 });
    const arrival = await heat("&layer=arrival");
    expect(of(arrival, "QA").points[0]).toMatchObject({ minutes: 15 });
    // An unknown layer is the demand layer, never an error.
    expect((await heat("&layer=nonsense")).layer).toBe("demand");
  });

  test("financials: each country's month in both currencies, the group in dollars, targets and cash", async () => {
    await threeCountries();
    const { customer, source, tech } = await hundredDollarsEach();
    await Country.updateOne({ code: "EG" }, { $set: { targets: { monthlyRevenue: 10000, monthlyJobs: 4 } } });
    registry.clearCountryCache();
    // Finished two months ago and never paid.
    await job("EG", {
      customer,
      source,
      price: 2500,
      technician: tech.EG,
      extra: {
        payment_status: "unpaid",
        payment_method: undefined,
        paid_at: undefined,
        completed_at: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
        createdAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
      },
    });

    const res = await get(`/api/super/insights/financials?month=${thisMonth()}`);
    expect(res.status).toBe(200);
    const of = (code) => res.body.countries.find((c) => c.code === code);
    expect(of("QA")).toMatchObject({ jobs: 1, revenue: { amount: 364, currency: "QAR", usd: 100 }, usd_rate: 3.64, usd_rate_source: "peg" });
    expect(of("EG")).toMatchObject({ jobs: 1, revenue: { amount: 5000, currency: "EGP", usd: 100 }, usd_rate: 50, usd_rate_source: "set" });
    expect(of("AE").revenue).toEqual({ amount: 367.25, currency: "AED", usd: 100 });
    expect(of("EG").per_job.revenue).toEqual({ amount: 5000, currency: "EGP", usd: 100 });
    expect(of("EG").payment_methods).toEqual([
      expect.objectContaining({ method: "cash", jobs: 1, share: 100, revenue: { amount: 5000, currency: "EGP", usd: 100 } }),
    ]);
    // The target, how far the month has got, and the unpaid job from two months ago.
    expect(of("EG").target).toMatchObject({
      monthly_revenue: { amount: 10000, currency: "EGP", usd: 200 },
      monthly_jobs: 4,
      revenue_reached: 50,
      jobs_reached: 25,
      running: true,
    });
    expect(of("EG").target.forecast_revenue.amount).toBeGreaterThanOrEqual(5000);
    expect(of("EG").unpaid).toMatchObject({ jobs: 1, amount: { amount: 2500, currency: "EGP", usd: 50 } });
    expect(of("EG").unpaid.buckets.find((b) => b.key === "older")).toMatchObject({ jobs: 1 });
    expect(of("QA").unpaid.jobs).toBe(0);

    expect(res.body.total).toMatchObject({
      complete: true,
      missing_rate: [],
      jobs: 3,
      revenue_usd: 300,
      unpaid_usd: 50,
      target_revenue_usd: 200,
    });
    expect(res.body.total.share_of_revenue.map((s) => [s.code, s.usd]).sort()).toEqual([
      ["AE", 100],
      ["EG", 100],
      ["QA", 100],
    ]);

    const trend = await get(`/api/super/insights/financials/trend?month=${thisMonth()}&months=3`);
    expect(trend.body.months).toHaveLength(3);
    expect(trend.body.total[2]).toMatchObject({ month: thisMonth(), jobs: 3, revenue_usd: 300 });
    expect(trend.body.countries.find((c) => c.code === "EG").points[2].revenue).toEqual({ amount: 5000, currency: "EGP", usd: 100 });
  });

  test("alerts: an open country with nobody online, and an SOS left waiting", async () => {
    await threeCountries();
    const customer = await seedCustomer();
    await seedTechnician({ countryCode: "QA", email: "qa-on@test.local", currentStatus: "Online" });
    await SOSRequest.collection.insertOne({
      countryCode: "QA",
      customer_id: customer._id,
      status: "pending",
      location: { type: "Point", coordinates: [DOHA.lng, DOHA.lat] },
      createdAt: new Date(Date.now() - 20 * 60000),
      updatedAt: new Date(),
    });
    const res = await get("/api/super/insights/alerts");
    expect(res.status).toBe(200);
    const kinds = (code) => res.body.alerts.filter((a) => a.country === code).map((a) => a.kind);
    expect(kinds("EG")).toEqual(expect.arrayContaining(["no_technicians", "no_gm", "no_finance"]));
    expect(kinds("AE")).toEqual(expect.arrayContaining(["no_technicians"]));
    expect(kinds("QA")).toContain("sos_waiting");
    expect(kinds("QA")).not.toContain("no_technicians");
    // The most urgent come first.
    expect(res.body.alerts[0].severity).toBe("urgent");
    expect(res.body.counts.total).toBe(res.body.alerts.length);
    const sos = res.body.alerts.find((a) => a.kind === "sos_waiting");
    expect(sos).toMatchObject({ severity: "urgent", country_name: "Qatar" });
  });

  test("the board pack is an Excel file with the group in dollars and a row per country", async () => {
    await threeCountries();
    await hundredDollarsEach();
    const res = await get(`/api/super/insights/board-pack.xlsx?month=${thisMonth()}`)
      .buffer(true)
      .parse((response, done) => {
        const chunks = [];
        response.on("data", (c) => chunks.push(c));
        response.on("end", () => done(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toContain(`sanad-rsa-board-pack-${thisMonth()}.xlsx`);
    const book = xlsx.read(res.body, { type: "buffer" });
    expect(book.SheetNames).toEqual(["Summary", "Profit and loss", "Cash and unpaid", "Targets", "Operations", "Customers"]);
    const rows = xlsx.utils.sheet_to_json(book.Sheets["Profit and loss"], { header: 1 });
    expect(rows[0].slice(0, 6)).toEqual(["Country", "Currency", "USD rate", "Jobs", "Revenue", "Revenue USD"]);
    const egypt = rows.find((r) => r[0] === "Egypt");
    expect(egypt.slice(0, 6)).toEqual(["Egypt", "EGP", 50, 1, 5000, 100]);
    const group = rows.find((r) => r[0] === "Group");
    expect(group[5]).toBe(300);
    const summary = xlsx.utils.sheet_to_json(book.Sheets.Summary, { header: 1 });
    expect(summary.find((r) => r[0] === "Revenue")[1]).toBe(300);
  });

  test("the digest says yesterday in a few lines", async () => {
    await threeCountries();
    const res = await get("/api/super/insights/digest");
    expect(res.status).toBe(200);
    expect(res.body.subject).toMatch(/^Sanad RSA head office: \d{4}-\d{2}-\d{2}$/);
    expect(res.body.text).toContain("All countries: 0 jobs");
    expect(res.body.text).toContain("Qatar:");
    expect(res.body.text).toContain("Egypt:");
    expect(res.body.text).toContain("United Arab Emirates:");
  });

  test("the comparison table carries dollars beside each country's revenue", async () => {
    await threeCountries();
    await hundredDollarsEach();
    clearPayloadCache();
    const res = await get("/api/super/comparison");
    const of = (code) => res.body.countries.find((c) => c.code === code);
    expect(of("EG").revenue).toMatchObject({ value: 5000, currency: "EGP", usd: 100 });
    expect(of("QA").revenue).toMatchObject({ value: 364, currency: "QAR", usd: 100 });
  });
});

void mongoose;

describe("Lists that ask for action", () => {
  test("stale jobs: under way and untouched for a day, per country, oldest first", async () => {
    await threeCountries();
    const customer = await seedCustomer();
    const source = await seedSource();
    const tech = await seedTechnician({ countryCode: "QA", email: "qa-stale@test.local", firstName: "Omar", lastName: "Saleh" });
    const old = await job("QA", { customer, source, status: "en_route", technician: tech });
    const older = await job("QA", { customer, source, status: "on_hold" });
    const fresh = await job("QA", { customer, source, status: "in_progress" });
    const egypt = await job("EG", { customer, source, status: "assigned" });
    const done = await job("QA", { customer, source, status: "completed" });
    const ago = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    await Job.collection.updateOne({ _id: old._id }, { $set: { updatedAt: ago(2) } });
    await Job.collection.updateOne({ _id: older._id }, { $set: { updatedAt: ago(40) } });
    await Job.collection.updateOne({ _id: egypt._id }, { $set: { updatedAt: ago(5) } });
    await Job.collection.updateOne({ _id: done._id }, { $set: { updatedAt: ago(50) } });

    const res = await get("/api/super/insights/stale-jobs");
    expect(res.status).toBe(200);
    expect(res.body.hours).toBe(24);
    expect(res.body.total.jobs).toBe(3);
    const of = (code) => res.body.countries.find((c) => c.code === code);
    expect(of("QA").jobs).toBe(2);
    // Oldest first; a finished job and one touched today are not in it.
    expect(of("QA").rows.map((r) => r.id)).toEqual([String(older._id), String(old._id)]);
    expect(of("QA").rows.map((r) => r.id)).not.toContain(String(fresh._id));
    expect(of("QA").rows[1]).toMatchObject({ status: "en_route", technician: "Omar Saleh", days: 2 });
    expect(of("QA").rows[0].technician).toBeNull();
    expect(of("QA").by_age.map((b) => b.jobs)).toEqual([1, 0, 0, 1]);
    expect(of("QA").by_status).toEqual(
      expect.arrayContaining([{ status: "en_route", jobs: 1 }, { status: "on_hold", jobs: 1 }])
    );
    // Egypt's job is Egypt's, never listed under Qatar.
    expect(of("EG").rows.map((r) => r.id)).toEqual([String(egypt._id)]);
    expect(of("AE").jobs).toBe(0);

    // A longer wait asked for: only the 40-day one in Qatar is left.
    const week = await get("/api/super/insights/stale-jobs?hours=168");
    expect(week.body.countries.find((c) => c.code === "QA").jobs).toBe(1);
  });

  test("cash to chase: who holds cash and since when, and the oldest unpaid jobs", async () => {
    await threeCountries();
    const customer = await seedCustomer();
    const source = await seedSource();
    const never = await seedTechnician({ countryCode: "QA", email: "qa-never@test.local", firstName: "Never", lastName: "Settled" });
    const late = await seedTechnician({ countryCode: "QA", email: "qa-late@test.local", firstName: "Late", lastName: "Payer" });
    const recent = await seedTechnician({ countryCode: "QA", email: "qa-recent@test.local", firstName: "Recent", lastName: "Payer" });
    const egTech = await seedTechnician({ countryCode: "EG", email: "eg-cash@test.local", firstName: "Cairo", lastName: "Tech" });
    const ago = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    await TechnicianEarnings.collection.insertMany([
      { technician_id: never._id, countryCode: "QA", cash_balance: 100 },
      { technician_id: late._id, countryCode: "QA", cash_balance: 364 },
      { technician_id: recent._id, countryCode: "QA", cash_balance: 50 },
      { technician_id: egTech._id, countryCode: "EG", cash_balance: 5000 },
    ]);
    await TechnicianSettlement.collection.insertMany([
      { technician_id: late._id, countryCode: "QA", status: "closed", closed_at: ago(20) },
      { technician_id: recent._id, countryCode: "QA", status: "closed", closed_at: ago(2) },
    ]);
    const unpaidOld = await job("QA", { customer, source, price: 200, extra: { payment_status: "unpaid", completed_at: ago(45) } });
    const unpaidNew = await job("QA", { customer, source, price: 300, extra: { payment_status: "unpaid", completed_at: ago(3) } });
    await job("QA", { customer, source, price: 999 }); // paid: not chased

    const res = await get("/api/super/insights/cash-chase");
    expect(res.status).toBe(200);
    const qa = res.body.countries.find((c) => c.code === "QA");
    expect(qa.with_technicians).toMatchObject({ amount: 514, currency: "QAR" });
    expect(qa.technicians.map((t) => t.name)).toEqual(["Never Settled", "Late Payer", "Recent Payer"]);
    expect(qa.technicians[0]).toMatchObject({ last_settled: null, days_since: null, overdue: true });
    expect(qa.technicians[1]).toMatchObject({ days_since: 20, overdue: true, cash: { amount: 364, currency: "QAR", usd: 100 } });
    expect(qa.technicians[2]).toMatchObject({ days_since: 2, overdue: false });
    expect(qa.unpaid_jobs.map((j) => j.id)).toEqual([String(unpaidOld._id), String(unpaidNew._id)]);
    expect(qa.unpaid_jobs[0]).toMatchObject({ days: 45, amount: { amount: 200, currency: "QAR" } });
    const eg = res.body.countries.find((c) => c.code === "EG");
    expect(eg.technicians.map((t) => t.name)).toEqual(["Cairo Tech"]);
    expect(eg.technicians[0].cash).toMatchObject({ amount: 5000, currency: "EGP", usd: 100 });
  });

  test("launch checklist: what each country still needs, in order", async () => {
    await threeCountries({ egyptRate: null });
    await Country.updateOne({ code: "AE" }, { $set: { active: false, zones: [], supportPhone: "" } });
    registry.clearCountryCache();
    const first = await get("/api/super/insights/launch");
    expect(first.status).toBe(200);
    const of = (body, code) => body.countries.find((c) => c.code === code);
    const step = (country, key) => country.steps.find((s) => s.key === key);

    const ae = of(first.body, "AE");
    expect(ae.active).toBe(false);
    expect(step(ae, "zone").done).toBe(false);
    expect(step(ae, "usd_rate").done).toBe(true); // the dirham is pegged
    expect(step(ae, "gm").done).toBe(false);
    expect(step(ae, "open").done).toBe(false);
    expect(ae.next).toBe("A zone is published");
    expect(ae.total).toBe(9); // the monthly target is optional and not counted

    const eg = of(first.body, "EG");
    expect(step(eg, "zone").done).toBe(true);
    expect(step(eg, "usd_rate").done).toBe(false); // the pound floats: head office sets it
    // Qatar has no drawn zone and is covered by App Settings.
    expect(step(of(first.body, "QA"), "zone").done).toBe(true);

    // The Emirates gets what it needs.
    const customer = await seedCustomer();
    const source = await seedSource();
    const tech = await seedTechnician({ countryCode: "AE", email: "ae-launch@test.local" });
    await job("AE", { customer, source, technician: tech });
    await Admin.create({
      firstName: "Abu Dhabi",
      lastName: "GM",
      role: "Country GM",
      countryCode: "AE",
      email: "ae-gm@test.local",
      phone: "+971500000001",
      password: "x".repeat(20),
      isActive: true,
    });
    await FinanceUser.collection.insertOne({ countryCode: "AE", email: "ae-fin@test.local", name: "AE Finance", isActive: true });
    await Country.updateOne({ code: "AE" }, { $set: { supportPhone: "+971500000002" } });
    registry.clearCountryCache();
    clearInsightsCache();
    const second = of((await get("/api/super/insights/launch")).body, "AE");
    for (const key of ["gm", "admin", "finance", "support", "technicians", "first_job"]) {
      expect([key, step(second, key).done]).toEqual([key, true]);
    }
    expect(second.done).toBe(7);
    expect(second.next).toBe("A zone is published");
  });
});
