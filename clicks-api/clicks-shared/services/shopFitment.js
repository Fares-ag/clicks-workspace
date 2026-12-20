/**
 * Sanad Parts: which cars a part fits (19 Dec 2026).
 *
 * A seller tells us the cars in one of three ways (the canvas's "Add a
 * part" screen): a sheet of rows such as "Toyota, Land Cruiser, 2016-2021",
 * ticks in our make and model list, or a part number we already know. The
 * sheet is matched against our own VehicleMake and VehicleModel lists; a row
 * we do not recognise is kept with a suggestion ("Land Cruser" → "Land
 * Cruiser?") so the seller can fix it, not dropped quietly.
 */
const VehicleMake = require("../models/VehicleMake");
const VehicleModel = require("../models/VehicleModel");

const MAX_SUGGESTION_DISTANCE = 2;

/** Lower case, no punctuation, one space: "Land-Cruiser " → "land cruiser". */
function normalise(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** The classic edit distance, enough for a typo or a missing letter. */
function distance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

/** The closest name in a list, when it is close enough to be a typo. */
function suggest(name, candidates) {
  const wanted = normalise(name);
  if (!wanted) return null;
  let best = null;
  for (const c of candidates) {
    const d = distance(wanted, normalise(c.name));
    if (d <= MAX_SUGGESTION_DISTANCE && (!best || d < best.distance)) best = { ...c, distance: d };
  }
  return best;
}

/** Our car list as a lookup: makes by normalised name, each with its models. */
async function loadCarList() {
  const [makes, models] = await Promise.all([
    VehicleMake.find({ isActive: true }).select("makeName").lean(),
    VehicleModel.find({ isActive: true }).select("makeId modelName yearFrom yearTo").lean(),
  ]);
  const byMake = new Map();
  for (const m of makes) {
    byMake.set(String(m._id), { id: String(m._id), name: m.makeName, key: normalise(m.makeName), models: [] });
  }
  for (const mo of models) {
    const make = byMake.get(String(mo.makeId));
    if (!make) continue;
    make.models.push({
      id: String(mo._id),
      name: mo.modelName,
      key: normalise(mo.modelName),
      yearFrom: mo.yearFrom ?? null,
      yearTo: mo.yearTo ?? null,
    });
  }
  return { makes: [...byMake.values()] };
}

/**
 * "2016-2021", "2016 – 2021", "2016", "2016+" or "" → { yearFrom, yearTo }.
 * Returns null when the text is not years at all.
 */
function parseYears(text) {
  const t = String(text || "").trim();
  if (!t) return { yearFrom: null, yearTo: null };
  let m = t.match(/^(\d{4})\s*[-–—to]+\s*(\d{4})$/i);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return { yearFrom: Math.min(a, b), yearTo: Math.max(a, b) };
  }
  m = t.match(/^(\d{4})\s*\+$/);
  if (m) return { yearFrom: Number(m[1]), yearTo: null };
  m = t.match(/^(\d{4})$/);
  if (m) return { yearFrom: Number(m[1]), yearTo: Number(m[1]) };
  return null;
}

/**
 * Splits a pasted sheet into rows of [make, model, years]. Accepts commas,
 * tabs or semicolons; a header row ("Make, Model, Years") is skipped.
 */
function splitSheet(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\t|;|,/).map((c) => c.trim()))
    .filter((cells) => !(normalise(cells[0]) === "make" && normalise(cells[1] || "") === "model"));
}

/**
 * Matches sheet rows to our car list.
 *
 * @param {Array<string[]|{make,model,years}>|string} rows  pasted text, or rows
 * @returns {{ fits: object[], unmatched: Array<{row: string, reason: string, suggestion: string|null}> }}
 */
async function matchRows(rows, carList = null) {
  const list = carList || (await loadCarList());
  const parsed = typeof rows === "string" ? splitSheet(rows) : rows;
  const fits = [];
  const unmatched = [];
  const seen = new Set();

  for (const raw of parsed) {
    const cells = Array.isArray(raw) ? raw : [raw.make, raw.model, raw.years];
    const [makeText = "", modelText = "", yearsText = ""] = cells;
    const rowText = [makeText, modelText, yearsText].filter(Boolean).join(", ");
    const makeKey = normalise(makeText);
    const modelKey = normalise(modelText);

    const make = list.makes.find((m) => m.key === makeKey);
    if (!make) {
      const s = suggest(makeText, list.makes);
      unmatched.push({ row: rowText, reason: "make", suggestion: s ? `${s.name}?` : null });
      continue;
    }
    const model = make.models.find((mo) => mo.key === modelKey);
    if (!model) {
      const s = suggest(modelText, make.models);
      unmatched.push({ row: rowText, reason: "model", suggestion: s ? `${make.name} ${s.name}?` : null });
      continue;
    }
    const years = parseYears(yearsText);
    if (!years) {
      unmatched.push({ row: rowText, reason: "years", suggestion: "Years are written as 2016-2021" });
      continue;
    }
    const key = `${make.id}:${model.id}:${years.yearFrom}:${years.yearTo}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fits.push({
      makeId: make.id,
      modelId: model.id,
      makeName: make.name,
      modelName: model.name,
      yearFrom: years.yearFrom,
      yearTo: years.yearTo,
    });
  }
  return { fits, unmatched };
}

/** True when a fit row (or an exclusion row) covers this car. */
function rowCovers(row, car) {
  if (String(row.makeId) !== String(car.makeId)) return false;
  if (row.modelId && car.modelId && String(row.modelId) !== String(car.modelId)) return false;
  const year = car.year == null ? null : Number(car.year);
  if (year != null) {
    if (row.yearFrom != null && year < row.yearFrom) return false;
    if (row.yearTo != null && year > row.yearTo) return false;
  }
  return true;
}

/**
 * Does this product fit this car? A car it was returned from as a wrong fit
 * (product.excluded) never matches, whatever the fitment says.
 */
function productFitsCar(product, car) {
  if (!car || !car.makeId) return product.fitmentMode === "universal";
  if ((product.excluded || []).some((row) => rowCovers(row, car))) return false;
  if (product.fitmentMode === "universal") return true;
  if (product.fitmentMode === "tyre_size") {
    // Matched by size, not by car, so any car fits once the size is right.
    return true;
  }
  return (product.fits || []).some((row) => rowCovers(row, car));
}

/** The years to offer for one model in the car picker. */
function yearsFor(model, settings) {
  const from = model.yearFrom ?? settings?.cars?.yearFrom ?? 2005;
  const to = model.yearTo ?? settings?.cars?.yearTo ?? new Date().getFullYear() + 1;
  const years = [];
  for (let y = to; y >= from; y -= 1) years.push(y);
  return years;
}

module.exports = {
  normalise,
  distance,
  suggest,
  loadCarList,
  parseYears,
  splitSheet,
  matchRows,
  rowCovers,
  productFitsCar,
  yearsFor,
};
