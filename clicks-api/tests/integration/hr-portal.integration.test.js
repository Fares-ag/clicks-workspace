/**
 * The HR portal (13 Dec 2026):
 *  - sign-in with the mandatory two-step set-up, and who may sign in;
 *  - one country never sees another's staff; head office reads every country
 *    and changes nothing;
 *  - an HR officer never sees pay, bank details or payroll;
 *  - staff files come in from the apps; a technician's licence date is the
 *    one on their account, read and written back;
 *  - scans are only served to a signed-in HR person, and each view is logged;
 *  - leave: two approval steps, no overlaps, the sick-pay split;
 *  - payroll: part months, unpaid leave, commission from audited jobs paid
 *    once, the deduction limits, the lock, finance approval, the bank file;
 *  - letters need the company details and keep what was printed;
 *  - the technician go-online rule is off until HR switches it on.
 * Every person and number here is made up.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedFinanceUser, seedTechnician, seedCompletedJob } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const twoStep = require("../../clicks-admin-api/src/utils/twoStep");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const financeSession = require("../../clicks-admin-api/src/services/financeSession");
const gate = require("../../clicks-shared/services/hrOnlineGate");
const { runInCountryScope } = require("../../clicks-shared/utils/countryContext");

const {
  HrUser,
  HrEmployee,
  HrDocument,
  HrFile,
  HrAuditLog,
  HrPayItem,
  HrSettings,
  Technician,
  Job,
  Country,
} = models;

const PASSWORD = "hr-portal-pass-1";
const DAY_MS = 24 * 3600 * 1000;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

let app;
let seq = 0;

const qatarDay = (at = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const TODAY = qatarDay();
const MONTH = TODAY.slice(0, 7);
const [YEAR, MON] = MONTH.split("-").map(Number);
const DAYS_IN_MONTH = new Date(Date.UTC(YEAR, MON, 0)).getUTCDate();
const dayN = (n) => `${MONTH}-${String(n).padStart(2, "0")}`;
const shiftMonth = (by) => new Date(Date.UTC(YEAR, MON - 1 + by, 1, 12)).toISOString().slice(0, 7);
const NEXT_MONTH = shiftMonth(1);
/** Noon in Qatar on a day of this month. */
const instant = (n) => new Date(`${dayN(n)}T09:00:00.000Z`);

beforeAll(async () => {
  await connectTestDb();
  process.env.HR_TWO_STEP = "optional";
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  gate.clearCache();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await registry.seedStagingMarkets();
  await Country.updateOne({ code: "EG" }, { $set: { active: true } });
  registry.clearCountryCache();
});

async function hrUser(role = "manager", countryCode = "QA") {
  seq += 1;
  return HrUser.create({
    name: `${role} ${seq}`,
    email: `hr-${role}-${seq}@test.local`,
    password: bcrypt.hashSync(PASSWORD, 4),
    role,
    countryCode,
  });
}

const as = (user, country) => ({
  Authorization: `Bearer ${hrAuth.tokenFor(user)}`,
  ...(country ? { "x-hr-country": country } : {}),
});

async function technician(overrides = {}) {
  seq += 1;
  return seedTechnician({ email: `tech-${seq}@test.local`, phone: `+9745550${String(1000 + seq)}`, ...overrides });
}

/** A staff file with a start date and, when given, a monthly basic salary. */
async function employee(manager, { name = "Sample Person", start = "2023-01-01", basic = null, allowances = [], body = {} } = {}) {
  const made = await request(app).post("/api/hr/staff").set(as(manager)).send({ name, start_date: start, ...body });
  expect(made.status).toBe(201);
  const id = made.body.staff.id;
  if (basic !== null) {
    const pay = await request(app)
      .post(`/api/hr/staff/${id}/pay`)
      .set(as(manager))
      .send({ effective_from: start, basic, allowances });
    expect(pay.status).toBe(201);
  }
  return id;
}

async function auditedJob(tech, { profit, completedOn }) {
  const job = await seedCompletedJob({ technician: tech });
  await Job.updateOne(
    { _id: job._id },
    {
      $set: {
        completed_at: completedOn,
        finance_status: "audited",
        finance_audited_at: new Date(),
        finance_revenue: profit + 50,
        finance_net_profit: profit,
        payment_status: "paid",
      },
    }
  );
  return job;
}

const slipOf = (detail, id) => detail.people.find((p) => p.employee_id === id);

// ------------------------------------------------------------------ sign-in

describe("HR sign-in", () => {
  test("the first sign-in sets up two-step; after that every sign-in needs a code", async () => {
    process.env.HR_TWO_STEP = "";
    try {
      const user = await hrUser("manager");
      const first = await request(app).post("/api/hr/auth/login").send({ email: user.email, password: PASSWORD });
      expect(first.status).toBe(200);
      expect(first.body.step).toBe("two_step_setup");
      expect(first.body.token).toBeUndefined();
      expect(first.body.key).toMatch(/^[A-Z2-7]{32}$/);

      const wrong = await request(app)
        .post("/api/hr/auth/two-step/confirm")
        .send({ setup_token: first.body.setup_token, code: "000000" });
      expect(wrong.status).toBe(401);

      const code = twoStep.codeFor(first.body.key, twoStep.counterAt());
      const confirmed = await request(app)
        .post("/api/hr/auth/two-step/confirm")
        .send({ setup_token: first.body.setup_token, code });
      expect(confirmed.status).toBe(200);
      expect(confirmed.body.user.role).toBe("manager");
      const me = await request(app).get("/api/hr/me").set({ Authorization: `Bearer ${confirmed.body.token}` });
      expect(me.status).toBe(200);
      expect(me.body.user.two_step).toBe(true);

      // A set-up token is not a sign-in.
      const sneaky = await request(app).get("/api/hr/me").set({ Authorization: `Bearer ${first.body.setup_token}` });
      expect(sneaky.status).toBe(403);

      const again = await request(app).post("/api/hr/auth/login").send({ email: user.email, password: PASSWORD });
      expect(again.body).toEqual({ step: "two_step" });
      // The code just used cannot be used a second time.
      const reused = await request(app).post("/api/hr/auth/login").send({ email: user.email, password: PASSWORD, code });
      expect(reused.status).toBe(401);
    } finally {
      process.env.HR_TWO_STEP = "optional";
    }
  });

  test("a wrong password, a switched-off login and another portal's token are refused", async () => {
    const user = await hrUser("officer");
    const bad = await request(app).post("/api/hr/auth/login").send({ email: user.email, password: "not-the-password" });
    expect(bad.status).toBe(401);

    const finance = await seedFinanceUser("finance-pass-123", { role: "admin" });
    const withFinance = await request(app)
      .get("/api/hr/staff")
      .set({ Authorization: `Bearer ${financeSession.accessTokenFor(finance)}` });
    expect(withFinance.status).toBe(403);
    expect((await request(app).get("/api/hr/staff")).status).toBe(401);

    await HrUser.updateOne({ _id: user._id }, { $set: { isActive: false } });
    expect((await request(app).get("/api/hr/staff").set(as(user))).status).toBe(403);
  });

  test("a manager adds an officer login; an officer cannot add logins; a password reset ends old sign-ins", async () => {
    const manager = await hrUser("manager");
    const made = await request(app)
      .post("/api/hr/users")
      .set(as(manager))
      .send({ name: "New Officer", email: "new.officer@test.local", role: "officer", password: "a-long-password-1" });
    expect(made.status).toBe(201);
    const officer = await HrUser.findOne({ email: "new.officer@test.local" });
    expect(officer.countryCode).toBe("QA");
    expect((await request(app).get("/api/hr/users").set(as(officer))).status).toBe(403);
    // A country's manager cannot hand out head office access.
    const ho = await request(app)
      .post("/api/hr/users")
      .set(as(manager))
      .send({ name: "HO", email: "ho@test.local", role: "head_office", password: "a-long-password-1" });
    expect(ho.status).toBe(400);

    const oldHeaders = as(officer);
    const reset = await request(app).patch(`/api/hr/users/${officer._id}`).set(as(manager)).send({ password: "another-long-pass-2" });
    expect(reset.status).toBe(200);
    expect((await request(app).get("/api/hr/home").set(oldHeaders)).status).toBe(401);
  });
});

// ---------------------------------------------------------------- countries

describe("countries and roles", () => {
  test("a country's HR sees only its own staff; head office reads every country and changes nothing", async () => {
    const qatar = await hrUser("manager", "QA");
    const egypt = await hrUser("manager", "EG");
    const headOffice = await hrUser("head_office", "QA");
    const inQatar = await employee(qatar, { name: "Qatar Person", basic: 3000 });
    const inEgypt = await request(app).post("/api/hr/staff").set(as(egypt)).send({ name: "Egypt Person" });
    expect(inEgypt.status).toBe(201);
    expect(inEgypt.body.staff.staff_no).toMatch(/^EG-/);

    const qatarList = await request(app).get("/api/hr/staff").set(as(qatar));
    expect(qatarList.body.staff.map((s) => s.name)).toEqual(["Qatar Person"]);
    const egyptList = await request(app).get("/api/hr/staff").set(as(egypt));
    expect(egyptList.body.staff.map((s) => s.name)).toEqual(["Egypt Person"]);
    expect((await request(app).get(`/api/hr/staff/${inQatar}`).set(as(egypt))).status).toBe(404);
    expect((await request(app).get(`/api/hr/staff/${inQatar}/pay`).set(as(egypt))).status).toBe(404);
    // A country's manager cannot borrow the head office header: a country
    // that is not on the login's list is refused.
    const borrowed = await request(app).get("/api/hr/staff").set(as(egypt, "QA"));
    expect([borrowed.status, borrowed.body.code]).toEqual([403, "COUNTRY_NOT_ALLOWED"]);

    const hoEgypt = await request(app).get("/api/hr/staff").set(as(headOffice, "EG"));
    expect(hoEgypt.body.staff.map((s) => s.name)).toEqual(["Egypt Person"]);
    expect((await request(app).get(`/api/hr/staff/${inQatar}/pay`).set(as(headOffice, "QA"))).status).toBe(200);
    const hoWrite = await request(app).post("/api/hr/staff").set(as(headOffice, "EG")).send({ name: "Nobody" });
    expect(hoWrite.status).toBe(403);
    const hoPay = await request(app)
      .post(`/api/hr/staff/${inQatar}/pay`)
      .set(as(headOffice))
      .send({ effective_from: TODAY, basic: 9999 });
    expect(hoPay.status).toBe(403);
  });

  test("an HR officer works on staff files but never sees pay, bank details, payroll or pay letters", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const id = await employee(manager, { name: "Paid Person", basic: 4000 });
    await request(app).put(`/api/hr/staff/${id}/bank`).set(as(manager)).send({ name: "Sample Bank", iban: "QA58DOHB00001234567890ABCDEFG" });

    const file = await request(app).get(`/api/hr/staff/${id}`).set(as(officer));
    expect(file.status).toBe(200);
    expect(file.body.can_see_pay).toBe(false);
    expect(JSON.stringify(file.body)).not.toMatch(/4000|DOHB|iban/i);
    expect((await request(app).patch(`/api/hr/staff/${id}`).set(as(officer)).send({ team: "Roadside" })).status).toBe(200);

    for (const [method, url, body] of [
      ["get", `/api/hr/staff/${id}/pay`],
      ["post", `/api/hr/staff/${id}/pay`, { effective_from: TODAY, basic: 1 }],
      ["put", `/api/hr/staff/${id}/bank`, { name: "x", iban: "" }],
      ["get", "/api/hr/payroll"],
      ["post", "/api/hr/payroll/runs", { month: MONTH }],
      ["get", `/api/hr/payroll/items?month=${MONTH}`],
      ["post", `/api/hr/staff/${id}/letters`, { type: "salary_certificate" }],
      ["get", "/api/hr/audit"],
      ["put", "/api/hr/settings", { signatory: { name: "x", title: "y" } }],
    ]) {
      const res = await request(app)[method](url).set(as(officer)).send(body);
      expect([url, res.status]).toEqual([url, 403]);
    }
    const home = await request(app).get("/api/hr/home").set(as(officer));
    expect(home.body.payroll).toBeNull();
    const settings = await request(app).get("/api/hr/settings").set(as(officer));
    expect(settings.body.settings.payroll).toBeUndefined();

    // The manager's look at the pay is in the audit log; the officer's file view is not a pay view.
    await request(app).get(`/api/hr/staff/${id}/pay`).set(as(manager));
    const views = await HrAuditLog.find({ action: "pay.viewed" }).lean();
    expect(views).toHaveLength(1);
    expect(views[0].actor.name).toBe(manager.name);
  });
});

// -------------------------------------------------------------- staff files

describe("staff files and documents", () => {
  test("people in the apps get a staff file once; a technician's licence date is the one on their account", async () => {
    const manager = await hrUser("manager");
    const expiry = new Date(Date.now() + 12 * DAY_MS);
    const tech = await technician({ firstName: "Rahul", lastName: "Sample", drivingLicenseExpiration: expiry });
    await technician({ firstName: "Waiting", lastName: "Applicant", applicationStatus: "Pending" });
    await seedFinanceUser("finance-pass-123", { role: "operator" });

    const before = await request(app).get("/api/hr/staff").set(as(manager));
    expect(before.body.not_in_hr).toBe(2);
    const brought = await request(app).post("/api/hr/staff/bring-in").set(as(manager));
    expect(brought.body.opened).toBe(2);
    expect((await request(app).post("/api/hr/staff/bring-in").set(as(manager))).body.opened).toBe(0);

    const list = await request(app).get("/api/hr/staff").set(as(manager));
    expect(list.body.counts).toEqual({ all: 2, technicians: 1, office: 1 });
    const rahul = list.body.staff.find((s) => s.name === "Rahul Sample");
    expect(rahul.app).toBe("Technician app");
    expect(rahul.docs.tone).toBe("amber");

    // The sign-up waiting for approval is an applicant, not a staff file.
    const hiring = await request(app).get("/api/hr/hiring").set(as(manager));
    expect(hiring.body.applicants.map((a) => [a.name, a.source, a.stage])).toEqual([["Waiting Applicant", "technician_app", "applied"]]);

    const file = await request(app).get(`/api/hr/staff/${rahul.id}`).set(as(manager));
    const licence = file.body.documents.find((d) => d.type === "driving_licence");
    expect(licence).toMatchObject({ from_app: true, state: "due", days_left: 12 });

    // HR types the renewed date: the technician's account gets it too.
    const renewed = await request(app)
      .post(`/api/hr/staff/${rahul.id}/documents`)
      .set(as(manager))
      .field("type", "driving_licence")
      .field("number", "DL-0000")
      .field("expires", "2031-12-25");
    expect(renewed.status).toBe(201);
    expect(renewed.body.documents.find((d) => d.type === "driving_licence")).toMatchObject({ expires: "2031-12-25", state: "ok" });
    const saved = await Technician.findById(tech._id).select("drivingLicenseExpiration").lean();
    expect(saved.drivingLicenseExpiration.toISOString().slice(0, 10)).toBe("2031-12-25");
  });

  test("a scan is only served to a signed-in HR person of that country, and each view is logged", async () => {
    const manager = await hrUser("manager");
    const egypt = await hrUser("manager", "EG");
    const id = await employee(manager, { name: "Scan Owner" });
    const added = await request(app)
      .post(`/api/hr/staff/${id}/documents`)
      .set(as(manager))
      .field("type", "qid")
      .field("number", "00000000000")
      .field("expires", "2030-01-31")
      .attach("front", PNG, { filename: "qid-front.png", contentType: "image/png" });
    expect(added.status).toBe(201);
    const doc = added.body.documents.find((d) => d.type === "qid");
    expect(doc.has_front).toBe(true);

    expect((await request(app).get(`/api/hr/files/${doc.front}`)).status).toBe(401);
    expect((await request(app).get(`/api/hr/files/${doc.front}`).set(as(egypt))).status).toBe(404);
    const seen = await request(app).get(`/api/hr/files/${doc.front}`).set(as(manager)).buffer(true).parse((res, done) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => done(null, Buffer.concat(chunks)));
    });
    expect(seen.status).toBe(200);
    expect(seen.headers["content-type"]).toBe("image/png");
    expect(seen.headers["cache-control"]).toContain("no-store");
    expect(Buffer.compare(seen.body, PNG)).toBe(0);
    expect(await HrAuditLog.countDocuments({ action: "file.viewed" })).toBe(1);

    // A file that is not a picture or a PDF is refused.
    const refused = await request(app)
      .post(`/api/hr/staff/${id}/documents`)
      .set(as(manager))
      .field("type", "passport")
      .attach("front", Buffer.from("<script>1</script>"), { filename: "x.html", contentType: "text/html" });
    expect(refused.status).toBe(400);
  });

  test("one file with both sides of a card: kept as the front, marked, and a back on file goes", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Copied Card" });
    const qid = (body) => body.documents.find((d) => d.type === "qid");
    const scan = (name) => ({ filename: name, contentType: "image/png" });

    // First the two sides apart.
    const apart = await request(app)
      .post(`/api/hr/staff/${id}/documents`)
      .set(as(manager))
      .field("type", "qid")
      .attach("front", PNG, scan("front.png"))
      .attach("back", PNG, scan("back.png"));
    expect(apart.status).toBe(201);
    const first = qid(apart.body);
    expect([first.has_front, first.has_back, first.both_sides]).toEqual([true, true, false]);

    // Then one copy showing both: it is the front, and the old back goes with the old front.
    const together = await request(app)
      .patch(`/api/hr/documents/${first.id}`)
      .set(as(manager))
      .field("both_sides", "1")
      .attach("front", PNG, scan("both.png"))
      .attach("back", PNG, scan("ignored.png"));
    expect(together.status).toBe(200);
    const second = qid(together.body);
    expect([second.has_front, second.has_back, second.both_sides]).toEqual([true, false, true]);
    expect(await HrFile.countDocuments({ _id: { $in: [first.front, first.back] } })).toBe(0);
    expect(await HrFile.countDocuments({ _id: second.front })).toBe(1);

    // A back sent later makes the two separate again.
    const backAgain = await request(app)
      .patch(`/api/hr/documents/${first.id}`)
      .set(as(manager))
      .attach("back", PNG, scan("back-2.png"));
    const third = qid(backAgain.body);
    expect([third.has_front, third.has_back, third.both_sides]).toEqual([true, true, false]);

    // Any document but a QID is one file: not marked as both sides of a card, even when asked.
    const passport = await request(app)
      .post(`/api/hr/staff/${id}/documents`)
      .set(as(manager))
      .field("type", "passport")
      .field("both_sides", "1")
      .attach("front", PNG, scan("passport.png"));
    const one = passport.body.documents.find((d) => d.type === "passport");
    expect([one.has_front, one.has_back, one.both_sides]).toEqual([true, false, false]);
  });

  test("an expired document shows as expired until HR allows more time", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Late Papers" });
    const added = await request(app)
      .post(`/api/hr/staff/${id}/documents`)
      .set(as(manager))
      .field("type", "medical")
      .field("expires", qatarDay(new Date(Date.now() - 3 * DAY_MS)));
    const doc = added.body.documents[0];
    expect(doc).toMatchObject({ state: "expired", days_left: -3 });
    const all = await request(app).get("/api/hr/documents").set(as(manager));
    expect(all.body.counts.expired).toBe(1);

    const until = qatarDay(new Date(Date.now() + 7 * DAY_MS));
    const allowed = await request(app).post(`/api/hr/documents/${doc.id}/override`).set(as(manager)).send({ until, reason: "Renewal booked" });
    expect(allowed.body.documents[0]).toMatchObject({ state: "override", override_until: until });
    const noReason = await request(app).post(`/api/hr/documents/${doc.id}/override`).set(as(manager)).send({ until });
    expect(noReason.status).toBe(400);
  });
});

// -------------------------------------------------------------------- leave

describe("leave", () => {
  test("a request needs the manager's answer, then HR's; days cannot overlap; the balance moves", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const start = qatarDay(new Date(Date.now() - 365 * DAY_MS));
    const id = await employee(manager, { name: "Leave Taker", start });
    const from = qatarDay(new Date(Date.now() + 10 * DAY_MS));
    const to = qatarDay(new Date(Date.now() + 14 * DAY_MS));

    const made = await request(app).post("/api/hr/leave").set(as(officer)).send({ employee_id: id, type: "annual", from, to });
    expect(made.status).toBe(201);
    expect(made.body.leave).toMatchObject({ days: 5, status: "requested" });
    const leaveId = made.body.leave.id;

    const overlap = await request(app).post("/api/hr/leave").set(as(officer)).send({ employee_id: id, type: "sick", from: to, to });
    expect(overlap.status).toBe(409);
    const early = await request(app).post(`/api/hr/leave/${leaveId}/decision`).set(as(officer)).send({ action: "approve" });
    expect(early.status).toBe(409);

    const overview = await request(app).get("/api/hr/leave").set(as(officer));
    expect(overview.body.waiting[0].balance).toMatchObject({ earned: 21, taken: 0, waiting: 5, left: 21 });

    await request(app).post(`/api/hr/leave/${leaveId}/decision`).set(as(officer)).send({ action: "manager_approve", note: "Agreed by the team lead" });
    const approved = await request(app).post(`/api/hr/leave/${leaveId}/decision`).set(as(officer)).send({ action: "approve" });
    expect(approved.body.leave).toMatchObject({ status: "approved", paid_days: 5, unpaid_days: 0 });
    expect(approved.body.leave.decisions.map((d) => d.step)).toEqual(["manager_approve", "approve"]);

    const person = await request(app).get(`/api/hr/leave/person/${id}`).set(as(officer));
    expect(person.body.balance).toMatchObject({ taken: 5, left: 16 });

    const refuseNoWhy = await request(app).post("/api/hr/leave").set(as(officer)).send({
      employee_id: id,
      type: "unpaid",
      from: qatarDay(new Date(Date.now() + 30 * DAY_MS)),
      to: qatarDay(new Date(Date.now() + 31 * DAY_MS)),
    });
    const noWhy = await request(app).post(`/api/hr/leave/${refuseNoWhy.body.leave.id}/decision`).set(as(officer)).send({ action: "refuse" });
    expect(noWhy.status).toBe(400);
  });

  test("sick leave is paid in full, then at half pay, then not at all; nothing before three months of service", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Long Sick", start: qatarDay(new Date(Date.now() - 200 * DAY_MS)) });
    const sick = async (fromDaysAgo, days) => {
      const from = qatarDay(new Date(Date.now() - fromDaysAgo * DAY_MS));
      const to = qatarDay(new Date(Date.now() - (fromDaysAgo - days + 1) * DAY_MS));
      const made = await request(app).post("/api/hr/leave").set(as(manager)).send({ employee_id: id, type: "sick", from, to });
      await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "manager_approve" });
      return (await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "approve" })).body.leave;
    };
    expect(await sick(90, 10)).toMatchObject({ paid_days: 10, half_paid_days: 0, unpaid_days: 0 });
    expect(await sick(70, 40)).toMatchObject({ paid_days: 4, half_paid_days: 28, unpaid_days: 8 });

    const fresh = await employee(manager, { name: "New Joiner", start: qatarDay(new Date(Date.now() - 30 * DAY_MS)) });
    const made = await request(app).post("/api/hr/leave").set(as(manager)).send({ employee_id: fresh, type: "sick", from: TODAY, to: TODAY });
    await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "manager_approve" });
    const early = await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "approve" });
    expect(early.body.leave).toMatchObject({ paid_days: 0, half_paid_days: 0, unpaid_days: 1 });
  });
});

// ------------------------------------------------------------------ payroll

describe("payroll", () => {
  async function approveLeave(manager, id, type, from, to) {
    const made = await request(app).post("/api/hr/leave").set(as(manager)).send({ employee_id: id, type, from, to });
    expect(made.status).toBe(201);
    await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "manager_approve" });
    const done = await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "approve" });
    expect(done.status).toBe(200);
  }

  test("a month's pay: full month, a joiner's part month, unpaid leave, additions", async () => {
    const manager = await hrUser("manager");
    const full = await employee(manager, {
      name: "Full Month",
      basic: 3000,
      allowances: [{ name: "Housing", amount: 900 }, { name: "Transport", amount: 300 }],
    });
    const joiner = await employee(manager, { name: "Joined Mid Month", start: dayN(16), basic: 3100 });
    const unpaid = await employee(manager, { name: "Unpaid Days", basic: 3000 });
    await approveLeave(manager, unpaid, "unpaid", dayN(2), dayN(3));
    await request(app).post("/api/hr/payroll/items").set(as(manager)).send({ employee_id: full, month: MONTH, kind: "addition", label: "Bonus", amount: 150 });

    const started = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    expect(started.status).toBe(201);
    expect(started.body.run).toMatchObject({ status: "draft", totals: { people: 3 } });

    expect(slipOf(started.body, full)).toMatchObject({ basic: 3000, allowances: 1200, extra: 150, deductions: 0, net: 4350 });
    const daysEmployed = DAYS_IN_MONTH - 15;
    const joinerBasic = Math.round(((3100 * daysEmployed) / DAYS_IN_MONTH) * 100) / 100;
    expect(slipOf(started.body, joiner)).toMatchObject({ basic: joinerBasic, net: joinerBasic });
    // Two unpaid days at basic / 30.
    expect(slipOf(started.body, unpaid)).toMatchObject({ basic: 3000, deductions: 200, net: 2800, reasons: ["Working hours"] });

    const again = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    expect(again.status).toBe(409);
    expect((await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: NEXT_MONTH })).status).toBe(400);

    const slip = await request(app).get(`/api/hr/payroll/payslips/${slipOf(started.body, full).id}`).set(as(manager));
    expect(slip.body.payslip.earnings.map((l) => [l.code, l.amount])).toEqual([
      ["BASIC", 3000],
      ["ALLOWANCE", 900],
      ["ALLOWANCE", 300],
      ["ADDITION", 150],
    ]);
    expect(slip.body.payslip.earnings[1].labelAr).toBe("بدل سكن");
  });

  test("commission is the country's share of audited gross profit, and a job is paid once", async () => {
    const manager = await hrUser("manager");
    const finance = await seedFinanceUser("finance-pass-123", { role: "admin" });
    const financeAuth = { Authorization: `Bearer ${financeSession.accessTokenFor(finance)}` };
    await request(app).put("/api/hr/settings").set(as(manager)).send({ payroll: { commission_percent: 10 } });

    const tech = await technician({ firstName: "Commission", lastName: "Tech" });
    await request(app).post("/api/hr/staff/bring-in").set(as(manager));
    const file = (await request(app).get("/api/hr/staff").set(as(manager))).body.staff[0];
    await request(app).patch(`/api/hr/staff/${file.id}`).set(as(manager)).send({ start_date: "2023-01-01" });
    await request(app).post(`/api/hr/staff/${file.id}/pay`).set(as(manager)).send({ effective_from: "2023-01-01", basic: 2000 });

    await auditedJob(tech, { profit: 400, completedOn: instant(2) });
    await auditedJob(tech, { profit: 600, completedOn: instant(3) });
    // Done but not audited: adds nothing yet.
    const late = await seedCompletedJob({ technician: tech });
    await Job.updateOne({ _id: late._id }, { $set: { completed_at: instant(4), finance_net_profit: 300, finance_revenue: 350 } });

    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    expect(slipOf(run.body, file.id)).toMatchObject({ basic: 2000, commission: 100, net: 2100 });

    await request(app).post(`/api/hr/payroll/runs/${run.body.run.id}/submit`).set(as(manager));
    const locked = await request(app).post(`/api/finance/payroll/${run.body.run.id}/approve`).set(financeAuth);
    expect(locked.status).toBe(200);
    expect(locked.body.run.status).toBe("approved");

    // Finance audits the late job after the lock: it is paid in the next month, and only that job.
    await Job.updateOne({ _id: late._id }, { $set: { finance_status: "audited", finance_audited_at: new Date() } });
    const { calculate } = require("../../clicks-admin-api/src/services/hr/payroll");
    const qatar = await registry.getCountry("QA");
    const next = await runInCountryScope(qatar, () => calculate(NEXT_MONTH));
    const nextSlip = next.slips.find((s) => String(s.employee) === file.id);
    expect(nextSlip.commission).toMatchObject({ profit: 300, percent: 10 });
    expect(nextSlip.commission.jobs.map(String)).toEqual([String(late._id)]);
  });

  test("deductions stay inside the limits and the rest moves to next month when finance approves", async () => {
    const manager = await hrUser("manager");
    const finance = await seedFinanceUser("finance-pass-123", { role: "admin" });
    const operator = await seedFinanceUser("finance-pass-123", { role: "operator" });
    const financeAuth = { Authorization: `Bearer ${financeSession.accessTokenFor(finance)}` };
    const operatorAuth = { Authorization: `Bearer ${financeSession.accessTokenFor(operator)}` };
    const id = await employee(manager, { name: "Owes Money", basic: 4000 });
    await request(app).put(`/api/hr/staff/${id}/bank`).set(as(manager)).send({ name: "Sample Bank", iban: "QA58DOHB00001234567890ABCDEFG" });
    await request(app).post(`/api/hr/staff/${id}/documents`).set(as(manager)).field("type", "qid").field("number", "29900000001");

    const item = (body) => request(app).post("/api/hr/payroll/items").set(as(manager)).send({ employee_id: id, month: MONTH, kind: "deduction", ...body });
    expect((await item({ label: "Advance", amount: 1000, reason_code: "04" })).status).toBe(201);
    expect((await item({ label: "Damaged tool", amount: 2000, reason_code: "03" })).status).toBe(201);
    expect((await item({ label: "No reason", amount: 10 })).status).toBe(400);
    expect((await item({ label: "Other", amount: 10, reason_code: "99" })).status).toBe(400);

    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    // Advance: 10% of 4,000 = 400. All deductions: 50% of 4,000 = 2,000, so 1,600 of the damage.
    expect(slipOf(run.body, id)).toMatchObject({ deductions: 2000, net: 2000 });
    const runId = run.body.run.id;

    // Finance cannot see it before HR sends it; operators never can.
    expect((await request(app).get(`/api/finance/payroll/${runId}`).set(financeAuth)).status).toBe(404);
    expect((await request(app).post(`/api/finance/payroll/${runId}/approve`).set(financeAuth)).status).toBe(409);
    expect((await request(app).get(`/api/hr/payroll/runs/${runId}/bank-file`).set(as(manager))).status).toBe(409);

    await request(app).post(`/api/hr/payroll/runs/${runId}/submit`).set(as(manager));
    expect((await request(app).get("/api/finance/payroll").set(operatorAuth)).status).toBe(403);
    expect((await request(app).get("/api/finance/payroll").set(financeAuth)).body.runs).toHaveLength(1);
    // With finance: HR cannot change the month.
    expect((await item({ label: "Too late", amount: 5, reason_code: "01" })).status).toBe(409);

    // Finance sends it back, HR sends it again, finance approves.
    expect((await request(app).post(`/api/finance/payroll/${runId}/return`).set(financeAuth).send({})).status).toBe(400);
    await request(app).post(`/api/finance/payroll/${runId}/return`).set(financeAuth).send({ note: "Check the advance" });
    await request(app).post(`/api/hr/payroll/runs/${runId}/submit`).set(as(manager));
    const approved = await request(app).post(`/api/finance/payroll/${runId}/approve`).set(financeAuth);
    expect(approved.body.run.status).toBe("approved");
    expect(approved.body.run.history.map((h) => h.action)).toEqual(["started", "sent_to_finance", "sent_back", "sent_to_finance", "approved"]);
    await request(app).post(`/api/finance/payroll/${runId}/approve`).set(financeAuth);

    const carried = await HrPayItem.find({ month: NEXT_MONTH }).sort({ amount: 1 }).lean();
    expect(carried.map((i) => [i.label, i.amount, i.reasonCode, i.carriedFrom])).toEqual([
      ["Damaged tool", 400, "03", MONTH],
      ["Advance", 600, "04", MONTH],
    ]);

    // Locked: nothing about the month changes any more.
    expect((await item({ label: "After lock", amount: 5, reason_code: "01" })).status).toBe(409);
    expect((await request(app).post(`/api/hr/payroll/runs/${runId}/recalculate`).set(as(manager))).status).toBe(409);
    expect((await request(app).delete(`/api/hr/payroll/runs/${runId}`).set(as(manager))).status).toBe(409);
    const rise = await request(app).post(`/api/hr/staff/${id}/pay`).set(as(manager)).send({ effective_from: dayN(1), basic: 9000 });
    expect(rise.status).toBe(409);
    const leave = await request(app).post("/api/hr/leave").set(as(manager)).send({ employee_id: id, type: "unpaid", from: dayN(5), to: dayN(5) });
    expect(leave.status).toBe(409);
    const still = await request(app).get(`/api/hr/payroll/runs/${runId}`).set(as(manager));
    expect(slipOf(still.body, id)).toMatchObject({ deductions: 2000, net: 2000 });

    const file = await request(app).get(`/api/finance/payroll/${runId}/bank-file`).set(financeAuth);
    expect(file.status).toBe(200);
    expect(file.headers["content-disposition"]).toMatch(/SIF_.*\.csv/);
    const lines = file.text.trim().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[1].split(",")[7]).toBe(MONTH.replace("-", ""));
    expect(lines[1].split(",").slice(8)).toEqual(["2000.00", "1"]);
    const record = lines[3].split(",");
    expect(record.slice(0, 6)).toEqual(["1", "29900000001", "", "Owes Money", "DOHB", "QA58DOHB00001234567890ABCDEFG"]);
    expect(record.slice(8, 13)).toEqual(["2000.00", "4000.00", "0", "0.00", "2000.00"]);

    const paid = await request(app).post(`/api/finance/payroll/${runId}/paid`).set(financeAuth);
    expect(paid.body.run.paid_at).toBeTruthy();
  });

  test("a leaver is paid to the last day with end of service and unused leave", async () => {
    const manager = await hrUser("manager");
    const start = `${YEAR - 4}-${String(MON).padStart(2, "0")}-01`;
    const id = await employee(manager, { name: "Leaving Person", start, basic: 2400 });
    const leaving = await request(app).post(`/api/hr/staff/${id}/leaving`).set(as(manager)).send({ last_working_day: dayN(10), reason: "Resigned" });
    expect(leaving.status).toBe(200);
    const eos = leaving.body.person.end_of_service;
    const years = Math.round(((4 * 365 + 1 + 10) / 365) * 100) / 100;
    expect(eos.qualifies).toBe(true);
    expect(eos.per_year).toBe(1680);
    expect(Math.abs(eos.years - years)).toBeLessThan(0.02);

    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    const slip = slipOf(run.body, id);
    expect(slip.final).toBe(true);
    expect(slip.basic).toBe(Math.round(((2400 * 10) / DAYS_IN_MONTH) * 100) / 100);
    expect(slip.extra).toBeCloseTo(eos.gratuity + eos.leave_pay, 2);

    const list = await request(app).get("/api/hr/leaving").set(as(manager));
    expect(list.body.leaving[0].checklist.map((c) => c.key)).toEqual(["letter", "equipment", "login", "final_pay", "exit_form"]);
    const ticked = await request(app).post(`/api/hr/staff/${id}/leaving/check`).set(as(manager)).send({ key: "letter", done: true });
    expect(ticked.body.person.checklist[0].done).toBe(true);
    const auto = await request(app).post(`/api/hr/staff/${id}/leaving/check`).set(as(manager)).send({ key: "final_pay", done: true });
    expect(auto.status).toBe(400);
  });
});

// ------------------------------------------------------------------ letters

describe("letters", () => {
  test("a salary certificate needs the company details, a salary and a bank account, and keeps what was printed", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, {
      name: "Certificate Person",
      start: "2024-03-11",
      basic: 7000,
      allowances: [{ name: "Housing", amount: 3000 }],
      body: { nationality: "Sampleland", job_title: "Coordinator" },
    });
    const ask = () => request(app).post(`/api/hr/staff/${id}/letters`).set(as(manager)).send({ type: "salary_certificate", transfer_month: NEXT_MONTH });
    expect((await ask()).body.code).toBe("COMPANY_MISSING");
    await request(app)
      .put("/api/hr/settings")
      .set(as(manager))
      .send({
        company: { legal_name: "Sample Roadside Company W.L.L.", registration_no: "000000", address_lines: ["Sample Street", "Doha, Qatar"], email: "hr@example.test", website: "www.example.test", footer_name: "Sample Roadside" },
        signatory: { name: "Sample Signatory", title: "Chief Executive Officer" },
      });
    expect((await ask()).body.code).toBe("NO_BANK");
    await request(app).put(`/api/hr/staff/${id}/bank`).set(as(manager)).send({ name: "Sample Bank", iban: "QA58 DOHB 0000 1234 5678 90AB CDEF G" });
    await request(app).post(`/api/hr/staff/${id}/documents`).set(as(manager)).field("type", "qid").field("number", "28400000012");

    const issued = await ask();
    expect(issued.status).toBe(201);
    expect(issued.body.letter.ref_no).toMatch(new RegExp(`^SC-QA-${TODAY.slice(0, 4)}-0001$`));
    expect(issued.body.letter.data).toMatchObject({
      date: TODAY,
      transfer_month: NEXT_MONTH,
      currency: "QAR",
      company: { legal_name: "Sample Roadside Company W.L.L.", signatory_name: "Sample Signatory" },
      employee: { name: "Certificate Person", nationality: "Sampleland", qid: "28400000012", job_title: "Coordinator", start_date: "2024-03-11" },
      salary: { total: 10000 },
      bank: { name: "Sample Bank", iban: "QA58DOHB00001234567890ABCDEFG" },
    });

    // A raise later does not change the letter already issued.
    await request(app).post(`/api/hr/staff/${id}/pay`).set(as(manager)).send({ effective_from: TODAY, basic: 9000 });
    const again = await request(app).get(`/api/hr/letters/${issued.body.letter.id}`).set(as(manager));
    expect(again.body.letter.data.salary.total).toBe(10000);
    const second = await ask();
    expect(second.body.letter.ref_no).toMatch(/-0002$/);
    expect(second.body.letter.data.salary.total).toBe(9000);

    // An officer issues an employment certificate (no pay on it) but cannot open the salary one.
    const officer = await hrUser("officer");
    const plain = await request(app).post(`/api/hr/staff/${id}/letters`).set(as(officer)).send({ type: "employment_certificate" });
    expect(plain.status).toBe(201);
    expect(plain.body.letter.data.salary).toBeUndefined();
    expect((await request(app).get(`/api/hr/letters/${issued.body.letter.id}`).set(as(officer))).status).toBe(403);
  });
});

// ---------------------------------------------------------- going online

describe("lists, files and small fields added after the first build", () => {
  test("the month's summary sheet has a row per person and the totals; finance gets it once HR has sent the month", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const finance = await seedFinanceUser("finance-pass-123", { role: "admin" });
    const operator = await seedFinanceUser("finance-pass-123", { role: "operator" });
    const financeAuth = { Authorization: `Bearer ${financeSession.accessTokenFor(finance)}` };
    const operatorAuth = { Authorization: `Bearer ${financeSession.accessTokenFor(operator)}` };
    await employee(manager, { name: "First Person", basic: 3000, allowances: [{ name: "Housing", amount: 1000 }] });
    const second = await employee(manager, { name: "Second, Person", basic: 2000 });
    await request(app).post("/api/hr/payroll/items").set(as(manager)).send({
      employee_id: second,
      month: MONTH,
      kind: "deduction",
      label: "Damaged tool",
      amount: 500,
      reason_code: "03",
    });
    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    const runId = run.body.run.id;

    const sheet = await request(app).get(`/api/hr/payroll/runs/${runId}/summary`).set(as(manager));
    expect(sheet.status).toBe(200);
    expect(sheet.headers["content-disposition"]).toBe(`attachment; filename="Payroll_QA_${MONTH}_draft.csv"`);
    const lines = sheet.text.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[0].split(",").slice(0, 2)).toEqual(["Staff No", "Name"]);
    expect(lines[1].split(",").slice(1, 2)).toEqual(["First Person"]);
    expect(lines[1].split(",").slice(4)).toEqual([String(DAYS_IN_MONTH), "3000.00", "1000.00", "0.00", "0.00", "4000.00", "0.00", "", "4000.00", "Normal payment"]);
    // A name with a comma stays one cell.
    expect(lines[2]).toContain('"Second, Person"');
    expect(lines[2]).toContain("2000.00,500.00,Harm or damage,1500.00,Normal payment");
    expect(lines[3].split(",").slice(1, 2)).toEqual(['"Total']);
    expect(lines[3]).toContain("5000.00,1000.00,0.00,0.00,6000.00,500.00,,5500.00,");
    expect(await HrAuditLog.countDocuments({ action: "payroll.summary_file" })).toBe(1);

    expect((await request(app).get(`/api/hr/payroll/runs/${runId}/summary`).set(as(officer))).status).toBe(403);
    // A draft is HR's own business: finance sees nothing of it.
    expect((await request(app).get(`/api/finance/payroll/${runId}/summary`).set(financeAuth)).status).toBe(404);
    await request(app).post(`/api/hr/payroll/runs/${runId}/submit`).set(as(manager));
    const forFinance = await request(app).get(`/api/finance/payroll/${runId}/summary`).set(financeAuth);
    expect(forFinance.status).toBe(200);
    expect(forFinance.headers["content-disposition"]).toContain(`Payroll_QA_${MONTH}_waiting-for-finance.csv`);
    expect((await request(app).get(`/api/finance/payroll/${runId}/summary`).set(operatorAuth)).status).toBe(403);
  });

  test("every payslip of a month comes in one answer for printing, in name order, and the look is logged once", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    await employee(manager, { name: "Zed Last", basic: 2500 });
    await employee(manager, { name: "Amy First", basic: 3500 });
    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    const runId = run.body.run.id;

    const all = await request(app).get(`/api/hr/payroll/runs/${runId}/payslips`).set(as(manager));
    expect(all.status).toBe(200);
    expect(all.body.month).toBe(MONTH);
    expect(all.body.run.status).toBe("draft");
    expect(all.body.payslips.map((p) => [p.snapshot.name, p.net])).toEqual([
      ["Amy First", 3500],
      ["Zed Last", 2500],
    ]);
    expect(all.body.payslips[0].earnings[0]).toMatchObject({ code: "BASIC", amount: 3500 });
    expect(all.body.company).toHaveProperty("legal_name");
    const looks = await HrAuditLog.find({ action: "payslips.viewed_all" }).lean();
    expect(looks).toHaveLength(1);
    expect(looks[0].detail).toMatchObject({ payslips: 2 });

    expect((await request(app).get(`/api/hr/payroll/runs/${runId}/payslips`).set(as(officer))).status).toBe(403);
    expect((await request(app).get("/api/hr/payroll/runs/000000000000000000000000/payslips").set(as(manager))).status).toBe(404);
  });

  test("the balances list flags people with no balance carried in, and typing one in corrects it", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const egypt = await hrUser("manager", "EG");
    const longAgo = qatarDay(new Date(Date.now() - 3 * 365 * DAY_MS));
    const old = await employee(manager, { name: "Old Hand", start: longAgo });
    const fresh = await employee(manager, { name: "New Starter", start: qatarDay(new Date(Date.now() - 20 * DAY_MS)) });
    await employee(egypt, { name: "Other Country", start: longAgo });

    const before = await request(app).get("/api/hr/leave/balances").set(as(officer));
    expect(before.status).toBe(200);
    expect(before.body.people.map((p) => p.name)).toEqual(["New Starter", "Old Hand"]);
    const row = (body, id) => body.people.find((p) => p.employee_id === id);
    expect(row(before.body, old)).toMatchObject({ needs_carried_in: true, carried_in: null });
    // Three years at 21 days a year, none of it known to be taken.
    expect(row(before.body, old).balance.left).toBeGreaterThan(60);
    expect(row(before.body, fresh)).toMatchObject({ needs_carried_in: false, carried_in: null });

    const typed = await request(app).patch(`/api/hr/staff/${old}`).set(as(officer)).send({ leave_opening: { days: 7.5, as_of: TODAY } });
    expect(typed.status).toBe(200);
    const after = await request(app).get("/api/hr/leave/balances").set(as(officer));
    expect(row(after.body, old)).toMatchObject({ needs_carried_in: false, carried_in: { days: 7.5, as_of: TODAY } });
    expect(row(after.body, old).balance).toMatchObject({ earned: 7.5, taken: 0, left: 7.5 });
  });

  test("all leave lists a year's leave and filters by status and type", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Leave Taker", start: qatarDay(new Date(Date.now() - 400 * DAY_MS)) });
    const year = TODAY.slice(0, 4);
    const ask = async (type, from, to) => {
      const made = await request(app).post("/api/hr/leave").set(as(manager)).send({ employee_id: id, type, from, to });
      expect(made.status).toBe(201);
      return made.body.leave.id;
    };
    const annual = await ask("annual", dayN(10), dayN(11));
    await ask("unpaid", dayN(20), dayN(20));
    await request(app).post(`/api/hr/leave/${annual}/decision`).set(as(manager)).send({ action: "manager_approve" });
    await request(app).post(`/api/hr/leave/${annual}/decision`).set(as(manager)).send({ action: "approve" });

    const all = await request(app).get("/api/hr/leave/all").set(as(manager));
    expect(all.status).toBe(200);
    expect(all.body.year).toBe(year);
    expect(all.body.years).toContain(year);
    expect(all.body.leave.map((l) => [l.name, l.type, l.status, l.days])).toEqual([
      ["Leave Taker", "unpaid", "requested", 1],
      ["Leave Taker", "annual", "approved", 2],
    ]);
    const approved = await request(app).get("/api/hr/leave/all?status=approved").set(as(manager));
    expect(approved.body.leave.map((l) => l.type)).toEqual(["annual"]);
    const unpaid = await request(app).get(`/api/hr/leave/all?type=unpaid&year=${year}`).set(as(manager));
    expect(unpaid.body.leave.map((l) => l.type)).toEqual(["unpaid"]);
    const lastYear = await request(app).get(`/api/hr/leave/all?year=${Number(year) - 1}`).set(as(manager));
    expect(lastYear.body.leave).toEqual([]);
    // A filter that is not one of the known words is ignored; a query operator is refused outright.
    const odd = await request(app).get("/api/hr/leave/all?status=everything&type=holiday&year=20x6").set(as(manager));
    expect(odd.status).toBe(200);
    expect(odd.body.year).toBe(year);
    expect(odd.body.leave).toHaveLength(2);
    const operator = await request(app).get("/api/hr/leave/all").query({ "status[$ne]": "x" }).set(as(manager));
    expect(operator.status).toBe(400);
  });

  test("a contract can be part time; an opening's salary range is the manager's to set and hidden from an officer", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const head = await hrUser("head_office", null);
    const id = await employee(manager, { name: "Part Timer" });
    const part = await request(app).patch(`/api/hr/staff/${id}`).set(as(officer)).send({ contract_type: "part_time" });
    expect(part.status).toBe(200);
    expect((await request(app).get(`/api/hr/staff/${id}`).set(as(officer))).body.staff.contract_type).toBe("part_time");
    expect((await request(app).patch(`/api/hr/staff/${id}`).set(as(officer)).send({ contract_type: "zero_hours" })).status).toBe(400);

    const made = await request(app).post("/api/hr/hiring/openings").set(as(manager)).send({ title: "Dispatcher", seats: 2, salary_from: 3000, salary_to: 4500 });
    expect(made.status).toBe(201);
    const openingId = made.body.id;
    const forManager = await request(app).get("/api/hr/hiring").set(as(manager));
    expect(forManager.body.openings[0]).toMatchObject({ title: "Dispatcher", salary_from: 3000, salary_to: 4500 });
    const forHead = await request(app).get("/api/hr/hiring").set(as(head, "QA"));
    expect(forHead.body.openings[0]).toMatchObject({ salary_from: 3000, salary_to: 4500 });
    const forOfficer = await request(app).get("/api/hr/hiring").set(as(officer));
    expect(forOfficer.body.openings[0].title).toBe("Dispatcher");
    expect(JSON.stringify(forOfficer.body)).not.toMatch(/salary|3000|4500/);

    // An officer runs openings but never touches what they pay.
    expect((await request(app).patch(`/api/hr/hiring/openings/${openingId}`).set(as(officer)).send({ seats: 3 })).status).toBe(200);
    expect((await request(app).patch(`/api/hr/hiring/openings/${openingId}`).set(as(officer)).send({ salary_to: 9000 })).status).toBe(403);
    expect((await request(app).post("/api/hr/hiring/openings").set(as(officer)).send({ title: "Agent", salary_from: 1 })).status).toBe(403);
    expect((await request(app).patch(`/api/hr/hiring/openings/${openingId}`).set(as(manager)).send({ salary_from: 5000, salary_to: 4000 })).status).toBe(400);
    const still = await request(app).get("/api/hr/hiring").set(as(manager));
    expect(still.body.openings[0]).toMatchObject({ seats: 3, salary_from: 3000, salary_to: 4500 });
  });
});

describe("the technician go-online rule", () => {
  test("off by default; when HR switches it on, approved leave and long-expired papers stop a technician", async () => {
    const manager = await hrUser("manager");
    const tech = await technician({ firstName: "Gate", lastName: "Tech", drivingLicenseExpiration: new Date(Date.now() - 20 * DAY_MS) });
    await request(app).post("/api/hr/staff/bring-in").set(as(manager));
    const file = (await request(app).get("/api/hr/staff").set(as(manager))).body.staff[0];
    const fresh = () => Technician.findById(tech._id).select("countryCode workPermitExpiration drivingLicenseExpiration").lean();

    expect(await gate.onlineBlock(await fresh())).toBeNull();

    await request(app).put("/api/hr/settings").set(as(manager)).send({ switches: { block_expired_documents: true, block_on_leave: true } });
    gate.clearCache();
    expect(await gate.onlineBlock(await fresh())).toMatchObject({ code: "HR_DOCUMENT_EXPIRED" });

    // HR allows more time on the licence.
    const until = qatarDay(new Date(Date.now() + 5 * DAY_MS));
    const allowed = await request(app).post(`/api/hr/staff/${file.id}/documents/override`).set(as(manager)).send({ type: "driving_licence", until, reason: "Renewal booked" });
    expect(allowed.status).toBe(200);
    expect(await gate.onlineBlock(await fresh())).toBeNull();

    // Expired only 3 days ago: still inside the week of warning.
    await HrDocument.deleteMany({});
    await Technician.updateOne({ _id: tech._id }, { $set: { drivingLicenseExpiration: new Date(Date.now() - 3 * DAY_MS) } });
    expect(await gate.onlineBlock(await fresh())).toBeNull();

    const made = await request(app).post("/api/hr/leave").set(as(manager)).send({ employee_id: file.id, type: "annual", from: TODAY, to: TODAY });
    await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "manager_approve" });
    expect(await gate.onlineBlock(await fresh())).toBeNull();
    await request(app).post(`/api/hr/leave/${made.body.leave.id}/decision`).set(as(manager)).send({ action: "approve" });
    expect(await gate.onlineBlock(await fresh())).toMatchObject({ code: "HR_ON_LEAVE" });

    const settings = await HrSettings.findOne({ countryCode: "QA" }).lean();
    expect(settings.switches).toMatchObject({ blockOnLeave: true, blockExpiredDocuments: true, officeCheckIn: false });
  });
});
