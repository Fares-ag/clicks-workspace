/**
 * "Covered by ..." for the customer app (14 Dec 2026).
 *
 *   - A job stamped with an insurer's cover (Job.insurer) gets
 *     `insurerCover: { covered, name, reason, reason_text }`. `name` is null
 *     when the insurer chose not to be named in the app (Insurer.showNameInApp):
 *     the app then says "your insurance".
 *   - A customer's own car gets `cover: { covered: true, name, until }` when
 *     its plate (or VIN) is on an insurer's list, on cover today, AND the list
 *     gives the signed-in customer's own phone number. Anyone else typing the
 *     plate learns nothing: nothing is added.
 */
const { normalizePlate, coverProblem, REASONS } = require("./insurerCover");
const { runUnscoped } = require("../utils/countryContext");

const ID_FIELDS = "name showNameInApp isActive contractStart contractEnd";

async function insurersById(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return new Map();
  const Insurer = require("../models/Insurer");
  const rows = await runUnscoped(() => Insurer.find({ _id: { $in: unique } }).select(ID_FIELDS).lean());
  return new Map(rows.map((r) => [String(r._id), r]));
}

/** The name the app may show, or null for "your insurance". */
function appNameOf(insurer, fallbackName) {
  if (insurer && insurer.showNameInApp === false) return null;
  return (insurer && insurer.name) || fallbackName || null;
}

function coverOfStamp(stamp, insurer) {
  const covered = !!stamp.covered;
  const reason = covered ? "" : String(stamp.reason || "");
  return {
    covered,
    name: appNameOf(insurer, stamp.insurerName),
    reason,
    reason_text: reason ? REASONS[reason] || "" : "",
  };
}

/**
 * Adds `insurerCover` to each job (plain objects) that has an insurer stamp.
 * With `dropStamp`, the raw stamp read only for this is taken off again.
 */
async function addInsurerCover(jobs, { dropStamp = false } = {}) {
  const list = (Array.isArray(jobs) ? jobs : [jobs]).filter((j) => j && typeof j === "object");
  const stamped = list.filter((j) => j.insurer && j.insurer.insurer_id);
  if (stamped.length) {
    const insurers = await insurersById(stamped.map((j) => j.insurer.insurer_id));
    for (const job of stamped) {
      job.insurerCover = coverOfStamp(job.insurer, insurers.get(String(job.insurer.insurer_id)));
    }
  }
  if (dropStamp) for (const job of list) delete job.insurer;
  return jobs;
}

/** Digits only, without a leading 00 or 0s. */
function phoneDigits(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  return digits.replace(/^0+/, "");
}

/**
 * The same phone written two ways ("+974 5000 0142", "50000142"): equal
 * digits, or one is the other with a country code (1 to 3 digits) before it.
 */
function samePhone(a, b) {
  const x = phoneDigits(a);
  const y = phoneDigits(b);
  if (x.length < 7 || y.length < 7) return false;
  if (x === y) return true;
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.length >= 7 && long.length - short.length <= 3 && long.endsWith(short);
}

const vinKey = (raw) => String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Adds `cover` to each of a customer's cars (plain objects with plate_number
 * and vin_number) that is on an insurer's list for this customer's phone.
 */
async function addVehicleCover(vehicles, customerPhone, { at = new Date() } = {}) {
  const list = (vehicles || []).filter((v) => v && typeof v === "object");
  if (!list.length || phoneDigits(customerPhone).length < 7) return vehicles;
  const CoveredVehicle = require("../models/CoveredVehicle");

  const plateKeys = [...new Set(list.map((v) => normalizePlate(v.plate_number)).filter((k) => k.length >= 2))];
  const vins = [...new Set(list.map((v) => vinKey(v.vin_number)).filter((k) => k.length >= 8))];
  if (!plateKeys.length && !vins.length) return vehicles;

  const [byPlate, byVin] = await Promise.all([
    plateKeys.length
      ? CoveredVehicle.find({ plateKey: { $in: plateKeys }, status: "active" }).limit(200).lean()
      : [],
    vins.length
      ? CoveredVehicle.find({
          // A dealership's rows keep the VIN's letters and digits in vinKey too.
          $or: [{ vinNumber: { $in: vins.flatMap((v) => [v, v.toLowerCase()]) } }, { vinKey: { $in: vins } }],
          status: "active",
        })
          .limit(200)
          .lean()
      : [],
  ]);
  const rows = [...byPlate, ...byVin].filter((r) => samePhone(r.holderPhone, customerPhone));
  if (!rows.length) return vehicles;
  const insurers = await insurersById(rows.map((r) => r.insurer_id));
  const onCover = rows.filter((r) => {
    const insurer = insurers.get(String(r.insurer_id));
    return insurer && !coverProblem(r, insurer, at);
  });

  for (const vehicle of list) {
    const key = normalizePlate(vehicle.plate_number);
    const vin = vinKey(vehicle.vin_number);
    const matches = onCover.filter(
      (r) => (key.length >= 2 && r.plateKey === key) || (vin.length >= 8 && (vinKey(r.vinNumber) === vin || r.vinKey === vin))
    );
    if (!matches.length) continue;
    const best = matches.sort((a, b) => new Date(b.coverEnd) - new Date(a.coverEnd))[0];
    vehicle.cover = {
      covered: true,
      name: appNameOf(insurers.get(String(best.insurer_id)), ""),
      until: best.coverEnd,
    };
  }
  return vehicles;
}

module.exports = {
  addInsurerCover,
  addVehicleCover,
  coverOfStamp,
  samePhone,
};
