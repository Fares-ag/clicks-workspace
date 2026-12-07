const mongoose = require("mongoose");
const SOSRequest = require("../models/SOSRequest");
const Customer = require("../models/Customer");
const CustomerVehicle = require("../../../clicks-shared/models/CustomerVehicle");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { objectId } = require("../../../clicks-shared/utils/coerce");
const { cachedCount } = require("../../../clicks-shared/utils/cachedCount");
const { computeChanges, recordAudit } = require("../utils/auditLog");
const {
  scheduleSosAsBooking,
  closeSosAsNotAJob,
} = require("../../../clicks-shared/services/sosOutcomes");
const { upcomingBookingsForCustomer } = require("../../../clicks-shared/utils/customerBookingGuard");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  getOncallPhones,
  getSupportPhone,
} = require("../../../clicks-shared/services/opsSettings");

// Cap on how many customer/vehicle ids a single search may expand into, so a
// very broad term cannot build an unbounded $in list.
const SEARCH_MATCH_LIMIT = 500;

/**
 * Translate the free-text list search into a Mongo filter fragment so that
 * skip/limit and countDocuments both see it. Matching customers/vehicles are
 * resolved first because the searchable name/phone/plate live on those
 * collections.
 */
async function buildSearchFilter(search) {
  const tokens = String(search).split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;

  const customerConditions = tokens.map((token) => {
    const rx = new RegExp(escapeRegex(token), "i");
    return { $or: [{ first_name: rx }, { last_name: rx }, { phone_number: rx }] };
  });
  const termRegex = new RegExp(escapeRegex(search), "i");

  const [customers, vehicles] = await Promise.all([
    Customer.find({ $and: customerConditions })
      .select("_id")
      .limit(SEARCH_MATCH_LIMIT)
      .lean(),
    CustomerVehicle.find({ plate_number: termRegex })
      .select("_id")
      .limit(SEARCH_MATCH_LIMIT)
      .lean(),
  ]);

  const or = [
    { status: termRegex },
    { cancel_reason: termRegex },
  ];
  if (customers.length) {
    or.push({ customer_id: { $in: customers.map((c) => c._id) } });
  }
  if (vehicles.length) {
    or.push({ customer_vehicle_id: { $in: vehicles.map((v) => v._id) } });
  }
  const asId = objectId(search);
  if (asId) {
    or.push({ _id: asId });
  }
  return { $or: or };
}

function mapSos(doc) {
  if (!doc) return null;
  const o = doc.toObject ? doc.toObject() : doc;
  const customer = o.customer_id && typeof o.customer_id === "object" ? o.customer_id : null;
  const vehicle =
    o.customer_vehicle_id && typeof o.customer_vehicle_id === "object"
      ? o.customer_vehicle_id
      : null;
  const claimed =
    o.claimed_by && typeof o.claimed_by === "object" ? o.claimed_by : null;
  const job =
    o.job_id && typeof o.job_id === "object" ? o.job_id : null;
  const jobId = job?._id?.toString() || o.job_id?.toString() || null;
  const jobStatus = job?.job_status || null;

  const coords = Array.isArray(o.location?.coordinates) ? o.location.coordinates : null;
  const locationUnknown = !!o.location_unknown || !coords || coords.length < 2;
  const [longitude, latitude] = locationUnknown ? [null, null] : coords;

  return {
    sos_id: o._id.toString(),
    _id: o._id.toString(),
    status: o.status,
    job_status: jobStatus,
    display_status: jobId && jobStatus ? jobStatus : o.status,
    customer_id: customer?._id?.toString() || o.customer_id?.toString(),
    customer_vehicle_id:
      vehicle?._id?.toString() || o.customer_vehicle_id?.toString(),
    customer: customer
      ? {
          id: customer._id.toString(),
          name: `${customer.first_name || ""} ${customer.last_name || ""}`.trim() || "Unknown",
          phone: customer.phone_number || "Unknown",
        }
      : null,
    vehicle: vehicle
      ? {
          id: vehicle._id.toString(),
          make: vehicle.vehicle_make?.makeName || vehicle.vehicle_make || "Unknown",
          model: vehicle.vehicle_model?.modelName || vehicle.vehicle_model || "Unknown",
          year: vehicle.year || "Unknown",
          color: vehicle.vehicle_color || "Unknown",
          plate: vehicle.plate_number || "Unknown",
        }
      : null,
    location: {
      latitude,
      longitude,
      coordinates: locationUnknown ? "" : `${latitude}, ${longitude}`,
    },
    // No fix from the car: call the customer before anything else.
    location_unknown: locationUnknown,
    priority: locationUnknown ? "urgent" : "normal",
    source: o.source || null,
    reported_issue: o.reported_issue || null,
    expires_at: o.broadcast_expires_at,
    broadcast_started_at: o.broadcast_started_at,
    in_call_at: o.in_call_at,
    claimed_by: claimed
      ? {
          id: claimed._id.toString(),
          name: `${claimed.firstName || ""} ${claimed.lastName || ""}`.trim() || claimed.email,
          email: claimed.email,
        }
      : o.claimed_by
        ? { id: o.claimed_by.toString() }
        : null,
    claimed_at: o.claimed_at,
    // Last sign of life from the holder; the claim is released when this is
    // older than SOS_CLAIM_RELEASE_MS (5 min).
    claim_renewed_at: o.claim_renewed_at || null,
    cancel_reason: o.cancel_reason,
    job_id: jobId,
    outcome: o.outcome || null,
    outcome_reason: o.outcome_reason || "",
    scheduled_request_id: o.scheduled_request_id?.toString() || null,
    after_hours: !!o.after_hours,
    // Escalation + age, for the "pending for 3:12" counter (scenario 38).
    age_seconds: o.createdAt
      ? Math.max(0, Math.round((Date.now() - new Date(o.createdAt).getTime()) / 1000))
      : null,
    escalation_level: o.escalation_level || 0,
    last_escalated_at: o.last_escalated_at || null,
    claim_released_at: o.claim_released_at || null,
    claim_release_count: o.claim_release_count || 0,
    // Unpaid balance from earlier jobs — collect it, never refuse help (S91).
    outstanding_balance: o.outstanding_balance || 0,
    outstanding_job_ids: (o.outstanding_job_ids || []).map((id) => String(id)),
    location_quality: {
      accuracy_m: o.accuracy_m ?? null,
      fix_time: o.fix_time || null,
      source: o.location_source || null,
    },
    upcoming_bookings: o.upcoming_bookings || [],
    service_type: o.service_type || null,
    skip_vehicle: !o.customer_vehicle_id,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

async function attachUpcoming(mapped) {
  if (!mapped?.customer_id) return mapped;
  mapped.upcoming_bookings = await upcomingBookingsForCustomer(mapped.customer_id);
  return mapped;
}

// sosScheduled / sosClosed: inbox row now, socket + push via the outbox to
// the tech API (scenario 74: these used to be socket-only).
async function notifyCustomerOutcome({ sos_id, customer_id, event, payload }) {
  const { notifyCustomerSafe } = require("../../../clicks-shared/services/notifyCustomer");
  await notifyCustomerSafe(String(customer_id), event, { sos_id, ...(payload || {}) });
}

async function notifyClaim(body) {
  const { postToTechApi } = require("../utils/techApiNotify");
  await postToTechApi("/api/sos/notify-claim", body);
}

function populateSos(id) {
  return SOSRequest.findById(id)
    .populate("customer_id", "first_name last_name phone_number email")
    .populate({
      path: "customer_vehicle_id",
      populate: [
        { path: "vehicle_make", select: "makeName" },
        { path: "vehicle_model", select: "modelName" },
      ],
    })
    .populate("claimed_by", "firstName lastName email")
    .populate("job_id", "job_status");
}

// Every claim (and a re-claim by the same dispatcher) also counts as a sign
// of life: the auto-release clock runs from claim_renewed_at (see
// clicks-shared/services/sosEscalation.js). A pipeline update, so the field is
// stored even where the schema does not list it.
function claimUpdate(claimerId, now) {
  return [
    {
      $set: {
        status: "in_call",
        claimed_by: claimerId,
        in_call_at: { $ifNull: ["$in_call_at", now] },
        claimed_at: { $ifNull: ["$claimed_at", now] },
        claim_renewed_at: now,
      },
    },
  ];
}

const FULL_ADMIN_ROLES = new Set(["Super Admin", "Admin", "Country GM"]);

function adminObjectId(req) {
  return new mongoose.Types.ObjectId(String(req.user.id || req.user._id));
}

function personName(admin) {
  if (!admin || typeof admin !== "object") return "";
  return `${admin.firstName || ""} ${admin.lastName || ""}`.trim() || admin.email || "";
}

/**
 * Why the caller does not hold an open claim on this SOS, as [status, body].
 * Shared by renew and release, so the website hears one set of answers.
 */
async function explainNotHeld(sosId, adminId) {
  const current = await SOSRequest.findById(sosId)
    .select("status claimed_by job_id")
    .populate("claimed_by", "firstName lastName email")
    .lean();
  if (!current) return [404, { error: "SOS not found", code: "SOS_NOT_FOUND" }];
  if (current.job_id) {
    return [
      409,
      {
        error: "A job already exists for this SOS",
        code: "SOS_ALREADY_HANDLED",
        job_id: String(current.job_id),
        status: current.status,
      },
    ];
  }
  if (!["pending", "in_call"].includes(current.status)) {
    return [
      409,
      {
        error: "This SOS is closed and can no longer be worked on",
        code: "SOS_UNAVAILABLE",
        status: current.status,
      },
    ];
  }
  const holder = current.claimed_by;
  const holderId = holder?._id ? String(holder._id) : holder ? String(holder) : null;
  if (holderId && holderId !== String(adminId)) {
    return [
      409,
      {
        error: "Another dispatcher holds this SOS",
        code: "SOS_ALREADY_CLAIMED",
        claimed_by: { id: holderId, name: personName(holder) },
        status: current.status,
      },
    ];
  }
  return [
    409,
    {
      error: "You no longer hold this SOS. It went back to the queue.",
      code: "SOS_NOT_CLAIMED",
      status: current.status,
    },
  ];
}

/**
 * Close and schedule are for the dispatcher who holds the claim. An open SOS
 * nobody holds is claimed for the caller in the same atomic step, so two
 * dispatchers cannot close/schedule/create a job on the same SOS at once.
 * A full admin may act on an SOS someone else holds (supervisor).
 * Returns [status, body] when the caller must be refused, else null (and any
 * other reason, such as a closed SOS, is explained by sosOutcomes).
 */
async function holdForOutcome(req, sosId) {
  if (FULL_ADMIN_ROLES.has(String(req.user?.role || ""))) return null;
  const me = adminObjectId(req);
  const held = await SOSRequest.findOneAndUpdate(
    {
      _id: sosId,
      status: { $in: ["pending", "in_call"] },
      job_id: null,
      $or: [{ claimed_by: null }, { claimed_by: me }],
    },
    claimUpdate(me, new Date()),
    { new: true }
  ).lean();
  if (held) return null;
  const [status, body] = await explainNotHeld(sosId, me);
  return body.code === "SOS_ALREADY_CLAIMED" ? [status, body] : null;
}

async function finishClaim({ req, sos, claimerId, adminId, now }) {
  const prior = {
    status: sos.status,
    claimed_by: sos.claimed_by,
    claimed_at: sos.claimed_at,
    in_call_at: sos.in_call_at,
  };
  const applied = {
    status: "in_call",
    claimed_by: claimerId,
    claimed_at: sos.claimed_at || now,
    in_call_at: sos.in_call_at || now,
  };

  await recordAudit({
    req,
    action: "sos.claim",
    entityType: "sos",
    entityId: sos._id,
    changes: computeChanges(prior, applied, [
      "status",
      "claimed_by",
      "claimed_at",
      "in_call_at",
    ]),
  });

  const populated = await populateSos(sos._id);
  await notifyClaim({
    sos_id: sos._id.toString(),
    admin_id: String(adminId),
    customer_id: String(sos.customer_id),
  });
  return populated;
}

const getSOSRequests = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || "20", 10)));
    const status = req.query.status;
    const search = (req.query.search || "").trim();
    const sortOldest = String(req.query.sort || "").toLowerCase() === "oldest";
    const listSort = sortOldest ? { createdAt: 1, _id: 1 } : { createdAt: -1 };

    const filter = {};
    if (status) {
      filter.status = status;
    }

    // The search has to be part of the Mongo filter: filtering the page in
    // JavaScript after skip/limit hid every match that was not on the current
    // page and left total/pages counting the unfiltered set.
    if (search) {
      const searchFilter = await buildSearchFilter(search);
      if (searchFilter) {
        Object.assign(filter, searchFilter);
      }
    }

    let query = SOSRequest.find(filter)
      .populate("customer_id", "first_name last_name phone_number email")
      .populate({
        path: "customer_vehicle_id",
        populate: [
          { path: "vehicle_make", select: "makeName" },
          { path: "vehicle_model", select: "modelName" },
        ],
      })
      .populate("claimed_by", "firstName lastName email")
      .populate("job_id", "job_status")
      .sort(listSort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    // The open queue is counted live: the "Pending N" chip and "Take next
    // oldest" were read from a 15 s cache and disagreed with the rows shown
    // beside them (dispatcher QA, 28 Nov). Open SOS are few and the counts use
    // the status index. The full register (all statuses, searches) stays cached.
    const openList = status === "pending" || status === "in_call";
    const [rows, total, pending, inCall, oncallPhones, supportPhone] = await Promise.all([
      query.exec(),
      openList
        ? SOSRequest.countDocuments(filter)
        : cachedCount(SOSRequest, filter, { ttlMs: 15000, key: `sos:${status || "all"}:${search}` }),
      SOSRequest.countDocuments({ status: "pending" }),
      SOSRequest.countDocuments({ status: "in_call" }),
      getOncallPhones().catch(() => []),
      getSupportPhone().catch(() => null),
    ]);

    const requests = rows.map(mapSos);

    res.json({
      requests,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit) || 1,
      },
      queue: {
        pending,
        in_call: inCall,
      },
      ops: {
        oncall_configured: Array.isArray(oncallPhones) && oncallPhones.length > 0,
        support_configured: Boolean(supportPhone),
      },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to list SOS requests", details: err.message });
  }
};

const getSOSById = async (req, res) => {
  try {
    const sos = await populateSos(req.params.id);

    if (!sos) {
      return res.status(404).json({ error: "SOS not found" });
    }
    res.json({ request: await attachUpcoming(mapSos(sos)) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to fetch SOS", details: err.message });
  }
};

const claimSOS = async (req, res) => {
  try {
    const adminId = req.user.id || req.user._id;
    const claimerId = new mongoose.Types.ObjectId(String(adminId));
    const now = new Date();

    // Claim atomically: the availability guard is part of the write, so two
    // dispatchers racing on the same SOS cannot both come back with a 200.
    // in_call_at/claimed_at are stamped only when still unset, which keeps the
    // original claim time when the same dispatcher re-claims.
    const sos = await SOSRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        status: { $in: ["pending", "in_call"] },
        $or: [{ claimed_by: null }, { claimed_by: claimerId }],
      },
      claimUpdate(claimerId, now),
      { new: false }
    );

    if (!sos) {
      // Nothing was written — re-read to report why the claim did not land.
      const existing = await SOSRequest.findById(req.params.id).select(
        "status claimed_by"
      );
      if (!existing) {
        return res.status(404).json({ error: "SOS not found" });
      }
      if (!["pending", "in_call"].includes(existing.status)) {
        return res.status(409).json({
          error: "SOS is no longer available",
          code: "SOS_UNAVAILABLE",
          status: existing.status,
        });
      }
      if (existing.claimed_by && String(existing.claimed_by) !== String(adminId)) {
        return res.status(409).json({
          error: "SOS already claimed by another dispatcher",
          code: "SOS_ALREADY_CLAIMED",
          claimed_by: existing.claimed_by.toString(),
        });
      }
      return res.status(409).json({
        error: "SOS is no longer available",
        code: "SOS_UNAVAILABLE",
        status: existing.status,
      });
    }

    const populated = await finishClaim({ req, sos, claimerId, adminId, now });
    res.json({
      message: "SOS claimed",
      request: mapSos(populated),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to claim SOS", details: err.message });
  }
};

const claimNextSOS = async (req, res) => {
  try {
    const adminId = req.user.id || req.user._id;
    const claimerId = new mongoose.Types.ObjectId(String(adminId));
    const now = new Date();

    const sos = await SOSRequest.findOneAndUpdate(
      {
        status: "pending",
        $or: [{ claimed_by: null }, { claimed_by: { $exists: false } }],
      },
      claimUpdate(claimerId, now),
      { sort: { createdAt: 1, _id: 1 }, new: false }
    );

    if (!sos) {
      return res.status(409).json({
        error: "No unclaimed pending SOS",
        code: "SOS_QUEUE_EMPTY",
      });
    }

    const populated = await finishClaim({ req, sos, claimerId, adminId, now });
    res.json({
      message: "SOS claimed",
      request: mapSos(populated),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to claim next SOS", details: err.message });
  }
};

/**
 * Supervisor take-over (scenario 39): a Super Admin / Admin moves an open,
 * claimed SOS to themselves when the claiming dispatcher is absent. Audited.
 */
const takeoverSOS = async (req, res) => {
  try {
    const adminId = req.user.id || req.user._id;
    const takerId = new mongoose.Types.ObjectId(String(adminId));
    const now = new Date();

    const prior = await SOSRequest.findOneAndUpdate(
      {
        _id: req.params.id,
        status: { $in: ["pending", "in_call"] },
        job_id: null,
      },
      [
        {
          $set: {
            status: "in_call",
            claimed_by: takerId,
            claimed_at: now,
            in_call_at: { $ifNull: ["$in_call_at", now] },
            claim_renewed_at: now,
          },
        },
      ],
      { new: false }
    );
    if (!prior) {
      const existing = await SOSRequest.findById(req.params.id).select("status job_id");
      if (!existing) return res.status(404).json({ error: "SOS not found" });
      return res.status(409).json({
        error: existing.job_id
          ? "A job already exists for this SOS"
          : `SOS is ${existing.status} and can no longer be taken over`,
        code: existing.job_id ? "SOS_ALREADY_HANDLED" : "SOS_UNAVAILABLE",
      });
    }

    await recordAudit({
      req,
      action: "sos.takeover",
      entityType: "sos",
      entityId: prior._id,
      changes: computeChanges(
        { status: prior.status, claimed_by: prior.claimed_by, claimed_at: prior.claimed_at },
        { status: "in_call", claimed_by: takerId, claimed_at: now },
        ["status", "claimed_by", "claimed_at"]
      ),
    });

    await notifyClaim({
      sos_id: prior._id.toString(),
      admin_id: String(adminId),
      customer_id: String(prior.customer_id),
    });

    const populated = await populateSos(prior._id);

    res.json({
      message: "SOS taken over",
      previous_claimed_by: prior.claimed_by ? String(prior.claimed_by) : null,
      request: mapSos(populated),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to take over SOS", details: err.message });
  }
};

const scheduleSOS = async (req, res) => {
  try {
    const { service_type, scheduled_for, customer_vehicle_id } = req.body || {};
    // Checked before the claim below, so a bad date never leaves the SOS held.
    const when = scheduled_for ? new Date(scheduled_for) : null;
    if (!when || Number.isNaN(when.getTime())) {
      return res
        .status(400)
        .json({ error: "scheduled_for is required", code: "SCHEDULED_FOR_REQUIRED" });
    }
    if (when.getTime() < Date.now() - 60_000) {
      return res
        .status(400)
        .json({ error: "scheduled_for must be in the future", code: "SCHEDULED_FOR_PAST" });
    }
    const refused = await holdForOutcome(req, req.params.id);
    if (refused) return res.status(refused[0]).json(refused[1]);

    const { sos, serviceRequest } = await scheduleSosAsBooking({
      sosId: req.params.id,
      serviceType: service_type,
      scheduledFor: scheduled_for,
      vehicleId: customer_vehicle_id,
    });

    await recordAudit({
      req,
      action: "sos.schedule",
      entityType: "sos",
      entityId: sos._id,
      changes: [{ field: "status", from: "in_call", to: "scheduled" }],
    });

    await notifyCustomerOutcome({
      sos_id: sos._id.toString(),
      customer_id: String(sos.customer_id),
      event: "sosScheduled",
      payload: {
        sos_id: sos._id.toString(),
        service_request_id: serviceRequest._id.toString(),
        service_type: serviceRequest.service_type,
        scheduled_for: serviceRequest.scheduled_for,
      },
    });
    // Takes the popup down on every other dispatcher's screen (the tech API
    // reads the SOS and sends `sosHandled`).
    await notifyClaim({
      sos_id: sos._id.toString(),
      admin_id: String(req.user.id || req.user._id),
      customer_id: String(sos.customer_id),
    });

    res.json({
      message: "SOS converted to scheduled booking",
      request: mapSos(sos),
      service_request_id: serviceRequest._id.toString(),
    });
  } catch (err) {
    if ((err.status || 500) >= 500) captureHandledError(err, req);
    res.status(err.status || 500).json({
      error: err.message || "Failed to schedule SOS",
      code: err.code,
    });
  }
};

const closeSOS = async (req, res) => {
  try {
    const { reason } = req.body || {};
    if (!String(reason || "").trim()) {
      return res.status(400).json({ error: "reason is required", code: "REASON_REQUIRED" });
    }
    const refused = await holdForOutcome(req, req.params.id);
    if (refused) return res.status(refused[0]).json(refused[1]);

    const { sos } = await closeSosAsNotAJob({
      sosId: req.params.id,
      reason,
    });

    await recordAudit({
      req,
      action: "sos.not_a_job",
      entityType: "sos",
      entityId: sos._id,
      changes: [{ field: "status", from: "in_call", to: "not_a_job" }],
    });

    await notifyCustomerOutcome({
      sos_id: sos._id.toString(),
      customer_id: String(sos.customer_id),
      event: "sosClosed",
      payload: {
        sos_id: sos._id.toString(),
        reason: sos.outcome_reason,
        outcome: "not_a_job",
      },
    });
    await notifyClaim({
      sos_id: sos._id.toString(),
      admin_id: String(req.user.id || req.user._id),
      customer_id: String(sos.customer_id),
    });

    res.json({
      message: "SOS closed as not a job",
      request: mapSos(sos),
    });
  } catch (err) {
    if ((err.status || 500) >= 500) captureHandledError(err, req);
    res.status(err.status || 500).json({
      error: err.message || "Failed to close SOS",
      code: err.code,
    });
  }
};

/**
 * POST /api/sos/:id/claim/renew
 * The dispatcher who holds the claim says "still on it" (the job form sends
 * this every minute while it is open). Moves the auto-release clock on.
 * 409 when someone else holds it, when it went back to the queue, or when it
 * is closed or already has a job; the body's `code` says which.
 */
const renewSOSClaim = async (req, res) => {
  try {
    const me = adminObjectId(req);
    const now = new Date();
    const renewed = await SOSRequest.findOneAndUpdate(
      { _id: req.params.id, status: "in_call", job_id: null, claimed_by: me },
      [{ $set: { claim_renewed_at: now } }],
      { new: true, projection: { _id: 1, claimed_at: 1, claim_renewed_at: 1 } }
    ).lean();
    if (!renewed) {
      const [status, body] = await explainNotHeld(req.params.id, me);
      return res.status(status).json(body);
    }
    const { escalationConfig } = require("../../../clicks-shared/services/sosEscalation");
    const { claimReleaseMs } = escalationConfig();
    res.json({
      message: "Claim kept",
      sos_id: String(renewed._id),
      claimed_at: renewed.claimed_at || null,
      claim_renewed_at: now,
      claim_expires_at: new Date(now.getTime() + claimReleaseMs),
      // How often the form should say "still on it": well inside the window.
      renew_every_ms: Math.max(15_000, Math.min(60_000, Math.floor(claimReleaseMs / 3))),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to keep the claim", details: err.message });
  }
};

/**
 * POST /api/sos/:id/release
 * The dispatcher who holds the claim hands the SOS back to the queue (wrong
 * person picked it up, going off shift). Only the holder; a supervisor uses
 * take-over. Every dispatcher is alerted again (sosClaimReleased) and the
 * unclaimed clock carries on from where it stopped at the claim.
 */
const releaseSOS = async (req, res) => {
  try {
    const me = adminObjectId(req);
    const now = new Date();
    const { releaseClaimUpdate } = require("../../../clicks-shared/services/sosEscalation");
    const prior = await SOSRequest.findOneAndUpdate(
      { _id: req.params.id, status: "in_call", job_id: null, claimed_by: me },
      releaseClaimUpdate(now),
      { new: false }
    ).lean();
    if (!prior) {
      const [status, body] = await explainNotHeld(req.params.id, me);
      return res.status(status).json(body);
    }

    await recordAudit({
      req,
      action: "sos.release",
      entityType: "sos",
      entityId: prior._id,
      changes: computeChanges(
        { status: prior.status, claimed_by: prior.claimed_by, claimed_at: prior.claimed_at },
        { status: "pending", claimed_by: null, claimed_at: null },
        ["status", "claimed_by", "claimed_at"]
      ),
    });

    // The tech API reads the SOS (pending again) and alerts every dispatcher.
    await notifyClaim({
      sos_id: prior._id.toString(),
      admin_id: String(me),
      customer_id: String(prior.customer_id),
    });

    const populated = await populateSos(prior._id);
    res.json({ message: "SOS handed back to the queue", request: mapSos(populated) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to release SOS", details: err.message });
  }
};

module.exports = {
  getSOSRequests,
  getSOSById,
  claimSOS,
  claimNextSOS,
  takeoverSOS,
  scheduleSOS,
  closeSOS,
  renewSOSClaim,
  releaseSOS,
};
