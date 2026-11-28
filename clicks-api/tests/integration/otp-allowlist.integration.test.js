/**
 * Unit-style coverage for GCC OTP allowlist parsing (no HTTP).
 */
const {
  GCC_OTP_COUNTRY_PREFIXES,
  GCC_OTP_ALLOWED_PREFIXES_ENV,
  parseOtpAllowedPrefixes,
  isOtpAllowedE164,
  otpCountryNotSupportedMessage,
} = require("../../clicks-shared/utils/otpAllowlist");
const { isOtpAllowedPhone, normalizePhoneE164 } = require("../../clicks-shared/utils/phone");

describe("OTP allowlist parsing", () => {
  test("default is Qatar only when env is unset", () => {
    expect(parseOtpAllowedPrefixes(undefined)).toEqual(["+974"]);
    expect(parseOtpAllowedPrefixes("")).toEqual(["+974"]);
  });

  test("GCC env string parses to six GCC prefixes", () => {
    expect(parseOtpAllowedPrefixes(GCC_OTP_ALLOWED_PREFIXES_ENV)).toEqual([
      ...GCC_OTP_COUNTRY_PREFIXES,
    ]);
  });

  test("accepts bare country codes and strips whitespace", () => {
    expect(parseOtpAllowedPrefixes(" 974 , +971 ")).toEqual(["+974", "+971"]);
  });

  test("rejection message reflects Qatar-only vs multi-country", () => {
    expect(otpCountryNotSupportedMessage(undefined)).toMatch(/Qatar/);
    expect(otpCountryNotSupportedMessage(GCC_OTP_ALLOWED_PREFIXES_ENV)).toMatch(/\+971/);
    expect(otpCountryNotSupportedMessage(GCC_OTP_ALLOWED_PREFIXES_ENV)).not.toMatch(/Qatar only/);
  });
});

describe("GCC vs non-GCC E.164", () => {
  const saved = process.env.OTP_ALLOWED_PREFIXES;

  afterEach(() => {
    if (saved === undefined) delete process.env.OTP_ALLOWED_PREFIXES;
    else process.env.OTP_ALLOWED_PREFIXES = saved;
  });

  test("Qatar-only env blocks GCC except +974", () => {
    delete process.env.OTP_ALLOWED_PREFIXES;
    expect(isOtpAllowedPhone("+97433333333")).toBe(true);
    expect(isOtpAllowedPhone("+971501234567")).toBe(false);
    expect(isOtpAllowedPhone("+447700900123")).toBe(false);
  });

  test("GCC env allows representative numbers per member state", () => {
    process.env.OTP_ALLOWED_PREFIXES = GCC_OTP_ALLOWED_PREFIXES_ENV;
    const samples = [
      "+97433333333",
      "+971501234567",
      "+966501234567",
      "+97339123456",
      "+96891234567",
      "+96550123456",
    ];
    for (const sample of samples) {
      const e164 = normalizePhoneE164(sample);
      expect(isOtpAllowedE164(e164, GCC_OTP_ALLOWED_PREFIXES_ENV)).toBe(true);
      expect(isOtpAllowedPhone(sample)).toBe(true);
    }
    expect(isOtpAllowedPhone("+447700900123")).toBe(false);
    expect(isOtpAllowedPhone("+12025550123")).toBe(false);
  });

  test("+974 prefix does not match +9744… (longest-prefix semantics)", () => {
    process.env.OTP_ALLOWED_PREFIXES = "+974";
    expect(isOtpAllowedPhone("+974412345678")).toBe(true);
    expect(isOtpAllowedPhone("+97400")).toBe(false);
  });
});