import { formatMoney } from "../Jobs/jobFilters";
import { cur, tz } from "../../utils/market";

export const KIND_LABELS = {
  job: "Job",
  refund: "Refund",
  package: "Package",
  inspection_fee: "Inspection fee",
};

export function money(value, currency) {
  if (value == null) return "—";
  return `${currency || cur()} ${formatMoney(value)}`;
}

/** "2 Dec 2026", in the market's own day. */
export function day(raw) {
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz(),
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

/** "2 Dec, 14:05" */
export function dayTime(raw) {
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz(),
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** What Repzo holds for this item: "INV-13", "CN-000003 for INV-14". */
export function repzoDocument(item) {
  if (item.credit_note_number) {
    return item.invoice_number
      ? `${item.credit_note_number} for ${item.invoice_number}`
      : item.credit_note_number;
  }
  return item.invoice_number || "";
}

/** One short line saying where an item stands. */
export function standing(item) {
  if (item.status === "sent") {
    if (item.changed_after_sent) return { tone: "warn", text: "Changed after sending" };
    if (item.payment_open) return { tone: "warn", text: "In Repzo, payment open" };
    return { tone: "ok", text: "In Repzo" };
  }
  if (item.status === "failed") return { tone: "bad", text: "Failed" };
  if (item.status === "waiting") return { tone: "grey", text: "Waiting" };
  if (item.status === "skipped") {
    return { tone: "grey", text: item.handled_by ? "Handled by hand" : "Nothing to send" };
  }
  return { tone: "grey", text: "To send" };
}

export function errorText(err, fallback) {
  return err?.data?.message || fallback;
}
