// How times, lengths of time and money are written on the portal.
import { locale as LOCALE } from "./i18n.js";
let zone = "Asia/Qatar";
let currency = "QAR";
export function setMarket(timezone, currencyCode) {
  if (timezone) zone = timezone;
  if (currencyCode) currency = currencyCode;
}
/** The time zone of the insurer signed in: says which country a map opens on. */
export const marketZone = () => zone;

const fmt = (options) => new Intl.DateTimeFormat(LOCALE, { timeZone: zone, ...options });

export const clock = (d) => (d ? fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(d)) : "");
export const dayShort = (d) => (d ? fmt({ day: "numeric", month: "short" }).format(new Date(d)) : "");
export const dayLong = (d) => (d ? fmt({ day: "numeric", month: "short", year: "numeric" }).format(new Date(d)) : "");
/** "2026-12-14" for the day `d` falls on in the insurer's market. */
export const dayKey = (d = new Date()) => {
  // Always Western digits: this key goes to the server and is compared, never shown.
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(d));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
};
/** "14:05" today, "12 Dec, 14:05" on another day. */
export const when = (d) => {
  if (!d) return "";
  return dayKey(d) === dayKey() ? clock(d) : `${dayShort(d)}, ${clock(d)}`;
};
/** A cover date is a calendar day, kept at midnight UTC: read it as written. */
export const coverDay = (d) =>
  d ? new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(d)) : "";
export const coverDayKey = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
export const monthName = (key) => {
  const [y, m] = String(key).split("-").map(Number);
  return new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 1)));
};

/** 95 -> "1 h 35 min" */
export const minutes = (m) => {
  if (m == null || !Number.isFinite(Number(m))) return "—";
  const n = Math.round(Number(m));
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  return n % 60 ? `${h} h ${n % 60} min` : `${h} h`;
};

/** "3 min ago" */
export const ago = (d, now = Date.now()) => {
  if (!d) return "";
  const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
  if (s < 10) return "a few seconds ago";
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return minutes(m) + " ago";
};

export const money = (n) =>
  `${currency} ${new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n) || 0)}`;
export const count = (n) => new Intl.NumberFormat(LOCALE).format(Number(n) || 0);

/** The short name an insurer's staff use for a job type. */
const SERVICE = {
  "Battery Replacement": "Battery",
  "Flat Tire": "Flat tyre",
  "Tire Change": "Tyre change",
  Towing: "Tow",
  "Lock Out": "Lock out",
  "Fuel Delivery": "Fuel",
  "No Start": "Won't start",
  "Jump Start": "Jump start",
};
export const service = (jobType) => SERVICE[jobType] || jobType || "";

/** A phone number with spaces, as people read one out: +974 5000 0142. */
export const phone = (value) => {
  const raw = String(value || "").trim();
  const digits = raw.replace(/[^\d+]/g, "");
  const qatar = digits.match(/^\+974(\d{4})(\d{4})$/);
  if (qatar) return `+974 ${qatar[1]} ${qatar[2]}`;
  const other = digits.match(/^(\+\d{1,3})(\d{6,12})$/);
  if (other && !/\s/.test(raw)) return `${other[1]} ${other[2].replace(/(\d{3,4})(?=(\d{4})+$)/g, "$1 ")}`;
  return raw;
};

export const initials = (name) =>
  String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";

/** Which colour a case's status is shown in. */
export const pillOf = (status) =>
  ({
    received: "wait",
    assigned: "acc",
    accepted: "acc",
    on_the_way: "way",
    on_site: "site",
    on_hold: "wait",
    completed: "done",
    cancelled: "no",
    declined: "no",
  })[status] || "acc";

/** One line under a case in a list: what is happening now. */
export const caseLine = (c, now = Date.now()) => {
  switch (c.status) {
    case "received":
      return `Sent to Sanad ${ago(c.requested_at, now)}`;
    case "assigned":
      return `Assigned ${ago(c.assigned_at || c.requested_at, now)}`;
    case "accepted":
      return `Accepted ${ago(c.accepted_at, now)}`;
    case "on_the_way":
      return c.eta_minutes != null ? `Arrives in about ${minutes(c.eta_minutes)}` : `Set off ${clock(c.en_route_at)}`;
    case "on_site":
      return c.arrived_at
        ? `Arrived ${clock(c.arrived_at)}${c.arrival_minutes != null ? `, ${minutes(c.arrival_minutes)} after the call` : ""}`
        : "With the driver now";
    case "on_hold":
      return "Waiting, the technician will return";
    case "completed":
      return `Completed ${when(c.completed_at)}`;
    case "cancelled":
      return `Cancelled ${when(c.cancelled_at)}`;
    case "declined":
      return c.declined_reason ? `Not taken up: ${c.declined_reason}` : "Not taken up by Sanad";
    default:
      return "";
  }
};
