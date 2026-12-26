// The demo's live cases: a small engine that keeps 2 to 4 sample cases open
// and moving. Each one goes received -> technician assigned -> accepted -> on
// the way (the van moves along a line to the car, its arrival time counting
// down) -> on site -> completed, in about three minutes. A new one starts
// about every minute. A case the visitor opens runs through the same steps.
//
// A case's state is worked out from its start time each time it is asked for,
// so nothing needs a timer: the pages ask every few seconds anyway.

import { AREAS, CLAIMS_AGENT, LATE_REASONS, isTow, onCoverAt, placeIn, pointIn, seeded, weighted } from "./demoData.js";

const S = 1000;
/** Seconds after the start at which each step is reached. */
export const STEPS = { assigned: 15, accepted: 25, on_the_way: 35, on_site: 125, completed: 180 };
const MAX_OPEN = 4;
const MIN_OPEN = 2;

export function createSimulator({ cars, startNumber, now = Date.now() }) {
  const rand = seeded(now % 100000);
  const live = [];
  let seq = startNumber;
  let nextAuto = now + 40 * S;

  // Cars the engine itself uses: on cover, and not the first few plates, so
  // the plates the tour suggests (100 001 to 100 005) are always free.
  const autoCars = cars.filter((c) => Number(c.plate.slice(-3)) > 12 && onCoverAt(c, now));

  function startCase({ at, car, service, point, place, area, driver, claimNumber = "", note = "", byVisitor = false }) {
    seq += 1;
    // Where the van sets off: 3 to 6 km away, in some direction.
    const angle = rand() * Math.PI * 2;
    const km = 3 + rand() * 3;
    const from = {
      lat: point.lat + (Math.sin(angle) * km) / 111,
      lng: point.lng + (Math.cos(angle) * km) / (111 * Math.cos((point.lat * Math.PI) / 180)),
    };
    const arrival = Math.round(14 + rand() * 18);
    const c = {
      id: `live-${seq}`,
      caseNumber: `SAN-${String(seq).padStart(5, "0")}`,
      startAt: at,
      carId: car.id,
      service,
      area: area?.name || "",
      point,
      place,
      from,
      arrival,
      etaStart: Math.max(5, arrival - 5),
      driver,
      claimNumber,
      note,
      opened_by_name: byVisitor ? "Demo visitor" : rand() < 0.5 ? CLAIMS_AGENT : "",
      byVisitor,
      rating: weighted(rand, [[5, 70], [4, 25], [3, 5]]),
      fixed_on_spot: !isTow(service),
      late_reason: arrival > 45 ? LATE_REASONS[0] : "",
    };
    live.push(c);
    return c;
  }

  function openAt(t) {
    return live.filter((c) => c.startAt <= t && t < c.startAt + STEPS.completed * S).length;
  }

  function carBusyAt(carId, t) {
    return live.some((c) => c.carId === carId && c.startAt <= t && t < c.startAt + STEPS.completed * S);
  }

  function autoCase(at) {
    const free = autoCars.filter((c) => !carBusyAt(c.id, at));
    if (!free.length) return null;
    const car = free[Math.floor(rand() * free.length)];
    const area = AREAS[Math.floor(rand() * AREAS.length)];
    const service = weighted(rand, [["Battery Replacement", 30], ["Flat Tire", 26], ["Towing", 14], ["Jump Start", 12], ["Fuel Delivery", 8], ["Lock Out", 10]]);
    return startCase({
      at,
      car,
      service,
      area,
      point: pointIn(area, rand),
      place: placeIn(area, rand),
      driver: { name: car.holderName, phone: car.holderPhone },
      claimNumber: rand() < 0.5 ? `CL-${String(10000 + Math.floor(rand() * 90000))}` : "",
    });
  }

  // Three cases already under way when the visitor arrives, so the map is never still.
  autoCase(now - 150 * S);
  autoCase(now - 80 * S);
  autoCase(now - 8 * S);

  /** Starts the cases due by `t`: one about every minute, never more than four open. */
  function advance(t) {
    while (nextAuto <= t) {
      if (openAt(nextAuto) < MAX_OPEN) autoCase(nextAuto);
      nextAuto += (55 + Math.floor(rand() * 20)) * S;
    }
    if (openAt(t) < MIN_OPEN) autoCase(t);
  }

  return {
    live,
    advance,
    carBusyAt,
    /** A case the visitor opened on "Open a case". */
    openByVisitor({ at, car, service, point, place, area, driver, claimNumber, note }) {
      return startCase({ at, car, service, point, place, area, driver, claimNumber, note, byVisitor: true });
    },
    get lastNumber() {
      return seq;
    },
  };
}

const iso = (t) => new Date(t).toISOString();

/**
 * A live case as the portal shows a case at moment `t` (the shape of
 * clicks-shared/services/insurerCases.js). Never the technician's name or
 * number: only the van's position and the minutes to arrival.
 */
export function caseAt(c, t, { coveredOf }) {
  const s = (t - c.startAt) / S;
  const status =
    s >= STEPS.completed ? "completed" : s >= STEPS.on_site ? "on_site" : s >= STEPS.on_the_way ? "on_the_way" : s >= STEPS.accepted ? "accepted" : s >= STEPS.assigned ? "assigned" : "received";
  const reached = (step) => (s >= STEPS[step] ? iso(c.startAt + STEPS[step] * S) : null);
  let technician = null;
  let eta = null;
  if (status === "accepted") {
    technician = { lat: c.from.lat, lng: c.from.lng, seen_at: iso(t) };
    eta = c.etaStart;
  } else if (status === "on_the_way") {
    const f = Math.min(1, (s - STEPS.on_the_way) / (STEPS.on_site - STEPS.on_the_way));
    technician = {
      lat: Math.round((c.from.lat + (c.point.lat - c.from.lat) * f) * 1e5) / 1e5,
      lng: Math.round((c.from.lng + (c.point.lng - c.from.lng) * f) * 1e5) / 1e5,
      seen_at: iso(t),
    };
    eta = Math.max(1, Math.ceil(c.etaStart * (1 - f)));
  } else if (status === "on_site") {
    technician = { lat: c.point.lat, lng: c.point.lng, seen_at: iso(t) };
  }
  const arrived = s >= STEPS.on_site;
  const covered = coveredOf(c);
  return {
    id: c.id,
    kind: status === "received" ? "lead" : "job",
    caseNumber: c.caseNumber,
    status,
    open: status !== "completed",
    service: c.service,
    tow: isTow(c.service),
    carId: c.carId,
    area: c.area,
    point: c.point,
    place: c.place,
    note: c.note || "",
    what_happened: "",
    covered: covered.covered,
    reason: covered.reason,
    driver: { ...c.driver },
    claimNumber: c.claimNumber || "",
    requested_at: iso(c.startAt),
    assigned_at: reached("assigned"),
    accepted_at: reached("accepted"),
    en_route_at: reached("on_the_way"),
    arrived_at: reached("on_site"),
    completed_at: reached("completed"),
    cancelled_at: null,
    arrival_minutes: arrived ? c.arrival : null,
    eta_minutes: eta,
    technician,
    rating: status === "completed" ? c.rating : null,
    fixed_on_spot: c.fixed_on_spot,
    late_reason: c.late_reason,
    opened_by_name: c.opened_by_name,
    // The driver's tracking link is texted when a technician takes the case.
    track_sent_at: reached("assigned"),
  };
}
