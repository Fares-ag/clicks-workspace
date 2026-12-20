/**
 * Visits advised, on the dealership portal (15 Dec 2026).
 *
 * A technician advised a dealership's car owner to visit the workshop (tech
 * API POST /api/jobs/:id/visit-advised). The dealership's After-sales team
 * sees the list here and records how the follow-up went: New, Called,
 * Booked or Not needed, with a note.
 *
 *   GET   /api/insurer/visits-advised?status=&q=&page=&limit=
 *   PATCH /api/insurer/visits-advised/:jobId { status, note }
 *
 * Dealerships only; an insurer is refused. An After-sales login bound to a
 * service centre sees the visits its centre serves (services/dealerReports.js
 * visitScope). Never given: who the technician is, prices, Sanad's costs.
 */
const mongoose = require("mongoose");
const { Job } = require("../../../clicks-shared/models");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const visits = require("../../../clicks-shared/services/dealerReports");
const { handler, refuse } = require("./insurerPortalController");

const escapeRegex = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function dealerOnly(req) {
  if (!req.insurer || req.insurer.kind !== "dealer") throw refuse(404, "NOT_DEALER", "This is for dealerships only");
}

async function baseFilter(req) {
  const filter = { "insurer.insurer_id": req.insurer._id, "workshopVisitAdvised.at": { $type: "date" } };
  const scope = await visits.visitScope(req.insurer, req.insurerUser);
  return scope ? { $and: [filter, scope] } : filter;
}

/** GET /visits-advised */
const listVisits = handler(async (req, res) => {
  dealerOnly(req);
  const status = str(req.query.status, { maxLength: 20 }) || "all";
  if (status !== "all" && !visits.VISIT_STATUSES.includes(status)) throw refuse(400, "BAD_STATUS", "No such status");
  const q = str(req.query.q, { maxLength: 80 }).trim();
  const page = Math.max(1, num(req.query.page, { integer: true }) || 1);
  const limit = Math.min(100, Math.max(1, num(req.query.limit, { integer: true }) || 25));

  const base = await baseFilter(req);
  const parts = [base];
  if (status !== "all") {
    // A visit stamped before the status existed counts as new.
    parts.push(status === "new" ? { "workshopVisitAdvised.status": { $in: ["new", null] } } : { "workshopVisitAdvised.status": status });
  }
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    parts.push({
      $or: [{ clientName: rx }, { clientMobileNumber: rx }, { licensePlate: rx }, { "insurer.plate": rx }, { "insurer.caseNumber": rx }, { vehicleModel: rx }, { vehicleMake: rx }],
    });
  }
  const filter = parts.length === 1 ? base : { $and: parts };

  const [jobs, total, counts] = await Promise.all([
    Job.find(filter)
      .select(visits.VISIT_JOB_FIELDS)
      .sort({ "workshopVisitAdvised.at": -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Job.countDocuments(filter),
    Job.aggregate([{ $match: base }, { $group: { _id: "$workshopVisitAdvised.status", n: { $sum: 1 } } }]),
  ]);
  const summary = { new: 0, called: 0, booked: 0, not_needed: 0 };
  for (const c of counts) summary[visits.VISIT_STATUSES.includes(c._id) ? c._id : "new"] += c.n;

  res.json({
    visits: await visits.visitRows(req.insurer, jobs),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    summary,
    statuses: visits.VISIT_STATUSES.map((key) => ({ key, text: visits.VISIT_STATUS_TEXT[key] })),
  });
});

/** PATCH /visits-advised/:jobId { status, note } */
const updateVisit = handler(async (req, res) => {
  dealerOnly(req);
  const id = str(req.params.jobId, { maxLength: 40 });
  if (!mongoose.isValidObjectId(id)) throw refuse(404, "NOT_FOUND", "That visit was not found");
  const body = req.body || {};
  const status = str(body.status, { maxLength: 20 });
  if (!visits.VISIT_STATUSES.includes(status)) throw refuse(400, "BAD_STATUS", "Choose New, Called, Booked or Not needed");
  const note = str(body.note, { maxLength: 500 }).trim();

  const base = await baseFilter(req);
  const job = await Job.findOne({ $and: [base, { _id: id }] }).select("_id workshopVisitAdvised.status insurer.caseNumber").lean();
  if (!job) throw refuse(404, "NOT_FOUND", "That visit was not found");

  const set = {
    "workshopVisitAdvised.status": status,
    "workshopVisitAdvised.status_at": new Date(),
    "workshopVisitAdvised.status_by": req.insurerUser._id,
  };
  if (body.note !== undefined) set["workshopVisitAdvised.status_note"] = note;
  await Job.updateOne({ _id: job._id }, { $set: set });
  await recordInsurerActivity(req, {
    action: "visit.updated",
    details: { from: job.workshopVisitAdvised?.status || "new", to: status },
    target: { kind: "case", id: job._id, name: job.insurer?.caseNumber || "" },
  });

  const fresh = await Job.findById(job._id).select(visits.VISIT_JOB_FIELDS).lean();
  const [row] = await visits.visitRows(req.insurer, [fresh]);
  res.json({ visit: row });
});

module.exports = { listVisits, updateVisit };
