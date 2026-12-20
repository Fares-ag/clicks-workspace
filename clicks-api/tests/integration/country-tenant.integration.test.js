/**
 * Country tenants (docs/plans/country-tenants-implementation.md).
 *
 * Phase 1: Qatar becomes a row. Every new record is stamped with its market,
 * the public config says which market the app is in, and nothing a Qatar
 * customer can do changes.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const {
  seedCustomer,
  seedAdmin,
  seedSource,
  seedOtpRecord,
  seedCompletedJob,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const {
  Country,
  Customer,
  Job,
  Lead,
  SOSRequest,
  ServiceRequest,
  SubscriptionPlan,
} = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");
const {
  assertInServiceArea,
  countryFromPoint,
  ensureServiceAreasSnapshot,
  isInAnyServiceAreaSync,
  resetServiceAreasSnapshotForTests,
} = require("../../clicks-shared/utils/serviceAreas");
const { normalizePhoneForCountry } = require("../../clicks-shared/utils/phone");
const { startOfBusinessDay } = require("../../clicks-shared/utils/businessClock");
const { startOfQatarDay } = require("../../clicks-shared/utils/qatarCalendar");
const { backfillCountryQa } = require("../../scripts/backfill-country-qa");

const DOHA = { lat: JOB_LAT, lng: JOB_LNG };
const NEW_CAIRO = { lat: 30.03, lng: 31.47 };
const ADMIN_ID = "507f1f77bcf86cd799439011";

const EGYPT_ROW = {
  code: "EG",
  active: false,
  brandName: "Sanad RSA",
  legalName: "Sanad RSA",
  names: { en: "Egypt", ar: "مصر" },
  timezone: "Africa/Cairo",
  callingCode: "+20",
  nationalLength: { min: 10, max: 10 },
  currency: "EGP",
  mapCenter: { lat: 30.03, lng: 31.47 },
  paymentAdapter: "cash_only",
};

let adminApp;
let techApp;
let server;
let baseUrl;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
  await SOSRequest.init();
  await ServiceRequest.init();
  await Country.init();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  const stack = await require("../../clicks-customer-tech-api/src/createApp").createTechAppWithSocket();
  techApp = stack.app;
  server = stack.server;
  ({ baseUrl } = await listenServer(server));
});

afterAll(async () => {
  disconnectAll(openSockets);
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  clearOpsSettingsCache();
  resetServiceAreasSnapshotForTests();
  registry.clearCountryCache();
  await seedAdmin();
});

const superAdmin = () => bearer(adminToken("Super Admin", ADMIN_ID));
const publicConfig = async (query = "") =>
  (await request(techApp).get(`/api/config/public${query}`)).body;
const book = (customer, { lat, lng }) =>
  request(techApp)
    .post("/api/service-requests")
    .set(bearer(customerToken(customer._id)))
    .send({
      service_type: "Battery Change",
      timing: "immediate",
      latitude: lat,
      longitude: lng,
      skip_vehicle: true,
    });

async function createSos(customer, { lat, lng }) {
  const socket = await connectSocket({
    baseUrl,
    namespace: "/customer",
    token: customerToken(customer._id),
  });
  openSockets.push(socket);
  socket.emit("register");
  await new Promise((r) => setTimeout(r, 50));
  const outcome = Promise.race([
    waitForEvent(socket, "sosCreated", 8000).then((p) => ({ ok: true, payload: p })),
    waitForEvent(socket, "error", 8000).then((p) => ({ ok: false, payload: p })),
  ]);
  socket.emit("createSOS", { latitude: lat, longitude: lng, skip_vehicle: true });
  const result = await outcome;
  socket.disconnect();
  return result;
}

describe("Phase 1: the Qatar row", () => {
  test("the seed makes Qatar once and never overwrites what is there", async () => {
    const flags = {
      publicSos: true,
      publicSignup: true,
      customerMembership: true,
      jobCardPay: true,
      membershipCard: true,
      membershipAutoRenew: false,
      savedCards: true,
    };
    const first = await registry.seedQatarCountry({ flags });
    expect(first).toMatchObject({
      code: "QA",
      active: true,
      brandName: "Sanad RSA",
      legalName: "Sanad RSA",
      timezone: "Asia/Qatar",
      callingCode: "+974",
      nationalLength: { min: 8, max: 8 },
      currency: "QAR",
      paymentAdapter: "skipcash",
      flagsFromServer: true,
      flags,
    });

    // An admin edits the row; a later boot with other switches leaves it alone.
    await Country.updateOne(
      { code: "QA" },
      { $set: { "flags.savedCards": false, supportPhone: "+97444440000" } }
    );
    const second = await registry.seedQatarCountry({
      flags: { ...flags, savedCards: true, membershipAutoRenew: true },
    });
    expect(second.flags).toEqual({ ...flags, savedCards: false });
    expect(second.supportPhone).toBe("+97444440000");
    expect(await Country.countDocuments({})).toBe(1);
  });

  test("the admin server may make the row first; the customer server then records the switches once", async () => {
    const byAdmin = await registry.seedQatarCountry();
    expect(byAdmin.code).toBe("QA");
    expect(byAdmin.flags).toBeUndefined();

    const flags = registry.countryFlagsFromLaunchFlags({ publicSos: true, skipcash: true });
    const byCustomerServer = await registry.seedQatarCountry({ flags });
    expect(byCustomerServer.flags).toMatchObject({ publicSos: true, jobCardPay: true, savedCards: false });

    const again = await registry.seedQatarCountry({
      flags: registry.countryFlagsFromLaunchFlags({ publicSos: false }),
    });
    expect(again.flags).toMatchObject({ publicSos: true, jobCardPay: true });
  });

  test("two servers starting together make one Qatar row, with or without the unique index", async () => {
    // Production does not build indexes at start-up: take the index away.
    await Country.collection.dropIndexes();
    const flags = registry.countryFlagsFromLaunchFlags({ publicSos: true });
    await Promise.all([
      registry.seedQatarCountry(),
      registry.seedQatarCountry({ flags }),
      registry.seedQatarCountry(),
      registry.seedQatarCountry({ flags }),
    ]);
    const rows = await Country.find({ code: "QA" }).lean();
    expect(rows).toHaveLength(1);
    expect(String(rows[0]._id)).toBe(String(registry.countryId("QA")));
    // The same code always gives the same id; another code, another id.
    expect(String(registry.countryId("qa"))).toBe(String(registry.countryId("QA")));
    expect(String(registry.countryId("EG"))).not.toBe(String(registry.countryId("QA")));
    await Country.syncIndexes();
  });

  test("Qatar answers even before its row exists", async () => {
    expect(await Country.countDocuments({})).toBe(0);
    const qatar = await registry.getCountry("QA");
    expect(qatar).toMatchObject({ code: "QA", currency: "QAR", active: true });
    expect(await registry.getCountry("EG")).toBeNull();
    expect((await registry.listActiveCountries()).map((c) => c.code)).toEqual(["QA"]);
  });

  test("a market's switches: Qatar follows the server, a cash market never gets cards", () => {
    const launch = {
      publicSos: true,
      publicSignup: true,
      customerMembership: true,
      skipcash: true,
      membershipCard: true,
      membershipAutoRenew: true,
      savedCards: true,
    };
    expect(registry.marketFlags(registry.QATAR_COUNTRY, launch)).toEqual({
      publicSos: true,
      publicSignup: true,
      customerMembership: true,
      jobCardPay: true,
      membershipCard: true,
      membershipAutoRenew: true,
      savedCards: true,
    });
    const egypt = {
      ...EGYPT_ROW,
      // Even with every stored switch on, a cash-only market has no cards.
      flags: Object.fromEntries(registry.FLAG_KEYS.map((k) => [k, true])),
    };
    expect(registry.marketFlags(egypt, launch)).toEqual({
      publicSos: true,
      publicSignup: true,
      customerMembership: true,
      jobCardPay: false,
      membershipCard: false,
      membershipAutoRenew: false,
      savedCards: false,
    });
    // The server-wide switch still wins.
    expect(registry.marketFlags(egypt, { ...launch, publicSos: false }).publicSos).toBe(false);
  });
});

describe("Phase 1: new records carry their market", () => {
  test("a job made by dispatch is stamped QA, QAR and the legal name", async () => {
    const source = await seedSource();
    const res = await request(adminApp)
      .post("/api/jobs")
      .set(superAdmin())
      .send({
        clientName: "Ahmed",
        clientMobileNumber: "+97455512345",
        issue: "Flat tyre",
        location: `${DOHA.lat}, ${DOHA.lng}`,
        dateTime: new Date().toISOString(),
        jobType: "Flat tire",
        source: String(source._id),
      });
    expect(res.status).toBe(201);
    const job = await Job.findOne({}).lean();
    expect(job).toMatchObject({ countryCode: "QA", currency: "QAR", legalName: "Sanad RSA" });
  });

  test("a sign-up, a booking, its lead and an SOS are stamped QA", async () => {
    const phone = "+97455511122";
    await seedOtpRecord({ phone, otp: "123456", purpose: "registration", verified: true });
    const reg = await request(techApp).post("/api/customers/register").send({
      phone_number: phone,
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@test.local",
      password: "password123",
      otp: "123456",
    });
    expect(reg.status).toBe(201);
    const customer = await Customer.findOne({ phone_number: phone });
    expect(customer.countryCode).toBe("QA");

    const booked = await book(customer, DOHA);
    expect(booked.status).toBe(201);
    const sr = await ServiceRequest.findOne({ customer_id: customer._id }).lean();
    expect(sr.countryCode).toBe("QA");
    const lead = await Lead.findOne({ service_request_id: sr._id }).lean();
    if (lead) expect(lead.countryCode).toBe("QA");

    const other = await seedCustomer();
    const sos = await createSos(other, DOHA);
    expect(sos.ok).toBe(true);
    const sosDoc = await SOSRequest.findOne({ customer_id: other._id }).lean();
    expect(sosDoc.countryCode).toBe("QA");
  });

  test("a plan made in the admin is stamped QA", async () => {
    const res = await request(adminApp)
      .post("/api/subscription-plans")
      .set(superAdmin())
      .send({
        code: "country-test",
        name_en: "Country test",
        category: "wash",
        intervals: [{ interval: "month", priceQar: 100, durationMonths: 1, included: [] }],
      });
    expect([200, 201]).toContain(res.status);
    const plan = await SubscriptionPlan.findOne({ code: "country-test" }).lean();
    expect(plan.countryCode).toBe("QA");
  });

  test("rows from before markets existed are read as Qatar's", async () => {
    const job = await seedCompletedJob();
    await Job.collection.updateOne({ _id: job._id }, { $unset: { countryCode: "" } });
    const raw = await Job.collection.findOne({ _id: job._id });
    expect(raw.countryCode).toBeUndefined();
    expect(registry.countryCodeOf(raw)).toBe("QA");
    expect(await Job.countDocuments(registry.countryMatch("QA"))).toBe(1);
    expect(await Job.countDocuments(registry.countryMatch("EG"))).toBe(0);
    // The filter has no $or, so it merges into one that has.
    expect(
      await Job.countDocuments({
        $or: [{ job_status: "completed" }, { job_status: "cancelled" }],
        ...registry.qaOrLegacyFilter(),
      })
    ).toBe(1);
  });
});

describe("Phase 1: coverage, clock and phone take a market", () => {
  test("New Cairo is outside Qatar's service areas", async () => {
    await expect(assertInServiceArea(NEW_CAIRO.lat, NEW_CAIRO.lng, "services", "QA")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    await expect(countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "sos")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    const inDoha = await countryFromPoint(DOHA.lat, DOHA.lng, "sos");
    expect(inDoha.country.code).toBe("QA");
    expect(inDoha.area.id).toBe("qa");

    const customer = await seedCustomer();
    const res = await book(customer, NEW_CAIRO);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("OUTSIDE_COVERAGE");
  });

  test("the business day in Qatar is the Qatar day", () => {
    // 22:30 UTC is 01:30 the next calendar day in Qatar.
    const at = new Date("2026-11-25T22:30:00Z");
    expect(startOfBusinessDay("Asia/Qatar", at).toISOString()).toBe("2026-11-25T21:00:00.000Z");
    expect(+startOfBusinessDay("Asia/Qatar", at)).toBe(+startOfQatarDay(at));
  });

  test("a national number gets its own market's code, and only that", async () => {
    const qatar = await registry.getCountry("QA");
    expect(normalizePhoneForCountry("55512345", qatar)).toBe("+97455512345");
    expect(normalizePhoneForCountry("5551 2345", qatar)).toBe("+97455512345");
    expect(normalizePhoneForCountry("97455512345", qatar)).toBe("+97455512345");
    expect(normalizePhoneForCountry("+44 7700 900123", qatar)).toBe("+447700900123");

    // Ten digits in Egypt: Egypt's code, never Qatar's.
    expect(normalizePhoneForCountry("1012345678", EGYPT_ROW)).toBe("+201012345678");
    expect(normalizePhoneForCountry("010 1234 5678", EGYPT_ROW)).toBe("+201012345678");
    expect(normalizePhoneForCountry("1012345678", EGYPT_ROW).startsWith("+974")).toBe(false);
    // Eight digits are not an Egyptian number: no code is guessed for them.
    expect(normalizePhoneForCountry("55512345", EGYPT_ROW)).toBe("+55512345");
    // A Qatar number typed in Egypt stays a Qatar number.
    expect(normalizePhoneForCountry("+97455512345", EGYPT_ROW)).toBe("+97455512345");

    const uae = { callingCode: "+971", nationalLength: { min: 9, max: 9 } };
    expect(normalizePhoneForCountry("050 123 4567", uae)).toBe("+971501234567");
  });
});

describe("Phase 1: public config", () => {
  test("says the app is in Qatar, and lists one market", async () => {
    const cfg = await publicConfig();
    expect(cfg.market).toEqual({
      code: "QA",
      brand_name: "Sanad RSA",
      name: { en: "Qatar", ar: "قطر" },
      currency: "QAR",
      calling_code: "+974",
      national_length: { min: 8, max: 8 },
      timezone: "Asia/Qatar",
      map_center: { lat: 25.2854, lng: 51.531 },
      payment_adapter: "skipcash",
    });
    expect(cfg.markets).toHaveLength(1);
    expect(cfg.markets[0].code).toBe("QA");
    // What older apps read is still there, unchanged.
    expect(cfg.coverage.country).toBe("QA");
    expect(cfg.service_areas).toHaveLength(1);
    expect(cfg.region).toBe("QA");
    expect(cfg.flags).toEqual(
      expect.objectContaining({ public_sos: true, public_signup: true, customer_membership: true })
    );
  });

  test("a market that is not open is never told to the app", async () => {
    await registry.seedQatarCountry();
    await Country.create(EGYPT_ROW);
    registry.clearCountryCache();

    const cfg = await publicConfig();
    expect(cfg.markets.map((m) => m.code)).toEqual(["QA"]);
    // Asking for it by name or standing in it changes nothing.
    expect((await publicConfig("?country=EG")).market.code).toBe("QA");
    const there = await publicConfig(`?lat=${NEW_CAIRO.lat}&lng=${NEW_CAIRO.lng}`);
    expect(there.market.code).toBe("QA");
    expect(there.markets.map((m) => m.code)).toEqual(["QA"]);
  });
});

describe("Phase 1: backfill script", () => {
  test("reports first, writes only with apply, and touches nothing else", async () => {
    const job = await seedCompletedJob();
    const customer = await seedCustomer();
    await Job.collection.updateOne({ _id: job._id }, { $unset: { countryCode: "" } });
    await Customer.collection.updateOne({ _id: customer._id }, { $set: { countryCode: null } });
    const before = await Job.collection.findOne({ _id: job._id });

    const db = mongoose.connection.db;
    const dry = await backfillCountryQa(db);
    const row = (report, name) => report.find((r) => r.name === name);
    expect(row(dry, "Job")).toMatchObject({ missing: 1, updated: 0 });
    expect(row(dry, "Customer")).toMatchObject({ missing: 1, updated: 0 });
    expect((await Job.collection.findOne({ _id: job._id })).countryCode).toBeUndefined();

    const applied = await backfillCountryQa(db, { apply: true });
    expect(row(applied, "Job")).toMatchObject({ missing: 1, updated: 1 });
    expect(row(applied, "Customer")).toMatchObject({ missing: 1, updated: 1 });
    const after = await Job.collection.findOne({ _id: job._id });
    expect(after.countryCode).toBe("QA");
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect({ ...after, countryCode: undefined }).toEqual({ ...before, countryCode: undefined });

    const again = await backfillCountryQa(db, { apply: true });
    expect(again.every((r) => r.missing === 0 && r.updated === 0)).toBe(true);
    expect(applied.map((r) => r.name)).toEqual([
      "Customer",
      "Technician",
      "Admin",
      "Job",
      "SOSRequest",
      "ServiceRequest",
      "Lead",
      "CustomerSubscription",
      "SubscriptionPlan",
      "Business",
      "Partner",
      "PaymentAttempt",
      "Receipt",
      "Refund",
      "Notification",
      "SupportTicket",
      "ContactUs",
      "Vehicle",
      "VehicleInsurance",
      "CustomerOnboarding",
      "AdminAuditLog",
      "TechnicianActivityLog",
      "TechnicianEarnings",
      "TechnicianEarningEntry",
      "TechnicianSettlement",
      "FinanceUser",
      "FinanceCashMovement",
      "FinanceAuditLog",
      "Vendor",
      "VendorPurchase",
      "FreeInspection",
      "AccountDeletionRequest",
    ]);
  });
});

// ===========================================================================
// Phase 2: isolation. A request has one market, and queries cannot leak.
// ===========================================================================

const {
  Admin,
  Technician,
  AdminAuditLog,
  OpsSetting,
  CustomerSubscription,
  CustomerVehicle,
} = require("../../clicks-shared/models");
const { technicianToken } = require("../helpers/tokens");
const { seedTechnician, seedCustomerVehicle } = require("../helpers/seed");
const { expectNoEvent } = require("../helpers/socket");
const {
  runInCountryScope,
  runUnscoped,
  keepCountryScope,
  currentCountryCode,
} = require("../../clicks-shared/utils/countryContext");
const { resolveCover } = require("../../clicks-shared/services/membershipEntitlement");
const { migrateCountryUniqueIndexes } = require("../../scripts/migrate-country-unique-indexes");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");
const { invalidateTechnicianRoster } = require("../../clicks-shared/utils/adminLookups");

const GM_ID = "507f1f77bcf86cd799439022";
const DISPATCHER_ID = "507f1f77bcf86cd799439033";
const ALEXANDRIA = { lat: 31.2, lng: 29.92 };
const QATAR_AREA = {
  id: "qa",
  name: "Qatar",
  country: "QA",
  bounds: { minLat: 24.4, maxLat: 26.4, minLng: 50.6, maxLng: 51.75 },
  sos: true,
  services: true,
};
const NEW_CAIRO_AREA = {
  id: "eg-new-cairo",
  name: "New Cairo",
  country: "EG",
  bounds: { minLat: 29.9, maxLat: 30.15, minLng: 31.2, maxLng: 31.7 },
  sos: true,
  services: true,
};

/** Qatar and Egypt both exist; Egypt has its New Cairo box. */
async function twoMarkets({ egyptOpen = true } = {}) {
  await registry.seedQatarCountry();
  await Country.create({
    ...EGYPT_ROW,
    active: egyptOpen,
    flags: { publicSos: true, publicSignup: true },
  });
  await OpsSetting.create({ key: "service_areas", value: [QATAR_AREA, NEW_CAIRO_AREA] });
  clearOpsSettingsCache();
  resetServiceAreasSnapshotForTests();
  registry.clearCountryCache();
  clearPayloadCache();
  clearCountCache();
  // The technician roster is remembered per market for ten minutes.
  invalidateTechnicianRoster();
}

async function seedStaff({ _id, role, countryCode }) {
  return Admin.create({
    _id,
    firstName: role.split(" ")[0],
    lastName: countryCode,
    role,
    countryCode,
    email: `${role.replace(/\s+/g, "-").toLowerCase()}-${countryCode}-${Date.now()}@test.local`,
    phone: "+97466600001",
    password: "x".repeat(20),
    isActive: true,
  });
}

/** A job written straight into Mongo, as the plan's leak test asks. */
async function rawJob({ customer, source, countryCode, currency, legalName, lat, lng, extra = {} }) {
  return Job.create({
    countryCode,
    currency,
    legalName,
    customer_id: customer._id,
    clientName: `Client ${countryCode}`,
    clientMobileNumber: customer.phone_number,
    issue: "Flat tire",
    location: `${lat},${lng}`,
    locationCoordinates: { type: "Point", coordinates: [lng, lat] },
    dateTime: new Date(),
    jobType: "Flat tire",
    price: 100,
    source: source._id,
    job_status: "pending",
    payment_status: "unpaid",
    ...extra,
  });
}

async function oneCustomerTwoJobs() {
  const customer = await seedCustomer();
  const source = await seedSource();
  const qaJob = await rawJob({
    customer,
    source,
    countryCode: "QA",
    currency: "QAR",
    legalName: "Sanad RSA",
    ...DOHA,
  });
  const egJob = await rawJob({
    customer,
    source,
    countryCode: "EG",
    currency: "EGP",
    legalName: "Sanad RSA",
    ...NEW_CAIRO,
  });
  return { customer, source, qaJob, egJob };
}

const ids = (rows) => rows.map((r) => String(r._id)).sort();
const listJobs = (headers) => request(adminApp).get("/api/jobs").set(headers);
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const countryGm = () => bearer(adminToken("Country GM", GM_ID));

describe("Phase 2: a market's rows stay in the market", () => {
  test("a job in Egypt is invisible to Qatar's staff, and head office must ask for it", async () => {
    await twoMarkets();
    await seedStaff({ _id: DISPATCHER_ID, role: "Job Dispatcher", countryCode: "QA" });
    const { qaJob, egJob } = await oneCustomerTwoJobs();

    // Qatar's dispatcher: the list, the count and the job itself.
    const qaList = await listJobs(dispatcher());
    expect(qaList.status).toBe(200);
    expect(ids(qaList.body.jobs)).toEqual([String(qaJob._id)]);
    expect(qaList.body.total).toBe(1);
    const foreign = await request(adminApp).get(`/api/jobs/${egJob._id}`).set(dispatcher());
    expect(foreign.status).toBe(403);
    expect(foreign.body.code).toBe("COUNTRY_FORBIDDEN");

    // Head office without the header is in Qatar, like everyone else.
    const hq = await listJobs(superAdmin());
    expect(ids(hq.body.jobs)).toEqual([String(qaJob._id)]);
    expect((await request(adminApp).get(`/api/jobs/${egJob._id}`).set(superAdmin())).status).toBe(403);

    // Head office asking for Egypt sees Egypt, and only Egypt.
    clearPayloadCache();
    const inEgypt = await listJobs({ ...superAdmin(), "X-Country": "EG" });
    expect(ids(inEgypt.body.jobs)).toEqual([String(egJob._id)]);
    const read = await request(adminApp)
      .get(`/api/jobs/${egJob._id}`)
      .set({ ...superAdmin(), "X-Country": "EG" });
    expect(read.status).toBe(200);
    expect(read.body.job.currency).toBe("EGP");
    expect(
      (await request(adminApp).get(`/api/jobs/${qaJob._id}`).set({ ...superAdmin(), "X-Country": "EG" }))
        .status
    ).toBe(403);

    // Looking at another market is written down, once, not once per request.
    await new Promise((r) => setTimeout(r, 50));
    const audit = await AdminAuditLog.find({ action: "admin_country_switch" }).lean();
    expect(audit).toHaveLength(1);
    expect(audit[0].changes).toEqual({ country: { from: "QA", to: "EG" } });

    // A market that does not exist is refused, not silently read as Qatar.
    const nowhere = await listJobs({ ...superAdmin(), "X-Country": "ZZ" });
    expect(nowhere.status).toBe(400);
    expect(nowhere.body.code).toBe("COUNTRY_NOT_FOUND");

    // Anyone else asking for a country their login does not have is refused.
    const sneaky = await listJobs({ ...dispatcher(), "X-Country": "EG" });
    expect([sneaky.status, sneaky.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
  });

  test("a Country GM works in one market and cannot leave it", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    const { qaJob, egJob } = await oneCustomerTwoJobs();
    const qaTech = await seedTechnician({ countryCode: "QA", email: "qa-tech@test.local" });
    const egTech = await seedTechnician({
      countryCode: "EG",
      email: "eg-tech@test.local",
      phone: "+201012345678",
    });

    const list = await listJobs(countryGm());
    expect(ids(list.body.jobs)).toEqual([String(egJob._id)]);
    const qa = await request(adminApp).get(`/api/jobs/${qaJob._id}`).set(countryGm());
    expect(qa.status).toBe(403);
    expect(qa.body.code).toBe("COUNTRY_FORBIDDEN");
    // Writing is refused the same way.
    const edit = await request(adminApp)
      .put(`/api/jobs/${qaJob._id}`)
      .set(countryGm())
      .send({ price: 1 });
    expect(edit.status).toBe(403);
    expect((await Job.findById(qaJob._id).lean()).price).toBe(100);
    // Asking for a country their login does not have is refused.
    const sneaky = await listJobs({ ...countryGm(), "X-Country": "QA" });
    expect([sneaky.status, sneaky.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);

    // Technicians: their own market's only, in the list and by id.
    const techs = await request(adminApp).get("/api/technicians").set(countryGm());
    expect(techs.status).toBe(200);
    expect(ids(techs.body.technicians)).toEqual([String(egTech._id)]);
    expect(
      (await request(adminApp).get(`/api/technicians/${qaTech._id}`).set(countryGm())).status
    ).toBe(403);

    // Head office things are closed to them.
    expect((await request(adminApp).get("/api/super/comparison").set(countryGm())).status).toBe(403);
    expect(
      (await request(adminApp).patch("/api/countries/EG").set(countryGm()).send({ active: false })).status
    ).toBe(403);
    expect(
      (await request(adminApp).post("/api/countries").set(countryGm()).send({ code: "AE" })).status
    ).toBe(403);
    // They see their own market when they ask which one they are in.
    const own = await request(adminApp).get("/api/countries").set(countryGm());
    expect(own.body.countries.map((c) => c.code)).toEqual(["EG"]);
    // Settings every market shares are not theirs to change.
    const settings = await request(adminApp)
      .put("/api/ops-settings")
      .set(countryGm())
      .send({ support_phone: "+201000000000" });
    expect(settings.status).toBe(403);
    expect(settings.body.code).toBe("GROUP_SETTINGS_FORBIDDEN");
  });

  test("a new job made by a Country GM is in their market, in its currency", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    const source = await seedSource();
    // A typed coordinate is checked against the last known service areas,
    // which a server refreshes in the background; a test has to load them.
    await countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "services");
    const res = await request(adminApp)
      .post("/api/jobs")
      .set(countryGm())
      .send({
        clientName: "Mona",
        clientMobileNumber: "+201012345678",
        issue: "Flat tyre",
        location: `${NEW_CAIRO.lat}, ${NEW_CAIRO.lng}`,
        dateTime: new Date().toISOString(),
        jobType: "Flat tire",
        source: String(source._id),
      });
    expect(res.status).toBe(201);
    const job = await Job.findOne({ clientName: "Mona" }).lean();
    expect(job).toMatchObject({ countryCode: "EG", currency: "EGP", legalName: "Sanad RSA" });
  });

  test("one customer, two markets: Activity shows the one the app is in", async () => {
    await twoMarkets();
    const { customer, qaJob, egJob } = await oneCustomerTwoJobs();
    const history = (query = "", headers = {}) =>
      request(techApp)
        .get(`/api/jobs/customer/history${query}`)
        .set({ ...bearer(customerToken(customer._id)), ...headers });

    // Their last market is Qatar (where they signed up).
    expect(ids((await history()).body.jobs)).toEqual([String(qaJob._id)]);
    // A header never changes a customer's market.
    expect(ids((await history("", { "X-Country": "EG" })).body.jobs)).toEqual([String(qaJob._id)]);
    // The app saying it is in Egypt does.
    expect(ids((await history("?country=EG")).body.jobs)).toEqual([String(egJob._id)]);
    // A market that is not open, or does not exist, is not taken from the app.
    expect(ids((await history("?country=ZZ")).body.jobs)).toEqual([String(qaJob._id)]);
    // Both jobs are theirs to open, whichever market the app is showing.
    for (const job of [qaJob, egJob]) {
      const one = await request(techApp)
        .get(`/api/jobs/${job._id}`)
        .set(bearer(customerToken(customer._id)));
      expect(one.status).toBe(200);
    }
  });

  test("a technician only ever reaches their own market's jobs", async () => {
    await twoMarkets();
    const { qaJob, egJob } = await oneCustomerTwoJobs();
    const egTech = await seedTechnician({ countryCode: "EG", email: "eg-tech2@test.local" });
    // Even if a job of another market were handed to them by mistake.
    await Job.updateMany({}, { $set: { assignedTechnician: egTech._id, job_status: "assigned" } });

    const login = await request(techApp)
      .post("/api/technicians/login")
      .send({ email: "eg-tech2@test.local", password: "password123" });
    expect(login.status).toBe(200);
    const token = login.body.token;
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString("utf8"));
    expect(claims.countryCode).toBe("EG");
    // The app is told its market at sign-in: no picker, nothing to choose.
    expect(login.body.market).toMatchObject({
      code: "EG",
      brand_name: "Sanad RSA",
      currency: "EGP",
      map_center: { lat: 30.03, lng: 31.47 },
    });

    const mine = await request(techApp).get(`/api/jobs/${egJob._id}`).set(bearer(token));
    expect(mine.status).toBe(200);
    const theirs = await request(techApp)
      .get(`/api/jobs/${qaJob._id}`)
      .set({ ...bearer(token), "X-Country": "QA" });
    expect(theirs.status).toBe(404);
    // A token from before markets existed has no market on it: Qatar's.
    const old = await request(techApp)
      .get(`/api/jobs/${egJob._id}`)
      .set(bearer(technicianToken(egTech._id)));
    expect([401, 404]).toContain(old.status);
  });

  test("a pin in a market that is not open is refused as such", async () => {
    await twoMarkets({ egyptOpen: false });
    const customer = await seedCustomer();
    const closed = await book(customer, NEW_CAIRO);
    expect(closed.status).toBe(403);
    expect(closed.body.code).toBe("COUNTRY_INACTIVE");
    const sos = await createSos(customer, NEW_CAIRO);
    expect(sos.ok).toBe(false);
    expect(sos.payload.code).toBe("COUNTRY_INACTIVE");
    // Outside every box is still simply outside.
    expect((await book(customer, ALEXANDRIA)).body.code).toBe("OUTSIDE_COVERAGE");
    // Qatar is untouched.
    expect((await book(customer, DOHA)).status).toBe(201);
    expect(await ServiceRequest.countDocuments({})).toBe(1);
  });

  test("a booking takes its market from the pin, and remembers it on the customer", async () => {
    await twoMarkets();
    const customer = await seedCustomer();
    const inCairo = await request(techApp)
      .post("/api/service-requests")
      // Whatever the app claims, the pin decides.
      .set({ ...bearer(customerToken(customer._id)), "X-Country": "QA" })
      .send({
        service_type: "Battery Change",
        timing: "immediate",
        latitude: NEW_CAIRO.lat,
        longitude: NEW_CAIRO.lng,
        skip_vehicle: true,
        country_code: "QA",
      });
    expect(inCairo.status).toBe(201);
    const sr = await ServiceRequest.findOne({ customer_id: customer._id }).lean();
    expect(sr.countryCode).toBe("EG");
    await new Promise((r) => setTimeout(r, 50));
    const after = await Customer.findById(customer._id).lean();
    expect(after.lastMarketCode).toBe("EG");
    // Still one account, still its home market.
    expect(after.countryCode).toBe("QA");
    expect(await Customer.countDocuments({})).toBe(1);
  });

  test("a Qatar package never pays for a job in Egypt", async () => {
    await twoMarkets();
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const start = new Date(Date.now() - 86400000);
    await CustomerSubscription.create({
      countryCode: "QA",
      currency: "QAR",
      customer_id: customer._id,
      customer_vehicle_id: vehicle._id,
      plan_id: new mongoose.Types.ObjectId(),
      planCode: "wash",
      planName: "Wash",
      category: "wash",
      interval: "month",
      durationMonths: 1,
      priceQar: 100,
      discountPercent: 20,
      included: [{ serviceType: "Car Wash - Full", quantity: 4 }],
      eligibleServiceTypes: ["Car Wash - Full"],
      status: "active",
      startDate: start,
      endDate: new Date(Date.now() + 20 * 86400000),
    });
    const ask = (countryCode) =>
      resolveCover({
        customerId: customer._id,
        vehicleId: vehicle._id,
        serviceType: "Car Wash - Full",
        countryCode,
      });
    expect((await ask("QA")).cover).not.toBe("none");
    expect(await ask("EG")).toMatchObject({ cover: "none", subscription: null });
  });
});

describe("Phase 2: countries and the comparison (JSON only)", () => {
  test("head office lists, creates closed, and edits; the code and the card rule hold", async () => {
    await registry.seedQatarCountry();
    await seedStaff({ _id: DISPATCHER_ID, role: "Job Dispatcher", countryCode: "QA" });
    const hq = () => request(adminApp);

    const created = await hq()
      .post("/api/countries")
      .set(superAdmin())
      .send({ ...EGYPT_ROW, active: true, paymentAdapter: "cash_only" });
    expect(created.status).toBe(201);
    // Asked for open, made closed.
    expect(created.body.country).toMatchObject({ code: "EG", active: false, currency: "EGP" });
    expect((await hq().post("/api/countries").set(superAdmin()).send(EGYPT_ROW)).status).toBe(409);

    const all = await hq().get("/api/countries").set(superAdmin());
    expect(all.body.countries.map((c) => c.code)).toEqual(["EG", "QA"]);
    // Anyone else sees the market they work in.
    const mine = await hq().get("/api/countries").set(dispatcher());
    expect(mine.body.countries.map((c) => c.code)).toEqual(["QA"]);
    expect((await hq().post("/api/countries").set(dispatcher()).send(EGYPT_ROW)).status).toBe(403);

    // Card payment is Qatar's only.
    const cards = await hq()
      .patch("/api/countries/EG")
      .set(superAdmin())
      .send({ paymentAdapter: "skipcash" });
    expect(cards.status).toBe(400);
    expect(cards.body.code).toBe("PAYMENT_ADAPTER_NOT_ALLOWED");
    expect(
      (await hq().patch("/api/countries/QA").set(superAdmin()).send({ paymentAdapter: "skipcash" })).status
    ).toBe(200);
    // The code never changes; a bad clock is refused.
    const recode = await hq().patch("/api/countries/EG").set(superAdmin()).send({ code: "AE" });
    expect(recode.body.code).toBe("COUNTRY_CODE_IMMUTABLE");
    expect(
      (await hq().patch("/api/countries/EG").set(superAdmin()).send({ timezone: "Cairo" })).status
    ).toBe(400);

    // Opening the market is a deliberate edit, and takes effect at once.
    const opened = await hq()
      .patch("/api/countries/EG")
      .set(superAdmin())
      .send({ active: true, flags: { publicSos: true } });
    expect(opened.body.country).toMatchObject({ active: true });
    expect(opened.body.country.flags.publicSos).toBe(true);
    expect((await registry.listActiveCountries()).map((c) => c.code).sort()).toEqual(["EG", "QA"]);
    expect(await AdminAuditLog.countDocuments({ action: "country.open" })).toBe(1);
  });

  test("the comparison has one row per market, money in its own currency, and no totals", async () => {
    await twoMarkets();
    await seedStaff({ _id: DISPATCHER_ID, role: "Job Dispatcher", countryCode: "QA" });
    const { customer, source } = await oneCustomerTwoJobs();
    const paid = (countryCode, currency, price) =>
      rawJob({
        customer,
        source,
        countryCode,
        currency,
        legalName: "x",
        ...DOHA,
        extra: { job_status: "completed", completed_at: new Date(), paid_at: new Date(), price },
      });
    await paid("QA", "QAR", 300);
    await paid("EG", "EGP", 2000);
    await seedTechnician({ countryCode: "EG", email: "eg-on@test.local", currentStatus: "Online" });

    const refused = await request(adminApp).get("/api/super/comparison").set(dispatcher());
    expect(refused.status).toBe(403);

    const res = await request(adminApp).get("/api/super/comparison").set(superAdmin());
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(["countries"]);
    const row = (code) => res.body.countries.find((c) => c.code === code);
    expect(res.body.countries.map((c) => c.code)).toEqual(["EG", "QA"]);
    expect(row("QA")).toMatchObject({ brandName: "Sanad RSA", currency: "QAR", status: "live" });
    // Each country's own currency, with US dollars beside it (owner, 26 Nov
    // 2026): the riyal is pegged, so it always has dollars; the pound has
    // none until head office sets its rate. Still no total on this table.
    expect(row("QA").revenue).toEqual({ value: 300, unit: "money", currency: "QAR", usd: 82.42 });
    expect(row("EG").revenue).toEqual({ value: 2000, unit: "money", currency: "EGP", usd: null });
    expect(row("QA").jobs).toEqual({ value: 2, unit: "count", currency: null });
    expect(row("EG").jobs.value).toBe(2);
    expect(row("EG").techs_online.value).toBe(1);
    expect(row("QA").techs_online.value).toBe(0);
    // Egypt sells no packages: not a zero, an absence.
    expect(row("EG").membership_attach.value).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/total/i);
  });

  test("head office hands out the Country GM role, with a country; nobody else can", async () => {
    await twoMarkets();
    await seedStaff({ _id: DISPATCHER_ID, role: "Admin", countryCode: "QA" });
    const body = (extra) => ({
      firstName: "Gamal",
      lastName: "Manager",
      email: `gm-${Math.random().toString(36).slice(2)}@test.local`,
      phone: "+201012345678",
      password: "password-123",
      ...extra,
    });
    const asAdmin = bearer(adminToken("Admin", DISPATCHER_ID));
    const byAdmin = await request(adminApp)
      .post("/api/admins")
      .set(asAdmin)
      .send(body({ role: "Country GM", countryCode: "EG" }));
    expect(byAdmin.status).toBe(403);
    expect(byAdmin.body.code).toBe("ROLE_NOT_ALLOWED");

    const noCountry = await request(adminApp)
      .post("/api/admins")
      .set(superAdmin())
      .send(body({ role: "Country GM" }));
    expect(noCountry.status).toBe(400);
    expect(noCountry.body.code).toBe("COUNTRY_REQUIRED");

    const made = await request(adminApp)
      .post("/api/admins")
      .set(superAdmin())
      .send(body({ role: "Country GM", countryCode: "EG" }));
    expect(made.status).toBe(201);
    const gm = await Admin.findOne({ role: "Country GM" }).lean();
    expect(gm.countryCode).toBe("EG");

    // Ordinary staff join the market of whoever adds them, and cannot be put elsewhere.
    const local = await request(adminApp)
      .post("/api/admins")
      .set(asAdmin)
      .send(body({ role: "Job Dispatcher" }));
    expect(local.status).toBe(201);
    expect((await Admin.findOne({ role: "Job Dispatcher" }).lean()).countryCode).toBe("QA");
    const elsewhere = await request(adminApp)
      .post("/api/admins")
      .set(asAdmin)
      .send(body({ role: "Job Dispatcher", countryCode: "EG" }));
    expect(elsewhere.status).toBe(403);
    // Nor can they promote themselves out of their market.
    const promote = await request(adminApp)
      .put(`/api/admins/${DISPATCHER_ID}`)
      .set(asAdmin)
      .send({ role: "Super Admin" });
    expect(promote.status).toBe(403);
    // Qatar's staff list shows Qatar's staff.
    const staff = await request(adminApp).get("/api/admins?limit=50").set(asAdmin);
    expect(staff.body.admins.every((a) => a.countryCode !== "EG")).toBe(true);
  });
});

describe("Phase 2: live events reach the right market's staff", () => {
  const adminSocket = async (role, id) => {
    const socket = await connectSocket({ baseUrl, namespace: "/admin", token: adminToken(role, id) });
    openSockets.push(socket);
    socket.emit("register");
    return socket;
  };

  test("an SOS in Egypt is announced to Egypt's staff only", async () => {
    await twoMarkets();
    await seedStaff({ _id: DISPATCHER_ID, role: "Job Dispatcher", countryCode: "QA" });
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    const qatar = await adminSocket("Job Dispatcher", DISPATCHER_ID);
    const egypt = await adminSocket("Country GM", GM_ID);
    await new Promise((r) => setTimeout(r, 100));

    const customer = await seedCustomer();
    const heardInEgypt = waitForEvent(egypt, "newSOSRequest", 8000);
    const quietInQatar = expectNoEvent(qatar, "newSOSRequest", 1500);
    const sos = await createSos(customer, NEW_CAIRO);
    expect(sos.ok).toBe(true);
    const event = await heardInEgypt;
    expect(String(event.sos_id || event._id || event.id)).toBeTruthy();
    await quietInQatar;
    expect((await SOSRequest.findOne({}).lean()).countryCode).toBe("EG");

    // And the other way round.
    const other = await seedCustomer({ phone_number: "+97450099999", email: "other@test.local" });
    const heardInQatar = waitForEvent(qatar, "newSOSRequest", 8000);
    const quietInEgypt = expectNoEvent(egypt, "newSOSRequest", 1500);
    expect((await createSos(other, DOHA)).ok).toBe(true);
    await heardInQatar;
    await quietInEgypt;
  });

  test("with one market, everyone hears it, exactly as before", async () => {
    await seedStaff({ _id: DISPATCHER_ID, role: "Job Dispatcher", countryCode: "QA" });
    const qatar = await adminSocket("Job Dispatcher", DISPATCHER_ID);
    await new Promise((r) => setTimeout(r, 100));
    const customer = await seedCustomer();
    const heard = waitForEvent(qatar, "newSOSRequest", 8000);
    expect((await createSos(customer, DOHA)).ok).toBe(true);
    await heard;
  });
});

describe("Phase 2: the scope itself", () => {
  test("inside a market every read and update is that market's; outside, everything", async () => {
    await twoMarkets();
    const { qaJob, egJob } = await oneCustomerTwoJobs();
    const egypt = await registry.getCountry("EG");

    expect(await Job.countDocuments({})).toBe(2);
    await runInCountryScope(egypt, async () => {
      expect(currentCountryCode()).toBe("EG");
      expect(ids(await Job.find({}).lean())).toEqual([String(egJob._id)]);
      expect(await Job.countDocuments({})).toBe(1);
      expect(await Job.findById(qaJob._id)).toBeNull();
      expect((await Job.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }]))[0].n).toBe(1);
      expect(await Job.distinct("countryCode")).toEqual(["EG"]);
      // An update aimed at everything touches this market only.
      await Job.updateMany({}, { $set: { issue: "changed" } });
      // Head-office work steps outside on purpose.
      expect(await runUnscoped(() => Job.countDocuments({}))).toBe(2);
    });
    expect((await Job.findById(qaJob._id).lean()).issue).toBe("Flat tire");
    expect((await Job.findById(egJob._id).lean()).issue).toBe("changed");

    // Rows from before markets existed are Qatar's inside Qatar.
    await Job.collection.updateOne({ _id: qaJob._id }, { $unset: { countryCode: "" } });
    await runInCountryScope("QA", async () => {
      expect(ids(await Job.find({}).lean())).toEqual([String(qaJob._id)]);
    });
  });

  test("a file upload does not drop the request out of its market", async () => {
    const egypt = { code: "EG", timezone: "Africa/Cairo" };
    // A middleware that finishes later, outside the request's own chain, the
    // way a file upload does.
    let finish;
    const upload = (_req, _res, next) => {
      finish = next;
    };
    const req = { country: egypt, countryScoped: true };
    const seen = new Promise((resolve) => {
      keepCountryScope(upload)(req, {}, () => resolve(currentCountryCode()));
    });
    expect(currentCountryCode()).toBeNull();
    finish();
    expect(await seen).toBe("EG");
  });
});

describe("Phase 2: per-market unique indexes (report only)", () => {
  test("refuses while any row has no country, then builds the new index before dropping the old", async () => {
    const db = mongoose.connection.db;
    await SubscriptionPlan.syncIndexes();
    const plans = db.collection("subscriptionplans");
    await plans.insertOne({ code: "plus", name_en: "Plus" });

    const report = await migrateCountryUniqueIndexes(db);
    const plan = (r) => r.collections.find((c) => c.collection === "subscriptionplans");
    expect(report.applied).toBe(false);
    expect(report.refused).toBe(true);
    expect(plan(report)).toMatchObject({ withoutCountry: 1, newIndex: null });
    expect(plan(report).oldIndex).toBeTruthy();

    // --apply is refused too, and changes nothing.
    const refused = await migrateCountryUniqueIndexes(db, { apply: true });
    expect(refused).toMatchObject({ applied: false, refused: true });
    expect((await plans.indexes()).some((i) => i.key.countryCode === 1 && i.key.code === 1)).toBe(false);

    await backfillCountryQa(db, { apply: true });
    const applied = await migrateCountryUniqueIndexes(db, { apply: true });
    expect(applied).toMatchObject({ applied: true, refused: false });
    const indexes = await plans.indexes();
    expect(indexes.some((i) => i.unique && i.key.countryCode === 1 && i.key.code === 1)).toBe(true);
    expect(indexes.some((i) => i.unique && Object.keys(i.key).length === 1 && i.key.code === 1)).toBe(false);
    // Egypt may now sell a plan with the same code; Qatar still cannot have two.
    await plans.insertOne({ code: "plus", name_en: "Plus", countryCode: "EG" });
    await expect(plans.insertOne({ code: "plus", name_en: "Again", countryCode: "QA" })).rejects.toMatchObject({
      code: 11000,
    });
    // Safe to run twice.
    expect((await migrateCountryUniqueIndexes(db, { apply: true })).applied).toBe(true);
    // Put the schema's own index back for the tests that follow.
    await plans.deleteMany({});
    await SubscriptionPlan.syncIndexes();
  });
});

// ===========================================================================
// Phase 3: staging markets. One customer, a cash job in New Cairo and a job
// in Doha. Production is untouched: nothing here opens a market by seed.
// ===========================================================================

const { Receipt, PaymentAttempt } = require("../../clicks-shared/models");
const { shapeContains, shapeProblem, rectangleShape } = require("../../clicks-shared/utils/geoShapes");
const { buildReceiptPdf } = require("../../clicks-shared/services/receiptPdf");

const ABU_DHABI = { lat: 24.45, lng: 54.38 };
const DUBAI = { lat: 25.2, lng: 55.27 };

/** The staging seed, with the markets named opened afterwards (tests only). */
async function stagingMarketsOpen(...codes) {
  await registry.seedQatarCountry();
  await registry.seedStagingMarkets();
  if (codes.length) await Country.updateMany({ code: { $in: codes } }, { $set: { active: true } });
  registry.clearCountryCache();
  clearOpsSettingsCache();
  resetServiceAreasSnapshotForTests();
  clearPayloadCache();
  clearCountCache();
  invalidateTechnicianRoster();
}

describe("Phase 3: staging markets", () => {
  test("the seed makes Egypt and Abu Dhabi closed, cash only, one city each, and only once", async () => {
    const first = await registry.seedStagingMarkets();
    expect(first).toEqual([
      { code: "EG", created: true },
      { code: "AE", created: true },
    ]);
    const egypt = await Country.findOne({ code: "EG" }).lean();
    expect(egypt).toMatchObject({
      active: false,
      brandName: "Sanad RSA",
      legalName: "Sanad RSA",
      timezone: "Africa/Cairo",
      callingCode: "+20",
      nationalLength: { min: 10, max: 10 },
      currency: "EGP",
      paymentAdapter: "cash_only",
      flagsFromServer: false,
    });
    expect(egypt.flags).toMatchObject({
      customerMembership: false,
      jobCardPay: false,
      membershipCard: false,
      membershipAutoRenew: false,
      savedCards: false,
    });
    expect(egypt.zones.map((z) => z.id)).toEqual(["eg-new-cairo"]);
    const abuDhabi = await Country.findOne({ code: "AE" }).lean();
    expect(abuDhabi).toMatchObject({
      active: false,
      brandName: "Sanad RSA",
      timezone: "Asia/Dubai",
      currency: "AED",
      paymentAdapter: "cash_only",
    });

    // A second run changes nothing, even after an edit.
    await Country.updateOne({ code: "EG" }, { $set: { supportPhone: "+201000000000" } });
    expect(await registry.seedStagingMarkets()).toEqual([
      { code: "EG", created: false },
      { code: "AE", created: false },
    ]);
    expect((await Country.findOne({ code: "EG" }).lean()).supportPhone).toBe("+201000000000");

    // It will not run on production.
    await expect(registry.seedStagingMarkets({ env: { NODE_ENV: "production" } })).rejects.toThrow(
      /production/
    );
    // And closed markets are still invisible: the app is told about Qatar only.
    registry.clearCountryCache();
    const cfg = await publicConfig(`?lat=${NEW_CAIRO.lat}&lng=${NEW_CAIRO.lng}`);
    expect(cfg.markets.map((m) => m.code)).toEqual(["QA"]);
    expect(cfg.service_areas.map((a) => a.id)).toEqual(["qa"]);
  });

  test("zones are cities, not countries: New Cairo is not Alexandria, Abu Dhabi is not Dubai", async () => {
    await stagingMarketsOpen("EG", "AE");
    expect((await countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "services")).country.code).toBe("EG");
    expect((await countryFromPoint(ABU_DHABI.lat, ABU_DHABI.lng, "sos")).country.code).toBe("AE");
    expect((await countryFromPoint(DOHA.lat, DOHA.lng, "sos")).country.code).toBe("QA");
    await expect(countryFromPoint(ALEXANDRIA.lat, ALEXANDRIA.lng, "services")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    await expect(countryFromPoint(DUBAI.lat, DUBAI.lng, "sos")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    // Each market's own coverage holds only its own city.
    await expect(assertInServiceArea(NEW_CAIRO.lat, NEW_CAIRO.lng, "services", "QA")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    await expect(assertInServiceArea(DOHA.lat, DOHA.lng, "services", "EG")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });

    // The app in Cairo is told it is in Egypt, with Egypt's money, phone
    // format and no card payment or packages.
    const cairo = await publicConfig(`?lat=${NEW_CAIRO.lat}&lng=${NEW_CAIRO.lng}`);
    expect(cairo.market).toMatchObject({
      code: "EG",
      brand_name: "Sanad RSA",
      currency: "EGP",
      calling_code: "+20",
      national_length: { min: 10, max: 10 },
      payment_adapter: "cash_only",
    });
    expect(cairo.flags).toMatchObject({
      public_sos: true,
      public_signup: true,
      customer_membership: false,
      skipcash: false,
      membership_card: false,
      saved_cards: false,
    });
    expect(cairo.markets.map((m) => m.code).sort()).toEqual(["AE", "EG", "QA"]);
    expect(cairo.coverage.country).toBe("EG");
    const zone = cairo.service_areas.find((a) => a.id === "eg-new-cairo");
    expect(zone.polygon.type).toBe("Polygon");
    expect(zone.bounds).toEqual({ minLat: 29.9, maxLat: 30.15, minLng: 31.2, maxLng: 31.7 });
    // The same app in Doha, or with no pin, is still in Qatar, exactly as before.
    const doha = await publicConfig(`?lat=${DOHA.lat}&lng=${DOHA.lng}`);
    expect(doha.market.code).toBe("QA");
    expect(doha.flags.customer_membership).toBe(true);
    expect((await publicConfig()).market.code).toBe("QA");
    // No pin, but the app remembers Egypt.
    expect((await publicConfig("?country=EG")).market.code).toBe("EG");
  });

  test("a drawn shape: inside, outside, holes, and what is not a shape", () => {
    const box = rectangleShape({ minLat: 0, maxLat: 10, minLng: 0, maxLng: 10 });
    expect(shapeProblem(box)).toBeNull();
    expect(shapeContains(box, 5, 5)).toBe(true);
    expect(shapeContains(box, 11, 5)).toBe(false);
    expect(shapeContains(box, 0, 5)).toBe(true); // on the edge
    const ring = (a, b) => [
      [a, a],
      [b, a],
      [b, b],
      [a, b],
      [a, a],
    ];
    const withHole = { type: "Polygon", coordinates: [ring(0, 10), ring(4, 6)] };
    expect(shapeContains(withHole, 5, 5)).toBe(false);
    expect(shapeContains(withHole, 2, 2)).toBe(true);
    const two = { type: "MultiPolygon", coordinates: [[ring(0, 1)], [ring(5, 6)]] };
    expect(shapeContains(two, 5.5, 5.5)).toBe(true);
    expect(shapeContains(two, 3, 3)).toBe(false);
    expect(shapeProblem({ type: "Point", coordinates: [1, 1] })).toMatch(/Polygon/);
    expect(shapeProblem({ type: "Polygon", coordinates: [[[0, 0], [1, 1], [0, 0]]] })).toMatch(/four/);
    expect(shapeProblem({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] })).toMatch(
      /ends? where it starts/
    );
  });

  test("the staging proof: one customer, a cash job in New Cairo and a job in Doha", async () => {
    // 1. Egypt is opened in the test only.
    await stagingMarketsOpen("EG");
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    await seedStaff({ _id: DISPATCHER_ID, role: "Job Dispatcher", countryCode: "QA" });
    const source = await seedSource();
    // 2. One customer, with a Qatar number.
    const customer = await seedCustomer({ phone_number: "+97450012345" });
    const asCustomer = bearer(customerToken(customer._id));

    // 3. A booking with a New Cairo pin, then its job, made by Egypt's dispatch.
    const cairoBooking = await book(customer, NEW_CAIRO);
    expect(cairoBooking.status).toBe(201);
    const cairoRequest = await ServiceRequest.findOne({ countryCode: "EG" }).lean();
    expect(String(cairoRequest.customer_id)).toBe(String(customer._id));
    const jobBody = (requestId, pin) => ({
      customer_id: String(customer._id),
      clientName: "Test Customer",
      clientMobileNumber: customer.phone_number,
      issue: "Battery change",
      location: `${pin.lat}, ${pin.lng}`,
      dateTime: new Date().toISOString(),
      jobType: "Flat tire",
      source: String(source._id),
      service_request_id: String(requestId),
      price: 900,
    });
    const cairoCreate = await request(adminApp)
      .post("/api/jobs")
      .set(countryGm())
      .send(jobBody(cairoRequest._id, NEW_CAIRO));
    expect(cairoCreate.status).toBe(201);
    const cairoJob = await Job.findOne({ service_request_id: cairoRequest._id });
    expect(cairoJob).toMatchObject({ countryCode: "EG", currency: "EGP", legalName: "Sanad RSA" });

    // The Egypt job cannot be paid by card: no SkipCash session is ever opened.
    const card = await request(techApp)
      .post(`/api/jobs/${cairoJob._id}/skipcash/session`)
      .set(asCustomer)
      .send({});
    expect(card.status).not.toBe(200);
    expect(await PaymentAttempt.countDocuments({})).toBe(0);
    expect((await Job.findById(cairoJob._id).lean()).skipcash?.payment_id || "").toBe("");

    // 7 (done before step 4, see there). An Egypt technician does the job and takes cash.
    const tech = await seedTechnician({ countryCode: "EG", email: "cairo-tech@test.local" });
    const login = await request(techApp)
      .post("/api/technicians/login")
      .send({ email: "cairo-tech@test.local", password: "password123" });
    const asTech = bearer(login.body.token);
    await Job.updateOne(
      { _id: cairoJob._id },
      {
        $set: {
          assignedTechnician: tech._id,
          job_status: "in_progress",
          started_at: new Date(),
          customerSignatureUrl: "https://test.local/signature.png",
          customerSignedAt: new Date(),
        },
      }
    );
    // Egypt takes cash only: a card machine, a wallet or a transfer is refused.
    for (const method of ["card", "wallet", "fawran"]) {
      const refused = await request(techApp)
        .post(`/api/jobs/${cairoJob._id}/payment`)
        .set(asTech)
        .send({ payment_method: method });
      expect([method, refused.status, refused.body.code]).toEqual([
        method,
        400,
        "PAYMENT_METHOD_NOT_AVAILABLE",
      ]);
    }
    expect((await Job.findById(cairoJob._id).lean()).payment_status).not.toBe("paid");
    const paid = await request(techApp)
      .post(`/api/jobs/${cairoJob._id}/payment`)
      .set(asTech)
      .send({ payment_method: "cash" });
    expect(paid.status).toBe(200);
    const done = await request(techApp)
      .post(`/api/jobs/${cairoJob._id}/complete`)
      .set(asTech)
      .send({ job_reference: "EG-0001" });
    expect(done.status).toBe(200);
    const finished = await Job.findById(cairoJob._id).lean();
    expect(finished).toMatchObject({
      job_status: "completed",
      payment_status: "paid",
      payment_method: "cash",
      countryCode: "EG",
      currency: "EGP",
    });

    // The receipt is Egypt's, in pounds, and says nothing about Qatar, though
    // the brand on it is the same as Qatar's.
    const receipt = await Receipt.findOne({ job_id: cairoJob._id }).lean();
    expect(receipt).toMatchObject({ countryCode: "EG", currency: "EGP", legalName: "Sanad RSA" });
    const pdf = (await buildReceiptPdf({ receipt, job: finished, repairs: [] })).toString("latin1");
    expect(pdf).toMatch(/Sanad RSA  \|  Egypt/);
    expect(pdf).toMatch(/Issued by Sanad RSA, Egypt\./);
    expect(pdf).toMatch(/Amount \\?\(EGP\\?\)/);
    expect(pdf).not.toMatch(/QTree LLC/);
    expect(pdf).not.toMatch(/State of Qatar/);
    expect(pdf).not.toMatch(/\(QAR\\?\)/);

    // 4. The same customer books with a Doha pin: a Qatar job, in riyals.
    // (Made once the Cairo job is finished: one person has one job under way
    // at a time, whichever market it is in. That rule is not new.)
    const dohaBooking = await request(techApp)
      .post("/api/service-requests")
      .set(asCustomer)
      .send({
        service_type: "Oil Change",
        timing: "immediate",
        latitude: DOHA.lat,
        longitude: DOHA.lng,
        skip_vehicle: true,
      });
    expect(dohaBooking.status).toBe(201);
    const dohaRequest = await ServiceRequest.findOne({ countryCode: "QA" }).lean();
    const dohaCreate = await request(adminApp)
      .post("/api/jobs")
      .set(dispatcher())
      .send(jobBody(dohaRequest._id, DOHA));
    expect(dohaCreate.status).toBe(201);
    const dohaJob = await Job.findOne({ service_request_id: dohaRequest._id });
    expect(dohaJob).toMatchObject({ countryCode: "QA", currency: "QAR", legalName: "Sanad RSA" });
    expect(await Customer.countDocuments({})).toBe(1);

    // Egypt's dispatch cannot make a job out of Qatar's booking.
    const crossed = await request(adminApp)
      .post("/api/jobs")
      .set(countryGm())
      .send({ ...jobBody(dohaRequest._id, DOHA), service_request_id: String(dohaRequest._id) });
    expect(await Job.countDocuments({ service_request_id: dohaRequest._id })).toBe(1);
    expect(crossed.status === 201 ? "made a second job" : "refused").toBe("refused");

    // 5. Qatar's job list holds the Doha job only; Egypt's, the Cairo job only.
    clearPayloadCache();
    expect(ids((await listJobs(dispatcher())).body.jobs)).toEqual([String(dohaJob._id)]);
    expect(ids((await listJobs(countryGm())).body.jobs)).toEqual([String(cairoJob._id)]);

    // 6. Alexandria is outside the New Cairo zone.
    const alexandria = await book(customer, ALEXANDRIA);
    expect(alexandria.status).toBe(400);
    expect(alexandria.body.code).toBe("OUTSIDE_COVERAGE");

    // The customer's Activity follows the market the app is in.
    const history = async (q) =>
      ids((await request(techApp).get(`/api/jobs/customer/history${q}`).set(asCustomer)).body.jobs);
    expect(await history("?country=EG")).toEqual([String(cairoJob._id)]);
    expect(await history("?country=QA")).toEqual([String(dohaJob._id)]);
  });

  test("Egypt's office makes jobs anywhere in Egypt, straight after a restart (18 Dec)", async () => {
    // Egypt is covered by its drawn zone only, as on production: no App
    // Settings rectangle, and nothing has loaded the zones yet.
    await stagingMarketsOpen("EG");
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    const source = await seedSource();
    const at = (pin) => `${pin.lat}, ${pin.lng}`;
    const preview = (pin) =>
      request(adminApp).post("/api/jobs/resolve-location").set(countryGm()).send({ location: at(pin) });
    const create = (name, pin) =>
      request(adminApp)
        .post("/api/jobs")
        .set(countryGm())
        .send({
          clientName: name,
          clientMobileNumber: "+201012345678",
          issue: "Flat tyre",
          location: at(pin),
          dateTime: new Date().toISOString(),
          jobType: "Flat tire",
          source: String(source._id),
        });

    // Inside the New Cairo zone, and in Alexandria, outside every zone.
    expect((await preview(NEW_CAIRO)).status).toBe(200);
    expect((await create("In the zone", NEW_CAIRO)).status).toBe(201);
    expect((await preview(ALEXANDRIA)).status).toBe(200);
    expect((await create("Alexandria", ALEXANDRIA)).status).toBe(201);
    const made = await Job.find({ clientName: { $in: ["In the zone", "Alexandria"] } }).lean();
    expect(made.map((j) => j.countryCode)).toEqual(["EG", "EG"]);

    // Not in a country Sanad does not work in.
    const riyadh = { lat: 24.7136, lng: 46.6753 };
    expect((await preview(riyadh)).status).toBe(422);
    const refused = await create("Riyadh", riyadh);
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("LOCATION_UNRESOLVABLE");

    // The copy the check reads keeps the zone when it is refreshed; it used
    // to refresh from the App Settings rectangles alone and lose it.
    resetServiceAreasSnapshotForTests();
    await ensureServiceAreasSnapshot();
    expect(isInAnyServiceAreaSync(NEW_CAIRO.lat, NEW_CAIRO.lng)).toBe(true);
    expect(isInAnyServiceAreaSync(ALEXANDRIA.lat, ALEXANDRIA.lng)).toBe(false);
  });

  test("an Egypt booking keeps Cairo's hours, and its reminder reads Cairo's clock (18 Dec)", async () => {
    await stagingMarketsOpen("EG");
    const customer = await seedCustomer();
    const asCustomer = bearer(customerToken(customer._id));
    const { localMinutes } = require("../../clicks-shared/utils/qatarBusinessHours");
    // The first instant from tomorrow on when Cairo's clock shows hh:mm.
    const cairoAt = (hour, minute) => {
      const t = new Date(Date.now() + 24 * 60 * 60 * 1000);
      t.setUTCSeconds(0, 0);
      while (localMinutes(t, "Africa/Cairo") !== hour * 60 + minute) {
        t.setTime(t.getTime() + 60 * 1000);
      }
      return t;
    };
    const bookAt = (when) =>
      request(techApp)
        .post("/api/service-requests")
        .set(asCustomer)
        .send({
          service_type: "Battery Change",
          timing: "scheduled",
          scheduled_for: when.toISOString(),
          latitude: NEW_CAIRO.lat,
          longitude: NEW_CAIRO.lng,
          skip_vehicle: true,
        });

    // 05:30 in Cairo is before opening there (in winter it is 06:30 in Doha).
    const early = await bookAt(cairoAt(5, 30));
    expect(early.status).toBe(400);
    expect(early.body.code).toBe("DISPATCH_WINDOW");
    expect(early.body.error).toMatch(/local time/);

    // 21:30 in Cairo is open there (in winter it is 22:30 in Doha, once refused).
    const evening = await bookAt(cairoAt(21, 30));
    expect(evening.status).toBe(201);
    const id = evening.body.service_request.id;
    expect(await ServiceRequest.findById(id).lean()).toMatchObject({ countryCode: "EG" });

    // Moving it follows the same clock.
    const move = (when) =>
      request(techApp)
        .post(`/api/service-requests/${id}/reschedule`)
        .set(asCustomer)
        .send({ scheduled_for: when.toISOString() });
    const tooEarly = await move(cairoAt(5, 45));
    expect(tooEarly.status).toBe(400);
    expect(tooEarly.body.code).toBe("DISPATCH_WINDOW");
    const later = cairoAt(21, 45);
    const moved = await move(later);
    expect(moved.status).toBe(200);

    // The reminder names the time on Cairo's clock.
    const { runServiceBookingSweep } = require("../../clicks-shared/services/serviceBookingSweeper");
    await ServiceRequest.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(id) },
      { $set: { rescheduled_at: new Date(later.getTime() - 2 * 24 * 60 * 60 * 1000) } }
    );
    const sent = [];
    const out = await runServiceBookingSweep({
      now: new Date(later.getTime() - 40 * 60 * 1000),
      notify: async (_customer, type, data) => sent.push({ type, data }),
    });
    expect(out.reminded).toBe(1);
    expect(sent[0].type).toBe("bookingReminder");
    expect(sent[0].data.when).toMatch(/, 9:45 pm$/);
  });

  test("an Egypt technician signs in, signs up and adds a job with an Egyptian number (18 Dec)", async () => {
    await stagingMarketsOpen("EG");
    const { OTPVerification } = require("../../clicks-shared/models");

    // Sign in with the number in every shape the apps send, the old one too.
    await seedTechnician({ countryCode: "EG", email: "eg-phone@test.local", phone: "+201012345678" });
    const signIn = (phone) =>
      request(techApp).post("/api/technicians/login").send({ phone, password: "password123" });
    for (const typed of ["+201012345678", "01012345678", "+01012345678", "1012345678", "00201012345678"]) {
      const res = await signIn(typed);
      expect([typed, res.status]).toEqual([typed, 200]);
    }
    const asTech = bearer((await signIn("01012345678")).body.token);

    // A new applicant with an Egyptian number is filed under Egypt.
    const sent = await request(techApp).post("/api/technicians/otp/send").send({ phone: "01112345678" });
    expect(sent.status).toBe(200);
    expect(sent.body.phone).toBe("+201112345678");
    const code = await OTPVerification.findOne({ phone: "+201112345678", purpose: "registration" }).lean();
    const verified = await request(techApp)
      .post("/api/technicians/otp/verify")
      .send({ phone: "+201112345678", otp: code.otp });
    expect(verified.status).toBe(200);
    const signedUp = await request(techApp)
      .post("/api/technicians/register")
      .field("phone", "+201112345678")
      .field("email", "eg-applicant@test.local")
      .field("firstName", "New")
      .field("lastName", "Applicant")
      .field("password", "password123");
    expect(signedUp.status).toBe(200);
    const applicant = await Technician.findOne({ email: "eg-applicant@test.local" }).lean();
    expect(applicant).toMatchObject({ countryCode: "EG", phone: "+201112345678" });

    // Add job: the customer's number is Egypt's 10 digits, with or without its 0.
    const addJob = (clientMobileNumber, countryCode = "+20") =>
      request(techApp)
        .post("/api/technicians/jobs")
        .set(asTech)
        .send({
          clientName: "Cairo walk-in",
          clientMobileNumber,
          countryCode,
          vehicleMake: "Hyundai",
          vehicleModel: "Elantra",
          issue: "Flat tyre",
          location: `${NEW_CAIRO.lat}, ${NEW_CAIRO.lng}`,
          dateTime: new Date().toISOString(),
          jobType: "Flat Tire",
          price: 300,
        });
    const eight = await addJob("55123456");
    expect(eight.status).toBe(400);
    expect(eight.body.error).toMatch(/10 digits/);
    const made = await addJob("01098765432");
    expect(made.status).toBe(201);
    const job = await Job.findOne({ clientName: "Cairo walk-in" }).lean();
    expect(job).toMatchObject({ countryCode: "EG", clientMobileNumber: "+201098765432" });
  });

  test("Egypt sells no packages and takes no card, whatever the customer holds in Qatar", async () => {
    await stagingMarketsOpen("EG");
    const customer = await seedCustomer();
    const asCustomer = bearer(customerToken(customer._id));
    await SubscriptionPlan.create({
      countryCode: "QA",
      code: "qa-wash",
      name_en: "Qatar wash",
      category: "wash",
      intervals: [{ interval: "month", priceQar: 100, durationMonths: 1, included: [] }],
      active: true,
    });
    const plans = (q) => request(techApp).get(`/api/membership/plans${q}`).set(asCustomer);
    const inQatar = await plans("?country=QA");
    expect(inQatar.body.enabled).toBe(true);
    expect(inQatar.body.plans.map((p) => p.code)).toEqual(["qa-wash"]);
    const inEgypt = await plans("?country=EG");
    expect(inEgypt.body).toMatchObject({ plans: [], enabled: false });

    // The switches the app reads follow the country it says it is in.
    const switches = async (q) => (await request(techApp).get(`/api/launch-flags${q}`)).body;
    const qatar = await switches("");
    expect(await switches("?country=QA")).toEqual(qatar);
    expect(await switches("?country=EG")).toMatchObject({
      customerMembership: false,
      skipcash: false,
      membershipCard: false,
      membershipAutoRenew: false,
      savedCards: false,
    });
    // A country that is not open, or does not exist, is not answered for.
    expect(await switches("?country=AE")).toEqual(qatar);
    expect(await switches("?country=ZZ")).toEqual(qatar);
  });
});

// ===========================================================================
// Head office (Super): zones are drawn, saved as drafts and published; a
// country is entered and paused; the countries are compared.
// ===========================================================================

const { CountryZoneVersion, CoverageMiss } = require("../../clicks-shared/models");

describe("Head office", () => {
  const hq = (method, path, body, headers = superAdmin()) => {
    const req = request(adminApp)[method](`/api/super${path}`).set(headers);
    return body ? req.send(body) : req;
  };
  // New Cairo, drawn by hand as a five-sided shape (not a rectangle).
  const NEW_CAIRO_SHAPE = {
    type: "Polygon",
    coordinates: [
      [
        [31.3, 29.95],
        [31.6, 29.95],
        [31.65, 30.05],
        [31.5, 30.12],
        [31.3, 30.1],
        [31.3, 29.95],
      ],
    ],
  };
  const GIZA = { lat: 30.01, lng: 31.21 }; // in the seeded box, outside this shape

  async function egyptWithNoZone() {
    await registry.seedQatarCountry();
    await Country.create({ ...EGYPT_ROW, active: true, flags: { publicSos: true, publicSignup: true } });
    registry.clearCountryCache();
    resetServiceAreasSnapshotForTests();
  }

  test("only head office gets in", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    for (const [method, path] of [
      ["get", "/comparison"],
      ["get", "/series?metric=jobs"],
      ["get", "/audit"],
      ["get", "/staff"],
      ["get", "/countries/EG/zones"],
      ["post", "/enter-country"],
      ["put", "/countries/EG/zones/eg-new-cairo"],
      ["post", "/countries/EG/zones/eg-new-cairo/publish"],
    ]) {
      const res = await hq(method, path, method === "get" ? null : {}, countryGm());
      expect([method, path, res.status]).toEqual([method, path, 403]);
    }
  });

  test("a draft changes nothing; publishing it decides where customers can book", async () => {
    await egyptWithNoZone();
    const customer = await seedCustomer();

    // No zone, no area: Cairo is simply outside.
    expect((await book(customer, NEW_CAIRO)).body.code).toBe("OUTSIDE_COVERAGE");

    // A bad shape is refused.
    const bad = await hq("put", "/countries/EG/zones/eg-new-cairo", {
      name: "New Cairo",
      draft: { type: "Polygon", coordinates: [[[31.3, 29.95], [31.6, 29.95], [31.3, 29.95]]] },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_ZONE");

    const draft = await hq("put", "/countries/EG/zones/eg-new-cairo", {
      name: "New Cairo",
      draft: NEW_CAIRO_SHAPE,
    });
    expect(draft.status).toBe(200);
    expect(draft.body.zones[0]).toMatchObject({
      id: "eg-new-cairo",
      published: null,
      hasUnpublishedChanges: true,
    });
    // Still outside: a draft is not coverage, and the app is not told about it.
    expect((await book(customer, NEW_CAIRO)).body.code).toBe("OUTSIDE_COVERAGE");
    expect((await publicConfig()).service_areas.map((a) => a.id)).toEqual(["qa"]);

    const published = await hq("post", "/countries/EG/zones/eg-new-cairo/publish");
    expect(published.status).toBe(200);
    expect(published.body.version).toBe(1);
    expect((await countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "services")).country.code).toBe("EG");
    await expect(countryFromPoint(ALEXANDRIA.lat, ALEXANDRIA.lng, "services")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    // The shape is the shape drawn, not the rectangle around it.
    await expect(countryFromPoint(GIZA.lat, GIZA.lng, "services")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    const booked = await book(customer, NEW_CAIRO);
    expect(booked.status).toBe(201);
    expect((await ServiceRequest.findOne({}).lean()).countryCode).toBe("EG");
    // Qatar is covered exactly as before.
    expect((await countryFromPoint(DOHA.lat, DOHA.lng, "sos")).country.code).toBe("QA");
    const cfg = await publicConfig();
    expect(cfg.service_areas.map((a) => a.id).sort()).toEqual(["eg-new-cairo", "qa"]);
    expect(cfg.service_areas.find((a) => a.id === "qa").polygon).toBeUndefined();

    // Pausing the country: a pin in its zone is told the country is closed.
    const paused = await request(adminApp)
      .patch("/api/countries/EG")
      .set(superAdmin())
      .send({ active: false });
    expect(paused.status).toBe(200);
    const other = await seedCustomer({ phone_number: "+97450077777", email: "other2@test.local" });
    const closed = await book(other, NEW_CAIRO);
    expect(closed.status).toBe(403);
    expect(closed.body.code).toBe("COUNTRY_INACTIVE");
    // The booking already made is still there to be finished.
    expect(await ServiceRequest.countDocuments({ countryCode: "EG" })).toBe(1);
  });

  test("an earlier version can be published again; a zone can be taken out of use", async () => {
    await egyptWithNoZone();
    const put = (shape) =>
      hq("put", "/countries/EG/zones/eg-new-cairo", { name: "New Cairo", draft: shape });
    await put(NEW_CAIRO_SHAPE);
    await hq("post", "/countries/EG/zones/eg-new-cairo/publish");

    // Version 2: a much smaller shape that no longer holds the pin.
    const small = {
      type: "Polygon",
      coordinates: [[[31.3, 29.95], [31.32, 29.95], [31.32, 29.97], [31.3, 29.97], [31.3, 29.95]]],
    };
    await put(small);
    expect((await hq("post", "/countries/EG/zones/eg-new-cairo/publish")).body.version).toBe(2);
    await expect(countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "sos")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });

    // Undo: version 1 again. It becomes version 3; nothing is lost.
    const restored = await hq("post", "/countries/EG/zones/eg-new-cairo/restore", { version: 1 });
    expect(restored.status).toBe(200);
    expect(restored.body.version).toBe(3);
    expect((await countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "sos")).country.code).toBe("EG");
    const listed = await hq("get", "/countries/EG/zones");
    expect(listed.body.zones[0].versions.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(await CountryZoneVersion.countDocuments({ countryCode: "EG" })).toBe(3);
    expect((await hq("post", "/countries/EG/zones/eg-new-cairo/restore", { version: 9 })).status).toBe(404);

    const off = await hq("post", "/countries/EG/zones/eg-new-cairo/unpublish");
    expect(off.body.zones[0].published).toBeNull();
    await expect(countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "sos")).rejects.toMatchObject({
      code: "OUTSIDE_COVERAGE",
    });
    // Each step is on the record.
    const actions = (await hq("get", "/audit")).body.entries.map((e) => e.action);
    expect(actions.filter((a) => a === "zone.publish")).toHaveLength(2);
    expect(actions).toEqual(expect.arrayContaining(["zone.draft", "zone.restore", "zone.unpublish"]));
  });

  test("entering a country is written down every time", async () => {
    await twoMarkets();
    expect((await hq("post", "/enter-country", { code: "ZZ" })).status).toBe(404);
    for (let i = 0; i < 2; i += 1) {
      const res = await hq("post", "/enter-country", { code: "EG" });
      expect(res.status).toBe(200);
      expect(res.body.country).toMatchObject({ code: "EG", brandName: "Sanad RSA" });
    }
    const rows = await AdminAuditLog.find({ action: "admin_country_enter" }).lean();
    expect(rows).toHaveLength(2);
    expect(rows[0].changes).toEqual({ country: { from: "QA", to: "EG" } });
    const listed = (await hq("get", "/audit")).body.entries;
    expect(listed[0]).toMatchObject({ action: "admin_country_enter", country: "EG" });
    expect(listed[0].admin_name).toBeTruthy();
  });

  test("refused pins are counted for the nearest country, and the series never mixes money", async () => {
    await twoMarkets();
    const customer = await seedCustomer();
    // Alexandria: outside New Cairo, about 180 km from it.
    expect((await book(customer, ALEXANDRIA)).body.code).toBe("OUTSIDE_COVERAGE");
    // London: outside everything, near no market.
    expect((await book(customer, { lat: 51.5, lng: -0.12 })).body.code).toBe("OUTSIDE_COVERAGE");
    await new Promise((r) => setTimeout(r, 100));
    const misses = await CoverageMiss.find({}).lean();
    expect(misses.map((m) => String(m.countryCode)).sort()).toEqual(["EG", "null"]);
    // Only the place and the kind are kept: nothing about who asked.
    expect(Object.keys(misses[0]).sort()).toEqual(["__v", "_id", "at", "countryCode", "kind", "location"]);

    const table = (await hq("get", "/comparison")).body.countries;
    expect(table.find((c) => c.code === "EG").pins_outside_zone_7d.value).toBe(1);
    expect(table.find((c) => c.code === "QA").pins_outside_zone_7d.value).toBe(0);

    const { source } = await oneCustomerTwoJobs();
    await rawJob({
      customer,
      source,
      countryCode: "EG",
      currency: "EGP",
      legalName: "Sanad RSA",
      ...NEW_CAIRO,
      extra: { job_status: "completed", completed_at: new Date(), paid_at: new Date(), price: 750 },
    });
    const money = await hq("get", "/series?metric=revenue&days=30");
    expect(money.status).toBe(200);
    expect(money.body).toMatchObject({ metric: "revenue", unit: "money", days: 30 });
    const eg = money.body.countries.find((c) => c.code === "EG");
    const qa = money.body.countries.find((c) => c.code === "QA");
    expect(eg.currency).toBe("EGP");
    expect(qa.currency).toBe("QAR");
    expect(eg.points).toHaveLength(30);
    expect(eg.points[29].value).toBe(750);
    expect(qa.points[29].value).toBe(0);
    expect(JSON.stringify(money.body)).not.toMatch(/total/i);

    const jobs = await hq("get", "/series?metric=jobs&days=7");
    expect(jobs.body.countries.find((c) => c.code === "EG").points[6].value).toBe(2);
    expect(jobs.body.countries.find((c) => c.code === "EG").currency).toBeNull();
    expect((await hq("get", "/series?metric=profit")).status).toBe(400);

    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    await seedTechnician({ countryCode: "EG", email: "eg-staff@test.local" });
    const people = (await hq("get", "/staff")).body.countries;
    expect(people.find((c) => c.code === "EG")).toMatchObject({ technicians: 1, dispatchers: 0 });
    expect(people.find((c) => c.code === "EG").country_gms).toHaveLength(1);
    expect(people.find((c) => c.code === "QA").country_gms).toHaveLength(0);
  });
});

// ===========================================================================
// The rest of the data is split by country too: refunds, notifications,
// tickets, fleet vehicles, onboarding records, the audit log and the
// technician activity log.
// ===========================================================================

const {
  Refund,
  Notification,
  ContactUs,
  Vehicle,
  VehicleInsurance,
  CustomerOnboarding,
  TechnicianActivityLog,
} = require("../../clicks-shared/models");
const { clearEventMarketCache } = require("../../clicks-shared/services/eventMarket");

describe("The rest of the data stays in its country", () => {
  const oid = () => new mongoose.Types.ObjectId();
  const now = () => new Date();
  const qatarAdmin = () => bearer(adminToken("Admin", DISPATCHER_ID));

  /**
   * One row per country in each collection, written straight into Mongo and
   * named so it can be recognised in whatever shape a list answers with.
   */
  async function rowsInBothCountries() {
    for (const code of ["QA", "EG"]) {
      const tag = `MARK-${code}`;
      await Vehicle.collection.insertOne({
        countryCode: code,
        make: oid(),
        model: oid(),
        year: 2024,
        plateNumber: `${tag}-PLATE`,
        vinNumber: `${tag}-VIN`,
        color: "White",
        createdAt: now(),
        updatedAt: now(),
      });
      await VehicleInsurance.collection.insertOne({
        countryCode: code,
        make: oid(),
        model: oid(),
        year: 2024,
        color: "White",
        plateNumber: `${tag}-INS-PLATE`,
        vinNumber: `${tag}-INS-VIN`,
        clientName: `${tag} insured`,
        phoneNumber: "+97455500000",
        startDate: now(),
        endDate: new Date(Date.now() + 86400000),
        createdAt: now(),
        updatedAt: now(),
      });
      await Notification.collection.insertOne({
        countryCode: code,
        audience: "admin",
        type: "job.new",
        title: `${tag} notification`,
        body: "",
        data: {},
        read_by: [],
        createdAt: now(),
        updatedAt: now(),
      });
      await ContactUs.collection.insertOne({
        countryCode: code,
        customer_id: null,
        guest_name: `${tag} guest`,
        guest_email: "guest@test.local",
        ticket_number: `CU-${code}-000001`,
        category: "general",
        issue: `${tag} issue`,
        description: `${tag} description`,
        status: "open",
        replies: [],
        createdAt: now(),
        updatedAt: now(),
      });
      await Refund.collection.insertOne({
        countryCode: code,
        kind: "job",
        job_id: oid(),
        amount: 50,
        reason: `${tag} refund`,
        source: "admin",
        method: "manual",
        status: "requested",
        createdAt: now(),
        updatedAt: now(),
      });
      await CustomerOnboarding.collection.insertOne({
        countryCode: code,
        customer_id: oid(),
        status: "account_created",
        customer_name: `${tag} person`,
        phone_number: code === "QA" ? "+97455511111" : "+201011111111",
        notes: [],
        createdAt: now(),
        updatedAt: now(),
      });
      await AdminAuditLog.collection.insertOne({
        countryCode: code,
        admin_id: oid(),
        admin_role: "Admin",
        action: `mark.${code.toLowerCase()}`,
        entity_type: "Job",
        entity_id: oid(),
        changes: { note: `${tag} audit` },
        at: now(),
      });
      await TechnicianActivityLog.collection.insertOne({
        countryCode: code,
        technician_id: oid(),
        technician_name: `${tag} technician`,
        event: "auth.login.success",
        category: "auth",
        outcome: "success",
        message: `${tag} activity`,
        at: now(),
      });
    }
  }

  const LISTS = [
    ["fleet vehicles", "/api/vehicles"],
    ["insurance records", "/api/vehicle-insurance"],
    ["notifications", "/api/notifications"],
    ["contact tickets", "/api/contact-us"],
    ["refunds", "/api/payments/refunds"],
    ["onboarding records", "/api/onboarding"],
    ["the audit log", "/api/admins/audit-log"],
    ["technician activity", "/api/technician-activity"],
  ];

  test("each country's staff see their own rows in every list, and none of the other's", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    await seedStaff({ _id: DISPATCHER_ID, role: "Admin", countryCode: "QA" });
    await rowsInBothCountries();

    for (const [what, path] of LISTS) {
      const egypt = await request(adminApp).get(path).set(countryGm());
      const qatar = await request(adminApp).get(path).set(qatarAdmin());
      expect([what, egypt.status, qatar.status]).toEqual([what, 200, 200]);
      const inEgypt = JSON.stringify(egypt.body);
      const inQatar = JSON.stringify(qatar.body);
      expect([what, "Egypt sees Egypt", inEgypt.includes("MARK-EG") || inEgypt.includes("mark.eg")]).toEqual([
        what,
        "Egypt sees Egypt",
        true,
      ]);
      expect([what, "Egypt sees Qatar", inEgypt.includes("MARK-QA") || inEgypt.includes("mark.qa")]).toEqual([
        what,
        "Egypt sees Qatar",
        false,
      ]);
      expect([what, "Qatar sees Qatar", inQatar.includes("MARK-QA") || inQatar.includes("mark.qa")]).toEqual([
        what,
        "Qatar sees Qatar",
        true,
      ]);
      expect([what, "Qatar sees Egypt", inQatar.includes("MARK-EG") || inQatar.includes("mark.eg")]).toEqual([
        what,
        "Qatar sees Egypt",
        false,
      ]);
    }

    // Rows from before countries have no countryCode: they are Qatar's.
    await Vehicle.collection.updateMany({ countryCode: "QA" }, { $unset: { countryCode: "" } });
    const legacy = JSON.stringify((await request(adminApp).get("/api/vehicles").set(qatarAdmin())).body);
    expect(legacy.includes("MARK-QA")).toBe(true);
  });

  test("a ticket, its alert and a technician's notification are filed under the job's country", async () => {
    await twoMarkets();
    clearEventMarketCache();
    const { customer, qaJob, egJob } = await oneCustomerTwoJobs();
    const asCustomer = bearer(customerToken(customer._id));

    // A contact request about the Egypt job goes to Egypt's staff.
    const sent = await request(techApp)
      .post("/api/contact-us")
      .set(asCustomer)
      .send({ category: "payment", description: "I was charged twice for this job.", job_id: String(egJob._id) });
    expect(sent.status).toBe(201);
    const ticket = await ContactUs.findOne({ customer_id: customer._id }).lean();
    expect(ticket.countryCode).toBe("EG");
    // With no job named, it goes to the country the customer is in.
    const general = await request(techApp)
      .post("/api/contact-us?country=QA")
      .set(asCustomer)
      .send({ category: "general", description: "How do I add a second car to my account?" });
    expect(general.status).toBe(201);
    expect((await ContactUs.findOne({ _id: { $ne: ticket._id } }).lean()).countryCode).toBe("QA");
    // The customer still reads both of their own tickets.
    const mine = await request(techApp).get("/api/contact-us").set(asCustomer);
    expect(JSON.stringify(mine.body)).toContain(ticket.ticket_number);

    // The alert staff get about it is in the same country as the ticket.
    for (let i = 0; i < 40; i += 1) {
      if ((await Notification.countDocuments({ audience: "admin" })) >= 2) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const alerts = await Notification.find({ audience: "admin" }).lean();
    expect(alerts.map((a) => a.countryCode).sort()).toEqual(["EG", "QA"]);

    // A technician's "new job" line is filed under the technician's country,
    // and they can read it.
    const egTech = await seedTechnician({ countryCode: "EG", email: "eg-notify@test.local" });
    const qaTech = await seedTechnician({ countryCode: "QA", email: "qa-notify@test.local" });
    await Job.updateOne({ _id: egJob._id }, { $set: { assignedTechnician: egTech._id, job_status: "assigned" } });
    await Job.updateOne({ _id: qaJob._id }, { $set: { assignedTechnician: qaTech._id, job_status: "assigned" } });
    const notify = techApp.get("notifyAssignedTechnician");
    await notify(egJob._id);
    await notify(qaJob._id);
    for (let i = 0; i < 40; i += 1) {
      if ((await Notification.countDocuments({ audience: "technician" })) >= 2) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const lines = await Notification.find({ audience: "technician" }).lean();
    const byTech = Object.fromEntries(lines.map((l) => [String(l.technician_id), l.countryCode]));
    expect(byTech[String(egTech._id)]).toBe("EG");
    expect(byTech[String(qaTech._id)]).toBe("QA");
    const login = await request(techApp)
      .post("/api/technicians/login")
      .send({ email: "eg-notify@test.local", password: "password123" });
    const list = await request(techApp)
      .get("/api/notifications/technician")
      .set(bearer(login.body.token));
    expect(list.status).toBe(200);
    expect(list.body.notifications).toHaveLength(1);
    expect(list.body.notifications[0].type).toBe("job.assigned");
    // Signing in is on the technician's own country's activity log.
    await new Promise((r) => setTimeout(r, 100));
    const activity = await TechnicianActivityLog.findOne({ technician_id: egTech._id }).lean();
    expect(activity.countryCode).toBe("EG");
  });

  test("what an admin does is filed under the country they were working in", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    // Head office enters Egypt: filed under Egypt.
    await request(adminApp).post("/api/super/enter-country").set(superAdmin()).send({ code: "EG" });
    // Head office opens Egypt's zone list while inside Egypt, then changes a setting.
    await request(adminApp)
      .patch("/api/countries/EG")
      .set({ ...superAdmin(), "X-Country": "EG" })
      .send({ supportPhone: "+201000000001" });
    await new Promise((r) => setTimeout(r, 60));
    const rows = await AdminAuditLog.find({}).lean();
    const filed = Object.fromEntries(rows.map((r) => [r.action, r.countryCode]));
    expect(filed.admin_country_enter).toBe("EG");
    expect(filed["country.update"]).toBe("EG");
    // ("Worked in another country" is written at most once per quarter of an
    // hour per admin and country, and is checked in the isolation tests.)
    // Egypt's GM sees those in their audit log; head office sees them in its own.
    const gmLog = JSON.stringify(
      (await request(adminApp).get("/api/admins/audit-log").set(countryGm())).body
    );
    expect(gmLog).toContain("country.update");
    const hq = (await request(adminApp).get("/api/super/audit").set(superAdmin())).body.entries;
    expect(hq.map((e) => e.action)).toEqual(
      expect.arrayContaining(["admin_country_enter", "country.update"])
    );
  });

  test("a new fleet vehicle belongs to the country of the admin who adds it", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    const { VehicleMake, VehicleModel } = require("../../clicks-shared/models");
    const make = await VehicleMake.create({ makeName: "Toyota-CT", isActive: true });
    const model = await VehicleModel.create({ modelName: "Hilux-CT", makeId: make._id, isActive: true });
    const res = await request(adminApp)
      .post("/api/vehicles")
      .set(countryGm())
      .field("make", String(make._id))
      .field("model", String(model._id))
      .field("year", "2024")
      .field("plateNumber", "EG-12345")
      .field("vinNumber", "VINEG000000000001")
      .field("color", "White");
    expect([200, 201]).toContain(res.status);
    const vehicle = await Vehicle.findOne({ plateNumber: "EG-12345" }).lean();
    expect(vehicle.countryCode).toBe("EG");
  });
});

describe("Amounts name the country's own currency", () => {
  test("a job's total is in the job's currency; staff totals in their country's", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    await seedStaff({ _id: DISPATCHER_ID, role: "Job Dispatcher", countryCode: "QA" });
    const { customer, qaJob, egJob } = await oneCustomerTwoJobs();
    const asCustomer = bearer(customerToken(customer._id));

    // The customer is told each job's price in that job's own currency.
    const priced = async (code) =>
      (
        await request(techApp).get(`/api/jobs/customer/history?country=${code}`).set(asCustomer)
      ).body.jobs.map((j) => [String(j._id), j.pricing.currency]);
    expect(await priced("EG")).toEqual([[String(egJob._id), "EGP"]]);
    expect(await priced("QA")).toEqual([[String(qaJob._id), "QAR"]]);
    // So is the answer to "what is the total of this job".
    const total = async (job) =>
      (await request(techApp).get(`/api/jobs/${job._id}/total`).set(asCustomer)).body.currency;
    expect([await total(egJob), await total(qaJob)]).toEqual(["EGP", "QAR"]);

    // Staff: the day's revenue is named in their own country's currency.
    clearPayloadCache();
    const stats = async (headers) => (await request(adminApp).get("/api/jobs/stats").set(headers)).body;
    expect((await stats(countryGm())).earnings.currency).toBe("EGP");
    // Revenue is for admins (dispatcher QA, 28 Nov): Qatar's currency is
    // checked through a Qatar admin, and a dispatcher gets no earnings.
    const QA_ADMIN_ID = "507f1f77bcf86cd799439046";
    await seedStaff({ _id: QA_ADMIN_ID, role: "Admin", countryCode: "QA" });
    const qatarAdmin = () => bearer(adminToken("Admin", QA_ADMIN_ID));
    expect((await stats(qatarAdmin())).earnings.currency).toBe("QAR");
    expect((await stats(dispatcher())).earnings).toBeUndefined();
    const dashboard = async (headers) =>
      (await request(adminApp).get("/api/dashboard/summary").set(headers)).body;
    const egypt = await dashboard(countryGm());
    const qatar = await dashboard(qatarAdmin());
    expect(JSON.stringify(egypt)).toContain('"currency":"EGP"');
    expect(JSON.stringify(egypt)).not.toContain('"currency":"QAR"');
    expect(JSON.stringify(qatar)).toContain('"currency":"QAR"');
  });

  test("the technician page's ready-written amounts: QR in Qatar, the code elsewhere", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    await seedStaff({ _id: DISPATCHER_ID, role: "Admin", countryCode: "QA" });
    const egTech = await seedTechnician({ countryCode: "EG", email: "eg-money@test.local" });
    const qaTech = await seedTechnician({ countryCode: "QA", email: "qa-money@test.local" });
    const stats = async (tech, headers) =>
      request(adminApp).get(`/api/technicians/${tech._id}/stats`).set(headers);
    const egypt = await stats(egTech, countryGm());
    const qatar = await stats(qaTech, bearer(adminToken("Admin", DISPATCHER_ID)));
    expect([egypt.status, qatar.status]).toEqual([200, 200]);
    expect(JSON.stringify(egypt.body)).toContain("EGP 0");
    expect(JSON.stringify(egypt.body)).not.toContain("QR 0");
    expect(JSON.stringify(qatar.body)).toContain("QR 0");
  });
});

// ===========================================================================
// The last tables: the finance portal's books, technician earnings and
// settlements, free inspections, account deletion requests. And the answers
// about packages and the inspection fee name their currency.
// ===========================================================================

const {
  FinanceUser,
  Vendor,
  FinanceCashMovement,
  TechnicianSettlement,
  TechnicianEarnings,
  TechnicianEarningEntry,
  FreeInspection,
  AccountDeletionRequest,
} = require("../../clicks-shared/models");
const { creditTechnicianForJob } = require("../../clicks-shared/services/technicianCredit");
const freeInspection = require("../../clicks-shared/services/freeInspection");
const { seedFinanceUser } = require("../helpers/seed");
const {
  runInCountryScope: inCountry,
  runUnscoped: everywhere,
} = require("../../clicks-shared/utils/countryContext");

describe("The books, earnings and free inspections stay in their country", () => {
  const today = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

  /** Signs in to the finance portal and returns the headers and the answer. */
  async function financeSignIn(email, password) {
    const res = await request(adminApp).post("/api/finance/auth/login").send({ email, password });
    expect(res.status).toBe(200);
    return { headers: bearer(res.body.accessToken), body: res.body };
  }

  /** Egypt's finance person is made by Egypt's own manager. */
  async function egyptFinance() {
    const made = await request(adminApp).post("/api/finance-users").set(countryGm()).send({
      name: "Egypt Books",
      email: "books-eg@test.local",
      password: "egypt-books-pass-1",
    });
    expect(made.status).toBe(201);
    return financeSignIn("books-eg@test.local", "egypt-books-pass-1");
  }

  /** Qatar's finance person is from before countries: no country on the row. */
  async function qatarFinance() {
    const user = await seedFinanceUser("qatar-books-pass-1");
    await FinanceUser.collection.updateOne({ _id: user._id }, { $unset: { countryCode: "" } });
    return financeSignIn(user.email, "qatar-books-pass-1");
  }

  test("each country's finance portal keeps its own books", async () => {
    await twoMarkets();
    await seedStaff({ _id: GM_ID, role: "Country GM", countryCode: "EG" });
    await seedStaff({ _id: DISPATCHER_ID, role: "Admin", countryCode: "QA" });
    const egypt = await egyptFinance();
    const qatar = await qatarFinance();

    // The portal is told whose books it keeps.
    expect(egypt.body.market).toMatchObject({ code: "EG", currency: "EGP" });
    expect(qatar.body.market).toMatchObject({ code: "QA", currency: "QAR" });
    expect((await FinanceUser.findOne({ email: "books-eg@test.local" }).lean()).countryCode).toBe("EG");

    // Finance people: each country's admins see their own.
    const users = async (headers) =>
      JSON.stringify((await request(adminApp).get("/api/finance-users").set(headers)).body);
    expect(await users(countryGm())).toContain("books-eg@test.local");
    expect(await users(bearer(adminToken("Admin", DISPATCHER_ID)))).not.toContain("books-eg@test.local");
    // The same email cannot be given a second account from another country.
    const again = await request(adminApp)
      .post("/api/finance-users")
      .set(bearer(adminToken("Admin", DISPATCHER_ID)))
      .send({ name: "Copy", email: "books-eg@test.local", password: "another-pass-123" });
    expect(again.status).toBe(409);

    // Suppliers.
    const supplier = (who, name) =>
      request(adminApp).post("/api/finance/vendors").set(who.headers).send({ name });
    expect((await supplier(egypt, "Cairo Batteries")).status).toBe(201);
    expect((await supplier(qatar, "Doha Batteries")).status).toBe(201);
    const suppliers = async (who) =>
      JSON.stringify((await request(adminApp).get("/api/finance/vendors").set(who.headers)).body);
    expect(await suppliers(egypt)).toContain("Cairo Batteries");
    expect(await suppliers(egypt)).not.toContain("Doha Batteries");
    expect(await suppliers(qatar)).toContain("Doha Batteries");
    expect(await suppliers(qatar)).not.toContain("Cairo Batteries");
    expect((await Vendor.findOne({ name: "Cairo Batteries" }).lean()).countryCode).toBe("EG");
    expect((await Vendor.findOne({ name: "Doha Batteries" }).lean()).countryCode).toBe("QA");

    // The cash box.
    const deposit = (who, amount) =>
      request(adminApp)
        .post("/api/finance/cashbox/movements")
        .set(who.headers)
        .send({ type: "deposit", amount, date: today(), reference: `DEP-${amount}` });
    expect((await deposit(egypt, 700)).status).toBe(201);
    expect((await deposit(qatar, 300)).status).toBe(201);
    const cashbox = async (who) =>
      JSON.stringify((await request(adminApp).get("/api/finance/cashbox").set(who.headers)).body);
    expect(await cashbox(egypt)).toContain("DEP-700");
    expect(await cashbox(egypt)).not.toContain("DEP-300");
    expect(await cashbox(qatar)).toContain("DEP-300");
    expect(await cashbox(qatar)).not.toContain("DEP-700");
    expect(
      (await FinanceCashMovement.find({}).lean()).map((m) => [m.amount, m.countryCode]).sort()
    ).toEqual([
      [300, "QA"],
      [700, "EG"],
    ]);

    // Settlements: only with the country's own technicians.
    const egTech = await seedTechnician({ countryCode: "EG", email: "eg-settle@test.local" });
    const qaTech = await seedTechnician({ countryCode: "QA", email: "qa-settle@test.local" });
    const settle = (who, technician) =>
      request(adminApp)
        .post("/api/finance/settlements")
        .set(who.headers)
        .send({ technician_id: technician._id, period_from: today(), period_to: today() });
    expect((await settle(egypt, egTech)).status).toBe(201);
    expect((await settle(qatar, qaTech)).status).toBe(201);
    expect((await settle(egypt, qaTech)).status).not.toBe(201);
    expect((await settle(qatar, egTech)).status).not.toBe(201);
    const settlements = async (who) =>
      (await request(adminApp).get("/api/finance/settlements").set(who.headers)).body.settlements.map(
        (s) => String(s.technician._id)
      );
    expect(await settlements(egypt)).toEqual([String(egTech._id)]);
    expect(await settlements(qatar)).toEqual([String(qaTech._id)]);
    expect(
      (await TechnicianSettlement.find({}).lean()).map((s) => s.countryCode).sort()
    ).toEqual(["EG", "QA"]);
  });

  test("a technician's earnings are filed under the technician's country, one row each", async () => {
    await twoMarkets();
    clearEventMarketCache();
    const source = await seedSource();
    const egTech = await seedTechnician({ countryCode: "EG", email: "eg-earn@test.local" });
    const qaTech = await seedTechnician({ countryCode: "QA", email: "qa-earn@test.local" });
    const done = async (technician, countryCode, currency) => {
      const job = await seedCompletedJob({ technician, source, price: 250 });
      await Job.collection.updateOne({ _id: job._id }, { $set: { countryCode, currency } });
      return Job.findById(job._id);
    };
    // Credited with nobody's country in force (a customer's payment, a sweeper).
    expect((await creditTechnicianForJob(await done(egTech, "EG", "EGP"))).credited).toBe(true);
    expect((await creditTechnicianForJob(await done(qaTech, "QA", "QAR"))).credited).toBe(true);

    const filed = async (Model) =>
      Object.fromEntries(
        (await Model.find({}).lean()).map((r) => [String(r.technician_id), r.countryCode])
      );
    expect(await filed(TechnicianEarnings)).toEqual({
      [String(egTech._id)]: "EG",
      [String(qaTech._id)]: "QA",
    });
    expect(await filed(TechnicianEarningEntry)).toEqual({
      [String(egTech._id)]: "EG",
      [String(qaTech._id)]: "QA",
    });

    // Read from inside a country: only that country's.
    const seenFrom = async (code) =>
      (await inCountry(code, () => TechnicianEarnings.find({}).lean())).map((r) =>
        String(r.technician_id)
      );
    expect(await seenFrom("EG")).toEqual([String(egTech._id)]);
    expect(await seenFrom("QA")).toEqual([String(qaTech._id)]);
    // A row from before countries is Qatar's.
    await TechnicianEarnings.collection.updateOne(
      { technician_id: qaTech._id },
      { $unset: { countryCode: "" } }
    );
    expect(await seenFrom("QA")).toEqual([String(qaTech._id)]);
    expect(await seenFrom("EG")).toEqual([String(egTech._id)]);

    // A write always finds the technician's one row, wherever it comes from:
    // it can never start a second one.
    await inCountry("EG", () =>
      TechnicianEarnings.findOneAndUpdate(
        { technician_id: qaTech._id },
        { $inc: { "performance.total_cancelled_jobs": 1 } },
        { upsert: true }
      )
    );
    expect(await TechnicianEarnings.countDocuments({ technician_id: qaTech._id })).toBe(1);

    // The technician reads their own earnings.
    const login = await request(techApp)
      .post("/api/technicians/login")
      .send({ email: "eg-earn@test.local", password: "password123" });
    expect(login.status).toBe(200);
    const mine = await everywhere(() => TechnicianEarnings.findOne({ technician_id: egTech._id }).lean());
    expect(mine.total_earned).toBe(250);
  });

  test("a free inspection belongs to the country that offered it", async () => {
    await twoMarkets();
    const customer = await seedCustomer();
    const qatar = await registry.getCountry("QA");
    const egypt = await registry.getCountry("EG");
    const when = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    when.setUTCHours(8, 0, 0, 0); // 11:00 in Doha

    const offered = await inCountry(qatar, () =>
      freeInspection.propose({
        customer,
        actor: { id: DISPATCHER_ID },
        scheduledFor: when.toISOString(),
      })
    );
    expect(offered).toBeTruthy();
    expect((await FreeInspection.findOne({ customer_id: customer._id }).lean()).countryCode).toBe("QA");

    // Egypt's staff do not see it, and cannot make a second offer.
    expect(await inCountry(egypt, () => freeInspection.staffView(customer._id))).toBeNull();
    await expect(
      inCountry(egypt, () =>
        freeInspection.propose({
          customer,
          actor: { id: GM_ID },
          scheduledFor: when.toISOString(),
        })
      )
    ).rejects.toMatchObject({ code: "INSPECTION_OTHER_COUNTRY" });
    expect(await FreeInspection.countDocuments({})).toBe(1);

    // The customer sees it wherever the app is, and confirms it in Qatar only.
    expect(await freeInspection.customerView(customer._id)).toBeTruthy();
    await countryFromPoint(NEW_CAIRO.lat, NEW_CAIRO.lng, "services");
    await expect(
      freeInspection.confirm({
        customerId: customer._id,
        latitude: NEW_CAIRO.lat,
        longitude: NEW_CAIRO.lng,
        address: "New Cairo",
      })
    ).rejects.toMatchObject({ code: "INSPECTION_OTHER_COUNTRY" });
    const confirmed = await freeInspection.confirm({
      customerId: customer._id,
      latitude: DOHA.lat,
      longitude: DOHA.lng,
      address: "Doha",
    });
    expect(confirmed.created).toBe(true);
    expect(confirmed.serviceRequest.countryCode || "QA").toBe("QA");
  });

  test("an account deletion request is filed under the website's country", async () => {
    await twoMarkets();
    const sent = await request(adminApp)
      .post("/api/account-deletion/public")
      .send({ name: "Someone", phone: "+97455512345" });
    expect(sent.status).toBe(201);
    expect((await AccountDeletionRequest.findOne({}).lean()).countryCode).toBe("QA");
    // Nothing is listed across countries.
    expect(await inCountry("EG", () => AccountDeletionRequest.countDocuments({}))).toBe(0);
    expect(await inCountry("QA", () => AccountDeletionRequest.countDocuments({}))).toBe(1);
  });

  test("package prices name their currency", async () => {
    await stagingMarketsOpen("EG");
    const customer = await seedCustomer();
    const asCustomer = bearer(customerToken(customer._id));
    await SubscriptionPlan.create({
      countryCode: "QA",
      code: "qa-wash-2",
      name_en: "Qatar wash",
      category: "wash",
      intervals: [{ interval: "month", priceQar: 100, durationMonths: 1, included: [] }],
      active: true,
    });
    const plans = await request(techApp).get("/api/membership/plans?country=QA").set(asCustomer);
    expect(plans.body.plans.map((p) => [p.code, p.currency])).toEqual([["qa-wash-2", "QAR"]]);
  });
});

// ===========================================================================
// One brand, three countries. Each country has its own admin and its own
// finance; head office (Super Admin) is for all of them.
// ===========================================================================

describe("Each country runs itself; head office is for all", () => {
  const AE_ADMIN_ID = "507f1f77bcf86cd799439044";
  const egyptAdmin = () => bearer(adminToken("Admin", GM_ID));
  const emiratesAdmin = () => bearer(adminToken("Admin", AE_ADMIN_ID));
  const qatarAdmin = () => bearer(adminToken("Admin", DISPATCHER_ID));
  const person = (extra) => ({
    firstName: "New",
    lastName: "Person",
    email: `person-${Math.random().toString(36).slice(2)}@test.local`,
    phone: "+201012345678",
    password: "password-123",
    ...extra,
  });

  async function threeCountries() {
    await stagingMarketsOpen("EG", "AE");
    await seedStaff({ _id: GM_ID, role: "Admin", countryCode: "EG" });
    await seedStaff({ _id: AE_ADMIN_ID, role: "Admin", countryCode: "AE" });
    await seedStaff({ _id: DISPATCHER_ID, role: "Admin", countryCode: "QA" });
    const customer = await seedCustomer();
    const source = await seedSource();
    const job = (countryCode, currency, pin) =>
      rawJob({ customer, source, countryCode, currency, legalName: "Sanad RSA", ...pin });
    return {
      qa: await job("QA", "QAR", DOHA),
      eg: await job("EG", "EGP", NEW_CAIRO),
      ae: await job("AE", "AED", ABU_DHABI),
    };
  }

  test("the brand is Sanad RSA in every country, and each is known by its own name", async () => {
    await stagingMarketsOpen("EG", "AE");
    const config = await publicConfig("");
    expect(config.markets.map((m) => [m.code, m.brand_name, m.name.en]).sort()).toEqual([
      ["AE", "Sanad RSA", "United Arab Emirates"],
      ["EG", "Sanad RSA", "Egypt"],
      ["QA", "Sanad RSA", "Qatar"],
    ]);
    const rows = (await request(adminApp).get("/api/super/comparison").set(superAdmin())).body.countries;
    expect(rows.map((r) => [r.code, r.name, r.brandName]).sort()).toEqual([
      ["AE", "United Arab Emirates", "Sanad RSA"],
      ["EG", "Egypt", "Sanad RSA"],
      ["QA", "Qatar", "Sanad RSA"],
    ]);
  });

  test("a country's admin runs that country's operations, and only that country's", async () => {
    const jobs = await threeCountries();
    clearPayloadCache();

    // Each admin's job list is their own country's.
    expect(ids((await listJobs(egyptAdmin())).body.jobs)).toEqual([String(jobs.eg._id)]);
    expect(ids((await listJobs(emiratesAdmin())).body.jobs)).toEqual([String(jobs.ae._id)]);
    expect(ids((await listJobs(qatarAdmin())).body.jobs)).toEqual([String(jobs.qa._id)]);
    // Asking for a country the login does not have is refused, and another
    // country's job cannot be opened by its address.
    const asking = await listJobs({ ...egyptAdmin(), "X-Country": "QA" });
    expect([asking.status, asking.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);
    const peek = await request(adminApp).get(`/api/jobs/${jobs.qa._id}`).set(egyptAdmin());
    expect(peek.status).toBe(403);
    expect(peek.body.code).toBe("COUNTRY_FORBIDDEN");
    // Head office's pages are not theirs.
    expect((await request(adminApp).get("/api/super/comparison").set(egyptAdmin())).status).toBe(403);
    expect((await request(adminApp).get("/api/super/staff").set(emiratesAdmin())).status).toBe(403);

    // They build their own team: new staff join their country.
    const hired = await request(adminApp)
      .post("/api/admins")
      .set(egyptAdmin())
      .send(person({ role: "Job Dispatcher", email: "eg-dispatch@test.local" }));
    expect(hired.status).toBe(201);
    expect((await Admin.findOne({ email: "eg-dispatch@test.local" }).lean()).countryCode).toBe("EG");
    // Not in another country, and not into head office.
    const elsewhere = await request(adminApp)
      .post("/api/admins")
      .set(egyptAdmin())
      .send(person({ role: "Job Dispatcher", countryCode: "QA" }));
    expect([elsewhere.status, elsewhere.body.code]).toEqual([403, "COUNTRY_FORBIDDEN"]);
    const headOffice = await request(adminApp)
      .post("/api/admins")
      .set(egyptAdmin())
      .send(person({ role: "Super Admin" }));
    expect([headOffice.status, headOffice.body.code]).toEqual([403, "ROLE_NOT_ALLOWED"]);
    // Each admin's staff list is their own country's.
    const staffOf = async (headers) =>
      (await request(adminApp).get("/api/admins?limit=50").set(headers)).body.admins.map((a) => a.email);
    expect(await staffOf(egyptAdmin())).toContain("eg-dispatch@test.local");
    expect(await staffOf(emiratesAdmin())).not.toContain("eg-dispatch@test.local");
    expect(await staffOf(qatarAdmin())).not.toContain("eg-dispatch@test.local");
  });

  test("each country has its own finance team, and head office can set one up", async () => {
    await threeCountries();
    // The finance portal lists finished jobs.
    await Job.collection.updateMany(
      {},
      { $set: { job_status: "completed", completed_at: new Date(), payment_status: "paid", payment_method: "cash" } }
    );
    const finance = (headers, extra) =>
      request(adminApp)
        .post("/api/finance-users")
        .set(headers)
        .send({ name: "Books", password: "books-password-1", ...extra });

    // A country's admin adds finance people for their own country.
    expect((await finance(egyptAdmin(), { email: "books-eg@test.local" })).status).toBe(201);
    const refused = await finance(egyptAdmin(), { email: "books-x@test.local", countryCode: "QA" });
    expect([refused.status, refused.body.code]).toEqual([403, "COUNTRY_FORBIDDEN"]);
    // Head office adds one for any country, by naming it.
    expect((await finance(superAdmin(), { email: "books-ae@test.local", countryCode: "AE" })).status).toBe(201);
    const none = await finance(superAdmin(), { email: "books-zz@test.local", countryCode: "ZZ" });
    expect([none.status, none.body.code]).toEqual([400, "COUNTRY_NOT_FOUND"]);
    const filed = Object.fromEntries(
      (await FinanceUser.find({}).lean()).map((u) => [u.email, u.countryCode])
    );
    expect(filed).toEqual({ "books-eg@test.local": "EG", "books-ae@test.local": "AE" });

    // Each signs in to their own country's books, in its own money.
    const signIn = async (email) =>
      (
        await request(adminApp)
          .post("/api/finance/auth/login")
          .send({ email, password: "books-password-1" })
      ).body;
    const egypt = await signIn("books-eg@test.local");
    const emirates = await signIn("books-ae@test.local");
    expect(egypt.market).toMatchObject({ code: "EG", currency: "EGP", name: { en: "Egypt" } });
    expect(emirates.market).toMatchObject({ code: "AE", currency: "AED" });
    clearPayloadCache();
    const jobsOf = async (who) =>
      (await request(adminApp).get("/api/finance/jobs").set(bearer(who.accessToken))).body;
    const inEgypt = JSON.stringify(await jobsOf(egypt));
    const inEmirates = JSON.stringify(await jobsOf(emirates));
    expect(inEgypt).toContain("Client EG");
    expect(inEgypt).not.toContain("Client AE");
    expect(inEgypt).not.toContain("Client QA");
    expect(inEmirates).toContain("Client AE");
    expect(inEmirates).not.toContain("Client EG");

    // Head office sees who runs each country.
    const staff = (await request(adminApp).get("/api/super/staff").set(superAdmin())).body.countries;
    const of = (code) => staff.find((c) => c.code === code);
    expect(of("EG").admins).toHaveLength(1);
    expect(of("EG").finance_users.map((u) => u.email)).toEqual(["books-eg@test.local"]);
    expect(of("AE").finance_users.map((u) => u.email)).toEqual(["books-ae@test.local"]);
    expect(of("QA").finance_users).toEqual([]);
  });

  test("head office is for all: it sees every country and works inside any of them", async () => {
    const jobs = await threeCountries();
    clearPayloadCache();
    for (const [code, job] of [
      ["QA", jobs.qa],
      ["EG", jobs.eg],
      ["AE", jobs.ae],
    ]) {
      const entered = await request(adminApp)
        .post("/api/super/enter-country")
        .set(superAdmin())
        .send({ code });
      expect([code, entered.status]).toEqual([code, 200]);
      const inside = await listJobs({ ...superAdmin(), "X-Country": code });
      expect([code, ids(inside.body.jobs)]).toEqual([code, [String(job._id)]]);
    }
  });
});
