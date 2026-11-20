// The SOS inspection fee (owner's decisions, 20 Nov 2026): a job dispatch
// creates from an SOS is held until the customer pays QAR 100 by card; paying
// confirms it and assigns the technician dispatch chose. The fee is on top of
// the job's own bill.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  seedAdmin,
  seedCustomer,
  seedCustomerVehicle,
  seedSource,
  seedTechnician,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { customerToken, adminToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash, sendWebhook } = require("../helpers/skipcash");
const {
  Job,
  SOSRequest,
  PaymentAttempt,
  Refund,
  RepairProcedure,
  SubscriptionPlan,
} = require("../../clicks-shared/models");
const inspectionFee = require("../../clicks-shared/services/inspectionFee");
const { cancelJob } = require("../../clicks-shared/services/cancelJob");

const DISPATCHER = "507f1f77bcf86cd799439021";

let techApp;
let adminApp;
let sc;
let notified;

beforeAll(async () => {
  configureSkipcashEnv();
  process.env.SOS_INSPECTION_FEE_QAR = "100";
  process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
  await connectTestDb();
  await SOSRequest.init();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  delete process.env.SOS_INSPECTION_FEE_QAR;
  delete process.env.SKIPCASH_JOB_PAYMENTS;
  inspectionFee.setAssignmentNotifier(null);
  await disconnectTestDb();
});

beforeEach(async () => {
  process.env.SOS_INSPECTION_FEE_QAR = "100";
  delete process.env.SKIPCASH_JOB_PAYMENTS;
  await clearCollections();
  await seedAdmin({ _id: DISPATCHER, role: "Job Dispatcher" });
  await seedAdmin();
  sc = fakeSkipcash();
  techApp.set("skipcashFetch", sc.fetch);
  notified = [];
  inspectionFee.setAssignmentNotifier(async (jobId) => {
    notified.push(String(jobId));
  });
});

const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER));

/** Dispatch turns an SOS into a job for the technician they chose. */
async function dispatchSos({ body = {}, withVehicle = false } = {}) {
  const customer = await seedCustomer();
  const vehicle = withVehicle ? await seedCustomerVehicle(customer) : null;
  const source = await seedSource();
  const technician = await seedTechnician();
  const sos = await SOSRequest.create({
    customer_id: customer._id,
    location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    status: "in_call",
    claimed_by: DISPATCHER,
    claimed_at: new Date(),
  });
  const res = await request(adminApp)
    .post("/api/jobs")
    .set(dispatcher())
    .send({
      customer_id: String(customer._id),
      ...(vehicle ? { customer_vehicle_id: String(vehicle._id) } : {}),
      clientName: "Stranded Customer",
      clientMobileNumber: customer.phone_number,
      issue: "Car will not start",
      location: "Typed by dispatch",
      dateTime: new Date().toISOString(),
      jobType: "Jump Start",
      source: String(source._id),
      sos_request_id: String(sos._id),
      assignedTechnician: String(technician._id),
      ...body,
    });
  const job = res.body?.job?._id ? await Job.findById(res.body.job._id) : null;
  return { res, job, customer, vehicle, technician, sos, source };
}

const startPayment = (customer, job) =>
  request(techApp)
    .post(`/api/jobs/${job._id}/inspection-fee/session`)
    .set(bearer(customerToken(customer._id)))
    .send({});

const feeStatus = (customer, job) =>
  request(techApp)
    .get(`/api/jobs/${job._id}/inspection-fee/status`)
    .set(bearer(customerToken(customer._id)));

const feeWebhook = (job, session, extra = {}) =>
  sendWebhook(techApp, {
    PaymentId: session.payment_id,
    Amount: session.amount,
    StatusId: 2,
    TransactionId: `tx-${session.payment_id}`.slice(0, 40),
    Custom1: String(job._id),
    Custom2: "inspection_fee",
    VisaId: "visa",
    ...extra,
  });

/** A held job whose fee the customer has paid. */
async function paidJob() {
  const ctx = await dispatchSos();
  const session = (await startPayment(ctx.customer, ctx.job)).body;
  expect((await feeWebhook(ctx.job, session)).status).toBe(200);
  return { ...ctx, session, job: await Job.findById(ctx.job._id) };
}

describe("Holding the job until the fee is paid", () => {
  test("the job exists but has no technician, and nobody is told", async () => {
    const { res, job, technician, sos } = await dispatchSos();
    expect(res.status).toBe(201);
    expect(job.job_status).toBe("pending");
    expect(job.assignedTechnician).toBeNull();
    expect(job.inspection_fee).toMatchObject({ status: "due", amount: 100 });
    expect(String(job.inspection_fee.technician_id)).toBe(String(technician._id));
    expect(job.inspection_fee.due_until.getTime()).toBeGreaterThan(Date.now() + 8 * 60 * 1000);
    expect(notified).toEqual([]);
    // The SOS itself is handled: it is linked to this job as always.
    expect(String((await SOSRequest.findById(sos._id)).job_id)).toBe(String(job._id));
  });

  test("with the fee switched off, the job is assigned at once as before", async () => {
    delete process.env.SOS_INSPECTION_FEE_QAR;
    const { job, technician } = await dispatchSos();
    expect(job.job_status).toBe("assigned");
    expect(String(job.assignedTechnician)).toBe(String(technician._id));
    expect(job.inspection_fee.status).toBe("none");
  });

  test("card payment off for jobs: no fee either, there would be no way to pay it", async () => {
    process.env.SKIPCASH_JOB_PAYMENTS = "false";
    const { job } = await dispatchSos();
    expect(job.job_status).toBe("assigned");
    expect(job.inspection_fee.status).toBe("none");
  });

  test("a car whose package covers emergencies does not pay it", async () => {
    const plan = await SubscriptionPlan.create({
      code: "rescue",
      name_en: "Rescue",
      coversEmergency: true,
      intervals: [{ interval: "month", durationMonths: 1, priceQar: 50, included: [] }],
    });
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const granted = await request(adminApp)
      .post("/api/customer-subscriptions")
      .set(bearer(adminToken("Super Admin")))
      .send({
        customer_vehicle_id: String(vehicle._id),
        plan_id: String(plan._id),
        interval: "month",
        reason: "Test",
      });
    expect(granted.status).toBe(201);
    const decision = await inspectionFee.decideForNewJob({
      sosRequestId: "507f1f77bcf86cd799439099",
      customerId: customer._id,
      vehicleId: vehicle._id,
    });
    expect(decision).toMatchObject({ hold: false, fee: { status: "waived", amount: 0 } });
  });
});

describe("Paying the fee", () => {
  test("paying confirms the job and assigns the technician dispatch chose", async () => {
    const { job, customer, technician } = await dispatchSos();
    const session = await startPayment(customer, job);
    expect(session.status).toBe(200);
    expect(session.body).toMatchObject({ amount: "100.00", already_paid: false });
    expect(session.body.pay_url).toBeTruthy();

    const hook = await feeWebhook(job, session.body);
    expect(hook.status).toBe(200);
    expect(hook.body).toMatchObject({ fee_status: "paid", job_status: "assigned" });

    const confirmed = await Job.findById(job._id);
    expect(confirmed.job_status).toBe("assigned");
    expect(String(confirmed.assignedTechnician)).toBe(String(technician._id));
    expect(confirmed.inspection_fee.status).toBe("paid");
    expect(notified).toEqual([String(job._id)]);

    // On top of the bill: the job's own payment is untouched.
    expect(confirmed.payment_status).toBe("unpaid");
    expect(confirmed.paid_amount ?? null).toBeNull();
    expect(await PaymentAttempt.countDocuments({ job_id: job._id })).toBe(0);
    const attempt = await PaymentAttempt.findOne({ fee_job_id: job._id });
    expect(attempt).toMatchObject({ kind: "inspection_fee", status: "paid", outcome: "applied", amount: 100 });
  });

  test("a double tap gets one payment link", async () => {
    const { job, customer } = await dispatchSos();
    const [a, b] = await Promise.all([startPayment(customer, job), startPayment(customer, job)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.pay_url).toBe(b.body.pay_url);
    expect(sc.calls.create).toBe(1);
  });

  test("a lost webhook: the app's status check finds the payment", async () => {
    const { job, customer } = await dispatchSos();
    const session = (await startPayment(customer, job)).body;
    sc.setStatus(session.payment_id, 2);
    const status = await feeStatus(customer, job);
    expect(status.body).toMatchObject({ paid: true, confirmed: true, job_status: "assigned" });
  });

  test("another customer cannot pay or see it", async () => {
    const { job } = await dispatchSos();
    const stranger = await seedCustomer({ phone_number: "+97450000001", email: "x@test.local" });
    expect((await startPayment(stranger, job)).status).toBe(404);
    expect((await feeStatus(stranger, job)).status).toBe(404);
  });

  test("paid twice: the second payment is flagged for refund, the job is unchanged", async () => {
    const { job } = await paidJob();
    const second = await sendWebhook(techApp, {
      PaymentId: "pay-second",
      Amount: "100.00",
      StatusId: 2,
      TransactionId: "tx-second",
      Custom1: String(job._id),
      Custom2: "inspection_fee",
    });
    expect(second.status).toBe(200);
    expect(second.body.outcome).toBe("duplicate_capture");
    const refund = await Refund.findOne({ source: "inspection_fee" });
    expect(refund).toMatchObject({ status: "requested", amount: 100 });
    expect((await Job.findById(job._id)).inspection_fee.status).toBe("paid");
  });

  test("the technician went offline meanwhile: paid, held, dispatch must assign", async () => {
    const { job, customer, technician } = await dispatchSos();
    const session = (await startPayment(customer, job)).body;
    technician.currentStatus = "Offline";
    await technician.save();
    await feeWebhook(job, session);
    const after = await Job.findById(job._id);
    expect(after.inspection_fee.status).toBe("paid");
    expect(after.job_status).toBe("pending");
    expect(after.assignedTechnician).toBeNull();
    expect(notified).toEqual([]);
  });
});

describe("Not paid in time", () => {
  test("the request expires, stays open, and a late payment is still honoured", async () => {
    const { job, customer, technician } = await dispatchSos();
    await Job.updateOne(
      { _id: job._id },
      { $set: { "inspection_fee.due_until": new Date(Date.now() - 1000) } }
    );
    const sweep = await inspectionFee.expireOverdueFees({ fetchImpl: sc.fetch });
    expect(sweep.expired).toBe(1);
    let after = await Job.findById(job._id);
    expect(after.inspection_fee.status).toBe("expired");
    expect(after.job_status).toBe("pending");

    const session = await startPayment(customer, job);
    expect(session.status).toBe(200);
    await feeWebhook(job, session.body);
    after = await Job.findById(job._id);
    expect(after.inspection_fee.status).toBe("paid");
    expect(String(after.assignedTechnician)).toBe(String(technician._id));
  });

  test("a payment that landed without its webhook is found before giving up", async () => {
    const { job, customer } = await dispatchSos();
    const session = (await startPayment(customer, job)).body;
    sc.setStatus(session.payment_id, 2);
    await Job.updateOne(
      { _id: job._id },
      { $set: { "inspection_fee.due_until": new Date(Date.now() - 1000) } }
    );
    const sweep = await inspectionFee.expireOverdueFees({ fetchImpl: sc.fetch });
    expect(sweep.expired).toBe(0);
    expect((await Job.findById(job._id)).inspection_fee.status).toBe("paid");
  });
});

describe("Dispatch confirms without the payment", () => {
  test("a reason is required; the fee goes on the bill and the technician is assigned", async () => {
    const { job, technician } = await dispatchSos();
    const noReason = await request(adminApp)
      .post(`/api/jobs/${job._id}/inspection-fee/waive`)
      .set(dispatcher())
      .send({});
    expect(noReason.status).toBe(400);

    const res = await request(adminApp)
      .post(`/api/jobs/${job._id}/inspection-fee/waive`)
      .set(dispatcher())
      .send({ reason: "Customer has no card, on the highway at night" });
    expect(res.status).toBe(200);
    expect(res.body.assigned).toBe(true);

    const after = await Job.findById(job._id);
    expect(after.job_status).toBe("assigned");
    expect(String(after.assignedTechnician)).toBe(String(technician._id));
    expect(after.inspection_fee).toMatchObject({ status: "waived", collect_on_site: true });
    const lines = await RepairProcedure.find({ job_id: job._id });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ name: "Inspection fee", price: 100 });

    // Once confirmed there is nothing left to pay up front.
    const again = await request(adminApp)
      .post(`/api/jobs/${job._id}/inspection-fee/waive`)
      .set(dispatcher())
      .send({ reason: "again" });
    expect(again.status).toBe(409);
    expect(await RepairProcedure.countDocuments({ job_id: job._id })).toBe(1);
  });

  test("decided at creation: the job is never held", async () => {
    const { job, technician } = await dispatchSos({
      body: { inspection_fee_waive_reason: "Regular customer, pays on site" },
    });
    expect(job.job_status).toBe("assigned");
    expect(String(job.assignedTechnician)).toBe(String(technician._id));
    expect(job.inspection_fee).toMatchObject({ status: "waived", collect_on_site: true });
    expect(await RepairProcedure.countDocuments({ job_id: job._id, name: "Inspection fee" })).toBe(1);
  });
});

describe("Cancelling after the fee was paid", () => {
  test("Sanad cancels before the technician arrives: the refund is raised", async () => {
    const { job } = await paidJob();
    await cancelJob({ jobId: job._id, actor: "admin", reason: "No technician can reach you" });
    const refund = await Refund.findOne({ job_id: job._id });
    expect(refund).toMatchObject({ status: "requested", amount: 100, source: "inspection_fee" });
    expect(String((await Job.findById(job._id)).inspection_fee.refund_id)).toBe(String(refund._id));
  });

  test("the customer cancels before the technician sets off: refund", async () => {
    const { job, customer } = await paidJob();
    await cancelJob({ jobId: job._id, actor: "customer", actorId: customer._id });
    expect(await Refund.countDocuments({ job_id: job._id })).toBe(1);
  });

  test("the customer cancels once the technician is on the way: no refund", async () => {
    const { job, customer } = await paidJob();
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "en_route" } });
    await cancelJob({
      jobId: job._id,
      actor: "customer",
      actorId: customer._id,
      allowedStatuses: ["en_route"],
    });
    expect(await Refund.countDocuments({ job_id: job._id })).toBe(0);
    expect((await Job.findById(job._id)).inspection_fee.status).toBe("paid");
  });

  test("paid after the request was cancelled: it is refunded", async () => {
    const { job, customer } = await dispatchSos();
    const session = (await startPayment(customer, job)).body;
    await cancelJob({ jobId: job._id, actor: "admin", reason: "Customer no longer needs help" });
    await feeWebhook(job, session);
    const refund = await Refund.findOne({ job_id: job._id });
    expect(refund).toMatchObject({ status: "requested", amount: 100 });
    expect((await Job.findById(job._id)).job_status).toBe("cancelled");
  });
});

describe("What dispatch sees", () => {
  const { Notification } = require("../../clicks-shared/models");

  test("not paid in time: one notification in the bell, linked to the job", async () => {
    const { job } = await dispatchSos();
    await Job.updateOne(
      { _id: job._id },
      { $set: { "inspection_fee.due_until": new Date(Date.now() - 1000) } }
    );
    await inspectionFee.expireOverdueFees({ fetchImpl: sc.fetch });
    await inspectionFee.expireOverdueFees({ fetchImpl: sc.fetch });
    const rows = await Notification.find({ audience: "admin", type: "job.inspection_fee" });
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toMatch(/call the customer/);
    expect(rows[0].data).toMatchObject({ job_id: String(job._id), kind: "expired" });
    expect(rows[0].body).toMatch(/Stranded Customer/);
  });

  test("paid but the technician could not be assigned: dispatch is told", async () => {
    const { job, customer, technician } = await dispatchSos();
    const session = (await startPayment(customer, job)).body;
    technician.currentStatus = "Offline";
    await technician.save();
    await feeWebhook(job, session);
    const row = await Notification.findOne({ audience: "admin", type: "job.inspection_fee" });
    expect(row.title).toMatch(/assign a technician/);
    expect(row.data.kind).toBe("paid_unassigned");
  });

  test("the dispatch form can ask whether the fee is on, and the list carries its state", async () => {
    const setting = await request(adminApp).get("/api/jobs/inspection-fee/setting").set(dispatcher());
    expect(setting.status).toBe(200);
    expect(setting.body).toEqual({ enabled: true, amount: 100, pay_minutes: 10 });

    const { job } = await dispatchSos();
    const list = await request(adminApp).get("/api/jobs?limit=10").set(dispatcher());
    expect(list.status).toBe(200);
    const row = (list.body.jobs || []).find((j) => String(j._id) === String(job._id));
    expect(row.inspection_fee).toMatchObject({ status: "due", amount: 100 });

    delete process.env.SOS_INSPECTION_FEE_QAR;
    const off = await request(adminApp).get("/api/jobs/inspection-fee/setting").set(dispatcher());
    expect(off.body.enabled).toBe(false);
  });
});

describe("The fee's own receipt", () => {
  const { Receipt } = require("../../clicks-shared/models");
  const { issueJobReceipt, findJobReceipt } = require("../../clicks-shared/services/receipts");

  const customerGet = (customer, path) =>
    request(techApp).get(path).set(bearer(customerToken(customer._id)));

  test("paying issues one numbered receipt, apart from the job's own", async () => {
    const { job, customer, session } = await paidJob();
    const receipts = await Receipt.find({ fee_job_id: job._id });
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      kind: "inspection_fee",
      total_amount: 100,
      payment_status: "paid",
      payment_method: "card",
      provider_payment_id: session.payment_id,
    });
    expect(receipts[0].job_id).toBeUndefined();
    expect(receipts[0].technician_id).toBeUndefined();
    expect(receipts[0].receipt_number).toMatch(/^REC-\d{4}-000001$/);
    expect(String(receipts[0].customer_id)).toBe(String(customer._id));

    // A webhook delivered twice does not issue a second one.
    await feeWebhook(job, session);
    expect(await Receipt.countDocuments({})).toBe(1);

    // The job has no receipt of its own yet; when it gets one it is separate.
    expect(await findJobReceipt(job._id)).toBeNull();
    await Job.updateOne({ _id: job._id }, { $set: { price: 250, payment_method: "cash" } });
    const own = await issueJobReceipt(await Job.findById(job._id));
    expect(own.total_amount).toBe(250);
    expect(own.receipt_number).toMatch(/^REC-\d{4}-000002$/);
    expect(String((await findJobReceipt(job._id))._id)).toBe(String(own._id));
    expect(await Receipt.countDocuments({})).toBe(2);
  });

  test("the customer can open it; nobody else's customer can", async () => {
    const { job, customer } = await paidJob();
    const info = await customerGet(customer, `/api/jobs/${job._id}/inspection-fee/receipt`);
    expect(info.status).toBe(200);
    expect(info.body.receipt).toMatchObject({
      kind: "inspection_fee",
      total_amount: 100,
      payment_status: "paid",
      pdf_url: `/api/jobs/${job._id}/inspection-fee/receipt/download`,
    });

    const pdf = await customerGet(customer, info.body.receipt.pdf_url);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toMatch(/pdf/);
    expect(pdf.headers["content-disposition"]).toMatch(/sanadcom-inspection-fee-receipt-/);
    const text = pdf.body.toString("latin1");
    expect(text.slice(0, 5)).toBe("%PDF-");
    expect(text).toMatch(/INSPECTION FEE RECEIPT/);
    expect(text).toMatch(/Inspection fee/);
    expect(text).toMatch(/100\.00/);
    expect(text).toMatch(/PAID {2}\| {2}SkipCash/);
    expect(text).toMatch(/Stranded Customer/);

    // By its own id too, as the app opens any receipt.
    const byId = await customerGet(customer, `/api/receipts/${info.body.receipt._id}/download`);
    expect(byId.status).toBe(200);
    expect(byId.body.toString("latin1")).toMatch(/Stranded Customer/);

    const stranger = await seedCustomer();
    expect(
      (await customerGet(stranger, `/api/jobs/${job._id}/inspection-fee/receipt`)).status
    ).toBe(404);
    expect(
      (await customerGet(stranger, `/api/receipts/${info.body.receipt._id}/download`)).status
    ).toBe(403);

    // The app is told there is one, on the job and in the history list.
    const one = await customerGet(customer, `/api/jobs/${job._id}`);
    expect(one.body.job.inspection_fee.receipt).toBe(true);
    const history = await customerGet(customer, "/api/jobs/customer/history");
    expect(history.status).toBe(200);
    const row = (history.body.jobs || history.body.data || []).find(
      (item) => String(item._id) === String(job._id)
    );
    expect(row.inspection_fee).toMatchObject({ status: "paid", receipt: true });
    expect(row.inspection_fee.waived_reason).toBeUndefined();
  });

  test("dispatch and finance can download it; a fee on the bill has none", async () => {
    const { job } = await paidJob();
    const admin = await request(adminApp)
      .get(`/api/receipts/job/${job._id}/inspection-fee/download`)
      .set(dispatcher());
    expect(admin.status).toBe(200);
    expect(admin.body.toString("latin1")).toMatch(/INSPECTION FEE RECEIPT/);

    const onBill = await dispatchSos({ body: { inspection_fee_waive_reason: "No card" } });
    expect(await Receipt.countDocuments({ fee_job_id: onBill.job._id })).toBe(0);
    expect(
      (
        await request(adminApp)
          .get(`/api/receipts/job/${onBill.job._id}/inspection-fee/download`)
          .set(dispatcher())
      ).status
    ).toBe(404);
    expect(
      (
        await customerGet(onBill.customer, `/api/jobs/${onBill.job._id}/inspection-fee/receipt`)
      ).status
    ).toBe(404);
  });

  test("a receipt that was never issued is issued when it is first asked for", async () => {
    const { job, customer } = await paidJob();
    await Receipt.deleteMany({});
    const info = await customerGet(customer, `/api/jobs/${job._id}/inspection-fee/receipt`);
    expect(info.status).toBe(200);
    expect(info.body.receipt.receipt_number).toMatch(/^REC-\d{4}-\d{6}$/);
    expect(await Receipt.countDocuments({ fee_job_id: job._id })).toBe(1);
  });

  test("a refund puts a credit note on the fee's receipt, not on the job", async () => {
    const { job, session } = await paidJob();
    await cancelJob({ jobId: job._id, actor: "admin", reason: "No technician can reach you" });
    const refund = await Refund.findOne({ job_id: job._id });
    adminApp.set("skipcashFetch", sc.fetch);
    const approve = await request(adminApp)
      .post(`/api/payments/refunds/${refund._id}/approve`)
      .set(bearer(adminToken("Super Admin")))
      .send();
    expect(approve.status).toBe(200);
    // SkipCash confirms the refund.
    const confirm = await feeWebhook(job, session, { StatusId: 6 });
    expect(confirm.status).toBe(200);

    const done = await Refund.findById(refund._id);
    expect(done.status).toBe("succeeded");
    expect(done.credit_note_number).toMatch(/^CN-\d{4}-000001$/);
    const after = await Job.findById(job._id);
    expect(after.inspection_fee.status).toBe("refunded");
    // The job's own money is untouched: it was never billed.
    expect(after.refunded_amount || 0).toBe(0);

    const receipt = await Receipt.findOne({ fee_job_id: job._id });
    expect(receipt.payment_status).toBe("refunded");
    expect(receipt.refunded_amount).toBe(100);
    expect(receipt.credit_notes).toHaveLength(1);

    const note = await request(adminApp)
      .get(`/api/payments/refunds/${refund._id}/credit-note`)
      .set(bearer(adminToken("Super Admin")));
    expect(note.status).toBe(200);
    expect(note.body.toString("latin1")).toMatch(/CREDIT NOTE/);
  });

  test("refunded in the SkipCash portal with no case here: the books still follow", async () => {
    const { job, session } = await paidJob();
    const confirm = await feeWebhook(job, session, { StatusId: 6 });
    expect(confirm.status).toBe(200);
    expect(confirm.body.fee_status).toBe("refunded");
    const refund = await Refund.findOne({ job_id: job._id });
    expect(refund).toMatchObject({ kind: "job", status: "succeeded", amount: 100, source: "provider" });
    const receipt = await Receipt.findOne({ fee_job_id: job._id });
    expect(receipt.payment_status).toBe("refunded");
    expect(receipt.credit_notes).toHaveLength(1);
    // Delivered again: nothing is refunded twice.
    await feeWebhook(job, session, { StatusId: 6 });
    expect(await Refund.countDocuments({ job_id: job._id })).toBe(1);
    expect((await Receipt.findOne({ fee_job_id: job._id })).refunded_amount).toBe(100);
  });

  test("a second payment for the same job has no receipt of its own", async () => {
    const { job } = await paidJob();
    await sendWebhook(techApp, {
      PaymentId: "pay-second",
      Amount: "100.00",
      StatusId: 2,
      TransactionId: "tx-second",
      Custom1: String(job._id),
      Custom2: "inspection_fee",
    });
    expect(await Receipt.countDocuments({})).toBe(1);
    const receipt = await Receipt.findOne({ fee_job_id: job._id });
    expect(receipt.provider_payment_id).not.toBe("pay-second");
  });
});

describe("Finance", () => {
  const { seedFinanceUser } = require("../helpers/seed");
  let finance;

  beforeEach(async () => {
    const user = await seedFinanceUser("secure-finance-pass");
    const res = await request(adminApp)
      .post("/api/finance/auth/login")
      .send({ email: user.email, password: "secure-finance-pass" });
    expect(res.status).toBe(200);
    finance = { Authorization: `Bearer ${res.body.accessToken}` };
  });

  const financeGet = (path) => request(adminApp).get(path).set(finance);

  test("the monthly report shows fees taken by card, apart from the jobs", async () => {
    const kept = await paidJob();
    const second = await paidJob();
    // The second is cancelled by Sanad and refunded.
    await cancelJob({ jobId: second.job._id, actor: "admin", reason: "No technician free" });
    const refund = await Refund.findOne({ job_id: second.job._id });
    adminApp.set("skipcashFetch", sc.fetch);
    await request(adminApp)
      .post(`/api/payments/refunds/${refund._id}/approve`)
      .set(bearer(adminToken("Super Admin")))
      .send();
    await feeWebhook(second.job, second.session, { StatusId: 6 });
    // A third is confirmed without the payment: the fee is on that job's bill.
    await dispatchSos({ body: { inspection_fee_waive_reason: "No card" } });

    const report = await financeGet("/api/finance/reports/monthly");
    expect(report.status).toBe(200);
    const fees = report.body.inspection_fees;
    expect(fees).toMatchObject({
      enabled: true,
      payments: 2,
      collected: 200,
      refunded: 100,
      refunds_waiting: 0,
      net: 100,
      on_bill: { count: 1, amount: 100 },
    });
    // No job is completed, so the fees are the month's only income.
    expect(report.body.jobs.revenue).toBe(0);
    expect(report.body.profit_after_running_costs).toBe(100);

    expect(fees.rows).toHaveLength(2);
    const keptRow = fees.rows.find((row) => row.job_id === String(kept.job._id));
    expect(keptRow).toMatchObject({
      amount: 100,
      refunded: 0,
      state: "kept",
      customer: "Stranded Customer",
      reference: `tx-${kept.session.payment_id}`.slice(0, 40),
    });
    expect(keptRow.receipt_number).toMatch(/^REC-/);
    expect(fees.rows.find((row) => row.job_id === String(second.job._id)).state).toBe("refunded");
  });

  test("a refund still waiting for approval is shown as waiting", async () => {
    const { job } = await paidJob();
    await cancelJob({ jobId: job._id, actor: "admin", reason: "No technician free" });
    const fees = (await financeGet("/api/finance/reports/monthly")).body.inspection_fees;
    expect(fees).toMatchObject({ collected: 100, refunded: 0, refunds_waiting: 100, net: 100 });
    expect(fees.rows[0].state).toBe("refund_waiting");
  });

  test("the fee is off: the report is as it always was", async () => {
    delete process.env.SOS_INSPECTION_FEE_QAR;
    const report = await financeGet("/api/finance/reports/monthly");
    expect(report.body.inspection_fees).toMatchObject({ enabled: false, payments: 0, net: 0 });
    expect(report.body.profit_after_running_costs).toBe(0);
  });

  test("the job page says how the fee was settled; the job's revenue leaves it out", async () => {
    const { job, session } = await paidJob();
    await Job.updateOne(
      { _id: job._id },
      {
        $set: {
          job_status: "completed",
          completed_at: new Date(),
          price: 250,
          payment_method: "cash",
          payment_status: "paid",
          paid_amount: 250,
        },
      }
    );
    const page = await financeGet(`/api/finance/jobs/${job._id}`);
    expect(page.status).toBe(200);
    expect(page.body.inspection_fee).toMatchObject({
      status: "paid",
      amount: 100,
      how: "card",
      refunded_amount: 0,
      reference: `tx-${session.payment_id}`.slice(0, 40),
    });
    expect(page.body.inspection_fee.receipt_number).toMatch(/^REC-/);
    expect(page.body.finance.revenue).toBe(250);

    const pdf = await financeGet(`/api/finance/jobs/${job._id}/inspection-fee/receipt`);
    expect(pdf.status).toBe(200);
    expect(pdf.body.toString("latin1")).toMatch(/INSPECTION FEE RECEIPT/);
  });

  test("technician cash: a card fee is never theirs to hand in, a fee on the bill is", async () => {
    const complete = (job) =>
      Job.updateOne(
        { _id: job._id },
        {
          $set: {
            job_status: "completed",
            completed_at: new Date(),
            price: 250,
            payment_method: "cash",
            payment_status: "paid",
          },
        }
      );
    const summary = async (technician) =>
      (
        await financeGet(
          `/api/finance/settlements/technician-summary?technician_id=${technician._id}`
        )
      ).body.unsettled;

    const card = await paidJob();
    await complete(card.job);
    expect((await summary(card.technician)).cash).toEqual({ count: 1, amount: 250 });

    const onBill = await dispatchSos({ body: { inspection_fee_waive_reason: "No card" } });
    await complete(onBill.job);
    expect((await summary(onBill.technician)).cash).toEqual({ count: 1, amount: 350 });

    const page = await financeGet(`/api/finance/jobs/${onBill.job._id}`);
    expect(page.body.inspection_fee).toMatchObject({ status: "waived", how: "bill", amount: 100 });
    expect(page.body.finance.revenue).toBe(350);
  });
});

test("the app is told the fee's state, not who waived it or why", async () => {
  const { job, customer } = await dispatchSos();
  const res = await request(techApp)
    .get(`/api/jobs/${job._id}`)
    .set(bearer(customerToken(customer._id)));
  expect(res.status).toBe(200);
  expect(res.body.job.inspection_fee).toMatchObject({ status: "due", amount: 100 });
  expect(Object.keys(res.body.job.inspection_fee).sort()).toEqual(
    ["amount", "collect_on_site", "due_until", "paid_at", "receipt", "status"].sort()
  );
});
