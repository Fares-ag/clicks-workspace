/**
 * The monthly report of an insurer or dealership (22 Dec 2026).
 *
 * One calendar month of its cases on one or two A4 pages, with its own logo:
 * how many cases, how many arrived within the contract's promise
 * (Insurer.responseTargetMinutes), how long policyholders waited, what the
 * problems were, where, the busiest hours, and every case that ran late with
 * the reason Sanad gave (Job.insurer.late_reason).
 *
 * The same definitions as the Reports page (services/insurerCases.js):
 *   - a case is a job with Job.insurer.insurer_id, counted in the month it
 *     was made (createdAt), in the insurer's own market only;
 *   - arrival is from the request (Job.insurer.requested_at, else the job's
 *     createdAt) to the technician's GPS arrival (arrived_at);
 *   - cancelled cases are left out of every figure and counted on their own
 *     (`cancelled`), as the Reports page does.
 *
 * Months are calendar months in the market's time (Qatar: Asia/Qatar). A
 * month is `ready` once it has ended; the current month is "so far".
 *
 * Sending: on the 1st of each month at or after 09:00 Qatar time, each
 * active account whose owner switched the report on gets one email per
 * recipient, through the outbox (admin API, mailer.js), with the month's
 * headline and a link to the report in the portal. No attachment and no
 * case in the email. Insurer.reportSettings.lastSentMonth is set before
 * anything is queued, in one atomic update, so two servers or a restart
 * never send a month twice.
 *
 * Never in a report or an email: the technician's name, phone or photo, a
 * customer's price, Sanad's costs, or a driver's rating (Sanad hands those
 * over once a quarter, as totals: services/driverScores.js).
 */
const Job = require("../models/Job");
const Insurer = require("../models/Insurer");
const InsurerUser = require("../models/InsurerUser");
const cases = require("./insurerCases");
const { isTow } = require("./insurerCover");
const { countryMatch, getCountry } = require("./countryRegistry");
const { wallClock } = require("../utils/businessClock");
const { runUnscoped } = require("../utils/countryContext");
const { captureException } = require("../middleware/sentry");
const { LEGACY_JOB_TYPE_LABELS } = require("../constants/jobTypes");

const DEFAULT_ZONE = "Asia/Qatar";
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MAX_MONTHS = 24;
const MAX_RECIPIENTS = 10;
const LOGO_MAX_BYTES = 150 * 1024;
const LANGUAGES = ["en", "ar", "both"];
const SEND_HOUR = 9; // 09:00 Qatar time
const CATCH_UP_DAYS = 3; // a server that was down on the 1st sends by the 3rd
const QATAR_OFFSET_MS = 3 * 60 * 60 * 1000; // Qatar keeps UTC+3 all year
const NOT_RECORDED = "Not recorded";
const NO_REASON = "No reason recorded";

/**
 * How long policyholders waited, in fixed groups. A wait of exactly 15, 30
 * or 45 minutes is in the group it starts; exactly 60 is still "45 to 60".
 */
const BUCKETS = [
  { label: "Under 15 min", from: 0, to: 15 },
  { label: "15 to 30", from: 15, to: 30 },
  { label: "30 to 45", from: 30, to: 45 },
  { label: "45 to 60", from: 45, to: 60 },
  { label: "Over 60", from: 60, to: null },
];

function bucketOf(m) {
  if (m < 15) return 0;
  if (m < 30) return 1;
  if (m < 45) return 2;
  if (m <= 60) return 3;
  return 4;
}

/** What the problem was, in an insurer's words, per job type. */
const PROBLEM_LABELS = {
  "Battery Replacement": "Battery",
  "Jump Start": "Flat battery, jump start",
  "No Start": "Car would not start",
  "Flat Tire": "Flat tyre",
  "Tire Change": "Tyre change",
  "Lock Out": "Locked out",
  "Fuel Delivery": "Out of fuel",
  Towing: "Towed to a garage",
  Accident: "Accident",
  Overheating: "Overheating",
  Electrical: "Electrical fault",
  Mechanical: "Mechanical fault",
  "Gear Box": "Gearbox",
  Inspection: "Inspection",
};

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
/** The month names used in Qatar and the Gulf. */
const MONTH_NAMES_AR = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arDigits = (s) => String(s).replace(/[0-9]/g, (c) => AR_DIGITS[c]);

const pad = (n) => String(n).padStart(2, "0");

/** "2026-11" when it is a real month, else null. */
function cleanMonth(key) {
  const text = String(key || "").trim();
  return MONTH_RE.test(text) ? text : null;
}

function monthOfDate(timezone, date) {
  const w = wallClock(timezone, new Date(date));
  return `${w.year}-${pad(w.month + 1)}`;
}

function shiftMonth(key, by) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

function monthLabel(key, lang = "en") {
  const [y, m] = key.split("-").map(Number);
  return lang === "ar" ? `${MONTH_NAMES_AR[m - 1]} ${arDigits(y)}` : `${MONTH_NAMES[m - 1]} ${y}`;
}

/** The canonical job type of a stored one ("Flat tire" is "Flat Tire"). */
function serviceKey(jobType) {
  const raw = String(jobType || "");
  const mapped = LEGACY_JOB_TYPE_LABELS[raw];
  return mapped && !/\(legacy\)/.test(mapped) ? mapped : raw || "Other";
}

function problemLabel(service) {
  return PROBLEM_LABELS[service] || service || "Other";
}

/** The market's clock: the insurer's own, else Qatar's. */
async function zoneOf(insurer) {
  try {
    const country = await getCountry(insurer?.countryCode || "QA");
    return country?.timezone || DEFAULT_ZONE;
  } catch {
    return DEFAULT_ZONE;
  }
}

/** Only this insurer's jobs, in its own market. */
function caseFilter(insurer, from, to) {
  return {
    $and: [
      { "insurer.insurer_id": insurer._id },
      { createdAt: { $gte: from, $lte: to } },
      countryMatch(insurer.countryCode || "QA"),
    ],
  };
}

const REPORT_FIELDS = `${cases.JOB_FIELDS} started_location completed_location`;

/** The area a case was in: where the technician started work, else where they finished. */
function areaOf(job) {
  const a = String(job.started_location?.area || job.completed_location?.area || "").trim();
  return a || NOT_RECORDED;
}

/** The figures of one list of jobs (already the month's). */
function figuresOf(jobs, { promiseMinutes, timezone }) {
  const rows = jobs.map((j) => ({
    job: j,
    c: cases.caseFromJob({ ...j, assignedTechnician: null }),
  }));
  const kept = rows.filter((r) => r.c.status !== "cancelled");
  const cancelled = rows.length - kept.length;
  const measured = kept.filter((r) => Number.isFinite(r.c.arrival_minutes));
  const arrivals = measured.map((r) => r.c.arrival_minutes);
  const onTimeCount = measured.filter((r) => r.c.arrival_minutes <= promiseMinutes).length;

  const buckets = BUCKETS.map((b) => ({ ...b, count: 0 }));
  for (const m of arrivals) buckets[bucketOf(m)].count += 1;

  const problems = new Map();
  for (const { c } of kept) {
    const service = serviceKey(c.service);
    if (!problems.has(service)) {
      problems.set(service, { service, label: problemLabel(service), cases: 0, fixedOnSpot: isTow(service) ? null : 0 });
    }
    const p = problems.get(service);
    p.cases += 1;
    // Fixed on the spot: the work was completed where the car was, with no tow.
    if (p.fixedOnSpot != null && c.status === "completed") p.fixedOnSpot += 1;
  }

  const areas = new Map();
  for (const { job } of kept) {
    const area = areaOf(job);
    areas.set(area, (areas.get(area) || 0) + 1);
  }

  const hours = new Map();
  for (const { c } of kept) {
    const hour = wallClock(timezone, new Date(c.requested_at)).hour;
    hours.set(hour, (hours.get(hour) || 0) + 1);
  }

  const lateCases = measured
    .filter((r) => r.c.arrival_minutes > promiseMinutes)
    .sort((a, b) => new Date(a.c.requested_at) - new Date(b.c.requested_at))
    .map(({ job, c }) => ({
      caseNumber: c.caseNumber,
      date: c.requested_at,
      area: areaOf(job),
      arrivedAfterMin: c.arrival_minutes,
      reason: String(job.insurer?.late_reason || "").trim() || NO_REASON,
    }));

  return {
    cases: kept.length,
    cancelled,
    onTime: {
      count: onTimeCount,
      total: measured.length,
      pct: measured.length ? Math.round((onTimeCount / measured.length) * 100) : null,
    },
    arrival: {
      median: cases.median(arrivals),
      p90: cases.percentile(arrivals, 90),
      buckets,
    },
    problems: [...problems.values()].sort((a, b) => b.cases - a.cases || a.label.localeCompare(b.label)),
    areas: [...areas.entries()]
      .map(([area, n]) => ({ area, cases: n }))
      // "Not recorded" goes last, whatever its number.
      .sort((a, b) => (a.area === NOT_RECORDED) - (b.area === NOT_RECORDED) || b.cases - a.cases || a.area.localeCompare(b.area)),
    busiestHours: [...hours.entries()]
      .map(([hour, n]) => ({ hour, cases: n }))
      .sort((a, b) => b.cases - a.cases || a.hour - b.hour)
      .slice(0, 3),
    lateCases,
  };
}

function promiseOf(insurer) {
  return Number(insurer?.responseTargetMinutes) || 60;
}

/**
 * The report of one month.
 * @returns {Promise<object|null>} null when `monthKey` is not a month
 */
async function buildMonthlyReport(insurer, monthKey, { now = new Date(), timezone } = {}) {
  const month = cleanMonth(monthKey);
  if (!month) return null;
  const tz = timezone || (await zoneOf(insurer));
  const bounds = cases.monthBounds(tz, month);
  const previous = cases.monthBounds(tz, shiftMonth(month, -1));
  const promiseMinutes = promiseOf(insurer);
  const [jobs, previousCases] = await Promise.all([
    Job.find(caseFilter(insurer, bounds.from, bounds.to)).select(REPORT_FIELDS).sort({ createdAt: 1 }).limit(20000).lean(),
    Job.countDocuments({
      ...caseFilter(insurer, previous.from, previous.to),
      job_status: { $ne: "cancelled" },
    }),
  ]);
  return {
    month,
    ready: now > bounds.to,
    insurer: { name: insurer.name, kind: insurer.kind === "dealer" ? "dealer" : "insurer", logo: insurer.reportLogo || "" },
    period: { from: bounds.first, to: bounds.last },
    timezone: tz,
    promiseMinutes,
    previousCases,
    ...figuresOf(jobs, { promiseMinutes, timezone: tz }),
    generatedAt: now,
  };
}

/** The jobs of a month, for its Excel list (same filter as the report). */
async function monthJobs(insurer, monthKey, { timezone } = {}) {
  const month = cleanMonth(monthKey);
  if (!month) return null;
  const tz = timezone || (await zoneOf(insurer));
  const bounds = cases.monthBounds(tz, month);
  const jobs = await Job.find(caseFilter(insurer, bounds.from, bounds.to))
    .select(REPORT_FIELDS)
    .sort({ createdAt: 1 })
    .limit(20000)
    .lean();
  return jobs.map((j) => ({ job: j, c: cases.caseFromJob({ ...j, assignedTechnician: null }), area: areaOf(j) }));
}

/** The first month the list starts at: the first case or the contract's start, whichever came first. */
async function firstMonth(insurer, tz, now) {
  const first = await Job.findOne({
    $and: [{ "insurer.insurer_id": insurer._id }, countryMatch(insurer.countryCode || "QA")],
  })
    .sort({ createdAt: 1 })
    .select("createdAt")
    .lean();
  const starts = [first?.createdAt, insurer.contractStart]
    .filter(Boolean)
    .map((d) => new Date(d))
    .filter((d) => d <= now);
  if (!starts.length) return monthOfDate(tz, now);
  return monthOfDate(tz, new Date(Math.min(...starts.map((d) => d.getTime()))));
}

/** Every month from the first one to this one, newest first, at most 24, with its headline. */
async function listMonths(insurer, { now = new Date(), timezone } = {}) {
  const tz = timezone || (await zoneOf(insurer));
  const current = monthOfDate(tz, now);
  let start = await firstMonth(insurer, tz, now);
  const keys = [];
  for (let k = current; keys.length < MAX_MONTHS; k = shiftMonth(k, -1)) {
    keys.push(k);
    if (k <= start) break;
  }
  start = keys[keys.length - 1];
  const from = cases.monthBounds(tz, start).from;
  const to = cases.monthBounds(tz, current).to;
  const jobs = await Job.find(caseFilter(insurer, from, to)).select(cases.JOB_FIELDS).limit(50000).lean();
  const byMonth = new Map(keys.map((k) => [k, []]));
  for (const j of jobs) {
    const k = monthOfDate(tz, j.createdAt);
    if (byMonth.has(k)) byMonth.get(k).push(j);
  }
  const promiseMinutes = promiseOf(insurer);
  return keys.map((month) => {
    const f = figuresOf(byMonth.get(month), { promiseMinutes, timezone: tz });
    const bounds = cases.monthBounds(tz, month);
    return {
      month,
      ready: now > bounds.to,
      cases: f.cases,
      onTimePct: f.onTime.pct,
      medianArrivalMin: f.arrival.median,
    };
  });
}

// ---------------------------------------------------------------------------
// Settings and logo
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@<>"',;()[\]\\]+@[^\s@<>"',;()[\]\\]+\.[A-Za-z]{2,}$/;

function settingsOf(insurer) {
  const s = insurer.reportSettings || {};
  return {
    enabled: Boolean(s.enabled),
    recipients: (s.recipients || []).map((r) => ({
      user_id: r.user_id ? String(r.user_id) : null,
      name: r.name || "",
      email: r.email || "",
    })),
    language: LANGUAGES.includes(s.language) ? s.language : "en",
    lastSentMonth: s.lastSentMonth || "",
  };
}

class SettingsError extends Error {
  constructor(code, message) {
    super(message);
    this.status = 400;
    this.code = code;
  }
}

/**
 * The owner's choices, checked. Recipients are logins of this account (by
 * id) or work emails; at most ten, none twice.
 */
async function cleanSettings(insurer, body) {
  const enabled = body?.enabled === true;
  const language = LANGUAGES.includes(body?.language) ? body.language : null;
  if (!language) throw new SettingsError("BAD_LANGUAGE", "Choose English, Arabic or both");
  const list = Array.isArray(body?.recipients) ? body.recipients : [];
  if (list.length > MAX_RECIPIENTS) throw new SettingsError("TOO_MANY", `At most ${MAX_RECIPIENTS} people get the report`);

  const ids = list
    .map((r) => (r && typeof r === "object" ? String(r.user_id || "") : ""))
    .filter((id) => /^[0-9a-f]{24}$/i.test(id));
  const users = ids.length
    ? await InsurerUser.find({ _id: { $in: ids }, insurer_id: insurer._id }).select("name email isActive").lean()
    : [];
  const byId = new Map(users.map((u) => [String(u._id), u]));

  const out = [];
  const seen = new Set();
  for (const r of list) {
    if (!r || typeof r !== "object") throw new SettingsError("BAD_RECIPIENT", "Each person needs a login or an email");
    const id = String(r.user_id || "");
    if (id) {
      const user = byId.get(id);
      if (!user) throw new SettingsError("NOT_YOUR_LOGIN", "That person is not a login of your account");
      const email = String(user.email || "").toLowerCase();
      if (seen.has(email)) continue;
      seen.add(email);
      out.push({ user_id: user._id, email, name: String(user.name || "").slice(0, 120) });
      continue;
    }
    const email = String(r.email || "").trim().toLowerCase().slice(0, 254);
    if (!EMAIL_RE.test(email)) throw new SettingsError("BAD_EMAIL", `"${String(r.email || "").slice(0, 80)}" is not an email address`);
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({ user_id: null, email, name: String(r.name || "").replace(/\s+/g, " ").trim().slice(0, 120) });
  }
  if (enabled && !out.length) throw new SettingsError("NO_RECIPIENT", "Add at least one person to send the report to");
  return { enabled, language, recipients: out };
}

/** The kind of picture its first bytes say it is. SVG and everything else: null. */
function pictureType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") {
    return "webp";
  }
  return null;
}

/**
 * A logo sent as a data URL, checked by its own bytes (not the type it
 * claims). PNG, JPEG or WebP, at most 150 KB. Never SVG: it can carry script.
 * @returns {{ dataUrl: string, type: string, bytes: number }}
 */
function cleanLogo(dataUrl) {
  const text = typeof dataUrl === "string" ? dataUrl.trim() : "";
  const m = /^data:[^;,]{0,100}(;[^,]{0,100})?;base64,([A-Za-z0-9+/=\s]+)$/.exec(text);
  if (!m) throw new SettingsError("BAD_LOGO", "Upload the logo as a PNG, JPEG or WebP picture");
  const bytes = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (!bytes.length) throw new SettingsError("BAD_LOGO", "Upload the logo as a PNG, JPEG or WebP picture");
  if (bytes.length > LOGO_MAX_BYTES) throw new SettingsError("LOGO_TOO_BIG", "The logo is too big: use a picture of 150 KB or less");
  const type = pictureType(bytes);
  if (!type) throw new SettingsError("BAD_LOGO", "The logo must be a PNG, JPEG or WebP picture (not SVG)");
  return { dataUrl: `data:image/${type};base64,${bytes.toString("base64")}`, type, bytes: bytes.length };
}

// ---------------------------------------------------------------------------
// The monthly email
// ---------------------------------------------------------------------------

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

/** Qatar's calendar day and hour at `now`. */
function qatarClock(now = new Date()) {
  const q = new Date(now.getTime() + QATAR_OFFSET_MS);
  return { year: q.getUTCFullYear(), month: q.getUTCMonth() + 1, day: q.getUTCDate(), hour: q.getUTCHours() };
}

/** The month whose report is due at `now`, or null (before 09:00 on the 1st, or after the 3rd). */
function dueMonth(now = new Date()) {
  const q = qatarClock(now);
  if (q.day > CATCH_UP_DAYS) return null;
  if (q.day === 1 && q.hour < SEND_HOUR) return null;
  return shiftMonth(`${q.year}-${pad(q.month)}`, -1);
}

function portalUrl(kind) {
  return require("./insurerAlerts").portalUrl(kind);
}

/** One email: the month's headline and a button to the report. No case in it, no attachment. */
function reportEmail({ to, name, language, kind, month, headline }) {
  const base = portalUrl(kind);
  const link = `${base}/reports/monthly/${month}`;
  const portalName = kind === "dealer" ? "Sanad RSA dealer portal" : "Sanad RSA insurance portal";
  const portalNameAr = kind === "dealer" ? "بوابة الوكالات - سند" : "بوابة التأمين - سند";
  const dash = "—";
  const pct = headline.onTimePct == null ? dash : `${headline.onTimePct}%`;
  const median = headline.medianArrivalMin == null ? dash : `${headline.medianArrivalMin} min`;

  const en = {
    subject: `Sanad RSA: your roadside report for ${monthLabel(month)}`,
    hello: name ? `Hello ${name},` : "Hello,",
    lead: `Your roadside report for ${monthLabel(month)} is ready.`,
    facts: [
      ["Cases", String(headline.cases)],
      ["Arrived on time", pct],
      ["Typical arrival", median],
    ],
    button: "Open the report",
    foot: `${portalName}. You get this email because your account owner chose to send you the monthly report.`,
    link,
  };
  const ar = {
    subject: `سند: تقرير المساعدة على الطريق لشهر ${monthLabel(month, "ar")}`,
    hello: name ? `مرحباً ${name}،` : "مرحباً،",
    lead: `تقرير المساعدة على الطريق لشهر ${monthLabel(month, "ar")} جاهز.`,
    facts: [
      ["الحالات", arDigits(headline.cases)],
      ["الوصول في الوقت المحدد", headline.onTimePct == null ? dash : `${arDigits(headline.onTimePct)}٪`],
      ["الوصول المعتاد", headline.medianArrivalMin == null ? dash : `${arDigits(headline.medianArrivalMin)} دقيقة`],
    ],
    button: "افتح التقرير",
    foot: `${portalNameAr}. تصلك هذه الرسالة لأن مالك الحساب اختار إرسال التقرير الشهري إليك.`,
    link: `${link}?lang=ar`,
  };

  const parts = language === "ar" ? [ar] : language === "both" ? [en, ar] : [en];
  const textOf = (p) =>
    [p.hello, "", p.lead, "", ...p.facts.map(([k, v]) => `${k}: ${v}`), "", `${p.button}: ${p.link}`, "", p.foot].join("\n");
  const htmlOf = (p, rtl) =>
    `<div dir="${rtl ? "rtl" : "ltr"}" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#252525;line-height:1.5;text-align:${rtl ? "right" : "left"}">` +
    `<p>${escapeHtml(p.hello)}</p>` +
    `<p style="font-size:16px;font-weight:600;margin:0 0 12px">${escapeHtml(p.lead)}</p>` +
    `<table role="presentation" style="border-collapse:collapse;margin:0 0 18px">` +
    p.facts
      .map(
        ([k, v]) =>
          `<tr><td style="padding:4px 0;color:#667085">${escapeHtml(k)}</td>` +
          `<td style="padding:4px 16px;font-weight:600">${escapeHtml(v)}</td></tr>`
      )
      .join("") +
    `</table>` +
    `<p><a href="${escapeHtml(p.link)}" style="display:inline-block;background:#981f1f;color:#fff;text-decoration:none;` +
    `padding:10px 18px;border-radius:8px;font-weight:600">${escapeHtml(p.button)}</a></p>` +
    `<p style="color:#667085;font-size:12px;margin-top:24px">${escapeHtml(p.foot)}</p></div>`;

  return {
    to,
    subject: parts.map((p) => p.subject).join(" | "),
    text: parts.map(textOf).join("\n\n------------------------------\n\n"),
    html: parts.map((p) => htmlOf(p, p === ar)).join(`<hr style="border:0;border-top:1px solid #e4e7ec;margin:24px 0">`),
  };
}

/** Logins that can sign in: active, and not an invitation still waiting for its password. */
function canHear(user) {
  if (!user || user.isActive === false) return false;
  if (user.invitedAt && !user.passwordSetAt) return false;
  return true;
}

/** Who gets it now: logins as they are today (a switched-off one is skipped), and plain emails. */
async function recipientsNow(insurer) {
  const list = settingsOf(insurer).recipients;
  const ids = list.filter((r) => r.user_id).map((r) => r.user_id);
  const users = ids.length
    ? await InsurerUser.find({ _id: { $in: ids }, insurer_id: insurer._id })
        .select("name email isActive invitedAt passwordSetAt")
        .lean()
    : [];
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const out = [];
  const seen = new Set();
  for (const r of list) {
    let email = r.email;
    let name = r.name;
    if (r.user_id) {
      const user = byId.get(String(r.user_id));
      if (!canHear(user)) continue;
      email = String(user.email || "").toLowerCase();
      name = user.name || "";
    }
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, name });
  }
  return out;
}

/**
 * The monthly run: last month's report to every active account that has it
 * switched on and has not had that month yet. Safe to run any number of
 * times, on any number of servers. Does nothing when mail is not set up.
 * @returns {Promise<{ month: string|null, insurers: number, emails: number, skipped?: string }>}
 */
async function runMonthlySend({ now = new Date() } = {}) {
  const month = dueMonth(now);
  if (!month) return { month: null, insurers: 0, emails: 0 };
  const mailer = require("./mailer");
  if (!mailer.isMailConfigured()) return { month, insurers: 0, emails: 0, skipped: "NO_SENDER" };
  const { enqueueOutboxEvent, OUTBOX_TYPES } = require("./outboxWorker");

  return runUnscoped(async () => {
    const due = await Insurer.find({
      isActive: { $ne: false },
      "reportSettings.enabled": true,
      "reportSettings.lastSentMonth": { $ne: month },
    })
      .select("_id")
      .lean();
    let insurers = 0;
    let emails = 0;
    for (const { _id } of due) {
      try {
        // Claimed first, in one update: a second server or a restart finds it taken.
        const insurer = await Insurer.findOneAndUpdate(
          {
            _id,
            isActive: { $ne: false },
            "reportSettings.enabled": true,
            "reportSettings.lastSentMonth": { $ne: month },
          },
          { $set: { "reportSettings.lastSentMonth": month } },
          { new: true }
        ).lean();
        if (!insurer) continue;
        insurers += 1;
        const to = await recipientsNow(insurer);
        if (!to.length) continue;
        const report = await buildMonthlyReport(insurer, month, { now });
        const headline = {
          cases: report.cases,
          onTimePct: report.onTime.pct,
          medianArrivalMin: report.arrival.median,
        };
        const language = settingsOf(insurer).language;
        for (const r of to) {
          await enqueueOutboxEvent(OUTBOX_TYPES.INSURER_REPORT_EMAIL, {
            insurer_id: String(insurer._id),
            kind: insurer.kind === "dealer" ? "dealer" : "insurer",
            month,
            to: r.email,
            name: r.name,
            language,
            headline,
          });
          emails += 1;
        }
      } catch (err) {
        console.error("[insurer-report] monthly send failed for an account:", err.message);
        captureException(err, { insurerReport: "monthly" });
      }
    }
    return { month, insurers, emails };
  });
}

/** Outbox "insurer.report.email". Mail switched off: done, not retried. */
async function deliverReportEmail(payload, event) {
  const OutboxEvent = require("../models/OutboxEvent");
  const note = (outcome) => (event?._id ? OutboxEvent.updateOne({ _id: event._id }, { $set: { outcome } }).catch(() => {}) : null);
  if (!payload?.to || !cleanMonth(payload.month)) {
    await note("BAD_PAYLOAD");
    return;
  }
  const mailer = require("./mailer");
  const result = await mailer.sendMail(
    reportEmail({
      to: payload.to,
      name: payload.name || "",
      language: LANGUAGES.includes(payload.language) ? payload.language : "en",
      kind: payload.kind,
      month: payload.month,
      headline: payload.headline || {},
    })
  );
  if (result && result.sent) return note("SENT");
  const reason = (result && result.reason) || "UNKNOWN";
  if (reason === "NO_SENDER" || reason === "NO_ADDRESS") return note(reason);
  throw new Error(`Report email not sent: ${reason}`);
}

/**
 * Every 10 minutes: is a month's report due? Off in tests and with
 * INSURER_ALERTS_DISABLED=true (as the alert timers), unless forced.
 */
function startMonthlyReportTimer({ force = false, intervalMs = 10 * 60 * 1000 } = {}) {
  if (!force && (process.env.NODE_ENV === "test" || process.env.INSURER_ALERTS_DISABLED === "true")) return null;
  const handle = { interval: null, first: null, running: false };
  const tick = async () => {
    if (handle.running) return;
    handle.running = true;
    try {
      if (dueMonth(new Date())) await runMonthlySend({ now: new Date() });
    } catch (err) {
      console.error("[insurer-report] timer failed:", err.message);
      captureException(err, { insurerReport: "tick" });
    } finally {
      handle.running = false;
    }
  };
  handle.interval = setInterval(tick, intervalMs);
  handle.interval.unref?.();
  handle.first = setTimeout(tick, 15000);
  handle.first.unref?.();
  return handle;
}

function stopMonthlyReportTimer(handle) {
  if (!handle) return;
  clearInterval(handle.interval);
  clearTimeout(handle.first);
}

module.exports = {
  BUCKETS,
  LANGUAGES,
  LOGO_MAX_BYTES,
  MAX_RECIPIENTS,
  NO_REASON,
  NOT_RECORDED,
  buildMonthlyReport,
  cleanLogo,
  cleanMonth,
  cleanSettings,
  deliverReportEmail,
  dueMonth,
  listMonths,
  monthJobs,
  monthLabel,
  pictureType,
  problemLabel,
  reportEmail,
  runMonthlySend,
  settingsOf,
  startMonthlyReportTimer,
  stopMonthlyReportTimer,
  zoneOf,
};
