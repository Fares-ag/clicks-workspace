/**
 * OTP SMS country allowlist (scenario 11). Controlled via OTP_ALLOWED_PREFIXES
 * on tech-api (comma-separated E.164 prefixes).
 */
const GCC_OTP_COUNTRY_PREFIXES = Object.freeze([
  "+974", // Qatar
  "+971", // United Arab Emirates
  "+966", // Saudi Arabia
  "+973", // Bahrain
  "+968", // Oman
  "+965", // Kuwait
]);

/** Recommended Railway value when all GCC markets accept OTP at launch. */
const GCC_OTP_ALLOWED_PREFIXES_ENV = GCC_OTP_COUNTRY_PREFIXES.join(",");

const DEFAULT_OTP_PREFIX = "+974";

function parseOtpAllowedPrefixes(raw = process.env.OTP_ALLOWED_PREFIXES) {
  const list = String(raw == null || raw === "" ? DEFAULT_OTP_PREFIX : raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.startsWith("+") ? s : `+${s}`));
  return list.length ? list : [DEFAULT_OTP_PREFIX];
}

function isOtpAllowedE164(e164, rawPrefixes = process.env.OTP_ALLOWED_PREFIXES) {
  if (!/^\+\d{8,15}$/.test(String(e164 || ""))) return false;
  return parseOtpAllowedPrefixes(rawPrefixes).some((p) => p === "+" || e164.startsWith(p));
}

function otpCountryNotSupportedMessage(rawPrefixes = process.env.OTP_ALLOWED_PREFIXES) {
  const prefixes = parseOtpAllowedPrefixes(rawPrefixes);
  if (prefixes.length === 1 && prefixes[0] === DEFAULT_OTP_PREFIX) {
    return "Verification codes can only be sent to Qatar (+974) numbers";
  }
  return `Verification codes can only be sent to supported countries (${prefixes.join(", ")})`;
}

module.exports = {
  GCC_OTP_COUNTRY_PREFIXES,
  GCC_OTP_ALLOWED_PREFIXES_ENV,
  DEFAULT_OTP_PREFIX,
  parseOtpAllowedPrefixes,
  isOtpAllowedE164,
  otpCountryNotSupportedMessage,
};