/**
 * What every part of the HR portal shares: calendar days, money rounding,
 * the country's HR settings, the audit log and the lazy index build.
 *
 * Calendar days. Leave, attendance and holidays are whole days, written as
 * "YYYY-MM-DD" in the country's own calendar. A date-only field on a record
 * (start date, expiry) is stored at 12:00 UTC of its day, so reading it back
 * in any country's time zone gives the same day.
 */
const models = require("../../../../clicks-shared/models");
const { currentCountryCode, currentTimezone, currentCurrency } = require("../../../../clicks-shared/utils/countryContext");
const { DEFAULT_COUNTRY_CODE } = require("../../../../clicks-shared/services/countryRegistry");
const { captureHandledError } = require("../../../../clicks-shared/middleware/sentry");

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const r2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** The country this request works in. */
const cc = () => currentCountryCode() || DEFAULT_COUNTRY_CODE;
const timezone = () => currentTimezone("Asia/Qatar");
const currency = () => currentCurrency("QAR");

const utcDay = (date) => date.toISOString().slice(0, 10);
const fromDay = (day) => new Date(`${day}T12:00:00.000Z`);

function isDay(value) {
  if (typeof value !== "string" || !DAY_RE.test(value)) return false;
  const date = fromDay(value);
  return !Number.isNaN(date.getTime()) && utcDay(date) === value;
}

const isMonth = (value) => typeof value === "string" && MONTH_RE.test(value);

/** The calendar day an instant falls on in the country. */
function dayOf(date, tz = timezone()) {
  if (!date) return null;
  const at = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

const today = () => dayOf(new Date());
const addDays = (day, count) => utcDay(new Date(fromDay(day).getTime() + count * DAY_MS));
/** Days from `a` to `b`: 0 for the same day, negative when b is earlier. */
const daysBetween = (a, b) => Math.round((fromDay(b).getTime() - fromDay(a).getTime()) / DAY_MS);
const weekdayOf = (day) => fromDay(day).getUTCDay();

const monthOf = (day) => day.slice(0, 7);
const monthStart = (month) => `${month}-01`;
function daysInMonth(month) {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}
const monthEnd = (month) => `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
function shiftMonth(month, by) {
  const [year, m] = month.split("-").map(Number);
  return utcDay(new Date(Date.UTC(year, m - 1 + by, 1, 12))).slice(0, 7);
}

/** Every day from `from` to `to`, both included. */
function eachDay(from, to) {
  const days = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** A typed day ("2026-12-31") as the stored date, or null. */
const dateFromDay = (value) => (isDay(value) ? fromDay(value) : null);

/** Whole years and the exact fraction of years between two days. */
function yearsBetween(fromDayStr, toDayStr) {
  return Math.max(0, daysBetween(fromDayStr, toDayStr)) / 365;
}

// ---------------------------------------------------------------- expiry --

/**
 * Where a document stands today.
 *  expired: the day has passed; due: inside the first reminder window;
 *  ok: later than that; none: no expiry date.
 */
function expiryState(expiresAt, reminderDays = [60, 30, 7, 0], on = today()) {
  const day = dayOf(expiresAt);
  if (!day) return { state: "none", day: null, daysLeft: null };
  const daysLeft = daysBetween(on, day);
  const window = Math.max(0, ...reminderDays);
  const state = daysLeft < 0 ? "expired" : daysLeft <= window ? "due" : "ok";
  return { state, day, daysLeft };
}

// -------------------------------------------------------------- settings --

/** The country's HR settings, made with the defaults the first time. */
async function getSettings() {
  const { HrSettings } = models;
  const found = await HrSettings.findOne({});
  if (found) return found;
  try {
    return await HrSettings.create({ countryCode: cc() });
  } catch (err) {
    if (err?.code === 11000) return HrSettings.findOne({});
    throw err;
  }
}

// ----------------------------------------------------------------- audit --

/** Who did it, with their role in the country of this request (a login may work in several). */
function actorOf(req) {
  if (req.hrUser) {
    return { id: String(req.hrUser._id), name: req.hrUser.name, role: req.hrRole || req.hrUser.role, kind: "hr" };
  }
  if (req.financeUser) {
    return {
      id: String(req.financeUser._id),
      name: req.financeUser.name,
      role: req.financeRole || req.financeUser.role,
      kind: "finance",
    };
  }
  return { id: "", name: "System", role: "", kind: "system" };
}

const actorName = (req) => actorOf(req).name;

/**
 * Writes one row to the HR audit log. Awaited on purpose: a salary, a bank
 * account or a scan is not shown unless the view was recorded.
 */
async function audit(req, action, { employee = null, subject = "", detail = null } = {}) {
  await models.HrAuditLog.create({
    countryCode: cc(),
    actor: actorOf(req),
    action,
    employee: employee?._id || employee || null,
    subject: subject || employee?.name || "",
    detail,
    ip: String(req.ip || "").slice(0, 64),
  });
}

// --------------------------------------------------------------- indexes --

let indexesReady = null;
const HR_MODELS = Object.keys(models).filter((name) => name.startsWith("Hr"));

/**
 * Production runs with automatic index building off. The HR collections are
 * new and small, so their indexes are built here, once per server start, the
 * first time anyone opens the HR portal.
 */
function ensureIndexes() {
  if (!indexesReady) {
    indexesReady = Promise.all(HR_MODELS.map((name) => models[name].createIndexes())).catch((err) => {
      console.error("HR indexes could not be built:", err?.message || err);
      indexesReady = null;
    });
  }
  return indexesReady;
}

// ---------------------------------------------------------------- errors --

/** An error a handler answers with as it is (`status`, `code`, `message`). */
class HrRefusal extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
const refuse = (status, code, message, extra) => new HrRefusal(status, code, message, extra);

/**
 * A copy of an unexpected error that is safe to log and report: a database
 * error can quote the values it tripped on (an ID number, a bank account, an
 * email), and those never leave the HR system.
 */
function withoutStaffDetails(err) {
  const clean = (text) =>
    String(text || "")
      .replace(/dup key: \{[^}]*\}/g, "dup key: [removed]")
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
      .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g, "[account]")
      .replace(/\b\d{7,}\b/g, "[number]");
  const original = err instanceof Error ? err : new Error(`Non-error thrown: ${String(err)}`);
  const safe = new Error(clean(original.message));
  safe.name = original.name;
  safe.stack = clean(original.stack);
  if (original.code !== undefined) safe.code = original.code;
  return safe;
}

/**
 * Answers a failed request: a refusal as it is, a bad value as a 400, and
 * anything else as a 500 that is reported like every other server error.
 * The report carries no request body, and its message is cleared of staff
 * details first.
 */
function answerError(err, req, res) {
  if (err instanceof HrRefusal && !(err.status >= 500)) {
    return res.status(err.status).json({ code: err.code, message: err.message, ...err.extra });
  }
  if (err?.name === "ValidationError") {
    const first = Object.values(err.errors || {})[0];
    return res.status(400).json({ code: "INVALID", message: first?.message || "Some details are not valid" });
  }
  if (err?.name === "CastError") {
    return res.status(400).json({ code: "INVALID", message: "That record id is not valid" });
  }
  const safe = withoutStaffDetails(err);
  captureHandledError(safe, req);
  console.error(`HR ${req.method} ${req.originalUrl} failed:`, safe);
  if (err instanceof HrRefusal) {
    return res.status(err.status).json({ code: err.code, message: err.message, ...err.extra });
  }
  return res.status(500).json({ code: "SERVER_ERROR", message: "Something went wrong. Try again." });
}

/** Wraps a handler: a refusal becomes its answer, anything else a 500. */
function handler(fn) {
  return async function hrHandler(req, res) {
    try {
      await fn(req, res);
    } catch (err) {
      return answerError(err, req, res);
    }
  };
}

module.exports = {
  DAY_MS,
  r2,
  cc,
  timezone,
  currency,
  isDay,
  isMonth,
  fromDay,
  utcDay,
  dayOf,
  today,
  addDays,
  daysBetween,
  weekdayOf,
  monthOf,
  monthStart,
  monthEnd,
  daysInMonth,
  shiftMonth,
  eachDay,
  dateFromDay,
  yearsBetween,
  expiryState,
  getSettings,
  actorOf,
  actorName,
  audit,
  ensureIndexes,
  HrRefusal,
  refuse,
  handler,
};
