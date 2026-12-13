/**
 * Leave rules.
 *
 * Annual leave is earned day by day from the start date: the country's
 * yearly days (Qatar: 3 weeks, 4 weeks from the fifth year), counted in
 * calendar days. Emergency leave comes out of the same balance. Unpaid leave
 * earns and costs no balance; it is taken off pay by the payroll.
 *
 * Sick leave is paid by the service year it falls in: nothing before the
 * waiting time (3 months), then so many days on full pay, so many on half
 * pay, the rest unpaid. The split is worked out when HR approves the leave
 * and kept on it.
 */
const { HrLeave } = require("../../../../clicks-shared/models");
const { dayOf, today, addDays, daysBetween, eachDay } = require("./common");

const OPEN_STATUSES = ["requested", "manager_approved"];
const HOLDING_STATUSES = ["requested", "manager_approved", "approved"];

const countDays = (from, to) => daysBetween(from, to) + 1;

const half = (value) => Math.floor(value * 2) / 2;

function addYears(day, years) {
  const [y, m, d] = day.split("-").map(Number);
  // 29 Feb in a year without one becomes 28 Feb.
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${y + years}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

function addMonths(day, months) {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1, 12));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Annual days earned up to `on`, opening balance included. */
function annualEarned(employee, rules, on = today()) {
  const started = dayOf(employee.startDate);
  const from = dayOf(employee.leaveOpening?.asOf) || started;
  const opening = Number(employee.leaveOpening?.days) || 0;
  if (!from) return { earned: opening, known: false, yearly: rules.annualDays };
  const fifth = addYears(started || from, 5);
  const firstRateEnd = on < fifth ? on : fifth;
  const lowDays = Math.max(0, daysBetween(from, firstRateEnd));
  const highFrom = from > fifth ? from : fifth;
  const highDays = Math.max(0, daysBetween(highFrom, on));
  const earned = opening + (lowDays * rules.annualDays) / 365 + (highDays * rules.annualDaysAfter5Years) / 365;
  return { earned, known: true, yearly: on >= fifth ? rules.annualDaysAfter5Years : rules.annualDays };
}

/** Balances for many people at once: Map(employeeId -> balance). */
async function annualBalances(employees, rules, on = today()) {
  const ids = employees.map((e) => e._id);
  const leaves = await HrLeave.find({
    employee: { $in: ids },
    type: { $in: ["annual", "emergency", "sick"] },
    status: { $in: HOLDING_STATUSES },
  })
    .select("employee type from to days status")
    .lean();
  const byEmployee = new Map();
  for (const leave of leaves) {
    const key = String(leave.employee);
    if (!byEmployee.has(key)) byEmployee.set(key, []);
    byEmployee.get(key).push(leave);
  }
  const year = on.slice(0, 4);
  const out = new Map();
  for (const employee of employees) {
    const { earned, known, yearly } = annualEarned(employee, rules, on);
    const countFrom = dayOf(employee.leaveOpening?.asOf) || dayOf(employee.startDate) || "0000-00-00";
    let taken = 0;
    let waiting = 0;
    let sickThisYear = 0;
    for (const leave of byEmployee.get(String(employee._id)) || []) {
      if (leave.type === "sick") {
        if (leave.status === "approved" && leave.from.slice(0, 4) === year) sickThisYear += leave.days;
        continue;
      }
      if (leave.from < countFrom) continue;
      if (leave.status === "approved") taken += leave.days;
      else waiting += leave.days;
    }
    out.set(String(employee._id), {
      known,
      yearly,
      earned: half(earned),
      taken,
      waiting,
      left: half(earned - taken),
      sick_this_year: sickThisYear,
    });
  }
  return out;
}

/** How a sick leave's days are paid, in the order they fall. */
async function sickSplit(employee, from, to, rules, excludeId = null) {
  const days = countDays(from, to);
  const started = dayOf(employee.startDate);
  if (!started || from < addMonths(started, rules.sickAfterMonths)) {
    return { paidDays: 0, halfPaidDays: 0, unpaidDays: days };
  }
  // The service year `from` falls in.
  let yearStart = started;
  while (addYears(yearStart, 1) <= from) yearStart = addYears(yearStart, 1);
  const yearEnd = addYears(yearStart, 1);
  const earlier = await HrLeave.find({
    employee: employee._id,
    type: "sick",
    status: "approved",
    from: { $gte: yearStart, $lt: yearEnd },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  })
    .select("paidDays halfPaidDays")
    .lean();
  const usedFull = earlier.reduce((sum, l) => sum + (l.paidDays || 0), 0);
  const usedHalf = earlier.reduce((sum, l) => sum + (l.halfPaidDays || 0), 0);
  const paidDays = Math.min(days, Math.max(0, rules.sickFullPayDays - usedFull));
  const halfPaidDays = Math.min(days - paidDays, Math.max(0, rules.sickHalfPayDays - usedHalf));
  return { paidDays, halfPaidDays, unpaidDays: days - paidDays - halfPaidDays };
}

/** What an approved leave pays, day by day: "paid" | "half" | "unpaid". */
function payClasses(leave) {
  const days = eachDay(leave.from, leave.to);
  if (leave.type === "unpaid") return days.map((day) => ({ day, pay: "unpaid" }));
  if (leave.type !== "sick") return days.map((day) => ({ day, pay: "paid" }));
  return days.map((day, index) => ({
    day,
    pay: index < leave.paidDays ? "paid" : index < leave.paidDays + leave.halfPaidDays ? "half" : "unpaid",
  }));
}

/** The approved leave each person is on that day: Map(employeeId -> leave). */
async function onLeave(day = today(), employeeIds = null) {
  const leaves = await HrLeave.find({
    status: "approved",
    from: { $lte: day },
    to: { $gte: day },
    ...(employeeIds ? { employee: { $in: employeeIds } } : {}),
  }).lean();
  return new Map(leaves.map((leave) => [String(leave.employee), leave]));
}

/** Another request of this person that covers any of the same days. */
function overlapping(employeeId, from, to, excludeId = null) {
  return HrLeave.findOne({
    employee: employeeId,
    status: { $in: HOLDING_STATUSES },
    from: { $lte: to },
    to: { $gte: from },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  }).lean();
}

module.exports = {
  OPEN_STATUSES,
  HOLDING_STATUSES,
  countDays,
  addYears,
  addMonths,
  annualEarned,
  annualBalances,
  sickSplit,
  payClasses,
  onLeave,
  overlapping,
  addDays,
};
