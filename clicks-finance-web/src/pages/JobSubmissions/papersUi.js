import { formatMoney } from "../Jobs/jobFilters";
import { cur, tz } from "../../utils/market";

// The words of the job submission pages, in one place.

export const PAPER_LABELS = {
  job_card: "Job card",
  invoice: "Customer invoice",
  card_slip: "Card slip",
  fawran_shot: "Fawran screenshot",
};
export const KIND_LABELS = {
  battery: "Battery",
  tyre: "Tyre",
  car_key: "Car key",
  spare_part: "Spare part",
  garage: "Garage work",
  fuel: "Fuel",
  other: "Something else",
  batteries: "Batteries",
  petrol: "Petrol",
};
export const RECEIPT_KINDS = ["battery", "tyre", "car_key", "spare_part", "garage", "fuel", "other"];
export const VAN_KINDS = ["batteries", "petrol", "other"];
export const PAID_WITH = {
  customer_cash: "Cash from customers",
  company: "Money from finance",
  own: "Their own money",
};
export const ORIGINS = { online: "Online job", office: "Office job", own: "Own job" };
export const SEND_BACK_REASONS = {
  not_clear: "Not clear",
  cut_off: "Part of the page is cut",
  wrong_paper: "Wrong paper",
  not_filled_in: "Something is not filled in",
};
export const RECEIPT_REASONS = {
  ...SEND_BACK_REASONS,
  wrong_total: "The total is not right",
  same_receipt: "This receipt was used before",
};
const REASON_SENTENCES = {
  not_clear: "It is not clear.",
  cut_off: "Part of the page is cut.",
  wrong_paper: "It is the wrong paper.",
  not_filled_in: "Something is not filled in.",
  same_receipt: "This receipt was used before.",
  wrong_total: "The total is not right.",
};
export const reasonSentence = (reason) => REASON_SENTENCES[reason] || "";
export const WITHOUT_REASONS = {
  lost: "Lost",
  damaged: "Damaged",
  customer_kept: "The customer kept it",
  never_filled_in: "It was never filled in",
  other: "Another reason",
};
export const SKIPPED_ANSWERS = {
  spoiled: "Spoiled, page kept",
  free_inspection: "Free inspection, not paid",
  cancelled: "Job cancelled",
  lost: "Lost page",
  other_job: "It belongs to another job",
};
export const PAYMENT_WORDS = {
  cash: "Cash",
  card: "Card",
  link: "Payment link",
  fawran: "Fawran",
  apple_pay: "Apple Pay",
  google_pay: "Google Pay",
};
export const PAY_METHODS = { fawran: "Fawran", bank_transfer: "Bank transfer", cash: "Cash" };

export const plain = (value) => formatMoney(value);
export const withCurrency = (value) => {
  const number = Number(value) || 0;
  return `${cur()} ${Number.isInteger(number) ? number.toLocaleString("en-US") : formatMoney(number)}`;
};

const THIS_YEAR = () => new Intl.DateTimeFormat("en", { timeZone: tz(), year: "numeric" }).format(new Date());
const yearOf = (at) => new Intl.DateTimeFormat("en", { timeZone: tz(), year: "numeric" }).format(at);

/** "24 Dec, 2:44 PM"; the year only when it is not this one. */
export function when(iso) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "—";
  const day = shortDay(iso);
  const time = at.toLocaleTimeString("en-US", { timeZone: tz(), hour: "numeric", minute: "2-digit" });
  return `${day}, ${time}`;
}
export function shortDay(iso) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "—";
  return at.toLocaleDateString("en-GB", {
    timeZone: tz(),
    day: "numeric",
    month: "short",
    ...(yearOf(at) === THIS_YEAR() ? {} : { year: "numeric" }),
  });
}
/** A calendar day "2026-12-24" as "24 Dec 2026". */
export function dayText(day) {
  const at = new Date(`${day || ""}T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return "—";
  return at.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}
export function monthText(month, { year = true } = {}) {
  const at = new Date(`${month || ""}-15T12:00:00Z`);
  if (Number.isNaN(at.getTime())) return "—";
  return at.toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", ...(year ? { year: "numeric" } : {}) });
}
export function shiftMonth(month, by) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 15)).toISOString().slice(0, 7);
}
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const waitingText = (days) => (days < 1 ? "Waiting since today" : `Waiting ${plural(days, "day")}`);
export const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "the technician";
const isToday = (iso) => iso && shortDay(iso) === shortDay(new Date().toISOString());

/** A typed amount as a number, or null. Zero is allowed when asked. */
export function amountFrom(text, { zero = false } = {}) {
  const value = Number(String(text ?? "").replace(/,/g, "").trim());
  if (String(text ?? "").trim() === "" || !Number.isFinite(value)) return null;
  if (zero ? value < 0 : value <= 0) return null;
  return Math.round(value * 100) / 100;
}

export const errorText = (err) =>
  err?.data?.message || "Could not save. Check your connection and try again.";

const DUE_WORDS = {
  job_card: "Job card",
  invoice: "Invoice",
  card_slip: "Card slip",
  receipt: "Receipt",
  receipt_again: "Receipt",
  question: "One answer",
};

/** How many papers are in, in words: "None yet", "Receipt left", "All 3 are in". */
export function papersText(row) {
  const { papers } = row;
  if (papers.status === "accepted" && row.accepted?.how === "without") {
    return `Without ${(row.accepted.missing || []).map((k) => (PAPER_LABELS[k] || "receipts").toLowerCase()).join(", ")}`;
  }
  const sentBack = Object.entries(papers.papers).find(([, p]) => p?.sent_back);
  if (sentBack) return `${PAPER_LABELS[sentBack[0]]}: ${SEND_BACK_REASONS[sentBack[1].sent_back.reason]?.toLowerCase() || "again"}`;
  if (papers.receipts.some((r) => r.sent_back)) return "Receipt again";
  const lost = Object.entries(papers.papers).find(([, p]) => p?.missing);
  const here = paperCount(papers);
  if (papers.status === "submitted" || papers.status === "accepted") {
    if (lost) return `${PAPER_LABELS[lost[0]]} lost`;
    if (papers.receipts.some((r) => r.no_receipt)) return "Receipt lost";
    if (!here) return "At the office";
    return here === 2 ? "Both are in" : `All ${here} are in`;
  }
  if (!here) return "None yet";
  const left = [...new Set(papers.still_due.map((k) => DUE_WORDS[k]))];
  return left.length ? `${left.join(" and ")} left` : "Ready, not sent";
}
export const paperCount = (papers) =>
  Object.values(papers.papers).filter((p) => p?.photo_id).length + papers.receipts.filter((r) => r.photo_id).length;

/** What the Submission column says: [tone, words]. Green ones carry a tick. */
export function submissionState(row) {
  const { papers } = row;
  if (papers.status === "accepted") {
    if (row.accepted?.how === "office") return ["ok", "Handed in at the office"];
    if (row.accepted?.how === "without") return ["amber", "Accepted without"];
    return ["ok", "Checked"];
  }
  if (papers.status === "submitted") return ["ok", isToday(papers.submitted_at) ? "Submitted today" : `Submitted ${shortDay(papers.submitted_at)}`];
  if (papers.status === "sent_back") return ["amber", "Sent back"];
  return [row.waiting_days >= 2 ? "red" : "amber", waitingText(row.waiting_days)];
}

/** Shrinks a scan so it can be kept: the long side at most 1800, JPEG. */
export async function shrinkPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const made = (quality) => new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  for (const quality of [0.8, 0.65, 0.5, 0.35]) {
    const blob = await made(quality);
    if (blob && blob.size <= 680 * 1024) return blob;
  }
  throw new Error("The photo is too large.");
}
