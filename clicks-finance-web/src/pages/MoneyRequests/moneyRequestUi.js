import { formatMoney } from "../Jobs/jobFilters";
import { cur, tz } from "../../utils/market";

// Technicians buy only two things with this money (owner, 1 Dec): parts and
// battery stock.
export const PURPOSE_LABELS = {
  job_part: "Parts",
  battery_stock: "Battery stock",
};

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

/** "Parts for job SAN-4821", "Parts", "Battery stock". */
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

/** "10:40 AM" today, "1 Dec, 10:40 AM" before. In the market's clock. */
export function askedAt(iso) {
  if (!iso) return "—";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "—";
  const time = at.toLocaleTimeString(undefined, { timeZone: tz(), hour: "numeric", minute: "2-digit" });
  if (dayKey(at) === dayKey(new Date())) return time;
  const day = at.toLocaleDateString(undefined, { timeZone: tz(), day: "numeric", month: "short" });
  return `${day}, ${time}`;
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
