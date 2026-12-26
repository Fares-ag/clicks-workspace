/**
 * Finance portal: salary advances technicians asked for in the app. HR has
 * the same requests; whoever answers first decides (owner, Dec 2026). The
 * answer itself is the HR portal's own code, so the rules cannot differ.
 *
 * A request shows the person's basic salary, so opening and answering one is
 * for finance's "admin" role. Every finance user sees the list and can
 * record the money they sent.
 */
const { HrAdvance, HrEmployee, HrIssuedDocument, JobPapersSetting } = require("../../../clicks-shared/models");
const { progressOf } = require("../../../clicks-shared/services/salaryAdvances");
const { isDay } = require("../../../clicks-shared/services/jobPapers");
const { handler, refuse, audit, actorName, r2, today, currency } = require("../services/hr/common");
const { monthOf } = require("../services/hr/common");
const payroll = require("../services/hr/payroll");
const { financeRoleOf } = require("../middleware/authenticateFinance");
const { num, objectId, str } = require("../../../clicks-shared/utils/coerce");
const hr = require("./hr/advanceController");
const { tellTechnicianAboutAdvance } = require("../services/papers/tell");

const METHODS = ["fawran", "bank_transfer", "cash"];
const MINE = { technician: { $ne: null } };

async function rowsOf(advances) {
  const [people, progress] = await Promise.all([
    HrEmployee.find({ _id: { $in: advances.map((a) => a.employee) } }).select("name staffNo").lean(),
    progressOf(advances),
  ]);
  const byId = new Map(people.map((p) => [String(p._id), p]));
  return advances.map((a) => {
    const p = progress.get(String(a._id));
    return {
      id: String(a._id),
      ref_no: a.refNo,
      form_id: a.form ? String(a.form) : null,
      name: byId.get(String(a.employee))?.name || "",
      technician_id: a.technician ? String(a.technician) : null,
      amount: a.amount,
      asked_at: a.createdAt,
      requested_on: a.requestedOn,
      source: a.source || "hr",
      status: a.status,
      approved_amount: a.status === "approved" ? a.approvedAmount : null,
      decided_by: a.decidedBy || "",
      decided_in: a.decidedIn || (a.decidedAt ? "hr" : ""),
      decided_at: a.decidedAt,
      note: a.decisionNote || "",
      first_month: a.firstMonth || null,
      remaining: p?.remaining ?? null,
      state: p?.state || a.status,
      paid: a.paid?.at ? { day: a.paid.day, method: a.paid.method, reference: a.paid.reference || "", by: a.paid.by } : null,
    };
  });
}

const list = handler(async (req, res) => {
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const limit = 25;
  const [waiting, setting, approved] = await Promise.all([
    HrAdvance.countDocuments({ ...MINE, status: "requested" }),
    JobPapersSetting.findOne({}).select("salary_advance").lean(),
    HrAdvance.find({ ...MINE, status: "approved" }).lean(),
  ]);
  const progress = await progressOf(approved);
  const rows = await HrAdvance.aggregate([
    { $match: MINE },
    {
      $addFields: {
        _order: {
          $switch: {
            branches: [
              { case: { $eq: ["$status", "requested"] }, then: 0 },
              { case: { $and: [{ $eq: ["$status", "approved"] }, { $eq: [{ $ifNull: ["$paid.at", null] }, null] }] }, then: 1 },
            ],
            default: 2,
          },
        },
      },
    },
    { $sort: { _order: 1, createdAt: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
  ]);
  res.json({
    enabled: Boolean(setting?.salary_advance),
    can_decide: financeRoleOf(req) === "admin",
    currency: currency(),
    rows: await rowsOf(rows),
    total: await HrAdvance.countDocuments(MINE),
    page,
    limit,
    summary: {
      waiting,
      to_send: approved.filter((a) => !a.paid?.at).length,
      being_paid_back: r2(approved.reduce((n, a) => n + (a.paid?.at ? progress.get(String(a._id))?.remaining || 0 : 0), 0)),
    },
  });
});

const adminOnly = (req) => {
  if (financeRoleOf(req) !== "admin") {
    throw refuse(403, "NOT_ALLOWED", "A request shows a salary, so only a finance admin can open and answer it");
  }
};

/** GET /:id : the request with the form's terms, for the amount about to be approved. */
const one = handler(async (req, res) => {
  adminOnly(req);
  const advance = await hr.loadAdvance(req.params.id);
  const employee = await hr.loadEmployee(String(advance.employee));
  const amount = num(req.query.amount, { min: 0, max: 1_000_000 }) ?? advance.amount;
  const { terms, pay, settings } = await hr.situation(req, employee, { exclude: String(advance._id), amount });
  const [row] = await rowsOf([advance.toObject()]);
  await audit(req, "advance.viewed", { employee, subject: advance.refNo });
  res.json({
    advance: row,
    employee: { name: employee.name, staff_no: employee.staffNo },
    terms,
    basic: pay ? r2(pay.basic) : null,
    monthly_limit: pay ? r2((payroll.monthlyTotal(pay) * (settings.payroll.maxLoanPercent || 10)) / 100) : null,
    first_month: await hr.firstOpenMonth(monthOf(today())),
    currency: currency(),
  });
});

const decide = async (req, res) => {
  if (financeRoleOf(req) !== "admin") {
    return res.status(403).json({ code: "NOT_ALLOWED", message: "Only a finance admin can approve or refuse a salary advance" });
  }
  if (!["approve", "refuse"].includes(req.body?.action)) {
    return res.status(400).json({ code: "BAD_ACTION", message: "Approve or refuse" });
  }
  return hr.decide(req, res);
};

/** POST /:id/paid { method, date, reference } : the money was given. */
const markPaid = handler(async (req, res) => {
  const id = objectId(req.params.id);
  if (!id) throw refuse(404, "NOT_FOUND", "That salary advance was not found");
  const method = str(req.body?.method).trim();
  if (!METHODS.includes(method)) throw refuse(400, "BAD_METHOD", "Choose how the money was sent");
  const day = req.body?.date || today();
  if (!isDay(day) || day > today()) throw refuse(400, "BAD_DATE", "Enter the day it was sent, today or before");
  const reference = str(req.body?.reference, { maxLength: 60 }).trim();
  const paid = { day, method, reference, by: actorName(req), at: new Date() };
  const advance = await HrAdvance.findOneAndUpdate(
    { _id: id, status: "approved", $or: [{ "paid.at": null }, { "paid.at": { $exists: false } }] },
    { $set: { paid } },
    { new: true, runValidators: true }
  ).lean();
  if (!advance) throw refuse(409, "NOT_TO_SEND", "Only an approved advance that was not sent yet can be marked as sent");
  await audit(req, "advance.paid", { employee: advance.employee, subject: advance.refNo, detail: { amount: advance.approvedAmount, method, day, reference } });
  await tellTechnicianAboutAdvance(advance, req, { paid: true });
  const [row] = await rowsOf([advance]);
  res.json({ advance: row });
});

/** GET /:id/form : the signed form, as every portal prints it. */
const form = handler(async (req, res) => {
  const advance = await hr.loadAdvance(req.params.id);
  const letter = advance.form ? await HrIssuedDocument.findById(advance.form).lean() : null;
  if (!letter) throw refuse(404, "NOT_FOUND", "This advance has no form");
  await audit(req, "advance.form_viewed", { employee: advance.employee, subject: advance.refNo });
  res.json({ form: { ref_no: letter.refNo, data: letter.data, issued_at: letter.issuedAt } });
});

module.exports = { list, one, decide, markPaid, form };
