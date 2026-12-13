/**
 * Who worked on a day.
 *
 * A technician's day is read from the technician app: the first time they
 * went online and how long they stayed online (the "session.online" and
 * "session.offline" rows of the activity log, kept 180 days). Office staff
 * are read from the check-in button, or from what HR typed.
 *
 * Nothing here decides an absence by itself: a day with no sign of the
 * person is shown as "not seen", and only a day HR marks absent is taken
 * off pay.
 */
const { HrAttendanceDay, TechnicianActivityLog } = require("../../../../clicks-shared/models");
const { DAY_MS, timezone, today, weekdayOf } = require("./common");
const { onLeave } = require("./leave");

const LATE_AFTER_MINUTES = 15;

/** Minutes the country's clock is ahead of UTC at that instant. */
function offsetMinutes(at, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)])
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** The instant a calendar day begins in the country. */
function dayStartInstant(day, tz = timezone()) {
  const guess = new Date(`${day}T00:00:00.000Z`);
  return new Date(guess.getTime() - offsetMinutes(guess, tz) * 60000);
}

function clock(at, tz = timezone()) {
  if (!at) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

/** "07:00 to 19:00" -> 420 (minutes after midnight), or null. */
function shiftStartMinutes(shift) {
  const match = /^\s*(\d{1,2})[:.](\d{2})/.exec(String(shift || ""));
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes < 24 * 60 ? minutes : null;
}

function minutesOfDay(at, tz = timezone()) {
  const [h, m] = clock(at, tz).split(":").map(Number);
  return h * 60 + m;
}

/**
 * Online time per technician on one day: Map(technicianId -> { first, last,
 * minutes, onlineNow }).
 */
async function technicianOnlineTime(day, technicianIds) {
  const out = new Map();
  if (!technicianIds.length) return out;
  const start = dayStartInstant(day);
  const end = new Date(Math.min(start.getTime() + DAY_MS, Date.now()));
  if (end <= start) return out;
  // A shift can begin the evening before: read a day back to know who was
  // already online at midnight.
  const events = await TechnicianActivityLog.find({
    technician_id: { $in: technicianIds },
    event: { $in: ["session.online", "session.offline"] },
    at: { $gte: new Date(start.getTime() - DAY_MS), $lt: end },
  })
    .select("technician_id event at")
    .sort({ at: 1 })
    .lean();

  const state = new Map();
  for (const event of events) {
    const key = String(event.technician_id);
    if (!state.has(key)) state.set(key, { since: null, first: null, last: null, ms: 0 });
    const s = state.get(key);
    if (event.event === "session.online") {
      if (!s.since) s.since = event.at;
      if (event.at >= start && !s.first) s.first = event.at;
    } else if (s.since) {
      const from = Math.max(s.since.getTime(), start.getTime());
      if (event.at.getTime() > from) {
        s.ms += event.at.getTime() - from;
        s.last = event.at;
        if (!s.first) s.first = start;
      }
      s.since = null;
    }
  }
  for (const [key, s] of state) {
    let onlineNow = false;
    if (s.since) {
      // Still online at the end of the window.
      const from = Math.max(s.since.getTime(), start.getTime());
      s.ms += Math.max(0, end.getTime() - from);
      if (!s.first) s.first = new Date(from);
      onlineNow = day === today();
      if (!onlineNow) s.last = end;
    }
    if (s.first) out.set(key, { first: s.first, last: s.last, minutes: Math.round(s.ms / 60000), onlineNow });
  }
  return out;
}

/** One row per person for a day. */
async function dayAttendance(day, employees, settings) {
  const technicianIds = employees.filter((e) => e.technician).map((e) => e.technician);
  const [online, rows, leaves] = await Promise.all([
    technicianOnlineTime(day, technicianIds),
    HrAttendanceDay.find({ day, employee: { $in: employees.map((e) => e._id) } }).lean(),
    onLeave(day, employees.map((e) => e._id)),
  ]);
  const rowOf = new Map(rows.map((row) => [String(row.employee), row]));
  const holiday = (settings.holidays || []).find((h) => h.day === day);
  const dayOff = (settings.weeklyDaysOff || []).includes(weekdayOf(day));
  const isFuture = day > today();

  return employees.map((employee) => {
    const row = rowOf.get(String(employee._id));
    const leave = leaves.get(String(employee._id));
    const seen = employee.technician ? online.get(String(employee.technician)) : null;
    const first = seen?.first || row?.checkIn || null;
    const last = seen ? seen.last : row?.checkOut || null;
    let minutes = seen ? seen.minutes : null;
    if (!seen && row?.checkIn) {
      const until = row.checkOut || (day === today() ? new Date() : null);
      minutes = until ? Math.max(0, Math.round((until - row.checkIn) / 60000)) : null;
    }
    const shiftStart = shiftStartMinutes(employee.shift);
    const lateBy = first && shiftStart !== null ? minutesOfDay(first) - shiftStart : null;

    let state;
    if (row?.mark) state = row.mark;
    else if (leave) state = "leave";
    else if (first) state = lateBy !== null && lateBy > LATE_AFTER_MINUTES ? "late" : "present";
    else if (holiday) state = "holiday";
    else if (dayOff) state = "day_off";
    else state = isFuture ? "upcoming" : "not_seen";

    return {
      employee_id: String(employee._id),
      staff_no: employee.staffNo,
      name: employee.name,
      team: employee.team,
      job_title: employee.jobTitle,
      kind: employee.kind,
      shift: employee.shift,
      source: row?.mark ? "hr" : leave ? "leave" : employee.technician ? "app" : row?.checkIn ? "check_in" : "none",
      first: first ? clock(first) : "",
      last: last ? clock(last) : "",
      minutes,
      online_now: Boolean(seen?.onlineNow) || Boolean(!seen && row?.checkIn && !row?.checkOut && day === today()),
      late_by: state === "late" ? lateBy : null,
      state,
      leave_type: leave?.type || "",
      holiday: holiday?.name || "",
      marked: Boolean(row?.mark),
      note: row?.note || "",
    };
  });
}

module.exports = { dayAttendance, technicianOnlineTime, dayStartInstant, clock, shiftStartMinutes };
