/**
 * Admin-controlled customer phone countries and service areas.
 *
 *  - phone_countries: which countries' numbers customers may register and get
 *    codes on. Default (no setting) is Qatar only, as before.
 *  - service_areas: where customers may request SOS / book services. Default is
 *    Qatar, as before.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const { seedCustomer, seedAdmin, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const {
  Customer,
  OTPVerification,
  OpsSetting,
  AdminAuditLog,
  SOSRequest,
  ServiceRequest,
} = require("../../clicks-shared/models");
const {
  clearOpsSettingsCache,
  validateServiceAreas,
  validatePhoneCountries,
  envPhonePolicy,
} = require("../../clicks-shared/services/opsSettings");
const { phoneAllowedByPolicy, normalizePhoneE164 } = require("../../clicks-shared/utils/phone");
const {
  checkServiceArea,
  resetServiceAreasSnapshotForTests,
} = require("../../clicks-shared/utils/serviceAreas");
const { countryForPhone, DIAL_CODES } = require("../../clicks-shared/utils/countries");
const { parseJobLocation } = require("../../clicks-shared/utils/parseJobLocation");

const RIYADH = { lat: 24.7136, lng: 46.6753 };
const LONDON = { lat: 51.5074, lng: -0.1278 };
const UK_PHONE = "+447700900123";

let adminApp;
let techApp;
let server;
let baseUrl;
const openSockets = [];

beforeAll(async () => {
  delete process.env.OTP_ALLOWED_PREFIXES;
  await connectTestDb();
  await SOSRequest.init();
  await ServiceRequest.init();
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
  await seedAdmin();
});

const superAdmin = () => bearer(adminToken("Super Admin"));
const putSettings = (body) => request(adminApp).put("/api/ops-settings").set(superAdmin()).send(body);
const publicConfig = async () => (await request(techApp).get("/api/config/public")).body;
const sendOtp = (phone) => request(techApp).post("/api/customers/otp/send").send({ phone_number: phone });

const SAUDI = {
  id: "sa",
  name: "Saudi Arabia",
  country: "SA",
  bounds: { minLat: 16.3, maxLat: 32.2, minLng: 34.5, maxLng: 55.7 },
  sos: true,
  services: true,
};
const QATAR = {
  id: "qa",
  name: "Qatar",
  country: "QA",
  bounds: { minLat: 24.4, maxLat: 26.4, minLng: 50.6, maxLng: 51.75 },
  sos: true,
  services: true,
};

describe("customer phone countries", () => {
  test("default is Qatar only: a UK number cannot get a code", async () => {
    const res = await sendOtp(UK_PHONE);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("PHONE_COUNTRY_NOT_SUPPORTED");
    expect((await sendOtp("+97455512345")).status).toBe(200);

    const cfg = await publicConfig();
    expect(cfg.phone_countries).toEqual({
      mode: "list",
      countries: [{ dial_code: "+974", iso: "QA", name: "Qatar" }],
    });
    expect(cfg.otp_allowed_prefixes).toEqual(["+974"]);
  });

  test("admin adds the UK: a UK number registers, logs in, and resets its password", async () => {
    const put = await putSettings({ phone_countries: { mode: "list", codes: ["+974", "+44"] } });
    expect(put.status).toBe(200);
    expect(put.body.settings.phone_countries).toMatchObject({
      value: { mode: "list", codes: ["+974", "+44"] },
      source: "admin",
    });

    expect((await sendOtp(UK_PHONE)).status).toBe(200);
    expect((await sendOtp("+33612345678")).body.code).toBe("PHONE_COUNTRY_NOT_SUPPORTED");

    const rec = await OTPVerification.findOne({ phone: UK_PHONE, purpose: "registration" });
    await request(techApp).post("/api/customers/otp/verify").send({ phone_number: UK_PHONE, otp: rec.otp });
    const reg = await request(techApp).post("/api/customers/register").send({
      phone_number: UK_PHONE,
      first_name: "Emma",
      last_name: "Clarke",
      email: "emma@example.com",
      password: "password123",
      otp: rec.otp,
    });
    expect(reg.status).toBe(201);
    expect((await Customer.findOne({ email: "emma@example.com" })).phone_number).toBe(UK_PHONE);

    // "0044..." and spaces are the same number.
    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: "0044 7700 900123", password: "password123" });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();

    const forgot = await request(techApp)
      .post("/api/customers/forgot-password")
      .send({ phone_number: UK_PHONE });
    expect(forgot.status).toBe(200);
    expect(await OTPVerification.countDocuments({ phone: UK_PHONE, purpose: "password_reset" })).toBe(1);

    const cfg = await publicConfig();
    expect(cfg.phone_countries.countries.map((c) => c.dial_code)).toEqual(["+974", "+44"]);
    expect(cfg.phone_countries.countries[1]).toMatchObject({ iso: "GB", name: "United Kingdom" });
  });

  test("a foreign number never matches a Qatar account with the same last 8 digits", async () => {
    await putSettings({ phone_countries: { mode: "all" } });
    await seedCustomer({ phone_number: "+97455512345" });
    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: "+4455512345", password: "password123" });
    expect(login.status).not.toBe(200);
  });

  test('"all countries" accepts any well-formed number and refuses malformed ones', async () => {
    expect((await putSettings({ phone_countries: { mode: "all" } })).status).toBe(200);
    expect((await sendOtp("+923001234567")).status).toBe(200);
    expect((await sendOtp("+12")).body.code).toBe("PHONE_COUNTRY_NOT_SUPPORTED");
    expect((await sendOtp("0501234567")).body.code).toBe("PHONE_COUNTRY_NOT_SUPPORTED");

    const cfg = await publicConfig();
    expect(cfg.phone_countries.mode).toBe("all");
    expect(cfg.phone_countries.countries.length).toBe(DIAL_CODES.length);
    expect(cfg.otp_allowed_prefixes).toEqual(["+"]);
  });

  test("clearing the setting goes back to Qatar only", async () => {
    await putSettings({ phone_countries: { mode: "all" } });
    const cleared = await putSettings({ phone_countries: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.settings.phone_countries.value).toEqual({ mode: "list", codes: ["+974"] });
    expect((await sendOtp(UK_PHONE)).body.code).toBe("PHONE_COUNTRY_NOT_SUPPORTED");
  });

  test.each([
    ["an empty list", { mode: "list", codes: [] }, /at least one country/i],
    ["an unknown code", { mode: "list", codes: ["+974", "+999"] }, /Unknown country codes: \+999/],
    ["an unknown mode", { mode: "everyone" }, /mode must be/],
  ])("refuses %s", async (_label, value, pattern) => {
    const res = await putSettings({ phone_countries: value });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_PHONE_COUNTRIES");
    expect(res.body.message).toMatch(pattern);
    expect(await OpsSetting.countDocuments({ key: "phone_countries" })).toBe(0);
  });

  test("pure rules: policy matching, 00 prefix, env fallback, catalog lookup", () => {
    expect(phoneAllowedByPolicy("+447700900123", { mode: "list", codes: ["+44"] })).toBe(true);
    expect(phoneAllowedByPolicy("+447700900123", { mode: "list", codes: ["+974"] })).toBe(false);
    expect(phoneAllowedByPolicy("55512345", { mode: "list", codes: ["+974"] })).toBe(true);
    expect(phoneAllowedByPolicy("+0447700900123", { mode: "all" })).toBe(false);
    expect(normalizePhoneE164("0044 7700-900123")).toBe("+447700900123");
    expect(envPhonePolicy({ OTP_ALLOWED_PREFIXES: "+974, 971" })).toEqual({
      mode: "list",
      codes: ["+974", "+971"],
    });
    expect(envPhonePolicy({ OTP_ALLOWED_PREFIXES: "+" })).toEqual({ mode: "all", codes: [] });
    expect(countryForPhone("+97455512345")).toMatchObject({ iso: "QA" });
    expect(countryForPhone("+12025550123")).toMatchObject({ dial_code: "+1" });
    expect(countryForPhone("+9999")).toBeNull();
    expect(new Set(DIAL_CODES.map((c) => c.dial_code)).size).toBe(DIAL_CODES.length);
    expect(validatePhoneCountries(null)).toEqual({ ok: true, value: null });
  });
});

describe("service areas", () => {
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

  test("default is Qatar: Doha is covered, Riyadh is not", async () => {
    const customer = await seedCustomer();
    expect((await book(customer, { lat: JOB_LAT, lng: JOB_LNG })).status).toBe(201);
    const out = await book(customer, RIYADH);
    expect(out.status).toBe(400);
    expect(out.body.code).toBe("OUTSIDE_COVERAGE");

    const sos = await createSos(customer, RIYADH);
    expect(sos.ok).toBe(false);
    expect(sos.payload.code).toBe("OUTSIDE_COVERAGE");

    const cfg = await publicConfig();
    expect(cfg.service_areas).toEqual([QATAR]);
    expect(cfg.coverage).toEqual({ country: "QA", bounds: QATAR.bounds });
  });

  test("admin adds Saudi Arabia: SOS and bookings work in Riyadh, London is still out", async () => {
    const put = await putSettings({ service_areas: [QATAR, SAUDI] });
    expect(put.status).toBe(200);
    expect(put.body.settings.service_areas.source).toBe("admin");

    const customer = await seedCustomer();
    const sos = await createSos(customer, RIYADH);
    expect(sos.ok).toBe(true);
    expect(sos.payload.status).toBe("pending");

    const other = await seedCustomer({
      email: `sa-${Date.now()}@test.local`,
      phone_number: `+97450${String(Date.now()).slice(-6)}`,
    });
    expect((await book(other, RIYADH)).status).toBe(201);
    expect((await book(other, LONDON)).body.code).toBe("OUTSIDE_COVERAGE");

    const audit = await AdminAuditLog.findOne({ action: "ops_settings.update" });
    expect(audit).not.toBeNull();
  });

  test("an area can have SOS off while bookings stay on", async () => {
    await putSettings({ service_areas: [QATAR, { ...SAUDI, sos: false }] });
    const customer = await seedCustomer();

    const sos = await createSos(customer, RIYADH);
    expect(sos.ok).toBe(false);
    expect(sos.payload.code).toBe("SERVICE_NOT_AVAILABLE_IN_AREA");
    expect(sos.payload.message).toMatch(/SOS is not available in Saudi Arabia yet/);

    expect((await book(customer, RIYADH)).status).toBe(201);
  });

  test("SOS can be switched off in Qatar itself", async () => {
    await putSettings({ service_areas: [{ ...QATAR, sos: false }] });
    const customer = await seedCustomer();
    const sos = await createSos(customer, { lat: JOB_LAT, lng: JOB_LNG });
    expect(sos.ok).toBe(false);
    expect(sos.payload.code).toBe("SERVICE_NOT_AVAILABLE_IN_AREA");
  });

  test("an empty list or null goes back to Qatar (never 'no coverage anywhere')", async () => {
    await putSettings({ service_areas: [QATAR, SAUDI] });
    const cleared = await putSettings({ service_areas: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.settings.service_areas).toMatchObject({ source: "default", value: [QATAR] });
    const customer = await seedCustomer();
    expect((await book(customer, RIYADH)).body.code).toBe("OUTSIDE_COVERAGE");
    expect((await book(customer, { lat: JOB_LAT, lng: JOB_LNG })).status).toBe(201);
  });

  test("a dispatcher's job location in a new area is accepted once the area exists", async () => {
    const pin = `${RIYADH.lat}, ${RIYADH.lng}`;
    expect(parseJobLocation(pin)).toBeNull();
    await putSettings({ service_areas: [QATAR, SAUDI] });
    const customer = await seedCustomer();
    await book(customer, RIYADH); // any coverage check loads the areas
    expect(parseJobLocation(pin)).toEqual({ lat: RIYADH.lat, lng: RIYADH.lng });
    expect(parseJobLocation(`${LONDON.lat}, ${LONDON.lng}`)).toBeNull();
  });

  test.each([
    ["south above north", [{ ...SAUDI, bounds: { ...SAUDI.bounds, minLat: 40 } }], /south must be below north/],
    ["a latitude out of range", [{ ...SAUDI, bounds: { ...SAUDI.bounds, maxLat: 120 } }], /latitude is -90\.\.90/],
    ["a missing name", [{ ...SAUDI, name: " " }], /needs a name/],
    ["a duplicate id", [QATAR, { ...SAUDI, id: "qa" }], /share the id "qa"/],
    ["a bad id", [{ ...SAUDI, id: "Saudi Arabia" }], /id must be lowercase/],
    ["non-numeric bounds", [{ ...SAUDI, bounds: { minLat: "x" } }], /must be numbers/],
  ])("refuses %s", async (_label, value, pattern) => {
    const res = await putSettings({ service_areas: value });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_SERVICE_AREAS");
    expect(res.body.message).toMatch(pattern);
    expect(await OpsSetting.countDocuments({ key: "service_areas" })).toBe(0);
  });

  test("pure rules: overlap, switches, bad input", () => {
    const areas = [
      { ...QATAR, sos: false },
      { id: "bh", name: "Bahrain", bounds: { minLat: 25.5, maxLat: 26.4, minLng: 50.3, maxLng: 50.9 }, sos: true, services: false },
    ];
    // In both rectangles: the one with SOS on wins.
    expect(checkServiceArea(areas, 26.0, 50.7, "sos")).toMatchObject({ ok: true, area: { id: "bh" } });
    expect(checkServiceArea(areas, 25.3, 51.5, "sos")).toMatchObject({
      ok: false,
      code: "SERVICE_NOT_AVAILABLE_IN_AREA",
    });
    expect(checkServiceArea(areas, 25.3, 51.5, "services").ok).toBe(true);
    expect(checkServiceArea(areas, "x", 51.5, "sos").code).toBe("OUTSIDE_COVERAGE");
    expect(validateServiceAreas([{ ...QATAR, sos: "yes" }]).value[0].sos).toBe(false);
  });
});

describe("admin access", () => {
  test("meta lists the countries and area presets", async () => {
    const res = await request(adminApp).get("/api/ops-settings/meta").set(superAdmin());
    expect(res.status).toBe(200);
    expect(res.body.dial_codes[0]).toEqual({ dial_code: "+974", iso: "QA", name: "Qatar" });
    expect(res.body.service_area_presets.map((p) => p.id)).toEqual(["qa", "sa", "ae", "bh", "kw", "om"]);
  });

  test("dispatchers cannot change these settings", async () => {
    await seedAdmin({ _id: "507f1f77bcf86cd799439022", role: "Job Dispatcher" });
    const res = await request(adminApp)
      .put("/api/ops-settings")
      .set(bearer(adminToken("Job Dispatcher", "507f1f77bcf86cd799439022")))
      .send({ phone_countries: { mode: "all" } });
    expect(res.status).toBe(403);
  });

  test("the existing settings (support number, on-call) still work alongside", async () => {
    const res = await putSettings({ support_phone: "+97470919191", phone_countries: { mode: "all" } });
    expect(res.status).toBe(200);
    expect(res.body.settings.support_phone.value).toBe("+97470919191");
    expect(res.body.settings.phone_countries.value.mode).toBe("all");
  });
});
