/**
 * Salary advances: the rules and the form, in one place for the HR portal,
 * finance and the technician app, so all three give the same answer.
 *
 * The form's five terms are what a request is held to:
 *   1. only a confirmed employee with three months of continuous service;
 *   2. at most one month's basic salary;
 *   3. paid back by deduction from the monthly salary until repaid;
 *   4. one advance at a time, unless the company decides otherwise;
 *   5. what is still owed when someone leaves comes off the final pay.
 */
const HrEmployee = require("../models/HrEmployee");
const HrCompensation = require("../models/HrCompensation");
const HrDocument = require("../models/HrDocument");
const HrIssuedDocument = require("../models/HrIssuedDocument");
const HrAdvance = require("../models/HrAdvance");
const HrPayItem = require("../models/HrPayItem");
const HrPayslip = require("../models/HrPayslip");
const HrPayrollRun = require("../models/HrPayrollRun");
const HrSettings = require("../models/HrSettings");
const { nextSequence } = require("./sequence");
const { currentCountryCode, currentCurrency, currentTimezone } = require("../utils/countryContext");
const { officialIdentity } = require("../utils/staffIdentity");
const { ADVANCE_FORM_VERSION, ADVANCE_FORM_WORDING } = require("../constants/advanceForm");

/** Term 1: months of continuous service before an advance. */
const SERVICE_MONTHS = 3;

const r2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const cc = () => currentCountryCode() || "QA";
const currency = () => currentCurrency("QAR");
const sum = (list, pick) => r2(list.reduce((total, x) => total + (Number(pick(x)) || 0), 0));

/** The calendar day an instant falls on in the country, or null. */
function dayOf(date) {
  if (!date) return null;
  const at = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: currentTimezone("Asia/Qatar"),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
const today = () => dayOf(new Date());

const longDay = (day) =>
  day ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)) : "";

/** The same day n calendar months later (the 31st becomes the month's last day). */
function addMonths(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

/** Confirmed: no probation on the file, probation over, or passed early. */
function confirmed(employee, day) {
  const end = dayOf(employee.probationEnd);
  if (!end || end < day) return true;
  return employee.probation?.outcome === "passed" && dayOf(employee.probation.end) === end;
}

/** The pay in force on a day: the newest row that starts on or before it. */
function payOn(rows, day) {
  let found = null;
  for (const row of rows) {
    if (dayOf(row.effectiveFrom) <= day) found = row;
    else break;
  }
  return found;
}
const monthlyTotal = (pay) => (pay ? pay.basic + (pay.allowances || []).reduce((total, a) => total + a.amount, 0) : 0);
const payRowsOf = (employeeId) => HrCompensation.find({ employee: employeeId }).sort({ effectiveFrom: 1, createdAt: 1 }).lean();

/** The company as the form's letterhead prints it. */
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

/**
 * Each approved advance's repayment: what came off pay in the months finance
 * approved, what is still owed, and the next deduction waiting in payroll.
 */
async function progressOf(advances) {
  const approved = advances.filter((a) => a.status === "approved");
  const out = new Map();
  if (!approved.length) return out;
  const ids = approved.map((a) => a._id);
  const [slips, open] = await Promise.all([
    HrPayslip.find({ "deductions.advance": { $in: ids } }).select("run deductions").lean(),
    HrPayItem.find({ advance: { $in: ids }, lockedIn: null }).sort({ month: 1, createdAt: 1 }).lean(),
  ]);
  const lockedRuns = new Set(
    (await HrPayrollRun.find({ _id: { $in: [...new Set(slips.map((s) => String(s.run)))] }, status: "approved" }).select("_id").lean()).map((r) =>
      String(r._id)
    )
  );
  for (const advance of approved) {
    const key = String(advance._id);
    const lines = slips
      .filter((s) => lockedRuns.has(String(s.run)))
      .flatMap((s) => s.deductions)
      .filter((line) => line.advance && String(line.advance) === key);
    const deducted = sum(lines, (l) => l.amount);
    const settled = r2(advance.settled?.amount || 0);
    const remaining = Math.max(0, r2(advance.approvedAmount - deducted - settled));
    const next = open.find((item) => String(item.advance) === key);
    out.set(key, {
      deducted,
      remaining,
      next: remaining > 0 && next ? { month: next.month, amount: r2(next.amount) } : null,
      state: remaining > 0 ? "repaying" : settled > 0 ? "settled" : "repaid",
    });
  }
  return out;
}

/**
 * The form's terms against the person today: each { key, ok, text }.
 * `others` are the person's other requests and advances, with their progress.
 */
function termsFor(employee, { day, others, progress, pay, amount = null, showsPay }) {
  const checks = [];
  const started = dayOf(employee.startDate);
  if (!started) {
    checks.push({ key: "service", ok: false, text: "No start date on the staff file: three months of service cannot be checked" });
  } else {
    const from = addMonths(started, SERVICE_MONTHS);
    checks.push(
      from <= day
        ? { key: "service", ok: true, text: `Joined on ${longDay(started)}: more than three months of service` }
        : { key: "service", ok: false, text: `Joined on ${longDay(started)}: three months of service on ${longDay(from)}` }
    );
  }
  const end = dayOf(employee.probationEnd);
  checks.push(
    confirmed(employee, day)
      ? { key: "confirmed", ok: true, text: end ? "Confirmed: probation is over" : "Confirmed: no probation on the file" }
      : { key: "confirmed", ok: false, text: `On probation until ${longDay(end)}: only a confirmed employee can have an advance` }
  );
  if (showsPay) {
    if (!pay) {
      checks.push({ key: "amount", ok: false, text: "No salary on the staff file: an advance is at most one month's basic salary" });
    } else {
      const basic = r2(pay.basic);
      const over = amount !== null && amount > basic;
      checks.push({
        key: "amount",
        ok: !over,
        text: over
          ? `More than one month's basic salary (${currency()} ${basic.toLocaleString("en-GB")})`
          : `At most one month's basic salary: ${currency()} ${basic.toLocaleString("en-GB")}`,
      });
    }
  }
  const owing = others.filter((a) => a.status === "approved" && (progress.get(String(a._id))?.remaining || 0) > 0);
  const waiting = others.filter((a) => a.status === "requested");
  if (owing.length) {
    checks.push({
      key: "one_at_a_time",
      ok: false,
      text: `${owing.map((a) => a.refNo).join(", ")} ${owing.length === 1 ? "is" : "are"} still being paid back: another advance only at the company's discretion`,
    });
  } else if (waiting.length) {
    checks.push({ key: "one_at_a_time", ok: false, text: `${waiting.map((a) => a.refNo).join(", ")} ${waiting.length === 1 ? "is" : "are"} still waiting for a decision` });
  } else {
    checks.push({ key: "one_at_a_time", ok: true, text: "No other advance being paid back" });
  }
  return checks;
}

// Production runs with autoIndex off; the HR portal builds the HR indexes on
// its own first use, which may be after the first request from the app.
let indexesReady = null;
function ensureAdvanceIndexes() {
  if (!indexesReady) {
    indexesReady = Promise.all([HrAdvance.createIndexes(), HrIssuedDocument.createIndexes()]).catch((err) => {
      indexesReady = null;
      throw err;
    });
  }
  return indexesReady;
}

/**
 * Prints the form and records the request. The terms are the caller's to
 * check: HR records what a person asked for on paper, the app refuses first.
 */
async function createRequest({ employee, settings, amount, requestedOn, source = "hr", technicianId = null, signature = "", by }) {
  await ensureAdvanceIndexes();
  const papers = await HrDocument.find({ employee: employee._id, type: { $in: ["qid", "passport"] } })
    .select("type number expiresAt read updatedAt")
    .lean();
  const official = officialIdentity(employee, papers);
  const now = new Date();
  const data = {
    form: ADVANCE_FORM_VERSION,
    wording: ADVANCE_FORM_WORDING,
    company: letterhead(settings),
    currency: currency(),
    date: requestedOn,
    employee: {
      name: official.name,
      name_ar: official.name_ar,
      staff_no: employee.staffNo,
      team: employee.team || "",
      job_title: official.job_title,
      job_title_ar: official.job_title_ar,
    },
    advance: { amount: r2(amount), requested_on: requestedOn },
    ...(signature ? { signature: { image: signature, signed_at: now } } : {}),
  };
  const year = today().slice(0, 4);
  const seq = await nextSequence(`hr_letter:${cc()}:${year}`);
  const refNo = `SA-${cc()}-${year}-${String(seq).padStart(4, "0")}`;
  const advance = await HrAdvance.create({
    countryCode: cc(),
    employee: employee._id,
    refNo,
    amount: r2(amount),
    requestedOn,
    recordedBy: by,
    source,
    technician: technicianId || employee.technician || null,
    signedAt: signature ? now : null,
  });
  // Second, so a request the index refuses (a second tap) leaves no form behind.
  const form = await HrIssuedDocument.create({
    countryCode: cc(),
    refNo,
    type: "salary_advance",
    employee: employee._id,
    data,
    issuedBy: by,
  });
  advance.form = form._id;
  await advance.save();
  return { advance, form };
}

/** The approver's name on the signed form. The words the person signed do not change. */
async function stampDecision(advance) {
  if (!advance.form) return;
  await HrIssuedDocument.updateOne(
    { _id: advance.form },
    {
      $set: {
        "data.approval": {
          status: advance.status,
          name: advance.decidedBy,
          role: advance.decidedRole || "",
          on: dayOf(advance.decidedAt),
          amount: advance.status === "approved" ? advance.approvedAmount : null,
        },
      },
    }
  );
}

// ----------------------------------------------------- the technician app --

/**
 * Where the technician stands: can they ask, how much, and what happened to
 * the last request.
 *   can_ask false with `why`: no_file | not_ready | no_pay | not_yet |
 *   waiting | paying_back
 */
async function situationForTechnician(technicianId) {
  const employee = await HrEmployee.findOne({ technician: technicianId, status: { $ne: "left" } }).lean();
  if (!employee) return { can_ask: false, why: "no_file", employee: null, advances: [] };
  const [advances, payRows, settings] = await Promise.all([
    HrAdvance.find({ employee: employee._id }).sort({ createdAt: -1 }).lean(),
    payRowsOf(employee._id),
    HrSettings.findOne({}).lean(),
  ]);
  const progress = await progressOf(advances);
  const day = today();
  const pay = payOn(payRows, day);
  const out = { employee, advances, progress, pay, settings, can_ask: true, why: "", from: null };
  const waiting = advances.find((a) => a.status === "requested");
  const owing = advances.find((a) => a.status === "approved" && (progress.get(String(a._id))?.remaining || 0) > 0);
  const started = dayOf(employee.startDate);
  const probationEnd = dayOf(employee.probationEnd);
  const threeMonths = started ? addMonths(started, SERVICE_MONTHS) : null;
  const early = threeMonths && threeMonths > day;
  const onProbation = !confirmed(employee, day);
  if (waiting) Object.assign(out, { can_ask: false, why: "waiting" });
  else if (owing) Object.assign(out, { can_ask: false, why: "paying_back" });
  else if (!started || !settings?.company?.legalName) Object.assign(out, { can_ask: false, why: "not_ready" });
  else if (early || onProbation) {
    const afterProbation = onProbation ? nextDay(probationEnd) : null;
    const from = [early ? threeMonths : null, afterProbation].filter(Boolean).sort().pop();
    Object.assign(out, { can_ask: false, why: "not_yet", from, started, three_months_on: threeMonths });
  } else if (!pay || !(pay.basic > 0)) Object.assign(out, { can_ask: false, why: "no_pay" });
  return out;
}

const nextDay = (day) => {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + 1);
  return at.toISOString().slice(0, 10);
};

/** About what payroll takes a month: the instalment HR set, inside the legal limit. */
function monthlyUpTo(advance, pay, settings) {
  const limit = pay ? r2((monthlyTotal(pay) * (settings?.payroll?.maxLoanPercent || 10)) / 100) : 0;
  const most = advance.perMonth > 0 && limit > 0 ? Math.min(advance.perMonth, limit) : advance.perMonth || limit;
  return r2(Math.min(most || advance.approvedAmount, advance.approvedAmount));
}

/** One request as the technician sees it. */
function viewForTechnician(advance, situation) {
  const progress = situation.progress?.get(String(advance._id));
  const approved = advance.status === "approved";
  return {
    id: String(advance._id),
    ref_no: advance.refNo,
    amount: advance.amount,
    asked_at: advance.createdAt,
    asked_on: advance.requestedOn,
    status: advance.status,
    decided_at: advance.decidedAt,
    note: advance.decisionNote || "",
    decided_in: advance.decidedIn || (advance.decidedAt ? "hr" : ""),
    approved_amount: approved ? advance.approvedAmount : null,
    first_month: approved ? advance.firstMonth : null,
    monthly_up_to: approved ? monthlyUpTo(advance, situation.pay, situation.settings) : null,
    paid_back: approved ? r2(advance.approvedAmount - (progress?.remaining ?? advance.approvedAmount)) : null,
    left: approved ? progress?.remaining ?? advance.approvedAmount : null,
    paid: advance.paid?.at
      ? { day: advance.paid.day, at: advance.paid.at, method: advance.paid.method, reference: advance.paid.reference || "" }
      : null,
    has_form: Boolean(advance.form),
  };
}

module.exports = {
  SERVICE_MONTHS,
  dayOf,
  today,
  addMonths,
  confirmed,
  payOn,
  monthlyTotal,
  payRowsOf,
  letterhead,
  progressOf,
  termsFor,
  longDay,
  ensureAdvanceIndexes,
  createRequest,
  stampDecision,
  situationForTechnician,
  viewForTechnician,
};
