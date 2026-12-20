// Money, numbers, dates and times in the seller's language and market.
import { isArabic, locale, t } from "./i18n.js";

let currency = "QAR";
let timezone = "Asia/Qatar";

/** Set once the seller's market is known (auth.jsx). */
export function setMarket(country) {
  if (country?.currency) currency = country.currency;
  if (country?.timezone) timezone = country.timezone;
}

export const marketCurrency = () => currency;
export const marketTimezone = () => timezone;

const cache = new Map();
function fmt(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

/** 1,234.5 → "QAR 1,234.50" (English) or "١٬٢٣٤٫٥٠ ر.ق." (Arabic). */
export function money(value, { whole = false } = {}) {
  const n = Number(value) || 0;
  const digits = whole || Number.isInteger(n) ? 0 : 2;
  try {
    return fmt(`m${currency}${digits}`, () =>
      new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits })
    ).format(n);
  } catch {
    return `${currency} ${n.toFixed(digits)}`;
  }
}

/** A clock time written "16:00" in the page's digits ("١٦:٠٠" in Arabic). */
export function clock(hhmm) {
  const text = String(hhmm || "");
  return isArabic ? text.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]) : text;
}

export function number(value) {
  return fmt("n", () => new Intl.NumberFormat(locale)).format(Number(value) || 0);
}

export function percent(value) {
  return fmt("p", () => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })).format(Number(value) || 0) + (isArabic ? "٪" : "%");
}

const zoned = (opts) => fmt(`d${JSON.stringify(opts)}${timezone}`, () => new Intl.DateTimeFormat(locale, { timeZone: timezone, ...opts }));

/** "14:35" */
export function time(value) {
  if (!value) return "";
  return zoned({ hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}

/** "Sat 19 Dec" */
export function day(value) {
  if (!value) return "";
  return zoned({ weekday: "short", day: "numeric", month: "short" }).format(new Date(value));
}

/** "Sat 19 Dec, 14:35" */
export function when(value) {
  if (!value) return "";
  return zoned({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}

/** "December 2026" from "2026-12" */
export function monthName(ym) {
  const [y, m] = String(ym).split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15)));
}

/** A calendar day "2026-12-20" as "Sun 20 Dec", read as that day wherever the browser is. */
export function calendarDay(ymd, opts = { weekday: "short", day: "numeric", month: "short" }) {
  if (!ymd) return "";
  const [y, m, d] = String(ymd).split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/** "5 min", "2 h 10 min", in the seller's language. */
export function minutes(total) {
  const m = Math.max(0, Math.round(total));
  if (m < 60) return t("{n} min", { n: number(m) });
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? t("{h} h {m} min", { h: number(h), m: number(rest) }) : t("{h} h", { h: number(h) });
}

/** "Ready in 22 min" / "Late by 8 min" for an order still with the seller. */
export function readyClock(readyBy, now = Date.now()) {
  if (!readyBy) return { late: false, text: "" };
  const diff = (new Date(readyBy).getTime() - now) / 60000;
  if (diff >= 0) return { late: false, text: t("Ready by {time} · {left} left", { time: time(readyBy), left: minutes(diff) }) };
  return { late: true, text: t("Late by {late}", { late: minutes(-diff) }) };
}
