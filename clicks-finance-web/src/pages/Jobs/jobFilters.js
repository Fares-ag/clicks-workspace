import { tz } from "../../utils/market";
// The jobs list keeps every filter in the address bar, so a refresh, the back
// button or a shared link all show the same list. The job page reads the same
// filters to step to the previous / next job in that list.

export const PAYMENT_METHODS = [
  { value: "card", label: "Card" },
  { value: "wallet", label: "Wallet" },
  { value: "cash", label: "Cash" },
  { value: "fawran", label: "Fawran" },
  { value: "pay_later", label: "Pay Later" },
];

const EXTRA_METHOD_LABELS = { membership: "Membership", waived: "Waived" };

export const PAYMENT_METHOD_LABELS = PAYMENT_METHODS.reduce(
  (acc, item) => ({ ...acc, [item.value]: item.label }),
  { ...EXTRA_METHOD_LABELS }
);

export const PAYMENT_STATUS_LABELS = {
  unpaid: "Not paid",
  paid: "Paid",
  partially_refunded: "Partly refunded",
  refunded: "Refunded",
};

// What each warning from the server means, in the auditor's words.
export const ATTENTION_LABELS = {
  unpaid: {
    short: "Not paid",
    detail: "This job is completed but no payment has been recorded for it.",
  },
  no_payment_method: {
    short: "No payment method",
    detail: "Nobody recorded how the customer paid.",
  },
  amount_mismatch: {
    short: "Paid ≠ price",
    detail: "The amount recorded as paid is different from the job's price.",
  },
  duplicate_capture: {
    short: "Charged twice",
    detail: "The card provider reported more than one successful charge for this job.",
  },
  refunded: {
    short: "Refunded",
    detail: "Money was refunded on this job. The refund is taken off its revenue and gross profit.",
  },
  price_changed: {
    short: "Price changed after audit",
    detail:
      "The price was edited after this job was audited. The audited figures no longer match the job. Re-audit it to accept the new price.",
  },
  pay_later: {
    short: "Pay later",
    detail: "The customer has not paid yet. Collect later — this is not cash the technician is holding.",
  },
  missing_manual_invoice: {
    short: "No manual invoice",
    detail: "Finance flagged: the paper invoice or receipt for this job is missing.",
  },
  receipt_price_mismatch: {
    short: "Receipt ≠ system",
    detail: "Finance flagged: the paper receipt does not match what is in the system.",
  },
  missing_vendor_paper: {
    short: "No vendor paper",
    detail: "Finance flagged: vendor invoice or receipt for a cost on this job is missing.",
  },
  settlement_cash_mismatch: {
    short: "Cash mismatch",
    detail: "Finance flagged: cash or settlement paperwork does not match the job.",
  },
  other: {
    short: "Flagged issue",
    detail: "Finance flagged another issue on this job — open the job for details.",
  },
};

/** Issue types auditors can raise (value → label). */
export const FINANCE_ISSUE_OPTIONS = [
  { value: "missing_manual_invoice", label: "Missing manual invoice / receipt" },
  { value: "receipt_price_mismatch", label: "Receipt price ≠ system" },
  { value: "missing_vendor_paper", label: "Missing vendor paper" },
  { value: "settlement_cash_mismatch", label: "Settlement / cash mismatch" },
  { value: "other", label: "Other" },
];

export const STATUS_TABS = [
  { key: "all", label: "All completed" },
  { key: "pending", label: "Not audited" },
  { key: "audited", label: "Audited" },
  { key: "reaudited", label: "Re-audited" },
  { key: "attention", label: "Needs attention" },
];

const FILTER_KEYS = ["q", "from", "to", "method", "vendor", "tech", "source", "sub"];

/** Filters as the jobs API wants them, from the list page's address bar. */
export function apiFiltersFromParams(searchParams) {
  const status = searchParams.get("status") || "all";
  const out = {};
  if (status === "pending" || status === "audited") out.finance_status = status;
  if (status === "reaudited") out.reaudited = "true";
  if (status === "attention") out.attention = "true";
  const q = (searchParams.get("q") || "").trim();
  if (q) out.search = q;
  const pairs = [
    ["from", "from"],
    ["to", "to"],
    ["method", "payment_method"],
    ["vendor", "vendor_id"],
    ["tech", "technician_id"],
    ["source", "source_id"],
    ["sub", "sub_source"],
  ];
  for (const [param, apiKey] of pairs) {
    const value = searchParams.get(param);
    if (value) out[apiKey] = value;
  }
  return out;
}

export function hasBarFilters(searchParams) {
  return FILTER_KEYS.some((key) => key !== "q" && searchParams.get(key));
}

const LIST_KEY = "finance.jobs.list";

/** Remember the list the auditor came from, for previous / next on a job. */
export function rememberList(searchParams) {
  try {
    const copy = new URLSearchParams(searchParams);
    sessionStorage.setItem(LIST_KEY, copy.toString());
  } catch {
    // Private mode or storage disabled: previous / next then use the full list.
  }
}

export function rememberedListParams() {
  try {
    return new URLSearchParams(sessionStorage.getItem(LIST_KEY) || "");
  } catch {
    return new URLSearchParams();
  }
}

// The calendar day in the portal's own country (Qatar: UTC+3, no DST).
// toISOString() on a local Date would report the previous day for anyone west
// of it, so the day is read in the country's own time zone.
function qatarDate(offsetDays = 0) {
  const date = countryDay(new Date(), tz());
  date.setDate(date.getDate() + offsetDays);
  return date;
}

/** Midnight of the calendar day it is in `timeZone` at `now`, as a local Date. */
export function countryDay(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type) => Number(parts.find((part) => part.type === type).value);
  return new Date(get("year"), get("month") - 1, get("day"));
}

function isoDay(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function qatarToday() {
  return isoDay(qatarDate());
}

/** One-click date ranges, as Qatar calendar days. */
export function datePresets() {
  const today = qatarDate();
  const yesterday = qatarDate(-1);
  // Weeks run Sunday to Saturday here.
  const weekStart = qatarDate(-today.getDay());
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0);
  const lastMonthStart = new Date(lastMonthEnd.getFullYear(), lastMonthEnd.getMonth(), 1);
  return [
    { key: "today", label: "Today", from: isoDay(today), to: isoDay(today) },
    { key: "yesterday", label: "Yesterday", from: isoDay(yesterday), to: isoDay(yesterday) },
    { key: "week", label: "This week", from: isoDay(weekStart), to: isoDay(today) },
    { key: "month", label: "This month", from: isoDay(monthStart), to: isoDay(today) },
    { key: "last-month", label: "Last month", from: isoDay(lastMonthStart), to: isoDay(lastMonthEnd) },
  ];
}

export function formatMoney(value) {
  return (Number(value) || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
