/**
 * Technician money requests (docs/specs/money-requests.md): the technician
 * asks in the app, finance approves or refuses, marks it sent after the
 * Fawran transfer, and sending books two lines in the technician's
 * settlement (cancelling out) and a part's cost on the job.
 */
const request = require("supertest");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { listenServer, closeServer } = require("../helpers/socket");
const {
  seedArrivedJob,
  seedFinanceUser,
  seedSource,
  seedTechnician,
} = require("../helpers/seed");
const { technicianToken, bearer } = require("../helpers/tokens");
const {
  Job,
  MoneyRequest,
  Notification,
  TechnicianSettlement,
} = require("../../clicks-shared/models");

let techApp;
let server;
let adminApp;

beforeAll(async () => {
  await connectTestDb();
  await TechnicianSettlement.createIndexes();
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
  // The Job ID rule is off unless a test switches it on.
  delete process.env.MONEY_REQUEST_JOB_REQUIRED;
});

function qatarToday() {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function financeAuth() {
  const password = "money-request-pass";
  const user = await seedFinanceUser(password);
  const res = await request(adminApp)
    .post("/api/finance/auth/login")
    .send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

async function setup() {
  const technician = await seedTechnician();
  const source = await seedSource();
  const job = await seedArrivedJob({ technician, source });
  await Job.updateOne({ _id: job._id }, { $set: { job_reference: "SAN-4821" } });
  return { technician, job, tech: bearer(technicianToken(technician._id)) };
}

// Every request names a job (owner, 9 Dec 2026). setup() gives the technician
// job SAN-4821; a test about the job itself passes its own `job` or `job_id`
// (or `job: ""` for none).
async function ask(tech, fields) {
  const named = "job" in fields || "job_id" in fields;
  return request(techApp)
    .post("/api/technicians/money-requests")
    .set(tech)
    .send(named ? fields : { ...fields, job: "SAN-4821" });
}

async function createDraftSettlement(finance, technician) {
  const today = qatarToday();
  const res = await request(adminApp)
    .post("/api/finance/settlements")
    .set(finance)
    .send({ technician_id: technician._id, period_from: today, period_to: today });
  expect(res.status).toBe(201);
  return res.body.settlement;
}

async function approveAndSend(finance, id, { approve = 300, sent = approve, reference = "FW-30418827" } = {}) {
  const approved = await request(adminApp)
    .post(`/api/finance/money-requests/${id}/approve`)
    .set(finance)
    .send({ batch_number: "B-2041", amount: approve, note: "Our usual supplier has it for 300." });
  expect(approved.status).toBe(200);
  const done = await request(adminApp)
    .post(`/api/finance/money-requests/${id}/sent`)
    .set(finance)
    .send({ amount: sent, reference });
  expect(done.status).toBe(200);
  return done.body;
}

describe("technician side", () => {
  test("asks for a job part with a photo and sees it waiting", async () => {
    const { job, tech } = await setup();
    const res = await request(techApp)
      .post("/api/technicians/money-requests")
      .set(tech)
      .field("purpose", "job_part")
      .field("amount", "350")
      .field("job_id", String(job._id))
      .field("shop", "Al Attiyah Auto Parts")
      .field("note", "Alternator for the Land Cruiser.")
      .attach("photo", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), {
        filename: "part.jpg",
        contentType: "image/jpeg",
      });
    expect(res.status).toBe(201);
    expect(res.body.request).toMatchObject({
      purpose: "job_part",
      status: "waiting",
      amount_requested: 350,
      job: { id: String(job._id), reference: "SAN-4821" },
      shop: "Al Attiyah Auto Parts",
      has_photo: true,
      currency: "QAR",
    });
    expect(res.body.request.label).toMatch(/^MR-\d+$/);
    expect(res.body.request.photo).toBeUndefined();

    const list = await request(techApp).get("/api/technicians/money-requests").set(tech);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.requests[0].photo).toBeUndefined();
    expect(list.body.summary).toEqual({ waiting: 1, approved: 0, sent_this_week: 0 });

    const photo = await request(techApp)
      .get(`/api/technicians/money-requests/${res.body.request.id}/photo`)
      .set(tech);
    expect(photo.status).toBe(200);
    // The test setup stands in for file storage with a fixed URL.
    expect(photo.body.photo).toBeTruthy();
  });

  test("refuses bad requests with a code the app can show", async () => {
    const { tech, job } = await setup();
    expect((await ask(tech, { purpose: "lunch", amount: 10, note: "food" })).body.code).toBe(
      "INVALID_PURPOSE"
    );
    expect((await ask(tech, { purpose: "battery_stock", amount: 0, note: "tank" })).body.code).toBe(
      "INVALID_AMOUNT"
    );
    expect((await ask(tech, { purpose: "battery_stock", amount: 50, note: "" })).body.code).toBe(
      "NOTE_REQUIRED"
    );
    // A job ID that is not one of mine.
    const typo = await ask(tech, { purpose: "job_part", amount: 50, note: "part", job: "SAN-9999" });
    expect(typo.status).toBe(404);
    expect(typo.body.code).toBe("JOB_NOT_FOUND");

    // Someone else's job.
    const other = await seedTechnician({ phone: "+97455550000", email: "other@test.local" });
    const otherJob = await seedArrivedJob({ technician: other });
    const notMine = await ask(tech, {
      purpose: "job_part",
      amount: 50,
      note: "part",
      job_id: String(otherJob._id),
    });
    expect(notMine.status).toBe(404);
    expect(notMine.body.code).toBe("JOB_NOT_FOUND");

    // A cancelled job of mine.
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "cancelled" } });
    const cancelledJob = await ask(tech, {
      purpose: "job_part",
      amount: 50,
      note: "part",
      job_id: String(job._id),
    });
    expect(cancelledJob.body.code).toBe("JOB_NOT_FOUND");
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "arrived" } });

    const tooBig = await request(techApp)
      .post("/api/technicians/money-requests")
      .set(tech)
      .field("purpose", "battery_stock")
      .field("amount", "80")
      .field("note", "Jack")
      .field("job", "SAN-4821")
      .attach("photo", Buffer.alloc(700 * 1024, 1), { filename: "big.jpg", contentType: "image/jpeg" });
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.code).toBe("PHOTO_TOO_LARGE");
    expect(await MoneyRequest.countDocuments()).toBe(0);
  });

  test("for now a request needs no Job ID; one that is typed is still checked (owner, 10 Dec 2026)", async () => {
    const { tech, job } = await setup();
    expect(process.env.MONEY_REQUEST_JOB_REQUIRED).toBeUndefined();
    // No job, from any app, for parts and for a battery refill.
    // (From 1.2.16 the app also names a vendor; that rule has its own tests.)
    const versions = [undefined, "1.2.14", "1.2.15", "1.2.15+29"];
    for (const [index, version] of versions.entries()) {
      const purpose = index % 2 ? "battery_stock" : "job_part";
      const call = request(techApp).post("/api/technicians/money-requests").set(tech);
      if (version) call.set("x-app-version", version);
      const res = await call.send({ purpose, amount: 30, note: "Fuses for the van", job: "" });
      expect(res.status).toBe(201);
      expect(res.body.request.job).toBeNull();
    }
    expect(await MoneyRequest.countDocuments()).toBe(4);
    // A request with no job is sent like any other: nothing goes on a job.
    // A typed Job ID still has to be one of the technician's jobs.
    await MoneyRequest.deleteMany({});
    const named = await ask(tech, { purpose: "job_part", amount: 80, note: "Puller", job: "san-4821" });
    expect(named.status).toBe(201);
    expect(named.body.request.job).toEqual({ id: String(job._id), reference: "SAN-4821" });
    const wrong = await ask(tech, { purpose: "job_part", amount: 80, note: "Puller", job: "9999" });
    expect(wrong.status).toBe(404);
    expect(wrong.body.code).toBe("JOB_NOT_FOUND");
    expect(wrong.body.message).toMatch(/leave it empty/);
  });

  test("with the rule switched on, every request names a job (owner, 9 Dec 2026), typed as the app shows it", async () => {
    process.env.MONEY_REQUEST_JOB_REQUIRED = "true";
    const { tech, job } = await setup();
    // No job: refused, for parts and for a battery refill, with a code for the app.
    for (const purpose of ["job_part", "battery_stock"]) {
      const none = await ask(tech, { purpose, amount: 30, note: "Fuses for the van", job: "" });
      expect(none.status).toBe(400);
      expect(none.body.code).toBe("JOB_REQUIRED");
    }
    expect(await MoneyRequest.countDocuments()).toBe(0);
    // Only parts and battery refills are asked for (owner, 1 Dec).
    for (const gone of ["petrol", "tool", "other"]) {
      expect((await ask(tech, { purpose: gone, amount: 10, note: "something" })).body.code).toBe(
        "INVALID_PURPOSE"
      );
    }
    // A job ID typed in another case, with the app's "Job Id:" in front.
    const typed = await ask(tech, { purpose: "job_part", amount: 80, note: "Puller", job: "Job Id: san-4821" });
    expect(typed.status).toBe(201);
    expect(typed.body.request.job).toEqual({ id: String(job._id), reference: "SAN-4821" });
    // Typed with Arabic digits.
    const arabic = await ask(tech, { purpose: "job_part", amount: 15, note: "Tape", job: "SAN-٤٨٢١" });
    expect(arabic.body.request.job).toEqual({ id: String(job._id), reference: "SAN-4821" });
    // A battery refill names its job too, under its new name.
    const refill = await ask(tech, { purpose: "battery_stock", amount: 400, note: "2 batteries", job: "SAN-4821" });
    expect(refill.status).toBe(201);
    expect(refill.body.request).toMatchObject({
      purpose_label: "Battery refill",
      job: { id: String(job._id), reference: "SAN-4821" },
    });
    // A job ID that is not one of the technician's jobs.
    const wrong = await ask(tech, { purpose: "battery_stock", amount: 400, note: "2 batteries", job: "9999" });
    expect(wrong.status).toBe(404);
    expect(wrong.body.code).toBe("JOB_NOT_FOUND");
  });

  test("with the rule switched on, an app from before it can still ask for a battery refill without a job", async () => {
    process.env.MONEY_REQUEST_JOB_REQUIRED = "true";
    const { tech } = await setup();
    const send = (version, purpose) =>
      request(techApp)
        .post("/api/technicians/money-requests")
        .set(tech)
        .set("x-app-version", version)
        .send({ purpose, amount: 100, note: "2 batteries" });
    // Its battery form has no job box, so the server lets it through.
    const old = await send("1.2.14", "battery_stock");
    expect(old.status).toBe(201);
    expect(old.body.request.job).toBeNull();
    // Its parts form has the box: the rule applies.
    expect((await send("1.2.14", "job_part")).body.code).toBe("JOB_REQUIRED");
    // The app with the new form.
    expect((await send("1.2.15", "battery_stock")).body.code).toBe("JOB_REQUIRED");
    expect((await send("1.3.0", "battery_stock")).body.code).toBe("JOB_REQUIRED");
  });

  test("a job without a reference is found by # and the end of its id", async () => {
    const { tech, technician } = await setup();
    const other = await seedArrivedJob({ technician });
    const short = `#${String(other._id).slice(-6)}`;
    const res = await ask(tech, { purpose: "job_part", amount: 60, note: "Clamp", job: short });
    expect(res.status).toBe(201);
    expect(res.body.request.job.id).toBe(String(other._id));
  });

  test("at most five waiting requests", async () => {
    const { tech } = await setup();
    for (let i = 0; i < 5; i += 1) {
      expect((await ask(tech, { purpose: "battery_stock", amount: 50, note: `tank ${i}` })).status).toBe(201);
    }
    const sixth = await ask(tech, { purpose: "battery_stock", amount: 50, note: "tank 6" });
    expect(sixth.status).toBe(409);
    expect(sixth.body.code).toBe("TOO_MANY_WAITING");
  });

  test("cancels while waiting, not after finance answered", async () => {
    const { tech } = await setup();
    const finance = await financeAuth();
    const first = (await ask(tech, { purpose: "battery_stock", amount: 100, note: "tank" })).body.request;
    const cancelled = await request(techApp)
      .post(`/api/technicians/money-requests/${first.id}/cancel`)
      .set(tech);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.request.status).toBe("cancelled");

    const second = (await ask(tech, { purpose: "battery_stock", amount: 100, note: "tank" })).body.request;
    await request(adminApp)
      .post(`/api/finance/money-requests/${second.id}/approve`)
      .set(finance)
      .send({ batch_number: "B-2041", amount: 100 });
    const late = await request(techApp)
      .post(`/api/technicians/money-requests/${second.id}/cancel`)
      .set(tech);
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("NOT_WAITING");

    // The "refused" filter also lists cancelled ones.
    const refused = await request(techApp)
      .get("/api/technicians/money-requests")
      .query({ status: "refused" })
      .set(tech);
    expect(refused.body.requests.map((r) => r.status)).toEqual(["cancelled"]);
  });

  test("a technician cannot read another technician's request", async () => {
    const { tech } = await setup();
    const mine = (await ask(tech, { purpose: "battery_stock", amount: 100, note: "tank" })).body.request;
    const other = await seedTechnician({ phone: "+97455550001", email: "other2@test.local" });
    const res = await request(techApp)
      .get(`/api/technicians/money-requests/${mine.id}`)
      .set(bearer(technicianToken(other._id)));
    expect(res.status).toBe(404);
  });
});

describe("finance side", () => {
  test("approve with another amount tells the technician; a second approve is refused", async () => {
    const { tech, technician } = await setup();
    const finance = await financeAuth();
    const asked = (await ask(tech, { purpose: "job_part", amount: 350, note: "Torque wrench" })).body.request;

    const counts = await request(adminApp).get("/api/finance/money-requests/counts").set(finance);
    expect(counts.body).toMatchObject({ waiting: 1, approved: 0 });
    expect(counts.body.latest_waiting_at).toBeTruthy();

    const list = await request(adminApp).get("/api/finance/money-requests").set(finance);
    expect(list.status).toBe(200);
    expect(list.body.counts.waiting).toBe(1);
    expect(list.body.requests[0].technician.name).toBeTruthy();

    const approved = await request(adminApp)
      .post(`/api/finance/money-requests/${asked.id}/approve`)
      .set(finance)
      .send({ batch_number: "B-2041", amount: 300, note: "Buy the 300 one." });
    expect(approved.status).toBe(200);
    expect(approved.body.request).toMatchObject({
      status: "approved",
      amount_requested: 350,
      amount_approved: 300,
      finance_note: "Buy the 300 one.",
    });
    expect(approved.body.request.approved_by_name).toBeTruthy();

    expect(postToTechApi).toHaveBeenCalledWith(
      "/api/technicians/internal/money-request-updated",
      expect.objectContaining({
        technician_id: String(technician._id),
        request_id: asked.id,
        status: "approved",
        title: "Money request approved",
      })
    );
    const inbox = await Notification.find({ audience: "technician", technician_id: technician._id }).lean();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ type: "money_request", data: { request_id: asked.id, status: "approved" } });

    const again = await request(adminApp)
      .post(`/api/finance/money-requests/${asked.id}/approve`)
      .set(finance)
      .send({ batch_number: "B-2041", amount: 300 });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("NOT_WAITING");

    // Mark sent needs an approved request: a waiting one is refused.
    const waitingOne = (await ask(tech, { purpose: "battery_stock", amount: 60, note: "tank" })).body.request;
    const early = await request(adminApp)
      .post(`/api/finance/money-requests/${waitingOne.id}/sent`)
      .set(finance)
      .send({ amount: 60, reference: "FW-1" });
    expect(early.status).toBe(409);
    expect(early.body.code).toBe("NOT_APPROVED");
  });

  test("refuse needs a reason and works from approved", async () => {
    const { tech } = await setup();
    const finance = await financeAuth();
    const asked = (await ask(tech, { purpose: "job_part", amount: 120, note: "Jack" })).body.request;
    const noReason = await request(adminApp)
      .post(`/api/finance/money-requests/${asked.id}/refuse`)
      .set(finance)
      .send({ reason: "" });
    expect(noReason.status).toBe(400);
    await request(adminApp)
      .post(`/api/finance/money-requests/${asked.id}/approve`)
      .set(finance)
      .send({ batch_number: "B-2041", amount: 120 });
    const refused = await request(adminApp)
      .post(`/api/finance/money-requests/${asked.id}/refuse`)
      .set(finance)
      .send({ reason: "There is one in the store, pick it up." });
    expect(refused.status).toBe(200);
    expect(refused.body.request).toMatchObject({
      status: "refused",
      refused_reason: "There is one in the store, pick it up.",
    });
    const seen = await request(techApp).get(`/api/technicians/money-requests/${asked.id}`).set(
      bearer(technicianToken((await MoneyRequest.findById(asked.id).lean()).technician_id))
    );
    expect(seen.body.request.status).toBe("refused");

    // The portal's Refused tab lists refused and cancelled together.
    const cancelledOne = (await ask(tech, { purpose: "battery_stock", amount: 40, note: "tank" })).body.request;
    await request(techApp).post(`/api/technicians/money-requests/${cancelledOne.id}/cancel`).set(tech);
    const both = await request(adminApp)
      .get("/api/finance/money-requests")
      .query({ status: "refused,cancelled" })
      .set(finance);
    expect(both.body.total).toBe(2);
    expect(both.body.requests.map((r) => r.status).sort()).toEqual(["cancelled", "refused"]);
  });

  test("sent: two lines in the open settlement that cancel out, and the part on the job", async () => {
    const { tech, technician, job } = await setup();
    const finance = await financeAuth();
    const draft = await createDraftSettlement(finance, technician);
    const before = draft.totals.cash_to_collect;

    const asked = (
      await ask(tech, {
        purpose: "job_part",
        amount: 350,
        note: "Alternator",
        shop: "Al Attiyah Auto Parts",
        job_id: String(job._id),
      })
    ).body.request;
    const result = await approveAndSend(finance, asked.id, { approve: 300 });
    expect(result.request).toMatchObject({
      status: "sent",
      amount_sent: 300,
      fawran_reference: "FW-30418827",
      sent_date: qatarToday(),
      job_cost_added: true,
    });
    expect(result.settlement).toEqual({ id: String(draft._id), number: draft.number });
    expect(result.request.settlement).toMatchObject({ id: String(draft._id), number: draft.number });

    const settlement = (
      await request(adminApp).get(`/api/finance/settlements/${draft._id}`).set(finance)
    ).body.settlement;
    expect(settlement.revision).toBe(draft.revision + 1);
    const lines = settlement.entries.filter((e) => e.money_request_id === asked.id);
    expect(lines.map((e) => [e.type, e.amount])).toEqual([
      ["fawran_from_company", 300],
      ["work_expense_fawran", 300],
    ]);
    expect(lines.every((e) => e.money_request_label === asked.label)).toBe(true);
    expect(settlement.totals.cash_to_collect).toBe(before);

    const savedJob = await Job.findById(job._id).lean();
    expect(savedJob.finance_extra_costs).toHaveLength(1);
    expect(savedJob.finance_extra_costs[0]).toMatchObject({
      amount: 300,
      receipt_ref: "Fawran FW-30418827",
    });
    expect(savedJob.finance_extra_costs[0].label).toContain(asked.label);

    // Saving the settlement keeps the link on both lines.
    const resaved = await request(adminApp)
      .patch(`/api/finance/settlements/${draft._id}`)
      .set(finance)
      .send({ revision: settlement.revision, entries: settlement.entries });
    expect(resaved.status).toBe(200);
    expect(
      resaved.body.settlement.entries.filter((e) => e.money_request_id === asked.id)
    ).toHaveLength(2);

    // A save from a page opened before the lines came in is refused, not lost.
    const stale = await request(adminApp)
      .patch(`/api/finance/settlements/${draft._id}`)
      .set(finance)
      .send({ revision: draft.revision, entries: [] });
    expect(stale.status).toBe(409);

    const sentEvent = postToTechApi.mock.calls.find(([, body]) => body.status === "sent");
    expect(sentEvent[1]).toMatchObject({ title: "Money sent", request_id: asked.id });
  });

  test("battery stock books a battery restock line; cash to collect still unchanged", async () => {
    const { tech, technician } = await setup();
    const finance = await financeAuth();
    const draft = await createDraftSettlement(finance, technician);
    const asked = (await ask(tech, { purpose: "battery_stock", amount: 1200, note: "6 batteries" })).body
      .request;
    const result = await approveAndSend(finance, asked.id, { approve: 1200 });
    expect(result.request.job_cost_added).toBeNull();
    const settlement = (
      await request(adminApp).get(`/api/finance/settlements/${draft._id}`).set(finance)
    ).body.settlement;
    expect(settlement.entries.map((e) => e.type)).toEqual(["fawran_from_company", "battery_restock_fawran"]);
    expect(settlement.totals.cash_to_collect).toBe(draft.totals.cash_to_collect);
  });

  test("with no open settlement the money waits for the next one; deleting it frees them", async () => {
    const { tech, technician } = await setup();
    const finance = await financeAuth();
    const asked = (await ask(tech, { purpose: "battery_stock", amount: 100, note: "tank" })).body.request;
    const result = await approveAndSend(finance, asked.id, { approve: 100 });
    expect(result.settlement).toBeNull();
    expect(result.request.settlement).toBeNull();

    const created = await createDraftSettlement(finance, technician);
    expect(created.entries.map((e) => [e.type, e.amount, e.money_request_id])).toEqual([
      ["fawran_from_company", 100, asked.id],
      ["battery_restock_fawran", 100, asked.id],
    ]);
    expect((await MoneyRequest.findById(asked.id).lean()).settlement_id.toString()).toBe(
      String(created._id)
    );

    const deleted = await request(adminApp)
      .delete(`/api/finance/settlements/${created._id}`)
      .set(finance);
    expect(deleted.status).toBe(200);
    expect((await MoneyRequest.findById(asked.id).lean()).settlement_id).toBeNull();

    const again = await createDraftSettlement(finance, technician);
    expect(again.entries.filter((e) => e.money_request_id === asked.id)).toHaveLength(2);
  });

  test("parts for a job go on the job's costs; a battery refill's job is a reference only", async () => {
    const { tech, job } = await setup();
    const finance = await financeAuth();
    const forJob = (await ask(tech, { purpose: "job_part", amount: 70, note: "Coolant", job: "SAN-4821" })).body.request;
    const result = await approveAndSend(finance, forJob.id, { approve: 70, reference: "" });
    expect(result.request.job_cost_added).toBe(true);
    const costs = (await Job.findById(job._id).lean()).finance_extra_costs;
    expect(costs).toHaveLength(1);
    expect(costs[0]).toMatchObject({ amount: 70, receipt_ref: "" });
    expect(costs[0].label).toMatch(/^Parts \(money request MR-\d+\)/);

    // The battery's cost is already in the settlement: it is not added to the job again.
    const refill = (await ask(tech, { purpose: "battery_stock", amount: 20, note: "1 battery", job: "SAN-4821" }))
      .body.request;
    const plain = await approveAndSend(finance, refill.id, { approve: 20, reference: "" });
    expect(plain.request.job).toMatchObject({ reference: "SAN-4821" });
    expect(plain.request.job_cost_added).toBeNull();
    expect((await Job.findById(job._id).lean()).finance_extra_costs).toHaveLength(1);
  });

  test("a part for a job finance already audited leaves the job alone and says why", async () => {
    const { tech, job } = await setup();
    const finance = await financeAuth();
    await Job.updateOne({ _id: job._id }, { $set: { finance_status: "audited" } });
    const asked = (
      await ask(tech, { purpose: "job_part", amount: 90, note: "Fuse", job_id: String(job._id) })
    ).body.request;
    const result = await approveAndSend(finance, asked.id, { approve: 90 });
    expect(result.request.job_cost_added).toBe(false);
    expect(result.request.job_cost_note).toMatch(/audited/);
    expect((await Job.findById(job._id).lean()).finance_extra_costs).toHaveLength(0);
  });

  test("mark sent checks the reference, amount and day", async () => {
    const { tech } = await setup();
    const finance = await financeAuth();
    const asked = (await ask(tech, { purpose: "battery_stock", amount: 100, note: "tank" })).body.request;
    await request(adminApp)
      .post(`/api/finance/money-requests/${asked.id}/approve`)
      .set(finance)
      .send({ batch_number: "B-2041", amount: 100 });
    const send = (body) =>
      request(adminApp).post(`/api/finance/money-requests/${asked.id}/sent`).set(finance).send(body);
    expect((await send({ amount: -5, reference: "FW" })).body.code).toBe("INVALID_AMOUNT");
    expect((await send({ amount: 100, reference: "FW", date: "2999-01-01" })).body.code).toBe(
      "INVALID_DATE"
    );
    expect((await send({ amount: 100, reference: "FW", date: "yesterday" })).body.code).toBe(
      "INVALID_DATE"
    );
    // The Fawran reference is not needed (owner, 1 Dec).
    const sent = await send({ amount: 100 });
    expect(sent.status).toBe(200);
    expect(sent.body.request).toMatchObject({ status: "sent", fawran_reference: "" });
  });

  test("another country's request is not in this finance portal", async () => {
    const { technician } = await setup();
    const finance = await financeAuth();
    const egypt = await MoneyRequest.collection.insertOne({
      number: 9001,
      technician_id: technician._id,
      purpose: "battery_stock",
      amount_requested: 200,
      status: "waiting",
      countryCode: "EG",
      history: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const list = await request(adminApp).get("/api/finance/money-requests").set(finance);
    expect(list.body.total).toBe(0);
    expect(list.body.counts.waiting).toBe(0);
    const counts = await request(adminApp).get("/api/finance/money-requests/counts").set(finance);
    expect(counts.body.waiting).toBe(0);
    const approve = await request(adminApp)
      .post(`/api/finance/money-requests/${egypt.insertedId}/approve`)
      .set(finance)
      .send({ batch_number: "B-2041", amount: 200 });
    expect(approve.status).toBe(404);
  });

  test("photo and lists need a finance sign-in", async () => {
    const { tech } = await setup();
    const asked = (await ask(tech, { purpose: "battery_stock", amount: 100, note: "tank" })).body.request;
    expect((await request(adminApp).get("/api/finance/money-requests")).status).toBe(401);
    expect(
      (await request(adminApp).post(`/api/finance/money-requests/${asked.id}/approve`).send({ batch_number: "B-2041", amount: 1 }))
        .status
    ).toBe(401);
  });
});

describe("telling the technician's app", () => {
  test("the internal endpoint needs the shared secret", async () => {
    const res = await request(techApp)
      .post("/api/technicians/internal/money-request-updated")
      .send({ technician_id: "507f1f77bcf86cd799439011", request_id: "507f1f77bcf86cd799439012" });
    expect([401, 403]).toContain(res.status);

    const ok = await request(techApp)
      .post("/api/technicians/internal/money-request-updated")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({
        technician_id: "507f1f77bcf86cd799439011",
        request_id: "507f1f77bcf86cd799439012",
        status: "sent",
        title: "Money sent",
        body: "Finance sent QAR 300 to you by Fawran (MR-1).",
      });
    expect(ok.status).toBe(200);
  });
});
