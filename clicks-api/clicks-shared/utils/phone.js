/**
 * Normalize phone to E.164 (Qatar 8-digit local → +974XXXXXXXX).
 */
function normalizePhoneE164(raw, defaultCountryCode = "974") {
  const cleaned = String(raw || "").trim().replace(/[\s-]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  if (/^\d{8}$/.test(digits)) return `+${defaultCountryCode}${digits}`;
  if (cleaned.startsWith("+")) return cleaned;
  // International prefix typed as 00 ("0044 7700..." -> "+44 7700...").
  if (/^00\d+$/.test(cleaned)) return `+${cleaned.slice(2)}`;
  if (/^\d+$/.test(cleaned)) return `+${cleaned}`;
  return cleaned;
}

function digitsOnly(raw) {
  return String(raw || "").replace(/\D/g, "");
}

/**
 * Normalize a number typed in a market to E.164, using that market's calling
 * code and the length of its national numbers (see models/Country.js).
 *
 *   Qatar  (+974, 8 digits):   "5551 2345"     -> "+97455512345"
 *   Egypt  (+20, 10 digits):   "010 1234 5678" -> "+201012345678"
 *   UAE    (+971, 9 digits):   "050 123 4567"  -> "+971501234567"
 *
 * A number that already carries a country code ("+...", "00...") is kept as
 * typed, whatever the market: a visitor signs up with their own number. A
 * bare national number gets the market's code only when its length fits that
 * market, so Qatar's 8-digit shortcut never touches an Egyptian or Emirati
 * number.
 *
 * @param {{ callingCode: string, nationalLength: {min: number, max: number} }} country
 */
function normalizePhoneForCountry(raw, country) {
  const cleaned = String(raw || "").trim().replace(/[\s()-]/g, "");
  if (!cleaned) return "";
  if (cleaned.startsWith("+")) return `+${digitsOnly(cleaned)}`;
  if (/^00\d+$/.test(cleaned)) return `+${cleaned.slice(2)}`;
  if (!/^\d+$/.test(cleaned)) return cleaned;

  const code = digitsOnly(country?.callingCode);
  const min = Number(country?.nationalLength?.min) || 0;
  const max = Number(country?.nationalLength?.max) || 0;
  const fits = (n) => min > 0 && n.length >= min && n.length <= max;
  if (code) {
    if (fits(cleaned)) return `+${code}${cleaned}`;
    // Written the local way, with the leading 0 that is dropped abroad.
    if (cleaned.startsWith("0") && fits(cleaned.slice(1))) return `+${code}${cleaned.slice(1)}`;
    // The calling code typed without a plus.
    if (cleaned.startsWith(code) && fits(cleaned.slice(code.length))) return `+${cleaned}`;
  }
  return `+${cleaned}`;
}

/**
 * True when the input can only be a number in the default country: 8 local
 * digits, or a number that already carries the country code (974 / +974).
 *
 * The last-8-digit fallback is ONLY safe for these. Applying it to any input
 * let "+44 5551 2345" match the Qatar account "+974 5551 2345" — the foreign
 * number then received the reset code and took the account over (scenario 6).
 */
function isDefaultCountryNumber(raw, defaultCountryCode = "974") {
  const cleaned = String(raw || "").trim().replace(/[\s-]/g, "");
  const digits = digitsOnly(cleaned);
  if (/^\d{8}$/.test(digits) && !cleaned.startsWith("+")) return true;
  if (cleaned.startsWith(`+${defaultCountryCode}`)) return true;
  if (cleaned.startsWith(`00${defaultCountryCode}`)) return true;
  return (
    digits.startsWith(defaultCountryCode) &&
    digits.length === defaultCountryCode.length + 8
  );
}

/** Distinct stored formats a historical row might use for the same number. */
function phoneLookupValues(raw, defaultCountryCode = "974") {
  const e164 = normalizePhoneE164(raw, defaultCountryCode);
  const digits = digitsOnly(raw);
  const values = [String(raw || "").trim(), e164, digits, digits ? `+${digits}` : ""];
  if (isDefaultCountryNumber(raw, defaultCountryCode)) {
    const last8 = digits.slice(-8);
    if (last8.length === 8) {
      values.push(last8, `${defaultCountryCode}${last8}`, `+${defaultCountryCode}${last8}`);
    }
  }
  return [...new Set(values.filter(Boolean))];
}

/**
 * Find a customer by phone.
 *
 * The exact E.164 match wins. Only when there is none do we fall back to the
 * legacy stored formats ("55512345", "97455512345"), and the suffix forms are
 * only generated for numbers that are unambiguously in the default country.
 * Legacy duplicate rows are merged by scripts/dedupe-customer-phones.js; until
 * that runs, preferring the exact row keeps the result deterministic instead
 * of "whichever row Mongo returns first" (scenario 7).
 */
async function findCustomerByPhone(Customer, raw, extra = {}, select) {
  const e164 = normalizePhoneE164(raw);
  if (!e164) return null;

  const run = (filter) => {
    let query = Customer.findOne({ ...filter, ...extra }).sort({ createdAt: 1 });
    if (select) query = query.select(select);
    return query;
  };

  const exact = await run({ phone_number: e164 });
  if (exact) return exact;

  const variants = phoneLookupValues(raw);
  const or = [{ phone_number: { $in: variants } }];
  if (isDefaultCountryNumber(raw)) {
    const last8 = digitsOnly(raw).slice(-8);
    if (last8.length === 8) or.push({ search_phone: { $in: [last8, `974${last8}`] } });
  }
  return run({ $or: or });
}

const {
  parseOtpAllowedPrefixes,
  isOtpAllowedE164,
} = require("./otpAllowlist");

/** @see parseOtpAllowedPrefixes */
function otpAllowedPrefixes() {
  return parseOtpAllowedPrefixes(process.env.OTP_ALLOWED_PREFIXES);
}

function isOtpAllowedPhone(raw) {
  return isOtpAllowedE164(normalizePhoneE164(raw), process.env.OTP_ALLOWED_PREFIXES);
}

/**
 * Is this number allowed by the customer phone policy (admin setting
 * "phone_countries", see services/opsSettings.js)?
 *   { mode: "all" }               any well-formed international number
 *   { mode: "list", codes: [..] } only numbers starting with one of the codes
 */
function phoneAllowedByPolicy(raw, policy) {
  const e164 = normalizePhoneE164(raw);
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) return false;
  if (policy?.mode === "all") return true;
  const codes = Array.isArray(policy?.codes) ? policy.codes : [];
  return codes.some((code) => e164.startsWith(code));
}

module.exports = {
  phoneAllowedByPolicy,
  normalizePhoneE164,
  normalizePhoneForCountry,
  digitsOnly,
  isDefaultCountryNumber,
  phoneLookupValues,
  findCustomerByPhone,
  otpAllowedPrefixes,
  isOtpAllowedPhone,
};
