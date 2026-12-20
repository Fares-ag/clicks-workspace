// Money, numbers and dates in the visitor's language and the shop's market.
import { isArabic, locale } from "./i18n.js";

let currency = "QAR";
let timezone = "Asia/Qatar";

/** Set once the market is known (the shop's /meta). */
export function setMarket(market) {
  if (market?.currency) currency = market.currency;
  if (market?.timezone) timezone = market.timezone;
}

export const marketCurrency = () => currency;

const cache = new Map();
function fmt(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

/** 1,234.5 → "QAR 1,234.50" (English) or "١٬٢٣٤٫٥٠ ر.ق." (Arabic). */
export function money(value) {
  const n = Number(value) || 0;
  const places = Number.isInteger(n) ? 0 : 2;
  try {
    return fmt(`m${currency}${places}`, () =>
      new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: places, maximumFractionDigits: places })
    ).format(n);
  } catch {
    return `${currency} ${n.toFixed(places)}`;
  }
}

export function number(value) {
  return fmt("n", () => new Intl.NumberFormat(locale)).format(Number(value) || 0);
}

/** A year, "2018", in the page's digits and never with a thousands mark. */
export const year = (y) => (y == null || y === "" ? "" : number(y).replace(/[,٬\s]/g, ""));

/** A clock time "16:00" in the page's digits. */
export function clock(hhmm) {
  const text = String(hhmm || "");
  return isArabic ? text.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]) : text;
}

/** Latin digits only, for numbers a person types into a form (Arabic keyboards type ٠-٩). */
export const latinDigits = (text) => String(text || "").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

const zoned = (opts) => fmt(`d${JSON.stringify(opts)}${timezone}`, () => new Intl.DateTimeFormat(locale, { timeZone: timezone, ...opts }));

/** "Sat 19 Dec, 14:35" */
export function when(value) {
  if (!value) return "";
  return zoned({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}

/** "19 Dec 2026" */
export function date(value) {
  if (!value) return "";
  return zoned({ day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

/** A calendar day "2026-12-20" as "Sun 20 Dec", read as that day wherever the browser is. */
export function calendarDay(ymd, opts = { weekday: "short", day: "numeric", month: "short" }) {
  if (!ymd) return "";
  const [y, m, d] = String(ymd).split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/** Today's date in the market, "2026-12-19". */
export function marketToday() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** A product name made into a readable address piece: "Varta 100Ah" → "varta-100ah". */
export function slug(text) {
  return (
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "part"
  );
}
