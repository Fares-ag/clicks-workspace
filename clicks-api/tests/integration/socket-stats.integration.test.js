/**
 * P1-g: GET /api/health/sockets — internal-only socket counters, read from
 * this process (never waits on Redis). /api/health itself is unchanged.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { connectSocket, listenServer, closeServer, disconnectAll } = require("../helpers/socket");
const { seedCustomer, seedTechnician } = require("../helpers/seed");
const { customerToken, technicianToken } = require("../helpers/tokens");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECRET = process.env.INTERNAL_API_SECRET;

let app;
let server;
let baseUrl;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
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
});

test("requires the internal secret", async () => {
  expect((await request(app).get("/api/health/sockets")).status).toBe(401);
  expect(
    (await request(app).get("/api/health/sockets").set("x-internal-secret", "wrong")).status
  ).toBe(401);
});

test("counts local sockets and registered users per namespace", async () => {
  const customer = await seedCustomer();
  const technician = await seedTechnician();
  const c = await connectSocket({ baseUrl, namespace: "/customer", token: customerToken(customer._id) });
  const t = await connectSocket({ baseUrl, namespace: "/technician", token: technicianToken(technician._id) });
  openSockets.push(c, t);
  c.emit("register");
  t.emit("register");
  await sleep(250);

  const res = await request(app).get("/api/health/sockets").set("x-internal-secret", SECRET);
  expect(res.status).toBe(200);
  expect(res.body.namespaces.customer).toMatchObject({ sockets: 1, registeredUsers: 1 });
  expect(res.body.namespaces.technician).toMatchObject({ sockets: 1, registeredUsers: 1 });
  expect(res.body.maps).toHaveProperty("technicianOfflineTimers");
  expect(res.body.presence.mode).toBe(process.env.TECH_PRESENCE_MODE || "legacy");
  expect(res.body.runtime.eventLoopDelayMs).toHaveProperty("p99");
  expect(typeof res.body.engineClients).toBe("number");
});

test("/api/health is unchanged", async () => {
  const res = await request(app).get("/api/health");
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: "ok", db: "up" });
});
