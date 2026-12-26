/**
 * Dealership cover (15 Dec 2026).
 *
 * A car dealership buys roadside cover for the cars it sells. It is an
 * Insurer record with kind "dealer" and uses the same portal, cover check
 * and dispatch as an insurer (services/insurerCover.js), plus:
 *
 *   - a car is covered from its handover, before it has a plate: it is found
 *     by its plate, its full VIN, the last 6 characters of its VIN, its
 *     invoice number or its owner's phone. When more than one car matches,
 *     the answer lists them; it never guesses. The plate is saved on the car
 *     the first time a job records one;
 *   - cover plans (models/CoverPlan.js): a car on a plan is checked against
 *     the plan's services and its limits for the current year of cover, and
 *     its cover ends the plan's months after the handover;
 *   - showrooms and service centres (models/DealerBranch.js): a tow of the
 *     dealership's car goes to its nearest active service centre for that
 *     brand, and After-sales follows the car in (received, ready, returned);
 *   - a technician can advise the owner to visit the workshop, which goes
 *     back to the dealership to follow up;
 *   - the monthly statement charges each car enrolled in the month at its
 *     plan's price, plus covered visits of cars without a plan.
 *
 * Insurers are untouched by all of this: every rule here applies only to an
 * account whose kind is "dealer", or to a car that has a plan.
 *
 * Never given to a dealership: the technician's name, phone or photo, what
 * the customer paid, and Sanad's costs.
 */
const mongoose = require("mongoose");

const DAY_MS = 24 * 60 * 60 * 1000;
/** Straight line at this speed, as the phone's tracking screen does. */
const ETA_SPEED_KMH = 40;
/** A technician's position older than this is not used for an arrival time. */
const POSITION_FRESH_MS = 5 * 60 * 1000;
const NO_PLATE_PREFIX = "~";

function models() {
  return {
    Insurer: require("../models/Insurer"),
    CoveredVehicle: require("../models/CoveredVehicle"),
    CoverPlan: require("../models/CoverPlan"),
    DealerBranch: require("../models/DealerBranch"),
    Job: require("../models/Job"),
  };
}
const cover = () => require("./insurerCover");

class DealerError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
const refuse = (status, code, message, extra) => new DealerError(status, code, message, extra);

const isDealer = (insurer) => Boolean(insurer && insurer.kind === "dealer");
const validId = (id) => mongoose.isValidObjectId(id);
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const lower = (v) => String(v || "").trim().toLowerCase();
const escapeRegex = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------------------------------------------------------------- VIN and plate

/** A VIN with only its letters and digits, upper case: "jt3 hn86r-0x0123456" -> "JT3HN86R0X0123456". */
function normalizeVin(raw) {
  return String(raw == null ? "" : raw)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function vinFields(raw) {
  const key = normalizeVin(raw);
  return { vinKey: key, vinTail: key.length >= 6 ? key.slice(-6) : "" };
}

/** The plateKey a row is stored with: its plate's, or "~VIN" while it has none. */
function plateKeyFor(plate, vinKey) {
  const key = cover().normalizePlate(plate);
  if (key.length >= 2) return key;
  return vinKey ? `${NO_PLATE_PREFIX}${vinKey}` : "";
}

const hasPlate = (vehicle) =>
  Boolean(vehicle && vehicle.plate) && !String(vehicle.plateKey || "").startsWith(NO_PLATE_PREFIX);

/** "VIN …0123456" for a car with no plate yet. */
const plateOrVin = (vehicle) =>
  hasPlate(vehicle) ? vehicle.plate : vehicle?.vinKey || vehicle?.vinNumber ? `VIN …${normalizeVin(vehicle.vinNumber || vehicle.vinKey).slice(-6)}` : "";

// ---------------------------------------------------------------- dates

function addMonths(date, months) {
  const d = new Date(date);
  const day = d.getUTCDate();
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Number(months), 1));
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

/** The cover day of a moment in Qatar time and its neighbours: a calendar day at midnight UTC. */
function todayKeyDate(now = new Date(), timezone = "Asia/Qatar") {
  const { wallClock } = require("../utils/businessClock");
  const w = wallClock(timezone, now);
  return new Date(Date.UTC(w.year, w.month, w.day));
}

// ---------------------------------------------------------------- plans

async function planOf(vehicle) {
  if (!vehicle || !vehicle.plan_id || !validId(vehicle.plan_id)) return null;
  const { CoverPlan } = models();
  return CoverPlan.findById(vehicle.plan_id).lean();
}

/** The terms a car on this plan is checked against (in place of the dealership's own). */
function planTerms(plan) {
  return {
    coveredServices: Array.isArray(plan.coveredServices) ? plan.coveredServices : [],
    visitLimit: plan.visitLimit == null ? null : Number(plan.visitLimit),
    towLimit: plan.towLimit == null ? null : Number(plan.towLimit),
  };
}

/**
 * The year of cover `at` falls in: a plan's limits are per year, counted from
 * the handover (the cover's first day), and the last year ends with the cover.
 */
function planWindow(vehicle, at = new Date()) {
  const start = new Date(vehicle.coverStart);
  const end = cover().endOfDay(vehicle.coverEnd);
  let years = 0;
  while (years < 30 && addMonths(start, 12 * (years + 1)) <= at && addMonths(start, 12 * (years + 1)) <= end) years += 1;
  const from = addMonths(start, 12 * years);
  const next = addMonths(start, 12 * (years + 1));
  const to = new Date(Math.min(next.getTime() - 1, end.getTime()));
  return { from, to };
}

function shownPlan(plan, { withPrice = true } = {}) {
  if (!plan) return null;
  return {
    id: String(plan._id),
    name: plan.name,
    brands: plan.brands || [],
    months: Number(plan.months) || 0,
    coveredServices: plan.coveredServices || [],
    visitLimit: plan.visitLimit == null ? null : Number(plan.visitLimit),
    towLimit: plan.towLimit == null ? null : Number(plan.towLimit),
    partsIncluded: !!plan.partsIncluded,
    waitingDays: plan.waitingDays == null ? null : Number(plan.waitingDays),
    ...(withPrice ? { pricePerCar: Number(plan.pricePerCar) || 0 } : {}),
    isActive: plan.isActive !== false,
  };
}

/** The plan a new car of this brand is put on: one made for the brand first, then one for every brand. */
async function planForBrand(insurerId, brand) {
  const { CoverPlan } = models();
  const plans = await CoverPlan.find({ insurer_id: insurerId, isActive: true }).sort({ name: 1 }).lean();
  const key = lower(brand);
  return (
    plans.find((p) => key && (p.brands || []).some((b) => lower(b) === key)) ||
    plans.find((p) => !(p.brands || []).length) ||
    null
  );
}

// ---------------------------------------------------------------- finding a car

function matchRow(vehicle, insurerName) {
  return {
    id: String(vehicle._id),
    // What to search for to get exactly this car.
    term: `id:${vehicle._id}`,
    plate: hasPlate(vehicle) ? vehicle.plate : "",
    vin_tail: normalizeVin(vehicle.vinNumber || vehicle.vinKey).slice(-6),
    holderName: vehicle.holderName || "",
    car: [vehicle.vehicleMake, vehicle.vehicleModel, vehicle.vehicleYear].filter(Boolean).join(" "),
    coverEnd: vehicle.coverEnd,
    status: vehicle.status,
    ...(insurerName ? { insurerName } : {}),
  };
}

/**
 * Every car of these accounts that `term` can mean: its plate, its full VIN,
 * the last 6 characters of its VIN, its invoice number, its owner's phone.
 */
async function candidates(term, { insurerIds, phone = true } = {}) {
  const { CoveredVehicle } = models();
  const raw = String(term || "").trim();
  const scope = { insurer_id: { $in: insurerIds } };
  const found = new Map();
  const add = (rows) => rows.forEach((r) => found.set(String(r._id), r));

  const byId = raw.match(/^id:([a-f0-9]{24})$/i);
  if (byId) {
    add(await CoveredVehicle.find({ ...scope, _id: byId[1] }).limit(1).lean());
    return [...found.values()];
  }
  const plateKey = cover().normalizePlate(raw);
  if (plateKey.length >= 2) add(await CoveredVehicle.find({ ...scope, plateKey }).limit(5).lean());
  const vin = normalizeVin(raw);
  if (vin.length >= 11) add(await CoveredVehicle.find({ ...scope, vinKey: vin }).limit(5).lean());
  if (vin.length === 6 && /[0-9]/.test(vin)) add(await CoveredVehicle.find({ ...scope, vinTail: vin }).limit(10).lean());
  if (raw.length >= 3) {
    const rx = new RegExp(`^${escapeRegex(raw)}$`, "i");
    add(await CoveredVehicle.find({ ...scope, $or: [{ invoiceNumber: rx }, { policyNumber: rx }] }).limit(5).lean());
  }
  const digits = raw.replace(/\D/g, "");
  if (phone && digits.length >= 7 && digits.length <= 15 && !/[A-Za-z]/.test(raw)) {
    // "50000142" finds a phone kept as "+974 5000 0142".
    add(
      await CoveredVehicle.find({ ...scope, holderPhone: new RegExp(`${digits.slice(-8).split("").join("\\D*")}\\D*$`) })
        .sort({ coverEnd: -1 })
        .limit(10)
        .lean()
    );
  }
  return [...found.values()];
}

/**
 * A dealership's own search for one of its cars (the portal's cover check).
 * One match: its cover. Several: `{ found: false, ambiguous: true, matches }`.
 */
async function findForDealer(insurer, term, { jobType, at = new Date() } = {}) {
  const raw = String(term || "").trim();
  if (raw.length < 2) return { found: false, covered: false };
  const rows = await candidates(raw, { insurerIds: [insurer._id] });
  if (!rows.length) return { found: false, covered: false };
  if (rows.length === 1) return cover().describeCover(rows[0], insurer, { jobType, at });
  return { found: false, covered: false, ambiguous: true, matches: rows.slice(0, 10).map((v) => matchRow(v)) };
}

async function activeDealerIds() {
  const { Insurer } = models();
  const rows = await Insurer.find({ kind: "dealer", isActive: true }).select("_id name").lean();
  return rows;
}

/**
 * The office's cover check of a car that is not found by its plate: a
 * dealership's car found by its VIN or its owner's phone, or the one the
 * dispatcher picked from a list (vehicleId). Only dealerships' cars.
 */
async function officeLookup({ vehicleId, vin, phone } = {}, { jobType, at = new Date() } = {}) {
  if (vehicleId) {
    if (!validId(vehicleId)) return { found: false, covered: false };
    return cover().checkVehicleId(vehicleId, { jobType, at });
  }
  const dealers = await activeDealerIds();
  if (!dealers.length) return { found: false, covered: false };
  const names = new Map(dealers.map((d) => [String(d._id), d.name]));
  const ids = dealers.map((d) => d._id);
  const rows = new Map();
  for (const term of [vin, phone].map((t) => String(t || "").trim()).filter((t) => t.length >= 6)) {
    (await candidates(term, { insurerIds: ids })).forEach((r) => rows.set(String(r._id), r));
  }
  const list = [...rows.values()];
  if (!list.length) return { found: false, covered: false };
  if (list.length === 1) return cover().checkVehicleId(list[0]._id, { jobType, at });
  return {
    found: false,
    covered: false,
    ambiguous: true,
    matches: list.slice(0, 10).map((v) => matchRow(v, names.get(String(v.insurer_id)))),
  };
}

/**
 * A new job's car found by its VIN when its plate found nothing: a
 * dealership's car, by its full VIN or, when only one car has them, the
 * VIN's last 6 characters. Never a guess between two cars.
 */
async function checkVinForNewJob(vin, { jobType, at = new Date() } = {}) {
  const key = normalizeVin(vin);
  if (key.length < 6) return null;
  const dealers = await activeDealerIds();
  if (!dealers.length) return null;
  const { CoveredVehicle } = models();
  const query = key.length >= 11 ? { vinKey: key } : key.length === 6 ? { vinTail: key } : null;
  if (!query) return null;
  const rows = await CoveredVehicle.find({ ...query, insurer_id: { $in: dealers.map((d) => d._id) } })
    .select("_id")
    .limit(2)
    .lean();
  if (rows.length !== 1) return null;
  return cover().checkVehicleId(rows[0]._id, { jobType, at });
}

// ---------------------------------------------------------------- the plate, saved

/**
 * A job recorded a plate for a dealership's car that had none: the plate is
 * saved on the car, so the next job finds it by plate. Never throws; never
 * overwrites a plate; never takes a plate another of the account's cars has.
 */
async function savePlateOnCar(vehicleId, plate) {
  try {
    if (!vehicleId || !validId(vehicleId)) return false;
    const key = cover().normalizePlate(plate);
    if (key.length < 2) return false;
    const { CoveredVehicle } = models();
    const vehicle = await CoveredVehicle.findById(vehicleId).select("insurer_id plate plateKey").lean();
    if (!vehicle || hasPlate(vehicle)) return false;
    const clash = await CoveredVehicle.exists({ insurer_id: vehicle.insurer_id, plateKey: key, _id: { $ne: vehicle._id } });
    if (clash) return false;
    const done = await CoveredVehicle.updateOne(
      { _id: vehicle._id, plateKey: vehicle.plateKey },
      { $set: { plate: text(plate, 40), plateKey: key } }
    );
    return done.modifiedCount === 1;
  } catch (err) {
    console.error("[dealerCover] plate not saved on the car:", err.message);
    return false;
  }
}

/** After a technician or the office edits a job: its plate goes on the car if the car had none. */
async function recordPlateFromJob(job) {
  const vehicleId = job?.insurer?.covered_vehicle_id;
  if (!vehicleId || !job.licensePlate) return false;
  return savePlateOnCar(vehicleId, job.licensePlate);
}

// ---------------------------------------------------------------- service centres

function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function pointOfBranch(branch) {
  const lat = Number(branch?.location?.lat);
  const lng = Number(branch?.location?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  if (branch.location.lat == null || branch.location.lng == null) return null;
  return { lat, lng };
}

/** A point from what a job form sends: lat/lng, "25.28, 51.53", a map link. */
function pointOfJobBody(body) {
  const given = (v) => v != null && String(v).trim() !== "";
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);
  if (given(body?.lat) && given(body?.lng) && Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  const c = body?.locationCoordinates?.coordinates;
  if (Array.isArray(c) && c.length >= 2 && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1]))) {
    return { lat: Number(c[1]), lng: Number(c[0]) };
  }
  try {
    const parsed = require("../utils/parseJobLocation").parseJobLocationDetailed(String(body?.location || ""));
    if (parsed && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) return { lat: parsed.lat, lng: parsed.lng };
  } catch {
    // not a place we can read without a lookup
  }
  return null;
}

const servesBrand = (branch, brand) =>
  !(branch.brands || []).length || !lower(brand) || (branch.brands || []).some((b) => lower(b) === lower(brand));

function shownBranch(branch, distance) {
  return {
    id: String(branch._id),
    type: branch.type,
    name: branch.name,
    address: branch.address || "",
    location: pointOfBranch(branch),
    brands: branch.brands || [],
    hours: branch.hours || "",
    phone: branch.phone || "",
    isActive: branch.isActive !== false,
    ...(distance !== undefined ? { distance_km: distance == null ? null : Math.round(distance * 10) / 10 } : {}),
  };
}

/**
 * A dealership's active service centres that serve this brand, nearest to
 * `point` first (those with no pin last). The first is the suggestion.
 */
async function serviceCentresFor(insurerId, brand, point) {
  const { DealerBranch } = models();
  const centres = await DealerBranch.find({ insurer_id: insurerId, type: "service_centre", isActive: true })
    .sort({ name: 1 })
    .lean();
  return centres
    .filter((c) => servesBrand(c, brand))
    .map((c) => {
      const at = pointOfBranch(c);
      return { branch: c, distance: point && at ? distanceKm(point, at) : null };
    })
    .sort((a, b) => (a.distance == null ? 1 : 0) - (b.distance == null ? 1 : 0) || (a.distance ?? 0) - (b.distance ?? 0))
    .map(({ branch, distance }) => shownBranch(branch, distance));
}

/** The nearest one, or null. With no point, a single centre is still the suggestion. */
async function nearestServiceCentre(insurerId, brand, point) {
  const list = await serviceCentresFor(insurerId, brand, point);
  if (!list.length) return null;
  if (!point && list.length > 1) return null;
  return list[0];
}

function towStamp(centre) {
  return {
    branch_id: centre.id,
    name: centre.name,
    address: centre.address || "",
    location: centre.location || { lat: null, lng: null },
    distance_km: centre.distance_km ?? null,
  };
}

/**
 * What a new job of a dealership's car adds to its cover stamp
 * (services/insurerCover.js coverForNewJob): the plate saved on a car with
 * none, and for a tow, the service centre the car goes to (the one dispatch
 * chose, else the nearest for the brand).
 */
async function addToNewJob(stamp, { body = {}, cover: found, plate = "", asked = {} } = {}) {
  try {
    if (!found?.vehicle?.id) return stamp;
    if (!found.vehicle.plate && cover().normalizePlate(plate).length >= 2) {
      if (await savePlateOnCar(found.vehicle.id, plate)) stamp.plate = text(plate, 40);
    }
    if (!cover().isTow(body.jobType)) return stamp;
    const insurerId = found.insurer.id;
    const brand = found.vehicle.vehicleMake || body.vehicleMake || "";
    const point = pointOfJobBody(body);
    const chosenId = asked.tow_destination_branch_id || body.tow_destination_branch_id;
    let centre = null;
    if (chosenId && validId(chosenId)) {
      const list = await serviceCentresFor(insurerId, "", point);
      centre = list.find((c) => c.id === String(chosenId)) || null;
    }
    if (!centre) centre = await nearestServiceCentre(insurerId, brand, point);
    if (centre) stamp.towDestination = towStamp(centre);
  } catch (err) {
    console.error("[dealerCover] new job extras failed:", err.message);
  }
  return stamp;
}

/** For the office cover check: the service centres a tow of this car may go to, the suggestion first. */
async function addTowChoices(found, { lat, lng, location, jobType } = {}) {
  if (!found?.found || found.insurer?.kind !== "dealer") return found;
  const point = pointOfJobBody({ lat, lng, location });
  const list = await serviceCentresFor(found.insurer.id, found.vehicle.vehicleMake, point);
  found.tow_choices = list;
  found.tow_destination = list.length && (point || list.length === 1) ? list[0] : null;
  found.tow_applies = cover().isTow(jobType);
  return found;
}

// ---------------------------------------------------------------- enrol at handover

function welcomeTextOf({ dealerName, coverEnd, appLink }) {
  const until = coverEnd
    ? new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(coverEnd))
    : "";
  const link = String(appLink || "").trim();
  return [
    `${text(dealerName, 80)}: your new car has roadside assistance by Sanad RSA${until ? ` until ${until}` : ""}.`,
    link ? `Get help any time in the Sanad RSA app: ${link}` : "Call Sanad RSA any time for help on the road.",
  ].join(" ");
}

/** A welcome text goes out only when the dealership has it on and the server allows it. */
const welcomeTextAllowed = (insurer) =>
  Boolean(insurer && insurer.welcomeTextEnabled) && String(process.env.DEALER_WELCOME_TEXT || "").toLowerCase() === "true";

function parseDay(value) {
  return cover().parseDate(value);
}

/**
 * Enrol a car at handover (the portal's /enrol page).
 * @returns {Promise<{ vehicle: object, plan: object|null }>}
 */
async function enrolCar(insurer, user, body = {}, { now = new Date() } = {}) {
  if (!isDealer(insurer)) throw refuse(404, "NOT_DEALER", "This is for dealerships only");
  const { CoveredVehicle, CoverPlan, DealerBranch } = models();
  const vinNumber = text(body.vin ?? body.vinNumber, 40).toUpperCase();
  const { vinKey, vinTail } = vinFields(vinNumber);
  if (vinKey.length < 11 || vinKey.length > 17) throw refuse(400, "BAD_VIN", "Enter the car's VIN, 17 letters and digits");
  const vehicleMake = text(body.make ?? body.vehicleMake, 80);
  const vehicleModel = text(body.model ?? body.vehicleModel, 80);
  if (!vehicleMake || !vehicleModel) throw refuse(400, "NO_CAR", "Enter the car's brand and model");
  const yearNum = Number(body.year ?? body.vehicleYear);
  const vehicleYear = Number.isInteger(yearNum) && yearNum > 1950 && yearNum < 2100 ? yearNum : null;
  const holderName = text(body.holderName ?? body.buyerName, 200);
  const holderPhone = text(body.holderPhone ?? body.buyerPhone, 40);
  if (!holderName) throw refuse(400, "NO_OWNER", "Enter the buyer's name");
  if (holderPhone.replace(/\D/g, "").length < 7) throw refuse(400, "NO_PHONE", "Enter the buyer's phone number");
  const invoiceNumber = text(body.invoiceNumber, 80);
  const handoverDate = body.handoverDate ? parseDay(body.handoverDate) : todayKeyDate(now);
  if (!handoverDate) throw refuse(400, "BAD_DATE", "The handover day is written as 2026-12-31");
  if (handoverDate.getTime() > todayKeyDate(now).getTime() + DAY_MS) {
    throw refuse(400, "BAD_DATE", "The handover day cannot be in the future");
  }

  if (await CoveredVehicle.exists({ insurer_id: insurer._id, vinKey })) {
    throw refuse(409, "VIN_TAKEN", "This VIN is already enrolled");
  }
  const plate = text(body.plate, 40);
  const realPlateKey = cover().normalizePlate(plate);
  if (plate && realPlateKey.length < 2) throw refuse(400, "BAD_PLATE", "Check the plate, or leave it empty");
  if (realPlateKey.length >= 2 && (await CoveredVehicle.exists({ insurer_id: insurer._id, plateKey: realPlateKey }))) {
    throw refuse(409, "PLATE_TAKEN", "A car with this plate is already on your list");
  }

  let plan = null;
  if (body.plan_id) {
    if (!validId(body.plan_id)) throw refuse(400, "BAD_PLAN", "Choose a plan from the list");
    plan = await CoverPlan.findOne({ _id: body.plan_id, insurer_id: insurer._id, isActive: true }).lean();
    if (!plan) throw refuse(400, "BAD_PLAN", "Choose a plan from the list");
  } else {
    plan = await planForBrand(insurer._id, vehicleMake);
  }

  // Sales enrol at their own showroom; head office chooses.
  let branchId = user?.role === "sales" && user.branch_id ? user.branch_id : body.branch_id || null;
  if (branchId) {
    if (!validId(branchId)) throw refuse(400, "BAD_BRANCH", "Choose a showroom from the list");
    const branch = await DealerBranch.findOne({ _id: branchId, insurer_id: insurer._id }).lean();
    if (!branch) throw refuse(400, "BAD_BRANCH", "Choose a showroom from the list");
    branchId = branch._id;
  }

  let coverEnd;
  if (plan) coverEnd = addMonths(handoverDate, plan.months);
  else coverEnd = (body.coverEnd && parseDay(body.coverEnd)) || addMonths(handoverDate, 12);
  if (coverEnd < handoverDate) throw refuse(400, "BAD_DATE", "Cover ends before it starts");

  let vehicle;
  try {
    vehicle = await CoveredVehicle.create({
      countryCode: insurer.countryCode || "QA",
      insurer_id: insurer._id,
      plate: realPlateKey.length >= 2 ? plate : "",
      plateKey: plateKeyFor(plate, vinKey),
      vinNumber,
      vinKey,
      vinTail,
      policyNumber: invoiceNumber,
      invoiceNumber,
      holderName,
      holderPhone,
      vehicleMake,
      vehicleModel,
      vehicleYear,
      coverStart: handoverDate,
      coverEnd,
      handoverDate,
      plan_id: plan ? plan._id : null,
      branch_id: branchId,
      soldBy: text(user?.name, 120),
      status: "active",
      added_by: text(user?.name, 120),
    });
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, "VIN_TAKEN", "This VIN or plate is already enrolled");
    throw err;
  }
  return { vehicle: vehicle.toObject(), plan };
}

// ---------------------------------------------------------------- rows on the portal

/** Plans and branches of these rows, by id. */
async function namesFor(insurerId, vehicles) {
  const { CoverPlan, DealerBranch } = models();
  const planIds = [...new Set(vehicles.map((v) => v.plan_id && String(v.plan_id)).filter(Boolean))];
  const branchIds = [...new Set(vehicles.map((v) => v.branch_id && String(v.branch_id)).filter(Boolean))];
  const [plans, branches] = await Promise.all([
    planIds.length ? CoverPlan.find({ _id: { $in: planIds }, insurer_id: insurerId }).lean() : [],
    branchIds.length ? DealerBranch.find({ _id: { $in: branchIds }, insurer_id: insurerId }).select("name type").lean() : [],
  ]);
  return {
    plans: new Map(plans.map((p) => [String(p._id), p])),
    branches: new Map(branches.map((b) => [String(b._id), b])),
  };
}

/**
 * A dealership's car rows (insurerPortalController carRow) with what only a
 * dealership has: its plan and its limits, its showroom, handover and invoice.
 */
async function decorateCarRows(insurer, rows, vehicles) {
  if (!rows.length) return rows;
  const { plans, branches } = await namesFor(insurer._id, vehicles);
  const byId = new Map(vehicles.map((v) => [String(v._id), v]));
  // An insurer's car on one of its plans: the plan's name and limits (services/insurerCover.js).
  if (!isDealer(insurer)) {
    return rows.map((row) => {
      const v = byId.get(row.id) || {};
      const plan = v.plan_id ? plans.get(String(v.plan_id)) : null;
      if (!plan) return { ...row, plan: null };
      const visitLimit = plan.visitLimit == null ? null : Number(plan.visitLimit);
      // The row's status counted the account's own limit: count the plan's instead.
      let status = row.status;
      const onCover = ["on", "ending", "used"].includes(status?.key);
      if (onCover && visitLimit != null && row.visits >= visitLimit) status = { key: "used", text: "Visits used" };
      else if (status?.key === "used") status = { key: "on", text: "On cover" };
      return { ...row, plan: { id: String(plan._id), name: plan.name }, visitLimit, status };
    });
  }
  return rows.map((row) => {
    const v = byId.get(row.id) || {};
    const plan = v.plan_id ? plans.get(String(v.plan_id)) : null;
    const branch = v.branch_id ? branches.get(String(v.branch_id)) : null;
    return {
      ...row,
      plate: hasPlate(v) ? row.plate : "",
      policyNumber: row.policyNumber || v.invoiceNumber || "",
      invoiceNumber: v.invoiceNumber || row.policyNumber || "",
      handoverDate: v.handoverDate || null,
      soldBy: v.soldBy || "",
      plan: plan ? { id: String(plan._id), name: plan.name } : null,
      branch: branch ? { id: String(branch._id), name: branch.name } : null,
      ...(plan ? { visitLimit: plan.visitLimit == null ? null : Number(plan.visitLimit) } : {}),
    };
  });
}

/**
 * What a login may see of the account's cars: Sales see only their own
 * showroom's when their login has one; everyone else sees all of them.
 */
function carScope(insurer, user) {
  if (!isDealer(insurer)) return {};
  if (user && user.role === "sales" && user.branch_id) return { branch_id: user.branch_id };
  return {};
}

// ---------------------------------------------------------------- incoming tows

function towOf(job) {
  return job?.insurer?.towDestination || null;
}

function towStage(job) {
  const tow = towOf(job) || {};
  if (tow.returned_at) return { key: "returned", text: "Returned to the owner" };
  if (tow.ready_at) return { key: "ready", text: "Ready for the owner" };
  if (tow.received_at) return { key: "received", text: "In the workshop" };
  if (job.job_status === "completed") return { key: "delivered", text: "Delivered, not yet received" };
  if (job.job_status === "cancelled") return { key: "cancelled", text: "Cancelled" };
  return { key: "on_the_way", text: "On the way" };
}

/** Minutes until the tow reaches the centre, when the truck's position is fresh. */
function minutesToCentre(job, now = new Date()) {
  const tow = towOf(job);
  const centre = tow?.location?.lat != null ? { lat: Number(tow.location.lat), lng: Number(tow.location.lng) } : null;
  const tech = job.assignedTechnician && typeof job.assignedTechnician === "object" ? job.assignedTechnician : null;
  if (!centre || !tech || job.job_status === "completed" || job.job_status === "cancelled") return null;
  const c = tech.currentLocation?.coordinates;
  const seenAt = tech.lastLocationAt ? new Date(tech.lastLocationAt) : null;
  if (!Array.isArray(c) || c.length < 2 || !seenAt || now.getTime() - seenAt.getTime() > POSITION_FRESH_MS) return null;
  const truck = { lat: Number(c[1]), lng: Number(c[0]) };
  let km = distanceKm(truck, centre);
  if (["assigned", "accepted", "en_route"].includes(job.job_status)) {
    // Still going to the car: there, then on to the centre.
    const car = job.locationCoordinates?.coordinates;
    if (!Array.isArray(car) || car.length < 2) return null;
    const at = { lat: Number(car[1]), lng: Number(car[0]) };
    km = distanceKm(truck, at) + distanceKm(at, centre);
  }
  return Math.min(999, Math.max(1, Math.ceil((km / ETA_SPEED_KMH) * 60)));
}

module.exports = {
  DealerError,
  NO_PLATE_PREFIX,
  addMonths,
  addToNewJob,
  addTowChoices,
  candidates,
  carScope,
  checkVinForNewJob,
  decorateCarRows,
  distanceKm,
  enrolCar,
  findForDealer,
  hasPlate,
  isDealer,
  matchRow,
  minutesToCentre,
  namesFor,
  nearestServiceCentre,
  normalizeVin,
  officeLookup,
  planForBrand,
  planOf,
  planTerms,
  planWindow,
  plateKeyFor,
  plateOrVin,
  pointOfJobBody,
  recordPlateFromJob,
  refuse,
  savePlateOnCar,
  serviceCentresFor,
  shownBranch,
  shownPlan,
  todayKeyDate,
  towOf,
  towStage,
  vinFields,
  welcomeTextAllowed,
  welcomeTextOf,
};
