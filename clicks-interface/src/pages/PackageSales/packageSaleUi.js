import { currentMarket } from "../../utils/market";

/** How the customer paid the technician (no payment link since 7 Dec 2026). */
export const SALE_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card machine" },
  { value: "fawran", label: "Fawran" },
];
export const METHOD_KEYS = SALE_METHODS.map((item) => item.value);

/** Where a sale stands. `tone` picks the pill's colour. */
export const SALE_STATUSES = [
  { value: "waiting_finance", label: "Waiting for finance", tone: "amber" },
  { value: "paid", label: "Paid", tone: "green" },
  { value: "not_received", label: "Fawran not received", tone: "red" },
  { value: "refunding", label: "To refund", tone: "red" },
  { value: "not_paid", label: "Cancelled before payment", tone: "grey" },
  { value: "cancelled", label: "Cancelled after payment", tone: "grey" },
];
export const STATUS_KEYS = SALE_STATUSES.map((item) => item.value);

export const STALE_SALE_MESSAGE = "Someone else already dealt with this sale. The list has been refreshed.";

function timeZone() {
  return currentMarket()?.timezone || "Asia/Qatar";
}

export function money(value, currency) {
  const num = Number(value);
  if (value === null || value === undefined || !Number.isFinite(num)) return "—";
  return `${currency || currentMarket()?.currency || "QAR"} ${num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function methodLabel(sale) {
  return SALE_METHODS.find((item) => item.value === sale?.method)?.label || sale?.method_label || "—";
}

export function statusInfo(sale) {
  if (sale?.status === "not_paid" && sale.ended_reason === "technician") {
    return { label: "Cancelled by technician", tone: "grey" };
  }
  return SALE_STATUSES.find((item) => item.value === sale?.status) || { label: sale?.status || "—", tone: "grey" };
}

/** The card machine's receipt number or the Fawran reference, with its name. */
export function referenceLine(sale) {
  if (!sale?.reference) return "";
  return sale.method === "card" ? `Receipt ${sale.reference}` : `Ref ${sale.reference}`;
}

/** "1 month", "3 months", "1 year". */
export function durationLabel(months) {
  const n = Math.max(Math.trunc(Number(months) || 1), 1);
  if (n === 12) return "1 year";
  return n === 1 ? "1 month" : `${n} months`;
}

/** "Nissan Patrol · 778812". */
export function carLine(sale) {
  return [sale?.vehicle?.label, sale?.vehicle?.plate].filter(Boolean).join(" · ");
}

export function firstName(name, fallback) {
  return String(name || "").trim().split(/\s+/)[0] || fallback;
}

/** This month in the market's calendar: "2026-12". */
export function currentMonth() {
  return new Date().toLocaleDateString("en-CA", { timeZone: timeZone(), year: "numeric", month: "2-digit" }).slice(0, 7);
}

/** "2026-12" → "December 2026"; with `short`, "December". */
export function monthLabel(month, { short = false } = {}) {
  const at = new Date(`${month || ""}-01T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return "this month";
  return at.toLocaleDateString("en-GB", { month: "long", ...(short ? {} : { year: "numeric" }), timeZone: "UTC" });
}

/** "7 Dec 2026" and "10:40 AM" on the market's clock. */
export function soldAt(iso) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return { date: "—", time: "" };
  return {
    date: at.toLocaleDateString("en-GB", { timeZone: timeZone(), day: "numeric", month: "short", year: "numeric" }),
    time: at.toLocaleTimeString("en-US", { timeZone: timeZone(), hour: "numeric", minute: "2-digit" }),
  };
}

/** "just now", "12 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso, now = Date.now()) {
  if (!iso) return "";
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return "";
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
