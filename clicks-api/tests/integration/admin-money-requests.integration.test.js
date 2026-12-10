/**
 * The admin website shows technicians' money requests: full admins see the
 * same list as finance, with a waiting count in the menu. Since 3 Dec 2026
 * (owner: "admin should also have a functionality for money requests") a full
 * admin can also approve, refuse and mark them sent, as finance does.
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
const { Job, MoneyRequest, AdminAuditLog, Notification } = require("../../clicks-shared/models");
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");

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
  postToTechApi.mockClear();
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
    .send({ purpose: "battery_stock", amount: 1200, note: "6 batteries for the van", job: "SAN-4821" })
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
    .send({ batch_number: "B-2041", amount: 300, note: "Our supplier has it for 300." })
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

const act = (auth, id, action, body) =>
  request(adminApp).post(`/api/finance-overview/money-requests/${id}/${action}`).set(auth).send(body);

const toldTechnician = (status) =>
  postToTechApi.mock.calls.some(
    ([path, body]) => path === "/api/technicians/internal/money-request-updated" && body.status === status
  );

test("a full admin approves, then marks sent: booked as finance would, under the admin's name", async () => {
  const { technician, first, admin } = await setup();

  const approved = await act(admin, first.id, "approve", {
    amount: 300,
    batch_number: "B-2041",
    note: "Our supplier has it for 300.",
  });
  expect(approved.status).toBe(200);
  expect(approved.body.request).toMatchObject({
    status: "approved",
    amount_approved: 300,
    finance_note: "Our supplier has it for 300.",
    approved_by_name: "Admin Tester (admin)",
    approved_by_admin: true,
  });
  expect(toldTechnician("approved")).toBe(true);
  const inbox = await Notification.findOne({ technician_id: technician._id, type: "money_request" }).lean();
  expect(inbox.title).toBe("Money request approved");

  const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  const sent = await act(admin, first.id, "sent", { amount: 300, date: today });
  expect(sent.status).toBe(200);
  expect(sent.body.request).toMatchObject({
    status: "sent",
    amount_sent: 300,
    sent_date: today,
    sent_by_name: "Admin Tester (admin)",
    job_cost_added: true,
  });
  expect(toldTechnician("sent")).toBe(true);

  // Stored under the admin, not as a finance user.
  const stored = await MoneyRequest.findById(first.id).lean();
  expect(String(stored.approved_by_admin)).toBe(ADMIN_ID);
  expect(String(stored.sent_by_admin)).toBe(ADMIN_ID);
  expect(stored.approved_by).toBeNull();
  expect(stored.sent_by).toBeNull();
  expect(stored.history.filter((row) => row.admin_id).map((row) => row.action)).toEqual(["approve", "sent"]);

  // In the admin audit log.
  const audit = await AdminAuditLog.find({ entity_type: "MoneyRequest" }).sort({ _id: 1 }).lean();
  expect(audit.map((row) => row.action)).toEqual(["money_request.approve", "money_request.sent"]);
  expect(String(audit[0].admin_id)).toBe(ADMIN_ID);
  expect(audit[0].changes).toMatchObject({ amount_requested: 350, amount_approved: 300 });

  // Finance sees who did it.
  const finance = await financeAuth();
  const inFinance = await request(adminApp).get("/api/finance/money-requests?status=sent").set(finance);
  expect(inFinance.status).toBe(200);
  expect(inFinance.body.requests[0]).toMatchObject({
    approved_by_name: "Admin Tester (admin)",
    sent_by_name: "Admin Tester (admin)",
  });
});

test("a full admin refuses with a reason; finance's own actions still work", async () => {
  const { first, admin } = await setup();
  const battery = await MoneyRequest.findOne({ purpose: "battery_stock" }).lean();

  const short = await act(admin, battery._id, "refuse", { reason: "No" });
  expect(short.status).toBe(400);
  const refused = await act(admin, battery._id, "refuse", { reason: "Use the stock in the store." });
  expect(refused.status).toBe(200);
  expect(refused.body.request).toMatchObject({
    status: "refused",
    refused_reason: "Use the stock in the store.",
    refused_by_name: "Admin Tester (admin)",
  });
  expect(toldTechnician("refused")).toBe(true);

  // Finance approves the other one: named as finance, not as an admin.
  const finance = await financeAuth();
  const byFinance = await request(adminApp)
    .post(`/api/finance/money-requests/${first.id}/approve`)
    .set(finance)
    .send({ batch_number: "B-2041", amount: 350 });
  expect(byFinance.status).toBe(200);
  expect(byFinance.body.request.approved_by_admin).toBe(false);
  expect(byFinance.body.request.approved_by_name).not.toMatch(/\(admin\)/);
  const stored = await MoneyRequest.findById(first.id).lean();
  expect(stored.approved_by).toBeTruthy();
  expect(stored.approved_by_admin).toBeNull();
  expect(await AdminAuditLog.countDocuments({ action: "money_request.approve" })).toBe(0);
});

test("the same request cannot be acted on twice, by an admin or by finance", async () => {
  const { first, admin } = await setup();
  expect((await act(admin, first.id, "approve", { amount: 350, batch_number: "B-2041" })).status).toBe(200);

  const again = await act(admin, first.id, "approve", { amount: 350, batch_number: "B-2041" });
  expect(again.status).toBe(409);
  const finance = await financeAuth();
  const financeAgain = await request(adminApp)
    .post(`/api/finance/money-requests/${first.id}/approve`)
    .set(finance)
    .send({ batch_number: "B-2041", amount: 350 });
  expect(financeAgain.status).toBe(409);

  // Not approved yet: cannot be marked sent.
  const battery = await MoneyRequest.findOne({ purpose: "battery_stock" }).lean();
  expect((await act(admin, battery._id, "sent", { amount: 1200 })).status).toBe(409);
  expect((await act(admin, battery._id, "approve", { amount: 0 })).status).toBe(400);
  expect((await act(admin, "507f1f77bcf86cd799439099", "approve", { amount: 10, batch_number: "B-1" })).status).toBe(404);

  // An admin token is still not a finance sign-in.
  const viaFinance = await request(adminApp)
    .post(`/api/finance/money-requests/${battery._id}/approve`)
    .set(admin)
    .send({ batch_number: "B-2041", amount: 350 });
  expect([401, 403]).toContain(viaFinance.status);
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
  for (const action of ["approve", "refuse", "sent"]) {
    const res = await act(dispatcher, first.id, action, { amount: 350, reason: "Not allowed here." });
    expect({ action, status: res.status }).toEqual({ action, status: 403 });
  }
  expect((await MoneyRequest.findById(first.id).lean()).status).toBe("waiting");

  const forDispatcher = await request(adminApp).get("/api/dashboard/nav-badges").set(dispatcher);
  expect(forDispatcher.status).toBe(200);
  expect(forDispatcher.body).not.toHaveProperty("moneyRequestsWaiting");
  expect(forDispatcher.body).toHaveProperty("openLeads");

  const forAdmin = await request(adminApp).get("/api/dashboard/nav-badges").set(admin);
  expect(forAdmin.status).toBe(200);
  expect(forAdmin.body.moneyRequestsWaiting).toBe(2);
});
