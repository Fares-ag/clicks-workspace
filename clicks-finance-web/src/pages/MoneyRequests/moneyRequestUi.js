import { formatMoney } from "../Jobs/jobFilters";
import { cur, tz } from "../../utils/market";

// Technicians buy only two things with this money (owner, 1 Dec): parts and
// batteries. "Battery refill" was "Battery stock" until 9 Dec 2026.
export const PURPOSE_LABELS = {
  job_part: "Parts",
  battery_stock: "Battery refill",
};

/** Longest batch number the server keeps. */
export const BATCH_NUMBER_MAX = 40;

/**
 * How finance sent the money (owner, 5 Dec 2026: "add the transfer method").
 * Fawran first: it is the usual way, and what every older request used.
 */
export const TRANSFER_METHODS = [
  { value: "fawran", label: "Fawran" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
];
export const DEFAULT_TRANSFER_METHOD = "fawran";
const TRANSFER_METHOD_LABELS = Object.fromEntries(TRANSFER_METHODS.map((m) => [m.value, m.label]));

/** "Fawran", "Bank transfer", "Cash"; "" for a request not sent yet. */
export function transferMethodLabel(request) {
  if (request?.transfer_method_label) return request.transfer_method_label;
  if (request?.transfer_method) return TRANSFER_METHOD_LABELS[request.transfer_method] || "";
  return request?.status === "sent" ? TRANSFER_METHOD_LABELS[DEFAULT_TRANSFER_METHOD] : "";
}

/** Purposes whose money, with a job given, also becomes a cost on that job. */
export const JOB_COST_PURPOSES = ["job_part"];

/** The label of a purpose; an unknown one (an old row) reads "Purchase". */
export function purposeLabel(request) {
  return PURPOSE_LABELS[request?.purpose] || "Purchase";
}

/** How the job is joined to the purpose: "Parts for job SAN-4821". Empty without a job. */
export function jobJoiner(request) {
  if (!request?.job) return "";
  return request.purpose === "job_part" ? " for job " : " · job ";
}

/** "Parts for job SAN-4821", "Battery refill · job 4821", "Parts". */
export function purposeWithJob(request) {
  if (request?.job?.reference) {
    return `${purposeLabel(request)}${jobJoiner(request)}${request.job.reference}`;
  }
  return purposeLabel(request);
}

/**
 * The settlement line that matches "Fawran sent by company" when a request is
 * marked sent. Same labels as the settlement page's entry types.
 */
export function spendLineLabel(purpose) {
  if (purpose === "battery_stock") return "Battery restock — Fawran";
  return "Work expense — Fawran";
}

/** "QAR 350.00", in the currency the request carries. */
export function money(value, currency) {
  return `${currency || cur()} ${formatMoney(value)}`;
}

export function requestLabel(request) {
  if (request?.label) return request.label;
  return request?.number ? `MR-${request.number}` : "Request";
}

function dayKey(date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Today in the market's calendar, YYYY-MM-DD. */
export function todayKey() {
  return dayKey(new Date());
}

/**
 * When a request was asked, on the market's clock: always the date (owner,
 * 5 Dec 2026: "show the date of request"), then the time.
 * { date: "5 Dec 2026", time: "10:40 AM" }; dashes when unknown.
 */
export function askedAt(iso) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return { date: "—", time: "" };
  return {
    date: at.toLocaleDateString(undefined, { timeZone: tz(), day: "numeric", month: "short", year: "numeric" }),
    time: at.toLocaleTimeString(undefined, { timeZone: tz(), hour: "numeric", minute: "2-digit" }),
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

/** A Qatar (market) calendar day "2026-12-01" shown as "1 Dec 2026". */
export function formatDay(day) {
  if (!day) return "";
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return day;
  return at.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export const STALE_MESSAGE = "Someone else changed this request. The list has been refreshed.";

/** The message to show for a failed action. `stale` is true for a 409. */
export function actionError(err) {
  if (err?.status === 409) return { stale: true, message: STALE_MESSAGE };
  const data = err?.data || {};
  return {
    stale: false,
    message: data.message || data.error || "Could not save. Check your connection and try again.",
  };
}
