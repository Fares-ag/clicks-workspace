/**
 * GET /api/config/public — unauthenticated runtime config for the customer
 * app, read at splash (WS-I item 2, WS-F item 6).
 *
 * Everything here is safe to publish: feature flags, the minimum supported
 * app version per platform, the support number and the coverage area.
 */
const express = require("express");
const { getLaunchFlags } = require("../utils/featureFlags");
const { minAppVersions, storeUrls } = require("../utils/appVersion");
const { DIAL_CODES } = require("../../../clicks-shared/utils/countries");
const {
  getPhonePolicy,
  getServiceAreas,
} = require("../../../clicks-shared/services/opsSettings");

const router = express.Router();

const {
  getSupportPhone,
  getServiceBooking,
} = require("../../../clicks-shared/services/opsSettings");
const { bookingPhotosEnabled } = require("../../../clicks-shared/services/serviceBooking");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

/** Admin ops setting first, then env SUPPORT_PHONE (see opsSettings). */
async function supportPhone() {
  try {
    return (await getSupportPhone()) || null;
  } catch (_) {
    const raw = String(process.env.SUPPORT_PHONE || "").trim();
    return raw || null;
  }
}

/**
 * The countries whose numbers customers may use, for the app's country
 * picker. mode "all" sends the whole catalog.
 */
function phoneCountriesPayload(policy) {
  const countries =
    policy.mode === "all"
      ? DIAL_CODES
      : policy.codes.map(
          (code) => DIAL_CODES.find((c) => c.dial_code === code) || { dial_code: code, iso: "", name: code }
        );
  return { mode: policy.mode, countries };
}

async function buildPublicConfig() {
  const flags = getLaunchFlags();
  const [policy, areas, booking] = await Promise.all([
    getPhonePolicy(),
    getServiceAreas(),
    getServiceBooking(),
  ]);
  // Older app builds read coverage.{country,bounds}: give them the first area
  // with SOS on (Qatar unless the admin changed it).
  const primary = areas.find((a) => a.sos) || areas[0];
  return {
    flags: {
      public_sos: flags.publicSos,
      public_signup: flags.publicSignup,
      customer_membership: flags.customerMembership,
      skipcash: flags.skipcash,
      membership_card: flags.membershipCard,
      membership_auto_renew: flags.membershipAutoRenew,
      saved_cards: flags.savedCards,
      code_sign_in: flags.codeSignIn,
    },
    region: flags.region,
    min_app_version: minAppVersions(),
    store_url: storeUrls(),
    support_phone: await supportPhone(),
    // Dispatch is staffed 24/7 (decision, 7 Nov 2026).
    dispatch_hours: "24/7",
    coverage: {
      country: primary?.country || "QA",
      bounds: primary?.bounds || null,
    },
    service_areas: areas,
    // Which services the app offers, which of them can be asked for "now",
    // and whether time slots have a limit (the app then asks which are full).
    service_booking: {
      services: booking.services,
      slot_capacity: booking.slot_capacity,
      // The app offers "Add a photo" only when this is true.
      photos: bookingPhotosEnabled(),
    },
    phone_countries: phoneCountriesPayload(policy),
    // Older app builds: "+" means any country.
    otp_allowed_prefixes: policy.mode === "all" ? ["+"] : policy.codes,
    server_time: new Date().toISOString(),
  };
}

router.get("/public", async (_req, res) => {
  res.set("Cache-Control", "public, max-age=60");
  try {
    res.json(await buildPublicConfig());
  } catch (err) {
    captureHandledError(err, _req);
    res.status(500).json({ error: "Config unavailable", code: "CONFIG_UNAVAILABLE" });
  }
});

module.exports = router;
module.exports.buildPublicConfig = buildPublicConfig;
