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
  brandName: "Sanad Egypt",
  legalName: "Sanad Egypt",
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
    ]);
  });
});
