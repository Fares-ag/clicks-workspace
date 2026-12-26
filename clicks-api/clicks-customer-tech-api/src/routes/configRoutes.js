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
const {
  publicServicePhotoPath,
  sendServicePhoto,
} = require("../../../clicks-shared/services/servicePhotos");
const {
  DEFAULT_COUNTRY_CODE,
  getCountry,
  listActiveCountries,
  marketFlags,
  marketPayload,
  normalizeCode,
} = require("../../../clicks-shared/services/countryRegistry");
const {
  activeCountryAtPoint,
  marketCodeOfArea,
  publicCoverage,
} = require("../../../clicks-shared/utils/serviceAreas");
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

/**
 * Which market the app is in.
 *
 *   1. the pin (?lat=&lng=), when it sits in an open market's area;
 *   2. else the market the app remembered (?country=), when it is open;
 *   3. else the default market, or the first open one.
 *
 * Only open markets are ever answered or listed: a market that is not open
 * yet does not exist as far as the apps are concerned.
 */
async function resolveMarket({ lat, lng, country } = {}, active) {
  const atPin = await activeCountryAtPoint(lat, lng);
  if (atPin) return atPin;
  const wanted = normalizeCode(country);
  if (wanted) {
    const remembered = active.find((c) => c.code === wanted);
    if (remembered) return remembered;
  }
  return (
    active.find((c) => c.code === DEFAULT_COUNTRY_CODE) ||
    active[0] ||
    getCountry(DEFAULT_COUNTRY_CODE)
  );
}

/** One service as the app needs it: no job type, the photo as an address. */
function publicServiceRow(s) {
  return {
    type: s.type,
    enabled: s.enabled,
    allow_now: s.allow_now,
    group: s.group,
    name_en: s.name_en,
    name_ar: s.name_ar,
    desc_en: s.desc_en,
    desc_ar: s.desc_ar,
    photo_url: publicServicePhotoPath(s.photo),
    custom: s.custom === true,
  };
}

/**
 * @param {{ lat?: any, lng?: any, country?: string }} [where]
 *   the app's pin and the market it remembered (see resolveMarket).
 */
async function buildPublicConfig(where = {}) {
  const launch = getLaunchFlags();
  const [policy, areas, booking, active] = await Promise.all([
    getPhonePolicy(),
    // Open markets' areas only: drawn zones where a market has published
    // some, the App Settings rectangles where it has not (Qatar today).
    publicCoverage(),
    getServiceBooking(),
    listActiveCountries(),
  ]);
  const market = await resolveMarket(where, active);
  // This market's switches. For Qatar they are the server's own, as before.
  const flags = marketFlags(market, launch);
  const openCodes = new Map(active.map((c) => [c.code, c]));
  const ownAreas = areas.filter((a) => marketCodeOfArea(a, openCodes) === market.code);
  // Older app builds read coverage.{country,bounds}: give them the market's
  // first area with SOS on (Qatar unless the admin changed it).
  const primary = ownAreas.find((a) => a.sos) || ownAreas[0] || areas.find((a) => a.sos) || areas[0];
  return {
    flags: {
      public_sos: flags.publicSos,
      public_signup: flags.publicSignup,
      customer_membership: flags.customerMembership,
      skipcash: flags.jobCardPay,
      membership_card: flags.membershipCard,
      membership_auto_renew: flags.membershipAutoRenew,
      saved_cards: flags.savedCards,
      code_sign_in: launch.codeSignIn,
      quick_sign_up: launch.quickSignUp && launch.publicSignup,
    },
    region: launch.region,
    // The market the app is in (brand, currency, phone format, clock, map)
    // and every open market, for the app's country switch. Older app builds
    // ignore both.
    market: marketPayload(market),
    markets: active.map(marketPayload),
    min_app_version: minAppVersions(),
    store_url: storeUrls(),
    support_phone: market.supportPhone || (await supportPhone()),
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
      // In the order the app shows them. Each carries its names and short
      // lines in both languages, its filter group and, when the admin chose
      // one, a photo; app builds before 1.3.3 read only type, enabled and
      // allow_now, and keep their own list.
      services: booking.services.map(publicServiceRow),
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

// The photos an admin chose for services; open to anyone, kept for good.
router.get("/service-photos/:id", sendServicePhoto);

router.get("/public", async (_req, res) => {
  res.set("Cache-Control", "public, max-age=60");
  try {
    const { lat, lng, country } = _req.query || {};
    res.json(
      await buildPublicConfig({
        lat: lat === undefined || lat === "" ? null : Number(lat),
        lng: lng === undefined || lng === "" ? null : Number(lng),
        country: typeof country === "string" ? country : "",
      })
    );
  } catch (err) {
    captureHandledError(err, _req);
    res.status(500).json({ error: "Config unavailable", code: "CONFIG_UNAVAILABLE" });
  }
});

module.exports = router;
module.exports.buildPublicConfig = buildPublicConfig;
