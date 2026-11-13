/**
 * App Settings: form state <-> API payloads, and the same checks the admin
 * API runs (so mistakes show before saving; the server stays the authority).
 */

export const QATAR_CODE = "+974";

/** "qatar" | "list" | "all" for the three radio choices. */
export function phoneModeOf(policy) {
  if (policy?.mode === "all") return "all";
  const codes = policy?.codes || [];
  return codes.length === 1 && codes[0] === QATAR_CODE ? "qatar" : "list";
}

/** Radio choice + ticked codes -> request value for `phone_countries`. */
export function phonePolicyPayload(mode, codes) {
  if (mode === "all") return { mode: "all" };
  if (mode === "qatar") return { mode: "list", codes: [QATAR_CODE] };
  return { mode: "list", codes: [...new Set(codes)] };
}

export function validatePhonePolicy(mode, codes) {
  if (mode === "list" && !codes.length) return ["Choose at least one country"];
  return [];
}

/** Countries matching a search by name or dial code. */
export function filterCountries(countries, search) {
  const q = String(search || "").trim().toLowerCase();
  if (!q) return countries;
  const digits = q.replace(/[^\d]/g, "");
  return countries.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.iso.toLowerCase() === q ||
      (digits && c.dial_code.replace("+", "").startsWith(digits))
  );
}

let rowSeq = 0;
const rowKey = () => `area-${(rowSeq += 1)}`;

const BOUND_FIELDS = ["minLat", "maxLat", "minLng", "maxLng"];

/** Areas from the API -> editable rows (numbers as strings for inputs). */
export function areasToForm(areas) {
  return (areas || []).map((a) => ({
    key: rowKey(),
    id: a.id,
    name: a.name,
    country: a.country || "",
    sos: a.sos === true,
    services: a.services === true,
    bounds: Object.fromEntries(BOUND_FIELDS.map((f) => [f, String(a.bounds?.[f] ?? "")])),
  }));
}

function slug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

/** An id not used by the other rows ("sa", then "sa-2"...). */
export function uniqueAreaId(base, rows) {
  const taken = new Set(rows.map((r) => r.id));
  const root = slug(base) || "area";
  if (!taken.has(root)) return root;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${root.slice(0, 29)}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${root.slice(0, 20)}-${Date.now()}`;
}

/** New row from a preset (or a blank custom one). New areas start switched off. */
export function newAreaRow(preset, rows) {
  const base = preset || { id: "", name: "", country: "", bounds: {} };
  return {
    key: rowKey(),
    id: uniqueAreaId(base.id || base.name || "area", rows),
    name: base.name || "",
    country: base.country || "",
    sos: false,
    services: false,
    bounds: Object.fromEntries(BOUND_FIELDS.map((f) => [f, String(base.bounds?.[f] ?? "")])),
  };
}

/** Rows -> request value for `service_areas`. */
export function areasPayload(rows) {
  return rows.map((r) => ({
    id: r.id || uniqueAreaId(r.name, rows.filter((x) => x !== r)),
    name: r.name.trim(),
    country: r.country.trim().toUpperCase(),
    sos: r.sos,
    services: r.services,
    bounds: Object.fromEntries(BOUND_FIELDS.map((f) => [f, Number(r.bounds[f])])),
  }));
}

/** Same rules as the API's validateServiceAreas. */
export function validateAreas(rows) {
  const errors = [];
  if (!rows.length) return ["Keep at least one area. To stop SOS somewhere, switch it off for that area."];
  const ids = new Set();
  for (const r of rows) {
    const name = r.name.trim() || "(unnamed area)";
    if (!r.name.trim()) errors.push("Each area needs a name");
    if (ids.has(r.id)) errors.push(`Two areas share the id "${r.id}"`);
    ids.add(r.id);
    const b = Object.fromEntries(BOUND_FIELDS.map((f) => [f, r.bounds[f] === "" ? NaN : Number(r.bounds[f])]));
    if (!Object.values(b).every(Number.isFinite)) {
      errors.push(`${name}: fill in all four boundaries with numbers`);
      continue;
    }
    if (b.minLat < -90 || b.maxLat > 90 || b.minLng < -180 || b.maxLng > 180) {
      errors.push(`${name}: latitude is -90..90 and longitude -180..180`);
    }
    if (b.minLat >= b.maxLat || b.minLng >= b.maxLng) {
      errors.push(`${name}: south must be below north, and west below east`);
    }
    if (r.country.trim() && !/^[A-Za-z]{2}$/.test(r.country.trim())) {
      errors.push(`${name}: country is a 2-letter code (e.g. QA)`);
    }
  }
  return [...new Set(errors)];
}

/** True when nowhere has SOS on: worth a warning before saving. */
export function sosOffEverywhere(rows) {
  return rows.length > 0 && rows.every((r) => !r.sos);
}

/** Google Maps link showing the rectangle's centre, to check the boundary. */
export function areaMapUrl(row) {
  const b = Object.fromEntries(
    BOUND_FIELDS.map((f) => [f, row.bounds[f] === "" || row.bounds[f] == null ? NaN : Number(row.bounds[f])])
  );
  if (!Object.values(b).every(Number.isFinite)) return null;
  const lat = ((b.minLat + b.maxLat) / 2).toFixed(4);
  const lng = ((b.minLng + b.maxLng) / 2).toFixed(4);
  const span = Math.max(b.maxLat - b.minLat, b.maxLng - b.minLng);
  const zoom = span > 15 ? 5 : span > 6 ? 6 : span > 2.5 ? 8 : span > 1 ? 9 : 10;
  return `https://www.google.com/maps/@${lat},${lng},${zoom}z`;
}
