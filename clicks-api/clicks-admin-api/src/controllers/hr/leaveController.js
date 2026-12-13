/**
 * Leave requests and attendance.
 *
 * HR enters a request for the person (staff self-service comes later). The
 * person's line manager agrees first, then HR approves: two steps, each with
 * who and when. Approving works out how the days are paid.
 */
const { HrEmployee, HrLeave, HrAttendanceDay } = require("../../../../clicks-shared/models");
const { LEAVE_TYPES, LEAVE_STATUSES } = require("../../../../clicks-shared/models/HrLeave");
const { ATTENDANCE_MARKS } = require("../../../../clicks-shared/models/HrAttendanceDay");
const { str, objectId } = require("../../../../clicks-shared/utils/coerce");
const {
  handler,
  refuse,
  audit,
  actorName,
  cc,
  dayOf,
  addDays,
  today,
  isDay,
  isMonth,
  monthOf,
  monthStart,
  monthEnd,
  getSettings,
} = require("../../services/hr/common");
const rules = require("../../services/hr/leave");
const payroll = require("../../services/hr/payroll");
const { dayAttendance } = require("../../services/hr/attendance");

const text = (value, maxLength = 300) => str(value, { maxLength }).trim();

function leaveRow(leave, employee, extra = {}) {
  return {
    id: String(leave._id),
    employee_id: String(leave.employee),
    name: employee?.name || "",
    job_title: employee?.jobTitle || "",
    team: employee?.team || "",
    type: leave.type,
    from: leave.from,
    to: leave.to,
    days: leave.days,
    reason: leave.reason,
    status: leave.status,
    paid_days: leave.paidDays,
    half_paid_days: leave.halfPaidDays,
    unpaid_days: leave.unpaidDays,
    entered_by: leave.enteredBy,
    decisions: (leave.decisions || []).map((d) => ({ step: d.step, by: d.by, at: d.at, note: d.note })),
    ...extra,
  };
}

/** How many others on the same team are off on any of these days. */
function clashes(leave, employee, others, employeeOf) {
  if (!employee?.team) return 0;
  const people = new Set();
  for (const other of others) {
    if (String(other.employee) === String(leave.employee) || other.status !== "approved") continue;
    if (other.from > leave.to || other.to < leave.from) continue;
    if (employeeOf.get(String(other.employee))?.team === employee.team) people.add(String(other.employee));
  }
  return people.size;
}

/** GET /leave?month=YYYY-MM */
const overview = handler(async (req, res) => {
  const month = isMonth(req.query.month) ? req.query.month : monthOf(today());
  const first = monthStart(month);
  const last = monthEnd(month);
  const settings = await getSettings();
  const [inMonth, waiting, offToday] = await Promise.all([
    HrLeave.find({ status: { $in: rules.HOLDING_STATUSES }, from: { $lte: last }, to: { $gte: first } }).sort({ from: 1 }).lean(),
    HrLeave.find({ status: { $in: rules.OPEN_STATUSES } }).sort({ from: 1 }).lean(),
    HrLeave.find({ status: "approved", from: { $lte: today() }, to: { $gte: today() } }).sort({ to: 1 }).lean(),
  ]);
  // Clashes are judged against approved leave around each waiting request.
  const spanFrom = waiting.reduce((min, l) => (l.from < min ? l.from : min), first);
  const spanTo = waiting.reduce((max, l) => (l.to > max ? l.to : max), last);
  const around = await HrLeave.find({ status: "approved", from: { $lte: spanTo }, to: { $gte: spanFrom } }).lean();
  const ids = [...new Set([...inMonth, ...waiting, ...offToday, ...around].map((l) => String(l.employee)))];
  const employees = await HrEmployee.find({ _id: { $in: ids } }).lean();
  const employeeOf = new Map(employees.map((e) => [String(e._id), e]));
  const balances = await rules.annualBalances(
    employees.filter((e) => waiting.some((l) => String(l.employee) === String(e._id))),
    settings.leave
  );
  res.json({
    month,
    today: today(),
    holidays: (settings.holidays || []).filter((h) => h.day >= first && h.day <= last),
    weekly_days_off: settings.weeklyDaysOff,
    calendar: inMonth.map((l) => leaveRow(l, employeeOf.get(String(l.employee)))),
    waiting: waiting.map((l) => {
      const employee = employeeOf.get(String(l.employee));
      return leaveRow(l, employee, {
        balance: balances.get(String(l.employee)) || null,
        clash: clashes(l, employee, around, employeeOf),
      });
    }),
    off_today: offToday.map((l) => leaveRow(l, employeeOf.get(String(l.employee)))),
    rules: settings.leave,
  });
});

/** GET /leave/person/:id: one person's leave, newest first, and the balance. */
const personLeave = handler(async (req, res) => {
  const employee = objectId(req.params.id) ? await HrEmployee.findById(req.params.id).lean() : null;
  if (!employee) throw refuse(404, "NOT_FOUND", "That staff file was not found");
  const settings = await getSettings();
  const [leaves, balances] = await Promise.all([
    HrLeave.find({ employee: employee._id }).sort({ from: -1 }).limit(100).lean(),
    rules.annualBalances([employee], settings.leave),
  ]);
  res.json({ leave: leaves.map((l) => leaveRow(l, employee)), balance: balances.get(String(employee._id)) });
});

/**
 * GET /leave/balances : everyone's annual leave on one page, so HR can see
 * who still needs the balance they carried in from before the portal.
 */
const balances = handler(async (req, res) => {
  const settings = await getSettings();
  const employees = await HrEmployee.find({ status: { $ne: "left" } }).sort({ name: 1 }).lean();
  const all = await rules.annualBalances(employees, settings.leave);
  const day = today();
  res.json({
    today: day,
    rules: settings.leave,
    people: employees.map((e) => {
      const started = dayOf(e.startDate);
      const carriedIn = e.leaveOpening?.asOf
        ? { days: Number(e.leaveOpening.days) || 0, as_of: dayOf(e.leaveOpening.asOf) }
        : null;
      return {
        employee_id: String(e._id),
        name: e.name,
        staff_no: e.staffNo,
        job_title: e.jobTitle,
        team: e.team,
        start_date: started,
        carried_in: carriedIn,
        // Joined long before the file was opened and nothing was carried in:
        // the balance then counts every day since they joined as still owed.
        needs_carried_in: Boolean(started && !carriedIn && started < addDays(dayOf(e.createdAt) || day, -90)),
        balance: all.get(String(e._id)) || null,
      };
    }),
  });
});

/** GET /leave/all?year=2026&status=approved&type=annual : every leave of a year. */
const allLeave = handler(async (req, res) => {
  const thisYear = today().slice(0, 4);
  const year = /^\d{4}$/.test(String(req.query.year || "")) ? String(req.query.year) : thisYear;
  const query = { from: { $lte: `${year}-12-31` }, to: { $gte: `${year}-01-01` } };
  if (LEAVE_STATUSES.includes(req.query.status)) query.status = req.query.status;
  if (LEAVE_TYPES.includes(req.query.type)) query.type = req.query.type;
  const [leaves, oldest] = await Promise.all([
    HrLeave.find(query).sort({ from: -1 }).limit(1000).lean(),
    HrLeave.findOne({}).sort({ from: 1 }).select("from").lean(),
  ]);
  const employees = await HrEmployee.find({ _id: { $in: [...new Set(leaves.map((l) => String(l.employee)))] } }).lean();
  const employeeOf = new Map(employees.map((e) => [String(e._id), e]));
  const firstYear = Math.min(Number(oldest?.from?.slice(0, 4)) || Number(thisYear), Number(thisYear));
  const years = [];
  for (let y = Number(thisYear) + 1; y >= firstYear; y -= 1) years.push(String(y));
  res.json({
    year,
    years,
    leave: leaves.map((l) => leaveRow(l, employeeOf.get(String(l.employee)))),
  });
});

/** POST /leave { employee_id, type, from, to, reason } */
const request = handler(async (req, res) => {
  const employee = objectId(req.body?.employee_id) ? await HrEmployee.findById(req.body.employee_id).lean() : null;
  if (!employee) throw refuse(404, "NOT_FOUND", "Pick the person the leave is for");
  if (employee.status === "left") throw refuse(409, "LEFT", "This person has left");
  const { type, from, to } = req.body || {};
  if (!LEAVE_TYPES.includes(type)) throw refuse(400, "BAD_TYPE", "Pick the kind of leave");
  if (!isDay(from) || !isDay(to)) throw refuse(400, "BAD_DATE", "Give the first and last day of the leave");
  if (to < from) throw refuse(400, "BAD_DATE", "The last day is before the first day");
  const days = rules.countDays(from, to);
  if (days > 180) throw refuse(400, "TOO_LONG", "A single request can cover 180 days at most");
  const clash = await rules.overlapping(employee._id, from, to);
  if (clash) {
    throw refuse(409, "OVERLAP", `This person already has ${clash.type} leave from ${clash.from} to ${clash.to}`);
  }
  await payroll.assertMonthOpen(monthOf(from));
  const leave = await HrLeave.create({
    countryCode: cc(),
    employee: employee._id,
    type,
    from,
    to,
    days,
    reason: text(req.body?.reason),
    enteredBy: actorName(req),
  });
  await audit(req, "leave.requested", { employee, detail: { type, from, to, days } });
  res.status(201).json({ leave: leaveRow(leave, employee) });
});

/** POST /leave/:id/decision { action: manager_approve | approve | refuse | cancel, note } */
const decide = handler(async (req, res) => {
  const leave = objectId(req.params.id) ? await HrLeave.findById(req.params.id) : null;
  if (!leave) throw refuse(404, "NOT_FOUND", "That request was not found");
  const employee = await HrEmployee.findById(leave.employee).lean();
  const action = req.body?.action;
  const note = text(req.body?.note);
  const settings = await getSettings();

  if (action === "manager_approve") {
    if (leave.status !== "requested") throw refuse(409, "WRONG_STEP", "The manager's answer is already recorded");
    leave.status = "manager_approved";
  } else if (action === "approve") {
    if (leave.status !== "manager_approved") throw refuse(409, "WRONG_STEP", "The line manager has to agree first");
    await payroll.assertMonthOpen(monthOf(leave.from));
    if (leave.type === "sick") {
      Object.assign(leave, await rules.sickSplit(employee, leave.from, leave.to, settings.leave, leave._id));
    } else if (leave.type === "unpaid") {
      Object.assign(leave, { paidDays: 0, halfPaidDays: 0, unpaidDays: leave.days });
    } else {
      Object.assign(leave, { paidDays: leave.days, halfPaidDays: 0, unpaidDays: 0 });
    }
    leave.status = "approved";
  } else if (action === "refuse") {
    if (!rules.OPEN_STATUSES.includes(leave.status)) throw refuse(409, "WRONG_STEP", "This request is already decided");
    if (!note) throw refuse(400, "MISSING", "Say why the leave is refused");
    leave.status = "refused";
  } else if (action === "cancel") {
    if (!rules.HOLDING_STATUSES.includes(leave.status)) throw refuse(409, "WRONG_STEP", "This request is already closed");
    if (leave.status === "approved") await payroll.assertMonthOpen(monthOf(leave.from));
    leave.status = "cancelled";
  } else {
    throw refuse(400, "BAD_ACTION", "That is not something to do with a leave request");
  }
  leave.decisions.push({ step: action, by: actorName(req), note });
  await leave.save();
  await audit(req, `leave.${action}`, { employee, detail: { type: leave.type, from: leave.from, to: leave.to, note } });
  if (["approve", "cancel"].includes(action)) {
    await payroll.refreshDraft(monthOf(leave.from));
    if (monthOf(leave.to) !== monthOf(leave.from)) await payroll.refreshDraft(monthOf(leave.to));
  }
  res.json({ leave: leaveRow(leave, employee) });
});

// ------------------------------------------------------------ attendance --

/** GET /attendance?day=YYYY-MM-DD */
const attendance = handler(async (req, res) => {
  const day = isDay(req.query.day) ? req.query.day : today();
  if (day > today()) throw refuse(400, "FUTURE", "Attendance is shown up to today");
  const [employees, settings] = await Promise.all([
    HrEmployee.find({ status: { $in: ["active", "leaving"] } }).sort({ name: 1 }).lean(),
    getSettings(),
  ]);
  const working = employees.filter((e) => {
    const started = dayOf(e.startDate);
    return !started || started <= day;
  });
  const rows = await dayAttendance(day, working, settings);
  const order = { not_seen: 0, absent: 1, late: 2, present: 3, excused: 4, leave: 5, holiday: 6, day_off: 7, upcoming: 8 };
  rows.sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name));
  const counts = {};
  for (const r of rows) counts[r.state] = (counts[r.state] || 0) + 1;
  res.json({
    day,
    today: today(),
    rows,
    counts,
    office_check_in: settings.switches.officeCheckIn,
    holiday: (settings.holidays || []).find((h) => h.day === day)?.name || "",
  });
});

/** PUT /attendance/:employeeId/:day { mark, note } */
const mark = handler(async (req, res) => {
  const { employeeId, day } = req.params;
  const employee = objectId(employeeId) ? await HrEmployee.findById(employeeId).lean() : null;
  if (!employee) throw refuse(404, "NOT_FOUND", "That staff file was not found");
  if (!isDay(day) || day > today()) throw refuse(400, "BAD_DATE", "Pick a day up to today");
  const value = req.body?.mark || "";
  if (value && !ATTENDANCE_MARKS.includes(value)) throw refuse(400, "BAD_MARK", "That is not an attendance mark");
  await payroll.assertMonthOpen(monthOf(day));
  await HrAttendanceDay.findOneAndUpdate(
    { employee: employee._id, day },
    {
      $set: { mark: value, note: text(req.body?.note), markedBy: value ? actorName(req) : "" },
      $setOnInsert: { countryCode: cc() },
    },
    { upsert: true, new: true }
  );
  await audit(req, "attendance.marked", { employee, detail: { day, mark: value || "cleared" } });
  await payroll.refreshDraft(monthOf(day));
  res.json({ ok: true });
});

module.exports = { overview, personLeave, balances, allLeave, request, decide, attendance, mark, leaveRow };
