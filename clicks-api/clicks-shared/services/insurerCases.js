/**
 * What an insurer sees of its cases on the insurance portal.
 *
 * A case starts as a lead when the insurer's staff open it on the portal
 * (dispatch turns it into a job), or as a job when dispatch or the customer
 * app makes one for a covered car. Both are shown as one thing, a "case",
 * with one status word and the same times.
 *
 * What is never given to an insurer: the technician's name, phone or photo,
 * what the customer paid, and our costs. It gets the technician's position
 * and the minutes to arrival while a case is open, and nothing after.
 */
const { etaMinutes } = require("./watchState");
const { isTow, coverNote } = require("./insurerCover");
const { wallClock, startOfBusinessDay, endOfBusinessDay } = require("../utils/businessClock");

const OPEN_JOB_STATUSES = ["pending", "assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];
const OPEN_LEAD_STATUSES = ["new", "contacted", "qualified"];

/** A technician's position older than this is not shown. */
const POSITION_SHOWN_MS = 5 * 60 * 1000;
/** Statuses in which the technician's position is the insurer's business. */
const TRACKED_STATUSES = ["accepted", "en_route", "arrived", "in_progress"];

const STATUS_TEXT = {
  received: "Received",
  assigned: "Technician assigned",
  accepted: "Technician accepted",
  on_the_way: "On the way",
  on_site: "Technician on site",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
  declined: "Not taken up",
};

const JOB_STATUS_TO_CASE = {
  pending: "received",
  assigned: "assigned",
  accepted: "accepted",
  en_route: "on_the_way",
  arrived: "on_site",
  in_progress: "on_site",
  on_hold: "on_hold",
  completed: "completed",
  cancelled: "cancelled",
};

/** Fields of a job the portal needs; nothing about money or the technician. */
const JOB_FIELDS =
  "clientName clientMobileNumber vehicleMake vehicleModel vehicleYear licensePlate issue location location_label " +
  "locationCoordinates jobType job_status assignedTechnician assigned_at accepted_at en_route_at arrived_at " +
  "started_at completed_at cancelled_at createdAt rating insurer customer_note job_reference countryCode";

const LEAD_FIELDS =
  "clientName clientMobileNumber vehicleMake vehicleModel vehicleYear licensePlate inquiry location location_label " +
  "serviceType status lost_reason lost_at createdAt insurer customer_note job_id countryCode";

function pointOf(geo) {
  const c = geo?.coordinates;
  if (!Array.isArray(c) || c.length < 2) return null;
  const [lng, lat] = c.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** "25.28, 51.52" typed as a lead's place. */
function pointOfText(text) {
  const m = String(text || "").match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

function minutesBetween(from, to) {
  if (!from || !to) return null;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.round(ms / 60000);
}

function carOf(row) {
  return [row.vehicleMake, row.vehicleModel, row.vehicleYear].filter(Boolean).join(" ");
}

/** The driver's or insurer's own note, without the cover line put before it. */
function ownNote(note, insurerName) {
  const text = String(note || "");
  const line = coverNote({ insurer: { name: insurerName || "" } });
  return text.startsWith(line) ? text.slice(line.length).trim() : text;
}

/**
 * A job as the insurer's case. `job.assignedTechnician` may be populated
 * with `currentLocation lastLocationAt` only; nothing else of it is read.
 */
function caseFromJob(job, { now = new Date(), reasons = {} } = {}) {
  const ins = job.insurer || {};
  const status = JOB_STATUS_TO_CASE[job.job_status] || "received";
  const requestedAt = ins.requested_at || job.createdAt;
  const open = OPEN_JOB_STATUSES.includes(job.job_status);

  let technician = null;
  let eta = null;
  const tech = job.assignedTechnician && typeof job.assignedTechnician === "object" ? job.assignedTechnician : null;
  if (tech && TRACKED_STATUSES.includes(job.job_status)) {
    const at = pointOf(tech.currentLocation);
    const seenAt = tech.lastLocationAt ? new Date(tech.lastLocationAt) : null;
    if (at && seenAt && now.getTime() - seenAt.getTime() <= POSITION_SHOWN_MS) {
      technician = { lat: at.lat, lng: at.lng, seen_at: seenAt };
    }
    eta = etaMinutes(job, now);
  }

  return {
    id: String(job._id),
    kind: "job",
    caseNumber: ins.caseNumber || `#${String(job._id).slice(-6).toUpperCase()}`,
    status,
    status_text: STATUS_TEXT[status],
    open,
    service: job.jobType || "",
    tow: isTow(job.jobType),
    plate: ins.plate || job.licensePlate || "",
    policyNumber: ins.policyNumber || "",
    claimNumber: ins.claimNumber || "",
    driver: { name: job.clientName || "", phone: job.clientMobileNumber || "" },
    car: carOf(job),
    place: job.location_label || "",
    point: pointOf(job.locationCoordinates),
    // Without the line we add for the technician ("X covers this visit...").
    note: ownNote(job.customer_note, ins.insurerName),
    what_happened: job.issue || "",
    covered: !!ins.covered,
    reason: ins.covered ? "" : ins.reason || "",
    reason_text: ins.covered ? "" : reasons[ins.reason] || "",
    requested_at: requestedAt,
    assigned_at: job.assigned_at || null,
    accepted_at: job.accepted_at || null,
    en_route_at: job.en_route_at || null,
    arrived_at: job.arrived_at || null,
    completed_at: job.completed_at || null,
    cancelled_at: job.cancelled_at || null,
    arrival_minutes: minutesBetween(requestedAt, job.arrived_at),
    eta_minutes: eta,
    technician,
    rating: job.job_status === "completed" && job.rating ? Number(job.rating) : null,
    opened_by: ins.opened_by ? String(ins.opened_by) : null,
    // A dealership's tow: the service centre the car is taken to (services/dealerCover.js).
    ...(ins.towDestination?.name
      ? { tow_destination: { id: ins.towDestination.branch_id ? String(ins.towDestination.branch_id) : null, name: ins.towDestination.name } }
      : {}),
  };
}

/** A lead the insurer opened that dispatch has not yet turned into a job. */
function caseFromLead(lead, { reasons = {} } = {}) {
  const ins = lead.insurer || {};
  const declined = lead.status === "lost";
  const status = declined ? "declined" : "received";
  return {
    id: String(lead._id),
    kind: "lead",
    caseNumber: ins.caseNumber || `#${String(lead._id).slice(-6).toUpperCase()}`,
    status,
    status_text: STATUS_TEXT[status],
    open: !declined,
    service: lead.serviceType || "",
    tow: isTow(lead.serviceType),
    plate: ins.plate || lead.licensePlate || "",
    policyNumber: ins.policyNumber || "",
    claimNumber: ins.claimNumber || "",
    driver: { name: lead.clientName || "", phone: lead.clientMobileNumber || "" },
    car: carOf(lead),
    place: lead.location_label || (pointOfText(lead.location) ? "" : lead.location || ""),
    point: pointOfText(lead.location),
    note: lead.customer_note || "",
    what_happened: lead.inquiry || "",
    covered: ins.covered !== false,
    reason: ins.covered === false ? ins.reason || "" : "",
    reason_text: ins.covered === false ? reasons[ins.reason] || "" : "",
    declined_reason: declined ? lead.lost_reason || "" : "",
    requested_at: lead.createdAt,
    assigned_at: null,
    accepted_at: null,
    en_route_at: null,
    arrived_at: null,
    completed_at: null,
    cancelled_at: declined ? lead.lost_at || null : null,
    arrival_minutes: null,
    eta_minutes: null,
    technician: null,
    rating: null,
    opened_by: ins.opened_by ? String(ins.opened_by) : null,
  };
}

/** The middle value: half of the list is at or below it. */
function median(values) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : Math.round((list[mid - 1] + list[mid]) / 2);
}

/** The value nine in ten are at or below (nearest-rank). */
function percentile(values, p) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!list.length) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * list.length));
  return list[rank - 1];
}

const pad = (n) => String(n).padStart(2, "0");

/** "2026-12-14" for the day `date` falls on in the zone. */
function dayKey(timezone, date) {
  const w = wallClock(timezone, new Date(date));
  return `${w.year}-${pad(w.month + 1)}-${pad(w.day)}`;
}

/** A "YYYY-MM-DD" day as [its first moment, its last moment] in the zone. */
function dayBounds(timezone, key) {
  const m = String(key || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const noon = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (noon.getUTCDate() !== Number(m[3])) return null;
  // Noon UTC is the same calendar day in every zone we work in.
  return [startOfBusinessDay(timezone, noon), endOfBusinessDay(timezone, noon)];
}

/** A "YYYY-MM" month as [first moment, last moment, first day key, last day key]. */
function monthBounds(timezone, key) {
  const m = String(key || "").match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const first = `${year}-${pad(month)}-01`;
  const last = `${year}-${pad(month)}-${pad(lastDay)}`;
  return { from: dayBounds(timezone, first)[0], to: dayBounds(timezone, last)[1], first, last };
}

/**
 * The response report over cases (already shaped by caseFromJob).
 * Arrival is counted from the request to the technician's arrival.
 */
function buildReport(cases, { targetMinutes = 60, timezone = "Asia/Qatar" } = {}) {
  const kept = cases.filter((c) => c.status !== "cancelled" && c.status !== "declined");
  const cancelled = cases.length - kept.length;
  const arrived = kept.filter((c) => Number.isFinite(c.arrival_minutes));
  const arrivals = arrived.map((c) => c.arrival_minutes);
  const within = arrived.filter((c) => c.arrival_minutes <= targetMinutes).length;
  const accepts = kept.map((c) => minutesBetween(c.requested_at, c.accepted_at)).filter((v) => v != null);
  const ratings = kept.map((c) => c.rating).filter((v) => Number.isFinite(v));
  const slowest = arrived.reduce((worst, c) => (!worst || c.arrival_minutes > worst.arrival_minutes ? c : worst), null);

  const byDay = new Map();
  const byService = new Map();
  for (const c of kept) {
    const day = dayKey(timezone, c.requested_at);
    if (!byDay.has(day)) byDay.set(day, { day, cases: 0, minutes: [] });
    const d = byDay.get(day);
    d.cases += 1;
    if (Number.isFinite(c.arrival_minutes)) d.minutes.push(c.arrival_minutes);

    const name = c.service || "Other";
    if (!byService.has(name)) byService.set(name, { service: name, cases: 0, minutes: [] });
    const s = byService.get(name);
    s.cases += 1;
    if (Number.isFinite(c.arrival_minutes)) s.minutes.push(c.arrival_minutes);
  }

  return {
    target_minutes: targetMinutes,
    cases: kept.length,
    cancelled,
    arrived: arrived.length,
    arrival_minutes: median(arrivals),
    arrival_p90_minutes: percentile(arrivals, 90),
    within_target: within,
    within_target_percent: arrived.length ? Math.round((within / arrived.length) * 100) : null,
    accept_minutes: median(accepts),
    rating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
    ratings: ratings.length,
    slowest: slowest
      ? { id: slowest.id, caseNumber: slowest.caseNumber, arrival_minutes: slowest.arrival_minutes }
      : null,
    days: [...byDay.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((d) => ({ day: d.day, cases: d.cases, arrival_minutes: median(d.minutes) })),
    services: [...byService.values()]
      .sort((a, b) => b.cases - a.cases)
      .map((s) => ({ service: s.service, cases: s.cases, arrival_minutes: median(s.minutes) })),
  };
}

const money = (n) => Math.round(Number(n || 0) * 100) / 100;

/**
 * A month's statement: every covered case completed in the month, priced by
 * the contract. `completed` are cases completed in the month; `cancelled`
 * how many of the month's cases were cancelled; `carsStarted` how many cars
 * began cover in the month.
 */
function buildStatement({ insurer, completed, cancelled = 0, carsStarted = 0, currency = "QAR" }) {
  const feeVisit = Number(insurer.feePerVisit) || 0;
  const feeTow = Number(insurer.feePerTow) || 0;
  const feeCar = Number(insurer.feePerCarPerYear) || 0;
  const covered = completed.filter((c) => c.covered);
  const tows = covered.filter((c) => c.tow);
  const visits = covered.filter((c) => !c.tow);
  const lines = [
    { key: "visits", item: "Covered visits", number: visits.length, rate: feeVisit, amount: money(visits.length * feeVisit) },
    { key: "tows", item: "Covered tows", number: tows.length, rate: feeTow, amount: money(tows.length * feeTow) },
    {
      key: "cars",
      item: "Cars starting cover this month",
      number: carsStarted,
      rate: feeCar,
      amount: money(carsStarted * feeCar),
    },
  ];
  return {
    currency,
    lines,
    total: money(lines.reduce((sum, l) => sum + l.amount, 0)),
    covered_cases: covered.length,
    not_covered: completed.length - covered.length,
    cancelled,
    cases: covered
      .slice()
      .sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at))
      .map((c) => ({
        id: c.id,
        caseNumber: c.caseNumber,
        completed_at: c.completed_at,
        plate: c.plate,
        policyNumber: c.policyNumber,
        claimNumber: c.claimNumber,
        service: c.service,
        arrival_minutes: c.arrival_minutes,
        amount: c.tow ? feeTow : feeVisit,
      })),
  };
}

module.exports = {
  JOB_FIELDS,
  LEAD_FIELDS,
  OPEN_JOB_STATUSES,
  OPEN_LEAD_STATUSES,
  STATUS_TEXT,
  buildReport,
  buildStatement,
  caseFromJob,
  caseFromLead,
  dayBounds,
  dayKey,
  median,
  minutesBetween,
  monthBounds,
  percentile,
  pointOfText,
};
