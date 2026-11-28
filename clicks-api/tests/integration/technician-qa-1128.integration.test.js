/**
 * Technician-app QA, 28 Nov 2026: the server side of what it found.
 *
 *   1. the job list carries no technician photo and counts only when asked
 *   2. the two Job indexes the job list needs
 *   3. the dashboard names the home photo by version; the photo has its own address
 *   5. office actions that change a job tell the technician's app
 *   6. a cancelled job is pushed to the technician (data only)
 *   7. a technician sign-in more than a day old is renewed on any request
 *   8. a Google Maps call that hangs is answered 504
 *  11. a new-job message says which assignment it is (assigned_at)
 *  12. deactivating a technician takes them off shift and off the socket
 *
 * (4 and 9 are in socket-reconnect, 10 and the push shapes in fcm-payload-shape.)
 */
const crypto = require("crypto");
const request = require("supertest");
const jwt = require("../../clicks-admin-api/node_modules/jsonwebtoken");

// Admin API → tech API calls are captured here; a test that wants the
// technician's app to actually hear about it forwards them to the tech API.
let mockForwardToTechApi = null;
jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async (path, body) =>
    mockForwardToTechApi ? mockForwardToTechApi(path, body) : true
  ),
}));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
// Globally mocked in tests/setupMocks.js: the calls are what is checked.
const fcm = require("../../clicks-customer-tech-api/src/services/fcmService");
const { Job, Technician } = require("../../clicks-shared/models");
const JobArchive = require("../../clicks-shared/models/JobArchive");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const {
  seedTechnician,
  seedCustomer,
  seedCustomerJob,
  seedSource,
  seedAdmin,
} = require("../helpers/seed");
const { technicianToken, customerToken, adminToken, bearer } = require("../helpers/tokens");

let techApp;
let server;
let baseUrl;
let adminApp;
const openSockets = [];
let seq = 0;

const DAY_MS = 24 * 60 * 60 * 1000;
const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
  crypto.randomBytes(2048),
]);
const PNG_DATA_URL = `data:image/png;base64,${PNG.toString("base64")}`;

beforeAll(async () => {
  await connectTestDb();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ app: techApp, server } = await createTechAppWithSocket());
  ({ baseUrl } = await listenServer(server));
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  disconnectAll(openSockets);
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  disconnectAll(openSockets.splice(0));
  await clearCollections();
  clearPayloadCache();
  await seedAdmin();
  postToTechApi.mockClear();
  mockForwardToTechApi = null;
  fcm.sendJobCancelledPush.mockClear();
  fcm.sendJobAssignedPush.mockClear();
});

/** seedTechnician keys email/phone on the clock; two in one millisecond collide. */
function seedTech(overrides = {}) {
  seq += 1;
  const n = `${Date.now()}${seq}`.slice(-6);
  return seedTechnician({
    email: `qa1128-${n}-${seq}@test.local`,
    phone: `+974551${n}`,
    ...overrides,
  });
}

async function until(check, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
}

async function technicianSocket(tech) {
  const socket = await connectSocket({
    baseUrl,
    namespace: "/technician",
    token: technicianToken(tech._id),
  });
  openSockets.push(socket);
  socket.emit("register");
  await new Promise((r) => setTimeout(r, 150));
  return socket;
}

/** Send what the admin API posts to the tech API on to it, as production does. */
function forwardAdminCallsToTechApi() {
  mockForwardToTechApi = async (path, body) => {
    const res = await request(techApp)
      .post(path)
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send(body);
    return res.status < 300;
  };
}

function techApiCalls(path) {
  return postToTechApi.mock.calls.filter(([p]) => p === path);
}

const admin = () => bearer(adminToken("Super Admin"));

// ---------------------------------------------------------------------------
describe("1. technician job list", () => {
  test("rows carry no photo of anyone, and no count unless asked for", async () => {
    const tech = await seedTech({
      profilePicture: `data:image/jpeg;base64,${"A".repeat(400000)}`,
    });
    const source = await seedSource();
    await seedCustomerJob({ technician: tech, source, jobStatus: "completed" });
    await seedCustomerJob({ technician: tech, source, jobStatus: "accepted" });
    await Job.create({
      clientName: "Own job",
      clientMobileNumber: "+97450000009",
      issue: "Battery",
      location: "25.28,51.53",
      dateTime: new Date(),
      jobType: "Flat tire",
      source: source._id,
      job_status: "completed",
      created_by_technician: tech._id,
    });

    const res = await request(techApp)
      .get("/api/technicians/jobs")
      .set(bearer(technicianToken(tech._id)));
    expect(res.status).toBe(200);
    expect(res.body.jobs).toHaveLength(3);
    expect(JSON.stringify(res.body)).not.toMatch(/data:image/);
    const assigned = res.body.jobs.find((j) => j.assignedTechnician);
    // What the app reads from the row is still there.
    expect(String(assigned.assignedTechnician._id)).toBe(String(tech._id));
    expect(assigned.assignedTechnician.firstName).toBe("Test");
    expect(assigned.assignedTechnician).not.toHaveProperty("profilePicture");
    expect(res.body.has_more).toBe(false);
    expect(res.body.page).toBe(1);
    expect(res.body).not.toHaveProperty("total");

    const counted = await request(techApp)
      .get("/api/technicians/jobs?with_total=1")
      .set(bearer(technicianToken(tech._id)));
    expect(counted.status).toBe(200);
    expect(counted.body.total).toBe(3);
  });

  test("the customer's history still shows their technician's photo", async () => {
    const tech = await seedTech({ profilePicture: PNG_DATA_URL });
    const customer = await seedCustomer();
    await seedCustomerJob({ customer, technician: tech, jobStatus: "completed" });
    const res = await request(techApp)
      .get("/api/jobs/customer/history")
      .set(bearer(customerToken(customer._id)));
    expect(res.status).toBe(200);
    expect(res.body.jobs[0].assignedTechnician.profilePicture).toBe(PNG_DATA_URL);
  });
});

// ---------------------------------------------------------------------------
describe("2. Job indexes for the technician job list", () => {
  test("both are declared, and the list's query runs on them", async () => {
    const declared = Job.schema.indexes();
    expect(declared).toContainEqual([{ assignedTechnician: 1, createdAt: -1 }, expect.anything()]);
    const own = declared.find(
      ([keys]) => JSON.stringify(keys) === JSON.stringify({ created_by_technician: 1, createdAt: -1 })
    );
    expect(own).toBeTruthy();
    // Only jobs a technician created: every ObjectId is above the lowest one,
    // null is not. ($type: "objectId" is not matched by MongoDB 7 against an
    // equality on an ObjectId, so the $or below could not use it.)
    const lowest = own[1].partialFilterExpression.created_by_technician.$gt;
    expect(lowest).toBeInstanceOf(Job.base.Types.ObjectId);
    expect(String(lowest)).toBe("000000000000000000000000");

    await Job.createIndexes();
    const tech = await seedTech();
    await seedCustomerJob({ technician: tech, jobStatus: "completed" });
    // The list's filter as it reaches MongoDB inside the Qatar market.
    const plan = await Job.collection
      .find({
        $or: [{ assignedTechnician: tech._id }, { created_by_technician: tech._id }],
        countryCode: { $in: ["QA", null] },
      })
      .sort({ createdAt: -1 })
      .limit(20)
      .explain("queryPlanner");
    const winning = JSON.stringify(plan.queryPlanner.winningPlan);
    expect(winning).not.toMatch(/COLLSCAN/);
    expect(winning).toMatch(/assignedTechnician_1_createdAt_-1/);
    expect(winning).toMatch(/created_by_technician_1_createdAt_-1/);
  });
});

// ---------------------------------------------------------------------------
describe("3. dashboard and home photo", () => {
  const versionOf = (stored) =>
    crypto.createHash("sha1").update(stored).digest("hex").slice(0, 16);

  function dashboard(tech, appVersion) {
    const req = request(techApp)
      .get("/api/technicians/dashboard")
      .set(bearer(technicianToken(tech._id)));
    if (appVersion) req.set("x-app-version", appVersion);
    return req;
  }

  test("1.2.7 and later get a version, older apps the photo, and the cache keeps them apart", async () => {
    const tech = await seedTech({ homeHeroUrl: PNG_DATA_URL });

    const fresh = await dashboard(tech, "1.2.7");
    expect(fresh.status).toBe(200);
    expect(fresh.body.performance).not.toHaveProperty("homeHeroUrl");
    expect(fresh.body.performance.homeHeroVersion).toBe(versionOf(PNG_DATA_URL));
    expect(JSON.stringify(fresh.body)).not.toMatch(/data:image/);

    // Straight after: an old app must not be served the new shape from the cache.
    const old = await dashboard(tech);
    expect(old.body.performance.homeHeroUrl).toBe(PNG_DATA_URL);
    expect(old.body.performance).not.toHaveProperty("homeHeroVersion");
    const older = await dashboard(tech, "1.2.6+19");
    expect(older.body.performance.homeHeroUrl).toBe(PNG_DATA_URL);

    // ...nor the other way round.
    const newer = await dashboard(tech, "1.3.0");
    expect(newer.body.performance).not.toHaveProperty("homeHeroUrl");
    expect(newer.body.performance.homeHeroVersion).toBe(versionOf(PNG_DATA_URL));
  });

  test("no photo: the version is null", async () => {
    const tech = await seedTech();
    const res = await dashboard(tech, "1.2.7");
    expect(res.status).toBe(200);
    expect(res.body.performance.homeHeroVersion).toBeNull();
    expect(res.body.performance).not.toHaveProperty("homeHeroUrl");
  });

  test("a new photo changes the version at once", async () => {
    const tech = await seedTech({ homeHeroUrl: PNG_DATA_URL });
    const before = await dashboard(tech, "1.2.7");
    expect(before.body.performance.homeHeroVersion).toBe(versionOf(PNG_DATA_URL));

    // fileUploadService is mocked: it stores "https://test.local/signature.png".
    const upload = await request(techApp)
      .post("/api/technicians/home-hero")
      .set(bearer(technicianToken(tech._id)))
      .attach("homeHero", PNG, { filename: "hero.png", contentType: "image/png" });
    expect(upload.status).toBe(200);
    expect(upload.body.homeHeroVersion).toBe(versionOf("https://test.local/signature.png"));

    const after = await dashboard(tech, "1.2.7");
    expect(after.body.performance.homeHeroVersion).toBe(
      versionOf("https://test.local/signature.png")
    );
  });

  test("GET /home-hero sends the photo, cached by version", async () => {
    const tech = await seedTech({ homeHeroUrl: PNG_DATA_URL });
    const version = versionOf(PNG_DATA_URL);

    const res = await request(techApp)
      .get("/api/technicians/home-hero")
      .set(bearer(technicianToken(tech._id)))
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["cache-control"]).toBe("private, max-age=86400");
    expect(res.headers.etag).toBe(`"${version}"`);
    expect(Buffer.compare(res.body, PNG)).toBe(0);

    const again = await request(techApp)
      .get("/api/technicians/home-hero")
      .set(bearer(technicianToken(tech._id)))
      .set("If-None-Match", `"${version}"`);
    expect(again.status).toBe(304);
    expect(again.headers.etag).toBe(`"${version}"`);

    const changed = await request(techApp)
      .get("/api/technicians/home-hero")
      .set(bearer(technicianToken(tech._id)))
      .set("If-None-Match", '"0000000000000000"');
    expect(changed.status).toBe(200);
  });

  test("GET /home-hero: 404 with no photo; technicians only", async () => {
    const tech = await seedTech();
    const none = await request(techApp)
      .get("/api/technicians/home-hero")
      .set(bearer(technicianToken(tech._id)));
    expect(none.status).toBe(404);
    expect(none.headers["content-type"]).toMatch(/json/);
    expect(none.body.code).toBe("HOME_HERO_NOT_FOUND");

    const customer = await seedCustomer();
    const forbidden = await request(techApp)
      .get("/api/technicians/home-hero")
      .set(bearer(customerToken(customer._id)));
    expect(forbidden.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
describe("5. office actions tell the technician's app", () => {
  async function updatedNotices(technicianId) {
    return techApiCalls("/api/sos/notify-job-updated").filter(
      ([, body]) => body.technician_id === String(technicianId)
    );
  }

  test("a price change is told; an edit the technician does not see is not", async () => {
    const tech = await seedTech({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "accepted", price: 150 });

    const quiet = await request(adminApp)
      .put(`/api/jobs/${job._id}`)
      .set(admin())
      .send({ task_description: "Bring the long jack" });
    expect(quiet.status).toBe(200);
    await new Promise((r) => setTimeout(r, 200));
    expect(await updatedNotices(tech._id)).toHaveLength(0);

    const priced = await request(adminApp)
      .put(`/api/jobs/${job._id}`)
      .set(admin())
      .send({ price: 200 });
    expect(priced.status).toBe(200);
    const told = await until(async () => (await updatedNotices(tech._id)).length > 0);
    expect(told).toBe(true);
    const [[, body]] = await updatedNotices(tech._id);
    expect(body.job_id).toBe(String(job._id));
    expect(body.reason).toMatch(/price/);
  });

  test("the time and the issue are told too", async () => {
    const tech = await seedTech({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "accepted" });
    await request(adminApp)
      .put(`/api/jobs/${job._id}`)
      .set(admin())
      .send({ dateTime: new Date(Date.now() + DAY_MS).toISOString(), issue: "Battery" })
      .expect(200);
    await until(async () => (await updatedNotices(tech._id)).length > 0);
    const [[, body]] = await updatedNotices(tech._id);
    expect(body.reason).toMatch(/dateTime/);
    expect(body.reason).toMatch(/issue/);
  });

  test("hold, garage, garage ready and complete are told", async () => {
    const tech = await seedTech({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });

    await request(adminApp)
      .post(`/api/jobs/${job._id}/hold`)
      .set(admin())
      .send({ reason: "Waiting for parts" })
      .expect(200);
    await until(async () => (await updatedNotices(tech._id)).length >= 1);

    await request(adminApp).post(`/api/jobs/${job._id}/resume`).set(admin()).expect(200);
    await request(adminApp)
      .post(`/api/jobs/${job._id}/garage`)
      .set(admin())
      .send({ reason: "Gearbox", garage_name: "Al Khor Motors" })
      .expect(200);
    await request(adminApp).post(`/api/jobs/${job._id}/garage/ready`).set(admin()).expect(200);
    await request(adminApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(admin())
      .send({ completion_notes: "Done by the office" })
      .expect(200);

    await until(async () => (await updatedNotices(tech._id)).length >= 5);
    const reasons = (await updatedNotices(tech._id)).map(([, b]) => b.reason);
    expect(reasons).toEqual(
      expect.arrayContaining(["held", "resumed", "sent_to_garage", "garage_ready", "completed"])
    );
  });

  test("deleting a job under way frees the technician and cancels it on their phone", async () => {
    const tech = await seedTech({ currentStatus: "On Job", fcm_token: "tok-delete" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "accepted" });
    const socket = await technicianSocket(tech);
    forwardAdminCallsToTechApi();
    const cancelled = waitForEvent(socket, "jobCancelled", 8000);

    const res = await request(adminApp).delete(`/api/jobs/${job._id}`).set(admin());
    expect(res.status).toBe(200);
    expect(await Job.exists({ _id: job._id })).toBeNull();
    expect(await JobArchive.exists({ _id: job._id })).toBeTruthy();

    // The rule a cancel uses: no other job under way, so Online.
    expect((await Technician.findById(tech._id).lean()).currentStatus).toBe("Online");

    const event = await cancelled;
    expect(event.job_id).toBe(String(job._id));
    expect(event.status).toBe("cancelled");
    const [[, body]] = techApiCalls("/api/sos/notify-job-cancelled");
    expect(body).toMatchObject({
      job_id: String(job._id),
      technician_id: String(tech._id),
      technician_status: "Online",
    });
    const pushed = await until(() => fcm.sendJobCancelledPush.mock.calls.length > 0);
    expect(pushed).toBe(true);
    expect(fcm.sendJobCancelledPush.mock.calls[0][1]).toEqual({ job_id: String(job._id) });
    await until(async () => (await updatedNotices(tech._id)).length > 0);
    expect((await updatedNotices(tech._id))[0][1].reason).toBe("deleted");
  });

  test("a technician with another job under way stays On Job after a delete", async () => {
    const tech = await seedTech({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "on_hold" });
    await seedCustomerJob({ technician: tech, jobStatus: "in_progress" });

    await request(adminApp).delete(`/api/jobs/${job._id}`).set(admin()).expect(200);
    expect((await Technician.findById(tech._id).lean()).currentStatus).toBe("On Job");
    const [[, body]] = techApiCalls("/api/sos/notify-job-cancelled");
    expect(body.technician_status).toBe("On Job");
  });

  test("deleting a finished job does not cancel anything on the phone", async () => {
    const tech = await seedTech({ currentStatus: "Online" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "completed" });
    await request(adminApp).delete(`/api/jobs/${job._id}`).set(admin()).expect(200);
    expect(techApiCalls("/api/sos/notify-job-cancelled")).toHaveLength(0);
    expect((await Technician.findById(tech._id).lean()).currentStatus).toBe("Online");
    await until(async () => (await updatedNotices(tech._id)).length > 0);
    expect((await updatedNotices(tech._id))[0][1].reason).toBe("deleted");
  });
});

// ---------------------------------------------------------------------------
describe("6. a cancelled job is pushed to its technician", () => {
  test("a customer cancel sends the technician a job_cancelled push", async () => {
    const tech = await seedTech({ currentStatus: "On Job", fcm_token: "tok-cancel" });
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "accepted" });

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/cancel-customer`)
      .set(bearer(customerToken(customer._id)))
      .send({ reason: "Fixed it myself" });
    expect(res.status).toBe(200);

    const pushed = await until(() => fcm.sendJobCancelledPush.mock.calls.length > 0);
    expect(pushed).toBe(true);
    const [technician, data] = fcm.sendJobCancelledPush.mock.calls[0];
    expect(technician.fcm_token).toBe("tok-cancel");
    expect(data).toEqual({ job_id: String(job._id) });
  });

  test("a push that fails does not fail the cancel", async () => {
    fcm.sendJobCancelledPush.mockImplementationOnce(async () => {
      throw new Error("FCM is down");
    });
    const tech = await seedTech({ currentStatus: "On Job", fcm_token: "tok-down" });
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "accepted" });

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/cancel-customer`)
      .set(bearer(customerToken(customer._id)))
      .send({ reason: "Changed my mind" });
    expect(res.status).toBe(200);
    expect((await Job.findById(job._id).lean()).job_status).toBe("cancelled");
    await until(() => fcm.sendJobCancelledPush.mock.calls.length > 0);
    expect(fcm.sendJobCancelledPush).toHaveBeenCalled();
  });

  test("an office cancel reaches the technician's push too", async () => {
    const tech = await seedTech({ currentStatus: "On Job", fcm_token: "tok-office" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });
    // What the admin API's cancel posts to the tech API.
    const res = await request(techApp)
      .post("/api/sos/notify-job-cancelled")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({
        job_id: String(job._id),
        technician_id: String(tech._id),
        technician_status: "Online",
        payload: { reason: "Customer called" },
      });
    expect(res.status).toBe(200);
    await until(() => fcm.sendJobCancelledPush.mock.calls.length > 0);
    expect(fcm.sendJobCancelledPush.mock.calls[0][1]).toEqual({ job_id: String(job._id) });
  });
});

// ---------------------------------------------------------------------------
describe("7. technician sign-in renewed after a day", () => {
  function signedAt(payload, agoMs) {
    return jwt.sign(
      { ...payload, iat: Math.floor((Date.now() - agoMs) / 1000) },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );
  }

  test("a 25-hour-old token gets a new one, which works and is not renewed again", async () => {
    const tech = await seedTech();
    const old = signedAt({ id: String(tech._id), role: "technician", countryCode: "QA" }, 25 * 60 * 60 * 1000);

    const res = await request(techApp).get("/api/technicians/jobs").set(bearer(old));
    expect(res.status).toBe(200);
    const fresh = res.headers["x-refreshed-token"];
    expect(fresh).toBeTruthy();

    const claims = jwt.verify(fresh, process.env.JWT_SECRET);
    expect(claims.id).toBe(String(tech._id));
    expect(claims.role).toBe("technician");
    expect(claims.countryCode).toBe("QA");
    expect(claims.exp - claims.iat).toBe(7 * 24 * 60 * 60);
    expect(Date.now() / 1000 - claims.iat).toBeLessThan(60);

    const next = await request(techApp).get("/api/technicians/dashboard").set(bearer(fresh));
    expect(next.status).toBe(200);
    expect(next.headers["x-refreshed-token"]).toBeUndefined();
  });

  test("a token signed today is left alone", async () => {
    const tech = await seedTech();
    const res = await request(techApp)
      .get("/api/technicians/jobs")
      .set(bearer(technicianToken(tech._id)));
    expect(res.status).toBe(200);
    expect(res.headers["x-refreshed-token"]).toBeUndefined();
  });

  test("customers and deactivated technicians are not renewed", async () => {
    const customer = await seedCustomer();
    const oldCustomer = signedAt({ id: String(customer._id), role: "customer" }, 2 * DAY_MS);
    const c = await request(techApp).get("/api/customers/profile").set(bearer(oldCustomer));
    expect(c.status).toBe(200);
    expect(c.headers["x-refreshed-token"]).toBeUndefined();

    const tech = await seedTech({ isActive: false });
    const oldTech = signedAt({ id: String(tech._id), role: "technician" }, 2 * DAY_MS);
    const t = await request(techApp).get("/api/technicians/jobs").set(bearer(oldTech));
    expect(t.status).toBe(403);
    expect(t.headers["x-refreshed-token"]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
describe("8. Google Maps calls have a time limit", () => {
  let fetchSpy;
  let timeoutSpy;

  beforeEach(() => {
    process.env.GOOGLE_MAPS_API_KEY = "test-maps-key";
  });

  afterEach(() => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    fetchSpy?.mockRestore();
    timeoutSpy?.mockRestore();
    fetchSpy = null;
    timeoutSpy = null;
  });

  function hangingGoogle() {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    // The limit the controller asks for is recorded; the test waits 30 ms, not 5 s.
    timeoutSpy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(30));
    fetchSpy = jest.spyOn(global, "fetch").mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(init.signal.reason));
        })
    );
  }

  test("directions and geocode answer 504 when Google does not answer in time", async () => {
    hangingGoogle();
    const tech = await seedTech();

    const directions = await request(techApp)
      .get("/api/maps/directions?origin=25.28,51.53&destination=25.3,51.5")
      .set(bearer(technicianToken(tech._id)));
    expect(directions.status).toBe(504);
    expect(typeof directions.body.error).toBe("string");

    const geocode = await request(techApp)
      .get("/api/maps/geocode?latlng=25.28,51.53")
      .set(bearer(technicianToken(tech._id)));
    expect(geocode.status).toBe(504);
    expect(typeof geocode.body.error).toBe("string");

    expect(timeoutSpy).toHaveBeenCalledWith(5000);
    expect(fetchSpy.mock.calls.every(([, init]) => init && init.signal)).toBe(true);
  });

  test("an answer in time is passed on unchanged", async () => {
    const google = { status: "OK", routes: [{ summary: "Corniche" }] };
    fetchSpy = jest.spyOn(global, "fetch").mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => google,
    }));
    const tech = await seedTech();
    const res = await request(techApp)
      .get("/api/maps/directions?origin=25.28,51.53&destination=25.3,51.5")
      .set(bearer(technicianToken(tech._id)));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(google);
  });
});

// ---------------------------------------------------------------------------
describe("11. a new-job message names its assignment", () => {
  test("the socket event and the push carry assigned_at as an ISO string", async () => {
    const tech = await seedTech({ fcm_token: "tok-assigned" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "assigned" });
    const assignedAt = new Date(Date.now() - 5 * 60 * 1000);
    await Job.updateOne({ _id: job._id }, { $set: { assigned_at: assignedAt } });

    const socket = await technicianSocket(tech);
    const incoming = waitForEvent(socket, "newJobAssigned", 8000);
    await techApp.get("notifyAssignedTechnician")(String(job._id));

    const event = await incoming;
    expect(event.job_id).toBe(String(job._id));
    expect(event.assigned_at).toBe(assignedAt.toISOString());

    expect(fcm.sendJobAssignedPush).toHaveBeenCalled();
    const [, push] = fcm.sendJobAssignedPush.mock.calls[0];
    expect(push.assigned_at).toBe(assignedAt.toISOString());
  });

  test("a job with no assigned_at falls back to when it was last changed", async () => {
    const tech = await seedTech();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "assigned" });
    const stored = await Job.findById(job._id).lean();
    expect(stored.assigned_at).toBeUndefined();

    await techApp.get("notifyAssignedTechnician")(String(job._id));
    const [, push] = fcm.sendJobAssignedPush.mock.calls[0];
    expect(push.assigned_at).toBe(new Date(stored.updatedAt).toISOString());
  });
});

// ---------------------------------------------------------------------------
describe("12. deactivating a technician", () => {
  const toggle = (id, body) =>
    request(adminApp).patch(`/api/technicians/${id}/toggle-active`).set(admin()).send(body);

  test("an Online technician is put Offline, signed out of push and off the socket", async () => {
    const tech = await seedTech({
      currentStatus: "Online",
      onlineSessionStartedAt: new Date(Date.now() - 60 * 60 * 1000),
      fcm_token: "tok-deactivate",
    });
    const socket = await technicianSocket(tech);
    const dropped = waitForEvent(socket, "disconnect", 8000);
    forwardAdminCallsToTechApi();

    const res = await toggle(tech._id, { isActive: false });
    expect(res.status).toBe(200);

    const stored = await Technician.findById(tech._id).lean();
    expect(stored.isActive).toBe(false);
    expect(stored.currentStatus).toBe("Offline");
    expect(stored.fcm_token).toBeNull();
    // Offline through the shared helper: the online session was closed.
    expect(stored.onlineSessionStartedAt).toBeNull();

    expect(techApiCalls("/api/technicians/internal/disconnect")).toEqual([
      ["/api/technicians/internal/disconnect", { technician_id: String(tech._id) }],
    ]);
    await dropped;
    expect(socket.connected).toBe(false);
  });

  test("a technician on a job keeps On Job when the office forces it", async () => {
    const tech = await seedTech({ currentStatus: "On Job", fcm_token: "tok-on-job" });
    await seedCustomerJob({ technician: tech, jobStatus: "in_progress" });

    const res = await toggle(tech._id, { isActive: false, force: true });
    expect(res.status).toBe(200);
    const stored = await Technician.findById(tech._id).lean();
    expect(stored.isActive).toBe(false);
    expect(stored.currentStatus).toBe("On Job");
    expect(stored.fcm_token).toBeNull();
    expect(techApiCalls("/api/technicians/internal/disconnect")).toHaveLength(1);
  });

  test("the edit form's isActive=false does the same", async () => {
    const tech = await seedTech({ currentStatus: "Online", fcm_token: "tok-form" });
    const res = await request(adminApp)
      .put(`/api/technicians/${tech._id}`)
      .set(admin())
      .send({ isActive: false });
    expect(res.status).toBe(200);
    const stored = await Technician.findById(tech._id).lean();
    expect(stored.isActive).toBe(false);
    expect(stored.currentStatus).toBe("Offline");
    expect(stored.fcm_token).toBeNull();
    expect(techApiCalls("/api/technicians/internal/disconnect")).toHaveLength(1);

    // Saving the form again for someone already deactivated does nothing more.
    postToTechApi.mockClear();
    await request(adminApp)
      .put(`/api/technicians/${tech._id}`)
      .set(admin())
      .send({ isActive: false, firstName: "Renamed" })
      .expect(200);
    expect(techApiCalls("/api/technicians/internal/disconnect")).toHaveLength(0);
  });

  test("the internal route needs the shared secret and an id", async () => {
    const noSecret = await request(techApp)
      .post("/api/technicians/internal/disconnect")
      .send({ technician_id: "507f1f77bcf86cd799439011" });
    expect(noSecret.status).toBe(401);

    const noId = await request(techApp)
      .post("/api/technicians/internal/disconnect")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ technician_id: "nope" });
    expect(noId.status).toBe(400);
  });

  test("the internal route drops only that technician's sockets", async () => {
    const tech = await seedTech();
    const other = await seedTech();
    const mine = await technicianSocket(tech);
    const theirs = await technicianSocket(other);
    const dropped = waitForEvent(mine, "disconnect", 8000);

    const res = await request(techApp)
      .post("/api/technicians/internal/disconnect")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ technician_id: String(tech._id) });
    expect(res.status).toBe(200);
    await dropped;
    expect(mine.connected).toBe(false);
    await new Promise((r) => setTimeout(r, 200));
    expect(theirs.connected).toBe(true);
  });
});
