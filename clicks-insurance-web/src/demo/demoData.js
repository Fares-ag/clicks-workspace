// The demo's made-up data: Demo Insurance Co., its 40 sample cars and every
// past case of the last three months. All of it is invented. The plates start
// at 100 001 and the owners have plainly made-up names. The same data comes
// back on every visit (a fixed seed); only "today" moves.

import { DEMO_SERVICES, DEMO_TARGET_MINUTES } from "./demoMode.js";

export const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_MS = 60 * 1000;
/** Qatar is UTC+3 all year. */
const QATAR_MS = 3 * 60 * 60 * 1000;

export const FEES = { visit: 85, tow: 180, carPerYear: 10 };
export const LIMITS = { visitLimit: 20, towLimit: 8 };
export const TARGET = DEMO_TARGET_MINUTES;

/** A seeded random number source (mulberry32), so the demo is the same every time. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];
function weighted(rand, pairs) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) {
    r -= w;
    if (r <= 0) return v;
  }
  return pairs[pairs.length - 1][0];
}

/** "2026-12-14": the day `t` falls on in Qatar. */
export const dayKeyOf = (t) => new Date(new Date(t).getTime() + QATAR_MS).toISOString().slice(0, 10);
/** The first moment of a Qatar day "2026-12-14". */
export const dayStart = (key) => {
  const [y, m, d] = String(key).split("-").map(Number);
  return Date.UTC(y, m - 1, d) - QATAR_MS;
};
export const hourOf = (t) => new Date(new Date(t).getTime() + QATAR_MS).getUTCHours();
/** A Qatar day key moved by whole days. */
export const addDays = (key, n) => dayKeyOf(dayStart(key) + n * DAY_MS + 12 * 60 * MIN_MS);
/** A calendar day kept at midnight UTC, as cover dates are. */
const coverDate = (key) => `${key}T00:00:00.000Z`;

/** Doha areas the sample cases happen in. */
export const AREAS = [
  { name: "West Bay", lat: 25.3215, lng: 51.528, street: "Al Funduq Street" },
  { name: "Al Sadd", lat: 25.2846, lng: 51.4945, street: "Al Sadd Street" },
  { name: "Al Waab", lat: 25.261, lng: 51.459, street: "Al Waab Street" },
  { name: "The Pearl", lat: 25.3714, lng: 51.551, street: "Porto Arabia" },
  { name: "Lusail", lat: 25.4206, lng: 51.49, street: "Lusail Expressway" },
  { name: "Al Rayyan", lat: 25.2919, lng: 51.4244, street: "Al Rayyan Road" },
  { name: "Msheireb", lat: 25.2867, lng: 51.5268, street: "Msheireb Street" },
  { name: "Old Airport", lat: 25.255, lng: 51.555, street: "Airport Road" },
  { name: "Al Wakrah", lat: 25.1715, lng: 51.6034, street: "Al Wakrah Road" },
  { name: "Madinat Khalifa", lat: 25.32, lng: 51.479, street: "Khalifa Street" },
  { name: "Al Gharrafa", lat: 25.3383, lng: 51.444, street: "Al Gharrafa Street" },
  { name: "Abu Hamour", lat: 25.239, lng: 51.498, street: "Mesaimeer Road" },
  { name: "Al Duhail", lat: 25.357, lng: 51.472, street: "Al Duhail Street" },
  { name: "Ain Khaled", lat: 25.219, lng: 51.459, street: "Ain Khaled Street" },
  { name: "Bin Mahmoud", lat: 25.28, lng: 51.517, street: "Bin Mahmoud Street" },
];
const AREA_WEIGHTS = [10, 9, 8, 6, 7, 6, 5, 6, 4, 6, 5, 5, 4, 4, 5];

const PLACES = ["near the main gate", "basement parking, level B1", "outside the mall entrance", "by the petrol station", "in the office car park", "near the roundabout", "outside the villa", "on the service road"];

export function pointIn(area, rand) {
  return {
    lat: Math.round((area.lat + (rand() - 0.5) * 0.018) * 1e5) / 1e5,
    lng: Math.round((area.lng + (rand() - 0.5) * 0.018) * 1e5) / 1e5,
  };
}

export const placeIn = (area, rand) => `${area.street}, ${area.name}, ${pick(rand, PLACES)}`;

const FIRST = ["Ahmed", "Sara", "Khalid", "Mariam", "Omar", "Noor", "Yousef", "Huda", "Ali", "Aisha", "Hamad", "Fatima", "John", "Priya", "Rashid", "Leila", "Tariq", "Hana", "Faisal", "Dana"];
const CARS = [
  ["Toyota", "Land Cruiser"],
  ["Nissan", "Patrol"],
  ["Lexus", "LX 600"],
  ["Toyota", "Camry"],
  ["Hyundai", "Tucson"],
  ["Kia", "Sportage"],
  ["Mitsubishi", "Pajero"],
  ["GMC", "Yukon"],
  ["Toyota", "Prado"],
  ["Nissan", "Sunny"],
  ["Honda", "Accord"],
  ["Ford", "Explorer"],
  ["Chevrolet", "Tahoe"],
  ["Mazda", "CX-5"],
];

/**
 * The 40 sample cars, their cover dates set against today so every status
 * shows: on cover (36), ending within 30 days (3 of those), ended (2), taken
 * off cover (1), not started yet (1).
 */
export function makeCars(today) {
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthStart = dayKeyOf(dayStart(monthStart) - 10 * DAY_MS).slice(0, 8) + "01";
  const dayOfMonth = Number(today.slice(8));
  const cars = [];
  for (let i = 0; i < 40; i += 1) {
    let start;
    let status = "active";
    let cancelledAt = null;
    if (i <= 2) start = addDays(today, -(365 - [8, 17, 26][i]));
    else if (i === 3) start = addDays(today, -(364 + 20));
    else if (i === 4) start = addDays(today, -(364 + 50));
    else if (i === 5) {
      start = addDays(today, -200);
      status = "cancelled";
      cancelledAt = dayStart(addDays(today, -30));
    } else if (i === 6) start = addDays(today, 5);
    else if (i <= 9) start = addDays(monthStart, Math.min(dayOfMonth - 1, [1, 4, 9][i - 7]));
    else if (i <= 12) start = addDays(lastMonthStart, [3, 11, 19][i - 10]);
    else start = addDays(today, -(40 + ((i * 37) % 290)));
    const end = addDays(start, 364);
    const [make, model] = CARS[i % CARS.length];
    const first = FIRST[i % FIRST.length];
    const last = i % 2 === 0 ? "Example" : "Sample";
    cars.push({
      id: `car-${String(i + 1).padStart(2, "0")}`,
      plate: `100 ${String(i + 1).padStart(3, "0")}`,
      policyNumber: `DEMO-${String(1001 + i)}`,
      holderName: `${first} ${last}`,
      holderPhone: `+9745000${String(1001 + i)}`,
      vehicleMake: make,
      vehicleModel: model,
      vehicleYear: 2018 + (i % 8),
      vinNumber: "",
      coverStart: coverDate(start),
      coverEnd: coverDate(end),
      status,
      cancelledAt,
      // Added two days before its cover starts, and never later than yesterday.
      createdAt: Math.min(dayStart(start) - 2 * DAY_MS, dayStart(today) - DAY_MS) + 9 * 60 * MIN_MS,
    });
  }
  return cars;
}

/** On cover at moment `t`: active, started, not ended (the whole last day counts). */
export function onCoverAt(car, t) {
  if (car.status !== "active" && !(car.cancelledAt && t < car.cancelledAt)) return false;
  return t >= Date.parse(car.coverStart) && t < Date.parse(car.coverEnd) + DAY_MS;
}

export const isTow = (service) => service === "Towing";

const SERVICE_WEIGHTS = [
  ["Battery Replacement", 30],
  ["Flat Tire", 25],
  ["Towing", 15],
  ["Jump Start", 12],
  ["Fuel Delivery", 8],
  ["Lock Out", 10],
];
// The hours people break down: mornings and evenings are busier.
const HOUR_WEIGHTS = [1, 0.5, 0.3, 0.3, 0.4, 1, 3, 6, 7, 5, 4, 4, 5, 5, 4, 5, 7, 8, 7, 6, 4, 3, 2, 1.5].map((w, h) => [h, w]);
export const LATE_REASONS = [
  "Heavy traffic at rush hour",
  "Far from the nearest free technician",
  "Waiting for a tow truck",
  "The car was hard to find at first",
  "Road closed for works",
];
export const CLAIMS_AGENT = "Layla Example";

/** Minutes from the call to arrival: most within the target, a few late. */
function arrivalMinutes(rand) {
  const late = rand() < 0.1;
  if (late) return Math.round(TARGET + 3 + rand() * 30);
  return Math.round(11 + rand() * rand() * 28 + rand() * 8);
}

function ratingOf(rand) {
  if (rand() > 0.72) return null;
  return weighted(rand, [[5, 62], [4, 29], [3, 7], [2, 2]]);
}

/**
 * Every past case, from the first day of the month three months ago up to an
 * hour before `now`. Each is a finished job (or a few cancelled), with the
 * times a real case has.
 */
export function makeHistory(cars, now) {
  const rand = seeded(20261222);
  const today = dayKeyOf(now);
  const [y, m] = today.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 - 3, 1)).toISOString().slice(0, 10);
  const list = [];
  for (let day = first; day <= today; day = addDays(day, 1)) {
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const many = weekday === 4 || weekday === 5 ? 3 : 2; // Thursday and Friday a little busier
    const n = Math.max(0, Math.round(many + (rand() - 0.5) * 3));
    for (let k = 0; k < n; k += 1) {
      const hour = weighted(rand, HOUR_WEIGHTS);
      const requested = dayStart(day) + hour * 60 * MIN_MS + Math.floor(rand() * 60) * MIN_MS;
      const service = weighted(rand, SERVICE_WEIGHTS);
      const areaIndex = weighted(rand, AREAS.map((a, i) => [i, AREA_WEIGHTS[i]]));
      const area = AREAS[areaIndex];
      const point = pointIn(area, rand);
      const place = placeIn(area, rand);
      const cancelled = rand() < 0.05;
      const viaPortal = rand() < 0.5;
      const arrival = arrivalMinutes(rand);
      const assignedAfter = 1 + Math.floor(rand() * 3);
      const acceptedAfter = assignedAfter + 1 + Math.floor(rand() * 2);
      const setOffAfter = acceptedAfter + 1 + Math.floor(rand() * 2);
      const workMin = isTow(service) ? 40 + Math.floor(rand() * 30) : 12 + Math.floor(rand() * 22);
      const rating = ratingOf(rand);
      const notCoveredRoll = rand();
      const fixRoll = rand();
      const lateReason = pick(rand, LATE_REASONS);
      const carRoll = rand();
      const claimRoll = Math.floor(rand() * 90000);
      const finishedAt = requested + (arrival + workMin) * MIN_MS;
      // Only cases already over by now; today's later ones are the live ones.
      if ((cancelled ? requested + 20 * MIN_MS : finishedAt) > now - 5 * MIN_MS) continue;
      const eligible = cars.filter((c) => onCoverAt(c, requested));
      if (!eligible.length) continue;
      const car = eligible[Math.floor(carRoll * eligible.length)];
      const at = (min) => new Date(requested + min * MIN_MS).toISOString();
      list.push({
        id: "",
        kind: "job",
        carId: car.id,
        caseNumber: "",
        service,
        area: area.name,
        point,
        place,
        status: cancelled ? "cancelled" : "completed",
        covered: notCoveredRoll > 0.04,
        reason: notCoveredRoll > 0.04 ? "" : "limit_used",
        requested_at: new Date(requested).toISOString(),
        assigned_at: at(assignedAfter),
        accepted_at: cancelled ? null : at(acceptedAfter),
        en_route_at: cancelled ? null : at(setOffAfter),
        arrived_at: cancelled ? null : at(arrival),
        completed_at: cancelled ? null : new Date(finishedAt).toISOString(),
        cancelled_at: cancelled ? at(9 + Math.floor(rand() * 8)) : null,
        arrival_minutes: cancelled ? null : arrival,
        rating: cancelled ? null : rating,
        fixed_on_spot: !cancelled && !isTow(service) && fixRoll > 0.12,
        late_reason: arrival > TARGET ? lateReason : "",
        opened_by_name: viaPortal ? CLAIMS_AGENT : "",
        claimNumber: viaPortal ? `CL-${String(10000 + claimRoll)}` : "",
        driver: { name: car.holderName, phone: car.holderPhone },
        note: "",
      });
    }
  }
  list.sort((a, b) => Date.parse(a.requested_at) - Date.parse(b.requested_at));
  list.forEach((c, i) => {
    c.caseNumber = `SAN-${String(i + 1).padStart(5, "0")}`;
    c.id = `case-${String(i + 1).padStart(5, "0")}`;
  });
  return list;
}

export { DEMO_SERVICES, pick, weighted };
