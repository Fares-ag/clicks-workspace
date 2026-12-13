/**
 * Countries as documents print them, and the nationality word HR files use.
 * [ISO 3166-1 numeric code, country in English, nationality, other spellings]
 *
 * The numeric code matters for the Qatar ID: its number is built as
 * century digit (2 = 19xx, 3 = 20xx) + two digits of the birth year +
 * three digits of the country's code + five digits of sequence. So the
 * number itself says the year of birth and the nationality, and a reading
 * can be checked against it.
 */
const LIST = [
  ["004", "Afghanistan", "Afghan"],
  ["012", "Algeria", "Algerian"],
  ["024", "Angola", "Angolan"],
  ["031", "Azerbaijan", "Azerbaijani"],
  ["032", "Argentina", "Argentine"],
  ["036", "Australia", "Australian"],
  ["048", "Bahrain", "Bahraini"],
  ["050", "Bangladesh", "Bangladeshi"],
  ["051", "Armenia", "Armenian"],
  ["056", "Belgium", "Belgian"],
  ["064", "Bhutan", "Bhutanese"],
  ["076", "Brazil", "Brazilian"],
  ["104", "Myanmar", "Burmese", ["Burma"]],
  ["108", "Burundi", "Burundian"],
  ["116", "Cambodia", "Cambodian"],
  ["120", "Cameroon", "Cameroonian"],
  ["124", "Canada", "Canadian"],
  ["144", "Sri Lanka", "Sri Lankan", ["Srilanka"]],
  ["148", "Chad", "Chadian"],
  ["152", "Chile", "Chilean"],
  ["156", "China", "Chinese"],
  ["170", "Colombia", "Colombian"],
  ["174", "Comoros", "Comorian"],
  ["192", "Cuba", "Cuban"],
  ["204", "Benin", "Beninese"],
  ["231", "Ethiopia", "Ethiopian"],
  ["232", "Eritrea", "Eritrean"],
  ["250", "France", "French"],
  ["262", "Djibouti", "Djiboutian"],
  ["268", "Georgia", "Georgian"],
  ["270", "Gambia", "Gambian"],
  ["275", "Palestine", "Palestinian"],
  ["276", "Germany", "German"],
  ["288", "Ghana", "Ghanaian"],
  ["300", "Greece", "Greek"],
  ["324", "Guinea", "Guinean"],
  ["356", "India", "Indian"],
  ["360", "Indonesia", "Indonesian"],
  ["364", "Iran", "Iranian"],
  ["368", "Iraq", "Iraqi"],
  ["372", "Ireland", "Irish"],
  ["380", "Italy", "Italian"],
  ["384", "Ivory Coast", "Ivorian", ["Cote d'Ivoire", "Cote dIvoire"]],
  ["392", "Japan", "Japanese"],
  ["398", "Kazakhstan", "Kazakh"],
  ["400", "Jordan", "Jordanian"],
  ["404", "Kenya", "Kenyan"],
  ["410", "South Korea", "South Korean", ["Korea", "Republic of Korea"]],
  ["414", "Kuwait", "Kuwaiti"],
  ["417", "Kyrgyzstan", "Kyrgyz"],
  ["418", "Laos", "Lao"],
  ["422", "Lebanon", "Lebanese"],
  ["430", "Liberia", "Liberian"],
  ["434", "Libya", "Libyan"],
  ["454", "Malawi", "Malawian"],
  ["458", "Malaysia", "Malaysian"],
  ["462", "Maldives", "Maldivian"],
  ["466", "Mali", "Malian"],
  ["478", "Mauritania", "Mauritanian"],
  ["484", "Mexico", "Mexican"],
  ["496", "Mongolia", "Mongolian"],
  ["504", "Morocco", "Moroccan"],
  ["512", "Oman", "Omani"],
  ["524", "Nepal", "Nepali", ["Nepalese"]],
  ["528", "Netherlands", "Dutch"],
  ["554", "New Zealand", "New Zealander"],
  ["562", "Niger", "Nigerien"],
  ["566", "Nigeria", "Nigerian"],
  ["586", "Pakistan", "Pakistani"],
  ["604", "Peru", "Peruvian"],
  ["608", "Philippines", "Filipino", ["Philippine", "Phillipines"]],
  ["616", "Poland", "Polish"],
  ["620", "Portugal", "Portuguese"],
  ["634", "Qatar", "Qatari"],
  ["642", "Romania", "Romanian"],
  ["643", "Russia", "Russian", ["Russian Federation"]],
  ["646", "Rwanda", "Rwandan"],
  ["682", "Saudi Arabia", "Saudi", ["Saudi", "KSA"]],
  ["686", "Senegal", "Senegalese"],
  ["694", "Sierra Leone", "Sierra Leonean"],
  ["702", "Singapore", "Singaporean"],
  ["704", "Vietnam", "Vietnamese", ["Viet Nam"]],
  ["706", "Somalia", "Somali"],
  ["710", "South Africa", "South African"],
  ["716", "Zimbabwe", "Zimbabwean"],
  ["724", "Spain", "Spanish"],
  ["728", "South Sudan", "South Sudanese"],
  ["729", "Sudan", "Sudanese"],
  ["736", "Sudan", "Sudanese"],
  ["752", "Sweden", "Swedish"],
  ["760", "Syria", "Syrian", ["Syrian Arab Republic"]],
  ["762", "Tajikistan", "Tajik"],
  ["764", "Thailand", "Thai"],
  ["768", "Togo", "Togolese"],
  ["784", "United Arab Emirates", "Emirati", ["UAE", "Emirates"]],
  ["788", "Tunisia", "Tunisian"],
  ["792", "Turkey", "Turkish", ["Turkiye"]],
  ["795", "Turkmenistan", "Turkmen"],
  ["800", "Uganda", "Ugandan"],
  ["804", "Ukraine", "Ukrainian"],
  ["818", "Egypt", "Egyptian"],
  ["826", "United Kingdom", "British", ["UK", "Britain", "Great Britain"]],
  ["834", "Tanzania", "Tanzanian"],
  ["840", "United States", "American", ["USA", "United States of America", "America"]],
  ["854", "Burkina Faso", "Burkinabe"],
  ["860", "Uzbekistan", "Uzbek"],
  ["862", "Venezuela", "Venezuelan"],
  ["887", "Yemen", "Yemeni"],
  ["894", "Zambia", "Zambian"],
];

// Three-letter codes, as the machine lines of a passport print them.
const ALPHA3 = {
  AFG: "004", DZA: "012", AGO: "024", AZE: "031", ARG: "032", AUS: "036", BHR: "048", BGD: "050", ARM: "051", BEL: "056",
  BTN: "064", BRA: "076", MMR: "104", BDI: "108", KHM: "116", CMR: "120", CAN: "124", LKA: "144", TCD: "148", CHL: "152",
  CHN: "156", COL: "170", COM: "174", CUB: "192", BEN: "204", ETH: "231", ERI: "232", FRA: "250", DJI: "262", GEO: "268",
  GMB: "270", PSE: "275", DEU: "276", D: "276", GHA: "288", GRC: "300", GIN: "324", IND: "356", IDN: "360", IRN: "364",
  IRQ: "368", IRL: "372", ITA: "380", CIV: "384", JPN: "392", KAZ: "398", JOR: "400", KEN: "404", KOR: "410", KWT: "414",
  KGZ: "417", LAO: "418", LBN: "422", LBR: "430", LBY: "434", MWI: "454", MYS: "458", MDV: "462", MLI: "466", MRT: "478",
  MEX: "484", MNG: "496", MAR: "504", OMN: "512", NPL: "524", NLD: "528", NZL: "554", NER: "562", NGA: "566", PAK: "586",
  PER: "604", PHL: "608", POL: "616", PRT: "620", QAT: "634", ROU: "642", RUS: "643", RWA: "646", SAU: "682", SEN: "686",
  SLE: "694", SGP: "702", VNM: "704", SOM: "706", ZAF: "710", ZWE: "716", ESP: "724", SSD: "728", SDN: "729", SWE: "752",
  SYR: "760", TJK: "762", THA: "764", TGO: "768", ARE: "784", TUN: "788", TUR: "792", TKM: "795", UGA: "800", UKR: "804",
  EGY: "818", GBR: "826", TZA: "834", USA: "840", BFA: "854", UZB: "860", VEN: "862", YEM: "887", ZMB: "894",
};

const key = (text) =>
  String(text || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "");

const byCode = new Map();
const byName = new Map();
for (const [code, country, nationality, more = []] of LIST) {
  const row = { code, country, nationality };
  if (!byCode.has(code)) byCode.set(code, row);
  for (const name of [country, nationality, ...more]) if (!byName.has(key(name))) byName.set(key(name), row);
}

// Countries and nationalities as documents print them in Arabic: [code, country, nationality (masculine)].
const ARABIC = [
  ["004", "أفغانستان", "أفغاني"], ["012", "الجزائر", "جزائري"], ["048", "البحرين", "بحريني"], ["050", "بنغلاديش", "بنغلاديشي"],
  ["050", "بنجلاديش", "بنجلاديشي"], ["144", "سريلانكا", "سريلانكي"], ["148", "تشاد", "تشادي"], ["156", "الصين", "صيني"],
  ["231", "إثيوبيا", "إثيوبي"], ["232", "إريتريا", "إريتري"], ["250", "فرنسا", "فرنسي"], ["275", "فلسطين", "فلسطيني"],
  ["276", "ألمانيا", "ألماني"], ["288", "غانا", "غاني"], ["356", "الهند", "هندي"], ["360", "إندونيسيا", "إندونيسي"],
  ["364", "إيران", "إيراني"], ["368", "العراق", "عراقي"], ["400", "الأردن", "أردني"], ["404", "كينيا", "كيني"],
  ["414", "الكويت", "كويتي"], ["422", "لبنان", "لبناني"], ["434", "ليبيا", "ليبي"], ["478", "موريتانيا", "موريتاني"],
  ["504", "المغرب", "مغربي"], ["512", "عمان", "عماني"], ["524", "نيبال", "نيبالي"], ["566", "نيجيريا", "نيجيري"],
  ["586", "باكستان", "باكستاني"], ["608", "الفلبين", "فلبيني"], ["634", "قطر", "قطري"], ["682", "السعودية", "سعودي"],
  ["706", "الصومال", "صومالي"], ["729", "السودان", "سوداني"], ["760", "سوريا", "سوري"], ["760", "سورية", "سوري"],
  ["764", "تايلاند", "تايلاندي"], ["784", "الإمارات", "إماراتي"], ["788", "تونس", "تونسي"], ["792", "تركيا", "تركي"],
  ["800", "أوغندا", "أوغندي"], ["818", "مصر", "مصري"], ["826", "بريطانيا", "بريطاني"], ["840", "أمريكا", "أمريكي"],
  ["887", "اليمن", "يمني"],
];
const arabicKey = (text) =>
  String(text || "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[آأإٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\u0621-\u064A]/g, "");
const byArabic = new Map();
for (const [code, country, nationality] of ARABIC) {
  // The feminine form (لبنانية) is printed as often as the masculine.
  for (const name of [country, nationality, `${nationality}ة`]) if (!byArabic.has(arabicKey(name))) byArabic.set(arabicKey(name), code);
}

/** The country a document names, by its English name, its nationality word or a usual other spelling. */
const fromName = (text) => byName.get(key(text)) || null;
/** The country a document names in Arabic, as a country or as a nationality. */
const fromArabic = (text) => byCode.get(byArabic.get(arabicKey(text))) || null;
/** The country of a three-digit numeric code, as inside a Qatar ID number. */
const fromCode = (code) => byCode.get(String(code)) || null;
/** The country of a passport's three-letter code. */
const fromAlpha3 = (code) => byCode.get(ALPHA3[String(code || "").toUpperCase()]) || null;

module.exports = { fromName, fromArabic, fromCode, fromAlpha3 };
