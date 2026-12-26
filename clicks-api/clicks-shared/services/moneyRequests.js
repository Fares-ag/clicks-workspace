/**
 * Technician money requests: what both APIs share. See
 * docs/specs/money-requests.md.
 *
 * Everything here runs inside the caller's market (the technician's for the
 * technician API, the finance user's for the finance portal), so the
 * market-scoped models only ever see that market's rows.
 */
const mongoose = require("mongoose");
const MoneyRequest = require("../models/MoneyRequest");
const TechnicianSettlement = require("../models/TechnicianSettlement");
const Job = require("../models/Job");
const { computeSettlementTotals, roundMoney } = require("../utils/technicianSettlement");
const { currentCurrency, currentTimezone } = require("../utils/countryContext");

// "Battery refill" was "Battery stock" until 9 Dec 2026 (owner's wording); the
// stored word is still battery_stock.
const PURPOSE_LABELS = {
  job_part: "Parts",
  battery_stock: "Battery refill",
};

/**
 * Every request names the job it is for (owner, 9 Dec 2026: "it should be
 * mandatory to add a job ID"). An app from before then has no job box for a
 * battery refill, so the server lets that one through without a job.
 */
const JOB_REQUIRED_FROM_APP_VERSION = "1.2.15";

/**
 * The rule above is switched off "just for now" (owner, 10 Dec 2026: "let the
 * technicians request money even without the job id"): jobs are not always
 * in the system when the money is needed. A Job ID that is typed is still
 * checked. MONEY_REQUEST_JOB_REQUIRED=true on the tech API brings the rule
 * back without a code change.
 */
function jobRequired() {
  return String(process.env.MONEY_REQUEST_JOB_REQUIRED || "").trim().toLowerCase() === "true";
}

/**
 * Every request names the vendor the money is spent at, picked from finance's
 * list (owner, 9 Dec 2026). An app from before then has no list: it types a
 * shop's name, or nothing, and the server lets that through.
 */
const VENDOR_REQUIRED_FROM_APP_VERSION = "1.2.16";

/**
 * Purposes whose money also goes on the named job's costs. A battery refill
 * names its job as a reference only: the battery's cost is already in the
 * settlement (battery cost), so adding it here would count it twice.
 */
const JOB_COST_PURPOSES = ["job_part"];

/**
 * How finance sent the money (owner, 5 Dec 2026). The settlement lines are
 * the same whichever way it went: money from the company and what it was
 * spent on cancel out, so the cash to collect does not change.
 */
const TRANSFER_METHOD_LABELS = {
  fawran: "Fawran",
  bank_transfer: "Bank transfer",
  cash: "Cash",
};
const DEFAULT_TRANSFER_METHOD = "fawran";

/** A sent request's method. One sent before methods existed was Fawran. */
function transferMethodOf(doc) {
  if (doc?.transfer_method) return doc.transfer_method;
  return doc?.status === "sent" ? DEFAULT_TRANSFER_METHOD : "";
}

/** "Fawran FWR123", "Bank transfer", or "" (no method, no reference). */
function transferText(doc) {
  const method = transferMethodOf(doc);
  const label = TRANSFER_METHOD_LABELS[method] || "";
  return [label, doc?.fawran_reference || ""].filter(Boolean).join(" ");
}

/**
 * The settlement line that books what the sent money was spent on. It is a
 * credit of the same amount as the "Fawran sent by company" line, so the two
 * cancel out and the cash to collect does not change.
 */
const SPENT_ENTRY_TYPE = {
  job_part: "work_expense_fawran",
  battery_stock: "battery_restock_fawran",
};

/** At most this many waiting requests per technician. */
const MAX_WAITING_PER_TECHNICIAN = 5;
const MAX_AMOUNT = 100000;

function requestLabel(number) {
  return number ? `MR-${number}` : "";
}

/** Today in the market's own time zone (Qatar outside any market), YYYY-MM-DD. */
function marketToday(at = new Date()) {
  const timeZone = currentTimezone("Asia/Qatar");
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(at);
  } catch {
    return new Date(at.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
}

// Production runs with autoIndex off. This collection is new and small, so
// its indexes (the unique number among them) are built on first use, the same
// way the settlements collection does it.
let indexesReady = null;
function ensureMoneyRequestIndexes() {
  if (!indexesReady) {
    indexesReady = MoneyRequest.createIndexes().catch((err) => {
      indexesReady = null;
      throw err;
    });
  }
  return indexesReady;
}

function money(value) {
  return value === null || value === undefined ? null : roundMoney(value);
}

/** The request as the technician's app sees it. */
function serializeForTechnician(doc) {
  return {
    id: String(doc._id),
    number: doc.number,
    label: requestLabel(doc.number),
    purpose: doc.purpose,
    purpose_label: PURPOSE_LABELS[doc.purpose] || doc.purpose,
    status: doc.status,
    currency: currentCurrency("QAR"),
    amount_requested: money(doc.amount_requested),
    amount_approved: money(doc.amount_approved),
    amount_sent: money(doc.amount_sent),
    // Taken off for batteries missing from the van, when finance said so.
    deduction: money(doc.deduction || 0),
    deduction_note: doc.deduction_note || "",
    job: doc.job_id ? { id: String(doc.job_id), reference: doc.job_reference || "" } : null,
    shop: doc.shop || "",
    // The vendor picked from finance's list, by the names it had then.
    vendor: doc.vendor_id
      ? { id: String(doc.vendor_id), name: doc.shop || "", name_ar: doc.vendor_name_ar || "" }
      : null,
    note: doc.note || "",
    has_photo: Boolean(doc.has_photo),
    finance_note: doc.finance_note || "",
    refused_reason: doc.refused_reason || "",
    fawran_reference: doc.fawran_reference || "",
    transfer_method: transferMethodOf(doc),
    transfer_method_label: TRANSFER_METHOD_LABELS[transferMethodOf(doc)] || "",
    sent_date: doc.sent_date || "",
    created_at: doc.createdAt || null,
    approved_at: doc.approved_at || null,
    sent_at: doc.sent_at || null,
    refused_at: doc.refused_at || null,
    cancelled_at: doc.cancelled_at || null,
  };
}

/** The two settlement lines a sent request puts in. */
function settlementEntriesFor(request) {
  const amount = roundMoney(request.amount_sent);
  const label = requestLabel(request.number);
  const what = PURPOSE_LABELS[request.purpose] || "Purchase";
  const forJob = request.job_reference ? ` for job ${request.job_reference}` : "";
  const transfer = transferText(request);
  const reference = transfer ? ` · ${transfer}` : "";
  const shop = request.shop ? ` · ${request.shop}` : "";
  return [
    {
      type: "fawran_from_company",
      amount,
      date: request.sent_date || "",
      note: `${label}: ${what}${forJob}${reference}`.slice(0, 500),
      money_request_id: request._id,
    },
    {
      type: SPENT_ENTRY_TYPE[request.purpose] || "work_expense_fawran",
      amount,
      date: request.sent_date || "",
      note: `${label}: ${what}${forJob}${shop}`.slice(0, 500),
      money_request_id: request._id,
    },
  ];
}

/**
 * Appends the lines of `requests` to a draft settlement. Guarded on the
 * draft's revision and bumped, so a finance user who has that settlement open
 * is told it changed instead of saving over the new lines. Returns the
 * updated settlement, or null when it was closed or kept changing.
 */
async function appendToDraft(settlementId, requests) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await TechnicianSettlement.findById(settlementId).lean();
    if (!current || current.status !== "draft") return null;
    const already = new Set(
      (current.entries || [])
        .map((entry) => (entry.money_request_id ? String(entry.money_request_id) : ""))
        .filter(Boolean)
    );
    const added = requests
      .filter((request) => !already.has(String(request._id)))
      .flatMap(settlementEntriesFor);
    if (!added.length) return current;
    const entries = [...(current.entries || []), ...added];
    const updated = await TechnicianSettlement.findOneAndUpdate(
      { _id: current._id, status: "draft", revision: current.revision },
      {
        $set: { entries, totals: computeSettlementTotals(current.jobs, entries) },
        $inc: { revision: 1 },
      },
      { new: true, lean: true }
    );
    if (updated) return updated;
  }
  return null;
}

/**
 * Puts a sent request's lines into the technician's open settlement: the
 * draft whose period holds the day it was sent, else their newest draft.
 * Without one, the request waits for the next settlement created.
 * Returns { id, number } of the settlement used, or null.
 */
async function addSentRequestToSettlement(request) {
  const drafts = await TechnicianSettlement.find({
    technician_id: request.technician_id,
    status: "draft",
  })
    .sort({ period_to: -1, number: -1 })
    .select("_id number period_from period_to")
    .lean();
  const day = request.sent_date || "";
  const ordered = [
    ...drafts.filter((draft) => day && draft.period_from <= day && day <= draft.period_to),
    ...drafts.filter((draft) => !(day && draft.period_from <= day && day <= draft.period_to)),
  ];
  for (const draft of ordered) {
    const updated = await appendToDraft(draft._id, [request]);
    if (!updated) continue;
    await MoneyRequest.updateOne({ _id: request._id }, { $set: { settlement_id: updated._id } });
    return { id: String(updated._id), number: updated.number };
  }
  return null;
}

/**
 * A settlement was just created: the technician's sent requests that are in
 * no settlement yet go into it. Returns the settlement as it is now.
 */
async function attachWaitingRequests(settlement) {
  const waiting = await MoneyRequest.find({
    technician_id: settlement.technician_id,
    status: "sent",
    settlement_id: null,
  })
    .sort({ sent_at: 1 })
    .lean();
  if (!waiting.length) return settlement;
  const updated = await appendToDraft(settlement._id, waiting);
  if (!updated) return settlement;
  await MoneyRequest.updateMany(
    { _id: { $in: waiting.map((request) => request._id) }, settlement_id: null },
    { $set: { settlement_id: updated._id } }
  );
  return updated;
}

/** A draft settlement was deleted: its requests go into the next one. */
async function releaseFromSettlement(settlementId) {
  await MoneyRequest.updateMany(
    { settlement_id: settlementId },
    { $set: { settlement_id: null } }
  );
}

/**
 * A purchase made for a job goes on that job's finance costs, so its gross
 * profit is right. A job finance has already audited is left as it is (its
 * figures are locked); finance adds the cost by re-auditing if they want it
 * there. Returns { added, note }; added is null when no job was named.
 */
async function addJobCost(request) {
  if (!JOB_COST_PURPOSES.includes(request.purpose) || !request.job_id) return { added: null, note: "" };
  const what = PURPOSE_LABELS[request.purpose] || "Purchase";
  const cost = {
    // A picked vendor is the row's own vendor; a typed shop goes in the words.
    label: `${what} (money request ${requestLabel(request.number)})${
      request.shop && !request.vendor_id ? `: ${request.shop}` : ""
    }`.slice(0, 200),
    // What the purchase cost: what was sent, and what was taken off it for
    // batteries missing from the van.
    amount: roundMoney(request.amount_sent + (request.deduction || 0)),
    vendor_id: request.vendor_id || null,
    receipt_ref: request.fawran_reference ? transferText(request) : "",
    discount: 0,
  };
  const result = await Job.updateOne(
    { _id: request.job_id, finance_status: { $ne: "audited" } },
    { $push: { finance_extra_costs: cost } }
  );
  if (result.modifiedCount) return { added: true, note: "" };
  const exists = await Job.exists({ _id: request.job_id });
  if (!exists) return { added: false, note: "The job no longer exists." };
  return {
    added: false,
    note: "The job was already audited, so its costs were not changed. Re-audit the job to add this purchase.",
  };
}

function isObjectId(value) {
  return mongoose.isValidObjectId(value) && String(new mongoose.Types.ObjectId(value)) === String(value);
}

module.exports = {
  PURPOSE_LABELS,
  JOB_COST_PURPOSES,
  JOB_REQUIRED_FROM_APP_VERSION,
  jobRequired,
  VENDOR_REQUIRED_FROM_APP_VERSION,
  TRANSFER_METHOD_LABELS,
  DEFAULT_TRANSFER_METHOD,
  transferMethodOf,
  SPENT_ENTRY_TYPE,
  MAX_WAITING_PER_TECHNICIAN,
  MAX_AMOUNT,
  requestLabel,
  marketToday,
  ensureMoneyRequestIndexes,
  serializeForTechnician,
  settlementEntriesFor,
  addSentRequestToSettlement,
  attachWaitingRequests,
  releaseFromSettlement,
  addJobCost,
  isObjectId,
};
