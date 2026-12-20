/**
 * The HR home, the country's HR settings, issued letters and the audit log.
 *
 * Letters (salary certificate, employment certificate, end-of-service
 * statement) are printed by the HR website on the company letterhead. What
 * is printed is copied into the issued-letters list with its reference
 * number, so a letter can be printed again and checked later.
 */
const {
  HrEmployee,
  HrCompensation,
  HrDocument,
  HrLeave,
  HrApplicant,
  HrPayrollRun,
  HrIssuedDocument,
  HrAuditLog,
  HrSettings,
} = require("../../../../clicks-shared/models");
const registry = require("../../../../clicks-shared/services/countryRegistry");
const { runInCountryScope, runUnscoped } = require("../../../../clicks-shared/utils/countryContext");
const facts = require("../../services/hr/facts");
const countries = require("../../services/hr/localReader/countries");
const { ISSUED_TYPES } = require("../../../../clicks-shared/models/HrIssuedDocument");
const { nextSequence } = require("../../../../clicks-shared/services/sequence");
const { str, num, objectId } = require("../../../../clicks-shared/utils/coerce");
const { seesPay, hrRoleOf } = require("../../middleware/authenticateHr");
const {
  handler,
  refuse,
  audit,
  actorName,
  cc,
  currency,
  dayOf,
  today,
  isDay,
  isMonth,
  addDays,
  monthOf,
  getSettings,
} = require("../../services/hr/common");
const staff = require("../../services/hr/staff");
const leaveRules = require("../../services/hr/leave");
const payroll = require("../../services/hr/payroll");
const reader = require("../../services/hr/documentReader");
const { letterhead, runRow } = require("./payrollController");
const { pullAppSignUps } = require("./hiringController");

const text = (value, maxLength = 200) => str(value, { maxLength }).trim();

// ------------------------------------------------------------------ home --

/** GET /home */
const home = handler(async (req, res) => {
  await pullAppSignUps();
  const settings = await getSettings();
  const day = today();
  const [employees, waiting, applicants, run, missing] = await Promise.all([
    HrEmployee.find({ status: { $in: ["active", "leaving"] } }).select("+bank.iban").lean(),
    HrLeave.find({ status: { $in: leaveRules.OPEN_STATUSES } }).sort({ from: 1 }).lean(),
    HrApplicant.find({ employee: null, stage: { $in: ["applied", "interview", "offer", "accepted"] } })
      .select("name role stage expectedStart onboarding source")
      .lean(),
    HrPayrollRun.findOne({ month: monthOf(day) }).lean(),
    staff.missingFromHr(),
  ]);
  const [documents, offToday, paid] = await Promise.all([
    staff.documentsOf(employees, settings, { vans: true }),
    leaveRules.onLeave(day),
    seesPay(req) ? HrCompensation.distinct("employee", { employee: { $in: employees.map((e) => e._id) } }) : [],
  ]);
  const employeeOf = new Map(employees.map((e) => [String(e._id), e]));
  const alerts = documents.filter((d) => d.expires && d.state !== "ok").sort((a, b) => a.days_left - b.days_left);
  const soon = addDays(day, 30);
  const paidSet = new Set(paid.map(String));

  const tasks = [];
  const count = (list, one, many) => `${list.length} ${list.length === 1 ? one : many}`;
  const noStart = employees.filter((e) => !e.startDate);
  if (missing.technicians.length + missing.admins.length + missing.financeUsers.length) {
    const n = missing.technicians.length + missing.admins.length + missing.financeUsers.length;
    tasks.push({ key: "bring_in", text: `${n} ${n === 1 ? "person" : "people"} in the apps with no staff file`, to: "/staff" });
  }
  if (noStart.length) tasks.push({ key: "start_dates", text: `${count(noStart, "staff file", "staff files")} with no start date`, to: "/staff" });
  // Someone who joined long before their HR file was opened has taken leave the
  // portal knows nothing about: without a balance carried in, it counts every
  // day since they joined as still owed.
  const noOpening = employees.filter((e) => {
    const started = dayOf(e.startDate);
    return started && !e.leaveOpening?.asOf && started < addDays(dayOf(e.createdAt) || day, -90);
  });
  if (noOpening.length) {
    tasks.push({
      key: "leave_opening",
      text: `${count(noOpening, "person", "people")} joined before the HR portal and ${noOpening.length === 1 ? "has" : "have"} no leave balance carried in`,
      to: "/staff",
    });
  }
  if (seesPay(req)) {
    const noPay = employees.filter((e) => !paidSet.has(String(e._id)));
    const noBank = employees.filter((e) => !e.bank?.iban);
    if (noPay.length) tasks.push({ key: "pay", text: `${count(noPay, "person", "people")} with no salary on file`, to: "/staff" });
    if (noBank.length) tasks.push({ key: "bank", text: `${count(noBank, "person", "people")} with no bank account on file`, to: "/staff" });
    if (!settings.company.legalName || !settings.signatory.name) {
      tasks.push({ key: "company", text: "Company details and signatory are not filled in: letters cannot be issued", to: "/settings" });
    }
  }
  // What the documents say against the files, and the days they set: probation, contract ends, visas, passports.
  const checks = await facts.checksFor(employees, { settings, showsPay: seesPay(req) });
  const comingUp = [];
  let differences = 0;
  let differing = 0;
  for (const employee of employees) {
    const found = checks.get(String(employee._id));
    for (const item of found.deadlines) comingUp.push({ ...item, employee_id: String(employee._id), name: employee.name });
    differences += found.open.length;
    if (found.open.length) differing += 1;
  }
  comingUp.sort((a, b) => a.days_left - b.days_left);
  if (differences) {
    tasks.push({
      key: "needs_look",
      text: `${differences} ${differences === 1 ? "difference" : "differences"} between ${differing === 1 ? "a staff file and its documents" : `${differing} staff files and their documents`} to look at`,
      to: "/checks",
    });
  }
  const probation = employees.filter((e) => {
    const end = dayOf(e.probationEnd);
    return end && end >= day && end <= soon;
  });
  // Salary advance requests for a manager to approve or refuse.
  if (hrRoleOf(req) === "manager") {
    for (const advance of await require("./advanceController").waiting()) {
      const employee = employeeOf.get(String(advance.employee));
      if (!employee) continue;
      tasks.push({
        key: `advance:${advance.refNo}`,
        text: `Salary advance ${advance.refNo} for ${employee.name} waits for approval`,
        to: `/staff/${employee._id}?tab=advances`,
      });
    }
  }

  res.json({
    today: day,
    counts: {
      staff: employees.length,
      technicians: employees.filter((e) => e.kind === "technician").length,
      office: employees.filter((e) => e.kind === "office").length,
      off_today: offToday.size,
      documents_expired: alerts.filter((d) => d.state === "expired").length,
      documents_due: alerts.filter((d) => d.state !== "expired").length,
      leave_waiting: waiting.length,
      applicants: applicants.length,
      leaving: employees.filter((e) => e.status === "leaving").length,
      needs_look: differences,
      coming_up: comingUp.length,
    },
    expiring: alerts.slice(0, 9),
    coming_up: comingUp.slice(0, 12),
    off_today: [...offToday.values()]
      .map((l) => ({ name: employeeOf.get(String(l.employee))?.name || "", type: l.type, to: l.to, employee_id: String(l.employee) }))
      .filter((l) => l.name),
    leave_waiting: waiting.slice(0, 5).map((l) => ({
      id: String(l._id),
      name: employeeOf.get(String(l.employee))?.name || "",
      type: l.type,
      from: l.from,
      to: l.to,
      days: l.days,
      status: l.status,
    })),
    hiring: ["applied", "interview", "offer", "accepted"].map((stage) => ({
      stage,
      count: applicants.filter((a) => a.stage === stage).length,
    })),
    starting: applicants
      .filter((a) => a.stage === "accepted")
      .map((a) => ({
        id: String(a._id),
        name: a.name,
        role: a.role,
        start: dayOf(a.expectedStart),
        done: a.onboarding.filter((s) => s.done).length,
        total: a.onboarding.length,
      })),
    leaving: employees
      .filter((e) => e.status === "leaving")
      .map((e) => ({ id: String(e._id), name: e.name, job_title: e.jobTitle, last_working_day: dayOf(e.lastWorkingDay) })),
    probation_ending: probation.map((e) => ({ id: String(e._id), name: e.name, day: dayOf(e.probationEnd) })),
    payroll: seesPay(req) ? { month: monthOf(day), run: run ? runRow(run) : null } : null,
    tasks,
    reminder_days: settings.reminderDays,
    can_see_pay: seesPay(req),
  });
});

// -------------------------------------------------------------- settings --

function settingsOut(settings, withPay) {
  return {
    company: {
      legal_name: settings.company.legalName,
      legal_name_ar: settings.company.legalNameAr,
      registration_no: settings.company.registrationNo,
      address_lines: settings.company.addressLines,
      email: settings.company.email,
      website: settings.company.website,
      phone: settings.company.phone,
      footer_name: settings.company.footerName,
    },
    signatory: { name: settings.signatory.name, title: settings.signatory.title },
    leave: {
      annual_days: settings.leave.annualDays,
      annual_days_after_5_years: settings.leave.annualDaysAfter5Years,
      sick_after_months: settings.leave.sickAfterMonths,
      sick_full_pay_days: settings.leave.sickFullPayDays,
      sick_half_pay_days: settings.leave.sickHalfPayDays,
    },
    weekly_days_off: settings.weeklyDaysOff,
    holidays: (settings.holidays || []).map((h) => ({ day: h.day, name: h.name })).sort((a, b) => a.day.localeCompare(b.day)),
    reminder_days: settings.reminderDays,
    switches: {
      block_on_leave: settings.switches.blockOnLeave,
      block_expired_documents: settings.switches.blockExpiredDocuments,
      expired_grace_days: settings.switches.expiredGraceDays,
      office_check_in: settings.switches.officeCheckIn,
    },
    document_reading: {
      on: reader.isOn(settings),
      // False when the server cannot read: the reading software is not installed, or the outside service has no key.
      ready: reader.isReady(),
      // "local": read on this server. "claude": sent to an outside service. "off": no reading.
      reader: reader.name(),
      switched_by: settings.documentReading?.switchedBy || "",
      switched_at: settings.documentReading?.switchedAt || null,
    },
    ...(withPay
      ? {
          payroll: {
            commission_percent: settings.payroll.commissionPercent,
            day_divisor: settings.payroll.dayDivisor,
            max_deduction_percent: settings.payroll.maxDeductionPercent,
            max_loan_percent: settings.payroll.maxLoanPercent,
            end_of_service_days_per_year: settings.payroll.endOfServiceDaysPerYear,
            employer_id: settings.payroll.employerId,
            payer_id: settings.payroll.payerId,
            payer_bank_code: settings.payroll.payerBankCode,
            payer_iban: settings.payroll.payerIban,
          },
        }
      : {}),
    currency: currency(),
  };
}

/** GET /settings */
const readSettings = handler(async (req, res) => {
  res.json({ settings: settingsOut(await getSettings(), seesPay(req)) });
});

/** PUT /settings: any of company, signatory, leave, holidays, payroll, switches, document_reading. */
const saveSettings = handler(async (req, res) => {
  const settings = await getSettings();
  const body = req.body || {};
  const changed = [];
  const number = (value, options, name) => {
    const n = num(value, options);
    if (n === null) throw refuse(400, "BAD_NUMBER", `${name} is not a valid number`);
    return n;
  };

  if (body.company) {
    const c = body.company;
    settings.company = {
      legalName: text(c.legal_name, 160),
      legalNameAr: text(c.legal_name_ar, 160),
      registrationNo: text(c.registration_no, 60),
      addressLines: (Array.isArray(c.address_lines) ? c.address_lines : String(c.address_lines || "").split("\n"))
        .map((line) => text(line, 120))
        .filter(Boolean)
        .slice(0, 4),
      email: text(c.email, 254),
      website: text(c.website, 120),
      phone: text(c.phone, 40),
      footerName: text(c.footer_name, 120),
    };
    changed.push("company");
  }
  if (body.signatory) {
    settings.signatory = { name: text(body.signatory.name, 120), title: text(body.signatory.title, 120) };
    changed.push("signatory");
  }
  if (body.leave) {
    const l = body.leave;
    settings.leave = {
      annualDays: number(l.annual_days, { min: 0, max: 90 }, "Annual leave days"),
      annualDaysAfter5Years: number(l.annual_days_after_5_years, { min: 0, max: 90 }, "Annual leave days after 5 years"),
      sickAfterMonths: number(l.sick_after_months, { min: 0, max: 24, integer: true }, "Sick leave waiting months"),
      sickFullPayDays: number(l.sick_full_pay_days, { min: 0, max: 365, integer: true }, "Sick days on full pay"),
      sickHalfPayDays: number(l.sick_half_pay_days, { min: 0, max: 365, integer: true }, "Sick days on half pay"),
    };
    changed.push("leave");
  }
  if (body.weekly_days_off) {
    settings.weeklyDaysOff = [...new Set((body.weekly_days_off || []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
    changed.push("weekly_days_off");
  }
  if (body.holidays) {
    const days = new Map();
    for (const h of Array.isArray(body.holidays) ? body.holidays.slice(0, 200) : []) {
      if (!isDay(h?.day)) throw refuse(400, "BAD_DATE", "A public holiday has a date that is not valid");
      days.set(h.day, { day: h.day, name: text(h.name, 80) || "Public holiday" });
    }
    settings.holidays = [...days.values()];
    changed.push("holidays");
  }
  if (body.reminder_days) {
    const days = [...new Set((body.reminder_days || []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 365))];
    if (!days.length) throw refuse(400, "MISSING", "Keep at least one reminder day");
    settings.reminderDays = days.sort((a, b) => b - a);
    changed.push("reminder_days");
  }
  if (body.payroll) {
    const p = body.payroll;
    settings.payroll = {
      commissionPercent: number(p.commission_percent, { min: 0, max: 100 }, "The commission share"),
      dayDivisor: number(p.day_divisor ?? 30, { min: 26, max: 31, integer: true }, "Days in a pay month"),
      maxDeductionPercent: number(p.max_deduction_percent ?? 50, { min: 0, max: 100 }, "The deduction limit"),
      maxLoanPercent: number(p.max_loan_percent ?? 10, { min: 0, max: 100 }, "The loan limit"),
      endOfServiceDaysPerYear: number(p.end_of_service_days_per_year ?? 21, { min: 0, max: 60 }, "End of service days"),
      employerId: text(p.employer_id, 40),
      payerId: text(p.payer_id, 40),
      payerBankCode: text(p.payer_bank_code, 12).toUpperCase(),
      payerIban: text(p.payer_iban, 60).replace(/\s+/g, "").toUpperCase(),
    };
    changed.push("payroll");
  }
  if (body.switches) {
    const s = body.switches;
    settings.switches = {
      blockOnLeave: Boolean(s.block_on_leave),
      blockExpiredDocuments: Boolean(s.block_expired_documents),
      expiredGraceDays: number(s.expired_grace_days ?? 7, { min: 0, max: 60, integer: true }, "Days of warning"),
      officeCheckIn: Boolean(s.office_check_in),
    };
    changed.push("switches");
  }
  if (body.document_reading) {
    const on = Boolean(body.document_reading.on);
    if (on && !reader.isReady()) {
      throw refuse(
        409,
        "READING_OFF",
        reader.name() === "claude"
          ? "Document reading cannot be switched on yet: the server has no key for the reading service"
          : "Document reading cannot be switched on yet: it is not set up on the server"
      );
    }
    if (on !== reader.isOn(settings)) {
      settings.documentReading = { on, switchedBy: actorName(req), switchedAt: new Date() };
      changed.push(on ? "document reading on" : "document reading off");
    }
  }
  await settings.save();
  require("../../../../clicks-shared/services/hrOnlineGate").clearCache();
  await audit(req, "settings.changed", { subject: "HR settings", detail: { changed, switches: body.switches || undefined } });
  res.json({ settings: settingsOut(settings, true) });
});

// --------------------------------------------------------------- letters --

const PREFIX = { salary_certificate: "SC", employment_certificate: "EC", end_of_service: "ES", no_objection: "NO", salary_advance: "SA" };
const NEEDS_PAY = ["salary_certificate", "end_of_service"];

const issuedRow = (doc, employee) => ({
  id: String(doc._id),
  ref_no: doc.refNo,
  type: doc.type,
  employee_id: String(doc.employee),
  name: employee?.name || doc.data?.employee?.name || "",
  issued_by: doc.issuedBy,
  issued_at: doc.issuedAt,
});

/**
 * POST /staff/:id/letters { type, transfer_month, addressed_to, purpose }
 *
 * The person is named on a letter as the government papers name them: the
 * name, Arabic name, nationality and job title read off the QID (or the
 * passport), with the QID and passport numbers. What was not read is the
 * staff file's. A no-objection letter says what the company does not object
 * to (`purpose`).
 */
const issue = handler(async (req, res) => {
  const type = req.body?.type;
  if (!ISSUED_TYPES.includes(type)) throw refuse(400, "BAD_TYPE", "Pick the letter to issue");
  // The salary advance form is printed when the request is recorded, with the request.
  if (type === "salary_advance") throw refuse(400, "BAD_TYPE", "Record a salary advance request under Advances on the staff file");
  if (NEEDS_PAY.includes(type) && hrRoleOf(req) !== "manager") {
    throw refuse(403, "NOT_ALLOWED", "Only an HR manager issues a letter that shows pay");
  }
  const employee = objectId(req.params.id) ? await HrEmployee.findById(req.params.id).select("+bank.name +bank.iban") : null;
  if (!employee) throw refuse(404, "NOT_FOUND", "That staff file was not found");
  const settings = await getSettings();
  if (!settings.company.legalName || !settings.signatory.name) {
    throw refuse(409, "COMPANY_MISSING", "Fill in the company details and the signatory in Settings first");
  }
  const purpose = text(req.body?.purpose, 300);
  if (type === "no_objection" && !purpose) throw refuse(400, "MISSING", "Say what the company does not object to");
  const [papers, payRows] = await Promise.all([
    HrDocument.find({ employee: employee._id, type: { $in: ["qid", "passport"] } }).select("type number expiresAt read updatedAt").lean(),
    NEEDS_PAY.includes(type) ? HrCompensation.find({ employee: employee._id }).sort({ effectiveFrom: 1, createdAt: 1 }).lean() : [],
  ]);
  const official = facts.officialIdentity(employee, papers);
  const day = today();
  const data = {
    company: letterhead(settings),
    currency: currency(),
    date: day,
    addressed_to: text(req.body?.addressed_to, 160),
    employee: {
      name: official.name,
      name_ar: official.name_ar,
      staff_no: employee.staffNo,
      nationality: official.nationality,
      qid: official.qid,
      passport: official.passport,
      job_title: official.job_title,
      job_title_ar: official.job_title_ar,
      start_date: dayOf(employee.startDate),
      last_working_day: dayOf(employee.lastWorkingDay),
    },
  };
  if (type === "no_objection") data.purpose = purpose;

  if (type === "salary_certificate") {
    const pay = payroll.payOn(payRows, day);
    if (!pay) throw refuse(409, "NO_PAY", "There is no salary on this staff file yet");
    if (!employee.bank?.iban) throw refuse(409, "NO_BANK", "Add the person's bank account first: the certificate names it");
    const month = isMonth(req.body?.transfer_month) ? req.body.transfer_month : monthOf(day);
    data.salary = {
      basic: pay.basic,
      allowances: pay.allowances.map((a) => ({ name: a.name, amount: a.amount })),
      total: payroll.monthlyTotal(pay),
    };
    data.bank = { name: employee.bank.name, iban: employee.bank.iban };
    data.transfer_month = month;
  }
  if (type === "end_of_service") {
    const lastDay = dayOf(employee.lastWorkingDay);
    if (!lastDay) throw refuse(409, "NOT_LEAVING", "Set the last working day first");
    const pay = payroll.payOn(payRows, lastDay) || payRows[payRows.length - 1];
    if (!pay) throw refuse(409, "NO_PAY", "There is no salary on this staff file yet");
    const balances = await leaveRules.annualBalances([employee], settings.leave, lastDay);
    data.end_of_service = payroll.endOfService({
      startDay: dayOf(employee.startDate),
      lastDay,
      basic: pay.basic,
      daysPerYear: settings.payroll.endOfServiceDaysPerYear || 21,
      divisor: settings.payroll.dayDivisor || 30,
      leaveLeft: balances.get(String(employee._id))?.left || 0,
    });
    data.reason = employee.leavingReason;
  }

  const year = day.slice(0, 4);
  const seq = await nextSequence(`hr_letter:${cc()}:${year}`);
  const doc = await HrIssuedDocument.create({
    countryCode: cc(),
    refNo: `${PREFIX[type]}-${cc()}-${year}-${String(seq).padStart(4, "0")}`,
    type,
    employee: employee._id,
    data,
    issuedBy: actorName(req),
  });
  await audit(req, "letter.issued", { employee, detail: { type, ref_no: doc.refNo } });
  res.status(201).json({ letter: { ...issuedRow(doc, employee), data } });
});

/** GET /letters?employee_id= */
const listIssued = handler(async (req, res) => {
  const filter = objectId(req.query.employee_id) ? { employee: req.query.employee_id } : {};
  const docs = await HrIssuedDocument.find(filter).sort({ issuedAt: -1 }).limit(200).select("-data").lean();
  const employees = await HrEmployee.find({ _id: { $in: docs.map((d) => d.employee) } }).select("name").lean();
  const employeeOf = new Map(employees.map((e) => [String(e._id), e]));
  res.json({ letters: docs.map((d) => issuedRow(d, employeeOf.get(String(d.employee)))) });
});

/** GET /letters/:id */
const readIssued = handler(async (req, res) => {
  const doc = objectId(req.params.id) ? await HrIssuedDocument.findById(req.params.id).lean() : null;
  if (!doc) throw refuse(404, "NOT_FOUND", "That letter was not found");
  if (NEEDS_PAY.includes(doc.type) && !seesPay(req)) {
    throw refuse(403, "NOT_ALLOWED", "Your HR role does not allow this");
  }
  await audit(req, "letter.viewed", { employee: doc.employee, subject: doc.refNo });
  res.json({ letter: { ...issuedRow(doc, null), data: doc.data } });
});

// ----------------------------------------------------------- head office --

/** One country's people and papers at a glance: counts only, no names and no pay. */
async function countryRow(country) {
  // A country whose HR has never opened its settings is read with the defaults, and none are written for it.
  const settings = (await HrSettings.findOne({})) || new HrSettings({ countryCode: country.code });
  const employees = await HrEmployee.find({ status: { $in: ["active", "leaving"] } }).lean();
  const [documents, checks] = await Promise.all([
    staff.documentsOf(employees, settings),
    facts.checksFor(employees, { settings, showsPay: false }),
  ]);
  const found = [...checks.values()];
  const deadlines = found.flatMap((c) => c.deadlines);
  const nationalities = new Map();
  for (const employee of employees) {
    const known = countries.fromName(employee.nationality) || countries.fromArabic(employee.nationality);
    const name = known ? known.nationality : String(employee.nationality || "").trim() || "Not on file";
    nationalities.set(name, (nationalities.get(name) || 0) + 1);
  }
  return {
    code: country.code,
    name: country.name,
    staff: employees.length,
    technicians: employees.filter((e) => e.kind === "technician").length,
    office: employees.filter((e) => e.kind === "office").length,
    documents_expired: documents.filter((d) => d.state === "expired").length,
    documents_due: documents.filter((d) => d.state === "due" || d.state === "override").length,
    contracts_ending: deadlines.filter((d) => d.key === "contract_end").length,
    probation_ending: deadlines.filter((d) => d.key === "probation").length,
    visas_running_out: deadlines.filter((d) => d.key.startsWith("leave_by")).length,
    needs_look: found.reduce((sum, c) => sum + c.open.length, 0),
    nationalities: [...nationalities.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/** GET /overview: head office's view of every active country, one row each. */
const overview = handler(async (req, res) => {
  const list = (await runUnscoped(() => registry.listActiveCountries())) || [];
  const rows = [];
  // One country at a time, each inside its own scope.
  for (const country of list) rows.push(await runInCountryScope(country, () => countryRow(country)));
  await audit(req, "overview.viewed", { subject: "Every country" });
  res.json({ countries: rows });
});

// ----------------------------------------------------------------- audit --

/** GET /audit?employee_id=&page= */
const auditLog = handler(async (req, res) => {
  const filter = objectId(req.query.employee_id) ? { employee: req.query.employee_id } : {};
  const page = num(req.query.page, { min: 1, max: 1000, integer: true }) || 1;
  const size = 50;
  const [rows, total] = await Promise.all([
    HrAuditLog.find(filter).sort({ at: -1 }).skip((page - 1) * size).limit(size).lean(),
    HrAuditLog.countDocuments(filter),
  ]);
  res.json({
    rows: rows.map((r) => ({
      id: String(r._id),
      at: r.at,
      who: r.actor?.name || "",
      role: r.actor?.kind === "finance" ? "Finance" : r.actor?.role || "",
      action: r.action,
      subject: r.subject,
      detail: r.detail,
    })),
    page,
    pages: Math.max(1, Math.ceil(total / size)),
    total,
  });
});

module.exports = { home, overview, readSettings, saveSettings, issue, listIssued, readIssued, auditLog };
