/**
 * Payroll, for HR and for finance.
 *
 * HR (manager) starts a month, checks it and sends it to finance. Finance
 * (a finance admin, in the finance portal) approves it, which locks it, or
 * sends it back with a note. Finance marks it paid once the bank file has
 * gone. Every look at a payroll or a payslip is in the audit log.
 */
const { HrEmployee, HrPayItem, HrPayrollRun, HrPayslip } = require("../../../../clicks-shared/models");
const { DEDUCTION_REASONS } = require("../../../../clicks-shared/models/HrPayItem");
const { str, num, objectId } = require("../../../../clicks-shared/utils/coerce");
const {
  handler,
  refuse,
  audit,
  actorName,
  cc,
  r2,
  today,
  isMonth,
  monthOf,
  shiftMonth,
  getSettings,
} = require("../../services/hr/common");
const payroll = require("../../services/hr/payroll");

const text = (value, maxLength = 300) => str(value, { maxLength }).trim();

const runRow = (run) => ({
  id: String(run._id),
  month: run.month,
  status: run.status,
  currency: run.currency,
  totals: run.totals,
  warnings: (run.warnings || []).length,
  calculated_at: run.calculatedAt,
  locked_at: run.lockedAt,
  paid_at: run.paidAt,
  history: (run.history || []).map((h) => ({ action: h.action, by: h.by, at: h.at, note: h.note })),
});

const sumOf = (lines, ...codes) => r2(lines.filter((l) => codes.includes(l.code)).reduce((sum, l) => sum + l.amount, 0));

function slipRow(slip, before, hasPrevious = true) {
  const row = {
    id: String(slip._id),
    employee_id: String(slip.employee),
    name: slip.snapshot?.name || "",
    staff_no: slip.snapshot?.staffNo || "",
    job_title: slip.snapshot?.jobTitle || "",
    kind: slip.snapshot?.kind || "",
    basic: sumOf(slip.earnings, "BASIC"),
    allowances: sumOf(slip.earnings, "ALLOWANCE"),
    commission: sumOf(slip.earnings, "COMMISSION"),
    extra: sumOf(slip.earnings, "ADDITION", "END_OF_SERVICE", "LEAVE_PAY"),
    deductions: slip.totalDeductions,
    reasons: [...new Set(slip.deductions.map((l) => payroll.REASON_LABELS[l.reasonCode] || "").filter(Boolean))],
    net: slip.net,
    warnings: slip.warnings || [],
    final: Boolean(slip.snapshot?.lastWorkingDay),
  };
  row.change = before === undefined ? null : r2(slip.net - before);
  // "New" only means something when there is a month before to compare with.
  row.is_new = hasPrevious && before === undefined;
  return row;
}

async function loadRun(id) {
  const run = objectId(id) ? await HrPayrollRun.findById(id) : null;
  if (!run) throw refuse(404, "NOT_FOUND", "That payroll was not found");
  return run;
}

/** A run with its people, and last month's to compare with. */
async function runDetail(run) {
  const previous = await HrPayrollRun.findOne({ month: shiftMonth(run.month, -1) }).lean();
  const [slips, before] = await Promise.all([
    HrPayslip.find({ run: run._id }).sort({ "snapshot.name": 1 }).lean(),
    previous ? HrPayslip.find({ run: previous._id }).select("employee net").lean() : [],
  ]);
  const beforeOf = new Map(before.map((s) => [String(s.employee), s.net]));
  return {
    run: runRow(run),
    people: slips.map((slip) => slipRow(slip, previous ? beforeOf.get(String(slip.employee)) : undefined, Boolean(previous))),
    // The bank file only carries people who are owed something.
    not_in_bank_file: slips.filter((slip) => !(slip.net > 0)).length,
    warnings: run.warnings || [],
    previous: previous ? { month: previous.month, totals: previous.totals, status: previous.status } : null,
  };
}

// --------------------------------------------------------------------- HR --

/** GET /payroll */
const listRuns = handler(async (req, res) => {
  const runs = await HrPayrollRun.find({}).sort({ month: -1 }).limit(36).lean();
  const settings = await getSettings();
  const thisMonth = monthOf(today());
  await audit(req, "payroll.list_viewed", { subject: "Payroll" });
  res.json({
    runs: runs.map(runRow),
    this_month: thisMonth,
    can_start: [thisMonth, shiftMonth(thisMonth, -1)].filter((m) => !runs.some((r) => r.month === m)),
    commission_percent: settings.payroll.commissionPercent,
    reasons: payroll.REASON_LABELS,
  });
});

/** POST /payroll/runs { month } */
const startRun = handler(async (req, res) => {
  const month = req.body?.month;
  if (!isMonth(month)) throw refuse(400, "BAD_MONTH", "Pick the month to pay");
  if (month > monthOf(today())) throw refuse(400, "FUTURE", "A month cannot be paid before it starts");
  let run;
  try {
    run = await HrPayrollRun.create({ countryCode: cc(), month, history: [{ action: "started", by: actorName(req) }] });
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, "EXISTS", "That month's payroll has already been started");
    throw err;
  }
  await payroll.recalculate(run);
  await audit(req, "payroll.started", { subject: month });
  res.status(201).json(await runDetail(run));
});

/** GET /payroll/runs/:id */
const readRun = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  await audit(req, "payroll.viewed", { subject: run.month });
  res.json(await runDetail(run));
});

/** POST /payroll/runs/:id/recalculate */
const recalculate = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  await payroll.recalculate(run);
  await audit(req, "payroll.recalculated", { subject: run.month });
  res.json(await runDetail(run));
});

/** POST /payroll/runs/:id/submit: send to finance. */
const submit = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status !== "draft") throw refuse(409, "WRONG_STEP", "This payroll has already been sent");
  await payroll.recalculate(run);
  if (!run.totals.people) throw refuse(409, "EMPTY", "There is nobody to pay in this month");
  run.status = "review";
  run.history.push({ action: "sent_to_finance", by: actorName(req), note: text(req.body?.note) });
  await run.save();
  await audit(req, "payroll.sent_to_finance", { subject: run.month, detail: run.totals });
  res.json(await runDetail(run));
});

/** POST /payroll/runs/:id/withdraw: take it back from finance. */
const withdraw = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status !== "review") throw refuse(409, "WRONG_STEP", "Only a payroll that is with finance can be taken back");
  run.status = "draft";
  run.history.push({ action: "taken_back", by: actorName(req), note: text(req.body?.note) });
  await run.save();
  await audit(req, "payroll.taken_back", { subject: run.month });
  res.json(await runDetail(run));
});

/** DELETE /payroll/runs/:id: a draft only. */
const removeRun = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status !== "draft") throw refuse(409, "RUN_LOCKED", "Only a draft can be removed");
  await HrPayslip.deleteMany({ run: run._id });
  await run.deleteOne();
  await audit(req, "payroll.draft_removed", { subject: run.month });
  res.json({ ok: true });
});

async function sendBankFile(req, res, run) {
  if (run.status !== "approved") throw refuse(409, "NOT_APPROVED", "The bank file is made once finance has approved the payroll");
  const file = await payroll.bankFile(run);
  await audit(req, "payroll.bank_file", { subject: run.month, detail: { file: file.name } });
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${file.name}"`,
    "Cache-Control": "private, no-store",
  });
  res.send(file.csv);
}

/** GET /payroll/runs/:id/bank-file */
const bankFile = handler(async (req, res) => sendBankFile(req, res, await loadRun(req.params.id)));

async function sendSummary(req, res, run) {
  const file = await payroll.summaryFile(run);
  await audit(req, "payroll.summary_file", { subject: run.month, detail: { file: file.name, people: file.people } });
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${file.name}"`,
    "Cache-Control": "private, no-store",
  });
  res.send(file.csv);
}

/** GET /payroll/runs/:id/summary : the month as one sheet, at any step. */
const summary = handler(async (req, res) => sendSummary(req, res, await loadRun(req.params.id)));

/** The company details printed at the top of every HR document. */
function letterhead(settings) {
  return {
    legal_name: settings.company.legalName,
    legal_name_ar: settings.company.legalNameAr,
    registration_no: settings.company.registrationNo,
    address_lines: settings.company.addressLines,
    email: settings.company.email,
    website: settings.company.website,
    phone: settings.company.phone,
    footer_name: settings.company.footerName,
    signatory_name: settings.signatory.name,
    signatory_title: settings.signatory.title,
  };
}

/** One payslip as the payslip page prints it. */
const slipDetail = (slip) => ({
  id: String(slip._id),
  month: slip.month,
  employee_id: String(slip.employee),
  snapshot: slip.snapshot,
  earnings: slip.earnings,
  deductions: slip.deductions.map((l) => ({ ...l, reason: payroll.REASON_LABELS[l.reasonCode] || "" })),
  total_earnings: slip.totalEarnings,
  total_deductions: slip.totalDeductions,
  net: slip.net,
  days: slip.days,
  commission: { percent: slip.commission?.percent || 0, profit: slip.commission?.profit || 0, jobs: (slip.commission?.jobs || []).length },
  carried: slip.carried || [],
  leaving: slip.leaving || null,
});

const slipRun = (run) => (run ? { id: String(run._id), status: run.status, paid_at: run.paidAt, locked_at: run.lockedAt } : null);

/** GET /payroll/payslips/:id */
const readPayslip = handler(async (req, res) => {
  const slip = objectId(req.params.id) ? await HrPayslip.findById(req.params.id).lean() : null;
  if (!slip) throw refuse(404, "NOT_FOUND", "That payslip was not found");
  const [run, settings] = await Promise.all([HrPayrollRun.findById(slip.run).lean(), getSettings()]);
  await audit(req, "payslip.viewed", { employee: slip.employee, subject: `${slip.snapshot?.name || ""} ${slip.month}` });
  res.json({ payslip: slipDetail(slip), run: slipRun(run), company: letterhead(settings) });
});

/** GET /payroll/runs/:id/payslips : every payslip of the month, to print in one go. */
const readPayslips = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  const [slips, settings] = await Promise.all([
    HrPayslip.find({ run: run._id }).sort({ "snapshot.name": 1 }).lean(),
    getSettings(),
  ]);
  await audit(req, "payslips.viewed_all", { subject: run.month, detail: { payslips: slips.length } });
  res.json({ month: run.month, payslips: slips.map(slipDetail), run: slipRun(run), company: letterhead(settings) });
});

// ------------------------------------------------------------- pay items --

const itemRow = (item, employee) => ({
  id: String(item._id),
  employee_id: String(item.employee),
  name: employee?.name || "",
  month: item.month,
  kind: item.kind,
  label: item.label,
  amount: item.amount,
  reason_code: item.reasonCode,
  reason: payroll.REASON_LABELS[item.reasonCode] || "",
  note: item.note,
  carried_from: item.carriedFrom,
  advance_id: item.advance ? String(item.advance) : null,
  locked: Boolean(item.lockedIn),
  by: item.createdBy,
});

/** GET /payroll/items?month=YYYY-MM */
const listItems = handler(async (req, res) => {
  const month = isMonth(req.query.month) ? req.query.month : monthOf(today());
  const items = await HrPayItem.find({ month }).sort({ createdAt: 1 }).lean();
  const employees = await HrEmployee.find({ _id: { $in: items.map((i) => i.employee) } }).select("name").lean();
  const employeeOf = new Map(employees.map((e) => [String(e._id), e]));
  res.json({ month, items: items.map((i) => itemRow(i, employeeOf.get(String(i.employee)))), reasons: payroll.REASON_LABELS });
});

/** POST /payroll/items { employee_id, month, kind, label, amount, reason_code, note } */
const addItem = handler(async (req, res) => {
  const employee = objectId(req.body?.employee_id) ? await HrEmployee.findById(req.body.employee_id).lean() : null;
  if (!employee) throw refuse(404, "NOT_FOUND", "Pick the person");
  const { month, kind } = req.body || {};
  if (!isMonth(month)) throw refuse(400, "BAD_MONTH", "Pick the month");
  if (!["addition", "deduction"].includes(kind)) throw refuse(400, "BAD_KIND", "Pick an addition or a deduction");
  const label = text(req.body?.label, 120);
  const amount = num(req.body?.amount, { min: 0.01, max: 10_000_000 });
  if (!label || amount === null) throw refuse(400, "MISSING", "Give what it is for and the amount");
  let reasonCode = "";
  const note = text(req.body?.note);
  if (kind === "deduction") {
    reasonCode = text(req.body?.reason_code, 2);
    if (!DEDUCTION_REASONS.includes(reasonCode)) throw refuse(400, "BAD_REASON", "Pick the bank's reason for the deduction");
    if (reasonCode === "99" && !note) throw refuse(400, "MISSING", "A deduction for another reason needs a note");
  }
  await payroll.assertMonthOpen(month);
  const item = await HrPayItem.create({
    countryCode: cc(),
    employee: employee._id,
    month,
    kind,
    label,
    amount: r2(amount),
    reasonCode,
    note,
    createdBy: actorName(req),
  });
  await audit(req, "pay_item.added", { employee, detail: { month, kind, label, amount: item.amount, reason_code: reasonCode } });
  await payroll.refreshDraft(month);
  res.status(201).json({ item: itemRow(item, employee) });
});

/** DELETE /payroll/items/:id */
const removeItem = handler(async (req, res) => {
  const item = objectId(req.params.id) ? await HrPayItem.findById(req.params.id) : null;
  if (!item) throw refuse(404, "NOT_FOUND", "That item was not found");
  if (item.advance) {
    throw refuse(409, "ADVANCE", "This pays back a salary advance: settle it on the staff file, under Advances");
  }
  await payroll.assertMonthOpen(item.month);
  await item.deleteOne();
  await audit(req, "pay_item.removed", { employee: item.employee, detail: { month: item.month, label: item.label, amount: item.amount } });
  await payroll.refreshDraft(item.month);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- finance --

/** GET /api/finance/payroll */
const financeList = handler(async (req, res) => {
  const runs = await HrPayrollRun.find({ status: { $in: ["review", "approved"] } }).sort({ month: -1 }).limit(36).lean();
  res.json({ runs: runs.map(runRow) });
});

/** GET /api/finance/payroll/:id */
const financeRead = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status === "draft") throw refuse(404, "NOT_FOUND", "That payroll has not been sent to finance");
  await audit(req, "payroll.viewed", { subject: run.month });
  res.json(await runDetail(run));
});

/** POST /api/finance/payroll/:id/approve */
const financeApprove = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status === "approved") return res.json(await runDetail(run));
  if (run.status !== "review") throw refuse(409, "WRONG_STEP", "HR has not sent this payroll yet");
  await payroll.lock(run, actorName(req));
  await audit(req, "payroll.approved", { subject: run.month, detail: run.totals });
  res.json(await runDetail(run));
});

/** POST /api/finance/payroll/:id/return { note } */
const financeReturn = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status !== "review") throw refuse(409, "WRONG_STEP", "Only a payroll waiting for approval can be sent back");
  const note = text(req.body?.note);
  if (!note) throw refuse(400, "MISSING", "Tell HR what to change");
  run.status = "draft";
  run.history.push({ action: "sent_back", by: actorName(req), note });
  await run.save();
  await audit(req, "payroll.sent_back", { subject: run.month, detail: { note } });
  res.json({ run: runRow(run) });
});

/** POST /api/finance/payroll/:id/paid */
const financePaid = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status !== "approved") throw refuse(409, "NOT_APPROVED", "Approve the payroll first");
  if (!run.paidAt) {
    run.paidAt = new Date();
    run.history.push({ action: "paid", by: actorName(req) });
    await run.save();
    await audit(req, "payroll.paid", { subject: run.month });
  }
  res.json(await runDetail(run));
});

/** GET /api/finance/payroll/:id/bank-file */
const financeBankFile = handler(async (req, res) => sendBankFile(req, res, await loadRun(req.params.id)));

/** GET /api/finance/payroll/:id/summary */
const financeSummary = handler(async (req, res) => {
  const run = await loadRun(req.params.id);
  if (run.status === "draft") throw refuse(404, "NOT_FOUND", "That payroll has not been sent to finance");
  return sendSummary(req, res, run);
});

module.exports = {
  listRuns,
  startRun,
  readRun,
  recalculate,
  submit,
  withdraw,
  removeRun,
  bankFile,
  summary,
  readPayslip,
  readPayslips,
  listItems,
  addItem,
  removeItem,
  financeList,
  financeRead,
  financeApprove,
  financeReturn,
  financePaid,
  financeBankFile,
  financeSummary,
  letterhead,
  runRow,
};
