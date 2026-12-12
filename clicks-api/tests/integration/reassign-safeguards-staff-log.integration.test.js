// Owner, 12 Dec 2026: a dispatcher's one click took a job from a technician
// already on the way (it landed on the wrong job), and the owner wants every
// step the office takes in one log. Reassign now needs a "yes" for a
// technician on the way or at the customer, refuses when the job is no longer
// with the technician the window showed, and Dispatcher Logs reads it all back.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedTechnician, seedSource, seedCustomerJob, seedAdmin } = require("../helpers/seed");
const Job = require("../../clicks-shared/models/Job");
const AdminAuditLog = require("../../clicks-shared/models/AdminAuditLog");

const ADMIN_ID = "507f1f77bcf86cd799439011";
const DISPATCHER_ID = "507f1f77bcf86cd799439022";

let adminApp;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

let source;
let khodor;
let ossman;
let dispatcherToken;

beforeEach(async () => {
  await clearCollections();
  await seedAdmin();
  const dispatcher = await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  await dispatcher.updateOne({ firstName: "Bacil", lastName: "D" });
  dispatcherToken = adminToken("Job Dispatcher", DISPATCHER_ID);
  source = await seedSource();
  khodor = await seedTechnician({ firstName: "Khodor", lastName: "A", phone: "+97455510001", email: "k@test.local" });
  ossman = await seedTechnician({ firstName: "Ossman", lastName: "M", phone: "+97455510002", email: "o@test.local" });
});

const reassign = (job, body, token = dispatcherToken) =>
  request(adminApp)
    .post(`/api/jobs/${job._id}/reassign`)
    .set(bearer(token))
    .send({ technician_id: String(ossman._id), reason: "technician_unavailable", ...body });

describe("reassign safeguards", () => {
  test("a technician on the way keeps the job until the dispatcher confirms", async () => {
    const job = await seedCustomerJob({ source, technician: khodor, jobStatus: "en_route" });

    const refused = await reassign(job, {});
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("TECHNICIAN_ON_THE_WAY");
    expect(refused.body.message).toBe(
      "Khodor A is already on the way to the customer. Confirm that you want to take this job from them."
    );
    const unchanged = await Job.findById(job._id).lean();
    expect(String(unchanged.assignedTechnician)).toBe(String(khodor._id));
    expect(unchanged.job_status).toBe("en_route");
    expect(await AdminAuditLog.countDocuments({ action: "job.reassign" })).toBe(0);

    const ok = await reassign(job, { confirm_on_the_way: true, expected_technician_id: String(khodor._id) });
    expect(ok.status).toBe(200);
    const moved = await Job.findById(job._id).lean();
    expect(String(moved.assignedTechnician)).toBe(String(ossman._id));
    expect(moved.reassignment_history[0]).toMatchObject({ from_status: "en_route", on_the_way_confirmed: true });

    const audit = await AdminAuditLog.findOne({ action: "job.reassign" }).lean();
    expect(audit.changes).toMatchObject({ from_status: "en_route", on_the_way_confirmed: true });
    expect(audit.admin_role).toBe("Job Dispatcher");
  });

  test("at the customer needs the same confirmation", async () => {
    const job = await seedCustomerJob({ source, technician: khodor, jobStatus: "arrived" });
    const refused = await reassign(job, {});
    expect(refused.status).toBe(409);
    expect(refused.body.message).toMatch(/Khodor A is already at the customer/);
  });

  test("a confirmation that is not exactly true does not count", async () => {
    const job = await seedCustomerJob({ source, technician: khodor, jobStatus: "en_route" });
    const refused = await reassign(job, { confirm_on_the_way: "yes" });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("TECHNICIAN_ON_THE_WAY");
  });

  test("assigned or accepted jobs move without the extra step", async () => {
    const job = await seedCustomerJob({ source, technician: khodor, jobStatus: "accepted" });
    const ok = await reassign(job, {});
    expect(ok.status).toBe(200);
    const moved = await Job.findById(job._id).lean();
    expect(moved.reassignment_history[0]).toMatchObject({ from_status: "accepted", on_the_way_confirmed: false });
  });

  test("a job that is no longer with the technician the window showed is not moved", async () => {
    const job = await seedCustomerJob({ source, technician: khodor, jobStatus: "assigned" });
    const third = await seedTechnician({ firstName: "Raed", lastName: "A", phone: "+97455510003", email: "r@test.local" });
    const refused = await request(adminApp)
      .post(`/api/jobs/${job._id}/reassign`)
      .set(bearer(dispatcherToken))
      .send({
        technician_id: String(ossman._id),
        reason: "technician_unavailable",
        expected_technician_id: String(third._id),
      });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("JOB_CHANGED");
    expect(refused.body.message).toMatch(/now with Khodor A/);
    expect(String((await Job.findById(job._id).lean()).assignedTechnician)).toBe(String(khodor._id));
  });
});

describe("Dispatcher Logs", () => {
  const activity = (query = "", token = adminToken("Super Admin", ADMIN_ID)) =>
    request(adminApp).get(`/api/admins/staff-activity${query}`).set(bearer(token));

  test("reads every step in words, with the summary and filters", async () => {
    const job = await seedCustomerJob({ source, technician: khodor, jobStatus: "en_route" });
    await Job.updateOne({ _id: job._id }, { $set: { job_reference: "6261" } });
    await reassign(job, { confirm_on_the_way: true });

    const lead = await request(adminApp)
      .post("/api/leads")
      .set(bearer(dispatcherToken))
      .send({
        clientName: "Ahmed K",
        clientMobileNumber: "+97455599999",
        inquiry: "Battery dead",
        source: String(source._id),
      });
    expect(lead.status).toBe(201);

    const res = await activity();
    expect(res.status).toBe(200);
    const texts = res.body.entries.map((e) => e.text);
    expect(texts).toContain(
      "Moved the Flat tire job for Test Client (Job ID 6261) from Khodor A to Ossman M — they were already on the way. Reason: Technician unavailable"
    );
    expect(texts).toContain("Created a lead for Ahmed K");
    const move = res.body.entries.find((e) => e.action === "job.reassign");
    expect(move).toMatchObject({
      admin: { name: "Bacil D", role: "Job Dispatcher" },
      flag: "on_the_way",
      job: { id: String(job._id), reference: "6261" },
    });
    expect(res.body.summary).toMatchObject({ total: 2, reassigns: 1, reassigns_on_the_way: 1 });
    expect(res.body.summary.people[0]).toMatchObject({ name: "Bacil D", count: 2 });

    const onlyMoves = await activity("?group=reassign");
    expect(onlyMoves.body.entries).toHaveLength(1);
    const byPerson = await activity(`?admin_id=${DISPATCHER_ID}`);
    expect(byPerson.body.pagination.total).toBe(2);
    expect(byPerson.body.summary.total).toBe(2);
    const byJobId = await activity("?search=6261");
    expect(byJobId.body.entries.map((e) => e.action)).toEqual(["job.reassign"]);
    const nobody = await activity(`?admin_id=${ADMIN_ID}`);
    expect(nobody.body.entries).toHaveLength(0);

    const csv = await activity("?format=csv");
    expect(csv.status).toBe(200);
    expect(csv.text.split("\n")[0]).toBe("When,Person,Role,What,Details,Job ID,Device,IP");
    expect(csv.text).toMatch(/Bacil D,Job Dispatcher,Moved a job to another technician/);

    const filters = await request(adminApp)
      .get("/api/admins/staff-activity/filters")
      .set(bearer(adminToken("Super Admin", ADMIN_ID)));
    expect(filters.status).toBe(200);
    expect(filters.body.staff.map((s) => s.name)).toEqual(expect.arrayContaining(["Bacil D"]));
  });

  test("dispatchers cannot read the log", async () => {
    const res = await activity("", dispatcherToken);
    expect(res.status).toBe(403);
  });

  test("sign-ins and failed sign-ins are logged", async () => {
    const dispatcher = await require("../../clicks-shared/models/Admin").findById(DISPATCHER_ID).lean();
    const bad = await request(adminApp).post("/api/auth/login").send({ email: dispatcher.email, password: "wrong" });
    expect(bad.status).toBe(401);
    const good = await request(adminApp)
      .post("/api/auth/login")
      .set("User-Agent", "Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/131.0 Safari/537")
      .send({ email: dispatcher.email, password: "admin-pass-123" });
    expect(good.status).toBe(200);

    // Written without holding up the answer.
    await new Promise((r) => setTimeout(r, 100));
    const res = await activity("?group=signins");
    expect(res.body.entries.map((e) => e.text)).toEqual(["Signed in", "Sign-in failed (wrong password)"]);
    expect(res.body.entries[0].device).toBe("Website · Chrome on Windows");
    expect(res.body.summary).toMatchObject({ sign_ins: 1, failed_sign_ins: 1 });
  });
});
