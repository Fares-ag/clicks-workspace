/**
 * Country dial codes (for the customer phone policy) and service-area presets
 * (for where customers can request SOS and services).
 *
 * One entry per dial code. Codes shared by several countries carry a combined
 * label ("+1" United States / Canada, "+7" Russia / Kazakhstan). ITU dial codes
 * are prefix-free, so "the number starts with this code" identifies the entry.
 */

/** [dial code, ISO 3166-1 alpha-2 of the main country, English name] */
const DIAL_CODE_ROWS = [
  ["+974", "QA", "Qatar"],
  ["+966", "SA", "Saudi Arabia"],
  ["+971", "AE", "United Arab Emirates"],
  ["+973", "BH", "Bahrain"],
  ["+965", "KW", "Kuwait"],
  ["+968", "OM", "Oman"],
  ["+1", "US", "United States / Canada"],
  ["+7", "RU", "Russia / Kazakhstan"],
  ["+20", "EG", "Egypt"],
  ["+27", "ZA", "South Africa"],
  ["+30", "GR", "Greece"],
  ["+31", "NL", "Netherlands"],
  ["+32", "BE", "Belgium"],
  ["+33", "FR", "France"],
  ["+34", "ES", "Spain"],
  ["+36", "HU", "Hungary"],
  ["+39", "IT", "Italy"],
  ["+40", "RO", "Romania"],
  ["+41", "CH", "Switzerland"],
  ["+43", "AT", "Austria"],
  ["+44", "GB", "United Kingdom"],
  ["+45", "DK", "Denmark"],
  ["+46", "SE", "Sweden"],
  ["+47", "NO", "Norway"],
  ["+48", "PL", "Poland"],
  ["+49", "DE", "Germany"],
  ["+51", "PE", "Peru"],
  ["+52", "MX", "Mexico"],
  ["+53", "CU", "Cuba"],
  ["+54", "AR", "Argentina"],
  ["+55", "BR", "Brazil"],
  ["+56", "CL", "Chile"],
  ["+57", "CO", "Colombia"],
  ["+58", "VE", "Venezuela"],
  ["+60", "MY", "Malaysia"],
  ["+61", "AU", "Australia"],
  ["+62", "ID", "Indonesia"],
  ["+63", "PH", "Philippines"],
  ["+64", "NZ", "New Zealand"],
  ["+65", "SG", "Singapore"],
  ["+66", "TH", "Thailand"],
  ["+81", "JP", "Japan"],
  ["+82", "KR", "South Korea"],
  ["+84", "VN", "Vietnam"],
  ["+86", "CN", "China"],
  ["+90", "TR", "Turkey"],
  ["+91", "IN", "India"],
  ["+92", "PK", "Pakistan"],
  ["+93", "AF", "Afghanistan"],
  ["+94", "LK", "Sri Lanka"],
  ["+95", "MM", "Myanmar"],
  ["+98", "IR", "Iran"],
  ["+211", "SS", "South Sudan"],
  ["+212", "MA", "Morocco"],
  ["+213", "DZ", "Algeria"],
  ["+216", "TN", "Tunisia"],
  ["+218", "LY", "Libya"],
  ["+220", "GM", "Gambia"],
  ["+221", "SN", "Senegal"],
  ["+222", "MR", "Mauritania"],
  ["+223", "ML", "Mali"],
  ["+224", "GN", "Guinea"],
  ["+225", "CI", "Cote d'Ivoire"],
  ["+226", "BF", "Burkina Faso"],
  ["+227", "NE", "Niger"],
  ["+228", "TG", "Togo"],
  ["+229", "BJ", "Benin"],
  ["+230", "MU", "Mauritius"],
  ["+231", "LR", "Liberia"],
  ["+232", "SL", "Sierra Leone"],
  ["+233", "GH", "Ghana"],
  ["+234", "NG", "Nigeria"],
  ["+235", "TD", "Chad"],
  ["+236", "CF", "Central African Republic"],
  ["+237", "CM", "Cameroon"],
  ["+238", "CV", "Cape Verde"],
  ["+239", "ST", "Sao Tome and Principe"],
  ["+240", "GQ", "Equatorial Guinea"],
  ["+241", "GA", "Gabon"],
  ["+242", "CG", "Congo (Republic)"],
  ["+243", "CD", "Congo (DRC)"],
  ["+244", "AO", "Angola"],
  ["+245", "GW", "Guinea-Bissau"],
  ["+248", "SC", "Seychelles"],
  ["+249", "SD", "Sudan"],
  ["+250", "RW", "Rwanda"],
  ["+251", "ET", "Ethiopia"],
  ["+252", "SO", "Somalia"],
  ["+253", "DJ", "Djibouti"],
  ["+254", "KE", "Kenya"],
  ["+255", "TZ", "Tanzania"],
  ["+256", "UG", "Uganda"],
  ["+257", "BI", "Burundi"],
  ["+258", "MZ", "Mozambique"],
  ["+260", "ZM", "Zambia"],
  ["+261", "MG", "Madagascar"],
  ["+262", "RE", "Reunion / Mayotte"],
  ["+263", "ZW", "Zimbabwe"],
  ["+264", "NA", "Namibia"],
  ["+265", "MW", "Malawi"],
  ["+266", "LS", "Lesotho"],
  ["+267", "BW", "Botswana"],
  ["+268", "SZ", "Eswatini"],
  ["+269", "KM", "Comoros"],
  ["+291", "ER", "Eritrea"],
  ["+297", "AW", "Aruba"],
  ["+298", "FO", "Faroe Islands"],
  ["+299", "GL", "Greenland"],
  ["+350", "GI", "Gibraltar"],
  ["+351", "PT", "Portugal"],
  ["+352", "LU", "Luxembourg"],
  ["+353", "IE", "Ireland"],
  ["+354", "IS", "Iceland"],
  ["+355", "AL", "Albania"],
  ["+356", "MT", "Malta"],
  ["+357", "CY", "Cyprus"],
  ["+358", "FI", "Finland"],
  ["+359", "BG", "Bulgaria"],
  ["+370", "LT", "Lithuania"],
  ["+371", "LV", "Latvia"],
  ["+372", "EE", "Estonia"],
  ["+373", "MD", "Moldova"],
  ["+374", "AM", "Armenia"],
  ["+375", "BY", "Belarus"],
  ["+376", "AD", "Andorra"],
  ["+377", "MC", "Monaco"],
  ["+378", "SM", "San Marino"],
  ["+380", "UA", "Ukraine"],
  ["+381", "RS", "Serbia"],
  ["+382", "ME", "Montenegro"],
  ["+383", "XK", "Kosovo"],
  ["+385", "HR", "Croatia"],
  ["+386", "SI", "Slovenia"],
  ["+387", "BA", "Bosnia and Herzegovina"],
  ["+389", "MK", "North Macedonia"],
  ["+420", "CZ", "Czechia"],
  ["+421", "SK", "Slovakia"],
  ["+423", "LI", "Liechtenstein"],
  ["+501", "BZ", "Belize"],
  ["+502", "GT", "Guatemala"],
  ["+503", "SV", "El Salvador"],
  ["+504", "HN", "Honduras"],
  ["+505", "NI", "Nicaragua"],
  ["+506", "CR", "Costa Rica"],
  ["+507", "PA", "Panama"],
  ["+509", "HT", "Haiti"],
  ["+591", "BO", "Bolivia"],
  ["+592", "GY", "Guyana"],
  ["+593", "EC", "Ecuador"],
  ["+595", "PY", "Paraguay"],
  ["+597", "SR", "Suriname"],
  ["+598", "UY", "Uruguay"],
  ["+670", "TL", "Timor-Leste"],
  ["+673", "BN", "Brunei"],
  ["+675", "PG", "Papua New Guinea"],
  ["+676", "TO", "Tonga"],
  ["+677", "SB", "Solomon Islands"],
  ["+678", "VU", "Vanuatu"],
  ["+679", "FJ", "Fiji"],
  ["+685", "WS", "Samoa"],
  ["+852", "HK", "Hong Kong"],
  ["+853", "MO", "Macau"],
  ["+855", "KH", "Cambodia"],
  ["+856", "LA", "Laos"],
  ["+880", "BD", "Bangladesh"],
  ["+886", "TW", "Taiwan"],
  ["+960", "MV", "Maldives"],
  ["+961", "LB", "Lebanon"],
  ["+962", "JO", "Jordan"],
  ["+963", "SY", "Syria"],
  ["+964", "IQ", "Iraq"],
  ["+967", "YE", "Yemen"],
  ["+970", "PS", "Palestine"],
  ["+972", "IL", "Israel"],
  ["+975", "BT", "Bhutan"],
  ["+976", "MN", "Mongolia"],
  ["+977", "NP", "Nepal"],
  ["+992", "TJ", "Tajikistan"],
  ["+993", "TM", "Turkmenistan"],
  ["+994", "AZ", "Azerbaijan"],
  ["+995", "GE", "Georgia"],
  ["+996", "KG", "Kyrgyzstan"],
  ["+998", "UZ", "Uzbekistan"],
];

const DIAL_CODES = DIAL_CODE_ROWS.map(([dial_code, iso, name]) => ({ dial_code, iso, name }));
const DIAL_CODE_INDEX = new Map(DIAL_CODES.map((c) => [c.dial_code, c]));

/** The catalog entry a full E.164 number belongs to, or null. */
function countryForPhone(e164) {
  const value = String(e164 || "");
  if (!value.startsWith("+")) return null;
  // Dial codes are 1-3 digits; the longest match wins.
  for (let len = 4; len >= 2; len -= 1) {
    const hit = DIAL_CODE_INDEX.get(value.slice(0, len));
    if (hit) return hit;
  }
  return null;
}

function isKnownDialCode(code) {
  return DIAL_CODE_INDEX.has(String(code || ""));
}

/**
 * Rectangles a dispatcher can start from. They are approximate on purpose
 * (a country's bounding box, not its border) and can be edited in the admin.
 * Qatar is today's coverage, unchanged.
 */
const SERVICE_AREA_PRESETS = [
  { id: "qa", name: "Qatar", country: "QA", bounds: { minLat: 24.4, maxLat: 26.4, minLng: 50.6, maxLng: 51.75 } },
  { id: "sa", name: "Saudi Arabia", country: "SA", bounds: { minLat: 16.3, maxLat: 32.2, minLng: 34.5, maxLng: 55.7 } },
  { id: "ae", name: "United Arab Emirates", country: "AE", bounds: { minLat: 22.6, maxLat: 26.1, minLng: 51.5, maxLng: 56.4 } },
  { id: "bh", name: "Bahrain", country: "BH", bounds: { minLat: 25.5, maxLat: 26.4, minLng: 50.3, maxLng: 50.9 } },
  { id: "kw", name: "Kuwait", country: "KW", bounds: { minLat: 28.5, maxLat: 30.1, minLng: 46.5, maxLng: 48.5 } },
  { id: "om", name: "Oman", country: "OM", bounds: { minLat: 16.6, maxLat: 26.5, minLng: 51.9, maxLng: 59.9 } },
];

/**
 * Where a job may be placed when the office (or a technician) of a country
 * makes it: the country's bounding box, not its border, and not its zones.
 * Zones limit what customers can ask for themselves; dispatch can send a
 * technician anywhere in the country, as Qatar's office always could (owner,
 * 18 Dec 2026). A new market needs its box here, or its office jobs are held
 * to its zones and the App Settings areas.
 */
const COUNTRY_BOXES = Object.freeze({
  QA: { minLat: 24.0, maxLat: 26.5, minLng: 50.0, maxLng: 52.5 },
  EG: { minLat: 21.9, maxLat: 31.8, minLng: 24.6, maxLng: 37.0 },
  AE: { minLat: 22.6, maxLat: 26.1, minLng: 51.5, maxLng: 56.4 },
});

module.exports = {
  DIAL_CODES,
  countryForPhone,
  isKnownDialCode,
  SERVICE_AREA_PRESETS,
  COUNTRY_BOXES,
};
