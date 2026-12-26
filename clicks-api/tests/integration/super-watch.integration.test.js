/**
 * Head office: the lists to keep an eye on, and the things it can do.
 */
const request = require("supertest");
const xlsx = require("../../clicks-admin-api/node_modules/xlsx");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const { seedCustomer, seedSource, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  Admin,
  Business,
  Country,
  CountryCost,
  HeadOfficeSetting,
  Job,
  PaymentAttempt,
  Refund,
  SOSRequest,
  SupportTicket,
  Technician,
  VehicleInsurance,
} = require("../../clicks-shared/models");
const OtpSendLog = require("../../clicks-shared/models/OtpSendLog");
const registry = require("../../clicks-shared/services/countryRegistry");
const { clearInsightsCache } = require("../../clicks-admin-api/src/controllers/superInsightsController");
const extras = require("../../clicks-admin-api/src/services/superExtras");

const SUPER_ID = "507f1f77bcf86cd799439011";
const SECOND_SUPER_ID = "507f1f77bcf86cd799439012";
const EG_ADMIN_ID = "507f1f77bcf86cd799439022";
const QA_ADMIN_ID = "507f1f77bcf86cd799439033";
const PIN = { QA: { lat: 25.2854, lng: 51.531 }, EG: { lat: 30.03, lng: 31.47 }, AE: { lat: 24.45, lng: 54.38 } };
const CURRENCY = { QA: "QAR", EG: "EGP", AE: "AED" };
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
const get = (path, headers = asSuper()) => request(app).get(path).set(headers);
const send = (method, path, body, headers = asSuper()) => request(app)[method](path).set(headers).send(body);
const thisMonth = () => new Date().toISOString().slice(0, 7);
const of = (body, code) => body.countries.find((c) => c.code === code);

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
  await Job.collection.updateOne({ _id: made._id }, { $set: { createdAt: at, updatedAt: extra.updatedAt || at } });
  return made;
}

describe("Only head office", () => {
  test("every new answer refuses a country's admin", async () => {
    const reads = ["insights/care", "insights/health", "insights/oddities", "insights/zones", "insights/workforce", "insights/dispatchers", "insights/business", "insights/win-back", "tasks", "notes", "countries/QA/stale-jobs"];
    for (const path of reads) {
      expect([path, (await get(`/api/super/${path}`, asEgypt())).status]).toEqual([path, 403]);
      expect([path, (await get(`/api/super/${path}`)).status]).toEqual([path, 200]);
    }
    for (const [method, path] of [["post", "tasks"], ["post", "notes"], ["post", "costs/repeat"], ["post", "countries/QA/stale-jobs/close"], ["post", `people/${QA_ADMIN_ID}/active`]]) {
      expect([path, (await send(method, `/api/super/${path}`, {}, asEgypt())).status]).toEqual([path, 403]);
    }
  });
});

describe("Complaints, low ratings and refunds as lists", () => {
  test("each under its own country, newest first", async () => {
    const customer = await seedCustomer({ first_name: "Mariam", last_name: "Hassan" });
    const source = await seedSource();
    const tech = await seedTechnician({ countryCode: "QA", email: "qa-care@test.local", firstName: "Omar", lastName: "Saleh" });
    const bad = await job("QA", { customer, source, technician: tech, extra: { rating: 1, rating_description: "Came very late" } });
    await job("QA", { customer, source, extra: { rating: 5 } });
    await SupportTicket.collection.insertOne({ countryCode: "QA", customer_id: customer._id, job_id: bad._id, issue_type: "Late arrival", description: "Waited two hours", status: "open", created_at: new Date() });
    await SupportTicket.collection.insertOne({ countryCode: "EG", customer_id: customer._id, issue_type: "Price", description: "Too high", status: "resolved", created_at: new Date() });
    await Refund.collection.insertOne({ countryCode: "QA", kind: "job", job_id: bad._id, amount: 50, currency: "QAR", reason: "Late", status: "succeeded", createdAt: new Date(), updatedAt: new Date() });

    const res = await get("/api/super/insights/care");
    const qa = of(res.body, "QA");
    expect(qa.complaints.map((c) => [c.about, c.who, c.open, c.job])).toEqual([["Late arrival", "Mariam Hassan", true, bad.job_reference || String(bad._id).slice(-8).toUpperCase()]]);
    expect(qa.complaints_open).toBe(1);
    expect(qa.low_ratings.map((r) => [r.rating, r.text, r.technician])).toEqual([[1, "Came very late", "Omar Saleh"]]);
    expect(qa.refunds).toHaveLength(1);
    expect(qa.refunded).toMatchObject({ amount: 50, currency: "QAR" });
    const eg = of(res.body, "EG");
    expect(eg.complaints.map((c) => [c.about, c.open])).toEqual([["Price", false]]);
    expect(eg.low_ratings).toEqual([]);
  });
});

describe("System health", () => {
  test("sign-in codes by calling code, card payments and what could not be delivered", async () => {
    const now = new Date();
    await OtpSendLog.collection.insertMany([
      { phone: "+97455500001", purpose: "login", created_at: now },
      { phone: "+97455500002", purpose: "login", created_at: now },
      { phone: "+97455500002", purpose: "login", created_at: now },
      { phone: "+97455500002", purpose: "login", created_at: now },
      { phone: "+201000000001", purpose: "login", created_at: now },
    ]);
    const attempt = (status) => ({ countryCode: "QA", kind: "job", provider: "skipcash", provider_payment_id: `p-${status}-${Math.random()}`, amount: 100, currency: "QAR", status, createdAt: now, updatedAt: now });
    await PaymentAttempt.collection.insertMany([attempt("paid"), attempt("paid"), attempt("paid"), attempt("failed")]);
    const res = await get("/api/super/insights/health");
    expect(res.status).toBe(200);
    const qa = of(res.body, "QA");
    expect(qa.sign_in_codes).toMatchObject({ calling_code: "+974", phones: 2, sends: 4, asked_again: 1, asked_again_share: 50 });
    expect(qa.card_payments).toMatchObject({ attempts: 4, paid: 3, failed: 1, paid_share: 75 });
    expect(of(res.body, "EG").sign_in_codes).toMatchObject({ calling_code: "+20", phones: 1, sends: 1, asked_again: 0 });
    expect(of(res.body, "EG").card_payments).toMatchObject({ adapter: "cash_only", attempts: 0 });
    expect(res.body.server).toMatchObject({ mail_ready: false, messages_failed: 0 });
  });
});

describe("Price limits and odd patterns", () => {
  test("a job outside the limit, far from the usual, finished too fast, and a technician who cancels", async () => {
    expect((await send("patch", "/api/countries/QA", { priceLimits: [{ service: "Flat Tire", min: 300, max: 100 }] })).status).toBe(400);
    const saved = await send("patch", "/api/countries/QA", { priceLimits: [{ service: "Flat Tire", min: 100, max: 500 }, { service: "Nothing", min: "", max: "" }] });
    expect(saved.status).toBe(200);
    expect(saved.body.country.priceLimits).toEqual([{ service: "Flat Tire", min: 100, max: 500 }]);
    registry.clearCountryCache();

    const customer = await seedCustomer();
    const source = await seedSource();
    const tech = await seedTechnician({ countryCode: "QA", email: "qa-odd@test.local", firstName: "Quick", lastName: "Hand" });
    await job("QA", { customer, source, technician: tech, price: 200 });
    const cheap = await job("QA", { customer, source, technician: tech, price: 40 });
    const dear = await job("QA", { customer, source, price: 900 });
    const at = new Date(Date.now() - 2 * 3600 * 1000);
    const quick = await job("QA", { customer, source, technician: tech, price: 200, at, extra: { started_at: new Date(at.getTime() + 600000), completed_at: new Date(at.getTime() + 660000) } });
    // Egypt has no limits: six ordinary jobs set the usual price, one is far below it.
    for (let i = 0; i < 6; i += 1) await job("EG", { customer, source, price: 5000 });
    const egCheap = await job("EG", { customer, source, price: 500 });
    for (let i = 0; i < 4; i += 1) await job("QA", { customer, source, technician: tech, price: 200, extra: { job_status: i < 3 ? "cancelled" : "completed", cancelled_by: i < 3 ? "technician" : undefined } });

    const res = await get("/api/super/insights/oddities");
    const qa = of(res.body, "QA");
    expect(qa.limits_set).toBe(1);
    const why = Object.fromEntries(qa.priced.map((p) => [p.id, p.kind]));
    expect(why[String(cheap._id)]).toBe("below_limit");
    expect(why[String(dear._id)]).toBe("above_limit");
    expect(qa.priced_total).toBe(2);
    expect(qa.priced.find((p) => p.id === String(cheap._id))).toMatchObject({ price: { amount: 40 }, limit: { amount: 100 }, technician: "Quick Hand" });
    expect(qa.fast.map((f) => [f.id, f.seconds])).toEqual([[String(quick._id), 60]]);
    expect(qa.cancellers).toEqual([{ id: String(tech._id), name: "Quick Hand", given: 7, cancelled: 3, share: 42.9 }]);
    const eg = of(res.body, "EG");
    expect(eg.priced.map((p) => [p.id, p.kind])).toEqual([[String(egCheap._id), "far_below_usual"]]);
    expect(res.body.fast_minutes).toBe(3);
  });
});

describe("Zones, hiring, skills, papers and dispatchers", () => {
  test("each published zone has its own numbers", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    await job("EG", { customer, source, price: 5000 });
    await job("EG", { customer, source, price: 3000, extra: { job_status: "cancelled", payment_status: "unpaid" } });
    // Far outside New Cairo.
    await job("EG", { customer, source, price: 1000, extra: { locationCoordinates: { type: "Point", coordinates: [29.9, 31.2] } } });
    const eg = of((await get("/api/super/insights/zones")).body, "EG");
    expect(eg.zones).toHaveLength(1);
    // Assigned 5 minutes after it was made, arrived at 25: 20 minutes to arrive.
    expect(eg.zones[0]).toMatchObject({ name: "New Cairo", jobs: 2, completed: 1, cancel_rate: 50, minutes_to_arrive: 20 });
    expect(eg.zones[0].revenue).toMatchObject({ amount: 5000, usd: 100 });
    expect(eg.jobs).toBe(3);
    expect(eg.outside_or_unplaced).toBe(1);
  });

  test("hiring, skills against demand and papers about to expire", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    await seedTechnician({ countryCode: "QA", email: "a@t.local", firstName: "Able", lastName: "One", expertise: ["Flat Tire"], drivingLicenseExpiration: new Date(Date.now() + 10 * DAY), workPermitExpiration: new Date(Date.now() + 200 * DAY) });
    await seedTechnician({ countryCode: "QA", email: "b@t.local", firstName: "Late", lastName: "Paper", expertise: ["Flat Tire"], workPermitExpiration: new Date(Date.now() - 3 * DAY) });
    const waiting = await seedTechnician({ countryCode: "QA", email: "c@t.local", firstName: "New", lastName: "Comer", applicationStatus: "Pending" });
    await Technician.collection.updateOne({ _id: waiting._id }, { $set: { createdAt: new Date(Date.now() - 9 * DAY) } });
    await VehicleInsurance.collection.insertOne({ countryCode: "QA", plateNumber: "12345", startDate: new Date(Date.now() - 300 * DAY), endDate: new Date(Date.now() + 5 * DAY) });
    await job("QA", { customer, source });
    await job("QA", { customer, source, extra: { jobType: "Battery Replacement" } });

    const qa = of((await get("/api/super/insights/workforce")).body, "QA");
    expect(qa.hiring).toMatchObject({ waiting: 1, approved: 2, active: 2 });
    expect(qa.hiring.oldest[0]).toMatchObject({ name: "New Comer", days: 9 });
    // A service customers asked for that nobody is trained in comes first.
    expect(qa.cover[0]).toMatchObject({ service: "Battery Replacement", technicians: 0, jobs: 1, nobody: true });
    expect(qa.cover.find((c) => c.service === "Flat Tire")).toMatchObject({ technicians: 2, jobs: 1, jobs_per_technician: 0.5, nobody: false });
    expect(qa.expiring.map((e) => [e.who, e.what, e.expired])).toEqual([
      ["Late Paper", "Work permit", true],
      ["Vehicle 12345", "Insurance", false],
      ["Able One", "Driving licence", false],
    ]);
  });

  test("how fast each dispatcher takes an SOS", async () => {
    const customer = await seedCustomer();
    const at = new Date(Date.now() - 3600 * 1000);
    const sos = (minutes) => ({ countryCode: "QA", customer_id: customer._id, status: "accepted", location: { type: "Point", coordinates: [51.5, 25.3] }, claimed_by: new mongoose.Types.ObjectId(QA_ADMIN_ID), claimed_at: new Date(at.getTime() + minutes * 60000), createdAt: at, updatedAt: at });
    await SOSRequest.collection.insertMany([sos(2), sos(4)]);
    const qa = of((await get("/api/super/insights/dispatchers")).body, "QA");
    expect(qa).toMatchObject({ sos_taken: 2, minutes_to_take: 3 });
    expect(qa.people).toEqual([{ id: QA_ADMIN_ID, name: "Doha Dispatcher", role: "Job Dispatcher", taken: 2, minutes_to_take: 3, slowest_minutes: 4 }]);
  });
});

describe("Business accounts and customers going quiet", () => {
  test("what each business brought and what it owes; customers who stopped coming", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    const business = await Business.create({ countryCode: "QA", name: "Gulf Rent a Car", email: "g@b.test", phone: "+97444400000", isActive: true }).catch(async () => {
      const id = new mongoose.Types.ObjectId();
      await Business.collection.insertOne({ _id: id, countryCode: "QA", name: "Gulf Rent a Car", isActive: true, createdAt: new Date() });
      return { _id: id };
    });
    await job("QA", { customer, source, price: 364, extra: { business_id: business._id } });
    await job("QA", { customer, source, price: 728, at: new Date(Date.now() - 40 * DAY), extra: { business_id: business._id, payment_status: "unpaid", completed_at: new Date(Date.now() - 40 * DAY) } });
    const res = await get("/api/super/insights/business");
    const qa = of(res.body, "QA");
    expect(qa.accounts).toHaveLength(1);
    expect(qa.accounts[0]).toMatchObject({ name: "Gulf Rent a Car", jobs: 1, unpaid_jobs: 1, oldest_unpaid_days: 40 });
    expect(qa.accounts[0].owes).toMatchObject({ amount: 728, usd: 200 });
    expect(res.body.total).toMatchObject({ owed_usd: 200, revenue_usd: 100 });

    // Two jobs long ago and nothing since: on the win-back list. One recent job: not.
    const quiet = { clientMobileNumber: "+97455511111", clientName: "Old Friend" };
    await job("QA", { customer, source, price: 300, at: new Date(Date.now() - 200 * DAY), extra: quiet });
    await job("QA", { customer, source, price: 500, at: new Date(Date.now() - 150 * DAY), extra: quiet });
    const back = of((await get("/api/super/insights/win-back")).body, "QA");
    expect(back.quiet_days).toBe(60);
    expect(back.list.map((c) => [c.name, c.jobs, c.spent.amount, c.days])).toEqual([["Old Friend", 2, 800, 150]]);
    expect(back.people).toBe(1);
  });
});

describe("Financials: last year, the head-office fee and tax", () => {
  test("the same month a year ago, what a country owes head office, and the tax inside revenue", async () => {
    const set = await send("patch", "/api/countries/EG", { headOfficeFeePercent: 10, tax: { name: "VAT", ratePercent: 14, registrationNumber: "123-456" } });
    expect(set.status).toBe(200);
    expect(set.body.country).toMatchObject({ headOfficeFeePercent: 10, tax: { name: "VAT", ratePercent: 14, registrationNumber: "123-456" } });
    expect((await send("patch", "/api/countries/EG", { tax: { ratePercent: 90 } })).status).toBe(400);
    registry.clearCountryCache();
    clearInsightsCache();
    const customer = await seedCustomer();
    const source = await seedSource();
    await job("EG", { customer, source, price: 5700 });
    const yearAgo = new Date();
    yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1);
    yearAgo.setUTCDate(10);
    await job("EG", { customer, source, price: 2850, at: yearAgo, extra: { completed_at: yearAgo, paid_at: yearAgo } });

    const res = await get(`/api/super/insights/financials?month=${thisMonth()}`);
    const eg = of(res.body, "EG");
    expect(eg.head_office_fee).toMatchObject({ percent: 10, due: { amount: 570, currency: "EGP", usd: 11.4 } });
    expect(eg.tax).toMatchObject({ name: "VAT", percent: 14, registration_number: "123-456" });
    expect(eg.tax.within_revenue.amount).toBe(700);
    expect(eg.tax.revenue_before_tax.amount).toBe(5000);
    expect(eg.year_ago.revenue.amount).toBe(2850);
    expect(eg.year_ago.revenue_change).toBe(100);
    expect(of(res.body, "QA").tax).toBeNull();
    expect(of(res.body, "QA").head_office_fee).toBeNull();

    const pack = await get(`/api/super/insights/board-pack.xlsx?month=${thisMonth()}`).buffer().parse((r, cb) => {
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    const book = xlsx.read(pack.body, { type: "buffer" });
    expect(book.SheetNames).toEqual(["Summary", "Profit and loss", "Cash and unpaid", "Targets", "Operations", "Customers", "Budget", "Running costs", "Prices", "Marketing"]);
    const budget = xlsx.utils.sheet_to_json(book.Sheets.Budget, { header: 1 });
    expect(budget.find((r) => r[0] === "Egypt").slice(1, 4)).toEqual([10, 570, 11.4]);
  });
});

describe("Things head office can do", () => {
  test("switch an account off (never your own, never the last Super Admin) and on again", async () => {
    expect((await send("post", `/api/super/people/${SUPER_ID}/active`, { on: false })).status).toBe(400);
    const off = await send("post", `/api/super/people/${QA_ADMIN_ID}/active`, { on: false });
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ name: "Doha Dispatcher", active: false });
    const row = await Admin.findById(QA_ADMIN_ID).lean();
    expect(row.isActive).toBe(false);
    expect(row.authTokenVersion).toBe(1);
    expect((await send("post", `/api/super/people/${QA_ADMIN_ID}/active`, { on: true })).body.active).toBe(true);
    // A second Super Admin may switch the first off; the last one standing may not be switched off.
    await Admin.create({ _id: SECOND_SUPER_ID, firstName: "Second", lastName: "Chief", role: "Super Admin", countryCode: "QA", email: "chief@test.local", phone: "+97466600002", password: "x".repeat(20), isActive: true });
    const second = bearer(adminToken("Super Admin", SECOND_SUPER_ID));
    expect((await send("post", `/api/super/people/${SUPER_ID}/active`, { on: false }, second)).status).toBe(200);
    expect((await send("post", `/api/super/people/${SECOND_SUPER_ID}/active`, { on: false }, second)).status).toBe(400);
  });

  test("repeat last month's running costs, into an empty month only", async () => {
    const [y, m] = thisMonth().split("-").map(Number);
    const last = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    await CountryCost.collection.insertMany([
      { countryCode: "QA", month: last, category: "rent", amount: 9000, note: "Yard", createdAt: new Date() },
      { countryCode: "QA", month: last, category: "salaries", amount: 30000, note: "", createdAt: new Date() },
      { countryCode: "EG", month: last, category: "rent", amount: 50000, note: "", createdAt: new Date() },
      { countryCode: "EG", month: thisMonth(), category: "fuel", amount: 100, note: "", createdAt: new Date() },
    ]);
    const res = await send("post", "/api/super/costs/repeat", { month: thisMonth() });
    expect(res.status).toBe(200);
    expect(res.body.copied).toBe(2);
    expect(res.body.countries.find((c) => c.code === "QA")).toMatchObject({ copied: 2 });
    expect(res.body.countries.find((c) => c.code === "EG")).toMatchObject({ skipped: "has costs already" });
    expect(res.body.countries.find((c) => c.code === "AE")).toMatchObject({ skipped: "nothing last month" });
    const now = await CountryCost.collection.find({ month: thisMonth(), countryCode: "QA" }).toArray();
    expect(now.map((r) => [r.category, r.amount, r.note, r.created_by_name]).sort()).toEqual([["rent", 9000, "Yard", "Head Office"], ["salaries", 30000, "", "Head Office"]]);
    // A second press copies nothing.
    expect((await send("post", "/api/super/costs/repeat", { month: thisMonth() })).body.copied).toBe(0);
  });

  test("close jobs left under way: quietly, never a paid one, never one somebody just touched", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    const old = (days, extra = {}) => job("QA", { customer, source, extra: { job_status: "en_route", payment_status: "unpaid", updatedAt: new Date(Date.now() - days * DAY), ...extra } });
    const stale = await old(40);
    const stalePaid = await old(40, { payment_status: "paid" });
    const fresh = await old(2);
    const egypt = await job("EG", { customer, source, extra: { job_status: "assigned", payment_status: "unpaid", updatedAt: new Date(Date.now() - 40 * DAY) } });

    const count = await get("/api/super/countries/QA/stale-jobs?days=30");
    expect(count.body).toMatchObject({ days: 30, to_close: 1, paid_left: 1 });
    expect((await send("post", "/api/super/countries/QA/stale-jobs/close", { days: 3, expect: 1 })).status).toBe(400);
    // The number on the screen no longer matches: nothing happens.
    expect((await send("post", "/api/super/countries/QA/stale-jobs/close", { days: 30, expect: 5 })).status).toBe(409);
    expect((await Job.findById(stale._id).lean()).job_status).toBe("en_route");

    const done = await send("post", "/api/super/countries/QA/stale-jobs/close", { days: 30, expect: 1 });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ closed: 1, days: 30 });
    const closed = await Job.findById(stale._id).lean();
    expect(closed).toMatchObject({ job_status: "cancelled", cancelled_by: "admin" });
    expect(closed.cancellation_reason).toMatch(/Closed by head office/);
    expect((await Job.findById(stalePaid._id).lean()).job_status).toBe("en_route");
    expect((await Job.findById(fresh._id).lean()).job_status).toBe("en_route");
    // Egypt's job is Egypt's: closing Qatar's never touches it.
    expect((await Job.findById(egypt._id).lean()).job_status).toBe("assigned");
  });

  test("tasks: handed to someone, followed until done", async () => {
    expect((await send("post", "/api/super/tasks", { title: "x" })).status).toBe(400);
    const made = await send("post", "/api/super/tasks", { title: "Chase the 213 unpaid jobs", country: "qa", owner_id: QA_ADMIN_ID, due: "2020-01-01", kind: "unpaid" });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ country: "QA", owner: "Doha Dispatcher", by: "Head Office", done: false, late: true });
    await send("post", "/api/super/tasks", { title: "Name a GM for Egypt", country: "EG" });
    const list = await get("/api/super/tasks");
    expect(list.body.counts).toEqual({ open: 2, late: 1 });
    const done = await send("patch", `/api/super/tasks/${made.body.id}`, { done: true });
    expect(done.body).toMatchObject({ done: true, done_by: "Head Office", late: false });
    expect((await get("/api/super/tasks?open=1")).body.tasks.map((t) => t.title)).toEqual(["Name a GM for Egypt"]);
    expect((await send("delete", `/api/super/tasks/${made.body.id}`)).status).toBe(200);
    expect((await send("delete", `/api/super/tasks/${made.body.id}`)).status).toBe(404);
  });

  test("notes on the charts", async () => {
    expect((await send("post", "/api/super/notes", { text: "Price change" })).status).toBe(400);
    const made = await send("post", "/api/super/notes", { day: "2026-11-20", text: "Battery price raised", country: "QA" });
    expect(made.status).toBe(200);
    await send("post", "/api/super/notes", { day: "2026-10-01", text: "Older" });
    const inRange = await get("/api/super/notes?from=2026-11-01&to=2026-11-30");
    expect(inRange.body.notes.map((n) => [n.day, n.text, n.country, n.by])).toEqual([["2026-11-20", "Battery price raised", "QA", "Head Office"]]);
    expect((await send("delete", `/api/super/notes/${made.body.id}`)).status).toBe(200);
  });
});

describe("Urgent alerts by email", () => {
  test("an urgent alert goes once a day to the people who get the summary", async () => {
    const customer = await seedCustomer();
    await SOSRequest.collection.insertOne({ countryCode: "QA", customer_id: customer._id, status: "pending", location: { type: "Point", coordinates: [51.5, 25.3] }, createdAt: new Date(Date.now() - 20 * 60000), updatedAt: new Date() });
    const sent = [];
    const fake = async (to, mail) => {
      sent.push({ to, subject: mail.subject });
      return { sent: to.length };
    };
    // Nobody set to receive anything yet.
    expect((await extras.sendUrgentIfNew(new Date(), fake)).sent).toBe(0);
    await send("put", "/api/super/settings/digest", { enabled: true, to: "owner@sanad.test" });
    const first = await extras.sendUrgentIfNew(new Date(), fake);
    expect(first.alerts).toContain("sos_waiting");
    expect(sent[0].to).toEqual(["owner@sanad.test"]);
    expect(sent[0].subject).toMatch(/urgent/i);
    // Still waiting five minutes later: not sent again today.
    expect((await extras.sendUrgentIfNew(new Date(), fake)).sent).toBe(0);
    expect(sent).toHaveLength(1);
    const row = await HeadOfficeSetting.findOne({ key: "group" }).lean();
    expect(row.digest.urgentSent.some((k) => k.endsWith("|QA|sos_waiting"))).toBe(true);
  });
});

describe("What the audit of 27 Nov 2026 found, kept right", () => {
  test("a chart's days add up to the total beside it, even when a job is finished on a later day", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    // Made three days ago, finished yesterday.
    const made = new Date(Date.now() - 3 * DAY);
    await job("QA", { customer, source, price: 364, at: made, extra: { completed_at: new Date(Date.now() - DAY), paid_at: new Date(Date.now() - DAY) } });
    await job("QA", { customer, source, price: 100 });
    const qa = of((await get("/api/super/insights/overview")).body, "QA");
    const days = qa.series.reduce((n, d) => n + d.revenue, 0);
    expect(qa.revenue.amount).toBe(464);
    expect(Math.round(days * 100) / 100).toBe(464);
    expect(qa.series.reduce((n, d) => n + d.jobs, 0)).toBe(qa.jobs);
  });

  test("'where jobs are lost' only narrows: paid means completed and paid", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    await job("QA", { customer, source });
    // Paid in advance, then cancelled: not a completed, paid job.
    await job("QA", { customer, source, extra: { job_status: "cancelled", payment_status: "paid" } });
    const qa = of((await get("/api/super/insights/operations")).body, "QA");
    const stages = Object.fromEntries(qa.funnel.stages.map((s) => [s.key, s.value]));
    expect(stages).toMatchObject({ jobs: 2, completed: 1, paid: 1 });
    const values = qa.funnel.stages.map((s) => s.value);
    expect(values.every((n, i) => i === 0 || n <= values[i - 1])).toBe(true);
  });

  test("time to assign and to arrive: one rule on every page, bookings for later left out", async () => {
    const customer = await seedCustomer();
    const source = await seedSource();
    const tech = await seedTechnician({ countryCode: "QA", email: "qa-rule@test.local" });
    const at = new Date(Date.now() - 2 * 3600 * 1000);
    const timed = (assign, arrive) => ({ assigned_at: new Date(at.getTime() + assign * 60000), arrived_at: new Date(at.getTime() + arrive * 60000) });
    // Waited 10 minutes for a technician, who took 20 to arrive.
    await job("QA", { customer, source, technician: tech, at, extra: timed(10, 30) });
    // Made with its technician already chosen: no wait; 40 minutes to arrive.
    await job("QA", { customer, source, technician: tech, at, extra: timed(0, 40) });
    // A booking for next week: assigned and reached days later. Not a wait.
    await job("QA", { customer, source, technician: tech, at, extra: timed(3 * 24 * 60, 3 * 24 * 60 + 15) });
    // And one whose technician was assigned in time but arrived a day late.
    await job("QA", { customer, source, technician: tech, at, extra: timed(20, 24 * 60) });

    const overview = of((await get("/api/super/insights/overview")).body, "QA");
    // Assign: 10, 0 and 20 minutes. A job made with its technician already
    // chosen waited 0 minutes and counts (21 Dec 2026); the booking does not.
    expect(overview.minutes_to_assign).toBe(10);
    // Arrive: 20, 40 and 15 minutes after being assigned (the day-late one is left out).
    expect(overview.minutes_to_arrive).toBe(25);
    const league = (await get("/api/super/insights/league")).body.rows[0];
    expect(league.minutes_to_arrive).toBe(25);
    const cover = of((await get("/api/super/insights/shift-cover")).body, "QA");
    expect(cover.overall_minutes).toBe(10);
    expect(cover.overall_arrive_minutes).toBe(25);
    expect(cover.timed_jobs).toBe(3);
    expect(cover.arrived_jobs).toBe(3);
  });
});
