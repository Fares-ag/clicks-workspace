/**
 * The services a customer can book from the app's Services tab.
 *
 * `type` is the exact string the app sends as `service_type` and the string
 * membership plans, leads and jobs already use, so it must not be reworded.
 * `allow_now` is the default for "can this be asked for right now, or only
 * for a chosen time"; admins change it (and switch a service off) in
 * App Settings, stored as the `service_booking` ops setting.
 * `job_type` is the job type (constants/jobTypes.js) a booking of this
 * service becomes: what the dispatcher's convert form starts from, and the
 * skill a technician needs to be offered for it. The customer's own words
 * (`type`) stay on the lead's inquiry and the job's issue.
 */
const { ALL_JOB_TYPES, JOB_TYPES, LEGACY_JOB_TYPES } = require("./jobTypes");

/** The groups the app's filter chips show, in that order. */
const SERVICE_GROUPS = Object.freeze(["maintenance", "wash", "other"]);

// The names and short lines are the app's own wording (1.3.2), so the admin
// sees what customers see and can change it in App Settings.
const BOOKABLE_SERVICES = Object.freeze([
  {
    type: "Battery Change", allow_now: true, job_type: "Battery Replacement", group: "maintenance",
    name_en: "Battery Change", name_ar: "تغيير البطارية",
    desc_en: "For a weak or dead battery", desc_ar: "للبطارية الضعيفة أو الفارغة",
  },
  {
    type: "Oil Change", allow_now: true, job_type: "Oil Change", group: "maintenance",
    name_en: "Oil Change", name_ar: "تغيير الزيت",
    desc_en: "Fresh engine oil", desc_ar: "زيت محرك جديد",
  },
  {
    type: "Tyre Change", allow_now: true, job_type: "Tire Change", group: "maintenance",
    name_en: "Tire Change", name_ar: "تغيير الإطار",
    desc_en: "For a worn or damaged tire", desc_ar: "للإطار التالف أو المتآكل",
  },
  // A puncture fixed where the car is (Arabic: بنشر); the technician
  // needs the flat-tyre skill.
  {
    type: "Punctured Tyre Repair", allow_now: true, job_type: "Flat Tire", group: "maintenance",
    name_en: "Puncture Repair", name_ar: "بنشر",
    desc_en: "Fix a punctured tire on the spot", desc_ar: "إصلاح الإطار المثقوب في مكانك",
  },
  {
    type: "Full Service", allow_now: false, job_type: "Full Service", group: "maintenance",
    name_en: "Full Service", name_ar: "خدمة كاملة",
    desc_en: "A full check and service", desc_ar: "فحص وخدمة شاملة",
  },
  {
    type: "Car Wash - Interior", allow_now: true, job_type: "Car Wash", group: "wash",
    name_en: "Car Wash - Interior", name_ar: "غسيل السيارة - داخلي",
    desc_en: "Inside the car", desc_ar: "داخل السيارة",
  },
  {
    type: "Car Wash - Exterior", allow_now: true, job_type: "Car Wash", group: "wash",
    name_en: "Car Wash - Exterior", name_ar: "غسيل السيارة - خارجي",
    desc_en: "Outside the car", desc_ar: "خارج السيارة",
  },
  {
    type: "Car Wash - Full", allow_now: true, job_type: "Car Wash", group: "wash",
    name_en: "Car Wash - Full", name_ar: "غسيل السيارة - كامل",
    desc_en: "Inside and out", desc_ar: "من الداخل والخارج",
  },
  {
    type: "Car Wash - Full Polish", allow_now: true, job_type: "Car Wash", group: "wash",
    name_en: "Car Wash - Full Polish", name_ar: "غسيل وتلميع كامل",
    desc_en: "Inside, out and polished", desc_ar: "من الداخل والخارج مع تلميع",
  },
  {
    type: "Car Tinting", allow_now: false, job_type: "Car Tinting", group: "other",
    name_en: "Car Tinting", name_ar: "تظليل السيارة",
    desc_en: "Window tint film", desc_ar: "تظليل النوافذ",
  },
  // The app describes it as "Car won't start or move": the technician comes
  // to a car that will not start, the closest roadside type.
  {
    type: "Breakdown Vehicle", allow_now: true, job_type: "No Start", group: "other",
    name_en: "Breakdown Vehicle", name_ar: "مركبة متعطلة",
    desc_en: "Car won't start or move", desc_ar: "السيارة لا تعمل أو لا تتحرك",
  },
].map((s) => Object.freeze(s)));

const BY_KEY = new Map(
  BOOKABLE_SERVICES.map((s) => [s.type.toLowerCase(), s])
);

/** Booked service names that are not on the Services tab but reach leads. */
const OTHER_SERVICE_JOB_TYPES = new Map([
  // The free inspection offered to customers brought into the app.
  ["free inspection", "Inspection"],
]);

const JOB_TYPE_SET = new Set(ALL_JOB_TYPES);
// Written in other case: the current spelling wins over a legacy one
// ("flat tire" -> "Flat Tire", not the old "Flat tire").
const JOB_TYPE_BY_KEY = new Map(
  [...LEGACY_JOB_TYPES, ...JOB_TYPES].map((t) => [t.toLowerCase(), t])
);

/** The catalogue entry for a service name, ignoring case and outer spaces. */
function findBookableService(raw) {
  if (typeof raw !== "string") return null;
  return BY_KEY.get(raw.trim().toLowerCase()) || null;
}

// Services an admin added in App Settings, name -> job type. opsSettings
// refreshes this each time it reads the setting, so every process that
// books or converts a service knows the job type of the admin's own ones.
let addedJobTypes = new Map();

/** @param {Array<{type: string, job_type?: string}>} services the effective list */
function rememberServiceJobTypes(services) {
  const next = new Map();
  for (const s of services || []) {
    if (!s || typeof s.type !== "string" || BY_KEY.has(s.type.toLowerCase())) continue;
    if (JOB_TYPE_SET.has(s.job_type)) next.set(s.type.toLowerCase(), s.job_type);
  }
  addedJobTypes = next;
}

/**
 * The job type for a service name or a job type, ignoring case and outer
 * spaces: "Battery Change" -> "Battery Replacement", "tire change" ->
 * "Tire Change". "" when the name is neither (the dispatcher picks one).
 */
function jobTypeForService(raw) {
  if (typeof raw !== "string") return "";
  const name = raw.trim();
  if (JOB_TYPE_SET.has(name)) return name;
  const key = name.toLowerCase();
  if (!key) return "";
  return (
    JOB_TYPE_BY_KEY.get(key) ||
    BY_KEY.get(key)?.job_type ||
    addedJobTypes.get(key) ||
    OTHER_SERVICE_JOB_TYPES.get(key) ||
    ""
  );
}

module.exports = {
  BOOKABLE_SERVICES,
  SERVICE_GROUPS,
  findBookableService,
  jobTypeForService,
  rememberServiceJobTypes,
};
