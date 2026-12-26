const mongoose = require("mongoose");
const Lead = require("../models/Lead");

const OPEN_LEAD_STATUSES =
  Lead.OPEN_LEAD_STATUSES || ["new", "contacted", "qualified"];
const CONVERTIBLE_LEAD_STATUSES =
  Lead.CONVERTIBLE_LEAD_STATUSES || [...OPEN_LEAD_STATUSES, "lost"];
const { createJobRecord } = require("../../../clicks-shared/services/createJobRecord");
const { normalizePhoneE164, phoneLookupValues } = require("../../../clicks-shared/utils/phone");
const { buildLeadSearchFilter } = require("../../../clicks-shared/utils/searchFields");
const { jobTypeForService } = require("../../../clicks-shared/constants/bookableServices");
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

/** The longest a "Convert to Job" may hold the lead before another may try. */
const CONVERT_CLAIM_MS = 2 * 60 * 1000;
/** The address and the note for the technician, as on Job and ServiceRequest. */
const LABEL_MAX = 500;
const NOTE_MAX = 500;

function mergeLeadQueries(base, extra) {
  if (!extra || Object.keys(extra).length === 0) return { ...base };
  if (!base || Object.keys(base).length === 0) return { ...extra };
  return { $and: [base, extra] };
}

function applyLeadSearch(query, search) {
  if (!search) return query;
  const searchFilter = buildLeadSearchFilter(search);
  if (!searchFilter) return query;
  return mergeLeadQueries(query, searchFilter);
}

function cleanText(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function objectIdOrNull(id) {
  return id && mongoose.isValidObjectId(String(id)) ? String(id) : null;
}

// The list and its counts are cached for a few seconds; every lead write
// moves the generation in their keys (see models/Lead.js), so a lead just
// created, converted or lost is never missing from the list.
function leadCacheGeneration() {
  return Lead.listCacheGeneration();
}

/** Call after every lead write (the model also does it). Never throws. */
function invalidateLeadListCache() {
  return Lead.bumpListCacheGeneration();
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
    // The job type the convert form should start from: a booking's service
    // name ("Battery Change") becomes its job type ("Battery Replacement").
    suggestedJobType: jobTypeForService(o.serviceType || "") || "",
    timing: o.timing || null,
    preferredDateTime: o.preferredDateTime || null,
    location: o.location || "",
    location_label: o.location_label || "",
    customer_note: o.customer_note || "",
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
    // An insurer's case: dispatch sees whose it is and its numbers.
    insurer: o.insurer?.insurer_id
      ? {
          insurer_id: String(o.insurer.insurer_id),
          insurerName: o.insurer.insurerName || "",
          caseNumber: o.insurer.caseNumber || "",
          covered_vehicle_id: o.insurer.covered_vehicle_id ? String(o.insurer.covered_vehicle_id) : null,
          policyNumber: o.insurer.policyNumber || "",
          claimNumber: o.insurer.claimNumber || "",
        }
      : null,
    // A car to move for a dealership: not a breakdown, no cover to check.
    dealerMove: o.dealerMove?.insurer_id
      ? {
          insurerName: o.dealerMove.insurerName || "",
          kind: o.dealerMove.kind || "",
          caseNumber: o.dealerMove.caseNumber || "",
        }
      : null,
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
    const gen = await leadCacheGeneration();
    const cacheKey = `clicks:admin:payload:leads:${gen}:${page}:${limit}:${search}|${filterKeyParts.join(",")}`;
    const payload = await getCachedPayload(cacheKey, 20000, async () => {
      const [docs, total, openCount] = await Promise.all([
        Lead.find(filter)
          .populate("source", "mainSourceName")
          .sort(sort || { createdAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        hasFilter
          ? cachedCount(Lead, filter, { ttlMs: 15000, key: `leads:${gen}` })
          : cachedCount(Lead, filter, { ttlMs: 15000, key: `leads_unfiltered:${gen}` }),
        cachedCount(Lead, { status: { $in: OPEN_LEAD_STATUSES } }, { ttlMs: 30000, key: `leads_open:${gen}` }),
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
    const gen = await leadCacheGeneration();
    const cacheKey = `clicks:admin:payload:lead-stats:${gen}:${search}|${built.filterKeyParts.join(",")}`;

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

/**
 * Another open lead for the same caller, if there is one: the dispatcher is
 * warned (not stopped) so the same call is not worked twice. Never throws.
 */
async function findOpenDuplicate(lead) {
  try {
    const values = phoneLookupValues(lead.clientMobileNumber);
    if (!values.length) return null;
    const dup = await Lead.findOne({
      _id: { $ne: lead._id },
      clientMobileNumber: { $in: values },
      status: { $in: OPEN_LEAD_STATUSES },
    })
      .sort({ createdAt: -1, _id: -1 })
      .select("clientName clientMobileNumber inquiry status createdAt")
      .lean();
    if (!dup) return null;
    return {
      lead_id: String(dup._id),
      clientName: dup.clientName,
      clientMobileNumber: dup.clientMobileNumber,
      inquiry: dup.inquiry,
      status: dup.status,
      createdAt: dup.createdAt,
    };
  } catch (err) {
    console.error("lead duplicate check failed:", err.message);
    return null;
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
      location_label,
      customer_note,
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
      // A booking's service name ("Battery Change") is kept as its job type.
      serviceType: jobTypeForService(serviceType || "") || serviceType || "",
      timing: timing === "scheduled" || timing === "immediate" ? timing : undefined,
      preferredDateTime: preferredDateTime || null,
      location: location || "",
      location_label: cleanText(location_label, LABEL_MAX),
      customer_note: cleanText(customer_note, NOTE_MAX),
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
    await invalidateLeadListCache();
    // Started from the caller card or a missed call: the call is this lead's.
    if (req.body.phone_call_id) {
      await require("../services/phoneLink")
        .linkLead(req.body.phone_call_id, lead)
        .catch((err) => captureHandledError(err, req));
    }

    await recordAudit({
      req,
      action: "lead.create",
      entityType: "lead",
      entityId: lead._id,
      changes: {
        clientName: leadPayload.clientName,
        serviceType: leadPayload.serviceType,
        status: leadPayload.status,
      },
    });

    const [populated, possibleDuplicate] = await Promise.all([
      Lead.findById(lead._id).populate("source", "mainSourceName"),
      findOpenDuplicate(lead),
    ]);
    res.status(201).json({
      message: "Lead created",
      lead: mapLead(populated),
      // Shown as a warning with a link; the lead is created either way.
      possible_duplicate: possibleDuplicate,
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
    if (err.name === "ValidationError" || err.name === "CastError") {
      return res.status(400).json({ message: readableValidation(err, "The lead could not be saved") });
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
      "location_label",
      "customer_note",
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
    if (Object.prototype.hasOwnProperty.call(patch, "clientMobileNumber")) {
      patch.clientMobileNumber = normalizePhoneE164(patch.clientMobileNumber);
      if (!patch.clientMobileNumber) {
        return res.status(400).json({ message: "Client phone number is required" });
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, "inquiry")) {
      patch.inquiry = String(patch.inquiry || "").trim();
      if (!patch.inquiry) {
        return res.status(400).json({ message: "Inquiry is required" });
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, "vehicleYear")) {
      // An emptied year box clears the year.
      if (patch.vehicleYear == null || patch.vehicleYear === "") {
        patch.vehicleYear = null;
      } else {
        const year = Number(patch.vehicleYear);
        if (!Number.isInteger(year) || year < 1900 || year > 2100) {
          return res.status(400).json({ message: "Vehicle year must be a year, like 2021" });
        }
        patch.vehicleYear = year;
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, "preferredDateTime")) {
      if (patch.preferredDateTime == null || patch.preferredDateTime === "") {
        patch.preferredDateTime = null;
      } else if (Number.isNaN(new Date(patch.preferredDateTime).getTime())) {
        return res.status(400).json({ message: "Preferred date and time is not a valid date" });
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, "timing")) {
      patch.timing =
        patch.timing === "scheduled" || patch.timing === "immediate" ? patch.timing : undefined;
    }
    if (Object.prototype.hasOwnProperty.call(patch, "serviceType")) {
      const raw = String(patch.serviceType || "").trim();
      patch.serviceType = jobTypeForService(raw) || raw;
    }
    if (Object.prototype.hasOwnProperty.call(patch, "location_label")) {
      patch.location_label = cleanText(patch.location_label, LABEL_MAX);
    }
    if (Object.prototype.hasOwnProperty.call(patch, "customer_note")) {
      patch.customer_note = cleanText(patch.customer_note, NOTE_MAX);
    }

    const before = lead.toObject();
    Object.assign(lead, patch);
    applyCanonicalLeadFields(lead);
    await lead.save();
    await invalidateLeadListCache();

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
    if (err.name === "ValidationError" || err.name === "CastError") {
      return res.status(400).json({ message: readableValidation(err, "The lead could not be saved") });
    }
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update lead", error: err.message });
  }
}

const FIELD_NAMES = {
  jobType: "job type",
  dateTime: "date and time",
  location: "location",
  clientMobileNumber: "phone number",
  clientName: "client name",
  assignedTechnician: "technician",
  price: "price",
  vehicleYear: "vehicle year",
  preferredDateTime: "preferred date and time",
};

/** A database refusal in words a dispatcher can act on. */
function readableValidation(err, fallback) {
  const fieldName = (path) => FIELD_NAMES[path] || path;
  if (err.name === "CastError") {
    return `The ${fieldName(err.path)} is not valid`;
  }
  const parts = Object.values(err.errors || {}).map((e) => {
    if (e.kind === "enum") return `"${e.value}" is not a valid ${fieldName(e.path)}`;
    if (e.kind === "required") return `The ${fieldName(e.path)} is required`;
    if (e.name === "CastError") return `The ${fieldName(e.path)} is not valid`;
    return e.message;
  });
  return parts.length ? parts.join(". ") : fallback;
}

function convertRefusal(status, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

/**
 * The booking behind a lead must still be waiting for a job: one the customer
 * cancelled, staff declined, that is done, or that already has its job is
 * never sent to a technician again (dispatcher QA, 28 Nov).
 */
async function assertBookingOpen(lead) {
  if (!lead.service_request_id) return;
  const ServiceRequest = require("../../../clicks-shared/models/ServiceRequest");
  const sr = await ServiceRequest.findById(lead.service_request_id)
    .select("status job_id declined_by")
    .lean();
  if (!sr) return;
  if (sr.status === "cancelled") {
    throw convertRefusal(
      409,
      sr.declined_by
        ? "This booking was declined, so it cannot be sent to a technician."
        : "The customer cancelled this booking in the app, so it cannot be sent to a technician. If they still want the service, they can book again or you can add a new lead.",
      { code: "SERVICE_REQUEST_CLOSED" }
    );
  }
  if (sr.status === "completed") {
    throw convertRefusal(409, "This booking is already completed.", {
      code: "SERVICE_REQUEST_CLOSED",
    });
  }
  if (sr.job_id) {
    throw convertRefusal(409, "This booking already has a job. Open the job instead.", {
      code: "SERVICE_REQUEST_HAS_JOB",
      job_id: String(sr.job_id),
    });
  }
}

/**
 * Hold the lead for this convert, so a second "Convert to Job" (another
 * dispatcher, a double click) is refused instead of making a second job
 * (dispatcher QA, 28 Nov). A claim left by a convert that died is ignored
 * after CONVERT_CLAIM_MS.
 */
async function claimLeadForConvert(lead, adminId) {
  const now = new Date();
  const claimed = await Lead.findOneAndUpdate(
    {
      _id: lead._id,
      status: { $in: CONVERTIBLE_LEAD_STATUSES },
      job_id: null,
      $or: [
        { converting_at: null },
        { converting_at: { $lt: new Date(now.getTime() - CONVERT_CLAIM_MS) } },
      ],
    },
    { $set: { converting_at: now, converting_by: objectIdOrNull(adminId) } },
    { new: true }
  );
  if (claimed) return now;

  const current = await Lead.findById(lead._id).select("status job_id").lean();
  if (current?.status === "converted" || current?.job_id) {
    throw convertRefusal(409, "This lead has just been converted to a job.", {
      code: "LEAD_ALREADY_CONVERTED",
      job_id: current?.job_id ? String(current.job_id) : undefined,
    });
  }
  throw convertRefusal(
    409,
    "Another dispatcher is converting this lead right now. Wait a moment and reload the lead.",
    { code: "LEAD_CONVERTING" }
  );
}

async function releaseConvertClaim(leadId, stamp) {
  await Lead.updateOne(
    { _id: leadId, converting_at: stamp },
    { $set: { converting_at: null, converting_by: null } }
  ).catch((err) => console.error("lead convert claim not released:", err.message));
}

async function convertLead(req, res) {
  let claimStamp = null;
  let leadId = null;
  try {
    const lead = await Lead.findById(req.params.id).populate(
      "source",
      "mainSourceName"
    );
    if (!lead) {
      return res.status(404).json({ message: "Lead not found" });
    }
    leadId = lead._id;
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

    const adminId = req.user?.id || req.user?._id || null;
    claimStamp = await claimLeadForConvert(lead, adminId);
    // Checked after the claim, so a cancel that lands meanwhile is seen.
    await assertBookingOpen(lead);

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
    // The words beside the pin and the note for the technician: the convert
    // form sends them (edited or not); otherwise the lead's own. Without a
    // label, createJobRecord keeps the typed place as the label.
    body.location_label = cleanText(
      body.location_label != null ? body.location_label : lead.location_label,
      LABEL_MAX
    );
    body.customer_note = cleanText(
      body.customer_note != null ? body.customer_note : lead.customer_note,
      NOTE_MAX
    );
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
    // A booking's service name becomes its job type here too, for leads made
    // before the mapping existed ("Oil Change", "Battery Change"...).
    const rawJobType = String(body.jobType || lead.serviceType || "").trim();
    const jobType = jobTypeForService(rawJobType);
    if (!jobType) {
      throw convertRefusal(
        400,
        rawJobType
          ? `"${rawJobType}" is not a job type. Choose the type of job on the form.`
          : "Choose the type of job.",
        { code: "INVALID_JOB_TYPE" }
      );
    }
    body.jobType = jobType;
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
    // An insurer's case keeps its car, claim number and the time it was asked.
    if (lead.insurer?.insurer_id) {
      const asked = body.insurer && typeof body.insurer === "object" ? body.insurer : {};
      body.insurer = {
        insurer_id: String(lead.insurer.insurer_id),
        caseNumber: lead.insurer.caseNumber || "",
        covered_vehicle_id: lead.insurer.covered_vehicle_id || null,
        policyNumber: lead.insurer.policyNumber || "",
        claimNumber: asked.claimNumber || lead.insurer.claimNumber || "",
        opened_by: lead.insurer.opened_by || null,
        requested_at: lead.createdAt,
      };
    }

    const priorStatus = lead.status;
    const priorLostReason = lead.lost_reason || "";
    const { populatedJob } = await createJobRecord(body, {
      notifyTechnicianFn: notifyTechnician,
      // The job stays in the lead's market.
      country: await require("../../../clicks-shared/services/countryRegistry").countryOf(lead),
    });

    const finalSet = {
      status: "converted",
      job_id: populatedJob._id,
      converted_at: new Date(),
      converted_by: objectIdOrNull(adminId),
      converting_at: null,
      converting_by: null,
      // The lead keeps what went to the job.
      location_label: body.location_label,
      customer_note: body.customer_note,
    };
    if (priorStatus === "lost") {
      // Job created = lead reopened via conversion; the lost reason no longer applies.
      finalSet.lost_reason = "";
    }
    const saved = await Lead.findByIdAndUpdate(
      lead._id,
      { $set: finalSet },
      { new: true }
    ).populate("source", "mainSourceName");
    claimStamp = null;
    await invalidateLeadListCache();

    // A free inspection offer the customer had not confirmed stops waiting:
    // this job is the visit.
    if (lead.free_inspection_id) {
      const Admin = require("../models/Admin");
      const admin = objectIdOrNull(adminId)
        ? await Admin.findById(adminId).select("firstName lastName").lean()
        : null;
      const name = admin ? `${admin.firstName || ""} ${admin.lastName || ""}`.trim() : "";
      await require("../../../clicks-shared/services/freeInspection").markConvertedToJob({
        lead: saved || lead,
        job: populatedJob,
        actor: { id: objectIdOrNull(adminId), name: name || "Dispatch" },
      });
    }

    const changes = {
      status: { from: priorStatus, to: "converted" },
      job_id: { from: null, to: populatedJob._id.toString() },
    };
    // Who the job went to: a job made from a lead is usually given out here.
    const convertedTech = populatedJob.assignedTechnician?._id || populatedJob.assignedTechnician;
    if (convertedTech) changes.assignedTechnician = { from: null, to: String(convertedTech) };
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
      lead: mapLead(saved || lead),
    });
  } catch (err) {
    if (claimStamp && leadId) await releaseConvertClaim(leadId, claimStamp);
    let status = err.status || 500;
    let message = err.message || "Failed to convert lead";
    if (err.name === "ValidationError" || err.name === "CastError") {
      // A database refusal (a value the job cannot hold) is the dispatcher's
      // to fix on the form, not a server fault.
      status = 400;
      message = readableValidation(err, "The job could not be saved");
    }
    if (status >= 500) captureHandledError(err, req);
    const extra = {};
    if (err.code && typeof err.code === "string") extra.code = err.code;
    if (err.job_id) extra.job_id = err.job_id;
    res.status(status).json({
      message,
      error: message,
      ...extra,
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
    await invalidateLeadListCache();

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
  invalidateLeadListCache,
};
