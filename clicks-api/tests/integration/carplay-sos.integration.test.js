/**
 * SOS from the car (iOS widget, Siri, lock-screen control) and the SOS Live
 * Activity:
 *  - an SOS with no location is accepted only when the client says so, and
 *    dispatch gets an urgent "call the customer" alert;
 *  - the `source` field is stored;
 *  - the app registers Live Activity push tokens;
 *  - every status change sends an ActivityKit push, ending ones end it;
 *  - a job the phone has no activity for starts one (push-to-start), once;
 *  - "about 2 minutes away" and "arrived" alert once each;
 *  - an activity registered late is caught up with its job at once;
 *  - nothing is pushed unless LIVE_ACTIVITY_PUSH_ENABLED=true.
 */
const crypto = require("crypto");
const request = require("supertest");
const {
  SOSRequest,
  LiveActivityToken,
  LiveActivityStartToken,
  Notification,
  Technician,
  Job,
  Vehicle,
  VehicleMake,
  VehicleModel,
} = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { connectSocket, waitForEvent, listenServer, closeServer, disconnectAll } = require("../helpers/socket");
const {
  seedCustomer,
  seedCustomerJob,
  seedSource,
  seedTechnician,
  seedAdmin,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const notifier = require("../../clicks-shared/services/notifyCustomer");
const liveActivity = require("../../clicks-customer-tech-api/src/services/liveActivityPush");

const ADMIN_ID = "507f1f77bcf86cd799439071";
const TOKEN_HEX = "a1b2c3d4".repeat(8);

let app;
let server;
let baseUrl;
const openSockets = [];
const sent = [];

beforeAll(async () => {
  await connectTestDb();
  await SOSRequest.init();
  await LiveActivityToken.init();
  await LiveActivityStartToken.init();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ app, server } = await createTechAppWithSocket());
  ({ baseUrl } = await listenServer(server));
});

afterAll(async () => {
  disconnectAll(openSockets);
  await closeServer(server);
  await disconnectTestDb();
});

const APNS_ENV = ["LIVE_ACTIVITY_PUSH_ENABLED", "APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY"];

function enablePushes() {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  process.env.LIVE_ACTIVITY_PUSH_ENABLED = "true";
  process.env.APNS_KEY_ID = "TESTKEY123";
  process.env.APNS_TEAM_ID = "TESTTEAM12";
  process.env.APNS_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" });
}

beforeEach(async () => {
  await clearCollections();
  for (const key of APNS_ENV) delete process.env[key];
  liveActivity._resetForTests();
  sent.length = 0;
  liveActivity.setSender(async (req) => {
    sent.push({ ...req, json: JSON.parse(req.body) });
    return { status: 200, body: "" };
  });
});

afterEach(() => {
  for (const key of APNS_ENV) delete process.env[key];
  liveActivity._resetForTests();
});

async function customerSocket(customer) {
  const socket = await connectSocket({
    baseUrl,
    namespace: "/customer",
    token: customerToken(customer._id),
  });
  openSockets.push(socket);
  socket.emit("register");
  await new Promise((r) => setTimeout(r, 50));
  return socket;
}

async function adminSocket() {
  await seedAdmin({ _id: ADMIN_ID });
  const socket = await connectSocket({
    baseUrl,
    namespace: "/admin",
    token: adminToken("Super Admin", ADMIN_ID),
  });
  openSockets.push(socket);
  socket.emit("register");
  await new Promise((r) => setTimeout(r, 50));
  return socket;
}

async function waitFor(check, ms = 3000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}

const START_HEX = "c3d4e5f6".repeat(8);

async function registerStartToken(customer, pushToken = START_HEX) {
  return request(app)
    .post("/api/live-activities/start-token")
    .set(bearer(customerToken(customer._id)))
    .send({ push_token: pushToken });
}

/** A technician driving a Toyota Hilux, plate 12345, `north` degrees north of the job. */
async function seedTechnicianWithTruck(north) {
  const make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
  const model = await VehicleModel.create({ makeId: make._id, modelName: "Hilux", isActive: true });
  const truck = await Vehicle.create({
    make: make._id,
    model: model._id,
    year: 2023,
    plateNumber: "12345",
    vinNumber: `VIN${Date.now()}`,
    color: "White",
  });
  return seedTechnician({
    firstName: "Ahmed",
    assignedVehicle: truck._id,
    currentLocation: { type: "Point", coordinates: [JOB_LNG, JOB_LAT + north] },
    lastLocationAt: new Date(),
  });
}

async function registerToken(customer, extra = {}) {
  return request(app)
    .post("/api/live-activities")
    .set(bearer(customerToken(customer._id)))
    .send({ activity_id: "ACT-1", push_token: TOKEN_HEX, plate: "123456", ...extra });
}

describe("SOS without a location", () => {
  test("is accepted with location_unknown and dispatch is told to call first", async () => {
    const customer = await seedCustomer();
    const admin = await adminSocket();
    const sock = await customerSocket(customer);

    const urgent = waitForEvent(admin, "sosLocationUnknown", 10000);
    const broadcast = waitForEvent(admin, "newSOSRequest", 10000);
    const ack = await sock.timeout(10000).emitWithAck("createSOS", {
      location_unknown: true,
      skip_vehicle: true,
      source: "siri",
      client_request_id: "car-no-gps-1",
    });

    expect(ack.ok).toBe(true);
    const doc = await SOSRequest.findById(ack.sos_id).lean();
    expect(doc.location_unknown).toBe(true);
    expect(doc.location?.coordinates).toBeUndefined();
    expect(doc.source).toBe("siri");

    const [alert, sosData] = await Promise.all([urgent, broadcast]);
    expect(alert.priority).toBe("urgent");
    expect(alert.action).toBe("call_customer");
    expect(sosData.location_unknown).toBe(true);
    expect(sosData.priority).toBe("urgent");
    expect(sosData.location.latitude).toBeNull();

    expect(
      await waitFor(async () => !!(await Notification.findOne({ type: "sos.location_unknown" })))
    ).toBe(true);
  });

  test("missing coordinates without location_unknown are still refused", async () => {
    const customer = await seedCustomer();
    const sock = await customerSocket(customer);
    const ack = await sock.timeout(10000).emitWithAck("createSOS", {
      skip_vehicle: true,
      client_request_id: "forgot-coords-1",
    });
    expect(ack.ok).toBe(false);
    expect(ack.code).toBe("SOS_LOCATION_REQUIRED");
  });

  test("location_unknown with real coordinates keeps the coordinates", async () => {
    const customer = await seedCustomer();
    const sock = await customerSocket(customer);
    const ack = await sock.timeout(10000).emitWithAck("createSOS", {
      latitude: JOB_LAT,
      longitude: JOB_LNG,
      location_unknown: true,
      skip_vehicle: true,
    });
    expect(ack.ok).toBe(true);
    const doc = await SOSRequest.findById(ack.sos_id).lean();
    expect(doc.location_unknown).toBe(false);
    expect(doc.location.coordinates).toEqual([JOB_LNG, JOB_LAT]);
  });
});

describe("source field", () => {
  test.each(["carplay_widget", "siri", "control"])("stores %s", async (source) => {
    const customer = await seedCustomer();
    const sock = await customerSocket(customer);
    const ack = await sock.timeout(10000).emitWithAck("createSOS", {
      latitude: JOB_LAT,
      longitude: JOB_LNG,
      skip_vehicle: true,
      source,
    });
    expect(ack.ok).toBe(true);
    expect((await SOSRequest.findById(ack.sos_id).lean()).source).toBe(source);
  });

  test("Siri's answer is stored as reported_issue and service_type stays empty", async () => {
    const customer = await seedCustomer();
    const sock = await customerSocket(customer);
    const ack = await sock.timeout(10000).emitWithAck("createSOS", {
      latitude: JOB_LAT,
      longitude: JOB_LNG,
      skip_vehicle: true,
      source: "siri",
      issue: "flat_tyre",
    });
    expect(ack.ok).toBe(true);
    const doc = await SOSRequest.findById(ack.sos_id).lean();
    expect(doc.reported_issue).toBe("flat_tyre");
    expect(doc.service_type).toBeNull();
  });

  test("an unknown or missing source is stored as null", async () => {
    const customer = await seedCustomer();
    const sock = await customerSocket(customer);
    const ack = await sock.timeout(10000).emitWithAck("createSOS", {
      latitude: JOB_LAT,
      longitude: JOB_LNG,
      skip_vehicle: true,
      source: "toaster",
    });
    expect(ack.ok).toBe(true);
    expect((await SOSRequest.findById(ack.sos_id).lean()).source).toBeNull();
  });
});

describe("Live Activity token registration", () => {
  test("saves, updates and ends a token", async () => {
    const customer = await seedCustomer();
    const res = await registerToken(customer, { apns_environment: "development" });
    expect(res.status).toBe(200);
    let doc = await LiveActivityToken.findOne({ customer_id: customer._id }).lean();
    expect(doc.push_token).toBe(TOKEN_HEX);
    expect(doc.apns_environment).toBe("development");
    expect(doc.plate).toBe("123456");

    const rotated = "ff".repeat(32);
    await registerToken(customer, { push_token: rotated });
    expect(await LiveActivityToken.countDocuments({ customer_id: customer._id })).toBe(1);
    doc = await LiveActivityToken.findOne({ customer_id: customer._id }).lean();
    expect(doc.push_token).toBe(rotated);

    const del = await request(app)
      .delete("/api/live-activities/ACT-1")
      .set(bearer(customerToken(customer._id)));
    expect(del.status).toBe(200);
    doc = await LiveActivityToken.findOne({ customer_id: customer._id }).lean();
    expect(doc.ended_at).toBeTruthy();
  });

  test("refuses a bad token and an anonymous caller", async () => {
    const customer = await seedCustomer();
    const bad = await registerToken(customer, { push_token: "not hex!" });
    expect(bad.status).toBe(400);
    const anon = await request(app)
      .post("/api/live-activities")
      .send({ activity_id: "ACT-1", push_token: TOKEN_HEX });
    expect(anon.status).toBe(401);
  });
});

describe("Live Activity pushes", () => {
  test("is off by default: no push without LIVE_ACTIVITY_PUSH_ENABLED", async () => {
    expect(liveActivity.isEnabled({})).toBe(false);
    const customer = await seedCustomer();
    await registerToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "arrived" });
    await notifier.notifyCustomer(customer._id, "technicianArrived", {
      job_id: job._id,
      arrived_at: new Date(),
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toHaveLength(0);
  });

  test("on but with no APNs key: nothing is sent", async () => {
    process.env.LIVE_ACTIVITY_PUSH_ENABLED = "true";
    const customer = await seedCustomer();
    await registerToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "arrived" });
    const results = await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", {
      job_id: String(job._id),
    });
    expect(results).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  test.each([
    ["technicianAccepted", "onTheWay", "update", { accepted_at: new Date() }],
    ["technicianEnRoute", "onTheWay", "update", { en_route_at: new Date() }],
    ["technicianArrived", "arrived", "update", { arrived_at: new Date() }],
    ["jobCompleted", "done", "end", {}],
    ["jobCancelled", "cancelled", "end", { cancelled_by: "admin" }],
  ])("%s sends stage %s (%s)", async (event, stage, apsEvent, extra) => {
    enablePushes();
    const tech = await seedTechnician({
      firstName: "Ahmed",
      currentLocation: { type: "Point", coordinates: [JOB_LNG, JOB_LAT + 0.09] },
      lastLocationAt: new Date(),
    });
    const customer = await seedCustomer();
    await registerToken(customer);
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "en_route" });

    await notifier.notifyCustomer(customer._id, event, { job_id: job._id, ...extra });
    expect(await waitFor(() => sent.length === 1)).toBe(true);

    const push = sent[0];
    expect(push.host).toBe("https://api.push.apple.com");
    expect(push.path).toBe(`/3/device/${TOKEN_HEX}`);
    expect(push.headers["apns-push-type"]).toBe("liveactivity");
    expect(push.headers["apns-topic"]).toBe("com.roya.clicksUser.push-type.liveactivity");
    expect(push.headers.authorization).toMatch(/^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(push.json.aps.event).toBe(apsEvent);
    expect(push.json.aps["content-state"].stage).toBe(stage);
    if (stage === "onTheWay" || stage === "arrived") {
      expect(push.json.aps["content-state"].firstName).toBe("Ahmed");
    }
    if (event === "technicianEnRoute") {
      // ~10 km at 40 km/h: about 15 minutes from now.
      const minutes = (push.json.aps["content-state"].etaEpoch - Date.now() / 1000) / 60;
      expect(minutes).toBeGreaterThan(10);
      expect(minutes).toBeLessThan(20);
    }
    if (apsEvent === "end") {
      expect(push.json.aps["dismissal-date"]).toBeGreaterThan(push.json.aps.timestamp);
      expect(
        await waitFor(async () => !!(await LiveActivityToken.findOne({ ended_at: { $ne: null } })))
      ).toBe(true);
    }
  });

  test("an SOS the customer cancels ends the activity", async () => {
    enablePushes();
    const customer = await seedCustomer();
    await registerToken(customer);
    const sock = await customerSocket(customer);
    const ack = await sock.timeout(10000).emitWithAck("createSOS", {
      latitude: JOB_LAT,
      longitude: JOB_LNG,
      skip_vehicle: true,
    });
    const res = await request(app)
      .post(`/api/sos/${ack.sos_id}/cancel`)
      .set(bearer(customerToken(customer._id)))
      .send({ reason: "no_longer_needed" });
    expect(res.status).toBe(200);
    expect(await waitFor(() => sent.length === 1)).toBe(true);
    expect(sent[0].json.aps.event).toBe("end");
    expect(sent[0].json.aps["content-state"].stage).toBe("cancelled");
  });

  test("ETA change while en route sends a lower-priority update, at most once a minute", async () => {
    enablePushes();
    const tech = await seedTechnician({
      firstName: "Ahmed",
      currentLocation: { type: "Point", coordinates: [JOB_LNG, JOB_LAT + 0.05] },
      lastLocationAt: new Date(),
    });
    const customer = await seedCustomer();
    await registerToken(customer);
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "en_route" });

    const first = await liveActivity.onTechnicianLocation({
      customerId: String(customer._id),
      jobId: String(job._id),
    });
    expect(first).toHaveLength(1);
    expect(sent[0].headers["apns-priority"]).toBe("5");
    expect(sent[0].json.aps["content-state"].etaEpoch).toBeGreaterThan(Date.now() / 1000);

    await Technician.updateOne(
      { _id: tech._id },
      { $set: { currentLocation: { type: "Point", coordinates: [JOB_LNG, JOB_LAT + 0.01] } } }
    );
    const second = await liveActivity.onTechnicianLocation({
      customerId: String(customer._id),
      jobId: String(job._id),
    });
    expect(second).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  test("an inspection fee hold asks the customer to finish on the phone", async () => {
    enablePushes();
    const customer = await seedCustomer();
    await registerToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "pending" });
    await notifier.notifyCustomer(customer._id, "inspectionFeeDue", {
      job_id: job._id,
      amount: 100,
    });
    expect(await waitFor(() => sent.length === 1)).toBe(true);
    expect(sent[0].json.aps["content-state"].stage).toBe("actionNeeded");
    expect(sent[0].json.aps.event).toBe("update");
  });

  test("an event reaches only the activity of its own request", async () => {
    const customer = await seedCustomer();
    const technician = await seedTechnician();
    const source = await seedSource();
    const sosJob = await seedCustomerJob({ customer, technician, source, jobStatus: "arrived" });
    const otherJob = await seedCustomerJob({ customer, technician, source, jobStatus: "arrived" });
    // An SOS sent from the car became sosJob; its activity knows only the SOS id.
    const sosId = "507f1f77bcf86cd7994390aa";
    await Job.updateOne({ _id: sosJob._id }, { $set: { sos_request_id: sosId } });
    const SOS_TOKEN = "a1b2c3d4".repeat(8);
    const OTHER_TOKEN = "b2c3d4e5".repeat(8);
    await registerToken(customer, { activity_id: "ACT-SOS", push_token: SOS_TOKEN, sos_id: sosId });
    await registerToken(customer, {
      activity_id: "ACT-JOB",
      push_token: OTHER_TOKEN,
      job_id: String(otherJob._id),
    });
    enablePushes(); // after registering: a registration with pushes on is caught up (tested below)

    // Job events carry only job_id: the SOS activity is found through the job.
    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", {
      job_id: String(sosJob._id),
    });
    expect(sent.map((s) => s.path)).toEqual([`/3/device/${SOS_TOKEN}`]);

    // The other job ending ends only its own activity.
    sent.length = 0;
    await liveActivity.onCustomerEvent(String(customer._id), "jobCompleted", {
      job_id: String(otherJob._id),
    });
    expect(sent.map((s) => s.path)).toEqual([`/3/device/${OTHER_TOKEN}`]);
    const sosToken = await LiveActivityToken.findOne({ activity_id: "ACT-SOS" }).lean();
    expect(sosToken.ended_at).toBeNull();

    // An SOS event finds its activity by the SOS id.
    sent.length = 0;
    await liveActivity.onCustomerEvent(String(customer._id), "sosClosed", { sos_id: sosId });
    expect(sent.map((s) => s.path)).toEqual([`/3/device/${SOS_TOKEN}`]);
  });

  test("a dead token (410) is marked ended and not pushed again", async () => {
    enablePushes();
    liveActivity.setSender(async (req) => {
      sent.push({ ...req, json: JSON.parse(req.body) });
      return { status: 410, body: '{"reason":"Unregistered"}' };
    });
    const customer = await seedCustomer();
    await registerToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "arrived" });
    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", {
      job_id: String(job._id),
    });
    await liveActivity.onCustomerEvent(String(customer._id), "jobStarted", {
      job_id: String(job._id),
    });
    expect(sent).toHaveLength(1);
  });
});

describe("Push-to-start token registration", () => {
  test("saves a phone's token; the last customer to sign in on the phone owns it", async () => {
    const first = await seedCustomer();
    const second = await seedCustomer({ phone_number: "+97450000002", email: "second@test.local" });
    expect((await registerStartToken(first)).status).toBe(200);
    await LiveActivityStartToken.updateOne({}, { $set: { started_job_ids: ["507f1f77bcf86cd7994390ab"] } });
    expect((await registerStartToken(first)).status).toBe(200);
    let rows = await LiveActivityStartToken.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0].started_job_ids).toHaveLength(1); // same owner keeps its list

    expect((await registerStartToken(second)).status).toBe(200);
    rows = await LiveActivityStartToken.find().lean();
    expect(rows).toHaveLength(1);
    expect(String(rows[0].customer_id)).toBe(String(second._id));
    expect(rows[0].started_job_ids).toHaveLength(0);

    // The first customer signing out cannot remove the second's token.
    await request(app)
      .delete(`/api/live-activities/start-token/${START_HEX}`)
      .set(bearer(customerToken(first._id)));
    expect(await LiveActivityStartToken.countDocuments()).toBe(1);
    const res = await request(app)
      .delete(`/api/live-activities/start-token/${START_HEX}`)
      .set(bearer(customerToken(second._id)));
    expect(res.status).toBe(200);
    expect(await LiveActivityStartToken.countDocuments()).toBe(0);
  });

  test("refuses a bad token and an anonymous caller", async () => {
    const customer = await seedCustomer();
    expect((await registerStartToken(customer, "not-hex")).status).toBe(400);
    const anon = await request(app).post("/api/live-activities/start-token").send({ push_token: START_HEX });
    expect(anon.status).toBe(401);
  });
});

describe("Live Activity started by the server", () => {
  test("a technician setting off on a job the phone has no activity for starts one, once", async () => {
    enablePushes();
    const tech = await seedTechnicianWithTruck(0.09);
    const customer = await seedCustomer();
    await registerStartToken(customer);
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "en_route" });
    await Job.updateOne({ _id: job._id }, { $set: { licensePlate: "98765" } });

    await notifier.notifyCustomer(customer._id, "technicianEnRoute", { job_id: job._id, en_route_at: new Date() });
    expect(await waitFor(() => sent.length === 1)).toBe(true);
    const { aps } = sent[0].json;
    expect(sent[0].path).toBe(`/3/device/${START_HEX}`);
    expect(sent[0].headers["apns-push-type"]).toBe("liveactivity");
    expect(sent[0].headers["apns-priority"]).toBe("10");
    expect(aps.event).toBe("start");
    expect(aps["attributes-type"]).toBe("SanadActivityAttributes");
    expect(aps.attributes).toEqual({ sosId: String(job._id), jobId: String(job._id), plate: "98765" });
    expect(aps["input-push-token"]).toBe(1);
    expect(aps["content-state"]).toMatchObject({
      stage: "onTheWay",
      firstName: "Ahmed",
      vehicle: "Toyota Hilux · 12345",
    });
    expect(aps["content-state"].etaEpoch).toBeGreaterThan(Date.now() / 1000);
    expect(aps.alert.title).toBe("Ahmed is on the way");
    expect(aps.alert.body).toMatch(/^About \d+ min away · Toyota Hilux · 12345$/);

    // The same event again (or arrival before the phone registered) starts nothing new.
    await liveActivity.onCustomerEvent(String(customer._id), "technicianEnRoute", { job_id: String(job._id) });
    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", { job_id: String(job._id) });
    expect(sent).toHaveLength(1);

    // The stale date is for a phone that never registers the activity.
    expect(aps["stale-date"]).toBe(Math.floor(aps["content-state"].etaEpoch) + 600);

    // The phone registers the started activity (iOS gives the token once the
    // customer allows it): it is caught up at once, then events update it.
    await registerToken(customer, { activity_id: "ACT-PUSHED", job_id: String(job._id) });
    expect(await waitFor(() => sent.length === 2)).toBe(true);
    expect(sent[1].path).toBe(`/3/device/${TOKEN_HEX}`);
    expect(sent[1].json.aps.event).toBe("update");
    expect(sent[1].json.aps["content-state"]).toMatchObject({ stage: "onTheWay", firstName: "Ahmed" });
    await liveActivity.onCustomerEvent(String(customer._id), "jobStarted", { job_id: String(job._id) });
    expect(sent).toHaveLength(3);
    expect(sent[2].json.aps["content-state"].stage).toBe("arrived");
  });

  test("an SOS job started by the server carries the SOS id, so the app matches it", async () => {
    enablePushes();
    const customer = await seedCustomer();
    await registerStartToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "arrived" });
    const sosId = "507f1f77bcf86cd7994390ac";
    await Job.updateOne({ _id: job._id }, { $set: { sos_request_id: sosId } });
    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", { job_id: String(job._id) });
    expect(sent).toHaveLength(1);
    expect(sent[0].json.aps.attributes).toMatchObject({ sosId, jobId: String(job._id) });
    expect(sent[0].json.aps["content-state"].stage).toBe("arrived");
    expect(sent[0].json.aps.alert.title).toBe("Test has arrived"); // the seeded technician
  });

  test("assignment alone starts nothing: a booked visit can be hours away", async () => {
    enablePushes();
    const customer = await seedCustomer();
    await registerStartToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "assigned" });
    await liveActivity.onCustomerEvent(String(customer._id), "technicianAssigned", { job_id: String(job._id) });
    await liveActivity.onCustomerEvent(String(customer._id), "technicianAccepted", { job_id: String(job._id) });
    expect(sent).toHaveLength(0);
  });

  test("a phone with its own activity for the request is not started again", async () => {
    const customer = await seedCustomer();
    await registerStartToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "en_route" });
    await registerToken(customer, { job_id: String(job._id) });
    enablePushes();
    await liveActivity.onCustomerEvent(String(customer._id), "technicianEnRoute", { job_id: String(job._id) });
    expect(sent.map((s) => s.json.aps.event)).toEqual(["update"]);
  });

  test("a failed start is tried again on the next event; a dead token is removed", async () => {
    enablePushes();
    const customer = await seedCustomer();
    await registerStartToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "en_route" });
    let answer = { status: 0, body: "timeout" };
    liveActivity.setSender(async (req) => {
      sent.push({ ...req, json: JSON.parse(req.body) });
      return answer;
    });
    await liveActivity.onCustomerEvent(String(customer._id), "technicianEnRoute", { job_id: String(job._id) });
    expect(sent).toHaveLength(1);
    answer = { status: 410, body: '{"reason":"Unregistered"}' };
    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", { job_id: String(job._id) });
    expect(sent).toHaveLength(2);
    expect(await LiveActivityStartToken.countDocuments()).toBe(0);
  });

  test("nothing is started while pushes are off", async () => {
    const customer = await seedCustomer();
    await registerStartToken(customer);
    const job = await seedCustomerJob({ customer, jobStatus: "en_route" });
    await liveActivity.onCustomerEvent(String(customer._id), "technicianEnRoute", { job_id: String(job._id) });
    expect(sent).toHaveLength(0);
  });
});

describe("Live Activity alerts", () => {
  test("arrival alerts once, naming the truck to look for", async () => {
    const tech = await seedTechnicianWithTruck(0);
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "arrived" });
    await registerToken(customer, { job_id: String(job._id) });
    enablePushes();

    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", { job_id: String(job._id) });
    expect(sent).toHaveLength(1);
    expect(sent[0].headers["apns-priority"]).toBe("10");
    expect(sent[0].json.aps.alert).toEqual({
      title: "Ahmed has arrived",
      body: "Look for Toyota Hilux · 12345",
      sound: "default",
    });
    expect(sent[0].json.aps["content-state"].vehicle).toBe("Toyota Hilux · 12345");

    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", { job_id: String(job._id) });
    expect(sent).toHaveLength(2);
    expect(sent[1].json.aps.alert).toBeUndefined();
  });

  test("about 2 minutes away alerts once, in the app's language", async () => {
    // ~1.1 km at 40 km/h: 2 minutes.
    const tech = await seedTechnicianWithTruck(0.01);
    const customer = await seedCustomer({ app_language: "ar" });
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "en_route" });
    await registerToken(customer, { job_id: String(job._id) });
    enablePushes();
    const ids = { customerId: String(customer._id), jobId: String(job._id) };

    const first = await liveActivity.onTechnicianLocation(ids);
    expect(first).toHaveLength(1);
    expect(sent[0].headers["apns-priority"]).toBe("10");
    expect(sent[0].json.aps.alert.title).toBe("Ahmed على بعد دقيقتين تقريبًا");
    expect(sent[0].json.aps.alert.body).toBe("ابحث عن Toyota Hilux · ١٢٣٤٥");

    // Still near: no second alert, and inside a minute no plain update either.
    expect(await liveActivity.onTechnicianLocation(ids)).toEqual([]);
    // Even after a restart forgot the minute window, the activity is not alerted twice.
    liveActivity._resetForTests();
    liveActivity.setSender(async (req) => {
      sent.push({ ...req, json: JSON.parse(req.body) });
      return { status: 200, body: "" };
    });
    enablePushes();
    await liveActivity.onTechnicianLocation(ids);
    expect(sent.filter((s) => s.json.aps.alert)).toHaveLength(1);
  });

  test("far away: a quiet ETA update with no alert", async () => {
    const tech = await seedTechnicianWithTruck(0.05);
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "en_route" });
    await registerToken(customer, { job_id: String(job._id) });
    enablePushes();
    await liveActivity.onTechnicianLocation({ customerId: String(customer._id), jobId: String(job._id) });
    expect(sent).toHaveLength(1);
    expect(sent[0].headers["apns-priority"]).toBe("5");
    expect(sent[0].json.aps.alert).toBeUndefined();
  });
});

describe("An activity registered late is caught up", () => {
  test("registering after the technician arrived shows arrival, with the alert it missed, once", async () => {
    enablePushes();
    const tech = await seedTechnicianWithTruck(0);
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "arrived" });

    await registerToken(customer, { job_id: String(job._id) });
    expect(await waitFor(() => sent.length === 1)).toBe(true);
    expect(sent[0].json.aps.event).toBe("update");
    expect(sent[0].json.aps["content-state"]).toMatchObject({ stage: "arrived", firstName: "Ahmed" });
    expect(sent[0].json.aps.alert.title).toBe("Ahmed has arrived");

    // The same token again (the app re-sends it on every launch): nothing more.
    await registerToken(customer, { job_id: String(job._id) });
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toHaveLength(1);
    // The arrival event itself no longer alerts: the catch-up already did.
    await liveActivity.onCustomerEvent(String(customer._id), "technicianArrived", { job_id: String(job._id) });
    expect(sent).toHaveLength(2);
    expect(sent[1].json.aps.alert).toBeUndefined();
  });

  test("an activity for an SOS finds its job; a finished job ends the activity", async () => {
    enablePushes();
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed" });
    const sosId = "507f1f77bcf86cd7994390ad";
    await Job.updateOne({ _id: job._id }, { $set: { sos_request_id: sosId } });
    await registerToken(customer, { sos_id: sosId });
    expect(await waitFor(() => sent.length === 1)).toBe(true);
    expect(sent[0].json.aps.event).toBe("end");
    expect(sent[0].json.aps["content-state"].stage).toBe("done");
  });

  test("another customer's job id tells nothing, and an SOS with no job yet sends nothing", async () => {
    enablePushes();
    const owner = await seedCustomer();
    const other = await seedCustomer({ phone_number: "+97450000003", email: "other@test.local" });
    const job = await seedCustomerJob({ customer: owner, jobStatus: "arrived" });
    await registerToken(other, { job_id: String(job._id) });
    await registerToken(owner, { activity_id: "ACT-SOS-ONLY", sos_id: "507f1f77bcf86cd7994390ae" });
    await new Promise((r) => setTimeout(r, 400));
    expect(sent).toHaveLength(0);
  });
});
