const Job = require("../models/Job");
const Technician = require("../models/Technician");
const Source = require("../models/Source");
const SOSRequest = require("../models/SOSRequest");
const ServiceRequest = require("../models/ServiceRequest");
const xlsx = require("xlsx");
const { postToTechApi } = require("../utils/techApiNotify");
const { notifyCustomerSafe } = require("../../../clicks-shared/services/notifyCustomer");
const {
  mapHistoricalRow,
  importHistoricalJobs,
} = require("../../../clicks-shared/utils/historicalJobImport");
const {
  resolveJobLocationDetailed,
  resolveJobLocationDetailedRequired,
} = require("../../../clicks-shared/utils/resolveJobLocation");
const { formatGeoPointAsLocationString } = require("../../../clicks-shared/utils/parseJobLocation");
const { createJobRecord } = require("../../../clicks-shared/services/createJobRecord");
const { applyCanonicalJobFields } = require("../../../clicks-shared/utils/dataCleaning");
const { setTechnicianStatus } = require("../../../clicks-shared/services/technicianOnlineHours");
const {
  putJobOnHold,
  resumeJobFromHold,
  resolveTechnicianStatusAfterJob,
  approveHoldRequest,
  rejectHoldRequest,
  clearPendingHoldRequest,
  holdCustomerPayload,
  resumeCustomerPayload,
} = require("../../../clicks-shared/services/jobHold");
const {
  sendJobToGarage,
  markGarageReady,
  assertCanResume,
  garageCustomerPayload,
} = require("../../../clicks-shared/services/jobGarage");
const { TECH_BUSY_JOB_STATUSES, ADMIN_COMPLETABLE_JOB_STATUSES } = require("../../../clicks-shared/constants/jobStatuses");
const { isSourceLockedJob, formatJobSourceLabel } = require("../../../clicks-shared/utils/jobOrigin");
const { buildPrefixSearchFilter, computeJobSearchFields } = require("../../../clicks-shared/utils/searchFields");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { cachedCount } = require("../../../clicks-shared/utils/cachedCount");
const { getCachedPayload } = require("../../../clicks-shared/utils/payloadCache");
const {
  getSlimTechnicianRoster,
  technicianRosterMap,
  getSourceRoster,
  sourceRosterMap,
  toId,
} = require("../../../clicks-shared/utils/adminLookups");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const {
  buildAdminJobListFilters,
  buildAdminJobStatsBaseFilters,
  kpiClause,
  TODAY_EVENT_KPIS,
  qatarBoundsForCalendarDate,
} = require("../../../clicks-shared/utils/adminJobListFilters");
const {
  sumCompletedRevenue,
} = require("../../../clicks-shared/utils/dashboardRevenue");
const { startOfQatarDay, endOfQatarDay } = require("../utils/qatarDay");
const { reassignJob: reassignJobRecord } = require("../../../clicks-shared/services/jobReassign");
const { pick, str } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  computeJobChanges,
  omitChangeKeys,
  recordAudit,
  serializeAuditValue,
} = require("../utils/auditLog");

// PUT /api/jobs/:id is open to every ops role (Job Dispatcher, Coordinator,
// Call Center Agent), so the update document is allow-listed instead of being
// spread from req.body. Everything not named here stays owned by the
// controller that is allowed to write it: finance_* by the finance portal,
// payment_status/paid_at by the payment flow, business_id/businessName/
// partner_id/customer_id by job creation.
const ADMIN_EDITABLE_JOB_FIELDS = [
  "clientName",
  "clientMobileNumber",
  "clientEmail",
  "issue",
  "location",
  "location_label",
  "customer_note",
  "dateTime",
  "jobType",
  "assignedTechnician",
  "job_status",
  "price",
  "source",
  "subSource",
  "vehicleMake",
  "vehicleModel",
  "vehicleYear",
  "licensePlate",
  "vinNumber",
  "task_description",
  "payment_method",
  "estimate",
  "technician_estimate",
];

function mergeJobQueries(base, extra) {
  if (!base || Object.keys(base).length === 0) return { ...extra };
  return { $and: [base, extra] };
}

function applyJobSearchToQuery(query, search) {
  if (!str(search).trim()) return query;
  const searchFilter = buildPrefixSearchFilter(search, {
    phoneField: "search_phone",
    nameField: "search_name",
    businessNameField: "businessName",
  });
  if (!searchFilter) return query;
  const term = str(search, { maxLength: 64 }).trim();
  const clauses = searchFilter.$or ? [...searchFilter.$or] : [searchFilter];
  if (term) {
    clauses.push({ job_reference: new RegExp(`^${escapeRegex(term)}`, "i") });
  }
  const searchClause = { $or: clauses };
  if (Object.keys(query).length) {
    return { $and: [query, searchClause] };
  }
  return searchClause;
}

// GET /api/jobs/stats — KPI counts for the job list (respects date/search filters)
async function getJobListStats(req, res) {
  try {
    const { search = "" } = req.query;
    const needsTechRoster = Boolean(
      str(req.query.technician).trim() || str(req.query.technicianId).trim()
    );
    const techRosterForFilter = needsTechRoster ? await getSlimTechnicianRoster() : [];

    // With no dates picked, every card is today's (owner, 3 Dec 2026): the
    // status cards and Unpaid count the jobs scheduled today, not all jobs.
    const scheduledDay = { start: startOfQatarDay(), end: endOfQatarDay() };
    const {
      query: baseQuery,
      filterKeyParts,
      scheduledDayApplied,
    } = buildAdminJobStatsBaseFilters(req.query, {
      techRoster: techRosterForFilter,
      scheduledDay,
    });
    const query = applyJobSearchToQuery({ ...baseQuery }, search);
    const hasDateFilter = Boolean(
      str(req.query.dateFrom).trim() || str(req.query.dateTo).trim()
    );
    const fromBounds = hasDateFilter
      ? qatarBoundsForCalendarDate(req.query.dateFrom)
      : null;
    const toBounds = hasDateFilter
      ? qatarBoundsForCalendarDate(req.query.dateTo)
      : null;
    const rangeStart = hasDateFilter
      ? (fromBounds && fromBounds.start) || (toBounds && toBounds.start) || startOfQatarDay()
      : startOfQatarDay();
    const rangeEnd = hasDateFilter
      ? (toBounds && toBounds.end) || (fromBounds && fromBounds.end) || endOfQatarDay()
      : endOfQatarDay();
    const { query: baseNoDates } = buildAdminJobStatsBaseFilters(
      { ...req.query, dateFrom: "", dateTo: "", timeFrom: "", timeTo: "" },
      { techRoster: techRosterForFilter }
    );
    const queryNoDates = applyJobSearchToQuery({ ...baseNoDates }, search);
    const dayKey = scheduledDayApplied ? `|day:${scheduledDay.start.toISOString()}` : "";
    const cacheKey = `clicks:admin:payload:job-stats:${str(search)}|${filterKeyParts.join(",")}${dayKey}`;

    const payload = await getCachedPayload(cacheKey, 15000, async () => {
      const kpiCtx = { rangeStart, rangeEnd };

      const countKpi = (kpi) => {
        const extra = kpiClause(kpi, kpiCtx);
        const base = TODAY_EVENT_KPIS.has(kpi) ? queryNoDates : query;
        const match = extra ? mergeJobQueries(base, extra) : base;
        return Job.countDocuments(match);
      };

      const [
        open,
        pending,
        assigned,
        accepted,
        enRoute,
        arrived,
        inProgress,
        ongoing,
        onHold,
        atGarage,
        returning,
        createdToday,
        completedToday,
        cancelledToday,
        unpaid,
        revenueToday,
      ] = await Promise.all([
        countKpi("open"),
        countKpi("pending"),
        countKpi("assigned"),
        countKpi("accepted"),
        countKpi("en_route"),
        countKpi("arrived"),
        countKpi("in_progress"),
        countKpi("ongoing"),
        countKpi("on_hold"),
        countKpi("at_garage"),
        countKpi("returning"),
        countKpi("createdToday"),
        countKpi("completedToday"),
        countKpi("cancelledToday"),
        countKpi("unpaid"),
        sumCompletedRevenue(
          Job,
          mergeJobQueries(
            queryNoDates,
            kpiClause("revenueToday", kpiCtx) || {}
          )
        ),
      ]);

      return {
        scopedByFilters: hasDateFilter || filterKeyParts.length > 0,
        scopedByDate: hasDateFilter,
        jobs: {
          total: createdToday,
          open,
          pending,
          assigned,
          accepted,
          enRoute,
          arrived,
          inProgress,
          ongoing,
          onHold,
          atGarage,
          returning,
          createdToday,
          completedToday,
          cancelledToday,
          cancelled: cancelledToday,
          unpaid,
        },
        earnings: {
          today: revenueToday,
          currency: require("../../../clicks-shared/utils/countryContext").currentCurrency("QAR"),
        },
      };
    });

    // Revenue is for admins: the website hides the card from dispatchers,
    // and the number no longer reaches their browser either.
    const { FULL_ACCESS } = require("../middleware/rbac");
    if (!FULL_ACCESS.has(req.user?.role) && payload && payload.earnings) {
      const { earnings, ...rest } = payload;
      return res.json(rest);
    }
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch job stats", error: err.message });
  }
}

// GET /api/jobs
async function getJobs(req, res) {
  try {
    const { page = 1, limit = 10, search = "" } = req.query;
    const limitNum = capAdminLimit(limit, 10, 100);

    const needsTechRoster = Boolean(
      str(req.query.technician).trim() || str(req.query.technicianId).trim()
    );
    const techRosterForFilter = needsTechRoster ? await getSlimTechnicianRoster() : [];

    // A tapped card lists what it counted: with no dates picked, today's jobs.
    // The plain list (no card) still shows every job.
    const scheduledDay = str(req.query.kpi).trim()
      ? { start: startOfQatarDay(), end: endOfQatarDay() }
      : null;
    const {
      query: filterQuery,
      filterKeyParts,
      hasListFilters,
      sort: listSort,
      scheduledDayApplied,
    } = buildAdminJobListFilters(req.query, {
      techRoster: techRosterForFilter,
      scheduledDay,
    });

    let query = { ...filterQuery };

    if (search) {
      query = applyJobSearchToQuery(query, search);
    }

    const hasFilter = Boolean(str(search).trim() || hasListFilters);
    const dayKey = scheduledDayApplied ? `|day:${scheduledDay.start.toISOString()}` : "";
    const countKey = `admin_jobs:${str(search)}|${filterKeyParts.join(",")}${dayKey}`;
    const skip = (page - 1) * limitNum;
    const cacheKey = `clicks:admin:payload:job-list:${page}:${limitNum}:${countKey}`;

    const started = Date.now();
    const payload = await getCachedPayload(cacheKey, 30000, async () => {
      const findStarted = Date.now();
      const listQuery = Job.find(query)
        .select(
          "job_reference clientName clientMobileNumber job_status inspection_fee hold_reason dateTime location location_label customer_note source subSource assignedTechnician legacyTechnicianName price jobType vehicleMake vehicleModel vehicleYear licensePlate business_id businessName insurer createdByTechnicianName payment_status createdAt completed_at cancelled_at assigned_at accepted_at en_route_at arrived_at started_at on_hold_at garage"
        )
        .sort(listSort || (hasFilter ? { createdAt: -1 } : { _id: -1 }))
        .skip(skip)
        .limit(limitNum)
        .lean();

      const countPromise = hasFilter
        ? cachedCount(Job, query, { ttlMs: 15000, key: countKey })
        : page === 1
          ? cachedCount(Job, query, { ttlMs: 15000, key: "admin_jobs_unfiltered" })
          : cachedCount(Job, query, { ttlMs: 15000, key: "admin_jobs_unfiltered" });

      const [jobs, total, techRoster, sourceRoster] = await Promise.all([
        listQuery,
        countPromise,
        getSlimTechnicianRoster(),
        getSourceRoster(),
      ]);
      const findMs = Date.now() - findStarted;
      const techById = technicianRosterMap(techRoster);
      const sourceById = sourceRosterMap(sourceRoster);

      console.log(
        JSON.stringify({
          msg: "getJobs_timing",
          findMs,
          hydrateMs: Date.now() - findStarted - findMs,
          n: jobs.length,
          hasFilter,
          page,
        })
      );

      return {
        jobs: jobs.map((job) => {
          const assigned = job.assignedTechnician
            ? techById.get(toId(job.assignedTechnician)) || null
            : null;
          const source = job.source
            ? sourceById.get(toId(job.source)) || job.source
            : job.source;
          const hydrated = {
            ...job,
            assignedTechnician: assigned,
            source,
          };
          return {
            ...hydrated,
            sourceDisplay: formatJobSourceLabel(hydrated),
          };
        }),
        total,
      };
    });
    console.log(
      JSON.stringify({
        msg: "getJobs_total",
        totalMs: Date.now() - started,
        n: Array.isArray(payload?.jobs) ? payload.jobs.length : 0,
      })
    );
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch jobs", error: err.message });
  }
}

// POST /api/jobs
async function createJob(req, res) {
  try {
    // Through the outbox (5 s timeout, retried; scenario 68).
    const notifyTechnicianFn = async (jobId) => {
      await postToTechApi("/api/sos/notify-technician", { job_id: String(jobId) });
    };

    const { populatedJob } = await createJobRecord(req.body, {
      notifyTechnicianFn: req.body.assignedTechnician
        ? notifyTechnicianFn
        : undefined,
      // SOS jobs: the dispatcher must hold the SOS claim (atomic link).
      adminId: req.user?.id || req.user?._id,
      country: req.country,
    });

    await recordAudit({
      req,
      action: "job.create",
      entityType: "job",
      entityId: populatedJob._id,
      changes: {
        clientName: serializeAuditValue(populatedJob.clientName),
        clientMobileNumber: serializeAuditValue(populatedJob.clientMobileNumber),
        job_status: serializeAuditValue(populatedJob.job_status),
        assignedTechnician: serializeAuditValue(populatedJob.assignedTechnician),
        price: serializeAuditValue(populatedJob.price),
        source: serializeAuditValue(populatedJob.source),
      },
    });
    // A job for a covered car is the insurer's case: it shows in its activity history.
    if (populatedJob.insurer?.insurer_id) {
      await require("../../../clicks-shared/services/insurerActivity").recordInsurerActivity(req, {
        insurerId: populatedJob.insurer.insurer_id,
        action: "case.opened_by_sanad",
        details: { plate: populatedJob.insurer.plate || "", service: populatedJob.jobType || "", covered: Boolean(populatedJob.insurer.covered) },
        target: { kind: "case", id: populatedJob._id, name: populatedJob.insurer.caseNumber || "" },
      });
    }

    res.status(201).json({
      message: "Job created successfully",
      job: populatedJob,
    });
  } catch (err) {
    console.error("Error creating job:", err);
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to create job",
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.job_id ? { job_id: err.job_id } : {}),
    });
  }
}

// GET /api/jobs/:id
async function getJobById(req, res) {
  try {
    const JobArchive = require("../../../clicks-shared/models/JobArchive");
    const { RepairProcedure, Receipt } = require("../../../clicks-shared/models");
    // The job, its repair lines and its receipt are asked for together, not
    // one after the other: each question is a round trip to the database.
    const validId = /^[0-9a-fA-F]{24}$/.test(String(req.params.id));
    const repairsPromise = validId
      ? RepairProcedure.find({ job_id: req.params.id })
          .populate("technician_id", "firstName lastName")
          .sort({ created_at: 1 })
          .exec()
      : Promise.resolve([]);
    const receiptPromise = validId
      ? Receipt.findOne({ job_id: req.params.id }).sort({ issued_at: -1 }).exec()
      : Promise.resolve(null);
    // Never an unhandled rejection if the job read fails first.
    repairsPromise.catch(() => {});
    receiptPromise.catch(() => {});
    let job = await Job.findById(req.params.id)
      .populate({
        path: "assignedTechnician",
        select: "firstName lastName phone currentStatus assignedVehicle currentLocation lastLocationAt",
        populate: {
          path: "assignedVehicle",
          select: "plateNumber make model year",
          populate: [
            { path: "make", select: "makeName" },
            { path: "model", select: "modelName" },
          ],
        },
      })
      .populate("customer_id")
      .populate({
        path: "customer_vehicle_id",
        select: "vehicle_make vehicle_model year plateNumber",
        populate: [
          { path: "vehicle_make", select: "makeName" },
          { path: "vehicle_model", select: "modelName" },
        ],
      })
      .populate("created_by_technician", "firstName lastName")
      .populate("source", "mainSourceName")
      .populate("lead_id", "internalNotes")
      .populate("reassignment_history.from_technician", "firstName lastName")
      .populate("reassignment_history.to_technician", "firstName lastName")
      .populate("reassignment_history.reassigned_by", "firstName lastName email")
      .lean();

    let archived = false;
    if (!job) {
      job = await JobArchive.findById(req.params.id)
        .populate({
          path: "assignedTechnician",
          select: "firstName lastName phone currentStatus assignedVehicle currentLocation lastLocationAt",
          populate: {
            path: "assignedVehicle",
            populate: [{ path: "make" }, { path: "model" }],
          },
        })
        .populate("customer_id")
        .populate({
          path: "customer_vehicle_id",
          populate: [{ path: "vehicle_make" }, { path: "vehicle_model" }],
        })
        .populate("created_by_technician", "firstName lastName")
        .populate("source", "mainSourceName")
        .populate("lead_id", "internalNotes");
      archived = Boolean(job);
    }

    if (!job) return res.status(404).json({ message: "Job not found" });

    const { computeJobPricing } = require("../../../clicks-shared/utils/jobPricing");
    const [repairs, receipt] = await Promise.all([repairsPromise, receiptPromise]);
    const pricing = computeJobPricing(job, repairs);

    const { addSASTokenIfNeeded } = require("../utils/sasHelper");
    const jobObj = job.toObject ? job.toObject() : { ...job };
    if (jobObj.customerSignatureUrl) {
      jobObj.customerSignatureUrl = addSASTokenIfNeeded(jobObj.customerSignatureUrl);
    }
    // A tow: the office's answers about permission, kept out of every other read.
    if (require("../../../clicks-shared/services/towPermission").appliesTo(jobObj.jobType)) {
      const row = await (archived ? JobArchive : Job)
        .findById(jobObj._id)
        .select("+towPermission")
        .populate("towPermission.recorded_by", "firstName lastName")
        .lean();
      const p = row?.towPermission || null;
      const by = p?.recorded_by;
      jobObj.towPermission = p
        ? { ...p, recorded_by: by ? `${by.firstName || ""} ${by.lastName || ""}`.trim() : "" }
        : null;
    }

    const isPaid = job.payment_status === "paid";
    const financials = {
      currentEstimate: pricing.total,
      totalCost: pricing.costTotal,
      serviceCharge: pricing.serviceCharge,
      currentProfit: pricing.profit,
      dispatcherEstimate: job.estimate ?? null,
      technicianEstimate: job.technician_estimate ?? null,
      isPaid,
      finalPrice: receipt?.total_amount ?? (isPaid ? pricing.total : null),
      basePrice: pricing.basePrice,
      repairsTotal: pricing.repairsTotal,
    };

    if (archived) jobObj.archived = true;
    // An insurer's case: the contract's promise, so the page can ask why a late one was late.
    if (jobObj.insurer?.insurer_id) {
      const Insurer = require("../../../clicks-shared/models/Insurer");
      const terms = await Insurer.findById(jobObj.insurer.insurer_id).select("responseTargetMinutes").lean().catch(() => null);
      jobObj.insurer = { ...jobObj.insurer, promise_minutes: Number(terms?.responseTargetMinutes) || 60 };
    }
    jobObj.sourceDisplay = formatJobSourceLabel(jobObj);

    res.json({ job: jobObj, repairs, financials, archived });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch job", error: err.message });
  }
}

/**
 * What the technician's app shows of a job that an office edit changed:
 * price, place (address and pin), status, issue and time.
 */
function technicianFacingChanges(before, after) {
  const time = (v) => (v ? new Date(v).getTime() : null);
  const pin = (job) => JSON.stringify(Array.from(job?.locationCoordinates?.coordinates || []));
  const changed = [];
  if (String(before.price ?? "") !== String(after.price ?? "")) changed.push("price");
  if (String(before.location || "") !== String(after.location || "")) changed.push("location");
  if (pin(before) !== pin(after)) changed.push("pin");
  if (before.job_status !== after.job_status) changed.push("job_status");
  if (String(before.issue || "") !== String(after.issue || "")) changed.push("issue");
  if (time(before.dateTime) !== time(after.dateTime)) changed.push("dateTime");
  return changed;
}

// PUT /api/jobs/:id
async function updateJob(req, res) {
  try {
    const { assignedTechnician, job_status } = req.body;
    const update = pick(req.body, ADMIN_EDITABLE_JOB_FIELDS);

    // Get the current job to check if technician is being newly assigned
    const currentJob = await Job.findById(req.params.id).populate("source", "mainSourceName");
    if (!currentJob) {
      return res.status(404).json({ message: "Job not found" });
    }

    // Terminal transitions have dedicated endpoints that run the shared
    // services (SOS outcome, ServiceRequest state, notifications, refund
    // decision). A generic PUT skipped all of that (scenarios 50, 51).
    if (
      (job_status === "cancelled" || job_status === "completed") &&
      job_status !== currentJob.job_status
    ) {
      return res.status(400).json({
        message:
          job_status === "cancelled"
            ? "Use POST /api/jobs/:id/cancel to cancel a job"
            : "Use POST /api/jobs/:id/complete to complete a job",
        code: "USE_DEDICATED_ENDPOINT",
      });
    }

    // Location is frozen once the job is completed (the visit already happened).
    // Every other status — including cancelled and on_hold — stays editable.
    if (
      Object.prototype.hasOwnProperty.call(req.body, "location") &&
      currentJob.job_status === "completed"
    ) {
      return res
        .status(400)
        .json({ message: "Cannot change location on a completed job" });
    }

    const priorTechId = currentJob.assignedTechnician
      ? String(currentJob.assignedTechnician._id || currentJob.assignedTechnician)
      : "";
    const nextTechRaw = Object.prototype.hasOwnProperty.call(req.body, "assignedTechnician")
      ? req.body.assignedTechnician
      : undefined;
    if (nextTechRaw !== undefined && priorTechId) {
      const nextTechId = nextTechRaw ? String(nextTechRaw) : "";
      if (nextTechId !== priorTechId) {
        return res.status(400).json({
          message:
            "Use POST /api/jobs/:id/reassign to move this job to another technician",
        });
      }
    }

    if (isSourceLockedJob(currentJob)) {
      const sourceTouched = Object.prototype.hasOwnProperty.call(req.body, "source");
      const subSourceTouched = Object.prototype.hasOwnProperty.call(req.body, "subSource");
      if (sourceTouched || subSourceTouched) {
        const currentSourceId = String(currentJob.source?._id || currentJob.source || "");
        const nextSourceId = sourceTouched ? String(req.body.source || "") : currentSourceId;
        const currentSubSource = currentJob.subSource || "";
        const nextSubSource = subSourceTouched ? String(req.body.subSource || "") : currentSubSource;
        const sourceChanged = sourceTouched && nextSourceId !== currentSourceId;
        const subSourceChanged = subSourceTouched && nextSubSource !== currentSubSource;
        if (sourceChanged || subSourceChanged) {
          return res.status(403).json({
            message: "Source cannot be changed for jobs created via Technician App or Business Portal",
          });
        }
      }
      delete update.source;
      delete update.subSource;
    }

    // If technician is being assigned and job was pending, update status to "assigned"
    const isNewTechnicianAssignment = assignedTechnician && 
      !currentJob.assignedTechnician && 
      currentJob.job_status === "pending";
    
    if (isNewTechnicianAssignment) {
      // An SOS job held for its inspection fee is given out by the fee flow
      // (paid → assigned, or "Confirm without payment"). Picking a technician
      // here used to skip the fee: the customer kept being asked to pay and
      // the fee never expired (dispatcher QA, 28 Nov).
      if (currentJob.inspection_fee?.status === "due") {
        return res.status(409).json({
          message:
            "This SOS is waiting for the inspection fee. Wait for the customer to pay, or use \"Confirm without payment\".",
          code: "INSPECTION_FEE_DUE",
        });
      }
      update.job_status = "assigned";
      update.assigned_at = new Date();
    }

    if (job_status === "on_hold" && currentJob.job_status !== "on_hold") {
      return res.status(400).json({
        message: "Use POST /api/jobs/:id/hold with a required reason",
      });
    }
    if (
      currentJob.job_status === "on_hold" &&
      job_status &&
      job_status !== "on_hold" &&
      job_status !== "cancelled"
    ) {
      return res.status(400).json({
        message: "Use POST /api/jobs/:id/resume to leave hold",
      });
    }

    // What an office edit may not do (dispatcher QA, 28 Nov). The website
    // never sends these; they were reachable by calling the API directly.
    const { FULL_ACCESS } = require("../middleware/rbac");
    const isFullAdmin = FULL_ACCESS.has(req.user?.role);
    const has = (key) => Object.prototype.hasOwnProperty.call(req.body, key);
    const PAID_STATES = ["paid", "partially_refunded", "refunded"];
    if (has("job_status") && job_status !== currentJob.job_status) {
      // Steps have their own buttons (assign, hold, resume, cancel, complete)
      // that tell the technician and the customer; a bare status write skips
      // all of that. Admins keep it for repairs, never out of a finished job.
      if (!isFullAdmin) {
        return res.status(403).json({
          message: "Change the job's status with its own buttons (assign, hold, resume, cancel, complete)",
          code: "STATUS_EDIT_FORBIDDEN",
        });
      }
      if (["completed", "cancelled"].includes(currentJob.job_status)) {
        return res.status(409).json({
          message: `A ${currentJob.job_status} job cannot be reopened`,
          code: "JOB_FINISHED",
        });
      }
      const needsTech = ["assigned", "accepted", "en_route", "arrived", "in_progress"];
      const techAfter = has("assignedTechnician") ? req.body.assignedTechnician : currentJob.assignedTechnician;
      if (needsTech.includes(job_status) && !techAfter) {
        return res.status(400).json({
          message: "Assign a technician first",
          code: "NO_TECHNICIAN",
        });
      }
    }
    if (has("price") && String(req.body.price ?? "") !== String(currentJob.price ?? "")) {
      const nextPrice = req.body.price === null || req.body.price === "" ? null : Number(req.body.price);
      if (nextPrice !== null && (!Number.isFinite(nextPrice) || nextPrice < 0)) {
        return res.status(400).json({ message: "Price must be a number of 0 or more", code: "PRICE_INVALID" });
      }
      // A paid job's price is what the customer paid and what the receipt
      // says; moving it rewrote revenue behind finance's back.
      if (PAID_STATES.includes(currentJob.payment_status)) {
        return res.status(409).json({
          message: "This job is paid, so its price can no longer change",
          code: "PRICE_LOCKED_PAID",
        });
      }
      if (currentJob.price_locked) {
        return res.status(409).json({
          message: "A card payment is in progress for this job; its price is locked",
          code: "PRICE_LOCKED",
        });
      }
      if (currentJob.job_status === "completed" && !isFullAdmin) {
        return res.status(403).json({
          message: "Only an admin can change the price of a completed job",
          code: "PRICE_EDIT_FORBIDDEN",
        });
      }
    }
    if (has("payment_method") && String(req.body.payment_method ?? "") !== String(currentJob.payment_method ?? "")) {
      // How the customer paid decides what the technician owes in cash.
      if (!isFullAdmin) {
        return res.status(403).json({
          message: "Only an admin can change how a job was paid",
          code: "PAYMENT_EDIT_FORBIDDEN",
        });
      }
      if (PAID_STATES.includes(currentJob.payment_status)) {
        return res.status(409).json({
          message: "This job is paid; change the payment through finance",
          code: "PAYMENT_LOCKED",
        });
      }
    }
    // Why an insurer's case arrived after the contract's promise: shown to the
    // insurer on its monthly report. Admins and dispatchers only, insurer cases only.
    if (has("insurer_late_reason")) {
      if (!isFullAdmin && req.user?.role !== "Job Dispatcher") {
        return res.status(403).json({
          message: "Only an admin or a dispatcher can give the reason a case ran late",
          code: "LATE_REASON_FORBIDDEN",
        });
      }
      if (!currentJob.insurer?.insurer_id) {
        return res.status(400).json({ message: "This job is not an insurer's case", code: "NOT_INSURER_CASE" });
      }
      const raw = req.body.insurer_late_reason;
      if (raw != null && typeof raw !== "string") {
        return res.status(400).json({ message: "The reason is text", code: "LATE_REASON_INVALID" });
      }
      const reason = String(raw || "").replace(/\s+/g, " ").trim();
      if (reason.length > 200) {
        return res.status(400).json({ message: "Keep the reason to 200 characters or fewer", code: "LATE_REASON_TOO_LONG" });
      }
      update["insurer.late_reason"] = reason;
    }
    // A tow: who allowed it, was anyone hurt, did the police release the car.
    const tow = require("../../../clicks-shared/services/towPermission");
    const towJobType = update.jobType || currentJob.jobType;
    let towBefore = null;
    if (has("tow_permission") || (job_status === "in_progress" && currentJob.job_status !== "in_progress")) {
      towBefore = (await Job.findById(currentJob._id).select("+towPermission").lean())?.towPermission || null;
    }
    if (has("tow_permission")) {
      if (!tow.appliesTo(towJobType)) {
        return res.status(400).json({ message: "This job is not a tow", code: "NOT_A_TOW" });
      }
      if (["cancelled", "completed"].includes(currentJob.job_status)) {
        return res.status(409).json({ message: `This job is ${currentJob.job_status}; its towing answers are closed`, code: "TOW_PERMISSION_CLOSED" });
      }
      try {
        update.towPermission = tow.cleanAnswers(req.body.tow_permission, {
          before: towBefore,
          adminId: req.user?.id || req.user?._id,
        });
      } catch (towErr) {
        if (towErr.code !== "TOW_PERMISSION_INVALID") throw towErr;
        return res.status(400).json({ message: towErr.message, code: towErr.code });
      }
      if (!update.towPermission) delete update.towPermission;
    }
    if (job_status === "in_progress" && currentJob.job_status !== "in_progress") {
      const stop = tow.towStopReason({ jobType: towJobType, towPermission: update.towPermission || towBefore });
      if (stop) return res.status(409).json({ message: stop, code: "TOW_NOT_ALLOWED" });
    }

    // Cancellation is rejected above (POST /api/jobs/:id/cancel owns it);
    // kept as a constant so the audit split below stays unchanged.
    const isBeingCancelled = false;

    // If admin edits customer/vehicle fields after a signature, invalidate it
    const signedFields = [
      "clientName",
      "clientMobileNumber",
      "clientEmail",
      "vehicleMake",
      "vehicleModel",
      "vehicleYear",
      "licensePlate",
      "vinNumber",
      "issue",
      "location",
    ];
    // Only a real change voids the customer's signature: a form that sends a
    // field back as it was (Edit Job sends every field) must not.
    const sameValue = (f) => {
      const next = req.body[f];
      const prev = currentJob[f];
      if (f === "vehicleYear") return Number(next || 0) === Number(prev || 0);
      return String(next ?? "").trim() === String(prev ?? "").trim();
    };
    const touchesSigned =
      currentJob.customerSignatureUrl &&
      signedFields.some((f) => Object.prototype.hasOwnProperty.call(req.body, f) && !sameValue(f));
    if (touchesSigned) {
      update.customerSignatureUrl = "";
      update.customerSignedAt = null;
      update.customerSignatureInvalidatedAt = new Date();
    }

    // A form that sends the place back unchanged (Edit Job sends every field)
    // must not re-read it or wipe the words beside the pin.
    if (
      Object.prototype.hasOwnProperty.call(req.body, "location") &&
      String(req.body.location ?? "").trim() === String(currentJob.location ?? "").trim()
    ) {
      delete update.location;
    }
    if (Object.prototype.hasOwnProperty.call(update, "location")) {
      const locationStr = String(req.body.location).trim();
      const resolved = await resolveJobLocationDetailedRequired(locationStr);
      update.location =
        formatGeoPointAsLocationString(resolved.geo) || locationStr;
      update.locationCoordinates = resolved.geo;
      // The words beside the pin follow the new place: an old label (an
      // SOS's typed note, the previous address) would now point elsewhere.
      if (!Object.prototype.hasOwnProperty.call(req.body, "location_label")) {
        update.location_label = resolved.label || "";
      }
    }
    if (Object.prototype.hasOwnProperty.call(update, "location_label")) {
      update.location_label = String(update.location_label ?? "").trim().slice(0, 500);
    }
    if (Object.prototype.hasOwnProperty.call(update, "customer_note")) {
      update.customer_note = String(update.customer_note ?? "").trim().slice(0, 500);
    }

    if (
      update.issue != null ||
      update.vehicleMake != null ||
      update.vehicleModel != null ||
      update.jobType != null ||
      update.licensePlate != null
    ) {
      const cleaned = {
        issue: update.issue != null ? update.issue : currentJob.issue,
        vehicleMake: update.vehicleMake != null ? update.vehicleMake : currentJob.vehicleMake,
        vehicleModel: update.vehicleModel != null ? update.vehicleModel : currentJob.vehicleModel,
        vehicleYear: update.vehicleYear != null ? update.vehicleYear : currentJob.vehicleYear,
        jobType: update.jobType != null ? update.jobType : currentJob.jobType,
        licensePlate: update.licensePlate != null ? update.licensePlate : currentJob.licensePlate,
      };
      applyCanonicalJobFields(cleaned);
      if (update.issue != null) update.issue = cleaned.issue;
      if (update.vehicleMake != null || update.vehicleModel != null) {
        update.vehicleMake = cleaned.vehicleMake;
        update.vehicleModel = cleaned.vehicleModel;
        if (cleaned.vehicleYear != null) update.vehicleYear = cleaned.vehicleYear;
      }
      if (update.jobType != null) update.jobType = cleaned.jobType;
      if (update.licensePlate != null) update.licensePlate = cleaned.licensePlate;
    }

    if (
      Object.prototype.hasOwnProperty.call(req.body, "clientName") ||
      Object.prototype.hasOwnProperty.call(req.body, "clientMobileNumber")
    ) {
      const merged = {
        clientName: Object.prototype.hasOwnProperty.call(req.body, "clientName")
          ? req.body.clientName
          : currentJob.clientName,
        clientMobileNumber: Object.prototype.hasOwnProperty.call(req.body, "clientMobileNumber")
          ? req.body.clientMobileNumber
          : currentJob.clientMobileNumber,
      };
      Object.assign(update, computeJobSearchFields(merged));
    }

    // $unset cannot be mixed into findByIdAndUpdate plain update object alongside other fields
    // when using a spread of req.body — handle via separate update if needed.
    let job;
    if (update.$unset) {
      const { $unset, ...setFields } = update;
      job = await Job.findByIdAndUpdate(
        req.params.id,
        { $set: setFields, $unset },
        { new: true, runValidators: true }
      )
        .populate('assignedTechnician', 'firstName lastName phone')
        .populate('source', 'mainSourceName');
    } else {
      // A first assignment only lands on a job that is still waiting: two
      // dispatchers picking different technicians at the same moment must not
      // both ring a technician.
      const filter = isNewTechnicianAssignment
        ? { _id: req.params.id, job_status: "pending", assignedTechnician: null }
        : { _id: req.params.id };
      job = await Job.findOneAndUpdate(filter, update, { new: true, runValidators: true })
        .populate('assignedTechnician', 'firstName lastName phone')
        .populate('source', 'mainSourceName');
      if (!job && isNewTechnicianAssignment) {
        return res.status(409).json({
          message: "Another dispatcher assigned this job a moment ago. Refresh to see who.",
          code: "JOB_ALREADY_ASSIGNED",
        });
      }
    }

    // A dealership's new car had no plate: the one the office recorded goes on its cover (never throws).
    if (job && update.licensePlate != null) {
      await require("../../../clicks-shared/services/dealerCover").recordPlateFromJob(job);
    }

    // A later first assignment of an SOS job: the SOS record names the
    // technician too (it stayed empty when the job was made without one).
    if (isNewTechnicianAssignment && job?.sos_request_id && job.assignedTechnician) {
      try {
        await SOSRequest.updateOne(
          { _id: job.sos_request_id },
          { $set: { assigned_technician: job.assignedTechnician._id || job.assignedTechnician } }
        );
      } catch (sosErr) {
        console.error("[updateJob] SOS technician sync failed:", sosErr.message);
      }
    }

    // Confirmed without the card payment before a technician was chosen:
    // the fee goes on the bill now that there is one (it was never added).
    if (
      isNewTechnicianAssignment &&
      job?.assignedTechnician &&
      job.inspection_fee?.collect_on_site &&
      !job.inspection_fee?.on_site_line_at
    ) {
      try {
        const { addOnSiteLine } = require("../../../clicks-shared/services/inspectionFee");
        await addOnSiteLine(job, job.assignedTechnician._id || job.assignedTechnician);
      } catch (feeErr) {
        console.error("[updateJob] inspection fee line failed:", feeErr.message);
      }
    }

    const becameCompleted =
      job_status === "completed" && currentJob.job_status !== "completed";
    if (becameCompleted) {
      try {
        const { accruePartnerFromCompletedJob } = require("../../../clicks-shared/services/partnerService");
        await accruePartnerFromCompletedJob(job);
      } catch (partnerErr) {
        console.error("Partner accrual failed:", partnerErr.message);
      }
    }
    
    // Notify technician if newly assigned
    if (isNewTechnicianAssignment && assignedTechnician) {
      await postToTechApi("/api/sos/notify-technician", { job_id: job._id.toString() });
    } else if (job?.assignedTechnician) {
      // The technician's app shows the job: a change it shows is told at
      // once, so the app reads the job again. Other edits are not.
      const changed = technicianFacingChanges(currentJob, job);
      if (changed.length) await tellTechnicianJobChanged(job, `edited:${changed.join(",")}`);
    }

    // Diff like against like: `job` comes back with assignedTechnician populated
    // while `currentJob` holds a raw ObjectId, which otherwise reports a phantom
    // technician reassignment on every update.
    const jobForDiff = job && typeof job.toObject === "function" ? job.toObject() : job;
    if (jobForDiff && jobForDiff.assignedTechnician && jobForDiff.assignedTechnician._id) {
      jobForDiff.assignedTechnician = jobForDiff.assignedTechnician._id;
    }
    const allChanges = computeJobChanges(currentJob, jobForDiff);
    const dispatchKeys = [
      "assignedTechnician",
      "job_status",
      "assigned_at",
    ];
    const cancelKeys = ["job_status", "cancelled_at"];

    if (isBeingCancelled) {
      const cancelChanges = {};
      for (const key of cancelKeys) {
        if (allChanges[key]) cancelChanges[key] = allChanges[key];
      }
      await recordAudit({
        req,
        action: "job.cancel",
        entityType: "job",
        entityId: job._id,
        changes: cancelChanges,
      });
    }

    if (isNewTechnicianAssignment) {
      const dispatchChanges = {};
      for (const key of dispatchKeys) {
        if (allChanges[key]) dispatchChanges[key] = allChanges[key];
      }
      await recordAudit({
        req,
        action: "job.dispatch",
        entityType: "job",
        entityId: job._id,
        changes: dispatchChanges,
      });
    }

    let updateChanges = { ...allChanges };
    if (update.towPermission) {
      const said = (p) => (p ? { allowed: p.allowed, allowed_by: p.allowed_by, hurt: p.hurt, police_released: p.police_released } : null);
      updateChanges.towPermission = { from: said(towBefore), to: said(update.towPermission) };
    }
    if (isBeingCancelled) {
      updateChanges = omitChangeKeys(updateChanges, cancelKeys);
    }
    if (isNewTechnicianAssignment) {
      updateChanges = omitChangeKeys(updateChanges, dispatchKeys);
    }

    if (Object.keys(updateChanges).length > 0) {
      await recordAudit({
        req,
        action: "job.update",
        entityType: "job",
        entityId: job._id,
        changes: updateChanges,
      });
    }

    res.json({ job, signatureCleared: Boolean(touchesSigned) });

  } catch (err) {
    // runValidators surfaces bad enums/casts as ValidationError/CastError —
    // that is a bad request, not a server fault.
    if (err.status === 400) {
      return res.status(400).json({ message: err.message, error: err.message });
    }
    if (err.name === "ValidationError" || err.name === "CastError") {
      return res.status(400).json({ message: "Invalid job update", error: err.message });
    }
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update job", error: err.message });
  }
}

// POST /api/jobs/:id/cancel
//
// Dispatcher cancel (scenarios 50, 51). Runs the shared cancel service — the
// same one the customer and technician paths use — so the SOS outcome, the
// ServiceRequest state and the technician's presence are all updated, then
// tells the customer and technician through the customer/tech API.
// A PAID job needs { refund: "full"|"partial"|"none", refund_amount?, reason }.
async function cancelJobByAdmin(req, res) {
  try {
    const { cancelJob } = require("../../../clicks-shared/services/cancelJob");
    const { callInternalNotify } = require("../../../clicks-shared/services/jobReassign");
    const body = req.body || {};
    const reason = str(body.reason, { maxLength: 500 }).trim();
    if (!reason) {
      return res.status(400).json({
        message: "A cancellation reason is required",
        code: "CANCEL_REASON_REQUIRED",
      });
    }
    const refundDecision = str(body.refund || body.refund_decision, { maxLength: 16 }).trim();
    // Refund decisions move money: Super Admin / Admin only. Without one the
    // service refuses a paid job, so dispatchers can't cancel paid jobs.
    const { FULL_ACCESS } = require("../middleware/rbac");
    if (refundDecision && !FULL_ACCESS.has(req.user?.role)) {
      return res.status(403).json({
        message: "Only an Admin can cancel a paid job with a refund decision",
        code: "REFUND_DECISION_FORBIDDEN",
      });
    }

    const result = await cancelJob({
      jobId: req.params.id,
      actor: "admin",
      actorId: req.user?.id || req.user?._id,
      reason,
      refund: refundDecision
        ? {
            decision: refundDecision,
            amount: body.refund_amount,
            reason: str(body.refund_reason, { maxLength: 1000 }).trim() || reason,
          }
        : undefined,
    });

    if (result.alreadyCancelled) {
      return res.json({
        message: "Job already cancelled",
        job: result.job,
        already_cancelled: true,
      });
    }

    // cancelJob already told the customer (notifyCustomer -> outbox). The
    // tech API still tells the technician and refreshes the Live Map.
    await callInternalNotify("/api/sos/notify-job-cancelled", {
      job_id: String(result.job._id),
      customer_id: result.job.customer_id ? String(result.job.customer_id) : null,
      technician_id: result.technicianId,
      technician_status: result.technicianNextStatus,
      payload: result.payload,
    });

    await recordAudit({
      req,
      action: "job.cancel",
      entityType: "job",
      entityId: result.job._id,
      changes: {
        job_status: { from: result.before.job_status, to: "cancelled" },
        cancelled_at: { from: null, to: serializeAuditValue(result.job.cancelled_at) },
        cancellation_reason: { from: "", to: reason },
        ...(result.refund
          ? {
              refund_decision: { from: null, to: result.refund.decision },
              refund_amount: { from: null, to: result.refund.amount },
              refund_reason: { from: "", to: result.refund.reason },
            }
          : {}),
      },
    });

    const job = await Job.findById(result.job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");
    res.json({
      message: "Job cancelled",
      job,
      refund: result.refund || null,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("Admin cancel failed:", err);
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to cancel job",
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
  }
}

// POST /api/jobs/:id/reassign
async function reassignJob(req, res) {
  try {
    const technicianId = req.body?.technician_id || req.body?.technicianId;
    const reason = req.body?.reason;
    const reasonNote = req.body?.reason_note || req.body?.reasonNote || "";

    const result = await reassignJobRecord({
      jobId: req.params.id,
      technicianId,
      reason,
      reasonNote,
      adminId: req.user?.id || req.user?._id,
      // What the dispatcher's window showed, and their "yes, take it" when
      // the technician was already on the way (12 Dec 2026).
      expectedTechnicianId: req.body?.expected_technician_id,
      confirmOnTheWay: req.body?.confirm_on_the_way === true,
    });

    const job = await Job.findById(result.job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("reassignment_history.from_technician", "firstName lastName")
      .populate("reassignment_history.to_technician", "firstName lastName")
      .populate("source", "mainSourceName");

    await recordAudit({
      req,
      action: "job.reassign",
      entityType: "job",
      entityId: job._id,
      changes: {
        from_technician: serializeAuditValue(result.fromTechnicianId),
        to_technician: serializeAuditValue(result.toTechnicianId),
        reason: serializeAuditValue(result.reason),
        reason_note: serializeAuditValue(result.reasonNote),
        from_status: result.fromStatus,
        on_the_way_confirmed: Boolean(result.onTheWayConfirmed),
        job_reference: job.job_reference || "",
      },
    });

    res.json({
      message: "Job reassigned successfully",
      job,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to reassign job",
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
  }
}

// GET /api/jobs/inspection-fee/setting
/** Whether the SOS inspection fee is on, for the dispatch form. */
function getInspectionFeeSetting(_req, res) {
  const { feeSetting } = require("../../../clicks-shared/services/inspectionFee");
  const setting = feeSetting();
  res.json({
    enabled: setting.enabled,
    amount: setting.amount,
    pay_minutes: setting.payMinutes,
  });
}

// POST /api/jobs/:id/inspection-fee/waive
/**
 * Dispatch confirms a job that is waiting for the SOS inspection fee without
 * the card payment (a real emergency, the customer has no card). A reason is
 * required. By default the fee goes on the bill and is collected on site.
 */
async function waiveInspectionFee(req, res) {
  try {
    const { waiveFee } = require("../../../clicks-shared/services/inspectionFee");
    // Owner's rule (20 Nov): a fee confirmed without the card payment is
    // collected on site. Forgiving it outright is for admins only; a
    // dispatcher's "untick" no longer drops QAR 100 (dispatcher QA, 28 Nov).
    const { FULL_ACCESS } = require("../middleware/rbac");
    const collectOnSite = FULL_ACCESS.has(req.user?.role)
      ? req.body?.collect_on_site !== false
      : true;
    const result = await waiveFee({
      jobId: req.params.id,
      adminId: req.user?.id || req.user?._id,
      reason: req.body?.reason,
      collectOnSite,
    });
    if (result.assigned) {
      try {
        await postToTechApi("/api/sos/notify-technician", { job_id: String(result.job._id) });
      } catch (e) {
        console.error("Failed to notify technician:", e.message);
      }
    }
    await recordAudit({
      req,
      action: "job.inspection_fee.waive",
      entityType: "job",
      entityId: result.job._id,
      changes: {
        reason: serializeAuditValue(String(req.body?.reason || "").trim()),
        collect_on_site: serializeAuditValue(collectOnSite),
        assigned: serializeAuditValue(result.assigned),
      },
    });
    const job = await Job.findById(result.job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");
    res.json({
      message: result.assigned
        ? "Job confirmed and technician assigned"
        : "Job confirmed. Assign a technician.",
      job,
      assigned: result.assigned,
      reason: result.reason,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to confirm the job",
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
  }
}

/** A deleted job in one of these kept its technician busy (or held for them). */
const DELETE_FREES_TECHNICIAN_STATUSES = [
  "accepted",
  "en_route",
  "arrived",
  "in_progress",
  "on_hold",
];
/** ...and these are open on the technician's phone (assigned: still ringing). */
const DELETE_CANCELS_ON_PHONE_STATUSES = ["assigned", ...DELETE_FREES_TECHNICIAN_STATUSES];

// DELETE /api/jobs/:id
/**
 * Soft delete: the job moves to the archive collection (still readable via
 * GET /api/jobs/:id) with deleted_at/deleted_by, instead of being destroyed.
 * Refused once money is involved — a paid or refunded job, or one with a card
 * checkout still open, stays in the books; cancel or refund it instead.
 */
async function deleteJob(req, res) {
  try {
    const { PaymentAttempt } = require("../../../clicks-shared/models");
    const JobArchive = require("../../../clicks-shared/models/JobArchive");
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    if (["paid", "partially_refunded", "refunded"].includes(job.payment_status)) {
      return res.status(409).json({
        message: "A paid job cannot be deleted. Cancel or refund it instead.",
        code: "JOB_PAID",
      });
    }
    const moneyAttempt = await PaymentAttempt.exists({
      job_id: job._id,
      status: { $in: ["pending", "paid", "partially_refunded", "refunded"] },
    });
    if (moneyAttempt) {
      return res.status(409).json({
        message: "This job has a card payment on record and cannot be deleted.",
        code: "JOB_HAS_PAYMENT",
      });
    }

    const archived = job.toObject();
    archived.deleted_at = new Date();
    archived.deleted_by = req.user?.id || null;
    const session = await Job.db.startSession();
    try {
      await session.withTransaction(async () => {
        await JobArchive.create([archived], { session });
        await Job.deleteOne({ _id: job._id }, { session });
      });
    } catch (txnErr) {
      const { isReplicaSetTransactionError } = require("../../../clicks-shared/utils/mongoTransactions");
      if (!isReplicaSetTransactionError(txnErr)) throw txnErr;
      await JobArchive.create(archived);
      await Job.deleteOne({ _id: job._id });
    } finally {
      await session.endSession();
    }

    // The technician's phone may still hold this job. One that kept them
    // busy frees them by the rule a cancel uses (cancelJob:
    // resolveTechnicianStatusAfterJob + setTechnicianStatus, here through
    // applyAdminTechnicianPresence), and every open one is cancelled on the
    // phone with the event a cancel sends (jobCancelled, through the same
    // tech-API route the office cancel uses). Any other is just read again.
    const technicianId = job.assignedTechnician ? String(job.assignedTechnician) : null;
    if (technicianId) {
      if (DELETE_CANCELS_ON_PHONE_STATUSES.includes(job.job_status)) {
        const technicianStatus = DELETE_FREES_TECHNICIAN_STATUSES.includes(job.job_status)
          ? await applyAdminTechnicianPresence(technicianId, job._id)
          : null;
        await postToTechApi("/api/sos/notify-job-cancelled", {
          job_id: String(job._id),
          technician_id: technicianId,
          technician_status: technicianStatus,
          payload: {
            reason: "Job removed by the office",
            cancelled_by: "admin",
            cancelled_at: archived.deleted_at,
            deleted: true,
          },
        });
      }
      await tellTechnicianJobChanged(job, "deleted");
    }

    await recordAudit({
      req,
      action: "job.delete",
      entityType: "job",
      entityId: job._id,
      changes: {
        clientName: serializeAuditValue(job.clientName),
        clientMobileNumber: serializeAuditValue(job.clientMobileNumber),
        job_status: serializeAuditValue(job.job_status),
        assignedTechnician: serializeAuditValue(job.assignedTechnician),
        soft_deleted: true,
      },
    });

    res.json({ message: "Job deleted", archived: true });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to delete job", error: err.message });
  }
}

// GET /api/jobs/:id/repairs
async function getJobRepairs(req, res) {
  try {
    const { RepairProcedure } = require("../../../clicks-shared/models");
    const repairs = await RepairProcedure.find({ job_id: req.params.id })
      .populate('technician_id', 'firstName lastName')
      .sort({ created_at: 1 });
    res.json({ repairs });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to get repairs", error: err.message });
  }
}

// POST /api/jobs/import — bulk import historical jobs from XLSX
async function importJobs(req, res) {
  try {
    if (!req.file?.buffer) {
      return res.status(400).json({ message: "No Excel file uploaded. Use form field 'file'." });
    }

    const workbook = xlsx.read(req.file.buffer, { type: "buffer", cellDates: true });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return res.status(400).json({ message: "Excel file has no sheets" });
    }
    const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: null });
    if (!rows.length) {
      return res.status(400).json({ message: "Excel sheet is empty" });
    }

    // Optional preview-only mode (map first N rows without writing)
    if (req.query.preview === "1" || req.query.preview === "true") {
      const previewLimit = Math.min(Number(req.query.limit) || 10, 50);
      const preview = [];
      for (let i = 0; i < Math.min(rows.length, previewLimit); i++) {
        const { doc, error, techName } = mapHistoricalRow(rows[i]);
        preview.push({
          row: i + 2,
          legacy_id: rows[i]?.id ?? null,
          techName,
          error,
          mapped: doc
            ? {
                clientName: doc.clientName,
                clientMobileNumber: doc.clientMobileNumber,
                issue: doc.issue,
                location: doc.location,
                dateTime: doc.dateTime,
                jobType: doc.jobType,
                job_status: doc.job_status,
                price: doc.price,
                payment_method: doc.payment_method || null,
                vehicleModel: doc.vehicleModel,
                licensePlate: doc.licensePlate,
              }
            : null,
        });
      }
      return res.json({ totalRows: rows.length, preview });
    }

    const result = await importHistoricalJobs({
      Job,
      Source,
      Technician,
      rows,
      country: req.country,
    });

    res.json({
      message: "Import completed",
      totalRows: rows.length,
      imported: result.imported,
      skipped: result.skipped,
      errors: result.errors.slice(0, 100),
      errorCount: result.errors.length,
    });
  } catch (err) {
    console.error("Job import failed:", err);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to import jobs", error: err.message });
  }
}

async function applyAdminTechnicianPresence(technicianId, excludeJobId, forceOnJob = false) {
  if (!technicianId) return;
  const nextStatus = forceOnJob
    ? "On Job"
    : await resolveTechnicianStatusAfterJob(technicianId, excludeJobId);
  await setTechnicianStatus(technicianId, nextStatus);
  return nextStatus;
}

// POST /api/jobs/:id/hold
async function holdJob(req, res) {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    clearPendingHoldRequest(job, { adminId: req.user?.id });

    await putJobOnHold(job, {
      reason: req.body?.reason,
      scheduledReturnAt: req.body?.scheduled_return_at,
      heldBy: "admin",
    });

    await applyAdminTechnicianPresence(job.assignedTechnician, job._id);

    if (job.customer_id) {
      await notifyCustomerSafe(job.customer_id, "jobOnHold", holdCustomerPayload(job));
    }
    await tellTechnicianJobChanged(job, "held");

    await recordAudit({
      req,
      action: "job.hold",
      entityType: "job",
      entityId: job._id,
      changes: {
        job_status: serializeAuditValue("on_hold"),
        hold_reason: serializeAuditValue(job.hold_reason),
        status_before_hold: serializeAuditValue(job.status_before_hold),
      },
    });

    const populated = await Job.findById(job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");

    res.json({
      message: "Job put on hold",
      job: populated,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to put job on hold",
      error: err.message,
    });
  }
}

/**
 * Tells the technician's app that the office changed their job, so it reads
 * the job again at once (a hold approved or refused, a job taken off hold).
 * Through the outbox like every call to the technician API: never fails the
 * office's own action. The promise it returns never rejects, and every caller
 * awaits it: the notice is sent before the office gets its answer, as the
 * cancel's is, and never at the same time as the customer's own notice.
 */
function tellTechnicianJobChanged(job, reason) {
  const technician = job?.assignedTechnician?._id || job?.assignedTechnician;
  if (!technician) return Promise.resolve();
  return Promise.resolve()
    .then(() =>
      postToTechApi("/api/sos/notify-job-updated", {
        job_id: String(job._id),
        technician_id: String(technician),
        reason,
      })
    )
    .catch(() => {});
}

// POST /api/jobs/:id/resume
async function resumeJob(req, res) {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    assertCanResume(job);
    await resumeJobFromHold(job);

    const restoredBusy = TECH_BUSY_JOB_STATUSES.includes(job.job_status);
    await applyAdminTechnicianPresence(job.assignedTechnician, job._id, restoredBusy);
    await tellTechnicianJobChanged(job, "resumed");

    if (job.customer_id) {
      await notifyCustomerSafe(job.customer_id, "jobResumed", resumeCustomerPayload(job));
    }

    await recordAudit({
      req,
      action: "job.resume",
      entityType: "job",
      entityId: job._id,
      changes: {
        job_status: serializeAuditValue(job.job_status),
      },
    });

    const populated = await Job.findById(job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");

    res.json({
      message: "Job resumed",
      job: populated,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to resume job",
      error: err.message,
    });
  }
}

// POST /api/jobs/:id/hold-request/approve
async function approveHoldRequestJob(req, res) {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    await approveHoldRequest(job, {
      adminId: req.user?.id,
      scheduledReturnAt: req.body?.scheduled_return_at,
    });

    await applyAdminTechnicianPresence(job.assignedTechnician, job._id);
    await tellTechnicianJobChanged(job, "hold_approved");

    if (job.customer_id) {
      await notifyCustomerSafe(job.customer_id, "jobOnHold", holdCustomerPayload(job));
    }

    await recordAudit({
      req,
      action: "job.hold_request.approve",
      entityType: "job",
      entityId: job._id,
      changes: {
        job_status: serializeAuditValue("on_hold"),
        hold_reason: serializeAuditValue(job.hold_reason),
      },
    });

    const populated = await Job.findById(job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");

    res.json({
      message: "Hold request approved",
      job: populated,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to approve hold request",
      error: err.message,
    });
  }
}

// POST /api/jobs/:id/hold-request/reject
async function rejectHoldRequestJob(req, res) {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    await rejectHoldRequest(job, {
      adminId: req.user?.id,
      note: req.body?.note,
    });
    await tellTechnicianJobChanged(job, "hold_rejected");

    await recordAudit({
      req,
      action: "job.hold_request.reject",
      entityType: "job",
      entityId: job._id,
      changes: {
        hold_request_status: serializeAuditValue("rejected"),
      },
    });

    const populated = await Job.findById(job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");

    res.json({
      message: "Hold request rejected",
      job: populated,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to reject hold request",
      error: err.message,
    });
  }
}

// POST /api/jobs/:id/complete — dispatch override (no payment/signature gate)
/** How far back a job counts when checking for a shared exact place. */
const SAME_PLACE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Other customers' jobs from the last two weeks whose pin is exactly `geo`.
 * The same customer's other jobs do not count: a customer can need help
 * twice at home. At most three, newest first.
 */
async function sameExactPlaceJobs(geo, jobId) {
  const mongoose = require("mongoose");
  if (!mongoose.isValidObjectId(jobId)) return [];
  const [lng, lat] = geo?.coordinates || [];
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return [];
  const current = await Job.findById(jobId).select("customer_id clientMobileNumber").lean();
  if (!current) return [];
  const sameCustomer = [];
  if (current.customer_id) sameCustomer.push({ customer_id: current.customer_id });
  if (current.clientMobileNumber) sameCustomer.push({ clientMobileNumber: current.clientMobileNumber });
  const rows = await Job.find({
    _id: { $ne: current._id },
    "locationCoordinates.coordinates": [lng, lat],
    createdAt: { $gte: new Date(Date.now() - SAME_PLACE_WINDOW_MS) },
    ...(sameCustomer.length ? { $nor: sameCustomer } : {}),
  })
    .select("job_reference job_status clientName createdAt")
    .sort({ createdAt: -1 })
    .limit(3)
    .lean();
  return rows.map((j) => ({
    id: String(j._id),
    job_reference: j.job_reference || String(j._id).slice(-6),
    job_status: j.job_status,
    client_name: j.clientName || "",
  }));
}

/**
 * POST /api/jobs/resolve-location { location, job_id? }
 * Where a typed place will put the technician's pin, before the job is saved:
 * the coordinates, how they were found (typed coordinates, a map link, or
 * Google's reading of an address), whether Google only knows the area, and
 * the words the technician will read. Nothing is saved.
 */
async function resolveLocationPreview(req, res) {
  try {
    const raw = String(req.body?.location ?? "").trim().slice(0, 2000);
    if (!raw) return res.status(400).json({ message: "Location is required" });
    const resolved = await resolveJobLocationDetailed(raw);
    if (!resolved) {
      return res.status(422).json({
        message:
          "Could not find this place. Paste a Google Maps / Waze link, coordinates (e.g. 25.27, 51.51), or a fuller address.",
        code: "LOCATION_UNRESOLVABLE",
      });
    }
    const [lng, lat] = resolved.geo.coordinates;
    res.json({
      latitude: lat,
      longitude: lng,
      location: formatGeoPointAsLocationString(resolved.geo),
      source: resolved.source,
      approximate: resolved.approximate,
      formatted_address: resolved.formatted_address || "",
      label: resolved.label || "",
      maps_url: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      // Other customers' recent jobs on exactly this point (when the job being
      // edited is named): the job page asks before saving one, because the
      // usual way to get there is another job's place carried over by mistake
      // (location QA, 29 Nov 2026).
      same_place_jobs: req.body?.job_id
        ? await sameExactPlaceJobs(resolved.geo, req.body.job_id).catch(() => [])
        : [],
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Could not check the location" });
  }
}

async function completeJob(req, res) {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    if (job.job_status === "completed") {
      return res.status(400).json({ message: "Job is already completed" });
    }
    if (job.job_status === "cancelled") {
      return res.status(400).json({ message: "Cannot complete a cancelled job" });
    }
    if (!ADMIN_COMPLETABLE_JOB_STATUSES.includes(job.job_status)) {
      return res.status(400).json({
        message: `Cannot complete job with status: ${job.job_status}`,
      });
    }
    // Nobody can have done a job that never had a technician.
    if (!job.assignedTechnician) {
      return res.status(400).json({
        message: "Assign a technician before completing this job",
        code: "NO_TECHNICIAN",
      });
    }
    // Without a price the completion used to record the job as paid and
    // "waived" at QAR 0. A free job is completed with the price set to 0 on
    // purpose; a plan-covered visit carries its own cover.
    const coveredByPlan = job.membership?.cover === "included" || job.membership?.included === true;
    if ((job.price == null || job.price === "") && !coveredByPlan) {
      return res.status(400).json({
        message: "Set the job price before completing it (enter 0 for a free job)",
        code: "PRICE_MISSING",
      });
    }

    clearPendingHoldRequest(job, { adminId: req.user?.id });

    const notes =
      typeof req.body?.completion_notes === "string"
        ? req.body.completion_notes.trim().slice(0, 2000)
        : "";
    const jobReference =
      typeof req.body?.job_reference === "string"
        ? req.body.job_reference.trim().slice(0, 64)
        : "";

    const set = {};
    // Closed in the office before anyone collected: the customer still owes
    // the bill. Recorded as "pay later" so finance sees it as owed, and no
    // cash lands on the technician's balance (technicianCredit only counts
    // cash on a paid job). A zero bill is settled by completeJob itself.
    if (job.payment_status === "unpaid" && !job.payment_method) {
      set.payment_method = "pay_later";
    }
    if (job.hold_request?.status) set.hold_request = job.hold_request;
    if (notes) set.completion_notes = notes;
    if (jobReference) set.job_reference = jobReference;
    if (job.job_status === "on_hold" || job.hold_reason) {
      set.status_before_hold = null;
      set.hold_reason = "";
      set.scheduled_return_at = null;
    }

    // Same money path as the technician: credit, receipt, membership
    // consumption, zero-due → paid by membership, partner accrual via outbox.
    const { completeJob: completeJobService } = require("../../../clicks-shared/services/completeJob");
    const { isCompletionCasMiss } = require("../../../clicks-shared/utils/mongoTransactions");
    let completed;
    try {
      // completeJob notifies the customer (jobCompleted), so an admin
      // completion reaches them like a technician's (scenario 76).
      completed = await completeJobService({
        jobId: job._id,
        fromStatuses: [job.job_status],
        set,
        completedBy: "admin",
      });
    } catch (completeErr) {
      if (isCompletionCasMiss(completeErr)) {
        const current = await Job.findById(job._id);
        return res.status(409).json({
          message: `Job changed while completing (now ${current?.job_status || "missing"})`,
        });
      }
      throw completeErr;
    }

    await applyAdminTechnicianPresence(completed.job.assignedTechnician, completed.job._id);
    await tellTechnicianJobChanged(completed.job, "completed");

    await recordAudit({
      req,
      action: "job.complete",
      entityType: "job",
      entityId: job._id,
      changes: {
        job_status: serializeAuditValue("completed"),
        completed_at: serializeAuditValue(completed.job.completed_at),
        payment_status: serializeAuditValue(completed.job.payment_status),
        payment_method: serializeAuditValue(completed.job.payment_method),
      },
    });

    const populated = await Job.findById(job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");

    res.json({
      message: "Job marked as completed",
      job: populated,
      receipt: completed.receipt,
    });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to complete job",
      error: err.message,
    });
  }
}

async function sendAdminJobToGarage(req, res) {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    clearPendingHoldRequest(job, { adminId: req.user?.id });
    await sendJobToGarage(job, {
      reason: req.body?.reason,
      garageName: req.body?.garage_name,
      expectedReadyAt: req.body?.expected_ready_at,
      heldBy: "admin",
    });

    await applyAdminTechnicianPresence(job.assignedTechnician, job._id);

    await recordAudit({
      req,
      action: "job.garage",
      entityType: "job",
      entityId: job._id,
      changes: {
        job_status: serializeAuditValue("on_hold"),
        "garage.phase": serializeAuditValue("at_garage"),
        hold_reason: serializeAuditValue(job.hold_reason),
      },
    });

    // Inbox + push + socket (scenario 52: this used to be socket-only).
    if (job.customer_id) {
      await notifyCustomerSafe(job.customer_id, "jobAtGarage", garageCustomerPayload(job, "at_garage"));
    }
    await tellTechnicianJobChanged(job, "sent_to_garage");

    const populated = await Job.findById(job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");

    res.json({ message: "Job sent to garage", job: populated });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to send job to garage",
      error: err.message,
    });
  }
}

async function markAdminGarageReady(req, res) {
  try {
    const job = await Job.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Job not found" });

    await markGarageReady(job);
    await applyAdminTechnicianPresence(job.assignedTechnician, job._id, true);

    await recordAudit({
      req,
      action: "job.garage_ready",
      entityType: "job",
      entityId: job._id,
      changes: {
        job_status: serializeAuditValue("accepted"),
        "garage.phase": serializeAuditValue("returning"),
      },
    });

    if (job.customer_id) {
      await notifyCustomerSafe(job.customer_id, "jobGarageReady", garageCustomerPayload(job, "returning"));
    }
    await tellTechnicianJobChanged(job, "garage_ready");

    const populated = await Job.findById(job._id)
      .populate("assignedTechnician", "firstName lastName phone")
      .populate("source", "mainSourceName");

    res.json({ message: "Garage marked ready", job: populated });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      message: err.message || "Failed to mark garage ready",
      error: err.message,
    });
  }
}

module.exports = {
  getJobs,
  getJobListStats,
  createJob,
  resolveLocationPreview,
  getJobById,
  updateJob,
  cancelJobByAdmin,
  reassignJob,
  waiveInspectionFee,
  getInspectionFeeSetting,
  deleteJob,
  getJobRepairs,
  importJobs,
  holdJob,
  resumeJob,
  approveHoldRequestJob,
  rejectHoldRequestJob,
  completeJob,
  sendAdminJobToGarage,
  markAdminGarageReady,
};
