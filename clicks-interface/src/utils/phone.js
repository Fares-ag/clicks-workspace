/** Qatar-first phone helpers — UI shows the local digits; storage uses E.164. */

import { ALL_CALLING_CODES } from "./countryCallingCodes.js";

export const DEFAULT_COUNTRY_CODE = "+974";

/**
 * "Other": a number whose code is not a real calling code. The number box
 * then holds the whole international number, code first, and it is saved
 * exactly as typed ("+" and the digits). Every country is in the list since
 * 12 Dec 2026, so this is only for an odd stored number: editing a record
 * never turns a foreign number into a Qatar one (dispatcher QA, 28 Nov 2026:
 * +44 7700 900123 came back as +974 4477 0090).
 */
export const OTHER_COUNTRY_CODE = "other";

/** Every calling code a number can have (see countryCallingCodes.js). */
export const COUNTRY_CODES = [
  ...ALL_CALLING_CODES.map((code) => ({ value: code, label: code })),
  { value: OTHER_COUNTRY_CODE, label: "Other" },
];

/** Shortest local number any offered prefix accepts. */
export const MIN_LOCAL_LENGTH = 8;

/**
 * Longest national (local) number for the codes most numbers come from. Any
 * other code takes whatever E.164 leaves after it.
 */
export const LOCAL_LENGTHS = {
  "+974": 8,
  "+971": 9,
  "+966": 9,
  "+973": 8,
  "+968": 8,
  "+965": 8,
  // Egypt: mobiles are 10 digits after the leading 0 (010, 011, 012, 015).
  "+20": 10,
};

/** E.164: at most 15 digits with the country code; real numbers have 8 or more. */
const MAX_INTERNATIONAL_DIGITS = 15;
const MIN_INTERNATIONAL_DIGITS = 8;

/** Every calling code, longest first. No calling code starts another one. */
const KNOWN_CODES = [...ALL_CALLING_CODES].sort((a, b) => b.length - a.length);

/**
 * Countries whose numbers keep their leading 0 after the code (Italian
 * landlines +39 06…, Côte d'Ivoire +225 07…, Gabon, Congo). Anywhere else a
 * leading 0 is only how the number is dialled at home ("07700 900123" in the
 * UK) and is dropped when the number is saved.
 */
const KEEPS_LEADING_ZERO = new Set(["+39", "+378", "+379", "+225", "+241", "+242"]);

/** The local digits as they go after the code: a home-dialled 0 dropped. */
function nationalDigits(local, code) {
  const digits = String(local ?? "");
  if (code === OTHER_COUNTRY_CODE || LOCAL_LENGTHS[code] || KEEPS_LEADING_ZERO.has(code)) {
    return digits;
  }
  return digits.replace(/^0+/, "");
}

/** Normalize a prefix to "+XXX" form ("other" stays "other"). */
export function normalizeCountryCode(countryCode) {
  if (countryCode === OTHER_COUNTRY_CODE) return OTHER_COUNTRY_CODE;
  const digits = String(countryCode ?? "").replace(/\D/g, "");
  return digits ? `+${digits}` : DEFAULT_COUNTRY_CODE;
}

/**
 * How many digits the number box accepts at most for this prefix. A code not
 * in the list gets whatever E.164 leaves after it.
 */
export function localLengthFor(countryCode = DEFAULT_COUNTRY_CODE) {
  const code = normalizeCountryCode(countryCode);
  if (code === OTHER_COUNTRY_CODE) return MAX_INTERNATIONAL_DIGITS;
  return LOCAL_LENGTHS[code] || MAX_INTERNATIONAL_DIGITS - (code.length - 1);
}

/** The fewest digits the number box accepts for this prefix. */
function minLocalLengthFor(countryCode = DEFAULT_COUNTRY_CODE) {
  const code = normalizeCountryCode(countryCode);
  if (code === OTHER_COUNTRY_CODE) return MIN_INTERNATIONAL_DIGITS;
  if (LOCAL_LENGTHS[code]) return MIN_LOCAL_LENGTH;
  return Math.max(4, MIN_INTERNATIONAL_DIGITS - (code.length - 1));
}

/** Human hint for the accepted local length, e.g. "8-digit" / "8- or 9-digit". */
export function localLengthHint(countryCode = DEFAULT_COUNTRY_CODE) {
  const min = minLocalLengthFor(countryCode);
  const max = localLengthFor(countryCode);
  if (max === min) return `${max}-digit`;
  if (max === min + 1) return `${min}- or ${max}-digit`;
  return `${min}- to ${max}-digit`;
}

/** The listed code a run of international digits starts with, or null. */
function knownCodeOf(digits) {
  return (
    KNOWN_CODES.find((code) => {
      const cc = code.slice(1);
      return digits.startsWith(cc) && digits.length > cc.length;
    }) || null
  );
}

/**
 * Pick the prefix a stored E.164 value belongs to (longest match first).
 * Used when hydrating edit forms so a stored +971/+966 number is not parsed
 * as if it were Qatari, and a number from a country not in the list opens as
 * "Other" with its own code instead of being cut to a Qatar number.
 */
export function countryCodeFromPhone(raw, fallback = DEFAULT_COUNTRY_CODE) {
  const text = String(raw ?? "").trim();
  const compact = text.replace(/[\s().-]/g, "");
  let digits = compact.replace(/\D/g, "");
  if (!digits) return fallback;
  const international = compact.startsWith("+") || compact.startsWith("00");
  if (compact.startsWith("00")) digits = digits.slice(2);
  // A bare local number ("55512345") belongs to the default prefix.
  if (!international && digits.length <= localLengthFor(fallback)) return fallback;
  return knownCodeOf(digits) || OTHER_COUNTRY_CODE;
}

/** Strip country code / non-digits → the local digits for the input. */
export function toLocalDigits(raw, countryCode = DEFAULT_COUNTRY_CODE) {
  let digits = String(raw ?? "").replace(/\D/g, "");
  const code = normalizeCountryCode(countryCode);
  if (code === OTHER_COUNTRY_CODE) {
    // The whole international number; "00" is only the way it was dialled.
    if (digits.startsWith("00")) digits = digits.slice(2);
    return digits.slice(0, MAX_INTERNATIONAL_DIGITS);
  }
  const max = localLengthFor(code);
  const cc = code.replace(/^\+/, "");
  // A number written with "+" or "00" carries its code: take it off whatever
  // its length ("+44 7700 900123" is shorter than the 13 digits +44 allows).
  const compact = String(raw ?? "").trim().replace(/[\s().-]/g, "");
  let codeTaken = false;
  if (/^(\+|00)/.test(compact)) {
    if (compact.startsWith("00")) digits = digits.slice(2);
    if (cc && digits.startsWith(cc) && digits.length > cc.length) {
      digits = digits.slice(cc.length);
      codeTaken = true;
    }
  }
  if (codeTaken) {
    // "+971 050 123 4567": the home 0 written after the code.
    if (digits.length > max && digits.startsWith("0")) digits = digits.slice(1);
    return digits.slice(0, max);
  }
  // "00" international prefix, e.g. 0097433123456
  if (digits.length > max && digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  // Country code prefix. Only stripped when the value is longer than a local
  // number, so local digits that merely start with the code (a +971 number
  // beginning 971..., a Qatari 974xxxxx) are left intact.
  if (cc && digits.length > max && digits.startsWith(cc)) {
    digits = digits.slice(cc.length);
  } else if (digits.length > max && digits.startsWith("974")) {
    // Common stored forms: 974XXXXXXXX
    digits = digits.slice(3);
  }
  // National trunk zero, e.g. 0501234567
  if (digits.length > max && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return digits.slice(0, max);
}

/** Combine prefix + local digits → E.164 (+974XXXXXXXX). */
export function toE164(localDigits, countryCode = DEFAULT_COUNTRY_CODE) {
  const cc = normalizeCountryCode(countryCode);
  const local = toLocalDigits(localDigits, cc);
  if (cc === OTHER_COUNTRY_CODE) return `+${local}`;
  return `${cc}${nationalDigits(local, cc)}`;
}

export function isValidLocalPhone(localDigits, countryCode = DEFAULT_COUNTRY_CODE) {
  const value = String(localDigits ?? "");
  if (!/^\d+$/.test(value)) return false;
  const code = normalizeCountryCode(countryCode);
  // "Other": the full number, starting with its country code (never 0).
  if (code === OTHER_COUNTRY_CODE && !/^[1-9]/.test(value)) return false;
  // Qatar stays exactly 8; the 9-digit countries also accept 8 so records saved
  // by the older 8-digit-only form can still be edited.
  const national = nationalDigits(value, code);
  return national.length >= minLocalLengthFor(code) && national.length <= localLengthFor(code);
}

/**
 * What was typed or pasted into a number box, read as prefix + local digits.
 *
 *   "+974 5512 3456" / "00974 5512 3456"  ->  +974  / 55123456
 *   "+971 50 123 4567"                     ->  +971  / 501234567
 *   "+44 7700 900123"                      ->  +44   / 7700900123
 *   "5512-3456" (no code)                  ->  the current prefix / 55123456
 *
 * Spaces, dashes and brackets are dropped. A number starting with "+" or
 * "00" picks its prefix; one too short to tell yet ("+9") keeps the current
 * prefix. The browser no longer cuts a paste at 8 characters before this
 * runs (dispatcher QA: "+974 5512 3456" used to leave "974551").
 */
export function parsePhoneEntry(raw, currentCode = DEFAULT_COUNTRY_CODE) {
  const current = normalizeCountryCode(currentCode);
  const text = String(raw ?? "");
  const compact = text.trim().replace(/[\s().-]/g, "");
  const international = compact.startsWith("+") || compact.startsWith("00");
  if (!international) {
    return { countryCode: current, local: toLocalDigits(text, current) };
  }
  let digits = compact.replace(/\D/g, "");
  if (compact.startsWith("00")) digits = digits.slice(2);
  const known = knownCodeOf(digits);
  if (known) {
    return { countryCode: known, local: toLocalDigits(digits.slice(known.length - 1), known) };
  }
  // No calling code is longer than 3 digits: with 4 or more and none matched,
  // the code is not a real one; keep the number whole.
  if (digits.length >= 4) {
    return { countryCode: OTHER_COUNTRY_CODE, local: toLocalDigits(digits, OTHER_COUNTRY_CODE) };
  }
  return { countryCode: current, local: toLocalDigits(digits, current) };
}
