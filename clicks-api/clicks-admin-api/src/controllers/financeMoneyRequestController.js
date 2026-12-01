/**
 * Finance portal: technicians' money requests. Finance approves (or refuses)
 * what a technician asked for, sends the money by Fawran and marks it sent.
 * Sending books the money in the technician's settlement and, for a part, on
 * the job's costs. See docs/specs/money-requests.md.
 *
 * Every change is a guarded update on the status it starts from, so two
 * finance users pressing the same button cannot both succeed.
 */
const {
  MoneyRequest,
  Technician,
  FinanceUser,
  TechnicianSettlement,
  Notification,
} = require("../../../clicks-shared/models");
const {
  PURPOSE_LABELS,
  MAX_AMOUNT,
  requestLabel,
  marketToday,
  ensureMoneyRequestIndexes,
  serializeForTechnician,
  addSentRequestToSettlement,
  addJobPartCost,
} = require("../../../clicks-shared/services/moneyRequests");
const { roundMoney } = require("../../../clicks-shared/utils/technicianSettlement");
const { currentCountryCode, currentCurrency } = require("../../../clicks-shared/utils/countryContext");
const { str, objectId } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { postToTechApi } = require("../utils/techApiNotify");

const STATUSES = ["waiting", "approved", "sent", "refused", "cancelled"];
const MAX_LIMIT = 100;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function technicianName(tech) {
  return `${tech?.firstName || ""} ${tech?.lastName || ""}`.trim();
}

function parseAmount(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) return null;
  return roundMoney(value);
}

function formatAmount(value) {
  const currency = currentCurrency("QAR");
  const amount = Number(value) || 0;
  const text = Number.isInteger(amount) ? amount.toLocaleString("en-US") : amount.toFixed(2);
  return `${currency} ${text}`;
}

/** Requests as the finance portal shows them: the technician's view plus who acted. */
async function serializeForFinance(docs) {
  const technicianIds = [...new Set(docs.map((doc) => String(doc.technician_id)))];
  const userIds = [
    ...new Set(
      docs.flatMap((doc) => [doc.approved_by, doc.sent_by, doc.refused_by]).filter(Boolean).map(String)
    ),
  ];
  const settlementIds = [...new Set(docs.map((doc) => doc.settlement_id).filter(Boolean).map(String))];
  const [technicians, users, settlements] = await Promise.all([
    technicianIds.length
      ? Technician.find({ _id: { $in: technicianIds } }).select("firstName lastName phone").lean()
      : [],
    userIds.length ? FinanceUser.find({ _id: { $in: userIds } }).select("name").lean() : [],
    settlementIds.length
      ? TechnicianSettlement.find({ _id: { $in: settlementIds } }).select("number status").lean()
      : [],
  ]);
  const techById = new Map(technicians.map((tech) => [String(tech._id), tech]));
  const userName = (id) => (id ? users.find((u) => String(u._id) === String(id))?.name || "" : "");
  const settlementById = new Map(settlements.map((s) => [String(s._id), s]));

  return docs.map((doc) => {
    const tech = techById.get(String(doc.technician_id));
    const settlement = doc.settlement_id ? settlementById.get(String(doc.settlement_id)) : null;
    return {
      ...serializeForTechnician(doc),
      technician: {
        id: String(doc.technician_id),
        name: technicianName(tech) || "Unknown technician",
        phone: tech?.phone || "",
      },
      approved_by_name: userName(doc.approved_by),
      sent_by_name: userName(doc.sent_by),
      refused_by_name: userName(doc.refused_by),
      settlement: settlement
        ? { id: String(settlement._id), number: settlement.number, status: settlement.status }
        : null,
      job_cost_added: doc.job_cost_added ?? null,
      job_cost_note: doc.job_cost_note || "",
    };
  });
}

/**
 * Tells the technician: an inbox row here, then the socket event and the
 * push through the technician API (outbox: never fails finance's action).
 */
async function tellTechnician(request, req) {
  const label = requestLabel(request.number);
  let title = "";
  let body = "";
  if (request.status === "approved") {
    title = "Money request approved";
    body = `Finance approved ${formatAmount(request.amount_approved)} for your request ${label}.`;
  } else if (request.status === "sent") {
    title = "Money sent";
    body = `Finance sent ${formatAmount(request.amount_sent)} to you by Fawran (${label}).`;
  } else if (request.status === "refused") {
    title = "Money request refused";
    body = `${label} was refused: ${request.refused_reason}`;
  } else {
    return;
  }
  try {
    await Notification.create({
      countryCode: request.countryCode || currentCountryCode() || "QA",
      audience: "technician",
      technician_id: request.technician_id,
      type: "money_request",
      title,
      body: body.slice(0, 500),
      data: { request_id: String(request._id), status: request.status },
      read: false,
    });
  } catch (err) {
    captureHandledError(err, req);
  }
  await postToTechApi("/api/technicians/internal/money-request-updated", {
    technician_id: String(request.technician_id),
    request_id: String(request._id),
    status: request.status,
    title,
    body: body.slice(0, 300),
  });
}

/** Why a guarded change matched nothing. */
async function notFoundOrConflict(res, id, code, message) {
  const exists = await MoneyRequest.exists({ _id: id });
  if (!exists) return res.status(404).json({ code: "NOT_FOUND", message: "Request not found" });
  return res.status(409).json({ code, message });
}

// GET /api/finance/money-requests
async function listMoneyRequests(req, res) {
  try {
    await ensureMoneyRequestIndexes();
    // One status, or several joined by commas ("refused,cancelled": one tab).
    const asked = str(req.query.status)
      .split(",")
      .map((s) => s.trim())
      .filter((s) => STATUSES.includes(s));
    const statuses = asked.length ? [...new Set(asked)] : ["waiting"];
    const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(MAX_LIMIT, parseInt(req.query.limit, 10) || 25));
    const filter = { status: statuses.length === 1 ? statuses[0] : { $in: statuses } };
    const technicianId = objectId(req.query.technician_id);
    if (technicianId) filter.technician_id = technicianId;
    // Waiting and approved are a queue: oldest first. The rest: newest first.
    const queue = statuses.every((s) => s === "waiting" || s === "approved");
    const sort = queue ? { createdAt: 1 } : { updatedAt: -1 };

    const countFilter = technicianId ? { technician_id: technicianId } : {};
    const [docs, total, grouped] = await Promise.all([
      MoneyRequest.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      MoneyRequest.countDocuments(filter),
      MoneyRequest.aggregate([
        { $match: countFilter },
        { $group: { _id: "$status", n: { $sum: 1 } } },
      ]),
    ]);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const row of grouped) if (row._id in counts) counts[row._id] = row.n;

    res.json({ requests: await serializeForFinance(docs), page, limit, total, counts });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load money requests", error: err.message });
  }
}

// GET /api/finance/money-requests/counts (polled for the menu badge and the sound)
async function moneyRequestCounts(req, res) {
  try {
    await ensureMoneyRequestIndexes();
    const [waiting, approved, latest] = await Promise.all([
      MoneyRequest.countDocuments({ status: "waiting" }),
      MoneyRequest.countDocuments({ status: "approved" }),
      MoneyRequest.findOne({ status: "waiting" }).sort({ createdAt: -1 }).select("createdAt").lean(),
    ]);
    res.json({ waiting, approved, latest_waiting_at: latest?.createdAt || null });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to count money requests", error: err.message });
  }
}

// GET /api/finance/money-requests/:id/photo
async function getMoneyRequestPhoto(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const doc = await MoneyRequest.findById(id).select("+photo has_photo").lean();
    if (!doc) return res.status(404).json({ code: "NOT_FOUND", message: "Request not found" });
    if (!doc.photo) return res.status(404).json({ code: "NO_PHOTO", message: "No photo" });
    res.set("Cache-Control", "private, max-age=3600");
    res.json({ photo: doc.photo });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the photo", error: err.message });
  }
}

// POST /api/finance/money-requests/:id/approve { amount, note }
async function approveMoneyRequest(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const amount = parseAmount(req.body?.amount);
    if (amount === null) {
      return res.status(400).json({ code: "INVALID_AMOUNT", message: "Enter an amount above 0" });
    }
    const note = str(req.body?.note, { maxLength: 500 }).trim();
    const now = new Date();
    const updated = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: "waiting" },
      {
        $set: {
          status: "approved",
          amount_approved: amount,
          finance_note: note,
          approved_by: req.financeUser._id,
          approved_at: now,
        },
        $push: {
          history: { action: "approve", at: now, finance_user_id: req.financeUser._id, amount, note },
        },
      },
      { new: true, lean: true }
    );
    if (!updated) {
      return notFoundOrConflict(res, id, "NOT_WAITING", "This request is no longer waiting.");
    }
    await tellTechnician(updated, req);
    const [request] = await serializeForFinance([updated]);
    res.json({ request });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to approve the request", error: err.message });
  }
}

// POST /api/finance/money-requests/:id/refuse { reason }
async function refuseMoneyRequest(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const reason = str(req.body?.reason, { maxLength: 300 }).trim();
    if (reason.length < 3) {
      return res.status(400).json({ code: "REASON_REQUIRED", message: "Write the reason for the technician" });
    }
    const now = new Date();
    const updated = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: { $in: ["waiting", "approved"] } },
      {
        $set: {
          status: "refused",
          refused_reason: reason,
          refused_by: req.financeUser._id,
          refused_at: now,
        },
        $push: { history: { action: "refuse", at: now, finance_user_id: req.financeUser._id, note: reason } },
      },
      { new: true, lean: true }
    );
    if (!updated) {
      return notFoundOrConflict(res, id, "NOT_OPEN", "This request was already sent, refused or cancelled.");
    }
    await tellTechnician(updated, req);
    const [request] = await serializeForFinance([updated]);
    res.json({ request });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to refuse the request", error: err.message });
  }
}

// POST /api/finance/money-requests/:id/sent { amount, reference, date }
async function markMoneyRequestSent(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const amount = parseAmount(req.body?.amount);
    if (amount === null) {
      return res.status(400).json({ code: "INVALID_AMOUNT", message: "Enter the amount sent" });
    }
    const reference = str(req.body?.reference, { maxLength: 60 }).trim();
    if (!reference) {
      return res.status(400).json({ code: "REFERENCE_REQUIRED", message: "Enter the Fawran reference" });
    }
    const rawDate = str(req.body?.date).trim();
    const today = marketToday();
    const date = rawDate || today;
    if (!ISO_DATE_RE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || date > today) {
      return res.status(400).json({ code: "INVALID_DATE", message: "Enter the day it was sent (not in the future)" });
    }

    const now = new Date();
    const sent = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: "approved" },
      {
        $set: {
          status: "sent",
          amount_sent: amount,
          fawran_reference: reference,
          sent_date: date,
          sent_by: req.financeUser._id,
          sent_at: now,
        },
        $push: {
          history: { action: "sent", at: now, finance_user_id: req.financeUser._id, amount, note: reference },
        },
      },
      { new: true, lean: true }
    );
    if (!sent) {
      return notFoundOrConflict(res, id, "NOT_APPROVED", "Only an approved request can be marked as sent.");
    }

    // The money is booked even if a step below fails: the request stays sent
    // and finance can add the lines by hand, so each step reports on its own.
    let settlement = null;
    try {
      settlement = await addSentRequestToSettlement(sent);
    } catch (err) {
      captureHandledError(err, req);
    }
    let jobCost = { added: null, note: "" };
    try {
      jobCost = await addJobPartCost(sent);
    } catch (err) {
      captureHandledError(err, req);
      jobCost = { added: false, note: "The cost could not be added to the job. Add it on the job page." };
    }
    const final = await MoneyRequest.findOneAndUpdate(
      { _id: sent._id },
      { $set: { job_cost_added: jobCost.added, job_cost_note: jobCost.note } },
      { new: true, lean: true }
    );

    await tellTechnician(final, req);
    const [request] = await serializeForFinance([final]);
    res.json({ request, settlement });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to mark the request as sent", error: err.message });
  }
}

module.exports = {
  listMoneyRequests,
  moneyRequestCounts,
  getMoneyRequestPhoto,
  approveMoneyRequest,
  refuseMoneyRequest,
  markMoneyRequestSent,
  // For tests.
  PURPOSE_LABELS,
};
