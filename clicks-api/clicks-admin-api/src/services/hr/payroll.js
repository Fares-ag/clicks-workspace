/**
 * The monthly payroll.
 *
 * What a person is paid for a month:
 *   - basic salary and allowances, for the days of the month they were
 *     employed (a joiner or leaver is paid days / days in the month), at the
 *     pay in force on each day;
 *   - technicians: commission, the country's share of their gross profit as
 *     finance audited it. A job counts once, in the first payroll after its
 *     audit, so a job audited late is paid the month after, never lost;
 *   - one-off additions HR entered for the month;
 *   - a leaver: end of service and unused annual leave.
 *
 * What comes off:
 *   - unpaid leave, the unpaid half of half-pay sick days and absences HR
 *     confirmed, each at basic / 30 a day (wages not earned, so they are
 *     outside the limits below);
 *   - one-off deductions HR entered, each with the bank's reason code. The
 *     law's limits hold: advances (code 04) take at most 10% of the month's
 *     pay and all deductions together at most 50%. What does not fit is
 *     carried into next month when the payroll is locked. A salary advance
 *     HR approved is such a deduction; it takes at most its instalment a
 *     month when HR set one, and what is still owed on it comes off a
 *     leaver's final pay in full.
 *
 * A run is worked out again as often as HR likes while it is a draft. Once
 * finance approves it nothing in it changes.
 */
const {
  HrEmployee,
  HrCompensation,
  HrDocument,
  HrLeave,
  HrAttendanceDay,
  HrPayItem,
  HrPayrollRun,
  HrPayslip,
  Job,
} = require("../../../../clicks-shared/models");
const { auditedProfitOf } = require("../../../../clicks-shared/services/auditedGrossProfit");
const {
  r2,
  cc,
  currency,
  timezone,
  dayOf,
  addDays,
  daysBetween,
  monthStart,
  monthEnd,
  daysInMonth,
  shiftMonth,
  eachDay,
  refuse,
  getSettings,
} = require("./common");
const { payClasses, annualBalances } = require("./leave");
const { dayStartInstant } = require("./attendance");

const COMMISSION_LOOK_BACK_MONTHS = 3;

const ALLOWANCE_AR = {
  housing: "بدل سكن",
  transport: "بدل مواصلات",
  transportation: "بدل مواصلات",
  food: "بدل طعام",
  phone: "بدل هاتف",
  other: "بدلات أخرى",
};
const REASON_LABELS = {
  "01": "Working hours",
  "02": "Work arrangements",
  "03": "Harm or damage",
  "04": "Advances",
  "99": "Other",
};

const allowanceAr = (name) => ALLOWANCE_AR[String(name).toLowerCase().replace(/\s*allowance\s*/g, "").trim()] || "";

/** The pay in force on a day: the newest row that starts on or before it. */
function payOn(rows, day) {
  let found = null;
  for (const row of rows) {
    if (dayOf(row.effectiveFrom) <= day) found = row;
    else break;
  }
  return found;
}

const monthlyTotal = (pay) => (pay ? pay.basic + pay.allowances.reduce((sum, a) => sum + a.amount, 0) : 0);

/**
 * End of service and unused leave for a person leaving on `lastDay`.
 * Nothing is owed before a full year of service.
 */
function endOfService({ startDay, lastDay, basic, daysPerYear, divisor, leaveLeft }) {
  const dayRate = basic / divisor;
  const years = startDay ? (daysBetween(startDay, lastDay) + 1) / 365 : 0;
  const perYear = r2(dayRate * daysPerYear);
  const gratuity = years >= 1 ? r2(dayRate * daysPerYear * years) : 0;
  const leaveDays = Math.max(0, Number(leaveLeft) || 0);
  return {
    basic,
    years: Math.round(years * 100) / 100,
    per_year: perYear,
    gratuity,
    leave_days: leaveDays,
    leave_pay: r2(dayRate * leaveDays),
    total: r2(gratuity + dayRate * leaveDays),
    qualifies: years >= 1,
  };
}

/** Audited jobs not paid in an earlier payroll: Map(technicianId -> jobs). */
async function commissionJobs(month, employees) {
  const technicians = employees.filter((e) => e.technician);
  const out = new Map();
  if (!technicians.length) return out;

  const firstRun = await HrPayrollRun.findOne({}).sort({ month: 1 }).select("month").lean();
  let floor = shiftMonth(month, -COMMISSION_LOOK_BACK_MONTHS);
  const started = firstRun && firstRun.month <= month ? firstRun.month : month;
  if (floor < started) floor = started;

  const from = dayStartInstant(monthStart(floor));
  const to = dayStartInstant(addDays(monthEnd(month), 1));
  const [jobs, lockedRuns] = await Promise.all([
    Job.find({
      assignedTechnician: { $in: technicians.map((e) => e.technician) },
      finance_status: "audited",
      job_status: { $ne: "cancelled" },
      completed_at: { $gte: from, $lt: to },
    })
      .select("assignedTechnician finance_revenue finance_net_profit refunded_amount payment_method paid_amount completed_at")
      .lean(),
    HrPayrollRun.find({ status: "approved", month: { $gte: floor, $lt: month } }).select("_id").lean(),
  ]);
  const paid = new Set();
  if (lockedRuns.length) {
    const slips = await HrPayslip.find({ run: { $in: lockedRuns.map((r) => r._id) } })
      .select("commission.jobs")
      .lean();
    for (const slip of slips) for (const id of slip.commission?.jobs || []) paid.add(String(id));
  }
  for (const job of jobs) {
    if (paid.has(String(job._id))) continue;
    const key = String(job.assignedTechnician);
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(job);
  }
  return out;
}

/** Each leaver's annual leave left on their own last day. */
async function leaverBalances(leavers, rules) {
  const out = new Map();
  for (const employee of leavers) {
    const one = await annualBalances([employee], rules, dayOf(employee.lastWorkingDay));
    out.set(String(employee._id), one.get(String(employee._id)));
  }
  return out;
}

/** Works out every payslip of a month. Nothing is saved. */
async function calculate(month) {
  const settings = await getSettings();
  const rules = settings.payroll;
  const divisor = rules.dayDivisor || 30;
  const first = monthStart(month);
  const last = monthEnd(month);
  const monthDays = daysInMonth(month);

  const everyone = await HrEmployee.find({ status: { $in: ["active", "leaving", "left"] } })
    .select("+bank.name +bank.iban")
    .sort({ staffNo: 1 })
    .lean();
  const employees = everyone.filter((e) => {
    const started = dayOf(e.startDate);
    const ended = dayOf(e.lastWorkingDay);
    if (started && started > last) return false;
    if (ended && ended < first) return false;
    // A person who left with no last day on file is not guessed at.
    return e.status !== "left" || Boolean(ended);
  });
  const ids = employees.map((e) => e._id);

  const [payRows, leaves, absences, items, qids, jobsOf, balances] = await Promise.all([
    HrCompensation.find({ employee: { $in: ids } }).sort({ effectiveFrom: 1, createdAt: 1 }).lean(),
    HrLeave.find({ employee: { $in: ids }, status: "approved", from: { $lte: last }, to: { $gte: first } }).lean(),
    HrAttendanceDay.find({ employee: { $in: ids }, mark: "absent", day: { $gte: first, $lte: last } }).lean(),
    HrPayItem.find({ employee: { $in: ids }, month }).sort({ createdAt: 1 }).lean(),
    HrDocument.find({ employee: { $in: ids }, type: { $in: ["qid", "passport", "contract"] } })
      .select("employee type number expiresAt read updatedAt")
      .lean(),
    commissionJobs(month, employees),
    leaverBalances(employees.filter((e) => dayOf(e.lastWorkingDay) && dayOf(e.lastWorkingDay) <= last), settings.leave),
  ]);
  const group = (rows) => {
    const map = new Map();
    for (const row of rows) {
      const key = String(row.employee);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return map;
  };
  const payOf = group(payRows);
  const leavesOf = group(leaves);
  const absencesOf = group(absences);
  const itemsOf = group(items);
  const papersOf = group(qids);
  const qidOf = new Map(qids.filter((d) => d.type === "qid").map((d) => [String(d.employee), d.number]));

  const slips = [];
  const runWarnings = [];

  for (const employee of employees) {
    const key = String(employee._id);
    const warnings = [];
    const started = dayOf(employee.startDate);
    const ended = dayOf(employee.lastWorkingDay);
    const from = started && started > first ? started : first;
    const to = ended && ended < last ? ended : last;
    const employedDays = eachDay(from, to);
    const rows = payOf.get(key) || [];
    if (!started) warnings.push("No start date on the staff file: paid as a full month");

    // Basic and allowances, day by day at the pay in force.
    let basic = 0;
    const allowances = new Map();
    let paidAnyDay = false;
    for (const day of employedDays) {
      const pay = payOn(rows, day);
      if (!pay) continue;
      paidAnyDay = true;
      basic += pay.basic / monthDays;
      for (const a of pay.allowances) allowances.set(a.name, (allowances.get(a.name) || 0) + a.amount / monthDays);
    }
    const payNow = payOn(rows, to) || rows[rows.length - 1] || null;
    if (!paidAnyDay) warnings.push("No salary on file for this month");
    const dayRate = payNow ? payNow.basic / divisor : 0;

    const earnings = [];
    if (paidAnyDay) {
      const part = employedDays.length < monthDays ? ` (${employedDays.length} of ${monthDays} days)` : "";
      earnings.push({ code: "BASIC", label: `Basic salary${part}`, labelAr: "الراتب الأساسي", amount: r2(basic) });
      for (const [name, amount] of allowances) {
        earnings.push({ code: "ALLOWANCE", label: name, labelAr: allowanceAr(name), amount: r2(amount) });
      }
    }

    // Commission.
    const commission = { percent: 0, profit: 0, jobs: [] };
    if (employee.technician && rules.commissionPercent > 0) {
      const jobs = jobsOf.get(String(employee.technician)) || [];
      const profit = r2(jobs.reduce((sum, job) => sum + auditedProfitOf(job), 0));
      commission.percent = rules.commissionPercent;
      commission.profit = profit;
      commission.jobs = jobs.map((job) => job._id);
      const amount = r2(Math.max(0, profit) * (rules.commissionPercent / 100));
      if (amount > 0) {
        earnings.push({
          code: "COMMISSION",
          label: `Commission (${rules.commissionPercent}% of audited gross profit, ${jobs.length} jobs)`,
          labelAr: "عمولة",
          amount,
        });
      }
    }

    const mine = itemsOf.get(key) || [];
    for (const item of mine.filter((i) => i.kind === "addition")) {
      earnings.push({ code: "ADDITION", label: item.label, labelAr: "", amount: r2(item.amount), note: item.note });
    }

    // A leaver's end of service and unused leave.
    let leaving = null;
    if (ended && ended <= last && ended >= first && payNow) {
      leaving = endOfService({
        startDay: started,
        lastDay: ended,
        basic: payNow.basic,
        daysPerYear: rules.endOfServiceDaysPerYear || 21,
        divisor,
        leaveLeft: balances.get(key)?.left || 0,
      });
      if (leaving.gratuity > 0) {
        earnings.push({
          code: "END_OF_SERVICE",
          label: `End of service (${leaving.years} years)`,
          labelAr: "مكافأة نهاية الخدمة",
          amount: leaving.gratuity,
        });
      }
      if (leaving.leave_pay > 0) {
        earnings.push({
          code: "LEAVE_PAY",
          label: `Unused annual leave (${leaving.leave_days} days)`,
          labelAr: "بدل إجازة",
          amount: leaving.leave_pay,
        });
        // More than two years' worth usually means the leave taken before the
        // HR portal was never entered.
        if (leaving.leave_days > 2 * (settings.leave.annualDaysAfter5Years || 28)) {
          warnings.push(`Pays ${leaving.leave_days} days of unused leave: check the balance carried in on the staff file`);
        }
      }
    }

    // Days not paid.
    const inWindow = (day) => day >= from && day <= to;
    let unpaidDays = 0;
    let halfDays = 0;
    const leaveDaysSet = new Set();
    for (const leave of leavesOf.get(key) || []) {
      for (const { day, pay } of payClasses(leave)) {
        if (!inWindow(day)) continue;
        leaveDaysSet.add(day);
        if (pay === "unpaid") unpaidDays += 1;
        else if (pay === "half") halfDays += 1;
      }
    }
    const absentDays = (absencesOf.get(key) || []).filter((a) => inWindow(a.day) && !leaveDaysSet.has(a.day)).length;

    const deductions = [];
    let notEarned = 0;
    const takeOff = (code, label, labelAr, amount) => {
      const room = Math.max(0, r2(basic) - notEarned);
      const fits = Math.min(r2(amount), room);
      if (fits <= 0) return;
      notEarned = r2(notEarned + fits);
      deductions.push({ code, label, labelAr, amount: r2(fits), reasonCode: "01" });
    };
    if (unpaidDays) takeOff("UNPAID_LEAVE", `Unpaid leave (${unpaidDays} days)`, "إجازة بدون راتب", dayRate * unpaidDays);
    if (halfDays) takeOff("HALF_PAY", `Sick leave on half pay (${halfDays} days)`, "إجازة مرضية بنصف راتب", dayRate * 0.5 * halfDays);
    if (absentDays) takeOff("ABSENCE", `Absence (${absentDays} days)`, "غياب", dayRate * absentDays);

    // HR's deductions, inside the limits. A salary advance comes off at most
    // its instalment a month, when HR set one. In the person's last month
    // what is still owed on an advance comes off the final pay in full, as
    // they agreed when they signed the request form (term 5).
    const totalEarnings = r2(earnings.reduce((sum, line) => sum + line.amount, 0));
    const base = Math.max(0, r2(totalEarnings - notEarned));
    let room = r2((base * (rules.maxDeductionPercent || 50)) / 100);
    let loanRoom = r2((base * (rules.maxLoanPercent || 10)) / 100);
    let payLeft = base;
    const finalPay = Boolean(ended && ended >= first && ended <= last);
    const carried = [];
    for (const item of mine.filter((i) => i.kind === "deduction")) {
      const isLoan = item.reasonCode === "04";
      const settling = finalPay && Boolean(item.advance);
      const instalment = item.perMonth > 0 ? item.perMonth : Infinity;
      const limit = Math.min(room, isLoan ? loanRoom : Infinity);
      const cap = settling ? payLeft : Math.min(limit, instalment);
      const fits = Math.max(0, r2(Math.min(item.amount, cap, payLeft)));
      if (fits > 0) {
        room = Math.max(0, r2(room - fits));
        if (isLoan) loanRoom = Math.max(0, r2(loanRoom - fits));
        payLeft = r2(payLeft - fits);
        deductions.push({
          code: "DEDUCTION",
          label: item.label,
          labelAr: item.advance ? "سداد سلفة" : "",
          amount: fits,
          reasonCode: item.reasonCode || "99",
          note: item.note,
          ...(item.advance ? { advance: item.advance } : {}),
        });
      }
      if (fits < item.amount) {
        let why = isLoan && loanRoom <= 0 && room > 0 ? "loan_limit" : "deduction_limit";
        // An advance paid back a little each month is the plan, not a problem to point out.
        if (settling) why = "final_pay";
        else if (item.advance) why = instalment <= limit ? "instalment" : "advance";
        carried.push({
          label: item.label,
          reasonCode: item.reasonCode || "99",
          note: item.note,
          amount: r2(item.amount - fits),
          why,
          ...(item.advance ? { advance: item.advance, perMonth: item.perMonth || 0 } : {}),
        });
      }
    }
    if (carried.some((c) => c.why === "loan_limit" || c.why === "deduction_limit")) {
      warnings.push("A deduction is over the legal limit: the rest moves to next month");
    }
    const owedAfter = r2(carried.filter((c) => c.why === "final_pay").reduce((sum, c) => sum + c.amount, 0));
    if (owedAfter > 0) {
      warnings.push(`${owedAfter.toFixed(2)} of a salary advance is still owed after the final pay: collect it another way`);
    }

    const totalDeductions = r2(deductions.reduce((sum, line) => sum + line.amount, 0));
    const net = r2(totalEarnings - totalDeductions);
    if (!employee.bank?.iban) warnings.push("No bank account on file");
    if (!qidOf.get(key)) warnings.push("No QID number on file");
    // What the person's papers say against the file: the QID the bank file carries, the sponsor, the contract's pay.
    warnings.push(...require("./facts").payrollWarnings(employee, papersOf.get(key) || [], { settings, payNow, lastDay: last }));

    slips.push({
      countryCode: cc(),
      month,
      employee: employee._id,
      snapshot: {
        name: employee.name,
        nameAr: employee.nameAr,
        staffNo: employee.staffNo,
        kind: employee.kind,
        jobTitle: employee.jobTitle,
        jobTitleAr: employee.jobTitleAr,
        team: employee.team,
        nationality: employee.nationality,
        startDate: started,
        lastWorkingDay: ended && ended <= last ? ended : null,
        bankName: employee.bank?.name || "",
        iban: employee.bank?.iban || "",
        qid: qidOf.get(key) || "",
        basicMonthly: payNow ? payNow.basic : 0,
        monthlyTotal: monthlyTotal(payNow),
        currency: currency(),
      },
      earnings,
      deductions,
      totalEarnings,
      totalDeductions,
      net,
      days: {
        month: monthDays,
        employed: employedDays.length,
        unpaid: unpaidDays,
        half: halfDays,
        absent: absentDays,
        paid: Math.max(0, employedDays.length - unpaidDays - absentDays),
      },
      commission,
      carried,
      warnings,
      leaving,
    });
    for (const text of warnings) runWarnings.push({ employee: key, name: employee.name, text });
  }

  const totals = {
    people: slips.length,
    earnings: r2(slips.reduce((sum, s) => sum + s.totalEarnings, 0)),
    deductions: r2(slips.reduce((sum, s) => sum + s.totalDeductions, 0)),
    net: r2(slips.reduce((sum, s) => sum + s.net, 0)),
  };
  return { slips, totals, warnings: runWarnings };
}

/** Works a draft run out again and saves its payslips. */
async function recalculate(run) {
  if (run.status !== "draft") throw refuse(409, "RUN_LOCKED", "This payroll is no longer a draft");
  const { slips, totals, warnings } = await calculate(run.month);
  await HrPayslip.deleteMany({ run: run._id });
  if (slips.length) await HrPayslip.insertMany(slips.map((slip) => ({ ...slip, run: run._id })));
  run.totals = totals;
  run.warnings = warnings;
  run.currency = currency();
  run.calculatedAt = new Date();
  await run.save();
  return run;
}

/** The draft run of a month is worked out again after a change to its inputs. */
async function refreshDraft(month) {
  const run = await HrPayrollRun.findOne({ month, status: "draft" });
  if (run) await recalculate(run);
}

/** Refuses a change to a month finance is looking at or has approved. */
async function assertMonthOpen(month) {
  const run = await HrPayrollRun.findOne({ month }).select("status").lean();
  if (run && run.status === "approved") {
    throw refuse(409, "MONTH_LOCKED", "That month's payroll is approved and locked. Put the correction in the next month.");
  }
  if (run && run.status === "review") {
    throw refuse(409, "MONTH_IN_REVIEW", "That month's payroll is with finance. Ask finance to send it back first.");
  }
}

/** Finance approved: lock the run and move what did not fit into next month. */
async function lock(run, by) {
  const slips = await HrPayslip.find({ run: run._id }).select("employee carried").lean();
  const next = shiftMonth(run.month, 1);
  const carriedItems = [];
  for (const slip of slips) {
    for (const item of slip.carried || []) {
      carriedItems.push({
        countryCode: cc(),
        employee: slip.employee,
        month: next,
        kind: "deduction",
        label: item.label,
        amount: item.amount,
        reasonCode: item.reasonCode,
        note: item.note || "",
        carriedFrom: run.month,
        advance: item.advance || null,
        perMonth: item.perMonth || 0,
        createdBy: "Payroll",
      });
    }
  }
  run.status = "approved";
  run.lockedAt = new Date();
  run.history.push({ action: "approved", by });
  await run.save();
  await HrPayItem.updateMany({ month: run.month, lockedIn: null }, { $set: { lockedIn: run._id } });
  // Once only, even if the approval is sent twice.
  if (carriedItems.length && !(await HrPayItem.exists({ month: next, carriedFrom: run.month }))) {
    await HrPayItem.insertMany(carriedItems);
  }
  return run;
}

// ------------------------------------------------------------- bank file --

const csvCell = (value) => {
  const text = String(value ?? "");
  // A cell a spreadsheet would run as a formula is written as text.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csvLine = (cells) => cells.map(csvCell).join(",");
const amount = (value) => r2(value).toFixed(2);

/**
 * The salary file for the bank (wage protection system layout: one header
 * record, then one record per person). The exact columns a bank accepts
 * differ a little from bank to bank: check a first file with the bank
 * before uploading it.
 */
async function bankFile(run) {
  const settings = await getSettings();
  const rules = settings.payroll;
  const slips = await HrPayslip.find({ run: run._id }).sort({ "snapshot.staffNo": 1 }).lean();
  const payable = slips.filter((slip) => slip.net > 0);
  const now = new Date();
  // The file's date and time are the country's own clock, not the server's.
  const date = dayOf(now).replace(/-/g, "");
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone(),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .replace(":", "");

  const lines = [
    csvLine([
      "Employer EID",
      "File Creation Date",
      "File Creation Time",
      "Payer EID",
      "Payer QID",
      "Payer Bank Short Name",
      "Payer IBAN",
      "Salary Year and Month",
      "Total Salaries",
      "Total Records",
    ]),
    csvLine([
      rules.employerId,
      date,
      time,
      rules.payerId || rules.employerId,
      "",
      rules.payerBankCode,
      String(rules.payerIban || "").replace(/\s+/g, ""),
      run.month.replace("-", ""),
      amount(payable.reduce((sum, slip) => sum + slip.net, 0)),
      payable.length,
    ]),
    csvLine([
      "Record Sequence",
      "Employee QID",
      "Employee Visa ID",
      "Employee Name",
      "Employee Bank Short Name",
      "Employee Account",
      "Salary Frequency",
      "Number of Working Days",
      "Net Salary",
      "Basic Salary",
      "Extra Hours",
      "Extra Income",
      "Deductions",
      "Payment Type",
      "Notes / Comments",
      "Deduction Reason Code",
    ]),
  ];
  payable.forEach((slip, index) => {
    const basic = slip.earnings.filter((l) => l.code === "BASIC").reduce((sum, l) => sum + l.amount, 0);
    const extra = r2(slip.totalEarnings - basic);
    const reasons = [...new Set(slip.deductions.map((l) => l.reasonCode).filter(Boolean))];
    const iban = String(slip.snapshot.iban || "").replace(/\s+/g, "").toUpperCase();
    lines.push(
      csvLine([
        index + 1,
        String(slip.snapshot.qid || "").replace(/\s+/g, ""),
        "",
        slip.snapshot.name,
        /^QA\d{2}[A-Z]{4}/.test(iban) ? iban.slice(4, 8) : "",
        iban,
        "M",
        slip.days?.paid ?? slip.days?.employed ?? "",
        amount(slip.net),
        amount(basic),
        "0",
        amount(extra),
        amount(slip.totalDeductions),
        slip.snapshot.lastWorkingDay ? "Final settlement" : "Normal payment",
        reasons.includes("99") ? slip.deductions.find((l) => l.reasonCode === "99")?.label || "" : "",
        reasons.join(" "),
      ])
    );
  });
  const name = `SIF_${rules.employerId || "EMPLOYER"}_${rules.payerBankCode || "BANK"}_${date}_${time}.csv`;
  return { name, csv: `${lines.join("\r\n")}\r\n`, skipped: slips.length - payable.length };
}

// ---------------------------------------------------------- summary file --

const STATUS_WORDS = { draft: "draft", review: "waiting-for-finance", approved: "approved" };

/**
 * The month as one sheet for finance and the accountant: a row per person
 * with what makes up the pay, then the totals. Unlike the bank file it
 * carries everyone, also people who are owed nothing this month.
 */
async function summaryFile(run) {
  const slips = await HrPayslip.find({ run: run._id }).sort({ "snapshot.staffNo": 1 }).lean();
  const sumOf = (lines, ...codes) => r2(lines.filter((l) => codes.includes(l.code)).reduce((sum, l) => sum + l.amount, 0));
  const money = run.currency || currency();
  const lines = [
    csvLine([
      "Staff No",
      "Name",
      "Job Title",
      "Staff Type",
      "Days Paid",
      `Basic (${money})`,
      `Allowances (${money})`,
      `Commission (${money})`,
      `Other Additions (${money})`,
      `Total Earnings (${money})`,
      `Deductions (${money})`,
      "Deduction Reasons",
      `Net Pay (${money})`,
      "Payment",
    ]),
  ];
  const total = { basic: 0, allowances: 0, commission: 0, extra: 0, earnings: 0, deductions: 0, net: 0 };
  for (const slip of slips) {
    const row = {
      basic: sumOf(slip.earnings, "BASIC"),
      allowances: sumOf(slip.earnings, "ALLOWANCE"),
      commission: sumOf(slip.earnings, "COMMISSION"),
      extra: sumOf(slip.earnings, "ADDITION", "END_OF_SERVICE", "LEAVE_PAY"),
      earnings: slip.totalEarnings,
      deductions: slip.totalDeductions,
      net: slip.net,
    };
    for (const key of Object.keys(total)) total[key] = r2(total[key] + row[key]);
    lines.push(
      csvLine([
        slip.snapshot?.staffNo || "",
        slip.snapshot?.name || "",
        slip.snapshot?.jobTitle || "",
        slip.snapshot?.kind === "technician" ? "Technician" : "Office",
        slip.days?.paid ?? "",
        amount(row.basic),
        amount(row.allowances),
        amount(row.commission),
        amount(row.extra),
        amount(row.earnings),
        amount(row.deductions),
        [...new Set(slip.deductions.map((l) => REASON_LABELS[l.reasonCode] || "").filter(Boolean))].join("; "),
        amount(row.net),
        slip.snapshot?.lastWorkingDay ? "Final settlement" : slip.net > 0 ? "Normal payment" : "Nothing to pay",
      ])
    );
  }
  lines.push(
    csvLine([
      "",
      `Total, ${slips.length} ${slips.length === 1 ? "person" : "people"}`,
      "",
      "",
      "",
      amount(total.basic),
      amount(total.allowances),
      amount(total.commission),
      amount(total.extra),
      amount(total.earnings),
      amount(total.deductions),
      "",
      amount(total.net),
      "",
    ])
  );
  const name = `Payroll_${run.countryCode || cc()}_${run.month}_${STATUS_WORDS[run.status] || run.status}.csv`;
  // The mark at the start makes a spreadsheet read the file as UTF-8.
  return { name, csv: `\uFEFF${lines.join("\r\n")}\r\n`, people: slips.length };
}

module.exports = {
  REASON_LABELS,
  calculate,
  recalculate,
  refreshDraft,
  assertMonthOpen,
  lock,
  bankFile,
  summaryFile,
  endOfService,
  payOn,
  monthlyTotal,
};
