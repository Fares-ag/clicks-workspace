// The demo's server, in the browser. api.js sends every call here while the
// demo is on (demoMode.js); each answer has the shape the real portal API
// gives (clicks-api/clicks-admin-api/src/controllers/insurerPortalController.js),
// on the made-up data of demoData.js and the live cases of simulator.js.
// Nothing is sent anywhere. A change that would be saved for real (the team,
// cars, settings) answers "Not in the demo".

import { DEMO_INSURER_NAME, DEMO_SERVICES, demoSession } from "./demoMode.js";
import { AREAS, DAY_MS, FEES, LIMITS, TARGET, addDays, dayKeyOf, dayStart, hourOf, isTow, makeCars, makeHistory, onCoverAt, pointIn, seeded } from "./demoData.js";
import { caseAt, createSimulator } from "./simulator.js";
import { service as shortService } from "../format.js";

export const NOT_IN_DEMO = "Not in the demo. In your own portal, this is saved for real.";
export const NO_DOWNLOAD_IN_DEMO = "Not in the demo. In your own portal, this downloads an Excel file.";

class DemoError extends Error {
  constructor(status, body) {
    super(body.message);
    this.status = status;
    this.code = body.code;
    this.body = body;
  }
}
const refuse = (status, code, message, extra = {}) => new DemoError(status, { code, message, ...extra });
const notInDemo = (message = NOT_IN_DEMO) => refuse(403, "NOT_IN_DEMO", message);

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
const REASONS = {
  cancelled: "This car was taken off cover",
  not_started: "Cover has not started yet",
  expired: "Cover has ended",
  service_not_covered: "This service is not part of the cover",
  limit_used: "Every covered visit has been used",
  tow_limit_used: "Every covered tow has been used",
};

// ---------------------------------------------------------------- the data

let state = null;

function world() {
  if (state) return state;
  const now = Date.now();
  const cars = makeCars(dayKeyOf(now));
  const history = makeHistory(cars, now);
  const sim = createSimulator({ cars, startNumber: history.length, now });
  state = { cars, byId: new Map(cars.map((c) => [c.id, c])), history, sim, alerts: [], readIds: new Set(), alertSeq: 0 };
  state.alerts = sampleAlerts(now);
  return state;
}

const plateDigits = (text) => String(text || "").replace(/\D/g, "");
const carText = (car) => [car.vehicleMake, car.vehicleModel, car.vehicleYear].filter(Boolean).join(" ");

/** Is a visit of this car covered for this service at `t`? Usage counts the car's earlier cases. */
function verdict(car, t, jobType, { exceptId } = {}) {
  const u = usageOf(car, t, exceptId);
  let carReason = "";
  if (car.status !== "active") carReason = "cancelled";
  else if (t < Date.parse(car.coverStart)) carReason = "not_started";
  else if (t >= Date.parse(car.coverEnd) + DAY_MS) carReason = "expired";
  let visitReason = carReason;
  if (!visitReason && jobType) {
    if (!DEMO_SERVICES.includes(jobType)) visitReason = "service_not_covered";
    else if (u.visits >= LIMITS.visitLimit) visitReason = "limit_used";
    else if (isTow(jobType) && u.tows >= LIMITS.towLimit) visitReason = "tow_limit_used";
  }
  const reason = jobType ? visitReason : carReason;
  return { covered: !reason, reason, active: !carReason, usage: u };
}

/** Covered visits and tows of the car in its cover period, up to `t`. */
function usageOf(car, t = Date.now(), exceptId = null) {
  const start = Date.parse(car.coverStart);
  const end = Date.parse(car.coverEnd) + DAY_MS;
  let visits = 0;
  let tows = 0;
  const count = (service, at) => {
    if (at < start || at >= end || at > t) return;
    visits += 1;
    if (isTow(service)) tows += 1;
  };
  const w = world();
  for (const c of w.history) {
    if (c.carId === car.id && c.id !== exceptId && c.covered && c.status !== "cancelled") count(c.service, Date.parse(c.requested_at));
  }
  for (const c of w.sim.live) {
    if (c.carId === car.id && c.id !== exceptId && c.startAt <= t && coverOfLive(c).covered) count(c.service, c.startAt);
  }
  return {
    visits,
    tows,
    visitLimit: LIMITS.visitLimit,
    towLimit: LIMITS.towLimit,
    visitsLeft: Math.max(0, LIMITS.visitLimit - visits),
    towsLeft: Math.max(0, LIMITS.towLimit - tows),
  };
}

/** Every case at moment `t`: the past ones and the live ones, newest first. */
function allCases(t = Date.now()) {
  const w = world();
  const live = w.sim.live
    .filter((c) => c.startAt <= t)
    .map((c) => caseAt(c, t, { coveredOf: (x) => coverOfLive(x) }));
  return [...live, ...w.history].sort((a, b) => Date.parse(b.requested_at) - Date.parse(a.requested_at));
}

const liveCover = new Map();
/** A live case's cover is decided once, when it starts, as the real server does. */
function coverOfLive(c) {
  if (!liveCover.has(c.id)) {
    liveCover.set(c.id, { covered: true, reason: "" });
    const car = world().byId.get(c.carId);
    const v = verdict(car, c.startAt, c.service, { exceptId: c.id });
    liveCover.set(c.id, { covered: v.covered, reason: v.reason });
  }
  return liveCover.get(c.id);
}

/** A case as the portal is given it: no technician, no money, nothing internal. */
function shown(c) {
  const car = world().byId.get(c.carId) || {};
  return {
    id: c.id,
    kind: c.kind || "job",
    caseNumber: c.caseNumber,
    status: c.status,
    status_text: STATUS_TEXT[c.status],
    open: !!c.open,
    service: c.service,
    tow: isTow(c.service),
    plate: car.plate || "",
    policyNumber: car.policyNumber || "",
    claimNumber: c.claimNumber || "",
    driver: { ...c.driver },
    car: carText(car),
    place: c.place || "",
    point: c.point ? { ...c.point } : null,
    note: c.note || "",
    what_happened: "",
    covered: !!c.covered,
    reason: c.covered ? "" : c.reason || "",
    reason_text: c.covered ? "" : REASONS[c.reason] || "",
    requested_at: c.requested_at,
    assigned_at: c.assigned_at,
    accepted_at: c.accepted_at,
    en_route_at: c.en_route_at,
    arrived_at: c.arrived_at,
    completed_at: c.completed_at,
    cancelled_at: c.cancelled_at,
    arrival_minutes: c.arrival_minutes,
    eta_minutes: c.eta_minutes ?? null,
    technician: c.technician ? { ...c.technician } : null,
    opened_by: c.opened_by_name ? "demo-login" : null,
    opened_by_name: c.opened_by_name || "",
    ...(c.track_sent_at ? { trackLink: { sentAt: c.track_sent_at } } : {}),
  };
}

// ------------------------------------------------------------ the answers

function median(values) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : Math.round((list[mid - 1] + list[mid]) / 2);
}

function percentile(values, p) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!list.length) return null;
  return list[Math.max(1, Math.ceil((p / 100) * list.length)) - 1];
}

const minutesBetween = (from, to) => (from && to ? Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000)) : null);
const kept = (c) => c.status !== "cancelled" && c.status !== "declined";

function me() {
  const s = demoSession();
  const now = Date.now();
  s.insurer.cars_on_cover = world().cars.filter((c) => onCoverAt(c, now)).length;
  return s;
}

function findCar(q) {
  const w = world();
  const text = String(q || "").trim();
  const digits = plateDigits(text);
  let found = digits.length >= 4 ? w.cars.filter((c) => plateDigits(c.plate) === digits) : [];
  if (!found.length) found = w.cars.filter((c) => c.policyNumber.toLowerCase() === text.toLowerCase());
  if (!found.length && digits.length >= 7) found = w.cars.filter((c) => plateDigits(c.holderPhone).endsWith(digits));
  if (!found.length && /[a-z]{3,}/i.test(text)) found = w.cars.filter((c) => c.holderName.toLowerCase().includes(text.toLowerCase()));
  return found;
}

function openCaseOf(car, t) {
  const open = allCases(t).find((c) => c.carId === car.id && c.open);
  return open ? { id: open.id, caseNumber: open.caseNumber } : null;
}

function coverAnswer(car, jobType, t = Date.now()) {
  const v = verdict(car, t, jobType);
  return {
    found: true,
    active: v.active,
    covered: v.covered,
    reason: v.reason,
    reason_text: REASONS[v.reason] || "",
    insurer: { id: "demo-insurer", name: DEMO_INSURER_NAME, hotline: "" },
    vehicle: {
      id: car.id,
      plate: car.plate,
      policyNumber: car.policyNumber,
      holderName: car.holderName,
      holderPhone: car.holderPhone,
      vehicleMake: car.vehicleMake,
      vehicleModel: car.vehicleModel,
      vehicleYear: car.vehicleYear,
      vinNumber: car.vinNumber,
      coverStart: car.coverStart,
      coverEnd: car.coverEnd,
      status: car.status,
    },
    services: DEMO_SERVICES,
    usage: v.usage,
  };
}

function lookUpCover(params) {
  const q = String(params.q || "").trim();
  if (q.length < 2) throw refuse(400, "MISSING", "Type a plate, a policy number or the driver's phone");
  const found = findCar(q);
  if (found.length > 1) {
    return {
      found: false,
      ambiguous: true,
      matches: found.slice(0, 8).map((c) => ({ id: c.id, term: c.plate, plate: c.plate, car: carText(c), holderName: c.holderName })),
    };
  }
  if (!found.length) return { found: false };
  const answer = coverAnswer(found[0], params.jobType || undefined);
  answer.open_case = openCaseOf(found[0], Date.now());
  return answer;
}

function nearestArea(point) {
  let best = AREAS[0];
  let bestD = Infinity;
  for (const a of AREAS) {
    const d = (a.lat - point.lat) ** 2 + (a.lng - point.lng) ** 2;
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

function openCase(body = {}) {
  const w = world();
  const now = Date.now();
  const car = w.byId.get(String(body.vehicle_id || ""));
  const jobType = String(body.jobType || "").trim();
  if (!car) throw refuse(400, "NO_CAR", "Check the car's cover first");
  if (!DEMO_SERVICES.includes(jobType)) throw refuse(400, "NO_SERVICE", "Choose what happened");
  const cover = coverAnswer(car, jobType, now);
  if (!cover.covered && body.send_uncovered !== true) {
    throw refuse(409, "NOT_COVERED", cover.reason_text || "This visit is not covered", { cover });
  }
  const already = openCaseOf(car, now);
  if (already) throw refuse(409, "ALREADY_OPEN", `This car already has an open case, ${already.caseNumber}`, { open_case: already });
  const phone = String(body.driverPhone || car.holderPhone || "").trim();
  if (plateDigits(phone).length < 7) throw refuse(400, "NO_PHONE", "Enter the driver's phone number, so the technician can call");
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const hasPin = body.lat != null && body.lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  const place = String(body.place || "").trim().slice(0, 500);
  if (!hasPin && place.length < 3) throw refuse(400, "NO_PLACE", "Say where the car is: mark it on the map or type the place");
  const rand = seeded(now % 99991);
  let area;
  let point;
  if (hasPin) {
    point = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
    area = nearestArea(point);
  } else {
    area = AREAS.find((a) => place.toLowerCase().includes(a.name.toLowerCase())) || AREAS[Math.floor(rand() * AREAS.length)];
    point = pointIn(area, rand);
  }
  const c = w.sim.openByVisitor({
    at: now,
    car,
    service: jobType,
    point,
    place,
    area,
    driver: { name: String(body.driverName || "").trim().slice(0, 120) || car.holderName, phone },
    claimNumber: String(body.claimNumber || "").trim().slice(0, 80),
    note: String(body.note || "").trim().slice(0, 500),
  });
  addAlert({ event: "case_opened", title: `New case ${c.caseNumber}`, body: `${jobType} for plate ${car.plate}. Opened by Demo visitor.`, link: `/cases/${c.id}`, case_id: c.id, at: now });
  return { message: "Sent to Sanad. A technician is being found.", case: shown(caseAt(c, now, { coveredOf: coverOfLive })), office_alerted: true };
}

function liveCases() {
  const w = world();
  const now = Date.now();
  w.sim.advance(now);
  const all = allCases(now);
  const open = all.filter((c) => c.open).map(shown);
  const today = dayKeyOf(now);
  const todays = all.filter((c) => c.kind === "job" && c.status !== "cancelled" && dayKeyOf(c.requested_at) === today);
  const etas = open.filter((c) => c.status === "on_the_way").map((c) => c.eta_minutes).filter((v) => v != null);
  return {
    now: new Date(now).toISOString(),
    cases: open,
    summary: {
      open: open.length,
      waiting: open.filter((c) => c.status === "received").length,
      on_the_way: open.filter((c) => c.status === "on_the_way").length,
      nearest_eta_minutes: etas.length ? Math.min(...etas) : null,
      on_site: open.filter((c) => c.status === "on_site").length,
      today_cases: todays.length,
      today_arrival_minutes: median(todays.map((c) => c.arrival_minutes)),
    },
    target_minutes: TARGET,
  };
}

function matches(c, q) {
  const text = q.toLowerCase();
  const car = world().byId.get(c.carId) || {};
  const digits = plateDigits(q);
  return (
    c.caseNumber.toLowerCase().includes(text) ||
    (c.claimNumber || "").toLowerCase().includes(text) ||
    (car.policyNumber || "").toLowerCase().includes(text) ||
    (c.driver?.name || "").toLowerCase().includes(text) ||
    (digits.length >= 3 && plateDigits(car.plate).includes(digits))
  );
}

const pageOf = (params) => Math.max(1, Math.floor(Number(params.page)) || 1);
const limitOf = (params) => Math.min(100, Math.max(1, Math.floor(Number(params.limit)) || 25));
const validDay = (key) => /^\d{4}-\d{2}-\d{2}$/.test(String(key || ""));

function listCases(params) {
  const now = Date.now();
  world().sim.advance(now);
  const status = params.status || "all";
  const q = String(params.q || "").trim();
  let list = allCases(now);
  if (status === "open") list = list.filter((c) => c.open);
  else if (status === "completed") list = list.filter((c) => c.status === "completed");
  else if (status === "cancelled") list = list.filter((c) => c.status === "cancelled" || c.status === "declined");
  else if (status !== "all") throw refuse(400, "BAD_STATUS", "No such status");
  if ((params.from && !validDay(params.from)) || (params.to && !validDay(params.to))) throw refuse(400, "BAD_DATE", "Dates are written as 2026-12-31");
  if (params.from) list = list.filter((c) => dayKeyOf(c.requested_at) >= params.from);
  if (params.to) list = list.filter((c) => dayKeyOf(c.requested_at) <= params.to);
  if (q) list = list.filter((c) => matches(c, q));
  const page = pageOf(params);
  const limit = limitOf(params);
  return {
    cases: list.slice((page - 1) * limit, page * limit).map(shown),
    total: list.length,
    page,
    pages: Math.max(1, Math.ceil(list.length / limit)),
  };
}

function caseById(id, t = Date.now()) {
  world().sim.advance(t);
  const c = allCases(t).find((x) => x.id === id);
  if (!c) throw refuse(404, "NOT_FOUND", "That case was not found");
  return c;
}

function getCase(id) {
  const now = Date.now();
  const c = caseById(id, now);
  const out = shown(c);
  if (c.status === "completed") {
    out.proof = {
      signature: {
        signed_at: c.completed_at,
        signed_by: c.driver?.name || "",
        place: c.place || "",
        point: c.point,
        image: `/cases/${c.id}/signature`,
      },
      photos: [
        { id: "arrival", stage: "arrival", stage_text: "On arrival", taken_at: c.arrived_at, uploaded_at: c.arrived_at, point: c.point, image: `/cases/${c.id}/photos/arrival` },
        { id: "end", stage: "end", stage_text: "At the end", taken_at: c.completed_at, uploaded_at: c.completed_at, point: c.point, image: `/cases/${c.id}/photos/end` },
      ],
    };
  }
  const car = world().byId.get(c.carId);
  return { now: new Date(now).toISOString(), case: out, usage: car ? usageOf(car, now) : null, target_minutes: TARGET };
}

// Pictures of the proof: drawn here, marked as samples.
function signatureSvg(name) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180"><rect width="480" height="180" fill="#fff"/><path d="M40 120 C 70 40, 100 160, 130 90 S 180 60, 200 110 S 260 150, 290 80 S 350 70, 370 115 S 420 120, 440 95" fill="none" stroke="#1d2a5c" stroke-width="4" stroke-linecap="round"/><line x1="30" y1="148" x2="450" y2="148" stroke="#d0d5dd"/><text x="30" y="170" font-family="Inter, Arial, sans-serif" font-size="13" fill="#667085">Sample signature · ${escapeXml(name)}</text></svg>`;
}

function photoSvg(stage, service) {
  const top = stage === "end" ? "#067647" : "#981f1f";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4e7ec"/><stop offset="1" stop-color="#98a2b3"/></linearGradient></defs><rect width="640" height="420" fill="url(#g)"/><rect x="150" y="170" width="340" height="110" rx="34" fill="#475467"/><rect x="200" y="125" width="230" height="70" rx="26" fill="#667085"/><circle cx="225" cy="285" r="34" fill="#17181a"/><circle cx="415" cy="285" r="34" fill="#17181a"/><rect x="0" y="0" width="640" height="44" fill="${top}"/><text x="20" y="29" font-family="Inter, Arial, sans-serif" font-size="18" font-weight="600" fill="#fff">Sample photo · ${stage === "end" ? "At the end" : "On arrival"}</text><text x="20" y="400" font-family="Inter, Arial, sans-serif" font-size="15" fill="#fff">${escapeXml(shortService(service))}, made up for the demo</text></svg>`;
}

const escapeXml = (s) => String(s || "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]);
const svgResponse = (svg) => new Response(new Blob([svg], { type: "image/svg+xml" }), { status: 200, headers: { "Content-Type": "image/svg+xml" } });

// ------------------------------------------------------------------- cars

function carStatus(car, used, now) {
  if (car.status !== "active") return { key: "off", text: "Taken off cover" };
  if (now < Date.parse(car.coverStart)) return { key: "soon", text: "Not started" };
  const end = Date.parse(car.coverEnd) + DAY_MS - 1;
  if (now > end) return { key: "ended", text: "Ended" };
  if (used >= LIMITS.visitLimit) return { key: "used", text: "Visits used" };
  const daysLeft = Math.ceil((end - now) / DAY_MS);
  if (daysLeft <= 30) return { key: "ending", text: daysLeft <= 1 ? "Ends today" : `Ends in ${daysLeft} days` };
  return { key: "on", text: "On cover" };
}

function carRow(car, now) {
  const u = usageOf(car, now);
  return {
    id: car.id,
    plate: car.plate,
    policyNumber: car.policyNumber,
    holderName: car.holderName,
    holderPhone: car.holderPhone,
    car: carText(car),
    vehicleMake: car.vehicleMake,
    vehicleModel: car.vehicleModel,
    vehicleYear: car.vehicleYear,
    vinNumber: car.vinNumber,
    coverStart: car.coverStart,
    coverEnd: car.coverEnd,
    visits: u.visits,
    tows: u.tows,
    status: carStatus(car, u.visits, now),
  };
}

function listCars(params) {
  const now = Date.now();
  const w = world();
  const show = params.show || "all";
  const q = String(params.q || "").trim().toLowerCase();
  let rows = w.cars.slice().sort((a, b) => b.createdAt - a.createdAt).map((c) => carRow(c, now));
  if (show === "on") rows = rows.filter((r) => ["on", "ending", "used"].includes(r.status.key));
  else if (show === "ending") rows = rows.filter((r) => r.status.key === "ending");
  else if (show === "ended") rows = rows.filter((r) => r.status.key === "ended");
  else if (show === "off") rows = rows.filter((r) => r.status.key === "off");
  if (q) {
    const digits = plateDigits(q);
    rows = rows.filter(
      (r) =>
        r.policyNumber.toLowerCase().includes(q) ||
        r.holderName.toLowerCase().includes(q) ||
        (digits.length >= 2 && (plateDigits(r.plate).startsWith(digits) || plateDigits(r.holderPhone).includes(digits)))
    );
  }
  const page = pageOf(params);
  const limit = limitOf(params);
  const all = w.cars.map((c) => carRow(c, now));
  const monthStart = dayStart(`${dayKeyOf(now).slice(0, 8)}01`);
  return {
    cars: rows.slice((page - 1) * limit, page * limit),
    total: rows.length,
    page,
    pages: Math.max(1, Math.ceil(rows.length / limit)),
    visitLimit: LIMITS.visitLimit,
    towLimit: LIMITS.towLimit,
    summary: {
      on_cover: all.filter((r) => ["on", "ending", "used"].includes(r.status.key)).length,
      added_this_month: w.cars.filter((c) => c.createdAt >= monthStart).length,
      ending_soon: all.filter((r) => r.status.key === "ending").length,
      no_visits_left: all.filter((r) => r.status.key === "used").length,
      last_change_at: new Date(Math.max(...w.cars.map((c) => c.createdAt))).toISOString(),
    },
  };
}

// --------------------------------------------------------------- reports

function casesBetween(fromKey, toKey, t = Date.now()) {
  return allCases(t).filter((c) => c.kind === "job" && dayKeyOf(c.requested_at) >= fromKey && dayKeyOf(c.requested_at) <= toKey);
}

function buildReport(list) {
  const keptList = list.filter(kept);
  const arrived = keptList.filter((c) => Number.isFinite(c.arrival_minutes));
  const arrivals = arrived.map((c) => c.arrival_minutes);
  const within = arrived.filter((c) => c.arrival_minutes <= TARGET).length;
  const accepts = keptList.map((c) => minutesBetween(c.requested_at, c.accepted_at)).filter((v) => v != null);
  const slowest = arrived.reduce((worst, c) => (!worst || c.arrival_minutes > worst.arrival_minutes ? c : worst), null);
  const byDay = new Map();
  const byService = new Map();
  for (const c of keptList.slice().sort((a, b) => Date.parse(a.requested_at) - Date.parse(b.requested_at))) {
    const day = dayKeyOf(c.requested_at);
    if (!byDay.has(day)) byDay.set(day, { day, cases: 0, minutes: [] });
    byDay.get(day).cases += 1;
    if (Number.isFinite(c.arrival_minutes)) byDay.get(day).minutes.push(c.arrival_minutes);
    if (!byService.has(c.service)) byService.set(c.service, { service: c.service, cases: 0, minutes: [] });
    byService.get(c.service).cases += 1;
    if (Number.isFinite(c.arrival_minutes)) byService.get(c.service).minutes.push(c.arrival_minutes);
  }
  return {
    target_minutes: TARGET,
    cases: keptList.length,
    cancelled: list.length - keptList.length,
    arrived: arrived.length,
    arrival_minutes: median(arrivals),
    arrival_p90_minutes: percentile(arrivals, 90),
    within_target: within,
    within_target_percent: arrived.length ? Math.round((within / arrived.length) * 100) : null,
    accept_minutes: median(accepts),
    slowest: slowest ? { id: slowest.id, caseNumber: slowest.caseNumber, arrival_minutes: slowest.arrival_minutes } : null,
    days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map((d) => ({ day: d.day, cases: d.cases, arrival_minutes: median(d.minutes) })),
    services: [...byService.values()].sort((a, b) => b.cases - a.cases).map((s) => ({ service: s.service, cases: s.cases, arrival_minutes: median(s.minutes) })),
  };
}

function reports(params) {
  const today = dayKeyOf(Date.now());
  const from = params.from || `${today.slice(0, 8)}01`;
  const to = params.to || today;
  if (!validDay(from) || !validDay(to)) throw refuse(400, "BAD_DATE", "Dates are written as 2026-12-31");
  if (to < from) throw refuse(400, "BAD_DATE", "The last day is before the first day");
  return { from, to, ...buildReport(casesBetween(from, to)) };
}

function monthBounds(key) {
  const m = String(key || "").match(/^(\d{4})-(\d{2})$/);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { first: `${key}-01`, last: `${key}-${String(last).padStart(2, "0")}` };
}

const previousMonth = (key) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

function statement(params) {
  const now = Date.now();
  const month = params.month || dayKeyOf(now).slice(0, 7);
  const bounds = monthBounds(month);
  if (!bounds) throw refuse(400, "BAD_MONTH", "A month is written as 2026-12");
  const all = allCases(now).filter((c) => c.kind === "job");
  const completed = all.filter((c) => c.status === "completed" && dayKeyOf(c.completed_at).slice(0, 7) === month);
  const cancelled = all.filter((c) => c.status === "cancelled" && dayKeyOf(c.requested_at).slice(0, 7) === month).length;
  const carsStarted = world().cars.filter((c) => c.coverStart.slice(0, 7) === month).length;
  const covered = completed.filter((c) => c.covered);
  const tows = covered.filter((c) => isTow(c.service));
  const visits = covered.filter((c) => !isTow(c.service));
  const money = (n) => Math.round(n * 100) / 100;
  const lines = [
    { key: "visits", item: "Covered visits", number: visits.length, rate: FEES.visit, amount: money(visits.length * FEES.visit) },
    { key: "tows", item: "Covered tows", number: tows.length, rate: FEES.tow, amount: money(tows.length * FEES.tow) },
    { key: "cars", item: "Cars starting cover this month", number: carsStarted, rate: FEES.carPerYear, amount: money(carsStarted * FEES.carPerYear) },
  ];
  return {
    month,
    first_day: bounds.first,
    last_day: bounds.last,
    open: now < dayStart(bounds.last) + DAY_MS,
    currency: "QAR",
    lines,
    total: money(lines.reduce((s, l) => s + l.amount, 0)),
    covered_cases: covered.length,
    not_covered: completed.length - covered.length,
    cancelled,
    cases: covered
      .slice()
      .sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at))
      .map((c) => {
        const car = world().byId.get(c.carId) || {};
        return {
          id: c.id,
          caseNumber: c.caseNumber,
          completed_at: c.completed_at,
          plate: car.plate || "",
          policyNumber: car.policyNumber || "",
          claimNumber: c.claimNumber || "",
          service: c.service,
          arrival_minutes: c.arrival_minutes,
          amount: isTow(c.service) ? FEES.tow : FEES.visit,
        };
      }),
  };
}

// ---------------------------------------------------------- monthly report
// The shapes of clicks-shared/services/insurerMonthlyReport.js.

const BUCKETS = [
  { label: "Under 15 min", from: 0, to: 15 },
  { label: "15 to 30", from: 15, to: 30 },
  { label: "30 to 45", from: 30, to: 45 },
  { label: "45 to 60", from: 45, to: 60 },
  { label: "Over 60", from: 60, to: null },
];
const PROBLEM_LABELS = {
  "Battery Replacement": "Battery",
  "Jump Start": "Flat battery, jump start",
  "Flat Tire": "Flat tyre",
  "Lock Out": "Locked out",
  "Fuel Delivery": "Out of fuel",
  Towing: "Towed to a garage",
};
/** The sample data starts three months back. */
const firstSampleMonth = (now) => previousMonth(previousMonth(previousMonth(dayKeyOf(now).slice(0, 7))));

/** This month (so far) and every month of the sample data before it, newest first. */
function sampleMonths(now = Date.now()) {
  const months = [];
  const first = firstSampleMonth(now);
  for (let key = dayKeyOf(now).slice(0, 7); key >= first; key = previousMonth(key)) months.push(key);
  return months;
}

function monthJobs(key) {
  const b = monthBounds(key);
  return casesBetween(b.first, b.last);
}

function figuresOf(jobs) {
  const list = jobs.filter(kept);
  const arrived = list.filter((c) => Number.isFinite(c.arrival_minutes));
  const arrivals = arrived.map((c) => c.arrival_minutes);
  const onTime = arrived.filter((c) => c.arrival_minutes <= TARGET).length;
  const byService = new Map();
  const byArea = new Map();
  const byHour = new Map();
  for (const c of list) {
    if (!byService.has(c.service)) {
      byService.set(c.service, { service: c.service, label: PROBLEM_LABELS[c.service] || c.service, cases: 0, fixedOnSpot: isTow(c.service) ? null : 0 });
    }
    const s = byService.get(c.service);
    s.cases += 1;
    if (s.fixedOnSpot != null && c.status === "completed" && c.fixed_on_spot) s.fixedOnSpot += 1;
    byArea.set(c.area, (byArea.get(c.area) || 0) + 1);
    const h = hourOf(c.requested_at);
    byHour.set(h, (byHour.get(h) || 0) + 1);
  }
  return {
    cases: list.length,
    cancelled: jobs.length - list.length,
    onTime: { count: onTime, total: arrived.length, pct: arrived.length ? Math.round((onTime / arrived.length) * 100) : null },
    arrival: {
      median: median(arrivals),
      p90: percentile(arrivals, 90),
      buckets: BUCKETS.map((k) => ({ ...k, count: arrivals.filter((m) => m >= k.from && (k.to == null || m < k.to)).length })),
    },
    problems: [...byService.values()].sort((a, b) => b.cases - a.cases || a.label.localeCompare(b.label)),
    areas: [...byArea.entries()].map(([area, cases]) => ({ area, cases })).sort((a, b) => b.cases - a.cases || a.area.localeCompare(b.area)),
    busiestHours: [...byHour.entries()]
      .map(([hour, cases]) => ({ hour, cases }))
      .sort((a, b) => b.cases - a.cases || a.hour - b.hour)
      .slice(0, 3),
    lateCases: arrived
      .filter((c) => c.arrival_minutes > TARGET)
      .sort((a, b) => Date.parse(a.requested_at) - Date.parse(b.requested_at))
      .map((c) => ({ caseNumber: c.caseNumber, date: c.requested_at, area: c.area, arrivedAfterMin: c.arrival_minutes, reason: c.late_reason || "No reason recorded" })),
  };
}

const monthReady = (key, now = Date.now()) => now >= dayStart(monthBounds(key).last) + DAY_MS;

function monthlyList() {
  const now = Date.now();
  world().sim.advance(now);
  return {
    months: sampleMonths(now).map((key) => {
      const f = figuresOf(monthJobs(key));
      return { month: key, ready: monthReady(key, now), cases: f.cases, onTimePct: f.onTime.pct, medianArrivalMin: f.arrival.median };
    }),
    settings: { enabled: true, recipients: [{ name: "Layla Example", email: "claims@demo-insurance.example" }], language: "both" },
    promiseMinutes: TARGET,
    logo: null,
  };
}

function monthly(key) {
  const now = Date.now();
  const b = monthBounds(key);
  if (!b || key > dayKeyOf(now).slice(0, 7)) throw refuse(404, "NOT_FOUND", "That month's report was not found");
  world().sim.advance(now);
  return {
    month: key,
    ready: monthReady(key, now),
    insurer: { name: DEMO_INSURER_NAME, kind: "insurer", logo: null },
    period: { from: b.first, to: b.last },
    timezone: "Asia/Qatar",
    promiseMinutes: TARGET,
    previousCases: figuresOf(monthJobs(previousMonth(key))).cases,
    ...figuresOf(monthJobs(key)),
    generatedAt: new Date(now).toISOString(),
  };
}

// ------------------------------------------------------------------ alerts

function addAlert({ event, title, body, link = "", case_id = null, at = Date.now(), read = false }) {
  const w = world();
  w.alertSeq += 1;
  const id = `alert-${w.alertSeq}`;
  w.alerts.unshift({ id, event, title, body, link, caseNumber: "", case_id, createdAt: new Date(at).toISOString() });
  if (read) w.readIds.add(id);
}

function sampleAlerts(now) {
  const w = state;
  const out = [];
  const push = (a, read) => {
    w.alertSeq += 1;
    const id = `alert-${w.alertSeq}`;
    out.push({ id, caseNumber: "", case_id: null, link: "", ...a });
    if (read) w.readIds.add(id);
  };
  const plate = (c) => w.byId.get(c.carId)?.plate || "";
  const live = w.sim.live.slice().sort((a, b) => b.startAt - a.startAt);
  if (live[0]) push({ event: "case_opened", title: `New case ${live[0].caseNumber}`, body: `${live[0].service} for plate ${w.byId.get(live[0].carId).plate}. Opened by Sanad's office.`, link: `/cases/${live[0].id}`, case_id: live[0].id, createdAt: new Date(live[0].startAt).toISOString() }, false);
  if (live[1]) push({ event: "on_the_way", title: `Technician on the way: ${live[1].caseNumber}`, body: `The technician is driving to plate ${w.byId.get(live[1].carId).plate}.`, link: `/cases/${live[1].id}`, case_id: live[1].id, createdAt: new Date(live[1].startAt + 35000).toISOString() }, false);
  const done = w.history.filter((c) => c.status === "completed").slice(-4).reverse();
  if (done[0]) push({ event: "finished", title: `Case finished: ${done[0].caseNumber}`, body: `The work on plate ${plate(done[0])} is done. Open the case for the report.`, link: `/cases/${done[0].id}`, case_id: done[0].id, createdAt: done[0].completed_at }, false);
  const late = w.history.filter((c) => c.arrival_minutes > TARGET).slice(-1)[0];
  if (late) push({ event: "running_late", title: `Running late: ${late.caseNumber}`, body: `No arrival yet for plate ${plate(late)}, ${TARGET + 1} min after the request (target ${TARGET} min). Sanad's dispatch is on it.`, link: `/cases/${late.id}`, case_id: late.id, createdAt: new Date(Date.parse(late.requested_at) + (TARGET + 1) * 60000).toISOString() }, true);
  const ending = w.cars.filter((c) => carStatus(c, 0, now).key === "ending").map((c) => c.plate);
  if (ending.length) {
    push({ event: "cover_ending", title: `${ending.length} cars' cover ends within 30 days`, body: `${ending.slice(0, -1).join(", ")} and ${ending[ending.length - 1]}. Renew them on your covered cars list.`, link: "/cars", createdAt: new Date(Math.min(dayStart(dayKeyOf(now)) + 8 * 60 * 60 * 1000, now - 60 * 60 * 1000)).toISOString() }, true);
  }
  for (const c of done.slice(1)) {
    push({ event: "finished", title: `Case finished: ${c.caseNumber}`, body: `The work on plate ${plate(c)} is done. Open the case for the report.`, link: `/cases/${c.id}`, case_id: c.id, createdAt: c.completed_at }, true);
  }
  return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function listAlerts(params) {
  const w = world();
  const limit = limitOf({ limit: params.limit || 20 });
  const page = pageOf(params);
  const rows = w.alerts.map((a) => ({ ...a, read: w.readIds.has(a.id) }));
  const unread = rows.filter((a) => !a.read).length;
  const list = params.unread === "1" ? rows.filter((a) => !a.read) : rows;
  return { alerts: list.slice((page - 1) * limit, page * limit), unread, page, pages: Math.max(1, Math.ceil(list.length / limit)), total: list.length };
}

function readAlerts(body = {}) {
  const w = world();
  if (body.all) w.alerts.forEach((a) => w.readIds.add(a.id));
  else (Array.isArray(body.ids) ? body.ids : []).forEach((id) => w.readIds.add(String(id)));
  return { unread: w.alerts.filter((a) => !w.readIds.has(a.id)).length };
}

// ------------------------------------------------------------------ router

const wait = () => new Promise((r) => setTimeout(r, 120 + Math.floor(Math.random() * 160)));
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

// Garages, tow rules, plans and uploads for the demo insurer (made up; the Doha area).
const DEMO_PLANS = [
  { id: "plan-silver", name: "Silver", brands: [], months: 12, coveredServices: ["Battery Replacement", "Flat Tire", "Jump Start"], visitLimit: 2, towLimit: 0, partsIncluded: false, waitingDays: null, isActive: true },
  { id: "plan-gold", name: "Gold", brands: [], months: 12, coveredServices: ["Towing", "Accident", "Battery Replacement", "Flat Tire", "Jump Start"], visitLimit: 4, towLimit: 2, partsIncluded: false, waitingDays: 0, isActive: true },
];
function demoGarages() {
  const g = (id, kind, kind_text, name, address, brands, lat, lng, towed) => ({
    id, kind, kind_text, name, address, brands, hours: "Sat to Thu, 7:00 to 19:00", phone: "", location: { lat, lng }, isActive: true, towed_30_days: towed,
  });
  return {
    garages: [
      g("g-agency-1", "agency", "Brand workshop", "Toyota agency, Al Sadd", "Al Sadd, Doha", ["Toyota", "Lexus"], 25.28, 51.5, 6),
      g("g-agency-2", "agency", "Brand workshop", "Nissan agency, Industrial Area", "Street 24, Industrial Area", ["Nissan"], 25.19, 51.43, 2),
      g("g-approved-1", "approved", "Approved garage", "Al Rayyan Auto Care", "Al Rayyan", [], 25.27, 51.49, 9),
      g("g-approved-2", "approved", "Approved garage", "Wakra Motors Workshop", "Al Wakrah", [], 25.17, 51.6, 3),
      g("g-salvage", "salvage", "Salvage yard", "Mesaieed salvage yard", "Mesaieed", [], 24.99, 51.55, 1),
    ],
    rules: [
      { id: "r1", name: "Gold cars under 3 years to the agency", minCarAge: null, maxCarAge: 3, brands: [], plan_ids: ["plan-gold"], jobTypes: [], sendTo: "agency", sendTo_text: "Brand workshop", isActive: true },
      { id: "r2", name: "Write-offs to the salvage yard", minCarAge: null, maxCarAge: null, brands: [], plan_ids: [], jobTypes: ["Accident"], sendTo: "salvage", sendTo_text: "Salvage yard", isActive: true },
    ],
    plans: DEMO_PLANS.map((p) => ({ id: p.id, name: p.name, isActive: true })),
    job_types: ["Towing", "Accident", "Battery Replacement", "Flat Tire", "Jump Start"],
    kinds: [
      { key: "agency", label: "Brand workshop" },
      { key: "approved", label: "Approved garage" },
      { key: "salvage", label: "Salvage yard" },
    ],
    can_manage: true,
  };
}
function demoUploads() {
  const day = 86400000;
  const now = Date.now();
  return [
    { id: "u3", at: new Date(now - 2 * day).toISOString(), via: "portal", by: "Demo claims team", fileName: "covered-cars-december.xlsx", rows: 412, added: 38, updated: 371, rejected: 3,
      rejectedRows: [{ row: 57, plate: "", reason: "No plate" }, { row: 190, plate: "88 1201", reason: "Cover ends before it starts" }, { row: 388, plate: "12 9077", reason: 'No plan is named "Platinum"' }] },
    { id: "u2", at: new Date(now - 33 * day).toISOString(), via: "portal", by: "Demo claims team", fileName: "covered-cars-november.xlsx", rows: 380, added: 44, updated: 336, rejected: 0, rejectedRows: [] },
    { id: "u1", at: new Date(now - 64 * day).toISOString(), via: "office", by: "Sanad RSA", fileName: "", rows: 340, added: 340, updated: 0, rejected: 0, rejectedRows: [] },
  ];
}

function answer(method, path, { body, params = {} }) {
  const p = path.split("?")[0].replace(/\/+$/, "") || "/";
  let m;
  if (method === "GET") {
    if (p === "/me") return me();
    if (p === "/cover") return lookUpCover(params);
    if (p === "/cases/live") return liveCases();
    if (p === "/cases") return listCases(params);
    if ((m = p.match(/^\/cases\/([^/]+)$/))) return getCase(decodeURIComponent(m[1]));
    if (p === "/cars") return listCars(params);
    if (p === "/reports") return reports(params);
    if (p === "/reports/monthly") return monthlyList();
    if ((m = p.match(/^\/reports\/monthly\/(\d{4}-\d{2})$/))) return monthly(m[1]);
    if (p === "/statement") return statement(params);
    if (p === "/alerts") return listAlerts(params);
    if (p === "/garages") return demoGarages();
    if (p === "/plans") return { plans: DEMO_PLANS };
    if (p === "/cars/uploads") return { uploads: demoUploads() };
    if ((m = p.match(/^\/cases\/([^/]+)\/destinations$/))) return { current: null, places: demoGarages().garages };
    if (/\/(export|template)$/.test(p) || /\/(pdf|download)$/.test(p)) throw notInDemo(NO_DOWNLOAD_IN_DEMO);
    throw notInDemo();
  }
  if (method === "POST" && p === "/cases") return openCase(body);
  if (method === "POST" && p === "/alerts/read") return readAlerts(body);
  throw notInDemo();
}

/** Answers one call of api.js. `raw` calls (pictures) get a Response, as fetch would give. */
export async function demoCall(method, path, { body, params, raw } = {}) {
  await wait();
  const clean = Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)]));
  if (raw) {
    const sig = path.match(/^\/cases\/([^/]+)\/signature$/);
    if (sig) return svgResponse(signatureSvg(caseById(decodeURIComponent(sig[1])).driver?.name));
    const photo = path.match(/^\/cases\/([^/]+)\/photos\/([^/]+)$/);
    if (photo) return svgResponse(photoSvg(photo[2], caseById(decodeURIComponent(photo[1])).service));
    throw notInDemo(NO_DOWNLOAD_IN_DEMO);
  }
  return clone(answer(method, path, { body, params: clean }));
}
