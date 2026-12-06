/**
 * Phase 2: TECH_PRESENCE_MODE=shared across two replicas.
 *
 * Two full tech-api stacks (A and B) share one Mongo and an in-process
 * cluster adapter (tests/helpers/clusterBus.js) that behaves like the Redis
 * adapter: shared rooms, broadcasts, fetchSockets and serverSideEmit. Grace
 * markers go to an in-memory Redis.
 *
 * The rule under test: a replica never Offlines a technician who is connected
 * to another replica, or whose disconnect another replica is still timing;
 * a technician who really left goes Offline exactly once; a doubt is never a
 * reason to Offline anyone; and SOS, job and location events still cross
 * replicas.
 */
process.env.TECH_PRESENCE_MODE = "shared";
process.env.TECH_DISCONNECT_OFFLINE_MS = "400";
process.env.TECH_LOCATION_STALE_MS = "1000";
process.env.TECH_PRESENCE_UNKNOWN_RETRY_MS = "300";
process.env.TECH_PRESENCE_PROBE_TIMEOUT_MS = "300";
// Interval sweeps stay out of the way; tests run them explicitly.
process.env.TECH_OFFLINE_SWEEP_MS = "600000";

const { Technician, TechnicianEarnings, SOSRequest } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  expectNoEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const {
  seedCustomer,
  seedCustomerJob,
  seedTechnician,
  seedAdmin,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { technicianToken, customerToken, adminToken } = require("../helpers/tokens");
const { createClusterBus, MessageType } = require("../helpers/clusterBus");
const { createMemoryRedis } = require("../helpers/memoryRedis");
const {
  setRedisClientForTests,
  resetRedisClientForTests,
} = require("../../clicks-shared/utils/redisClient");
const { graceKey } = require("../../clicks-customer-tech-api/src/services/sharedPresence");

const LONG_AGO = () => new Date(Date.now() - 10 * 60 * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bus = createClusterBus();
const redis = createMemoryRedis();
let A;
let B;
const openSockets = [];
let seq = 0;

async function startReplica() {
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  const stack = await createTechAppWithSocket({ socketAdapter: bus.Adapter });
  const { baseUrl } = await listenServer(stack.server);
  return { ...stack, baseUrl };
}

beforeAll(async () => {
  await connectTestDb();
  await SOSRequest.init();
  setRedisClientForTests(redis);
  A = await startReplica();
  B = await startReplica();
  await sleep(500); // first heartbeats: each replica sees the other
});

afterAll(async () => {
  disconnectAll(openSockets);
  for (const r of [A, B]) {
    await r.sosHandlers.stopPresence();
    r.sosHandlers.stopAdminLocationBatchTimer();
    await closeServer(r.server);
  }
  resetRedisClientForTests();
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  redis.clear();
  bus.heal();
});

function uniq() {
  seq += 1;
  return `${Date.now()}${seq}`;
}

function newTechnician(overrides = {}) {
  const s = uniq();
  return seedTechnician({
    email: `mi-tech-${s}@test.local`,
    phone: `+97455${s.slice(-7)}`,
    ...overrides,
  });
}

function newCustomer() {
  const s = uniq();
  return seedCustomer({
    email: `mi-customer-${s}@test.local`,
    phone_number: `+97450${s.slice(-7)}`,
  });
}

async function connect(replica, namespace, token, { register = true } = {}) {
  const socket = await connectSocket({ baseUrl: replica.baseUrl, namespace, token });
  openSockets.push(socket);
  if (register) socket.emit("register");
  await sleep(200);
  return socket;
}

const connectTechnician = (replica, tech) =>
  connect(replica, "/technician", technicianToken(tech._id));

async function connectLiveMap(replica, adminId) {
  await seedAdmin({ _id: adminId });
  const socket = await connect(replica, "/admin", adminToken("Super Admin", adminId));
  socket.emit("joinLiveMap");
  await sleep(100);
  return socket;
}

async function ageHeartbeat(technicianId) {
  await Technician.updateOne(
    { _id: technicianId },
    { $set: { lastHeartbeatAt: LONG_AGO(), lastLocationAt: LONG_AGO() } }
  );
}

async function hoursOnline(technicianId) {
  const earnings = await TechnicianEarnings.findOne({ technician_id: technicianId }).lean();
  return (earnings?.weekly_earnings || []).reduce((sum, w) => sum + (w.hours_online || 0), 0);
}

function countEvents(socket, event) {
  const seen = [];
  socket.on(event, (p) => seen.push(p));
  return seen;
}

const status = async (id) => (await Technician.findById(id)).currentStatus;

describe("a technician connected to one replica is never Offlined by the other", () => {
  test("B's ghost sweep finds A's socket through the cluster and refreshes instead", async () => {
    const tech = await newTechnician();
    await connectTechnician(A, tech);
    const map = await connectLiveMap(B, "507f1f77bcf86cd799439031");
    const offline = countEvents(map, "technicianOffline");
    await ageHeartbeat(tech._id);

    await B.sosHandlers.__presence.runGhostSweepOnce();

    const after = await Technician.findById(tech._id);
    expect(after.currentStatus).toBe("Online");
    expect(after.lastHeartbeatAt.getTime()).toBeGreaterThan(Date.now() - 5000);
    await sleep(200);
    expect(offline).toHaveLength(0);
  });

  test("B's connected-technician refresh pass (from main) finds A's socket; it never Offlines", async () => {
    const here = await newTechnician();
    await connectTechnician(A, here);
    const gone = await newTechnician();
    await ageHeartbeat(here._id);
    await ageHeartbeat(gone._id);

    await B.sosHandlers.__presence.runPresenceRefreshOnce();

    const after = await Technician.findById(here._id);
    expect(after.currentStatus).toBe("Online");
    expect(after.lastHeartbeatAt.getTime()).toBeGreaterThan(Date.now() - 5000);
    // Nobody holds a socket for this one: the pass leaves them for the sweeps.
    const left = await Technician.findById(gone._id);
    expect(left.currentStatus).toBe("Online");
    expect(left.lastHeartbeatAt.getTime()).toBeLessThan(Date.now() - 60000);
  });

  test("a reconnect on B cancels A's disconnect timer and deletes the grace marker", async () => {
    const tech = await newTechnician();
    const onA = await connectTechnician(A, tech);
    onA.disconnect();
    await sleep(100);
    expect(A.sosHandlers.__presence.pendingTimerCount()).toBe(1);
    expect(redis.keys(graceKey(tech._id))).toHaveLength(1);

    await connectTechnician(B, tech);

    expect(A.sosHandlers.__presence.pendingTimerCount()).toBe(0);
    expect(redis.keys(graceKey(tech._id))).toHaveLength(0);
    await sleep(700); // past A's grace
    expect(await status(tech._id)).toBe("Online");
  });

  test("a lost cancel message is still safe: A's timer asks the cluster and finds B", async () => {
    const tech = await newTechnician();
    const onA = await connectTechnician(A, tech);
    onA.disconnect();
    await sleep(100);
    bus.dropTypes.add(MessageType.SERVER_SIDE_EMIT);

    await connectTechnician(B, tech);
    expect(A.sosHandlers.__presence.pendingTimerCount()).toBe(1);
    await ageHeartbeat(tech._id); // nothing but the probe protects them now

    await sleep(700); // A's grace fires
    expect(await status(tech._id)).toBe("Online");
    expect(A.sosHandlers.__presence.pendingTimerCount()).toBe(0);
  });
});

describe("a technician who really left goes Offline exactly once", () => {
  test("B's sweep defers to A's grace; A's timer then Offlines once and counts hours once", async () => {
    const tech = await newTechnician();
    const onA = await connectTechnician(A, tech);
    const map = await connectLiveMap(B, "507f1f77bcf86cd799439032");
    const offline = countEvents(map, "technicianOffline");
    await Technician.updateOne(
      { _id: tech._id },
      { $set: { onlineSessionStartedAt: new Date(Date.now() - 2 * 3600 * 1000) } }
    );
    await ageHeartbeat(tech._id);

    onA.disconnect();
    await sleep(100);
    await B.sosHandlers.__presence.runGhostSweepOnce();
    expect(await status(tech._id)).toBe("Online"); // A's grace owns it

    await sleep(700);
    const after = await Technician.findById(tech._id);
    expect(after.currentStatus).toBe("Offline");
    expect(after.autoOfflineAt).toBeInstanceOf(Date);
    expect(redis.keys(graceKey(tech._id))).toHaveLength(0);

    await B.sosHandlers.__presence.runGhostSweepOnce();
    await sleep(200);
    expect(offline).toHaveLength(1); // A's decision reached B's dispatcher, once
    const hours = await hoursOnline(tech._id);
    expect(hours).toBeGreaterThan(1.9);
    expect(hours).toBeLessThan(2.1);
  });

  test("sweeps started on both replicas at once: one runs, one Offline, one session", async () => {
    const tech = await newTechnician({
      lastHeartbeatAt: LONG_AGO(),
      lastLocationAt: LONG_AGO(),
      onlineSessionStartedAt: new Date(Date.now() - 3600 * 1000),
    });
    const map = await connectLiveMap(A, "507f1f77bcf86cd799439033");
    const offline = countEvents(map, "technicianOffline");

    await Promise.all([
      A.sosHandlers.__presence.runGhostSweepOnce(),
      B.sosHandlers.__presence.runGhostSweepOnce(),
    ]);

    await sleep(200);
    expect(await status(tech._id)).toBe("Offline");
    expect(offline).toHaveLength(1);
    const hours = await hoursOnline(tech._id);
    expect(hours).toBeGreaterThan(0.95);
    expect(hours).toBeLessThan(1.05);
  });
});

describe("a doubt is never a reason to Offline anyone", () => {
  test("cluster answers lost: no Offline, counted as unknown; recovers once healed", async () => {
    const tech = await newTechnician();
    await connectTechnician(A, tech);
    await ageHeartbeat(tech._id);
    bus.dropResponses = true;

    await B.sosHandlers.__presence.runGhostSweepOnce();
    expect(await status(tech._id)).toBe("Online");
    const stats = B.sosHandlers.__presence.stats();
    expect(stats.unknown).toBeGreaterThan(0);
    expect(stats.unknownSince).not.toBeNull();

    bus.heal();
    await B.sosHandlers.__presence.runGhostSweepOnce();
    const after = await Technician.findById(tech._id);
    expect(after.currentStatus).toBe("Online");
    expect(after.lastHeartbeatAt.getTime()).toBeGreaterThan(Date.now() - 5000);
    expect(B.sosHandlers.__presence.stats().unknownSince).toBeNull();
  });

  test("Redis unreadable: the sweep cannot rule out another replica's grace, so it waits", async () => {
    const tech = await newTechnician({ lastHeartbeatAt: LONG_AGO(), lastLocationAt: LONG_AGO() });
    redis.fail(true);
    await B.sosHandlers.__presence.runGhostSweepOnce();
    expect(await status(tech._id)).toBe("Online");

    redis.fail(false);
    await B.sosHandlers.__presence.runGhostSweepOnce();
    expect(await status(tech._id)).toBe("Offline");
  });

  test("newJobAssigned still reaches a technician on A when B's probe cannot answer", async () => {
    const customer = await newCustomer();
    const tech = await newTechnician({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "assigned" });
    const socket = await connectTechnician(A, tech);
    bus.dropResponses = true;

    const assigned = waitForEvent(socket, "newJobAssigned", 5000);
    const socketOk = await B.sosHandlers.notifyAssignedTechnician(job._id);
    const payload = await assigned;

    expect(payload.job_id).toBe(String(job._id));
    expect(socketOk).toBe(false); // the probe was unknown; the emit went out anyway
  });
});

describe("the admin map agrees across replicas", () => {
  test("an Offline decided on A stops B from batching that technician's fixes, Online resumes", async () => {
    const tech = await newTechnician();
    const id = String(tech._id);
    const map = await connectLiveMap(A, "507f1f77bcf86cd799439034");
    const batchedIds = [];
    map.on("technicianLocationBatch", (p) => {
      for (const u of p?.updates || []) batchedIds.push(String(u.technician_id));
    });

    await A.sosHandlers.notifyAdminTechnicianPresence(id, "Offline");
    await sleep(100);
    B.sosHandlers.notifyAdminTechnicianLocation(id, JOB_LAT, JOB_LNG, new Date(), new Date());
    await sleep(2600); // past B's batch flush
    expect(batchedIds).not.toContain(id); // no resurrected marker from B

    await A.sosHandlers.notifyAdminTechnicianPresence(id, "Online");
    await sleep(100);
    B.sosHandlers.notifyAdminTechnicianLocation(id, JOB_LAT, JOB_LNG, new Date(), new Date());
    await sleep(2600);
    expect(batchedIds).toContain(id);
  });
});

describe("the live path crosses replicas", () => {
  test("SOS created on A, two dispatchers race on A and B: one claim, one sosInCall", async () => {
    const customer = await newCustomer();
    const adminA = "507f1f77bcf86cd799439041";
    const adminB = "507f1f77bcf86cd799439042";
    await seedAdmin({ _id: adminA });
    await seedAdmin({ _id: adminB });
    const customerSocket = await connect(A, "/customer", customerToken(customer._id));
    const dispatcherA = await connect(A, "/admin", adminToken("Super Admin", adminA));
    const dispatcherB = await connect(B, "/admin", adminToken("Super Admin", adminB));

    const seenOnB = waitForEvent(dispatcherB, "newSOSRequest", 10000);
    customerSocket.emit("createSOS", { latitude: JOB_LAT, longitude: JOB_LNG, skip_vehicle: true });
    const sos = await seenOnB;
    const sosId = String(sos.sos_id);

    const inCall = countEvents(customerSocket, "sosInCall");
    dispatcherA.emit("sosAccepted", { sos_id: sosId, customer_id: String(customer._id) });
    dispatcherB.emit("sosAccepted", { sos_id: sosId, customer_id: String(customer._id) });
    await sleep(1500);

    const doc = await SOSRequest.findById(sosId);
    expect(doc.status).toBe("in_call");
    expect([adminA, adminB]).toContain(String(doc.claimed_by));
    expect(inCall).toHaveLength(1);
  });

  test("a fix from a technician on A reaches the customer on B (and no one else)", async () => {
    const customer = await newCustomer();
    const other = await newCustomer();
    const tech = await newTechnician({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ customer, technician: tech });
    const customerSocket = await connect(B, "/customer", customerToken(customer._id));
    const otherSocket = await connect(B, "/customer", customerToken(other._id));
    const techSocket = await connectTechnician(A, tech);

    const update = waitForEvent(customerSocket, "locationUpdate", 10000);
    const quiet = expectNoEvent(otherSocket, "locationUpdate", 1500);
    techSocket.emit("updateLocation", {
      latitude: JOB_LAT + 0.001,
      longitude: JOB_LNG + 0.001,
      job_id: String(job._id),
    });

    expect(String((await update).job_id)).toBe(String(job._id));
    await quiet;
  });
});
