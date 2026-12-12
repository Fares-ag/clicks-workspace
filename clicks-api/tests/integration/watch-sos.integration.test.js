/**
 * The customer's watch (Wear OS, Apple Watch):
 *   POST /api/sos          creates an SOS over plain HTTP, by the same handler
 *                          as the `createSOS` socket event;
 *   GET  /api/watch/state  the small status answer the watch screens are
 *                          drawn from.
 * The contract is in docs/specs/watch-sos/API.md.
 */
const request = require("supertest");
const { SOSRequest, Job, Technician } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { connectSocket, listenServer, closeServer, disconnectAll } = require("../helpers/socket");
const {
  seedCustomer,
  seedCustomerVehicle,
  seedCustomerJob,
  seedTechnician,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { customerToken, bearer } = require("../helpers/tokens");

const NEW_CAIRO = { lat: 30.03, lng: 31.47 };

let server;
let baseUrl;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
  await SOSRequest.init();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ server } = await createTechAppWithSocket());
  ({ baseUrl } = await listenServer(server));
});

afterAll(async () => {
  disconnectAll(openSockets);
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

function createSos(customer, body) {
  return request(baseUrl)
    .post("/api/sos")
    .set(bearer(customerToken(customer._id)))
    .send(body);
}

function watchState(customer) {
  return request(baseUrl)
    .get("/api/watch/state")
    .set(bearer(customerToken(customer._id)));
}

const fromWatch = (extra = {}) => ({
  latitude: JOB_LAT,
  longitude: JOB_LNG,
  skip_vehicle: true,
  accuracy_m: 8,
  fix_time: new Date().toISOString(),
  location_source: "gps",
  created_via: "wear_os",
  client_request_id: `watch-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
  ...extra,
});

describe("POST /api/sos", () => {
  test("a watch creates an SOS, and the customer's phone and dispatch hear of it", async () => {
    const customer = await seedCustomer();
    const phone = await connectSocket({
      baseUrl,
      namespace: "/customer",
      token: customerToken(customer._id),
    });
    openSockets.push(phone);
    phone.emit("register", {});
    const heard = new Promise((resolve) => phone.once("sosCreated", resolve));
    await new Promise((r) => setTimeout(r, 300));

    const res = await createSos(customer, fromWatch());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ok: true, status: "pending" });
    expect(res.body.sos_id).toBeTruthy();

    const saved = await SOSRequest.findById(res.body.sos_id).lean();
    expect(saved).toMatchObject({
      status: "pending",
      created_via: "wear_os",
      location_source: "gps",
      accuracy_m: 8,
    });
    expect(saved.location.coordinates).toEqual([JOB_LNG, JOB_LAT]);
    expect(String(saved.customer_id)).toBe(String(customer._id));

    // The phone app, if open, moves to the same request.
    expect((await heard).sos_id).toBe(res.body.sos_id);
  });

  test("the same request sent twice is one SOS", async () => {
    const customer = await seedCustomer();
    const body = fromWatch();
    const first = await createSos(customer, body);
    const again = await createSos(customer, body);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ ok: true, duplicate: true, sos_id: first.body.sos_id });
    expect(await SOSRequest.countDocuments({ customer_id: customer._id })).toBe(1);
  });

  test("a second request while one is waiting is refused with the first one's id", async () => {
    const customer = await seedCustomer();
    const first = await createSos(customer, fromWatch());
    const second = await createSos(customer, fromWatch());
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({
      ok: false,
      code: "SOS_ALREADY_ACTIVE",
      sos_id: first.body.sos_id,
    });
  });

  test("a place outside the service areas is refused", async () => {
    const customer = await seedCustomer();
    const res = await createSos(
      customer,
      fromWatch({ latitude: NEW_CAIRO.lat, longitude: NEW_CAIRO.lng })
    );
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ ok: false, code: "OUTSIDE_COVERAGE" });
    expect(await SOSRequest.countDocuments({})).toBe(0);
  });

  test("no location is refused", async () => {
    const customer = await seedCustomer();
    const res = await createSos(customer, { skip_vehicle: true, created_via: "wear_os" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("SOS_LOCATION_REQUIRED");
  });

  test("the customer's own car is taken; someone else's is refused", async () => {
    const customer = await seedCustomer();
    const stranger = await seedCustomer({ phone_number: "+97450000111", email: "s@test.local" });
    const mine = await seedCustomerVehicle(customer);
    const theirs = await seedCustomerVehicle(stranger);

    const refused = await createSos(
      customer,
      fromWatch({ skip_vehicle: false, customer_vehicle_id: String(theirs._id) })
    );
    expect(refused.status).toBe(404);
    expect(refused.body.code).toBe("SOS_VEHICLE_NOT_FOUND");

    const ok = await createSos(
      customer,
      fromWatch({ skip_vehicle: false, customer_vehicle_id: String(mine._id) })
    );
    expect(ok.status).toBe(201);
    const saved = await SOSRequest.findById(ok.body.sos_id).lean();
    expect(String(saved.customer_vehicle_id)).toBe(String(mine._id));
  });

  test("a request from the phone app is recorded as from the app", async () => {
    const customer = await seedCustomer();
    const res = await createSos(customer, fromWatch({ created_via: undefined }));
    expect(res.status).toBe(201);
    expect((await SOSRequest.findById(res.body.sos_id).lean()).created_via).toBe("app");
  });

  test("it needs the customer's sign-in", async () => {
    const res = await request(baseUrl).post("/api/sos").send(fromWatch());
    expect(res.status).toBe(401);
  });
});

describe("SOS from anywhere for listed numbers (SOS_ANYWHERE_PHONES)", () => {
  const LISTED = "+97431620001";
  const before = {
    phones: process.env.SOS_ANYWHERE_PHONES,
    sos: process.env.LAUNCH_PUBLIC_SOS,
  };
  const restore = (key, value) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  afterEach(() => {
    restore("SOS_ANYWHERE_PHONES", before.phones);
    restore("LAUNCH_PUBLIC_SOS", before.sos);
  });

  const outside = (extra = {}) =>
    fromWatch({ latitude: NEW_CAIRO.lat, longitude: NEW_CAIRO.lng, ...extra });

  test("a listed customer's SOS from outside every zone is taken, for their market", async () => {
    process.env.SOS_ANYWHERE_PHONES = `+97455500000, ${LISTED}`;
    const customer = await seedCustomer({ phone_number: LISTED });
    const res = await createSos(customer, outside());
    expect(res.status).toBe(201);
    const saved = await SOSRequest.findById(res.body.sos_id).lean();
    expect(saved).toMatchObject({ status: "pending", countryCode: "QA" });
    // The pin is kept as sent: dispatch sees where the customer really is.
    expect(saved.location.coordinates).toEqual([NEW_CAIRO.lng, NEW_CAIRO.lat]);
  });

  test("the number may be written as 8 digits, with spaces, or without the plus", async () => {
    for (const written of ["31620001", "+974 3162 0001", "97431620001"]) {
      await clearCollections();
      process.env.SOS_ANYWHERE_PHONES = written;
      const customer = await seedCustomer({ phone_number: LISTED });
      const res = await createSos(customer, outside());
      expect({ written, status: res.status }).toEqual({ written, status: 201 });
    }
  });

  test("a customer who is not listed is still refused outside the zones", async () => {
    process.env.SOS_ANYWHERE_PHONES = LISTED;
    const customer = await seedCustomer();
    const res = await createSos(customer, outside());
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ ok: false, code: "OUTSIDE_COVERAGE" });
    expect(await SOSRequest.countDocuments({})).toBe(0);
  });

  test("a listed customer inside the zones is served as before", async () => {
    process.env.SOS_ANYWHERE_PHONES = LISTED;
    const customer = await seedCustomer({ phone_number: LISTED });
    const res = await createSos(customer, fromWatch());
    expect(res.status).toBe(201);
    expect((await SOSRequest.findById(res.body.sos_id).lean()).countryCode).toBe("QA");
  });

  test("the SOS switch still applies to a listed customer", async () => {
    process.env.SOS_ANYWHERE_PHONES = LISTED;
    process.env.LAUNCH_PUBLIC_SOS = "false";
    const customer = await seedCustomer({ phone_number: LISTED });
    const res = await createSos(customer, outside());
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ ok: false, code: "LAUNCH_PUBLIC_SOS_OFF" });
  });
});

describe("GET /api/watch/state", () => {
  test("nothing running: idle, with the customer's cars", async () => {
    const customer = await seedCustomer();
    const car = await seedCustomerVehicle(customer);
    const res = await watchState(customer);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      state: "idle",
      sos_id: null,
      job_id: null,
      technician: null,
      eta_minutes: null,
      fee: null,
      can_cancel: false,
      can_request: true,
      last_finished: null,
    });
    expect(res.body.vehicles).toHaveLength(1);
    expect(res.body.vehicles[0]).toMatchObject({ id: String(car._id), plate: car.plate_number });
    expect(res.body.vehicles[0].name).toMatch(/Make-.* Model-/);
  });

  test("a waiting SOS: finding, and it can be withdrawn", async () => {
    const customer = await seedCustomer();
    const created = await createSos(customer, fromWatch());
    const res = await watchState(customer);
    expect(res.body).toMatchObject({
      state: "finding",
      sos_id: created.body.sos_id,
      job_id: null,
      can_cancel: true,
      can_request: false,
    });
  });

  test.each([
    ["assigned", "assigned"],
    ["accepted", "assigned"],
    ["arrived", "arrived"],
    ["in_progress", "in_progress"],
    ["on_hold", "on_hold"],
  ])("a job that is %s shows as %s, with the technician", async (jobStatus, state) => {
    const customer = await seedCustomer();
    const technician = await seedTechnician({ firstName: "Ahmed", lastName: "Al-Mansouri" });
    const job = await seedCustomerJob({ customer, technician, jobStatus });
    const res = await watchState(customer);
    expect(res.body).toMatchObject({
      state,
      job_id: String(job._id),
      can_cancel: false,
      can_request: false,
      technician: { name: "Ahmed Al-Mansouri", first_name: "Ahmed", phone: technician.phone },
      eta_minutes: null,
    });
  });

  test("on the way: minutes left from the technician's fresh position", async () => {
    const customer = await seedCustomer();
    // About 8 km north of the customer: 12 minutes at 40 km/h.
    const technician = await seedTechnician({
      currentLocation: { type: "Point", coordinates: [JOB_LNG, JOB_LAT + 0.072] },
      lastLocationAt: new Date(),
    });
    await seedCustomerJob({ customer, technician, jobStatus: "en_route" });
    const res = await watchState(customer);
    expect(res.body.state).toBe("en_route");
    expect(res.body.eta_minutes).toBeGreaterThanOrEqual(12);
    expect(res.body.eta_minutes).toBeLessThanOrEqual(13);

    // A position older than a minute gives no number, as on the phone.
    await Technician.updateOne(
      { _id: technician._id },
      { lastLocationAt: new Date(Date.now() - 5 * 60 * 1000) }
    );
    expect((await watchState(customer)).body.eta_minutes).toBeNull();
  });

  test("an unpaid inspection fee: pay on the phone", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "pending" });
    await Job.updateOne(
      { _id: job._id },
      { assignedTechnician: null, "inspection_fee.status": "due", "inspection_fee.amount": 100 }
    );
    const res = await watchState(customer);
    expect(res.body).toMatchObject({ state: "fee_due", fee: { amount: 100, currency: "QAR" } });
  });

  test("a job that has just finished is reported once the customer is idle", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "in_progress" });
    await Job.updateOne(
      { _id: job._id },
      { job_status: "completed", payment_status: "paid", completed_at: new Date() }
    );
    const res = await watchState(customer);
    expect(res.body.state).toBe("idle");
    expect(res.body.last_finished).toMatchObject({ job_id: String(job._id), outcome: "completed" });
  });

  test("another customer's request is never shown", async () => {
    const customer = await seedCustomer();
    const stranger = await seedCustomer({ phone_number: "+97450000222", email: "o@test.local" });
    await seedCustomerJob({ customer: stranger, jobStatus: "en_route" });
    expect((await watchState(customer)).body.state).toBe("idle");
  });

  test("it needs the customer's sign-in", async () => {
    expect((await request(baseUrl).get("/api/watch/state")).status).toBe(401);
  });
});
