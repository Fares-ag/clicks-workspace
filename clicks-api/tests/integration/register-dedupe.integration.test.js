/**
 * P1-d: the technician app's socket client fires onConnect and onReconnect on
 * every reconnect, so each reconnect arrives as two `register`s on the same
 * socket. The second must not repeat the activity row / restore / presence
 * work — but the technician must still be in their room and restored.
 */
process.env.TECH_REGISTER_DEDUPE_MS = "500";

const { Technician, TechnicianActivityLog } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  connectSocket,
  waitForEvent,
  listenServer,
  closeServer,
  disconnectAll,
} = require("../helpers/socket");
const { seedTechnician } = require("../helpers/seed");
const { technicianToken } = require("../helpers/tokens");
const { flushTechnicianActivity } = require("../../clicks-shared/services/technicianActivityLog");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
let baseUrl;
let sosHandlers;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ server, sosHandlers } = await createTechAppWithSocket());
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

async function connect(technician) {
  const socket = await connectSocket({
    baseUrl,
    namespace: "/technician",
    token: technicianToken(technician._id),
  });
  openSockets.push(socket);
  return socket;
}

async function appOpenedRows(technicianId) {
  await flushTechnicianActivity();
  return TechnicianActivityLog.countDocuments({
    technician_id: technicianId,
    event: "session.app_opened",
  });
}

test("a double register on one socket writes one app_opened row and keeps the room", async () => {
  const tech = await seedTechnician();
  const socket = await connect(tech);

  socket.emit("register", { lifecycle: true });
  socket.emit("register", { lifecycle: true });
  await sleep(300);

  expect(await appOpenedRows(tech._id)).toBe(1);
  expect((await Technician.findById(tech._id)).appLifecycleCapable).toBe(true);

  const delivered = waitForEvent(socket, "jobReassigned", 3000);
  await sosHandlers.notifyJobReassigned("507f1f77bcf86cd799439099", tech._id, { reason: "test" });
  expect((await delivered).job_id).toBe("507f1f77bcf86cd799439099");
});

test("a register after the window is a real re-register", async () => {
  const tech = await seedTechnician();
  const socket = await connect(tech);

  socket.emit("register");
  await sleep(700);
  socket.emit("register");
  await sleep(300);

  expect(await appOpenedRows(tech._id)).toBe(2);
});

test("the duplicate still carries the lifecycle flag if only it has one", async () => {
  const tech = await seedTechnician();
  const socket = await connect(tech);

  socket.emit("register");
  socket.emit("register", { lifecycle: true });
  await sleep(300);

  expect(await appOpenedRows(tech._id)).toBe(1);
  expect((await Technician.findById(tech._id)).appLifecycleCapable).toBe(true);
});

test("an auto-Offlined technician is still restored by the first register", async () => {
  const tech = await seedTechnician({ currentStatus: "Offline", autoOfflineAt: new Date() });
  const socket = await connect(tech);

  socket.emit("register");
  socket.emit("register");
  await sleep(400);

  const after = await Technician.findById(tech._id);
  expect(after.currentStatus).toBe("Online");
  expect(after.autoOfflineAt || null).toBeNull();
});

test("unset (the default), every register is handled as before", async () => {
  const saved = process.env.TECH_REGISTER_DEDUPE_MS;
  delete process.env.TECH_REGISTER_DEDUPE_MS;
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  const plain = await createTechAppWithSocket();
  process.env.TECH_REGISTER_DEDUPE_MS = saved;
  try {
    const { baseUrl: plainUrl } = await listenServer(plain.server);
    const tech = await seedTechnician();
    const socket = await connectSocket({
      baseUrl: plainUrl,
      namespace: "/technician",
      token: technicianToken(tech._id),
    });
    try {
      socket.emit("register");
      socket.emit("register");
      await sleep(400);

      expect(await appOpenedRows(tech._id)).toBe(2);
    } finally {
      socket.disconnect();
    }
  } finally {
    plain.sosHandlers.stopAdminLocationBatchTimer?.();
    plain.io.close();
    await closeServer(plain.server);
  }
});
