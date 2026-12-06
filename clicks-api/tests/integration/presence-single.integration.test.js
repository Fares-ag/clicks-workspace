/**
 * P1-a/b/c: TECH_PRESENCE_MODE=single on one replica.
 *
 * Today (legacy) "does this technician still have a socket?" goes through the
 * socket adapter's fetchSockets(), and any error reads as "no". With Redis
 * attached that turns a Redis blip into a forced Offline of a connected
 * technician, and silently skips newJobAssigned. `single` answers from this
 * process's own rooms, never Offlines on a doubt, flips Offline atomically
 * (never over On Job) and counts each online session once.
 */
process.env.TECH_DISCONNECT_OFFLINE_MS = "400";
process.env.TECH_LOCATION_STALE_MS = "1000";
process.env.TECH_PRESENCE_UNKNOWN_RETRY_MS = "300";
// Interval sweeps stay out of the way; tests run them explicitly.
process.env.TECH_OFFLINE_SWEEP_MS = "600000";

const { Technician, TechnicianEarnings } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const { seedCustomer, seedCustomerJob, seedTechnician } = require("../helpers/seed");
const { technicianToken } = require("../helpers/tokens");
const {
  autoOfflineIfStillOnline,
  accrueOnlineSession,
} = require("../../clicks-shared/services/technicianOnlineHours");

const LONG_AGO = () => new Date(Date.now() - 10 * 60 * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer(mode) {
  process.env.TECH_PRESENCE_MODE = mode;
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  const stack = await createTechAppWithSocket();
  const { baseUrl } = await listenServer(stack.server);
  return { ...stack, baseUrl };
}

let single;
let legacy;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
  single = await startServer("single");
  legacy = await startServer("legacy");
  process.env.TECH_PRESENCE_MODE = "single"; // for the direct service calls below
});

afterAll(async () => {
  disconnectAll(openSockets);
  single.sosHandlers.__presence.stop();
  legacy.sosHandlers.__presence.stop();
  await closeServer(single.server);
  await closeServer(legacy.server);
  await disconnectTestDb();
});

let restoreAdapters = [];
beforeEach(async () => {
  await clearCollections();
});
afterEach(() => {
  for (const restore of restoreAdapters) restore();
  restoreAdapters = [];
});

/** Make the adapter's cluster fetchSockets fail, like a Redis blip would. */
function breakFetchSockets(stack) {
  const adapter = stack.sosHandlers.technicianNamespace.adapter;
  const original = adapter.fetchSockets;
  adapter.fetchSockets = () => Promise.reject(new Error("simulated redis timeout"));
  restoreAdapters.push(() => {
    adapter.fetchSockets = original;
  });
}

function fakeServerCount(stack, count) {
  const adapter = stack.sosHandlers.technicianNamespace.adapter;
  const original = adapter.serverCount;
  adapter.serverCount = () => Promise.resolve(count);
  restoreAdapters.push(() => {
    adapter.serverCount = original;
  });
}

async function connectTechnician(stack, technician) {
  const socket = await connectSocket({
    baseUrl: stack.baseUrl,
    namespace: "/technician",
    token: technicianToken(technician._id),
  });
  openSockets.push(socket);
  socket.emit("register");
  await sleep(200);
  return socket;
}

/** register refreshes lastHeartbeatAt; age it so the sweeps consider the tech. */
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

describe("a Redis error can no longer force a connected technician Offline", () => {
  test("legacy reproduces the hazard: the ghost sweep Offlines a connected technician", async () => {
    const tech = await seedTechnician();
    await connectTechnician(legacy, tech);
    await ageHeartbeat(tech._id);
    breakFetchSockets(legacy);

    await legacy.sosHandlers.__presence.runGhostSweepOnce();

    expect((await Technician.findById(tech._id)).currentStatus).toBe("Offline");
  });

  test("single: the same blip leaves them Online and refreshes their heartbeat", async () => {
    const tech = await seedTechnician();
    await connectTechnician(single, tech);
    await ageHeartbeat(tech._id);
    breakFetchSockets(single);

    await single.sosHandlers.__presence.runGhostSweepOnce();

    const after = await Technician.findById(tech._id);
    expect(after.currentStatus).toBe("Online");
    expect(after.autoOfflineAt || null).toBeNull();
    expect(after.lastHeartbeatAt.getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  test("main's refresh pass, legacy: a blip skips the refresh (unchanged from main)", async () => {
    const tech = await seedTechnician();
    await connectTechnician(legacy, tech);
    await ageHeartbeat(tech._id);
    breakFetchSockets(legacy);

    await legacy.sosHandlers.__presence.runPresenceRefreshOnce();

    const after = await Technician.findById(tech._id);
    expect(after.currentStatus).toBe("Online");
    expect(after.lastHeartbeatAt.getTime()).toBeLessThan(Date.now() - 60000);
  });

  test("main's refresh pass, single: the same blip still refreshes from this process's rooms", async () => {
    const tech = await seedTechnician();
    await connectTechnician(single, tech);
    await ageHeartbeat(tech._id);
    breakFetchSockets(single);

    await single.sosHandlers.__presence.runPresenceRefreshOnce();

    const after = await Technician.findById(tech._id);
    expect(after.currentStatus).toBe("Online");
    expect(after.lastHeartbeatAt.getTime()).toBeGreaterThan(Date.now() - 5000);
  });

  test("single: newJobAssigned is still delivered while fetchSockets fails", async () => {
    const customer = await seedCustomer();
    const tech = await seedTechnician({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "assigned" });
    const socket = await connectTechnician(single, tech);
    breakFetchSockets(single);

    const assigned = waitForEvent(socket, "newJobAssigned", 5000);
    const socketOk = await single.sosHandlers.notifyAssignedTechnician(job._id);
    const payload = await assigned;

    expect(payload.job_id).toBe(String(job._id));
    expect(socketOk).toBe(true);
  });
});

describe("single: a technician who really left still goes Offline, once", () => {
  test("disconnect + stale heartbeat -> Offline after the grace; hours counted once", async () => {
    const tech = await seedTechnician();
    const socket = await connectTechnician(single, tech);
    await Technician.updateOne(
      { _id: tech._id },
      { $set: { onlineSessionStartedAt: new Date(Date.now() - 2 * 3600 * 1000) } }
    );
    await ageHeartbeat(tech._id);

    socket.disconnect();
    await sleep(900);

    const after = await Technician.findById(tech._id);
    expect(after.currentStatus).toBe("Offline");
    expect(after.autoOfflineAt).toBeInstanceOf(Date);

    // A sweep afterwards must not add the session again.
    await single.sosHandlers.__presence.runGhostSweepOnce();
    const hours = await hoursOnline(tech._id);
    expect(hours).toBeGreaterThan(1.9);
    expect(hours).toBeLessThan(2.1);
  });
});

describe("single: another server in sight means 'unknown', never Offline", () => {
  test("disconnect while the adapter reports 2 servers stays Online, then resolves alone", async () => {
    const tech = await seedTechnician();
    const socket = await connectTechnician(single, tech);
    await ageHeartbeat(tech._id);

    fakeServerCount(single, 2);
    await single.sosHandlers.__presence.checkServerCount();
    expect(single.sosHandlers.__presence.stats().otherServersSeen).toBe(true);

    socket.disconnect();
    await sleep(900);
    expect((await Technician.findById(tech._id)).currentStatus).toBe("Online");
    expect(single.sosHandlers.__presence.pendingTimerCount()).toBeGreaterThan(0);
    expect(single.sosHandlers.__presence.stats().unknown).toBeGreaterThan(0);

    fakeServerCount(single, 1);
    await single.sosHandlers.__presence.checkServerCount();
    await sleep(700);
    expect((await Technician.findById(tech._id)).currentStatus).toBe("Offline");
  });
});

describe("atomic auto-Offline and count-once sessions", () => {
  test("two concurrent auto-Offlines: one winner, one session of hours", async () => {
    const tech = await seedTechnician({
      lastHeartbeatAt: LONG_AGO(),
      onlineSessionStartedAt: new Date(Date.now() - 3600 * 1000),
    });
    const [a, b] = await Promise.all([
      autoOfflineIfStillOnline(tech._id, { staleMs: 1000 }),
      autoOfflineIfStillOnline(tech._id, { staleMs: 1000 }),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    const hours = await hoursOnline(tech._id);
    expect(hours).toBeGreaterThan(0.95);
    expect(hours).toBeLessThan(1.05);
  });

  test("never overwrites On Job, and a fresh heartbeat aborts it", async () => {
    const busy = await seedTechnician({ currentStatus: "On Job", lastHeartbeatAt: LONG_AGO() });
    expect(await autoOfflineIfStillOnline(busy._id, { staleMs: 1000 })).toBeNull();
    expect((await Technician.findById(busy._id)).currentStatus).toBe("On Job");

    const alive = await seedTechnician({ lastHeartbeatAt: new Date() });
    expect(await autoOfflineIfStillOnline(alive._id, { staleMs: 60000 })).toBeNull();
    expect((await Technician.findById(alive._id)).currentStatus).toBe("Online");
  });

  test("accrueOnlineSession on two copies of the same session counts it once", async () => {
    const tech = await seedTechnician({ onlineSessionStartedAt: new Date(Date.now() - 3600 * 1000) });
    const copyA = await Technician.findById(tech._id);
    const copyB = await Technician.findById(tech._id);
    const [ha, hb] = await Promise.all([accrueOnlineSession(copyA), accrueOnlineSession(copyB)]);
    expect([ha, hb].filter((h) => h > 0)).toHaveLength(1);
    const hours = await hoursOnline(tech._id);
    expect(hours).toBeGreaterThan(0.95);
    expect(hours).toBeLessThan(1.05);
  });
});
