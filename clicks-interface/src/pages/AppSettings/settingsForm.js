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

// --- Support and on-call numbers -------------------------------------------

export const MAX_ONCALL_NUMBERS = 10;

/** "+974 7091 9191" -> "+97470919191"; 8 local digits get Qatar's code, as on the server. */
export function tidyPhone(raw) {
  const cleaned = String(raw || "").trim().replace(/[\s()-]/g, "");
  if (/^\d{8}$/.test(cleaned)) return `${QATAR_CODE}${cleaned}`;
  if (/^00\d+$/.test(cleaned)) return `+${cleaned.slice(2)}`;
  return cleaned;
}

export function looksLikePhone(raw) {
  return /^\+\d{8,15}$/.test(tidyPhone(raw));
}

/** One number per line (commas also work); duplicates dropped, order kept. */
export function parsePhoneLines(text) {
  const seen = new Set();
  return String(text || "")
    .split(/[\n,;]+/)
    .map(tidyPhone)
    .filter((p) => p && !seen.has(p) && seen.add(p));
}

export function validateSupportNumbers(support, oncallText) {
  const errors = [];
  if (String(support || "").trim() && !looksLikePhone(support)) {
    errors.push("The support number must be a full number with country code, like +974 7091 9191.");
  }
  const oncall = parsePhoneLines(oncallText);
  const bad = oncall.filter((p) => !looksLikePhone(p));
  if (bad.length) errors.push(`Not valid numbers: ${bad.join(", ")}`);
  if (oncall.length > MAX_ONCALL_NUMBERS) errors.push(`At most ${MAX_ONCALL_NUMBERS} on-call numbers.`);
  return errors;
}

/** Body for PUT /ops-settings. A blank field clears the admin value (null). */
export function supportNumbersPayload(support, oncallText) {
  const oncall = parsePhoneLines(oncallText);
  return {
    support_phone: String(support || "").trim() ? tidyPhone(support) : null,
    oncall_phones: oncall.length ? oncall : null,
  };
}

/* ---- Service bookings ------------------------------------------------- */

/** The three timings, with the largest value the server accepts. */
export const BOOKING_NUMBERS = [
  { key: "slot_capacity", max: 50 },
  { key: "unanswered_minutes", max: 240 },
  { key: "reminder_minutes", max: 1440 },
];

/** The app's filter groups, in the app's order. */
export const SERVICE_GROUP_LABELS = {
  maintenance: "Maintenance",
  wash: "Car wash",
  other: "Other",
};

/** The app's own photo for each built-in service (copies in public/services). */
const APP_PHOTOS = {
  "Battery Change": "service_battery.jpg",
  "Oil Change": "service_oil.jpg",
  "Tyre Change": "service_tyre.jpg",
  "Punctured Tyre Repair": "service_puncture.jpg",
  "Full Service": "service_full_service.jpg",
  "Car Wash - Interior": "service_wash_interior.jpg",
  "Car Wash - Exterior": "service_wash_exterior.jpg",
  "Car Wash - Full": "service_wash_full.jpg",
  "Car Wash - Full Polish": "service_wash_polish.jpg",
  "Car Tinting": "service_tinting.jpg",
  "Breakdown Vehicle": "service_breakdown.jpg",
};

/** Where to show a service's photo: the admin's, else the app's own, else none. */
export function servicePhotoSrc(row, apiBase = import.meta.env.VITE_API_BASE_URL) {
  if (row?.photo) return `${apiBase}/ops-settings/service-photos/${row.photo}`;
  const own = APP_PHOTOS[row?.type];
  return own ? `/services/${own}` : null;
}

/** A new service's English name becomes its fixed code: kept plain. */
export const NEW_SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9 &()'/-]{1,38}[A-Za-z0-9)]$/;

const tidy = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

function serviceToForm(s) {
  return {
    type: s.type,
    enabled: s.enabled !== false,
    allow_now: s.allow_now !== false,
    group: s.group || "other",
    job_type: s.job_type || "",
    name_en: s.name_en || s.type,
    name_ar: s.name_ar || "",
    desc_en: s.desc_en || "",
    desc_ar: s.desc_ar || "",
    photo: s.photo || null,
    custom: s.custom === true,
  };
}

/** Booking rules from the API -> editable form (numbers as strings). */
export function bookingToForm(value) {
  const form = { services: (value?.services || []).map(serviceToForm) };
  for (const { key } of BOOKING_NUMBERS) form[key] = String(value?.[key] ?? 0);
  return form;
}

/** An empty service for the "Add a service" form. */
export function newServiceRow() {
  return serviceToForm({ type: "", custom: true, group: "other" });
}

/** The list with the service at `index` moved one place up (-1) or down (+1). */
export function moveService(services, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= services.length) return services;
  const next = services.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Problems with one service as the editor holds it; [] when it can be saved. */
export function validateService(row, others = []) {
  const errors = [];
  const nameEn = tidy(row.name_en);
  if (row.custom && !row.type) {
    if (!NEW_SERVICE_NAME.test(nameEn)) {
      errors.push("English name: 3 to 40 letters, digits, spaces or - & ( ) ' /");
    }
    if (others.some((o) => o.type.toLowerCase() === nameEn.toLowerCase() || tidy(o.name_en).toLowerCase() === nameEn.toLowerCase())) {
      errors.push("There is already a service with this name");
    }
  }
  if (!nameEn) errors.push("English name is needed");
  if (!tidy(row.name_ar)) errors.push("Arabic name is needed");
  if (nameEn.length > 40 || tidy(row.name_ar).length > 40) errors.push("Names: 40 characters at most");
  if (tidy(row.desc_en).length > 80 || tidy(row.desc_ar).length > 80) {
    errors.push("Short lines: 80 characters at most");
  }
  if (!row.job_type) errors.push("Choose the job type a booking becomes");
  return errors;
}

export function validateBooking(form) {
  const errors = [];
  if (!form.services.some((s) => s.enabled)) {
    errors.push("At least one service must stay on");
  }
  const labels = {
    slot_capacity: "Bookings per time",
    unanswered_minutes: "Minutes before the staff alert",
    reminder_minutes: "Minutes before the reminder",
  };
  for (const { key, max } of BOOKING_NUMBERS) {
    const text = String(form[key] ?? "").trim();
    const n = Number(text);
    if (text === "" || !Number.isInteger(n) || n < 0 || n > max) {
      errors.push(`${labels[key]}: a whole number from 0 to ${max}`);
    }
  }
  return errors;
}

/** Form -> request value for `service_booking`, in the order shown. */
export function bookingPayload(form) {
  const out = {
    services: form.services.map((s) => ({
      type: s.type,
      enabled: s.enabled,
      allow_now: s.allow_now,
      group: s.group,
      job_type: s.job_type,
      name_en: tidy(s.name_en),
      name_ar: tidy(s.name_ar),
      desc_en: tidy(s.desc_en),
      desc_ar: tidy(s.desc_ar),
      photo: s.photo || null,
    })),
  };
  for (const { key } of BOOKING_NUMBERS) out[key] = Number(String(form[key]).trim());
  return out;
}

/**
 * A chosen picture, cropped to the app's 3:2 card shape and shrunk to
 * 900 x 600 JPEG, as a data URL small enough to store (under 450 KB).
 */
export async function shrinkServicePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That file is not a picture this browser can read"));
      el.src = url;
    });
    const W = 900;
    const H = 600;
    const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const sw = W / scale;
    const sh = H / scale;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
    for (const quality of [0.82, 0.7, 0.55]) {
      const data = canvas.toDataURL("image/jpeg", quality);
      if (data.length * 0.75 < 450 * 1024) return data;
    }
    throw new Error("That picture is too detailed to store; try another one");
  } finally {
    URL.revokeObjectURL(url);
  }
}
