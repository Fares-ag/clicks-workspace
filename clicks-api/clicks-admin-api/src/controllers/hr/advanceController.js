/**
 * Salary advances.
 *
 * HR records an employee's request on their staff file. That prints the
 * salary advance request form (bilingual, on the letterhead) with its own
 * reference number, for the employee to sign. The form's five terms are what
 * the portal holds the request to:
 *   1. only a confirmed employee with three months of continuous service;
 *   2. at most one month's basic salary, approved by HR (and finance, through
 *      payroll);
 *   3. paid back by deduction from the monthly salary until repaid;
 *   4. one advance at a time, unless the company decides otherwise;
 *   5. what is still owed when someone leaves comes off the final pay.
 *
 * An HR manager approves (the amount, the first month it comes off pay and,
 * if wanted, a monthly instalment) or refuses it. Approving adds one payroll
 * deduction, reason 04 (advances). Payroll takes at most the legal limit for
 * advances each month and carries the rest on until it is paid back; how
 * much was paid back is read off the payslips of the months finance approved.
 */
const { HrEmployee, HrAdvance, HrPayItem, HrPayrollRun } = require("../../../../clicks-shared/models");
const {
  progressOf,
  termsFor,
  payRowsOf,
  longDay,
  createRequest,
  stampDecision,
} = require("../../../../clicks-shared/services/salaryAdvances");
const { num, objectId, str } = require("../../../../clicks-shared/utils/coerce");
const { seesPay, hrRoleOf } = require("../../middleware/authenticateHr");
const {
  handler,
  refuse,
  audit,
  actorName,
  cc,
  currency,
  r2,
  dayOf,
  today,
  isDay,
  isMonth,
  monthOf,
  shiftMonth,
  getSettings,
} = require("../../services/hr/common");
const payroll = require("../../services/hr/payroll");
const { tellTechnicianAboutAdvance } = require("../../services/papers/tell");
const { financeRoleOf } = require("../../middleware/authenticateFinance");

const text = (value, maxLength = 300) => str(value, { maxLength }).trim();

const longMonth = (month) =>
  month ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`)) : "";
/** The first month from `from` whose payroll HR can still change. */
async function firstOpenMonth(from) {
  let month = from;
  for (let i = 0; i < 12; i += 1) {
    const run = await HrPayrollRun.findOne({ month }).select("status").lean();
    if (!run || run.status === "draft") return month;
    month = shiftMonth(month, 1);
  }
  return month;
}

function advanceRow(advance, progress, showsPay) {
  const row = {
    id: String(advance._id),
    ref_no: advance.refNo,
    form_id: advance.form ? String(advance.form) : null,
    employee_id: String(advance.employee),
    amount: advance.amount,
    requested_on: advance.requestedOn,
    recorded_by: advance.recordedBy,
    status: advance.status,
    state: progress?.state || advance.status,
    approved_amount: advance.status === "approved" ? advance.approvedAmount : null,
    first_month: advance.firstMonth || null,
    exception: Boolean(advance.exception),
    // "app": the technician asked and signed on the phone.
    source: advance.source || "hr",
    decided_in: advance.decidedIn || (advance.decidedAt ? "hr" : ""),
    paid: advance.paid?.at
      ? { day: advance.paid.day, method: advance.paid.method, reference: advance.paid.reference || "", by: advance.paid.by }
      : null,
    decision_note: advance.decisionNote,
    decided_by: advance.decidedBy,
    decided_at: advance.decidedAt,
    settled: advance.settled?.at ? { note: advance.settled.note, by: advance.settled.by, at: advance.settled.at } : null,
  };
  // What comes off pay each month tells how much the person is paid: HR managers and head office only.
  if (showsPay) {
    row.per_month = advance.perMonth || 0;
    row.deducted = progress?.deducted ?? 0;
    row.remaining = progress?.remaining ?? null;
    row.next = progress?.next || null;
    if (advance.settled?.at) row.settled.amount = advance.settled.amount;
  }
  return row;
}

/**
 * Who answers a request: an HR manager, or finance (its "admin" role: the
 * answer shows a salary). Whoever is first decides (owner, Dec 2026).
 */
const mayDecide = (req) => (req.financeUser ? financeRoleOf(req) === "admin" : hrRoleOf(req) === "manager");

const decidedBy = (req) => ({
  decidedBy: actorName(req),
  decidedAt: new Date(),
  decidedIn: req.financeUser ? "finance" : "hr",
  decidedRole: req.financeUser ? "Finance" : "HR",
});

/**
 * Answers a waiting request, once: HR and finance may press at the same
 * moment, and the second one is told it is already decided.
 */
async function claim(advance, set) {
  const claimed = await HrAdvance.findOneAndUpdate({ _id: advance._id, status: "requested" }, { $set: set }, { new: true, runValidators: true });
  if (!claimed) throw refuse(409, "DECIDED", "This request has already been decided");
  Object.assign(advance, set);
  return advance;
}

async function loadEmployee(id) {
  const employee = objectId(id) ? await HrEmployee.findById(id) : null;
  if (!employee) throw refuse(404, "NOT_FOUND", "That staff file was not found");
  return employee;
}

async function loadAdvance(id) {
  const advance = objectId(id) ? await HrAdvance.findById(id) : null;
  if (!advance) throw refuse(404, "NOT_FOUND", "That salary advance was not found");
  return advance;
}

/** The person's advances, their repayment and the terms as they stand today. */
async function situation(req, employee, { exclude = null, amount = null } = {}) {
  const showsPay = mayDecide(req) || seesPay(req);
  const day = today();
  const [advances, payRows, settings] = await Promise.all([
    HrAdvance.find({ employee: employee._id }).sort({ requestedOn: -1, createdAt: -1 }).lean(),
    showsPay ? payRowsOf(employee._id) : [],
    getSettings(),
  ]);
  const progress = await progressOf(advances);
  const pay = showsPay ? payroll.payOn(payRows, day) : null;
  const others = advances.filter((a) => String(a._id) !== String(exclude));
  return {
    advances,
    progress,
    pay,
    settings,
    terms: termsFor(employee, { day, others, progress, pay, amount, showsPay }),
  };
}

// ------------------------------------------------------------------ list --

/**
 * GET /staff/:id/advances?exclude=&amount=
 *
 * `exclude` and `amount` give the terms for deciding one request: the
 * request itself does not count against term 4, and term 2 is held to the
 * amount about to be approved.
 */
const list = handler(async (req, res) => {
  const employee = await loadEmployee(req.params.id);
  const showsPay = seesPay(req);
  const exclude = objectId(req.query.exclude) ? req.query.exclude : null;
  const amount = num(req.query.amount, { min: 0, max: 1_000_000 });
  const { advances, progress, pay, settings, terms } = await situation(req, employee, { exclude, amount });
  const out = {
    advances: advances.map((a) => advanceRow(a, progress.get(String(a._id)), showsPay)),
    terms,
    currency: currency(),
  };
  if (showsPay) {
    out.first_month = await firstOpenMonth(monthOf(today()));
    out.basic = pay ? r2(pay.basic) : null;
    // About what payroll may take a month: the advance limit of this month's pay.
    out.monthly_limit = pay ? r2((payroll.monthlyTotal(pay) * (settings.payroll.maxLoanPercent || 10)) / 100) : null;
    out.limit_percent = settings.payroll.maxLoanPercent || 10;
  }
  res.json(out);
});

// --------------------------------------------------------------- request --

/**
 * POST /staff/:id/advances { amount, requested_on }
 *
 * Records the request and prints its form. The terms are not enforced here:
 * the person asked, and the form is what they sign. They are enforced when
 * a manager approves.
 */
const create = handler(async (req, res) => {
  const employee = await loadEmployee(req.params.id);
  if (employee.status === "left") throw refuse(409, "LEFT", "This person has left");
  const amount = num(req.body?.amount, { min: 1, max: 1_000_000 });
  if (amount === null) throw refuse(400, "BAD_AMOUNT", "Give the amount asked for");
  const day = today();
  const requestedOn = req.body?.requested_on ? req.body.requested_on : day;
  if (!isDay(requestedOn) || requestedOn > day) throw refuse(400, "BAD_DATE", "Give the day the person asked, today or before");
  const settings = await getSettings();
  if (!settings.company.legalName) {
    throw refuse(409, "COMPANY_MISSING", "Fill in the company details in Settings first: the form names the employer");
  }

  const { advance, form } = await createRequest({ employee, settings, amount, requestedOn, by: actorName(req) });
  const refNo = advance.refNo;
  await audit(req, "advance.requested", { employee, subject: refNo, detail: { amount: advance.amount, requested_on: requestedOn } });

  const now = await situation(req, employee, { exclude: advance._id, amount: advance.amount });
  res.status(201).json({
    advance: advanceRow(advance, null, seesPay(req)),
    form_id: String(form._id),
    terms: now.terms,
  });
});

// -------------------------------------------------------------- decision --

/**
 * POST /advances/:id/decision
 *   { action: "approve", amount, first_month, per_month, exception, note }
 *   { action: "refuse", note }
 *   { action: "cancel", note }   the person withdrew it
 */
const decide = handler(async (req, res) => {
  const advance = await loadAdvance(req.params.id);
  const action = req.body?.action;
  if (!["approve", "refuse", "cancel"].includes(action)) throw refuse(400, "BAD_ACTION", "Approve, refuse or cancel");
  if (action !== "cancel" && !mayDecide(req)) {
    throw refuse(403, "NOT_ALLOWED", "Only an HR manager or a finance admin approves or refuses a salary advance");
  }
  if (advance.status !== "requested") throw refuse(409, "DECIDED", "This request has already been decided");
  const employee = await loadEmployee(String(advance.employee));
  const note = text(req.body?.note);

  if (action === "cancel" || action === "refuse") {
    if (action === "refuse" && !note) throw refuse(400, "MISSING", "Say why it is refused");
    await claim(advance, { status: action === "cancel" ? "cancelled" : "refused", decisionNote: note, ...decidedBy(req) });
    if (action === "refuse") {
      await stampDecision(advance);
      await tellTechnicianAboutAdvance(advance, req);
    }
    await audit(req, action === "cancel" ? "advance.cancelled" : "advance.refused", { employee, subject: advance.refNo, detail: { note } });
    return res.json({ advance: advanceRow(advance, null, mayDecide(req)) });
  }

  // Approve: the form's terms hold.
  if (employee.status === "left") throw refuse(409, "LEFT", "This person has left");
  const amount = req.body?.amount === undefined || req.body?.amount === "" ? advance.amount : num(req.body.amount, { min: 1, max: 1_000_000 });
  if (amount === null) throw refuse(400, "BAD_AMOUNT", "Give the amount approved");
  if (amount > advance.amount) throw refuse(400, "BAD_AMOUNT", "The approved amount cannot be more than was asked for");
  const exception = req.body?.exception === true || req.body?.exception === "true";
  if (exception && !note) throw refuse(400, "MISSING", "An exception needs a note saying why");

  const { terms, pay } = await situation(req, employee, { exclude: advance._id, amount });
  const failed = (key) => terms.find((t) => t.key === key && !t.ok);
  for (const key of ["service", "confirmed"]) {
    if (failed(key)) throw refuse(409, "NOT_ELIGIBLE", `${failed(key).text} (term 1)`);
  }
  if (!pay) throw refuse(409, "NO_PAY", "There is no salary on this staff file yet");
  if (failed("amount")) throw refuse(409, "OVER_LIMIT", `${failed("amount").text}: an advance cannot be more (term 2)`);
  if (failed("one_at_a_time") && !exception) {
    throw refuse(409, "OUTSTANDING", `${failed("one_at_a_time").text} (term 4)`);
  }

  const firstMonth = isMonth(req.body?.first_month) ? req.body.first_month : await firstOpenMonth(monthOf(today()));
  if (firstMonth < monthOf(advance.requestedOn)) throw refuse(400, "BAD_MONTH", "It cannot come off pay before the month it was asked for");
  const lastDay = dayOf(employee.lastWorkingDay);
  if (lastDay && firstMonth > monthOf(lastDay)) {
    throw refuse(400, "BAD_MONTH", `The last working day is ${longDay(lastDay)}: it has to start coming off pay by then`);
  }
  await payroll.assertMonthOpen(firstMonth);
  const perMonth = req.body?.per_month === undefined || req.body?.per_month === "" || req.body?.per_month === null
    ? 0
    : num(req.body.per_month, { min: 0, max: 1_000_000 });
  if (perMonth === null) throw refuse(400, "BAD_AMOUNT", "Give the monthly instalment, or leave it empty");

  await claim(advance, {
    status: "approved",
    approvedAmount: r2(amount),
    firstMonth,
    perMonth: r2(perMonth),
    exception: exception && Boolean(failed("one_at_a_time")),
    decisionNote: note,
    ...decidedBy(req),
  });
  await HrPayItem.create({
    countryCode: cc(),
    employee: employee._id,
    month: firstMonth,
    kind: "deduction",
    label: `Salary advance ${advance.refNo}`,
    amount: advance.approvedAmount,
    reasonCode: "04",
    note: "",
    advance: advance._id,
    perMonth: advance.perMonth,
    createdBy: actorName(req),
  });
  await audit(req, "advance.approved", {
    employee,
    subject: advance.refNo,
    detail: { amount: advance.approvedAmount, first_month: firstMonth, per_month: advance.perMonth, exception: advance.exception, note },
  });
  await payroll.refreshDraft(firstMonth);
  await stampDecision(advance);
  await tellTechnicianAboutAdvance(advance, req);
  const progress = await progressOf([advance]);
  res.json({ advance: advanceRow(advance, progress.get(String(advance._id)), mayDecide(req)) });
});

// ---------------------------------------------------------------- settle --

/**
 * POST /advances/:id/settle { note }
 *
 * What is still owed was paid back another way (in cash) or written off:
 * nothing more comes off pay for it.
 */
const settle = handler(async (req, res) => {
  const advance = await loadAdvance(req.params.id);
  const note = text(req.body?.note);
  if (!note) throw refuse(400, "MISSING", "Say how the rest was settled: paid back in cash, or written off");
  if (advance.status !== "approved") throw refuse(409, "NOT_APPROVED", "Only an approved advance is paid back");
  const progress = (await progressOf([advance])).get(String(advance._id));
  if (!progress || progress.remaining <= 0) throw refuse(409, "REPAID", "Nothing is owed on this advance");
  const open = await HrPayItem.find({ advance: advance._id, lockedIn: null });
  for (const month of [...new Set(open.map((i) => i.month))]) await payroll.assertMonthOpen(month);
  await HrPayItem.deleteMany({ _id: { $in: open.map((i) => i._id) } });
  advance.settled = { amount: progress.remaining, note, by: actorName(req), at: new Date() };
  await advance.save();
  const employee = await HrEmployee.findById(advance.employee).lean();
  await audit(req, "advance.settled", { employee, subject: advance.refNo, detail: { amount: progress.remaining, note } });
  for (const month of [...new Set(open.map((i) => i.month))]) await payroll.refreshDraft(month);
  const after = await progressOf([advance]);
  res.json({ advance: advanceRow(advance, after.get(String(advance._id)), seesPay(req)) });
});

/** The requests waiting for a manager, for the HR home. */
async function waiting() {
  const rows = await HrAdvance.find({ status: "requested" }).sort({ requestedOn: 1 }).select("employee refNo requestedOn").lean();
  return rows;
}

module.exports = { list, create, decide, settle, waiting, progressOf, longMonth, advanceRow, situation, loadAdvance, loadEmployee, firstOpenMonth };
