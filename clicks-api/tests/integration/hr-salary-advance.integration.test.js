/**
 * Salary advances in the HR portal (14 Dec 2026):
 *  - recording a request prints the salary advance request form, with its
 *    own reference number, kept with the letters;
 *  - a manager approves it only inside the form's terms: three months of
 *    service, confirmed, at most one month's basic salary, one at a time
 *    (unless an exception, with a note);
 *  - an approved advance comes off pay in payroll, inside the legal limit
 *    for advances or the instalment HR set, carried on until it is paid
 *    back; what was paid back is read off the approved payslips;
 *  - what is still owed comes off a leaver's final pay in full;
 *  - the rest can be settled another way, and payroll will not let the
 *    repayment be removed by hand.
 * Every person, company and amount here is made up.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedFinanceUser } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const financeSession = require("../../clicks-admin-api/src/services/financeSession");

const { HrUser, HrPayItem, HrAdvance, HrIssuedDocument } = models;

const qatarDay = (at = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const TODAY = qatarDay();
const MONTH = TODAY.slice(0, 7);
const [YEAR, MON] = MONTH.split("-").map(Number);
const shiftMonth = (by) => new Date(Date.UTC(YEAR, MON - 1 + by, 1, 12)).toISOString().slice(0, 7);
const PREV_MONTH = shiftMonth(-1);
const NEXT_MONTH = shiftMonth(1);
const LAST_OF_MONTH = `${MONTH}-${String(new Date(Date.UTC(YEAR, MON, 0)).getUTCDate()).padStart(2, "0")}`;
/** The day n days from today. */
const dayFrom = (n) => {
  const [y, m, d] = TODAY.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const COMPANY = "Sample Roadside Company W.L.L.";

let app;
let seq = 0;

async function hrUser(role = "manager") {
  seq += 1;
  return HrUser.create({
    name: `${role} ${seq}`,
    email: `hr-advance-${role}-${seq}@test.local`,
    password: bcrypt.hashSync("hr-advance-pass-1", 4),
    role,
    countryCode: "QA",
  });
}

const as = (user) => ({ Authorization: `Bearer ${hrAuth.tokenFor(user)}` });

const setCompany = (manager) =>
  request(app)
    .put("/api/hr/settings")
    .set(as(manager))
    .send({ company: { legal_name: COMPANY, registration_no: "000000", address_lines: ["Sample Street"] }, signatory: { name: "Sample Signatory", title: "Manager" } });

/** A staff file with a start date and, when given, a monthly basic salary. */
async function employee(manager, { name = "Sample Person", start = "2023-01-01", basic = null, body = {} } = {}) {
  const made = await request(app).post("/api/hr/staff").set(as(manager)).send({ name, start_date: start, job_title: "Field Technician", team: "Operations", ...body });
  expect(made.status).toBe(201);
  const id = made.body.staff.id;
  if (basic !== null) {
    const pay = await request(app).post(`/api/hr/staff/${id}/pay`).set(as(manager)).send({ effective_from: start, basic });
    expect(pay.status).toBe(201);
  }
  return id;
}

const ask = (user, id, body) => request(app).post(`/api/hr/staff/${id}/advances`).set(as(user)).send(body);
const decide = (user, advanceId, body) => request(app).post(`/api/hr/advances/${advanceId}/decision`).set(as(user)).send(body);
const advancesOf = async (user, id) => (await request(app).get(`/api/hr/staff/${id}/advances`).set(as(user))).body;
const slipOf = (detail, id) => detail.people.find((p) => p.employee_id === id);

async function approveMonth(manager, financeAuth, runId) {
  expect((await request(app).post(`/api/hr/payroll/runs/${runId}/submit`).set(as(manager))).status).toBe(200);
  const approved = await request(app).post(`/api/finance/payroll/${runId}/approve`).set(financeAuth);
  expect(approved.body.run.status).toBe("approved");
}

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
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  registry.clearCountryCache();
});

describe("the salary advance request form", () => {
  test("recording a request prints the form with its own reference, kept with the letters", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const headOffice = await hrUser("head_office");
    const id = await employee(manager, { basic: 3000 });

    // The form names the employer: no company details, no form.
    expect((await ask(officer, id, { amount: 500 })).status).toBe(409);
    await setCompany(manager);

    expect((await ask(officer, id, {})).status).toBe(400);
    expect((await ask(officer, id, { amount: 500, requested_on: dayFrom(1) })).status).toBe(400);
    expect((await ask(headOffice, id, { amount: 500 })).status).toBe(403);

    const made = await ask(officer, id, { amount: 500 });
    expect(made.status).toBe(201);
    expect(made.body.advance).toMatchObject({ amount: 500, requested_on: TODAY, status: "requested", state: "requested" });
    expect(made.body.advance.ref_no).toMatch(new RegExp(`^SA-QA-${TODAY.slice(0, 4)}-0001$`));

    // The form prints what was asked, the person and the employer, as it was on the day.
    const form = await request(app).get(`/api/hr/letters/${made.body.form_id}`).set(as(officer));
    expect(form.status).toBe(200);
    expect(form.body.letter).toMatchObject({ type: "salary_advance", ref_no: made.body.advance.ref_no });
    expect(form.body.letter.data).toMatchObject({
      form: 1,
      currency: "QAR",
      date: TODAY,
      company: { legal_name: COMPANY },
      employee: { name: "Sample Person", team: "Operations", job_title: "Field Technician" },
      advance: { amount: 500, requested_on: TODAY },
    });
    expect(form.body.letter.data.employee.staff_no).toMatch(/^QA-/);
    const letters = (await request(app).get(`/api/hr/letters?employee_id=${id}`).set(as(officer))).body.letters;
    expect(letters.map((l) => l.type)).toEqual(["salary_advance"]);
    // It is printed with its request, never on its own.
    expect((await request(app).post(`/api/hr/staff/${id}/letters`).set(as(manager)).send({ type: "salary_advance" })).status).toBe(400);

    // An officer sees the request and the terms, but nothing that tells the person's pay.
    const seen = await advancesOf(officer, id);
    expect(seen.advances).toHaveLength(1);
    expect(seen.advances[0]).not.toHaveProperty("per_month");
    expect(seen.advances[0]).not.toHaveProperty("remaining");
    expect(seen).not.toHaveProperty("basic");
    expect(seen.terms.map((t) => t.key)).toEqual(["service", "confirmed", "one_at_a_time"]);
    expect(seen.terms.find((t) => t.key === "one_at_a_time")).toMatchObject({ ok: false });

    const managerView = await advancesOf(manager, id);
    expect(managerView).toMatchObject({ basic: 3000, monthly_limit: 300, limit_percent: 10, first_month: MONTH });
    expect(managerView.terms.map((t) => t.key)).toEqual(["service", "confirmed", "amount", "one_at_a_time"]);

    // A manager is told on the HR home.
    const home = (await request(app).get("/api/hr/home").set(as(manager))).body;
    expect(home.tasks.find((t) => t.key === `advance:${made.body.advance.ref_no}`)).toMatchObject({ to: `/staff/${id}?tab=advances` });

    // The person withdrew it: an officer cancels it, and it cannot be decided again.
    expect((await decide(officer, made.body.advance.id, { action: "approve" })).status).toBe(403);
    const cancelled = await decide(officer, made.body.advance.id, { action: "cancel", note: "Withdrawn" });
    expect(cancelled.body.advance).toMatchObject({ status: "cancelled", decision_note: "Withdrawn" });
    expect((await decide(manager, made.body.advance.id, { action: "approve" })).status).toBe(409);
    expect(await HrIssuedDocument.countDocuments({ type: "salary_advance" })).toBe(1);
  });

  test("a manager approves only inside the form's terms", async () => {
    const manager = await hrUser("manager");
    await setCompany(manager);

    // Term 1: three months of service.
    const newcomer = await employee(manager, { name: "New Joiner", start: dayFrom(-40), basic: 3000 });
    const early = await ask(manager, newcomer, { amount: 500 });
    expect(early.status).toBe(201);
    expect(early.body.terms.find((t) => t.key === "service").ok).toBe(false);
    const tooSoon = await decide(manager, early.body.advance.id, { action: "approve" });
    expect(tooSoon.status).toBe(409);
    expect(tooSoon.body.code).toBe("NOT_ELIGIBLE");

    // Term 1: confirmed, not on probation.
    const onProbation = await employee(manager, { name: "On Probation", start: dayFrom(-120), basic: 3000, body: { probation_end: dayFrom(20) } });
    const probation = await ask(manager, onProbation, { amount: 500 });
    const refusedProbation = await decide(manager, probation.body.advance.id, { action: "approve" });
    expect(refusedProbation.status).toBe(409);
    expect(refusedProbation.body.message).toMatch(/probation/);
    // Confirmed early: now it can be.
    await request(app).patch(`/api/hr/staff/${onProbation}`).set(as(manager)).send({ probation_end: dayFrom(-1) });
    expect((await decide(manager, probation.body.advance.id, { action: "approve" })).status).toBe(200);

    // No salary on file: nothing to hold it to.
    const unpaid = await employee(manager, { name: "No Pay Yet" });
    const noPay = await ask(manager, unpaid, { amount: 500 });
    expect((await decide(manager, noPay.body.advance.id, { action: "approve" })).body.code).toBe("NO_PAY");

    // Term 2: at most one month's basic salary; approving less than asked is fine, more never.
    const big = await employee(manager, { name: "Big Ask", basic: 3000 });
    const asked = await ask(manager, big, { amount: 5000 });
    expect(asked.body.terms.find((t) => t.key === "amount")).toMatchObject({ ok: false });
    expect((await decide(manager, asked.body.advance.id, { action: "approve" })).body.code).toBe("OVER_LIMIT");
    expect((await decide(manager, asked.body.advance.id, { action: "approve", amount: 6000 })).status).toBe(400);
    const less = await decide(manager, asked.body.advance.id, { action: "approve", amount: 3000 });
    expect(less.status).toBe(200);
    expect(less.body.advance).toMatchObject({ status: "approved", approved_amount: 3000, first_month: MONTH, remaining: 3000 });

    // A refusal says why.
    const other = await ask(manager, newcomer, { amount: 100 });
    expect((await decide(manager, other.body.advance.id, { action: "refuse" })).status).toBe(400);
    const refused = await decide(manager, other.body.advance.id, { action: "refuse", note: "Less than three months of service" });
    expect(refused.body.advance).toMatchObject({ status: "refused", decision_note: "Less than three months of service" });
  });
});

describe("paying an advance back", () => {
  test("it comes off pay inside the legal limit and is carried on until it is paid back", async () => {
    const manager = await hrUser("manager");
    const finance = await seedFinanceUser("finance-pass-123", { role: "admin" });
    const financeAuth = { Authorization: `Bearer ${financeSession.accessTokenFor(finance)}` };
    await setCompany(manager);
    const id = await employee(manager, { basic: 3000 });

    const made = await ask(manager, id, { amount: 500, requested_on: `${PREV_MONTH}-05` });
    const approved = await decide(manager, made.body.advance.id, { action: "approve", first_month: PREV_MONTH });
    expect(approved.status).toBe(200);
    const item = await HrPayItem.findOne({ advance: made.body.advance.id }).lean();
    expect(item).toMatchObject({ month: PREV_MONTH, kind: "deduction", reasonCode: "04", amount: 500, label: `Salary advance ${made.body.advance.ref_no}` });

    // Payroll will not let it be removed by hand.
    expect((await request(app).delete(`/api/hr/payroll/items/${item._id}`).set(as(manager))).body.code).toBe("ADVANCE");

    // Last month: 10% of 3,000 comes off; a draft month does not count as paid back yet.
    const prev = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: PREV_MONTH });
    expect(slipOf(prev.body, id)).toMatchObject({ deductions: 300, net: 2700 });
    expect(slipOf(prev.body, id).warnings.join(" ")).not.toMatch(/legal limit/);
    let view = (await advancesOf(manager, id)).advances[0];
    expect(view).toMatchObject({ state: "repaying", deducted: 0, remaining: 500, next: { month: PREV_MONTH, amount: 500 } });

    const slips = await request(app).get(`/api/hr/payroll/runs/${prev.body.run.id}/payslips`).set(as(manager));
    const line = slips.body.payslips.find((p) => p.employee_id === id).deductions[0];
    expect(line).toMatchObject({ label: `Salary advance ${made.body.advance.ref_no}`, labelAr: "سداد سلفة", amount: 300, reasonCode: "04" });

    // Finance approves: 300 was paid back and the rest moves on.
    await approveMonth(manager, financeAuth, prev.body.run.id);
    view = (await advancesOf(manager, id)).advances[0];
    expect(view).toMatchObject({ state: "repaying", deducted: 300, remaining: 200, next: { month: MONTH, amount: 200 } });

    // This month takes the rest, and then it is paid back.
    const now = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    expect(slipOf(now.body, id)).toMatchObject({ deductions: 200, net: 2800 });
    await approveMonth(manager, financeAuth, now.body.run.id);
    view = (await advancesOf(manager, id)).advances[0];
    expect(view).toMatchObject({ state: "repaid", deducted: 500, remaining: 0, next: null });
    expect(await HrPayItem.countDocuments({ month: NEXT_MONTH })).toBe(0);

    // Paid back: the next request passes term 4.
    const again = await ask(manager, id, { amount: 300 });
    expect(again.body.terms.find((t) => t.key === "one_at_a_time")).toMatchObject({ ok: true });
  });

  test("an instalment, one advance at a time, and settling the rest another way", async () => {
    const manager = await hrUser("manager");
    await setCompany(manager);
    const id = await employee(manager, { basic: 5000 });

    const first = await ask(manager, id, { amount: 1000 });
    expect((await decide(manager, first.body.advance.id, { action: "approve", per_month: 200 })).body.advance).toMatchObject({
      per_month: 200,
      first_month: MONTH,
    });
    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    // The limit would allow 500; the instalment is 200.
    expect(slipOf(run.body, id)).toMatchObject({ deductions: 200, net: 4800 });
    expect(run.body.warnings.join(" ")).not.toMatch(/legal limit/);

    // Term 4: one at a time, unless the company decides otherwise and says why.
    const second = await ask(manager, id, { amount: 300 });
    expect(second.body.terms.find((t) => t.key === "one_at_a_time")).toMatchObject({ ok: false });
    expect((await decide(manager, second.body.advance.id, { action: "approve" })).body.code).toBe("OUTSTANDING");
    expect((await decide(manager, second.body.advance.id, { action: "approve", exception: true })).status).toBe(400);
    const exception = await decide(manager, second.body.advance.id, { action: "approve", exception: true, note: "Family emergency" });
    expect(exception.body.advance).toMatchObject({ status: "approved", exception: true, decision_note: "Family emergency" });

    // The first is paid back in cash: nothing more comes off pay for it.
    const officer = await hrUser("officer");
    expect((await request(app).post(`/api/hr/advances/${first.body.advance.id}/settle`).set(as(officer)).send({ note: "Cash" })).status).toBe(403);
    expect((await request(app).post(`/api/hr/advances/${first.body.advance.id}/settle`).set(as(manager)).send({})).status).toBe(400);
    const settled = await request(app).post(`/api/hr/advances/${first.body.advance.id}/settle`).set(as(manager)).send({ note: "Paid back in cash" });
    expect(settled.status).toBe(200);
    expect(settled.body.advance).toMatchObject({ state: "settled", remaining: 0, settled: { amount: 1000, note: "Paid back in cash" } });
    expect(await HrPayItem.countDocuments({ advance: first.body.advance.id })).toBe(0);
    const after = await request(app).get(`/api/hr/payroll/runs/${run.body.run.id}`).set(as(manager));
    // Only the second one now: 300, inside the 500 limit.
    expect(slipOf(after.body, id)).toMatchObject({ deductions: 300 });
    expect((await request(app).post(`/api/hr/advances/${first.body.advance.id}/settle`).set(as(manager)).send({ note: "Again" })).status).toBe(409);
  });

  test("what is still owed comes off the final pay in full (term 5)", async () => {
    const manager = await hrUser("manager");
    await setCompany(manager);
    const id = await employee(manager, { basic: 3000 });
    const made = await ask(manager, id, { amount: 2000 });
    await decide(manager, made.body.advance.id, { action: "approve" });
    const leaving = await request(app).post(`/api/hr/staff/${id}/leaving`).set(as(manager)).send({ last_working_day: LAST_OF_MONTH, reason: "Resigned" });
    expect(leaving.status).toBe(200);

    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    const slip = slipOf(run.body, id);
    expect(slip.final).toBe(true);
    // Not 10% of the month's pay: all 2,000.
    expect(slip.deductions).toBe(2000);
    expect(slip.warnings.join(" ")).not.toMatch(/still owed/);
    expect(await HrAdvance.countDocuments({})).toBe(1);
  });

  test("an advance cannot start coming off pay after the last working day", async () => {
    const manager = await hrUser("manager");
    await setCompany(manager);
    const id = await employee(manager, { basic: 3000 });
    const made = await ask(manager, id, { amount: 500 });
    await request(app).post(`/api/hr/staff/${id}/leaving`).set(as(manager)).send({ last_working_day: LAST_OF_MONTH });
    expect((await decide(manager, made.body.advance.id, { action: "approve", first_month: NEXT_MONTH })).status).toBe(400);
  });
});
