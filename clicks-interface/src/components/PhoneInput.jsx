import {
  COUNTRY_CODES,
  DEFAULT_COUNTRY_CODE,
  OTHER_COUNTRY_CODE,
  normalizeCountryCode,
  parsePhoneEntry,
  toLocalDigits,
} from "../utils/phone";
import "./PhoneInput.css";

/**
 * The longest text the box takes, so a pasted number with its code and
 * spaces ("+974 5512 3456", "00 44 7700 900 123") arrives whole. The digits
 * kept are still cut to the prefix's local length.
 */
const MAX_TYPED_CHARS = 24;

/**
 * Country prefix + 8-digit local number (login-style Qatar UX).
 * `value` / `onChange` always use local digits only (no +974 in the text field).
 * With the "Other" prefix the box holds the full international number,
 * country code first (see utils/phone.js).
 */
export default function PhoneInput({
  value,
  onChange,
  countryCode = DEFAULT_COUNTRY_CODE,
  onCountryCodeChange,
  placeholder = "12345678",
  disabled = false,
  required = false,
  error = false,
  name = "phone",
  id,
}) {
  const current = normalizeCountryCode(countryCode);
  const local = toLocalDigits(value, current);
  const canSwitch = Boolean(onCountryCodeChange) && !disabled;
  // A prefix handed in that is not in the list still shows as itself.
  const options = COUNTRY_CODES.some((cc) => cc.value === current)
    ? COUNTRY_CODES
    : [...COUNTRY_CODES, { value: current, label: current }];

  const handleLocalChange = (e) => {
    const entry = parsePhoneEntry(e.target.value, current);
    if (entry.countryCode !== current) {
      if (canSwitch) {
        // A number with another code was pasted: switch the prefix, then
        // keep its local part (the prefix change re-reads the old digits).
        onCountryCodeChange(entry.countryCode);
        onChange?.(entry.local);
        return;
      }
      onChange?.(toLocalDigits(e.target.value, current));
      return;
    }
    onChange?.(entry.local);
  };

  return (
    <div className={`phone-input-wrapper${error ? " phone-input-error" : ""}`}>
      <select
        className="phone-input-prefix"
        value={current}
        onChange={(e) => onCountryCodeChange?.(e.target.value)}
        disabled={disabled || !onCountryCodeChange}
        aria-label="Country code"
      >
        {options.map((cc) => (
          <option key={cc.value} value={cc.value}>
            {cc.label}
          </option>
        ))}
      </select>
      <div className="phone-input-divider" />
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        name={name}
        className="phone-input-number"
        value={local}
        onChange={handleLocalChange}
        placeholder={current === OTHER_COUNTRY_CODE ? "Country code + number, e.g. 447700900123" : placeholder}
        disabled={disabled}
        required={required}
        maxLength={MAX_TYPED_CHARS}
        autoComplete="tel-national"
      />
    </div>
  );
}
