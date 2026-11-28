/**
 * Dispatcher QA 28 Nov: what the admin website hears over its live connection.
 *
 * - A failed SOS claim is told to the loser only (it made every screen chime).
 * - /api/sos/notify-claim tells dispatch what the SOS really is now: claimed,
 *   back in the queue (hand-back) or handled (closed / scheduled / job).
 * - The SOS popup gets after-hours and the customer's bookings.
 * - The hold-request popup gets the job number and the technician's name.
 * - "I handled this" from one screen takes the popup down on the others, but
 *   only when the booking / hold request really is closed.
 * - A new support ticket reaches only its own market's admins.
 */
const request = require("supertest");
const {
  Job,
  SOSRequest,
  ServiceRequest,
} = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  expectNoEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const { seedAdmin, seedCustomer, seedTechnician, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");
const registry = require("../../clicks-shared/services/countryRegistry");

const ADMIN_A = "507f1f77bcf86cd799439081";
const ADMIN_B = "507f1f77bcf86cd799439082";
const ADMIN_C = "507f1f77bcf86cd799439083";
const ADMIN_EG = "507f1f77bcf86cd799439084";

let app;
let server;
let baseUrl;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
  await SOSRequest.init();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ app, server } = await createTechAppWithSocket());
  ({ baseUrl } = await listenServer(server));
});

afterAll(async () => {
  disconnectAll(openSockets);
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  clearCountCache();
  registry.clearCountryCache();
  await seedAdmin({ _id: ADMIN_A, role: "Job Dispatcher" });
  await seedAdmin({ _id: ADMIN_B, role: "Job Dispatcher" });
  await seedAdmin({ _id: ADMIN_C, role: "Job Dispatcher" });
});

afterEach(() => {
  disconnectAll(openSockets.splice(0));
});

async function adminSocket(id, role = "Job Dispatcher") {
  const socket = await connectSocket({ baseUrl, namespace: "/admin", token: adminToken(role, id) });
  openSockets.push(socket);
  socket.emit("register", id);
  await new Promise((r) => setTimeout(r, 50));
  return socket;
}

async function pendingSos(customer, extra = {}) {
  return SOSRequest.create({
    customer_id: customer._id,
    location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    status: "pending",
    ...extra,
  });
}

const notifyClaim = (body) =>
  request(app)
    .post("/api/sos/notify-claim")
    .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
    .send(body);

test("a failed claim is told to the loser only; nobody else hears a second sosClaimed", async () => {
  const customer = await seedCustomer();
  const sos = await pendingSos(customer);
  const a = await adminSocket(ADMIN_A);
  const b = await adminSocket(ADMIN_B);
  const c = await adminSocket(ADMIN_C);

  const firstClaim = waitForEvent(c, "sosClaimed", 5000);
  a.emit("sosAccepted", { sos_id: String(sos._id), customer_id: String(customer._id) });
  const claimed = await firstClaim;
  expect(claimed).toMatchObject({ sos_id: String(sos._id), admin_id: ADMIN_A });
  const stored = await SOSRequest.findById(sos._id).lean();
  expect(stored.claim_renewed_at).toBeTruthy();

  const quiet = expectNoEvent(c, "sosClaimed", 800);
  const loserError = waitForEvent(b, "error", 5000);
  b.emit("sosAccepted", { sos_id: String(sos._id), customer_id: String(customer._id) });
  expect(await loserError).toMatchObject({ code: "SOS_ALREADY_CLAIMED", sos_id: String(sos._id) });
  await quiet;
});

describe("notify-claim reports the SOS as it is now", () => {
  test("in call: sosClaimed names the holder stored on the SOS", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, {
      status: "in_call",
      claimed_by: ADMIN_A,
      claimed_at: new Date(),
    });
    const c = await adminSocket(ADMIN_C);
    const evt = waitForEvent(c, "sosClaimed", 5000);
    const res = await notifyClaim({ sos_id: String(sos._id), admin_id: ADMIN_B });
    expect(res.status).toBe(200);
    expect(await evt).toMatchObject({ sos_id: String(sos._id), admin_id: ADMIN_A });
  });

  test("back in the queue: every dispatcher gets sosClaimReleased", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, { escalation_level: 1, outstanding_balance: 40 });
    const c = await adminSocket(ADMIN_C);
    const evt = waitForEvent(c, "sosClaimReleased", 5000);
    const noClaim = expectNoEvent(c, "sosClaimed", 600);
    await notifyClaim({ sos_id: String(sos._id), admin_id: ADMIN_A }).expect(200);
    expect(await evt).toMatchObject({
      sos_id: String(sos._id),
      previous_admin_id: ADMIN_A,
      status: "pending",
      reason: "handed_back",
      escalation_level: 1,
      outstanding_balance: 40,
    });
    await noClaim;
  });

  test("closed or scheduled: sosHandled takes the popup down", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, { status: "not_a_job", outcome: "not_a_job" });
    const c = await adminSocket(ADMIN_C);
    const evt = waitForEvent(c, "sosHandled", 5000);
    await notifyClaim({ sos_id: String(sos._id), admin_id: ADMIN_A }).expect(200);
    expect(await evt).toMatchObject({ sos_id: String(sos._id), status: "not_a_job" });
  });
});

test("the SOS popup gets after-hours and the customer's upcoming bookings", async () => {
  const customer = await seedCustomer();
  const booking = await ServiceRequest.create({
    customer_id: customer._id,
    service_type: "Oil Change",
    timing: "scheduled",
    scheduled_for: new Date(Date.now() + 3 * 24 * 3600 * 1000),
    location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    status: "pending",
  });
  const admin = await adminSocket(ADMIN_A);
  const customerSocket = await connectSocket({
    baseUrl,
    namespace: "/customer",
    token: customerToken(customer._id),
  });
  openSockets.push(customerSocket);
  const alert = waitForEvent(admin, "newSOSRequest", 10000);
  customerSocket.emit("createSOS", { latitude: JOB_LAT, longitude: JOB_LNG, skip_vehicle: true });
  const payload = await alert;
  expect(typeof payload.after_hours).toBe("boolean");
  expect(payload.upcoming_bookings).toEqual([
    expect.objectContaining({ id: String(booking._id), service_type: "Oil Change" }),
  ]);
  // Small: no photos or whole booking documents in a broadcast.
  expect(Object.keys(payload.upcoming_bookings[0]).sort()).toEqual(
    ["id", "overdue", "scheduled_for", "service_type"].sort()
  );
});

test("the hold-request popup gets the job number and the technician's name", async () => {
  const technician = await seedTechnician({ firstName: "Omar", lastName: "Haddad" });
  // Written through the driver: the lookup reads only these fields.
  const { insertedId: jobId } = await Job.collection.insertOne({
    clientName: "Sara",
    job_reference: "J-2211",
    job_status: "in_progress",
    assignedTechnician: technician._id,
    countryCode: "QA",
  });
  const admin = await adminSocket(ADMIN_A);
  const evt = waitForEvent(admin, "holdRequestPending", 5000);
  // The technician API sends only ids (jobController.requestHold).
  await app.get("notifyAdminHoldRequest")({
    job_id: String(jobId),
    technician_id: String(technician._id),
    reason: "Waiting for a part",
  });
  expect(await evt).toMatchObject({
    job_id: String(jobId),
    job_reference: "J-2211",
    technician_name: "Omar Haddad",
    clientName: "Sara",
    reason: "Waiting for a part",
  });
});

describe("I handled this: the popup comes down on the other screens", () => {
  test("a booking still pending is not withdrawn; a declined one is", async () => {
    const customer = await seedCustomer();
    const booking = await ServiceRequest.create({
      customer_id: customer._id,
      service_type: "Car Wash",
      timing: "immediate",
      location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
      status: "pending",
    });
    const a = await adminSocket(ADMIN_A);
    const c = await adminSocket(ADMIN_C);

    const quiet = expectNoEvent(c, "serviceRequestCancelled", 600);
    const open = await a
      .timeout(5000)
      .emitWithAck("adminHandled", { kind: "service_request", id: String(booking._id) });
    expect(open).toMatchObject({ ok: false, code: "STILL_OPEN" });
    await quiet;

    await ServiceRequest.updateOne({ _id: booking._id }, { $set: { status: "cancelled" } });
    const evt = waitForEvent(c, "serviceRequestCancelled", 5000);
    const done = await a
      .timeout(5000)
      .emitWithAck("adminHandled", { kind: "service_request", id: String(booking._id) });
    expect(done).toEqual({ ok: true });
    expect(await evt).toMatchObject({
      service_request_id: String(booking._id),
      status: "cancelled",
      handled: true,
    });
  });

  test("a hold request is withdrawn only once it is decided", async () => {
    const inserted = await Job.collection.insertOne({
      clientName: "Sara",
      job_status: "in_progress",
      hold_request: { status: "pending", reason: "Part" },
      countryCode: "QA",
    });
    const id = String(inserted.insertedId);
    const a = await adminSocket(ADMIN_A);
    const c = await adminSocket(ADMIN_C);

    const open = await a.timeout(5000).emitWithAck("adminHandled", { kind: "hold_request", id });
    expect(open.code).toBe("STILL_OPEN");

    await Job.collection.updateOne(
      { _id: inserted.insertedId },
      { $set: { "hold_request.status": "approved", job_status: "on_hold" } }
    );
    const evt = waitForEvent(c, "holdRequestResolved", 5000);
    const done = await a.timeout(5000).emitWithAck("adminHandled", { kind: "hold_request", id });
    expect(done.ok).toBe(true);
    expect(await evt).toMatchObject({ job_id: id, status: "approved", job_status: "on_hold" });

    const bad = await a.timeout(5000).emitWithAck("adminHandled", { kind: "hold_request", id: "x" });
    expect(bad.code).toBe("BAD_ID");
  });
});

test("a new support ticket reaches its own market's admins only", async () => {
  const { Admin } = require("../../clicks-shared/models");
  await Admin.create({
    _id: ADMIN_EG,
    firstName: "Egypt",
    lastName: "Dispatcher",
    role: "Job Dispatcher",
    countryCode: "EG",
    email: `eg-dispatcher-${Date.now()}@test.local`,
    phone: "+97466600009",
    password: "x".repeat(20),
    isActive: true,
  });
  const customer = await seedCustomer();
  const qa = await adminSocket(ADMIN_A);
  const eg = await adminSocket(ADMIN_EG);

  const heard = waitForEvent(qa, "newSupportTicket", 5000);
  const notHeard = expectNoEvent(eg, "newSupportTicket", 1200);
  const res = await request(app)
    .post("/api/contact-us")
    .set(bearer(customerToken(customer._id)))
    .send({ category: "general_inquiry", description: "Where is my receipt?" });
  expect(res.status).toBe(201);
  const payload = await heard;
  expect(payload.ticket_id).toBeTruthy();
  await notHeard;
});

describe("the admin socket refuses a revoked sign-in, as REST does", () => {
  const jwt = require("../../clicks-admin-api/node_modules/jsonwebtoken");
  const { Admin } = require("../../clicks-shared/models");
  const signed = (extra = {}) =>
    jwt.sign({ id: ADMIN_A, role: "Job Dispatcher", ...extra }, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
  const dial = (token) => connectSocket({ baseUrl, namespace: "/admin", token });

  test("a token from before versions existed still connects; a revoked one does not", async () => {
    // Older tokens carry no authTokenVersion: missing counts as 0 on both sides.
    const legacy = await dial(signed());
    openSockets.push(legacy);
    expect(legacy.connected).toBe(true);

    await Admin.updateOne({ _id: ADMIN_A }, { $set: { authTokenVersion: 2 } });
    await expect(dial(signed({ authTokenVersion: 1 }))).rejects.toThrow("Unauthorized");
    await expect(dial(signed())).rejects.toThrow("Unauthorized");

    const current = await dial(signed({ authTokenVersion: 2 }));
    openSockets.push(current);
    expect(current.connected).toBe(true);
  });

  test("an open socket revoked since it connected is cut off when it asks for the Live Map", async () => {
    const socket = await dial(signed({ authTokenVersion: 0 }));
    openSockets.push(socket);

    // Still good: it joins and stays connected.
    socket.emit("joinLiveMap");
    await new Promise((r) => setTimeout(r, 300));
    expect(socket.connected).toBe(true);

    await Admin.updateOne({ _id: ADMIN_A }, { $set: { authTokenVersion: 1 } });
    const refused = waitForEvent(socket, "error", 5000);
    const closed = waitForEvent(socket, "disconnect", 5000);
    socket.emit("joinLiveMap");
    expect(await refused).toMatchObject({ code: "SESSION_REVOKED" });
    expect(await closed).toBe("io server disconnect");
  });
});

test("an unknown kind or id is refused without a broadcast", async () => {
  const a = await adminSocket(ADMIN_A);
  const c = await adminSocket(ADMIN_C);
  const quiet = expectNoEvent(c, "serviceRequestCancelled", 500);
  const res = await a
    .timeout(5000)
    .emitWithAck("adminHandled", { kind: "lead", id: String(new mongoose.Types.ObjectId()) });
  expect(res.code).toBe("UNKNOWN_KIND");
  await quiet;
});
