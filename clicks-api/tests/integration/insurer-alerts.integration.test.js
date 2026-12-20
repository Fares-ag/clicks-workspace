/**
 * Insurance portal alerts (14 Dec 2026).
 *
 *  - one alert per event per case: opened (portal or office), not covered,
 *    on the way, arrived, finished, cancelled, running late; a portal case
 *    converted by dispatch is not announced twice;
 *  - the running-late scan, the catch-up of missed steps and the 08:00 run
 *    (cover ending, contract ending), each safe to run twice;
 *  - each login's choices and the account owner's defaults decide what is
 *    emailed and texted, and what the bell shows;
 *  - an email with mail switched off is done as NO_SENDER (not retried); with
 *    a sender it goes out with the case's link; a text goes to logins with a phone;
 *  - read and unread are per login;
 *  - an alert that cannot be written never breaks the job step;
 *  - no alert names the technician.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const alerts = require("../../clicks-shared/services/insurerAlerts");
const mailer = require("../../clicks-shared/services/mailer");
const { runOutboxEventNow, OUTBOX_TYPES } = require("../../clicks-shared/services/outboxWorker");

const { Job, Lead, InsurerAlert, InsurerUser, OutboxEvent } = models;

const PASSWORD = "insurer-pass-1";
const LAT = 25.2854;
const LNG = 51.531;
const DISPATCHER_ID = "507f1f77bcf86cd799439022";

let adminApp;
let techApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

async function makeInsurer(body = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({
      name: `Alert Insurance ${seq}`,
      visitLimit: 5,
      towLimit: 2,
      responseTargetMinutes: 60,
      contractStart: day(-200),
      contractEnd: day(400),
      ...body,
    });
  expect(res.status).toBe(201);
  return res.body.insurer;
}

async function portalFor(insurer, { role = "owner", name = "Aisha Example", phone = "" } = {}) {
  seq += 1;
  const email = `alerts-${seq}@insurer.test`;
  const made = await request(adminApp)
    .post(`/api/insurers/${insurer.id}/users`)
    .set(admin())
    .send({ name, email, password: PASSWORD, role });
  expect(made.status).toBe(201);
  const user = await InsurerUser.findOne({ email });
  if (phone) await InsurerUser.updateOne({ _id: user._id }, { $set: { phone } });
  const res = await request(adminApp).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { user, auth: bearer(res.body.accessToken) };
}

const car = (plate, extra = {}) => ({
  plate,
  policyNumber: `MP-${plate.replace(/\D/g, "")}`,
  holderName: "Khalid Example",
  holderPhone: "+974 5000 0142",
  make: "Toyota",
  model: "Land Cruiser",
  year: 2023,
  coverStart: day(-30),
  coverEnd: day(335),
  ...extra,
});

async function addCars(auth, rows) {
  const res = await request(adminApp).post("/api/insurer/cars/import").set(auth).send({ rows });
  expect(res.status).toBe(200);
}

async function openCase(auth, plate, body = {}) {
  const found = await request(adminApp).get("/api/insurer/cover").set(auth).query({ q: plate });
  expect(found.body.found).toBe(true);
  return request(adminApp)
    .post("/api/insurer/cases")
    .set(auth)
    .send({
      vehicle_id: found.body.vehicle.id,
      jobType: "Battery Replacement",
      driverName: "Khalid Example",
      driverPhone: "5000 0142",
      place: "Al Waab Street, near gate 3",
      lat: LAT,
      lng: LNG,
      ...body,
    });
}

async function convert(leadId, body = {}) {
  return request(adminApp)
    .post(`/api/leads/${leadId}/convert`)
    .set(dispatcher())
    .send({
      location: `${LAT}, ${LNG}`,
      dateTime: new Date().toISOString(),
      jobType: "Battery Replacement",
      price: 0,
      issue: "Battery is flat",
      ...body,
    });
}

async function dispatchJob(body = {}) {
  const source = await seedSource("Phone");
  const res = await request(adminApp)
    .post("/api/jobs")
    .set(dispatcher())
    .send({
      clientName: "Walk-in Caller",
      clientMobileNumber: "+97450000777",
      issue: "Car will not start",
      location: `${LAT}, ${LNG}`,
      dateTime: new Date().toISOString(),
      jobType: "Battery Replacement",
      price: 150,
      source: String(source._id),
      ...body,
    });
  return res;
}

/** An insurer with an owner, a covered car and an office-made case for it. */
async function caseFromOffice(plate = "31 4827", { insurerBody, owner } = {}) {
  const insurer = await makeInsurer(insurerBody);
  const portal = await portalFor(insurer, owner);
  await addCars(portal.auth, [car(plate)]);
  const made = await dispatchJob({ licensePlate: plate });
  expect(made.status).toBe(201);
  const job = await Job.findOne({ "insurer.insurer_id": insurer.id }).sort({ createdAt: -1 });
  expect(job.insurer.covered).toBe(true);
  return { insurer, portal, job };
}

const alertsOf = (insurer, event) =>
  InsurerAlert.find({ insurer_id: insurer.id, ...(event ? { event } : {}) }).sort({ createdAt: 1 }).lean();

const outboxFor = (alert, type) => OutboxEvent.find({ type, "payload.alert_id": String(alert._id) }).lean();

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await seedAdmin();
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  mailer.__setTransport(null);
  alerts.useSmsSender(null);
  delete process.env.INSURANCE_PORTAL_URL;
});

describe("An alert for each step, once", () => {
  test("a portal case: opened by the login, not repeated when dispatch converts it", async () => {
    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827")]);

    const opened = await openCase(auth, "31 4827");
    expect(opened.status).toBe(201);
    const [alert] = await alertsOf(insurer, "case_opened");
    expect(alert.caseNumber).toBe(opened.body.case.caseNumber);
    expect(alert.title).toBe(`New case ${alert.caseNumber}`);
    expect(alert.body).toBe("Battery Replacement for plate 31 4827. Opened by Aisha Example.");
    expect(alert.link).toBe(`/cases/${opened.body.case.id}`);
    expect(await alertsOf(insurer, "not_covered")).toHaveLength(0);
    // The owner gets it by email (default), not by text.
    expect(await outboxFor(alert, OUTBOX_TYPES.INSURER_ALERT_EMAIL)).toHaveLength(1);
    expect(await outboxFor(alert, OUTBOX_TYPES.INSURER_ALERT_SMS)).toHaveLength(0);

    const technician = await seedTechnician();
    const made = await convert(opened.body.case.id, { assignedTechnician: String(technician._id) });
    expect(made.status).toBe(201);
    expect(await alertsOf(insurer, "case_opened")).toHaveLength(1);
  });

  test("a visit outside the cover: opened and not covered", async () => {
    const insurer = await makeInsurer({ coveredServices: ["Towing"] });
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("7 20561")]);
    const opened = await openCase(auth, "7 20561", { send_uncovered: true });
    expect(opened.status).toBe(201);
    const [notCovered] = await alertsOf(insurer, "not_covered");
    expect(notCovered.body).toBe("This visit for plate 7 20561 is not covered. Reason: This service is not part of the cover.");
    expect(await alertsOf(insurer, "case_opened")).toHaveLength(1);
  });

  test("a case Sanad's office makes for a covered plate", async () => {
    const { insurer } = await caseFromOffice();
    const [alert] = await alertsOf(insurer, "case_opened");
    expect(alert.body).toMatch(/Opened by Sanad's office\.$/);
  });

  test("on the way and arrived from the technician's app, finished, never twice, never the technician's name", async () => {
    const { insurer, job } = await caseFromOffice();
    const technician = await seedTechnician({
      firstName: "Rashid",
      lastName: "Example",
      currentLocation: { type: "Point", coordinates: [LNG + 0.05, LAT] },
      lastLocationAt: new Date(),
    });
    await Job.updateOne({ _id: job._id }, { $set: { assignedTechnician: technician._id, job_status: "accepted", accepted_at: new Date() } });
    const as = bearer(technicianToken(technician._id));

    const way = await request(techApp).patch(`/api/jobs/${job._id}/status`).set(as).send({ job_status: "en_route" });
    expect(way.status).toBe(200);
    const [onTheWay] = await alertsOf(insurer, "on_the_way");
    expect(onTheWay.title).toBe(`Technician on the way: ${job.insurer.caseNumber}`);
    expect(onTheWay.body).toMatch(/^The technician is driving to plate 31 4827\. Expected in about \d+ minutes?\.$/);

    const arrive = await request(techApp).post(`/api/jobs/${job._id}/arrive`).set(as).send({ latitude: LAT, longitude: LNG });
    expect(arrive.status).toBe(200);
    expect(await alertsOf(insurer, "arrived")).toHaveLength(1);

    // The same step again writes nothing.
    expect(await alerts.notifyInsurerCase(await Job.findById(job._id), "arrived")).toBeNull();
    expect(await alertsOf(insurer, "arrived")).toHaveLength(1);

    await Job.updateOne({ _id: job._id }, { $set: { job_status: "in_progress", started_at: new Date() } });
    const { completeJob } = require("../../clicks-shared/services/completeJob");
    await completeJob({ jobId: job._id, fromStatuses: ["in_progress"], completedBy: "admin", notify: false });
    const [finished] = await alertsOf(insurer, "finished");
    expect(finished.body).toBe("The work on plate 31 4827 is done. Open the case for the report.");

    const everything = JSON.stringify(await alertsOf(insurer));
    expect(everything).not.toMatch(/Rashid|Example Rashid/);
    expect(everything).not.toContain(technician.phone);
  });

  test("a cancelled case", async () => {
    const { insurer, job } = await caseFromOffice();
    const { cancelJob } = require("../../clicks-shared/services/cancelJob");
    await cancelJob({ jobId: job._id, actor: "admin", reason: "Driver found help" });
    const [cancelled] = await alertsOf(insurer, "cancelled");
    expect(cancelled.title).toBe(`Case cancelled: ${job.insurer.caseNumber}`);
    expect(cancelled.body).toBe("Plate 31 4827: Sanad cancelled it.");
  });

  test("an ordinary job (no insurer) writes nothing, and a broken alert write never breaks the job", async () => {
    const plain = await dispatchJob({ licensePlate: "99 9999" });
    expect(plain.status).toBe(201);
    expect(await InsurerAlert.countDocuments()).toBe(0);

    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("44 1234")]);
    const spy = jest.spyOn(InsurerAlert, "create").mockRejectedValueOnce(new Error("database is down"));
    try {
      const made = await dispatchJob({ licensePlate: "44 1234" });
      expect(made.status).toBe(201);
    } finally {
      spy.mockRestore();
    }
    expect(await alertsOf(insurer)).toHaveLength(0);
  });
});

describe("Timers", () => {
  test("running late: once per case, only past the target, a waiting portal case too", async () => {
    const { insurer, portal, job } = await caseFromOffice("31 4827", { owner: { phone: "+974 5000 0199" } });
    const staff = await portalFor(insurer, { role: "staff", name: "Omar Example" }); // no phone
    await addCars(portal.auth, [car("7 20561"), car("8 30000")]);

    const ago = (m) => new Date(Date.now() - m * 60000);
    await Job.updateOne({ _id: job._id }, { $set: { "insurer.requested_at": ago(75) } });
    // On time: asked 10 minutes ago.
    const onTime = await dispatchJob({ licensePlate: "8 30000" });
    expect(onTime.status).toBe(201);
    // A portal case still waiting for dispatch, asked 90 minutes ago.
    const waiting = await openCase(portal.auth, "7 20561");
    const lead = await Lead.findById(waiting.body.case.id);
    await Lead.collection.updateOne({ _id: lead._id }, { $set: { createdAt: ago(90) } });

    expect(await alerts.scanRunningLate()).toBe(2);
    expect(await alerts.scanRunningLate()).toBe(0);
    const late = await alertsOf(insurer, "running_late");
    expect(late.map((a) => a.caseNumber).sort()).toEqual([job.insurer.caseNumber, waiting.body.case.caseNumber].sort());
    expect(late.find((a) => a.caseNumber === job.insurer.caseNumber).body).toMatch(
      /^No arrival yet for plate 31 4827, 7[5-6] min after the request \(target 60 min\)\./
    );

    // Texted to the login with a phone only; emailed to both.
    const sms = await outboxFor(late[0], OUTBOX_TYPES.INSURER_ALERT_SMS);
    expect(sms).toHaveLength(1);
    expect(sms[0].payload.user_id).toBe(String(portal.user._id));
    expect(await outboxFor(late[0], OUTBOX_TYPES.INSURER_ALERT_EMAIL)).toHaveLength(2);
    expect(staff.user).toBeTruthy();

    // An arrived case is never late.
    await Job.updateOne(
      { "insurer.plate": "8 30000" },
      { $set: { "insurer.requested_at": ago(80), arrived_at: ago(5), job_status: "arrived" } }
    );
    expect(await alerts.scanRunningLate()).toBe(0);
  });

  test("the catch-up sweep writes a step no path announced", async () => {
    const { insurer, job } = await caseFromOffice();
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "en_route", en_route_at: new Date() } });
    expect(await alerts.scanMissedSteps()).toBe(1);
    expect(await alerts.scanMissedSteps()).toBe(0);
    expect(await alertsOf(insurer, "on_the_way")).toHaveLength(1);
  });

  test("the morning run: cars whose cover ends within 30 days, and the contract's end", async () => {
    const insurer = await makeInsurer({ contractEnd: day(20) });
    const { auth } = await portalFor(insurer);
    await addCars(auth, [
      car("11 1111", { coverEnd: day(10) }),
      car("22 2222", { coverEnd: day(25) }),
      car("33 3333", { coverEnd: day(60) }),
    ]);

    expect(await alerts.runMorning()).toBe(2);
    expect(await alerts.runMorning()).toBe(0);
    const [ending] = await alertsOf(insurer, "cover_ending");
    expect(ending.title).toBe("2 cars' cover ends within 30 days");
    expect(ending.body).toMatch(/^11 1111 \(\d+ \w+\), 22 2222 \(\d+ \w+\)\. Renew them/);
    expect(ending.link).toBe("/cars");
    const [contract] = await alertsOf(insurer, "contract_ending");
    expect(contract.body).toMatch(/^(19|20|21) days left\./);

    // Two weeks on: a new day's list, and the 7-day contract reminder.
    const later = new Date(Date.now() + 14 * 86400000);
    expect(await alerts.runMorning({ now: later })).toBe(2);
    expect(await alertsOf(insurer, "contract_ending")).toHaveLength(2);
    expect(alerts.qatarClock(new Date("2026-12-14T05:00:00Z"))).toEqual({ day: "2026-12-14", hour: 8 });
    expect(alerts.qatarClock(new Date("2026-12-14T22:30:00Z"))).toEqual({ day: "2026-12-15", hour: 1 });
  });
});

describe("Choices", () => {
  test("defaults, a login's own choices, the owner's account defaults", async () => {
    const insurer = await makeInsurer();
    const owner = await portalFor(insurer);
    const staff = await portalFor(insurer, { role: "staff", name: "Omar Example" });
    await addCars(owner.auth, [car("31 4827"), car("7 20561")]);

    const first = await request(adminApp).get("/api/insurer/alerts/settings").set(staff.auth);
    expect(first.status).toBe(200);
    expect(first.body.custom).toBe(false);
    expect(first.body.can_edit_defaults).toBe(false);
    expect(first.body.prefs.case_opened).toEqual({ portal: true, email: true, text: false });
    expect(first.body.prefs.on_the_way).toEqual({ portal: true, email: false, text: false });
    expect(first.body.prefs.running_late).toEqual({ portal: true, email: true, text: true });

    // Staff: no email when a case opens, and no "on the way" in the bell.
    const prefs = { ...first.body.prefs, case_opened: { portal: true, email: false, text: false }, on_the_way: { portal: false, email: false, text: false } };
    const saved = await request(adminApp).put("/api/insurer/alerts/settings").set(staff.auth).send({ prefs });
    expect(saved.status).toBe(200);
    expect(saved.body.custom).toBe(true);
    expect(saved.body.prefs.case_opened.email).toBe(false);

    const opened = await openCase(owner.auth, "31 4827");
    const [alert] = await alertsOf(insurer, "case_opened");
    const emails = await outboxFor(alert, OUTBOX_TYPES.INSURER_ALERT_EMAIL);
    expect(emails.map((e) => e.payload.user_id)).toEqual([String(owner.user._id)]);

    // The bell follows the portal choice.
    const job = await Job.create({
      clientName: "Khalid Example",
      clientMobileNumber: "+97450000142",
      issue: "Flat",
      location: `${LAT}, ${LNG}`,
      jobType: "Battery Replacement",
      job_status: "en_route",
      dateTime: new Date(),
      source: (await seedSource("Phone"))._id,
      insurer: { insurer_id: insurer.id, caseNumber: "SAN-TEST-1", plate: "7 20561", covered: true },
    });
    await alerts.notifyInsurerCase(job, "on_the_way");
    const ownerList = await request(adminApp).get("/api/insurer/alerts").set(owner.auth);
    const staffList = await request(adminApp).get("/api/insurer/alerts").set(staff.auth);
    expect(ownerList.body.alerts.map((a) => a.event)).toContain("on_the_way");
    expect(staffList.body.alerts.map((a) => a.event)).not.toContain("on_the_way");
    expect(opened.status).toBe(201);

    // Account defaults: owner only; logins without their own choices follow them.
    expect((await request(adminApp).get("/api/insurer/alerts/account-defaults").set(staff.auth)).status).toBe(403);
    expect((await request(adminApp).put("/api/insurer/alerts/account-defaults").set(staff.auth).send({ defaults: {} })).status).toBe(403);
    const defs = await request(adminApp)
      .put("/api/insurer/alerts/account-defaults")
      .set(owner.auth)
      .send({ defaults: { finished: { email: false, text: true } } });
    expect(defs.status).toBe(200);
    expect(defs.body.defaults.finished).toEqual({ portal: true, email: false, text: true });
    expect(defs.body.defaults.case_opened).toEqual({ portal: true, email: true, text: false });
    const ownerNow = await request(adminApp).get("/api/insurer/alerts/settings").set(owner.auth);
    expect(ownerNow.body.can_edit_defaults).toBe(true);
    expect(ownerNow.body.prefs.finished).toEqual({ portal: true, email: false, text: true });

    // Back to the account's defaults.
    const reset = await request(adminApp).put("/api/insurer/alerts/settings").set(staff.auth).send({ reset: true });
    expect(reset.body.custom).toBe(false);
    expect(reset.body.prefs.finished).toEqual({ portal: true, email: false, text: true });
    expect((await request(adminApp).put("/api/insurer/alerts/settings").set(staff.auth).send({})).status).toBe(400);
  });
});

describe("Sending", () => {
  test("email: mail switched off is done as NO_SENDER; with a sender it carries the case's link", async () => {
    const { insurer, portal, job } = await caseFromOffice();
    const [alert] = await alertsOf(insurer, "case_opened");
    const [email] = await outboxFor(alert, OUTBOX_TYPES.INSURER_ALERT_EMAIL);

    expect(mailer.isMailConfigured()).toBe(false);
    expect(await runOutboxEventNow(email._id)).toBe(true);
    const off = await OutboxEvent.findById(email._id).lean();
    expect(off).toMatchObject({ status: "sent", outcome: "NO_SENDER", attempts: 0 });
    const afterOff = await InsurerAlert.findById(alert._id).lean();
    expect(afterOff.deliveries.find((d) => d.channel === "email")).toMatchObject({ status: "skipped", reason: "NO_SENDER" });

    // With a sender: the "finished" email goes out.
    const sent = [];
    mailer.__setTransport(async (message) => {
      sent.push(message);
      return { sent: true, id: "mail-1" };
    });
    process.env.INSURANCE_PORTAL_URL = "https://portal.example.test/";
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date() } });
    const finished = await alerts.notifyInsurerCase(await Job.findById(job._id), "finished");
    const [finishedEmail] = await outboxFor(finished, OUTBOX_TYPES.INSURER_ALERT_EMAIL);
    expect(await runOutboxEventNow(finishedEmail._id)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual([portal.user.email]);
    expect(sent[0].subject).toBe(`Sanad RSA: Case finished: ${job.insurer.caseNumber}`);
    expect(sent[0].text).toContain(`Open the case: https://portal.example.test/cases/${job._id}`);
    expect(sent[0].text).toContain("https://portal.example.test/alerts/settings");
    expect(sent[0].html).toContain(`https://portal.example.test/cases/${job._id}`);
    expect((await OutboxEvent.findById(finishedEmail._id).lean()).outcome).toBe("SENT");

    // A refused send is retried by the outbox, not dropped.
    mailer.__setTransport(async () => ({ sent: false, reason: "HTTP_500" }));
    const cancelled = await alerts.notifyInsurerCase(await Job.findById(job._id), "cancelled", { by: "customer" });
    const [cancelEmail] = await outboxFor(cancelled, OUTBOX_TYPES.INSURER_ALERT_EMAIL);
    expect(await runOutboxEventNow(cancelEmail._id)).toBe(false);
    expect(await OutboxEvent.findById(cancelEmail._id).lean()).toMatchObject({ status: "pending", attempts: 1 });
  });

  test("text: a short message to the login's phone", async () => {
    const { insurer, portal, job } = await caseFromOffice("31 4827", { owner: { phone: "+974 5000 0199" } });
    await Job.updateOne({ _id: job._id }, { $set: { "insurer.requested_at": new Date(Date.now() - 70 * 60000) } });
    await alerts.scanRunningLate();
    const [late] = await alertsOf(insurer, "running_late");
    const [sms] = await outboxFor(late, OUTBOX_TYPES.INSURER_ALERT_SMS);

    const texts = [];
    alerts.useSmsSender(async (to, message) => texts.push({ to, message }));
    expect(await runOutboxEventNow(sms._id)).toBe(true);
    expect(texts).toEqual([
      {
        to: "+974 5000 0199",
        message: expect.stringMatching(/^Sanad RSA: Running late: SAN-\S+\. No arrival yet for plate 31 4827, 70 min after the request/),
      },
    ]);
    expect(texts[0].message.length).toBeLessThanOrEqual(300);
    expect((await OutboxEvent.findById(sms._id).lean()).outcome).toBe("SENT");
    expect((await InsurerAlert.findById(late._id).lean()).deliveries.find((d) => d.channel === "text").status).toBe("sent");
    expect(portal.user).toBeTruthy();
  });
});

describe("The bell", () => {
  test("list, unread count, mark one and all as read, per login", async () => {
    const { insurer, portal, job } = await caseFromOffice();
    const other = await portalFor(insurer, { role: "viewer", name: "Mona Example" });
    for (const event of ["on_the_way", "arrived"]) await alerts.notifyInsurerCase(job, event);

    const list = await request(adminApp).get("/api/insurer/alerts").set(portal.auth);
    expect(list.status).toBe(200);
    expect(list.body.unread).toBe(3);
    expect(list.body.alerts.map((a) => a.event)).toEqual(["arrived", "on_the_way", "case_opened"]);
    expect(list.body.alerts[0]).toMatchObject({ read: false, caseNumber: job.insurer.caseNumber, case_id: String(job._id) });

    const paged = await request(adminApp).get("/api/insurer/alerts").set(portal.auth).query({ limit: 1, page: 2 });
    expect(paged.body).toMatchObject({ page: 2, pages: 3, total: 3 });
    expect(paged.body.alerts[0].event).toBe("on_the_way");

    const one = await request(adminApp).post("/api/insurer/alerts/read").set(portal.auth).send({ ids: [list.body.alerts[0].id] });
    expect(one.body).toMatchObject({ marked: 1, unread: 2 });
    const unreadOnly = await request(adminApp).get("/api/insurer/alerts").set(portal.auth).query({ unread: "1" });
    expect(unreadOnly.body.alerts).toHaveLength(2);

    const all = await request(adminApp).post("/api/insurer/alerts/read").set(portal.auth).send({ all: true });
    expect(all.body.unread).toBe(0);
    // Another login's unread are its own.
    expect((await request(adminApp).get("/api/insurer/alerts").set(other.auth)).body.unread).toBe(3);
    expect((await request(adminApp).post("/api/insurer/alerts/read").set(other.auth).send({})).status).toBe(400);

    // Another insurer sees none of them.
    const stranger = await portalFor(await makeInsurer(), { name: "Sara Example" });
    expect((await request(adminApp).get("/api/insurer/alerts").set(stranger.auth)).body.total).toBe(0);
  });
});
