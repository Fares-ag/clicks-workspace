/**
 * Finance portal: technicians' money requests. Finance approves (or refuses)
 * what a technician asked for, sends the money by Fawran and marks it sent.
 * Sending books the money in the technician's settlement and, for a part, on
 * the job's costs. See docs/specs/money-requests.md.
 *
 * A full admin can do the same from the admin website (owner, 3 Dec 2026:
 * "admin should also have a functionality for money requests"); those routes
 * are in routes/financeOverview.js and reuse these handlers. Who acted is
 * kept apart: a finance user in *_by, an admin in *_by_admin.
 *
 * Every change is a guarded update on the status it starts from, so two
 * people pressing the same button cannot both succeed.
 */
const {
  MoneyRequest,
  Technician,
  FinanceUser,
  Admin,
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
  addJobCost,
} = require("../../../clicks-shared/services/moneyRequests");
const { roundMoney } = require("../../../clicks-shared/utils/technicianSettlement");
const { currentCountryCode, currentCurrency } = require("../../../clicks-shared/utils/countryContext");
const { str, objectId } = require("../../../clicks-shared/utils/coerce");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { postToTechApi } = require("../utils/techApiNotify");
const { recordAudit } = require("../utils/auditLog");
const { technicianSearchFilter } = require("./technicianController");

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

/**
 * Who is acting: a finance user signed in to the finance portal, or a full
 * admin on the admin website. The fields each one is written into.
 */
function actorOf(req) {
  if (req.financeUser?._id) {
    const id = req.financeUser._id;
    return { admin: false, by: (field) => ({ [field]: id, [`${field}_admin`]: null }), history: { finance_user_id: id } };
  }
  const id = objectId(req.user?.id || req.user?._id);
  if (!id) return null;
  return { admin: true, by: (field) => ({ [field]: null, [`${field}_admin`]: id }), history: { admin_id: id } };
}

/** An admin's action, in the admin audit log (finance keeps the request's history). */
function auditAdminAction(req, actor, request, action, changes) {
  if (!actor?.admin) return;
  recordAudit({
    req,
    action: `money_request.${action}`,
    entityType: "MoneyRequest",
    entityId: request._id,
    changes: { label: requestLabel(request.number), ...changes },
    countryCode: request.countryCode,
  });
}

const USER_FIELDS = ["approved_by", "sent_by", "refused_by"];

/** Requests as the finance portal shows them: the technician's view plus who acted. */
async function serializeForFinance(docs) {
  const technicianIds = [...new Set(docs.map((doc) => String(doc.technician_id)))];
  const idsOf = (fields) => [
    ...new Set(docs.flatMap((doc) => fields.map((field) => doc[field])).filter(Boolean).map(String)),
  ];
  const userIds = idsOf(USER_FIELDS);
  const adminIds = idsOf(USER_FIELDS.map((field) => `${field}_admin`));
  const settlementIds = [...new Set(docs.map((doc) => doc.settlement_id).filter(Boolean).map(String))];
  const [technicians, users, admins, settlements] = await Promise.all([
    technicianIds.length
      ? Technician.find({ _id: { $in: technicianIds } }).select("firstName lastName phone").lean()
      : [],
    userIds.length ? FinanceUser.find({ _id: { $in: userIds } }).select("name").lean() : [],
    adminIds.length ? Admin.find({ _id: { $in: adminIds } }).select("firstName lastName").lean() : [],
    settlementIds.length
      ? TechnicianSettlement.find({ _id: { $in: settlementIds } }).select("number status").lean()
      : [],
  ]);
  const techById = new Map(technicians.map((tech) => [String(tech._id), tech]));
  const financeNames = new Map(users.map((u) => [String(u._id), u.name || ""]));
  // "(admin)" so finance can tell an admin did it, in both portals.
  const adminNames = new Map(
    admins.map((a) => [String(a._id), `${technicianName(a) || "An admin"} (admin)`])
  );
  const actedBy = (doc, field) => {
    if (doc[`${field}_admin`]) return adminNames.get(String(doc[`${field}_admin`])) || "An admin";
    return doc[field] ? financeNames.get(String(doc[field])) || "" : "";
  };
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
      approved_by_name: actedBy(doc, "approved_by"),
      sent_by_name: actedBy(doc, "sent_by"),
      refused_by_name: actedBy(doc, "refused_by"),
      approved_by_admin: Boolean(doc.approved_by_admin),
      sent_by_admin: Boolean(doc.sent_by_admin),
      refused_by_admin: Boolean(doc.refused_by_admin),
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

/**
 * The list's filters (owner, 3 Dec 2026: filters on the Sent tab):
 *   purpose      job_part | battery_stock
 *   sent_from    YYYY-MM-DD, first day sent (market day, inclusive)
 *   sent_to      YYYY-MM-DD, last day sent (inclusive)
 *   search       MR-123 or 123, a job reference, a Fawran reference, or a
 *                technician's name or phone
 * Returns the conditions to add to the list's filter (none when no filter is set).
 */
async function listFilterConditions(query) {
  const conditions = [];
  const purpose = str(query.purpose).trim();
  if (PURPOSE_LABELS[purpose]) conditions.push({ purpose });

  const from = str(query.sent_from).trim();
  const to = str(query.sent_to).trim();
  const range = {};
  if (ISO_DATE_RE.test(from)) range.$gte = from;
  if (ISO_DATE_RE.test(to)) range.$lte = to;
  if (Object.keys(range).length) conditions.push({ sent_date: range });

  const search = str(query.search, { maxLength: 64 }).trim();
  if (search) {
    const text = new RegExp(escapeRegex(search.replace(/^#/, "")), "i");
    const or = [{ job_reference: text }, { fawran_reference: text }];
    const number = search.match(/^(?:MR[-\s]?)?#?(\d{1,9})$/i);
    if (number) or.push({ number: Number(number[1]) });
    // A technician the same way the Technicians list finds one: name or phone.
    const techs = await Technician.find(technicianSearchFilter(search)).select("_id").limit(500).lean();
    if (techs.length) or.push({ technician_id: { $in: techs.map((tech) => tech._id) } });
    conditions.push({ $or: or });
  }
  return conditions;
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
    const conditions = await listFilterConditions(req.query);
    if (conditions.length) filter.$and = conditions;
    const onlySent = statuses.length === 1 && statuses[0] === "sent";
    // Waiting and approved are a queue: oldest first. The rest: newest first.
    const queue = statuses.every((s) => s === "waiting" || s === "approved");
    const sort = queue ? { createdAt: 1 } : { updatedAt: -1 };

    const countFilter = technicianId ? { technician_id: technicianId } : {};
    const [docs, total, grouped, sentSum] = await Promise.all([
      MoneyRequest.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      MoneyRequest.countDocuments(filter),
      MoneyRequest.aggregate([
        { $match: countFilter },
        { $group: { _id: "$status", n: { $sum: 1 } } },
      ]),
      // The Sent list adds up what was sent, across every page of the filter.
      onlySent
        ? MoneyRequest.aggregate([
            { $match: filter },
            { $group: { _id: null, sum: { $sum: { $ifNull: ["$amount_sent", 0] } } } },
          ])
        : null,
    ]);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const row of grouped) if (row._id in counts) counts[row._id] = row.n;

    const body = { requests: await serializeForFinance(docs), page, limit, total, counts };
    if (onlySent) body.sent_total = roundMoney(sentSum?.[0]?.sum || 0);
    res.json(body);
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
    const actor = actorOf(req);
    if (!actor) return res.status(401).json({ message: "Sign in again" });
    const now = new Date();
    const updated = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: "waiting" },
      {
        $set: {
          status: "approved",
          amount_approved: amount,
          finance_note: note,
          ...actor.by("approved_by"),
          approved_at: now,
        },
        $push: {
          history: { action: "approve", at: now, ...actor.history, amount, note },
        },
      },
      { new: true, lean: true }
    );
    if (!updated) {
      return notFoundOrConflict(res, id, "NOT_WAITING", "This request is no longer waiting.");
    }
    auditAdminAction(req, actor, updated, "approve", {
      amount_requested: updated.amount_requested,
      amount_approved: amount,
      note,
    });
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
    const actor = actorOf(req);
    if (!actor) return res.status(401).json({ message: "Sign in again" });
    const now = new Date();
    const updated = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: { $in: ["waiting", "approved"] } },
      {
        $set: {
          status: "refused",
          refused_reason: reason,
          ...actor.by("refused_by"),
          refused_at: now,
        },
        $push: { history: { action: "refuse", at: now, ...actor.history, note: reason } },
      },
      { new: true, lean: true }
    );
    if (!updated) {
      return notFoundOrConflict(res, id, "NOT_OPEN", "This request was already sent, refused or cancelled.");
    }
    auditAdminAction(req, actor, updated, "refuse", { reason });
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
    // Optional (owner, 1 Dec): finance does not have to type the transfer's reference.
    const reference = str(req.body?.reference, { maxLength: 60 }).trim();
    const rawDate = str(req.body?.date).trim();
    const today = marketToday();
    const date = rawDate || today;
    if (!ISO_DATE_RE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || date > today) {
      return res.status(400).json({ code: "INVALID_DATE", message: "Enter the day it was sent (not in the future)" });
    }

    const actor = actorOf(req);
    if (!actor) return res.status(401).json({ message: "Sign in again" });
    const now = new Date();
    const sent = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: "approved" },
      {
        $set: {
          status: "sent",
          amount_sent: amount,
          fawran_reference: reference,
          sent_date: date,
          ...actor.by("sent_by"),
          sent_at: now,
        },
        $push: {
          history: { action: "sent", at: now, ...actor.history, amount, note: reference },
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
      jobCost = await addJobCost(sent);
    } catch (err) {
      captureHandledError(err, req);
      jobCost = { added: false, note: "The cost could not be added to the job. Add it on the job page." };
    }
    const final = await MoneyRequest.findOneAndUpdate(
      { _id: sent._id },
      { $set: { job_cost_added: jobCost.added, job_cost_note: jobCost.note } },
      { new: true, lean: true }
    );
    auditAdminAction(req, actor, final, "sent", {
      amount_sent: amount,
      sent_date: date,
      settlement: settlement?.number ?? null,
      job_cost_added: jobCost.added,
    });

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
