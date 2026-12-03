/**
 * The admin website shows technicians' money requests to read only: full
 * admins see the same list as finance, with a waiting count in the menu.
 * Only finance approves, refuses and marks them sent (owner, 1 Dec 2026).
 */
const request = require("supertest");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { listenServer, closeServer } = require("../helpers/socket");
const {
  seedAdmin,
  seedArrivedJob,
  seedFinanceUser,
  seedSource,
  seedTechnician,
} = require("../helpers/seed");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { Job } = require("../../clicks-shared/models");

const ADMIN_ID = "507f1f77bcf86cd799439011";
const DISPATCHER_ID = "507f1f77bcf86cd799439022";

let techApp;
let server;
let adminApp;

beforeAll(async () => {
  await connectTestDb();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ app: techApp, server } = await createTechAppWithSocket());
  await listenServer(server);
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

async function financeAuth() {
  const password = "money-request-pass";
  const user = await seedFinanceUser(password);
  const res = await request(adminApp).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

async function setup() {
  await seedAdmin({ _id: ADMIN_ID, role: "Super Admin" });
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  const technician = await seedTechnician();
  const source = await seedSource();
  const job = await seedArrivedJob({ technician, source });
  await Job.updateOne({ _id: job._id }, { $set: { job_reference: "SAN-4821" } });
  const tech = bearer(technicianToken(technician._id));
  const asked = await request(techApp)
    .post("/api/technicians/money-requests")
    .set(tech)
    .field("purpose", "job_part")
    .field("amount", "350")
    .field("job_id", String(job._id))
    .field("note", "Alternator for the Land Cruiser.")
    .attach("photo", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), {
      filename: "part.jpg",
      contentType: "image/jpeg",
    });
  expect(asked.status).toBe(201);
  await request(techApp)
    .post("/api/technicians/money-requests")
    .set(tech)
    .send({ purpose: "battery_stock", amount: 1200, note: "6 batteries for the van" })
    .expect(201);
  return {
    technician,
    first: asked.body.request,
    admin: bearer(adminToken("Super Admin", ADMIN_ID)),
    dispatcher: bearer(adminToken("Job Dispatcher", DISPATCHER_ID)),
  };
}

test("a full admin sees the requests finance sees, with who acted", async () => {
  const { technician, first, admin } = await setup();
  const finance = await financeAuth();
  await request(adminApp)
    .post(`/api/finance/money-requests/${first.id}/approve`)
    .set(finance)
    .send({ amount: 300, note: "Our supplier has it for 300." })
    .expect(200);

  const waiting = await request(adminApp).get("/api/finance-overview/money-requests").set(admin);
  expect(waiting.status).toBe(200);
  expect(waiting.body.total).toBe(1);
  expect(waiting.body.requests[0]).toMatchObject({ purpose: "battery_stock", status: "waiting", amount_requested: 1200 });
  expect(waiting.body.counts).toMatchObject({ waiting: 1, approved: 1, sent: 0 });

  const approved = await request(adminApp).get("/api/finance-overview/money-requests?status=approved").set(admin);
  expect(approved.status).toBe(200);
  expect(approved.body.requests[0]).toMatchObject({
    id: first.id,
    status: "approved",
    amount_approved: 300,
    finance_note: "Our supplier has it for 300.",
    job: { reference: "SAN-4821" },
    technician: { id: String(technician._id) },
    has_photo: true,
  });
  expect(approved.body.requests[0].approved_by_name).toBeTruthy();
  expect(approved.body.requests[0].photo).toBeUndefined();

  const photo = await request(adminApp).get(`/api/finance-overview/money-requests/${first.id}/photo`).set(admin);
  expect(photo.status).toBe(200);
  expect(photo.body.photo).toBeTruthy();

  const counts = await request(adminApp).get("/api/finance-overview/money-requests/counts").set(admin);
  expect(counts.status).toBe(200);
  expect(counts.body).toMatchObject({ waiting: 1, approved: 1 });
});

test("the admin side cannot approve, refuse or mark sent", async () => {
  const { first, admin } = await setup();
  for (const action of ["approve", "refuse", "sent"]) {
    const res = await request(adminApp)
      .post(`/api/finance-overview/money-requests/${first.id}/${action}`)
      .set(admin)
      .send({ amount: 350, reason: "No." });
    expect(res.status).toBe(404);
  }
  // An admin token is not a finance sign-in.
  const viaFinance = await request(adminApp)
    .post(`/api/finance/money-requests/${first.id}/approve`)
    .set(admin)
    .send({ amount: 350 });
  expect([401, 403]).toContain(viaFinance.status);

  const list = await request(adminApp).get("/api/finance-overview/money-requests").set(admin);
  expect(list.body.counts.waiting).toBe(2);
});

test("a dispatcher sees neither the list nor the menu count", async () => {
  const { first, admin, dispatcher } = await setup();
  for (const path of [
    "/api/finance-overview/money-requests",
    "/api/finance-overview/money-requests/counts",
    `/api/finance-overview/money-requests/${first.id}/photo`,
  ]) {
    const res = await request(adminApp).get(path).set(dispatcher);
    expect(res.status).toBe(403);
  }

  const forDispatcher = await request(adminApp).get("/api/dashboard/nav-badges").set(dispatcher);
  expect(forDispatcher.status).toBe(200);
  expect(forDispatcher.body).not.toHaveProperty("moneyRequestsWaiting");
  expect(forDispatcher.body).toHaveProperty("openLeads");

  const forAdmin = await request(adminApp).get("/api/dashboard/nav-badges").set(admin);
  expect(forAdmin.status).toBe(200);
  expect(forAdmin.body.moneyRequestsWaiting).toBe(2);
});
