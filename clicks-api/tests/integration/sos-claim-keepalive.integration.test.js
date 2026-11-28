/**
 * Dispatcher QA 28 Nov, items 5 and 25: an SOS claim taken away while the
 * dispatcher was still on the job form, and paged to on-call as "no
 * dispatcher" in the same sweep; no way to release, close or schedule from
 * the website.
 *
 * - The holder keeps the claim with POST /sos/:id/claim/renew.
 * - The release clock runs from the last renewal.
 * - The ladder counts only time spent unclaimed, and never pages for an SOS
 *   in the sweep that released it.
 * - The holder can hand the SOS back (POST /sos/:id/release).
 * - Close and schedule are for the holder (or a full admin).
 * - The open-queue counts follow the list (no 15 s cache).
 */
const request = require("supertest");
const { AdminAuditLog, SOSRequest } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections, mongoose } = require("../helpers/db");
const { seedAdmin, seedCustomer, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const { runEscalationSweep } = require("../../clicks-shared/services/sosEscalation");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");

const MIN = 60 * 1000;
const DISPATCHER_A = "507f1f77bcf86cd799439071";
const DISPATCHER_B = "507f1f77bcf86cd799439072";
const SUPERVISOR = "507f1f77bcf86cd799439073";
let adminApp;

const asA = () => bearer(adminToken("Job Dispatcher", DISPATCHER_A));
const asB = () => bearer(adminToken("Job Dispatcher", DISPATCHER_B));
const asSupervisor = () => bearer(adminToken("Admin", SUPERVISOR));

function fakeNotifier() {
  const calls = [];
  const rec = (name) => async (...args) => {
    calls.push({ name, args });
  };
  return {
    of: (name) => calls.filter((c) => c.name === name),
    notifier: {
      adminAlert: rec("adminAlert"),
      adminPush: rec("adminPush"),
      recordAdminNotification: rec("recordAdminNotification"),
      customerEvent: rec("customerEvent"),
      sendSms: rec("sendSms"),
    },
  };
}

/** An SOS created `minutesAgo` minutes before `base`, still pending. */
async function pendingSos(customer, base, minutesAgo = 0, extra = {}) {
  const createdAt = new Date(base.getTime() - minutesAgo * MIN);
  const sos = await SOSRequest.create({
    customer_id: customer._id,
    location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    status: "pending",
    ...extra,
  });
  // timestamps: true stamps createdAt itself; set it through the driver.
  await SOSRequest.collection.updateOne({ _id: sos._id }, { $set: { createdAt } });
  return SOSRequest.findById(sos._id);
}

const at = (base, minutes) => new Date(base.getTime() + minutes * MIN);

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await mongoose.connection.collection("ops_leases").deleteMany({});
  clearCountCache();
  clearOpsSettingsCache();
  process.env.ONCALL_PHONE = "+97455500001";
  await seedAdmin({ _id: DISPATCHER_A, role: "Job Dispatcher" });
  await seedAdmin({ _id: DISPATCHER_B, role: "Job Dispatcher" });
  await seedAdmin({ _id: SUPERVISOR, role: "Admin" });
});

afterEach(() => {
  delete process.env.ONCALL_PHONE;
});

describe("keep the claim", () => {
  test("the holder renews; anyone else, a released SOS and a handled one get a clear 409", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, new Date());

    const claim = await request(adminApp).post(`/api/sos/${sos._id}/claim`).set(asA());
    expect(claim.status).toBe(200);
    const claimed = await SOSRequest.findById(sos._id).lean();
    expect(claimed.claim_renewed_at).toBeTruthy();

    const renew = await request(adminApp).post(`/api/sos/${sos._id}/claim/renew`).set(asA());
    expect(renew.status).toBe(200);
    expect(renew.body.sos_id).toBe(String(sos._id));
    expect(new Date(renew.body.claim_expires_at).getTime()).toBeGreaterThan(Date.now());
    expect(renew.body.renew_every_ms).toBeGreaterThan(0);
    const renewed = await SOSRequest.findById(sos._id).lean();
    expect(new Date(renewed.claim_renewed_at).getTime()).toBeGreaterThanOrEqual(
      new Date(claimed.claim_renewed_at).getTime()
    );
    // The original claim time is kept (it feeds the wait-time figures).
    expect(new Date(renewed.claimed_at).getTime()).toBe(new Date(claimed.claimed_at).getTime());

    const other = await request(adminApp).post(`/api/sos/${sos._id}/claim/renew`).set(asB());
    expect(other.status).toBe(409);
    expect(other.body.code).toBe("SOS_ALREADY_CLAIMED");
    expect(other.body.claimed_by.id).toBe(DISPATCHER_A);
    expect(other.body.claimed_by.name).toBeTruthy();

    // Back in the queue: the old holder is told, not silently re-claimed.
    await request(adminApp).post(`/api/sos/${sos._id}/release`).set(asA()).expect(200);
    const afterRelease = await request(adminApp)
      .post(`/api/sos/${sos._id}/claim/renew`)
      .set(asA());
    expect(afterRelease.status).toBe(409);
    expect(afterRelease.body.code).toBe("SOS_NOT_CLAIMED");
    expect((await SOSRequest.findById(sos._id).lean()).status).toBe("pending");

    // A job exists.
    await SOSRequest.updateOne(
      { _id: sos._id },
      { $set: { status: "accepted", job_id: new mongoose.Types.ObjectId() } }
    );
    const handled = await request(adminApp).post(`/api/sos/${sos._id}/claim/renew`).set(asA());
    expect(handled.status).toBe(409);
    expect(handled.body.code).toBe("SOS_ALREADY_HANDLED");

    const missing = await request(adminApp)
      .post(`/api/sos/${new mongoose.Types.ObjectId()}/claim/renew`)
      .set(asA());
    expect(missing.status).toBe(404);
  });

  test("a renewed claim is not released; the clock runs from the last renewal", async () => {
    const base = new Date();
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, base, 0, {
      status: "in_call",
      claimed_by: DISPATCHER_A,
      claimed_at: base,
      in_call_at: base,
    });
    // The form said "still on it" at 4 min.
    await SOSRequest.updateOne(
      { _id: sos._id },
      [{ $set: { claim_renewed_at: at(base, 4) } }]
    );
    const f = fakeNotifier();

    const r1 = await runEscalationSweep({ now: at(base, 5.5), notifier: f.notifier });
    expect(r1.released).toEqual([]);
    expect((await SOSRequest.findById(sos._id).lean()).status).toBe("in_call");

    const r2 = await runEscalationSweep({ now: at(base, 9.5), notifier: f.notifier });
    expect(r2.released).toEqual([String(sos._id)]);
    const stored = await SOSRequest.findById(sos._id).lean();
    expect(stored.status).toBe("pending");
    expect(stored.claim_renewed_at).toBeUndefined();
    const alert = f.of("adminAlert").find((c) => c.args[0] === "sosClaimReleased");
    expect(alert.args[1]).toMatchObject({
      sos_id: String(sos._id),
      previous_admin_id: DISPATCHER_A,
      reason: "timeout",
    });
  });
});

describe("the ladder counts only unclaimed time", () => {
  test("answered in seconds and released at 5:30: no on-call page in that sweep or the next", async () => {
    const base = new Date();
    const customer = await seedCustomer();
    // Created at 0:00, claimed 10 s later, the dispatcher's form went quiet.
    const sos = await pendingSos(customer, base, 0, {
      status: "in_call",
      claimed_by: DISPATCHER_A,
      claimed_at: new Date(base.getTime() + 10_000),
      in_call_at: new Date(base.getTime() + 10_000),
    });
    const f = fakeNotifier();

    const r = await runEscalationSweep({ now: at(base, 5.5), notifier: f.notifier });
    expect(r.released).toEqual([String(sos._id)]);
    expect(r.repushed).toEqual([]);
    expect(r.oncall).toEqual([]);
    expect(f.of("sendSms")).toHaveLength(0);
    expect(f.of("adminAlert").some((c) => c.args[0] === "sosEscalated")).toBe(false);

    // 10 s waited before the claim: the unclaimed clock restarts there.
    const stored = await SOSRequest.findById(sos._id).lean();
    const queueSince = new Date(stored.queue_since).getTime();
    expect(Math.abs(queueSince - (at(base, 5.5).getTime() - 10_000))).toBeLessThan(1000);

    const next = await runEscalationSweep({ now: at(base, 6), notifier: f.notifier });
    expect(next.repushed).toEqual([]);
    expect(next.oncall).toEqual([]);

    // 2 minutes unclaimed after the release: level 1, not level 2.
    const l1 = await runEscalationSweep({ now: at(base, 7.6), notifier: f.notifier });
    expect(l1.repushed).toEqual([String(sos._id)]);
    expect(l1.oncall).toEqual([]);
    expect(f.of("sendSms")).toHaveLength(0);

    // 5 minutes unclaimed: on-call, and the SMS says how long it really waited.
    const l2 = await runEscalationSweep({ now: at(base, 10.6), notifier: f.notifier });
    expect(l2.oncall).toEqual([String(sos._id)]);
    expect(f.of("sendSms")[0].args[1]).toMatch(/waited 5 min/);
  });

  test("time waited before the claim still counts after a release", async () => {
    const base = new Date();
    const customer = await seedCustomer();
    // Waited 3 minutes (level 1 fired), then claimed.
    const sos = await pendingSos(customer, base, 3);
    const f = fakeNotifier();
    const r0 = await runEscalationSweep({ now: base, notifier: f.notifier });
    expect(r0.repushed).toEqual([String(sos._id)]);
    await SOSRequest.updateOne(
      { _id: sos._id },
      {
        $set: { status: "in_call", claimed_by: DISPATCHER_A, claimed_at: base, in_call_at: base },
      }
    );

    // Released at 5:30 after the claim: 3 min already waited.
    const r1 = await runEscalationSweep({ now: at(base, 5.5), notifier: f.notifier });
    expect(r1.released).toEqual([String(sos._id)]);
    expect(r1.oncall).toEqual([]);
    // 1:30 later it has waited 4:30 unclaimed: still no on-call.
    expect((await runEscalationSweep({ now: at(base, 7), notifier: f.notifier })).oncall).toEqual([]);
    // 2:00 after the release it has waited 5 min unclaimed.
    expect((await runEscalationSweep({ now: at(base, 7.6), notifier: f.notifier })).oncall).toEqual([
      String(sos._id),
    ]);
  });

  test("an SOS still held is never escalated, however old", async () => {
    const base = new Date();
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, base, 20, {
      status: "in_call",
      claimed_by: DISPATCHER_A,
      claimed_at: at(base, -19),
    });
    await SOSRequest.updateOne({ _id: sos._id }, [{ $set: { claim_renewed_at: base } }]);
    const f = fakeNotifier();
    const r = await runEscalationSweep({ now: at(base, 1), notifier: f.notifier });
    expect(r).toMatchObject({ released: [], repushed: [], oncall: [], customer: [] });
  });
});

describe("release (hand back)", () => {
  test("the holder hands it back: pending, claim cleared, audited; nobody else can", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, new Date(), 1);
    await request(adminApp).post(`/api/sos/${sos._id}/claim`).set(asA()).expect(200);

    const notMine = await request(adminApp).post(`/api/sos/${sos._id}/release`).set(asB());
    expect(notMine.status).toBe(409);
    expect(notMine.body.code).toBe("SOS_ALREADY_CLAIMED");

    const res = await request(adminApp).post(`/api/sos/${sos._id}/release`).set(asA());
    expect(res.status).toBe(200);
    expect(res.body.request.status).toBe("pending");
    expect(res.body.request.claimed_by).toBeNull();

    const stored = await SOSRequest.findById(sos._id).lean();
    expect(stored.status).toBe("pending");
    expect(stored.claimed_by).toBeUndefined();
    expect(stored.claimed_at).toBeUndefined();
    expect(stored.claim_release_count).toBe(1);
    expect(stored.claim_released_at).toBeTruthy();
    expect(await AdminAuditLog.countDocuments({ action: "sos.release", entity_id: sos._id })).toBe(1);

    // Anyone can take it again.
    await request(adminApp).post(`/api/sos/${sos._id}/claim`).set(asB()).expect(200);
    expect(String((await SOSRequest.findById(sos._id).lean()).claimed_by)).toBe(DISPATCHER_B);

    // Nothing to hand back on a pending SOS.
    const again = await request(adminApp).post(`/api/sos/${sos._id}/release`).set(asA());
    expect(again.status).toBe(409);
  });
});

describe("close and schedule are for the holder", () => {
  test("another dispatcher cannot close a held SOS; the holder and a supervisor can", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, new Date());
    await request(adminApp).post(`/api/sos/${sos._id}/claim`).set(asA()).expect(200);

    const refused = await request(adminApp)
      .post(`/api/sos/${sos._id}/close`)
      .set(asB())
      .send({ reason: "Duplicate" });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("SOS_ALREADY_CLAIMED");
    expect((await SOSRequest.findById(sos._id).lean()).status).toBe("in_call");

    const scheduleRefused = await request(adminApp)
      .post(`/api/sos/${sos._id}/schedule`)
      .set(asB())
      .send({ service_type: "Battery Change", scheduled_for: new Date(Date.now() + 86400000) });
    expect(scheduleRefused.status).toBe(409);

    const mine = await request(adminApp)
      .post(`/api/sos/${sos._id}/close`)
      .set(asA())
      .send({ reason: "Duplicate of an earlier SOS" });
    expect(mine.status).toBe(200);
    expect((await SOSRequest.findById(sos._id).lean()).status).toBe("not_a_job");

    const other = await pendingSos(await seedCustomer(), new Date());
    await request(adminApp).post(`/api/sos/${other._id}/claim`).set(asA()).expect(200);
    const supervisor = await request(adminApp)
      .post(`/api/sos/${other._id}/close`)
      .set(asSupervisor())
      .send({ reason: "Prank call" });
    expect(supervisor.status).toBe(200);
  });

  test("closing an SOS nobody holds claims it for the caller in the same step", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, new Date());
    const res = await request(adminApp)
      .post(`/api/sos/${sos._id}/close`)
      .set(asB())
      .send({ reason: "Customer called back: car started" });
    expect(res.status).toBe(200);
    const stored = await SOSRequest.findById(sos._id).lean();
    expect(stored.status).toBe("not_a_job");
    expect(String(stored.claimed_by)).toBe(DISPATCHER_B);
  });

  test("a bad request is refused before anything is claimed", async () => {
    const customer = await seedCustomer();
    const sos = await pendingSos(customer, new Date());
    const noReason = await request(adminApp).post(`/api/sos/${sos._id}/close`).set(asB()).send({});
    expect(noReason.status).toBe(400);
    const past = await request(adminApp)
      .post(`/api/sos/${sos._id}/schedule`)
      .set(asB())
      .send({ service_type: "Battery Change", scheduled_for: new Date(Date.now() - 3600000) });
    expect(past.status).toBe(400);
    const stored = await SOSRequest.findById(sos._id).lean();
    expect(stored.status).toBe("pending");
    expect(stored.claimed_by).toBeUndefined();
  });
});

test("the open-queue counts follow the list at once", async () => {
  const customer = await seedCustomer();
  await pendingSos(customer, new Date());
  const first = await request(adminApp).get("/api/sos?status=pending&sort=oldest").set(asA());
  expect(first.status).toBe(200);
  expect(first.body.queue.pending).toBe(1);
  expect(first.body.pagination.total).toBe(1);

  const second = await pendingSos(await seedCustomer(), new Date());
  const after = await request(adminApp).get("/api/sos?status=pending&sort=oldest").set(asA());
  expect(after.body.queue.pending).toBe(2);
  expect(after.body.pagination.total).toBe(2);
  expect(after.body.requests).toHaveLength(2);

  await request(adminApp).post(`/api/sos/${second._id}/claim`).set(asA()).expect(200);
  const claimed = await request(adminApp).get("/api/sos?status=pending&sort=oldest").set(asA());
  expect(claimed.body.queue).toMatchObject({ pending: 1, in_call: 1 });
  expect(claimed.body.pagination.total).toBe(1);
});
