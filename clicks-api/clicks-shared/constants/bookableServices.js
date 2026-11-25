/**
 * The services a customer can book from the app's Services tab.
 *
 * `type` is the exact string the app sends as `service_type` and the string
 * membership plans, leads and jobs already use, so it must not be reworded.
 * `allow_now` is the default for "can this be asked for right now, or only
 * for a chosen time"; admins change it (and switch a service off) in
 * App Settings, stored as the `service_booking` ops setting.
 */
const BOOKABLE_SERVICES = Object.freeze([
  { type: "Battery Change", allow_now: true },
  { type: "Oil Change", allow_now: true },
  { type: "Tyre Change", allow_now: true },
  { type: "Full Service", allow_now: false },
  { type: "Car Wash - Interior", allow_now: true },
  { type: "Car Wash - Exterior", allow_now: true },
  { type: "Car Wash - Full", allow_now: true },
  { type: "Car Wash - Full Polish", allow_now: true },
  { type: "Car Tinting", allow_now: false },
  { type: "Breakdown Vehicle", allow_now: true },
]);

const BY_KEY = new Map(
  BOOKABLE_SERVICES.map((s) => [s.type.toLowerCase(), s])
);

/** The catalogue entry for a service name, ignoring case and outer spaces. */
function findBookableService(raw) {
  if (typeof raw !== "string") return null;
  return BY_KEY.get(raw.trim().toLowerCase()) || null;
}

module.exports = { BOOKABLE_SERVICES, findBookableService };
