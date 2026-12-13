import { formatMoney } from "../Jobs/jobFilters";
import { tz } from "../../utils/market";

export const ADMIN_ONLY = "Only a finance admin can see payroll.";

/** "2026-12" → "December 2026". */
export function monthName(month) {
  const [year, mon] = String(month || "").split("-").map(Number);
  if (!year || !mon) return month || "—";
  return new Date(Date.UTC(year, mon - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "28 Dec", with the year when it is not this year. */
export function shortDay(value) {
  if (!value) return "—";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "—";
  const year = (date) => date.toLocaleDateString("en-GB", { year: "numeric", timeZone: tz() });
  return at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(year(at) === year(new Date()) ? {} : { year: "numeric" }),
    timeZone: tz(),
  });
}

/** "12 Dec 14:02". */
export function shortDayTime(value) {
  if (!value) return "—";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "—";
  const time = at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: tz(),
  });
  return `${shortDay(value)} ${time}`;
}

/** Where a month stands, in the words finance uses. */
export function runStatus(run) {
  if (run?.paid_at) return { tone: "paid", label: `Paid on ${shortDay(run.paid_at)}` };
  if (run?.status === "approved") return { tone: "approved", label: "Approved and locked" };
  return { tone: "review", label: "Waiting for your approval" };
}

/** "QAR 12,500.00", in the currency the month was worked out in. */
export function amount(run, value) {
  return `${run?.currency || ""} ${formatMoney(value)}`.trim();
}

/** A change against last month: "+1,200.00", "−300.00", "0.00". */
export function signedMoney(value) {
  const n = Number(value) || 0;
  if (n > 0) return `+${formatMoney(n)}`;
  if (n < 0) return `−${formatMoney(-n)}`;
  return formatMoney(0);
}

export const changeTone = (value) => (value > 0 ? "up" : value < 0 ? "down" : "same");

export const HISTORY_LABELS = {
  started: "Started",
  sent_to_finance: "Sent to finance",
  sent_back: "Sent back to HR",
  taken_back: "Taken back by HR",
  approved: "Approved and locked",
  paid: "Marked as paid",
};

/** The server's own words for a refusal; an operator gets the plain line. */
export function payrollError(error, fallback) {
  if (error?.status === 403) return ADMIN_ONLY;
  return error?.data?.message || fallback;
}
