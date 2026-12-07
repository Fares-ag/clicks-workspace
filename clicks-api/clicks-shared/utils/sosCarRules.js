/**
 * Rules for an SOS sent from outside the app's own SOS screen: the CarPlay
 * widget, Siri and the lock-screen control (iOS), and the watches.
 *
 *  - `source` says where the press came from, for dispatch and for reports.
 *    Anything unknown is stored as null, never refused.
 *  - A car SOS may arrive with no location: the phone had no fresh fix and a
 *    stale one could send the technician to the wrong place. The client must
 *    say so with `location_unknown: true`; an SOS that simply forgot its
 *    coordinates is still refused with SOS_LOCATION_REQUIRED.
 */
const SOS_SOURCES = Object.freeze([
  "app",
  "carplay_widget",
  "siri",
  "control",
  "lock_widget",
  "widget",
  "apple_watch",
  "wear_os",
]);

/**
 * The customer's answer to Siri's "What's wrong?". Kept apart from
 * service_type, which the app leaves empty on every SOS and which pricing
 * and membership rules read: a car SOS must be charged like an app SOS.
 */
const SOS_ISSUES = Object.freeze(["flat_tyre", "battery", "out_of_fuel", "accident", "not_sure"]);

function normalizeSosSource(raw) {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return SOS_SOURCES.includes(value) ? value : null;
}

function normalizeSosIssue(raw) {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return SOS_ISSUES.includes(value) ? value : null;
}

function hasCoordinates(latitude, longitude) {
  if (latitude == null || longitude == null || latitude === "" || longitude === "") {
    return false;
  }
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

/** True when the client sent no coordinates and said it has none. */
function isLocationUnknownSos(body = {}) {
  return body.location_unknown === true && !hasCoordinates(body.latitude, body.longitude);
}

/** The market of an SOS with no pin: the last one the customer used. */
function marketCodeWithoutPin(customer, defaultCode) {
  const code = typeof customer?.lastMarketCode === "string" ? customer.lastMarketCode.trim() : "";
  return code || defaultCode;
}

module.exports = {
  SOS_SOURCES,
  SOS_ISSUES,
  normalizeSosSource,
  normalizeSosIssue,
  hasCoordinates,
  isLocationUnknownSos,
  marketCodeWithoutPin,
};
