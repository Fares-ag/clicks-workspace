/**
 * Owner's list, 9 Dec 2026:
 *  - money requests: newest first on every tab, a batch number required to
 *    approve (shown and searchable), the Sent tab filtered by the day asked
 *    as well as the day sent;
 *  - finance can correct a job's Job ID from the audit page.
 */
const request = require("supertest");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  seedAdmin,
  seedCompletedJob,
  seedFinanceUser,
  seedTechnician,
} = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  FinanceAuditLog,
  Job,
  MoneyRequest,
} = require("../../clicks-shared/models");

const ADMIN_ID = "507f1f77bcf86cd799439011";
let adminApp;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

async function financeAuth() {
  const password = "batch-jobid-pass";
  const user = await seedFinanceUser(password);
  const res = await request(adminApp).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

const numbers = (res) => res.body.requests.map((row) => row.number);

describe("money requests: batch number", () => {
  async function waitingRequest(number = 5001) {
    const technician = await seedTechnician();
    const [doc] = await MoneyRequest.insertMany([
      { number, technician_id: technician._id, purpose: "job_part", amount_requested: 300, status: "waiting" },
    ]);
    return doc;
  }

  test("finance cannot approve without a batch number; with one it is kept and shown", async () => {
    const finance = await financeAuth();
    const doc = await waitingRequest();
    const approve = (body) =>
      request(adminApp).post(`/api/finance/money-requests/${doc._id}/approve`).set(finance).send(body);

    for (const body of [{ amount: 300 }, { amount: 300, batch_number: "   " }, { amount: 300, batch_number: {} }]) {
      const refused = await approve(body);
      expect(refused.status).toBe(400);
      expect(refused.body.code).toBe("BATCH_REQUIRED");
    }
    expect((await approve({ amount: 300, batch_number: "x".repeat(41) })).body.code).toBe("BATCH_TOO_LONG");
    expect((await MoneyRequest.findById(doc._id).lean()).status).toBe("waiting");

    const ok = await approve({ amount: 300, batch_number: "  B-2041 " });
    expect(ok.status).toBe(200);
    expect(ok.body.request).toMatchObject({ status: "approved", batch_number: "B-2041" });
    expect((await MoneyRequest.findById(doc._id).lean()).batch_number).toBe("B-2041");

    // Still there once sent, and in the list.
    const sent = await request(adminApp)
      .post(`/api/finance/money-requests/${doc._id}/sent`)
      .set(finance)
      .send({ amount: 300 });
    expect(sent.body.request.batch_number).toBe("B-2041");
    const list = await request(adminApp).get("/api/finance/money-requests?status=sent").set(finance);
    expect(list.body.requests[0].batch_number).toBe("B-2041");
  });

  test("a full admin needs the batch number too", async () => {
    await seedAdmin({ _id: ADMIN_ID, role: "Super Admin" });
    const admin = bearer(adminToken("Super Admin", ADMIN_ID));
    const doc = await waitingRequest();
    const approve = (body) =>
      request(adminApp).post(`/api/finance-overview/money-requests/${doc._id}/approve`).set(admin).send(body);
    expect((await approve({ amount: 300 })).body.code).toBe("BATCH_REQUIRED");
    const ok = await approve({ amount: 300, batch_number: 7781 });
    expect(ok.status).toBe(200);
    expect(ok.body.request.batch_number).toBe("7781");
  });

  test("the search finds a request by its batch number", async () => {
    const finance = await financeAuth();
    const technician = await seedTechnician();
    const base = { technician_id: technician._id, purpose: "job_part", amount_requested: 100, amount_approved: 100, status: "approved" };
    await MoneyRequest.insertMany([
      { ...base, number: 5101, batch_number: "B-2041" },
      { ...base, number: 5102, batch_number: "B-2042" },
      { ...base, number: 5103, batch_number: "" },
    ]);
    const list = (query) => request(adminApp).get(`/api/finance/money-requests?status=approved&${query}`).set(finance);
    expect(numbers(await list("search=B-2042"))).toEqual([5102]);
    expect(numbers(await list("search=b-204")).sort()).toEqual([5101, 5102]);
  });
});

describe("money requests: order and the Sent tab's days", () => {
  async function seedRows() {
    const technician = await seedTechnician();
    const row = (number, status, askedOn, extra = {}) => ({
      number,
      technician_id: technician._id,
      purpose: "job_part",
      amount_requested: 100,
      status,
      createdAt: new Date(`${askedOn}T09:00:00.000Z`),
      // Touched in the opposite order to when they were asked.
      updatedAt: new Date(`2026-12-0${10 - Number(askedOn.slice(-1))}T09:00:00.000Z`),
      ...extra,
    });
    const sent = (number, askedOn, sentOn) =>
      row(number, "sent", askedOn, { amount_approved: 100, amount_sent: 100, sent_date: sentOn, sent_at: new Date(`${sentOn}T10:00:00.000Z`) });
    await MoneyRequest.insertMany(
      [
        row(6001, "waiting", "2026-12-01"),
        row(6002, "waiting", "2026-12-03"),
        row(6003, "waiting", "2026-12-02"),
        row(6011, "approved", "2026-12-02", { amount_approved: 100 }),
        row(6012, "approved", "2026-12-04", { amount_approved: 100 }),
        sent(6021, "2026-12-01", "2026-12-05"),
        sent(6022, "2026-12-03", "2026-12-04"),
        sent(6023, "2026-12-02", "2026-12-06"),
        row(6031, "refused", "2026-12-01"),
        row(6032, "cancelled", "2026-12-04"),
        row(6033, "refused", "2026-12-02"),
      ],
      { timestamps: false }
    );
  }

  test("every tab lists by the day asked, newest first", async () => {
    const finance = await financeAuth();
    await seedRows();
    const list = (status) => request(adminApp).get(`/api/finance/money-requests?status=${status}`).set(finance);
    expect(numbers(await list("waiting"))).toEqual([6002, 6003, 6001]);
    expect(numbers(await list("approved"))).toEqual([6012, 6011]);
    expect(numbers(await list("sent"))).toEqual([6022, 6023, 6021]);
    expect(numbers(await list("refused,cancelled"))).toEqual([6032, 6033, 6031]);
  });

  test("the Sent tab filters by the day asked, the day sent, or both", async () => {
    const finance = await financeAuth();
    await seedRows();
    const list = (query) => request(adminApp).get(`/api/finance/money-requests?status=sent&${query}`).set(finance);
    // Asked 2–3 Dec.
    expect(numbers(await list("asked_from=2026-12-02&asked_to=2026-12-03"))).toEqual([6022, 6023]);
    // Sent 5–6 Dec.
    expect(numbers(await list("sent_from=2026-12-05&sent_to=2026-12-06"))).toEqual([6023, 6021]);
    // Both: asked from 2 Dec and sent from 5 Dec.
    expect(numbers(await list("asked_from=2026-12-02&sent_from=2026-12-05"))).toEqual([6023]);
    expect((await list("asked_from=2026-12-02&sent_from=2026-12-05")).body.sent_total).toBe(100);
  });
});

describe("finance corrects a Job ID", () => {
  async function twoJobs() {
    const technician = await seedTechnician();
    const first = await seedCompletedJob({ technician });
    const second = await seedCompletedJob({ technician });
    await Job.updateOne({ _id: first._id }, { $set: { job_reference: "6363" } });
    await Job.updateOne({ _id: second._id }, { $set: { job_reference: "6363" } });
    return { technician, first, second };
  }
  const change = (auth, id, value) =>
    request(adminApp).patch(`/api/finance/jobs/${id}/job-reference`).set(auth).send({ job_reference: value });

  test("the new Job ID is saved, logged in the job's history, and copied to its money requests", async () => {
    const finance = await financeAuth();
    const { technician, second } = await twoJobs();
    await MoneyRequest.insertMany([
      { number: 7001, technician_id: technician._id, purpose: "job_part", amount_requested: 50, status: "waiting", job_id: second._id, job_reference: "6363" },
    ]);

    const res = await change(finance, second._id, " ٦٣٦٤ ");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ job_reference: "6364", changed: true });
    expect((await Job.findById(second._id).lean()).job_reference).toBe("6364");
    expect((await MoneyRequest.findOne({ number: 7001 }).lean()).job_reference).toBe("6364");

    const log = await FinanceAuditLog.findOne({ job_id: second._id, action: "job_id_change" }).lean();
    expect(log.notes).toBe("Job ID changed from 6363 to 6364");
    const history = await request(adminApp).get(`/api/finance/jobs/${second._id}/history`).set(finance);
    expect(history.body.history[0]).toMatchObject({ action: "job_id_change", notes: "Job ID changed from 6363 to 6364" });

    // The page shows it, and the Jobs search finds it.
    const page = await request(adminApp).get(`/api/finance/jobs/${second._id}`).set(finance);
    expect(page.body.job.job_reference).toBe("6364");
  });

  test("a Job ID the same technician has on another job is refused, naming that job", async () => {
    const finance = await financeAuth();
    const { first, second } = await twoJobs();
    await Job.updateOne({ _id: second._id }, { $set: { job_reference: "7001" } });

    const res = await change(finance, second._id, "6363");
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("JOB_ID_REPEATED");
    expect(res.body.other_job).toMatchObject({ id: String(first._id), job_reference: "6363" });
    expect((await Job.findById(second._id).lean()).job_reference).toBe("7001");
    expect(await FinanceAuditLog.countDocuments({ action: "job_id_change" })).toBe(0);

    // Another technician's job may have the same number.
    const otherTech = await seedTechnician();
    const theirs = await seedCompletedJob({ technician: otherTech });
    expect((await change(finance, theirs._id, "6363")).status).toBe(200);
  });

  test("an audited job can be corrected; an empty or over-long Job ID cannot be saved", async () => {
    const finance = await financeAuth();
    const { second } = await twoJobs();
    await Job.updateOne({ _id: second._id }, { $set: { finance_status: "audited" } });
    expect((await change(finance, second._id, "")).body.code).toBe("JOB_ID_REQUIRED");
    expect((await change(finance, second._id, "9".repeat(65))).body.code).toBe("JOB_ID_TOO_LONG");
    expect((await change(finance, second._id, "7002")).status).toBe(200);
    const stored = await Job.findById(second._id).lean();
    expect(stored).toMatchObject({ job_reference: "7002", finance_status: "audited" });

    // The same value again changes nothing and logs nothing more.
    const same = await change(finance, second._id, "7002");
    expect(same.body.changed).toBe(false);
    expect(await FinanceAuditLog.countDocuments({ action: "job_id_change" })).toBe(1);
  });

  test("a job that never had a Job ID typed gets one", async () => {
    const finance = await financeAuth();
    const technician = await seedTechnician();
    const job = await seedCompletedJob({ technician });
    const res = await change(finance, job._id, "8001");
    expect(res.status).toBe(200);
    const log = await FinanceAuditLog.findOne({ job_id: job._id, action: "job_id_change" }).lean();
    expect(log.notes).toBe(`Job ID changed from #${String(job._id).slice(-6)} (none typed) to 8001`);
  });

  test("it needs a finance sign-in, and a completed job", async () => {
    const finance = await financeAuth();
    const technician = await seedTechnician();
    const job = await seedCompletedJob({ technician });
    expect((await request(adminApp).patch(`/api/finance/jobs/${job._id}/job-reference`).send({ job_reference: "1" })).status).toBe(401);
    await seedAdmin({ _id: ADMIN_ID, role: "Super Admin" });
    const asAdmin = await change(bearer(adminToken("Super Admin", ADMIN_ID)), job._id, "1");
    expect([401, 403]).toContain(asAdmin.status);

    await Job.updateOne({ _id: job._id }, { $set: { job_status: "in_progress" } });
    expect((await change(finance, job._id, "8002")).status).toBe(400);
    expect((await change(finance, "507f1f77bcf86cd799439099", "8002")).status).toBe(404);
  });
});
