// The jobs list keeps every filter in the address bar, so a refresh, the back
// button or a shared link all show the same list. The job page reads the same
// filters to step to the previous / next job in that list.

export const PAYMENT_METHODS = [
  { value: "card", label: "Card" },
  { value: "wallet", label: "Wallet" },
  { value: "cash", label: "Cash" },
  { value: "fawran", label: "Fawran" },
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
};

export const STATUS_TABS = [
  { key: "all", label: "All completed" },
  { key: "pending", label: "Not audited" },
  { key: "audited", label: "Audited" },
  { key: "attention", label: "Needs attention" },
];

const FILTER_KEYS = ["q", "from", "to", "method", "vendor", "tech"];

/** Filters as the jobs API wants them, from the list page's address bar. */
export function apiFiltersFromParams(searchParams) {
  const status = searchParams.get("status") || "all";
  const out = {};
  if (status === "pending" || status === "audited") out.finance_status = status;
  if (status === "attention") out.attention = "true";
  const q = (searchParams.get("q") || "").trim();
  if (q) out.search = q;
  const pairs = [
    ["from", "from"],
    ["to", "to"],
    ["method", "payment_method"],
    ["vendor", "vendor_id"],
    ["tech", "technician_id"],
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

// Qatar is UTC+3 with no DST — toISOString() on a local Date would report the
// previous day for anyone west of Doha, so shift explicitly before reading the
// calendar fields.
function qatarDate(offsetDays = 0) {
  const now = new Date();
  const qatar = new Date(now.getTime() + (now.getTimezoneOffset() + 180) * 60000);
  qatar.setDate(qatar.getDate() + offsetDays);
  return qatar;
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
