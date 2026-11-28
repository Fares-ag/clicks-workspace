const Lead = require("../models/Lead");

const OPEN_LEAD_STATUSES =
  Lead.OPEN_LEAD_STATUSES || ["new", "contacted", "qualified"];
const CONVERTIBLE_LEAD_STATUSES =
  Lead.CONVERTIBLE_LEAD_STATUSES || [...OPEN_LEAD_STATUSES, "lost"];
const { createJobRecord } = require("../../../clicks-shared/services/createJobRecord");
const { normalizePhoneE164 } = require("../../../clicks-shared/utils/phone");
const { buildPrefixSearchFilter, computeLeadSearchFields } = require("../../../clicks-shared/utils/searchFields");
const { cachedCount } = require("../../../clicks-shared/utils/cachedCount");
const { getCachedPayload } = require("../../../clicks-shared/utils/payloadCache");
const { computeChanges, recordAudit } = require("../utils/auditLog");
const { applyCanonicalJobFields } = require("../../../clicks-shared/utils/dataCleaning");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  buildAdminLeadListFilters,
  buildAdminLeadStatsBaseFilters,
  leadKpiClause,
  TODAY_EVENT_KPIS,
} = require("../../../clicks-shared/utils/adminLeadListFilters");

function mergeLeadQueries(base, extra) {
  if (!extra || Object.keys(extra).length === 0) return { ...base };
  if (!base || Object.keys(base).length === 0) return { ...extra };
  return { $and: [base, extra] };
}

function applyLeadSearch(query, search) {
  if (!search) return query;
  const searchFilter = buildPrefixSearchFilter(search, {
    phoneField: "search_phone",
    nameField: "search_name",
  });
  if (!searchFilter) return query;
  return mergeLeadQueries(query, searchFilter);
}

function applyCanonicalLeadFields(doc) {
  const cleaned = {
    vehicleMake: doc.vehicleMake,
    vehicleModel: doc.vehicleModel,
    vehicleYear: doc.vehicleYear,
    licensePlate: doc.licensePlate,
    issue: doc.inquiry,
    jobType: doc.serviceType,
  };
  applyCanonicalJobFields(cleaned);
  doc.vehicleMake = cleaned.vehicleMake;
  doc.vehicleModel = cleaned.vehicleModel;
  doc.vehicleYear = cleaned.vehicleYear;
  doc.licensePlate = cleaned.licensePlate;
  if (doc.inquiry && String(doc.inquiry).trim().length <= 40) {
    doc.inquiry = cleaned.issue;
  }
  if (cleaned.jobType) doc.serviceType = cleaned.jobType;
  return doc;
}

function mapLead(doc) {
  if (!doc) return null;
  const o = doc.toObject ? doc.toObject() : doc;
  const source =
    o.source && typeof o.source === "object" ? o.source : null;
  return {
    lead_id: o._id.toString(),
    _id: o._id.toString(),
    clientName: o.clientName,
    clientMobileNumber: o.clientMobileNumber,
    clientEmail: o.clientEmail || "",
    inquiry: o.inquiry,
    internalNotes: o.internalNotes || "",
    serviceType: o.serviceType || "",
    timing: o.timing || null,
    preferredDateTime: o.preferredDateTime || null,
    location: o.location || "",
    vehicleMake: o.vehicleMake || "",
    vehicleModel: o.vehicleModel || "",
    vehicleYear: o.vehicleYear,
    licensePlate: o.licensePlate || "",
    vinNumber: o.vinNumber || "",
    source: source
      ? { _id: source._id.toString(), mainSourceName: source.mainSourceName }
      : o.source?.toString?.() || o.source,
    subSource: o.subSource || "",
    customer_id: o.customer_id?.toString?.() || o.customer_id || null,
    customer_vehicle_id:
      o.customer_vehicle_id?.toString?.() || o.customer_vehicle_id || null,
    service_request_id:
      o.service_request_id?.toString?.() || o.service_request_id || null,
    free_inspection_id:
      o.free_inspection_id?.toString?.() || o.free_inspection_id || null,
    job_id: o.job_id?.toString?.() || o.job_id || null,
    status: o.status,
    lost_reason: o.lost_reason || "",
    lost_at: o.lost_at || null,
    converted_at: o.converted_at || null,
    converted_by:
      o.converted_by?.toString?.() || o.converted_by || null,
    assigned_to: o.assigned_to?.toString?.() || o.assigned_to || null,
    business_id: o.business_id?.toString?.() || o.business_id || null,
    businessName: o.businessName || null,
    businessCutType: o.businessCutType || null,
    businessCutPercent:
      o.businessCutPercent != null ? o.businessCutPercent : null,
    created_by_business_user:
      o.created_by_business_user?.toString?.() ||
      o.created_by_business_user ||
      null,
    proposedPrice: o.proposedPrice != null ? o.proposedPrice : null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

// Through the outbox: 5 s timeout, retried on failure (scenario 68).
async function notifyTechnician(jobId) {
  const { postToTechApi } = require("../utils/techApiNotify");
  await postToTechApi("/api/sos/notify-technician", { job_id: String(jobId) });
}

async function getLeads(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || "20", 10)));
    const search = (req.query.search || "").trim();
    const {
      query: filterQuery,
      sort,
      filterKeyParts,
      hasListFilters,
    } = buildAdminLeadListFilters(req.query);
    const filter = applyLeadSearch(filterQuery, search);

    const hasFilter = Boolean(search || hasListFilters);
    const cacheKey = `clicks:admin:payload:leads:${page}:${limit}:${search}|${filterKeyParts.join(",")}`;
    const payload = await getCachedPayload(cacheKey, 20000, async () => {
      const [docs, total, openCount] = await Promise.all([
        Lead.find(filter)
          .populate("source", "mainSourceName")
          .sort(sort || { createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        hasFilter
          ? cachedCount(Lead, filter, { ttlMs: 15000, key: `leads:${JSON.stringify(filter)}` })
          : page === 1
            ? cachedCount(Lead, filter, { ttlMs: 15000, key: "leads_unfiltered" })
            : cachedCount(Lead, filter, { ttlMs: 15000, key: "leads_unfiltered" }),
        cachedCount(Lead, { status: { $in: OPEN_LEAD_STATUSES } }, { ttlMs: 30000, key: "leads_open" }),
      ]);

      return {
        leads: docs.map(mapLead),
        pagination: { page, limit, total },
        openCount,
      };
    });
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({
      message: "Failed to fetch leads",
      error: err.message,
    });
  }
}

async function getLeadListStats(req, res) {
  try {
    const search = (req.query.search || "").trim();
    const built = buildAdminLeadStatsBaseFilters(req.query);
    const query = applyLeadSearch(built.query, search);
    const { query: baseNoDates } = buildAdminLeadStatsBaseFilters({
      ...req.query,
      dateFrom: "",
      dateTo: "",
      timeFrom: "",
      timeTo: "",
    });
    const queryNoDates = applyLeadSearch(baseNoDates, search);
    const kpiCtx = { rangeStart: built.rangeStart, rangeEnd: built.rangeEnd };
    const cacheKey = `clicks:admin:payload:lead-stats:${search}|${built.filterKeyParts.join(",")}`;

    const payload = await getCachedPayload(cacheKey, 15000, async () => {
      const countKpi = (kpi) => {
        const extra = leadKpiClause(kpi, kpiCtx);
        const base = TODAY_EVENT_KPIS.has(kpi) ? queryNoDates : query;
        return Lead.countDocuments(mergeLeadQueries(base, extra));
      };

      const [
        createdToday,
        convertedToday,
        lostToday,
        open,
        neu,
        contacted,
        qualified,
        converted,
        lost,
      ] = await Promise.all([
        countKpi("createdToday"),
        countKpi("convertedToday"),
        countKpi("lostToday"),
        countKpi("open"),
        countKpi("new"),
        countKpi("contacted"),
        countKpi("qualified"),
        countKpi("converted"),
        countKpi("lost"),
      ]);

      return {
        scopedByFilters: built.hasListFilters || Boolean(search),
        scopedByDate: built.hasDateFilter,
        leads: {
          createdToday,
          convertedToday,
          lostToday,
          open,
          new: neu,
          contacted,
          qualified,
          converted,
          lost,
        },
      };
    });
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({
      message: "Failed to fetch lead stats",
      error: err.message,
    });
  }
}

async function createLead(req, res) {
  try {
    const {
      clientName,
      clientMobileNumber,
      clientEmail,
      inquiry,
      internalNotes,
      serviceType,
      timing,
      preferredDateTime,
      location,
      vehicleMake,
      vehicleModel,
      vehicleYear,
      licensePlate,
      vinNumber,
      source,
      subSource,
      customer_id,
      customer_vehicle_id,
      service_request_id,
      status,
    } = req.body;

    if (!clientName || !clientMobileNumber || !inquiry || !String(inquiry).trim() || !source) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const allowedStatus = ["new", "contacted", "qualified"];
    const leadStatus = allowedStatus.includes(status) ? status : "new";

    const leadPayload = {
      clientName: String(clientName).trim(),
      clientMobileNumber: normalizePhoneE164(clientMobileNumber),
      clientEmail: clientEmail || "",
      inquiry: String(inquiry).trim(),
      internalNotes: internalNotes || "",
      serviceType: serviceType || "",
      timing: timing === "scheduled" || timing === "immediate" ? timing : undefined,
      preferredDateTime: preferredDateTime || null,
      location: location || "",
      vehicleMake: vehicleMake || "",
      vehicleModel: vehicleModel || "",
      vehicleYear:
        vehicleYear != null && vehicleYear !== "" ? Number(vehicleYear) : null,
      licensePlate: licensePlate || "",
      vinNumber: vinNumber || "",
      source,
      subSource: subSource || "",
      status: leadStatus,
    };
    if (customer_id) leadPayload.customer_id = customer_id;
    if (customer_vehicle_id) leadPayload.customer_vehicle_id = customer_vehicle_id;
    if (service_request_id) leadPayload.service_request_id = service_request_id;
    applyCanonicalLeadFields(leadPayload);
    leadPayload.countryCode = require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code;

    const lead = await Lead.create(leadPayload);

    const populated = await Lead.findById(lead._id).populate(
      "source",
      "mainSourceName"
    );
    res.status(201).json({
      message: "Lead created",
      lead: mapLead(populated),
    });
  } catch (err) {
    if (err.code === 11000) {
      const key = Object.keys(err.keyPattern || {})[0] || "";
      const message =
        key === "free_inspection_id"
          ? "A lead already exists for this free inspection"
          : "A lead already exists for this service request";
      return res.status(409).json({ message });
    }
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to create lead", error: err.message });
  }
}

async function getLeadById(req, res) {
  try {
    const lead = await Lead.findById(req.params.id).populate(
      "source",
      "mainSourceName"
    );
    if (!lead) {
      return res.status(404).json({ message: "Lead not found" });
    }
    res.json({ lead: mapLead(lead) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch lead", error: err.message });
  }
}

async function getLeadByServiceRequest(req, res) {
  try {
    const lead = await Lead.findOne({
      service_request_id: req.params.serviceRequestId,
    }).populate("source", "mainSourceName");
    if (!lead) {
      return res.status(404).json({ message: "Lead not found for service request" });
    }
    res.json({ lead: mapLead(lead) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch lead", error: err.message });
  }
}

async function updateLead(req, res) {
  try {
    const lead = await Lead.findById(req.params.id);
    if (!lead) {
      return res.status(404).json({ message: "Lead not found" });
    }
    if (lead.status === "converted") {
      return res.status(400).json({
        message: "Cannot update a converted lead",
      });
    }

    const allowed = [
      "clientName",
      "clientMobileNumber",
      "clientEmail",
      "inquiry",
      "internalNotes",
      "serviceType",
      "timing",
      "preferredDateTime",
      "location",
      "vehicleMake",
      "vehicleModel",
      "vehicleYear",
      "licensePlate",
      "vinNumber",
      "source",
      "subSource",
      "assigned_to",
      "status",
    ];
    const patch = {};
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        patch[key] = req.body[key];
      }
    }

    if (patch.status && !["new", "contacted", "qualified"].includes(patch.status)) {
      return res.status(400).json({
        message: "Invalid status transition via PATCH",
      });
    }
    if (Object.prototype.hasOwnProperty.call(patch, "clientName")) {
      patch.clientName = String(patch.clientName || "").trim();
      if (!patch.clientName) {
        return res.status(400).json({ message: "Client name is required" });
      }
    }
    if (patch.clientMobileNumber) {
      patch.clientMobileNumber = normalizePhoneE164(patch.clientMobileNumber);
    }
    if (Object.prototype.hasOwnProperty.call(patch, "inquiry")) {
      patch.inquiry = String(patch.inquiry || "").trim();
      if (!patch.inquiry) {
        return res.status(400).json({ message: "Inquiry is required" });
      }
    }
    if (patch.vehicleYear != null && patch.vehicleYear !== "") {
      patch.vehicleYear = Number(patch.vehicleYear);
    }

    const before = lead.toObject();
    Object.assign(lead, patch);
    applyCanonicalLeadFields(lead);
    await lead.save();

    const changes = computeChanges(before, lead, allowed);
    if (Object.keys(changes).length) {
      await recordAudit({
        req,
        action: "lead.update",
        entityType: "lead",
        entityId: lead._id,
        changes,
      });
    }

    const populated = await Lead.findById(lead._id).populate(
      "source",
      "mainSourceName"
    );
    res.json({ lead: mapLead(populated) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update lead", error: err.message });
  }
}

async function convertLead(req, res) {
  try {
    const lead = await Lead.findById(req.params.id).populate(
      "source",
      "mainSourceName"
    );
    if (!lead) {
      return res.status(404).json({ message: "Lead not found" });
    }
    if (lead.status === "converted") {
      return res.status(400).json({ message: "Lead is already converted" });
    }
    // Lost leads are convertible again (customer came back) — see
    // CONVERTIBLE_LEAD_STATUSES. Only converted / already-linked leads block.
    if (!CONVERTIBLE_LEAD_STATUSES.includes(lead.status)) {
      return res.status(400).json({
        message: `Cannot convert a ${lead.status} lead`,
      });
    }
    if (lead.job_id) {
      return res.status(400).json({ message: "Lead is already linked to a job" });
    }

    const body = { ...req.body };
    body.lead_id = lead._id;
    if (!body.service_request_id && lead.service_request_id) {
      body.service_request_id = lead.service_request_id;
    }
    if (!body.customer_id && lead.customer_id) {
      body.customer_id = lead.customer_id;
    }
    if (!body.customer_vehicle_id && lead.customer_vehicle_id) {
      body.customer_vehicle_id = lead.customer_vehicle_id;
    }
    if (!body.clientName) body.clientName = lead.clientName;
    if (!body.clientMobileNumber) body.clientMobileNumber = lead.clientMobileNumber;
    if (!body.clientEmail) body.clientEmail = lead.clientEmail;
    if (!body.issue) body.issue = lead.inquiry;
    if (!body.location) body.location = lead.location;
    if (!body.source) body.source = lead.source?._id || lead.source;
    if (!body.subSource) body.subSource = lead.subSource;
    if (!body.vehicleMake) body.vehicleMake = lead.vehicleMake;
    if (!body.vehicleModel) body.vehicleModel = lead.vehicleModel;
    if (body.vehicleYear == null && lead.vehicleYear != null) {
      body.vehicleYear = lead.vehicleYear;
    }
    if (!body.licensePlate) body.licensePlate = lead.licensePlate;
    if (!body.vinNumber) body.vinNumber = lead.vinNumber;
    if (!body.dateTime && lead.preferredDateTime) {
      body.dateTime = lead.preferredDateTime;
    }
    if (!body.jobType && lead.serviceType) {
      body.jobType = lead.serviceType;
    }
    if (
      (body.price == null || body.price === "") &&
      lead.proposedPrice != null
    ) {
      body.price = lead.proposedPrice;
    }
    if (!body.business_id && lead.business_id) {
      body.business_id = lead.business_id;
    }
    if (!body.businessName && lead.businessName) {
      body.businessName = lead.businessName;
    }
    if (!body.businessCutType && lead.businessCutType) {
      body.businessCutType = lead.businessCutType;
    }
    if (
      body.businessCutPercent == null &&
      lead.businessCutPercent != null
    ) {
      body.businessCutPercent = lead.businessCutPercent;
    }
    if (!body.created_by_business_user && lead.created_by_business_user) {
      body.created_by_business_user = lead.created_by_business_user;
    }

    const priorStatus = lead.status;
    const priorLostReason = lead.lost_reason || "";
    const { populatedJob } = await createJobRecord(body, {
      notifyTechnicianFn: notifyTechnician,
      // The job stays in the lead's market.
      country: await require("../../../clicks-shared/services/countryRegistry").countryOf(lead),
    });

    lead.status = "converted";
    lead.job_id = populatedJob._id;
    lead.converted_at = new Date();
    lead.converted_by = req.user?.id || req.user?._id || null;
    if (priorStatus === "lost") {
      // Job created = lead reopened via conversion; the lost reason no longer applies.
      lead.lost_reason = "";
    }
    await lead.save();

    const changes = {
      status: { from: priorStatus, to: "converted" },
      job_id: { from: null, to: populatedJob._id.toString() },
    };
    if (priorStatus === "lost") {
      changes.priorStatus = "lost";
      changes.lost_reason = { from: priorLostReason, to: "" };
    }

    await recordAudit({
      req,
      action: "lead.convert",
      entityType: "lead",
      entityId: lead._id,
      changes,
    });

    res.status(201).json({
      message: "Lead converted to job",
      job: populatedJob,
      lead: mapLead(lead),
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to convert lead",
      error: err.message,
    });
  }
}

async function markLeadLost(req, res) {
  try {
    const { lost_reason } = req.body || {};
    if (!lost_reason || !String(lost_reason).trim()) {
      return res.status(400).json({ message: "lost_reason is required" });
    }

    const lead = await Lead.findById(req.params.id);
    if (!lead) {
      return res.status(404).json({ message: "Lead not found" });
    }
    if (lead.status === "converted") {
      return res.status(400).json({ message: "Cannot mark a converted lead as lost" });
    }

    const priorStatus = lead.status;
    const priorReason = lead.lost_reason || "";

    lead.status = "lost";
    lead.lost_reason = String(lost_reason).trim();
    lead.lost_at = new Date();
    await lead.save();

    await recordAudit({
      req,
      action: "lead.lost",
      entityType: "lead",
      entityId: lead._id,
      changes: computeChanges(
        { status: priorStatus, lost_reason: priorReason },
        { status: lead.status, lost_reason: lead.lost_reason },
        ["status", "lost_reason"]
      ),
    });

    const populated = await Lead.findById(lead._id).populate(
      "source",
      "mainSourceName"
    );
    res.json({ lead: mapLead(populated) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to mark lead lost", error: err.message });
  }
}

module.exports = {
  getLeads,
  getLeadListStats,
  createLead,
  getLeadById,
  getLeadByServiceRequest,
  updateLead,
  convertLead,
  markLeadLost,
  mapLead,
};
