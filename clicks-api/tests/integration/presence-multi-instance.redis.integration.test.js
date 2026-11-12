/**
 * Phase 2, against a REAL Redis: two tech-api replicas on the production
 * adapter (@socket.io/redis-adapter) and real grace markers. Proves the parts
 * the in-process bus cannot: the adapter's fetchSockets / serverSideEmit /
 * broadcasts through Redis, and the node-redis SET ... PX call.
 *
 * Runs only when REDIS_TEST_URL is set (CI starts a redis service); skipped
 * otherwise. Never point it at a production Redis: it creates and deletes
 * clicks:tech:grace:* keys for its own test technicians only, but still.
 */
const path = require("path");

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;
const describeRedis = REDIS_TEST_URL ? describe : describe.skip;

process.env.TECH_PRESENCE_MODE = "shared";
process.env.TECH_DISCONNECT_OFFLINE_MS = "400";
process.env.TECH_LOCATION_STALE_MS = "1000";
process.env.TECH_PRESENCE_UNKNOWN_RETRY_MS = "300";
process.env.TECH_OFFLINE_SWEEP_MS = "600000";
if (REDIS_TEST_URL) process.env.REDIS_URL = REDIS_TEST_URL;

const { Technician, SOSRequest } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const { seedCustomer, seedTechnician, seedAdmin, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { technicianToken, customerToken, adminToken } = require("../helpers/tokens");
const {
  setRedisClientForTests,
  resetRedisClientForTests,
  closeRedis,
} = require("../../clicks-shared/utils/redisClient");
const { graceKey } = require("../../clicks-customer-tech-api/src/services/sharedPresence");

const LONG_AGO = () => new Date(Date.now() - 10 * 60 * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let redis;
let A;
let B;
const openSockets = [];
let seq = 0;

async function startReplica() {
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  const stack = await createTechAppWithSocket(); // attachSocketAdapter -> redis adapter
  const { baseUrl } = await listenServer(stack.server);
  return { ...stack, baseUrl };
}

describeRedis("shared presence over a real Redis adapter", () => {
  beforeAll(async () => {
    await connectTestDb();
    await SOSRequest.init();
    // clicks-shared resolves `redis` through NODE_PATH in production; build
    // the client from the tech-api package here and hand it to the shared
    // getter (the adapter duplicates it for its subscriber).
    const techApiDir = path.join(__dirname, "../../clicks-customer-tech-api");
    const { createClient } = require(require.resolve("redis", { paths: [techApiDir] }));
    redis = createClient({ url: REDIS_TEST_URL });
    redis.on("error", () => {});
    await redis.connect();
    setRedisClientForTests(redis);
    A = await startReplica();
    B = await startReplica();
    await sleep(300);
  });

  afterAll(async () => {
    disconnectAll(openSockets);
    for (const r of [A, B]) {
      if (!r) continue;
      await r.sosHandlers.stopPresence();
      r.sosHandlers.stopAdminLocationBatchTimer();
      await closeServer(r.server);
    }
    await closeRedis();
    try {
      await redis?.quit();
    } catch (_) {
      /* already closed */
    }
    resetRedisClientForTests();
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearCollections();
  });

  function uniq() {
    seq += 1;
    return `${Date.now()}${seq}`;
  }

  async function newTechnician() {
    const s = uniq();
    return seedTechnician({ email: `rtech-${s}@test.local`, phone: `+97455${s.slice(-7)}` });
  }

  async function connect(replica, namespace, token) {
    const socket = await connectSocket({ baseUrl: replica.baseUrl, namespace, token });
    openSockets.push(socket);
    socket.emit("register");
    await sleep(250);
    return socket;
  }

  test("the adapter sees both replicas", async () => {
    const count = await A.sosHandlers.technicianNamespace.adapter.serverCount();
    expect(count).toBeGreaterThanOrEqual(2);
  });

  test("B's ghost sweep finds A's socket through Redis and keeps them Online", async () => {
    const tech = await newTechnician();
    await connect(A, "/technician", technicianToken(tech._id));
    await Technician.updateOne(
      { _id: tech._id },
      { $set: { lastHeartbeatAt: LONG_AGO(), lastLocationAt: LONG_AGO() } }
    );

    await B.sosHandlers.__presence.runGhostSweepOnce();

    expect((await Technician.findById(tech._id)).currentStatus).toBe("Online");
    expect(await B.sosHandlers.__presence.technicianPresence(tech._id)).toBe("present");
  });

  test("disconnect on A writes a grace marker with a TTL; a reconnect on B cancels it", async () => {
    const tech = await newTechnician();
    const onA = await connect(A, "/technician", technicianToken(tech._id));
    onA.disconnect();
    await sleep(150);

    const ttl = await redis.pTTL(graceKey(tech._id));
    expect(ttl).toBeGreaterThan(0);
    expect(A.sosHandlers.__presence.pendingTimerCount()).toBe(1);

    await connect(B, "/technician", technicianToken(tech._id));
    expect(await redis.get(graceKey(tech._id))).toBeNull();
    expect(A.sosHandlers.__presence.pendingTimerCount()).toBe(0); // serverSideEmit via Redis
    await sleep(600);
    expect((await Technician.findById(tech._id)).currentStatus).toBe("Online");
  });

  test("an SOS created on A reaches a dispatcher on B, and the claim reaches the customer", async () => {
    const s = uniq();
    const customer = await seedCustomer({
      email: `rcust-${s}@test.local`,
      phone_number: `+97450${s.slice(-7)}`,
    });
    const adminId = "507f1f77bcf86cd799439051";
    await seedAdmin({ _id: adminId });
    const customerSocket = await connect(A, "/customer", customerToken(customer._id));
    const dispatcher = await connect(B, "/admin", adminToken("Super Admin", adminId));

    const seen = waitForEvent(dispatcher, "newSOSRequest", 10000);
    customerSocket.emit("createSOS", { latitude: JOB_LAT, longitude: JOB_LNG, skip_vehicle: true });
    const sos = await seen;

    const inCall = waitForEvent(customerSocket, "sosInCall", 10000);
    dispatcher.emit("sosAccepted", { sos_id: String(sos.sos_id), customer_id: String(customer._id) });
    expect(String((await inCall).sos_id)).toBe(String(sos.sos_id));
  });
});
