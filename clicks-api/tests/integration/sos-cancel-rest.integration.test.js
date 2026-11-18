/**
 * The customer cancels an SOS over plain HTTP (POST /api/sos/:id/cancel).
 * The app falls back to this when its socket is down; a customer on a bad
 * connection used to be unable to cancel at all. Same rule and same answers
 * as the `cancelSOS` socket event.
 */
const mongoose = require("mongoose");
const request = require("supertest");
const { SOSRequest } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { connectSocket, listenServer, closeServer, disconnectAll } = require("../helpers/socket");
const { seedCustomer, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { customerToken, bearer } = require("../helpers/tokens");

let server;
let baseUrl;
const openSockets = [];

beforeAll(async () => {
  await connectTestDb();
  await SOSRequest.init();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ server } = await createTechAppWithSocket());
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

function makeSos(customer, extra = {}) {
  return SOSRequest.create({
    customer_id: customer._id,
    location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    status: "pending",
    ...extra,
  });
}

function cancel(customer, sosId, body = { reason: "no_longer_needed" }) {
  return request(baseUrl)
    .post(`/api/sos/${sosId}/cancel`)
    .set(bearer(customerToken(customer._id)))
    .send(body);
}

test("a waiting SOS is cancelled, and the customer's other screens are told", async () => {
  const customer = await seedCustomer();
  const sos = await makeSos(customer);

  // A second device (or the same app once its socket is back) hears about it.
  const sock = await connectSocket({
    baseUrl,
    namespace: "/customer",
    token: customerToken(customer._id),
  });
  openSockets.push(sock);
  sock.emit("register", {});
  const heard = new Promise((resolve) => sock.once("sosCancelled", resolve));
  await new Promise((r) => setTimeout(r, 300));

  const res = await cancel(customer, sos._id);
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({
    ok: true,
    sos_id: String(sos._id),
    status: "cancelled",
  });

  const stored = await SOSRequest.findById(sos._id).lean();
  expect(stored.status).toBe("cancelled");
  expect(stored.cancel_reason).toBe("no_longer_needed");

  const event = await Promise.race([
    heard,
    new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
  ]);
  expect(event).toMatchObject({ sos_id: String(sos._id), status: "cancelled" });
});

test("an SOS on the call with dispatch can still be cancelled", async () => {
  const customer = await seedCustomer();
  const sos = await makeSos(customer, { status: "in_call" });
  const res = await cancel(customer, sos._id);
  expect(res.status).toBe(200);
  expect((await SOSRequest.findById(sos._id).lean()).status).toBe("cancelled");
});

test("a reason is required", async () => {
  const customer = await seedCustomer();
  const sos = await makeSos(customer);
  for (const body of [{}, { reason: "  " }, { reason: "other" }]) {
    const res = await cancel(customer, sos._id, body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("SOS_CANCEL_REASON_REQUIRED");
  }
  expect((await SOSRequest.findById(sos._id).lean()).status).toBe("pending");
});

test("once dispatch has created the job, the answer names the job", async () => {
  const customer = await seedCustomer();
  const jobId = new mongoose.Types.ObjectId();
  const sos = await makeSos(customer, { status: "accepted", job_id: jobId });
  const res = await cancel(customer, sos._id);
  expect(res.status).toBe(409);
  expect(res.body).toMatchObject({
    code: "SOS_JOB_CREATED",
    job_id: String(jobId),
    sos_id: String(sos._id),
  });
  expect((await SOSRequest.findById(sos._id).lean()).status).toBe("accepted");
});

test("another customer's SOS is refused and left alone", async () => {
  const owner = await seedCustomer({
    phone_number: "+97450070001",
    email: `owner-${Date.now()}@test.local`,
  });
  const other = await seedCustomer({
    phone_number: "+97450070002",
    email: `other-${Date.now()}@test.local`,
  });
  const sos = await makeSos(owner);
  const res = await cancel(other, sos._id);
  expect(res.status).toBe(409);
  expect(res.body.code).toBe("SOS_NOT_CANCELLABLE");
  expect(res.body.sos_id).toBeUndefined();
  expect((await SOSRequest.findById(sos._id).lean()).status).toBe("pending");
});

test("an id that is not an SOS id is refused, not a server error", async () => {
  const customer = await seedCustomer();
  const res = await cancel(customer, "not-an-id");
  expect(res.status).toBe(409);
  expect(res.body.code).toBe("SOS_NOT_CANCELLABLE");
});

test("a signed-out request is refused", async () => {
  const customer = await seedCustomer();
  const sos = await makeSos(customer);
  const res = await request(baseUrl)
    .post(`/api/sos/${sos._id}/cancel`)
    .send({ reason: "no_longer_needed" });
  expect(res.status).toBe(401);
  expect((await SOSRequest.findById(sos._id).lean()).status).toBe("pending");
});
