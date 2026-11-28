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

const BOOKABLE_SERVICES = Object.freeze([
  { type: "Battery Change", allow_now: true, job_type: "Battery Replacement" },
  { type: "Oil Change", allow_now: true, job_type: "Oil Change" },
  { type: "Tyre Change", allow_now: true, job_type: "Tire Change" },
  { type: "Full Service", allow_now: false, job_type: "Full Service" },
  { type: "Car Wash - Interior", allow_now: true, job_type: "Car Wash" },
  { type: "Car Wash - Exterior", allow_now: true, job_type: "Car Wash" },
  { type: "Car Wash - Full", allow_now: true, job_type: "Car Wash" },
  { type: "Car Wash - Full Polish", allow_now: true, job_type: "Car Wash" },
  { type: "Car Tinting", allow_now: false, job_type: "Car Tinting" },
  // The app describes it as "Car won't start or move": the technician comes
  // to a car that will not start, the closest roadside type.
  { type: "Breakdown Vehicle", allow_now: true, job_type: "No Start" },
]);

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
    OTHER_SERVICE_JOB_TYPES.get(key) ||
    ""
  );
}

module.exports = { BOOKABLE_SERVICES, findBookableService, jobTypeForService };
