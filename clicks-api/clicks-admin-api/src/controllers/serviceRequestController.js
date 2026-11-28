const ServiceRequest = require("../models/ServiceRequest");
const Lead = require("../models/Lead");
const Customer = require("../models/Customer");
const CustomerVehicle = require("../../../clicks-shared/models/CustomerVehicle");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { objectId } = require("../../../clicks-shared/utils/coerce");
const { cachedCount } = require("../../../clicks-shared/utils/cachedCount");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { getServiceBooking } = require("../../../clicks-shared/services/opsSettings");
const { cleanText } = require("../../../clicks-shared/services/serviceBooking");
const { notifyCustomerSafe } = require("../../../clicks-shared/services/notifyCustomer");
const { recordAudit } = require("../utils/auditLog");
const {
  pendingOffers,
  SERVICE_TYPE: FREE_INSPECTION,
} = require("../../../clicks-shared/services/freeInspection");
const {
  ensureLeadFromFreeInspectionOffer,
} = require("../../../clicks-shared/services/leadFromServiceRequest");
const { mapLead } = require("./leadController");
const FreeInspection = require("../../../clicks-shared/models/FreeInspection");

// Cap on how many customer/vehicle ids a single search may expand into, so a
// very broad term cannot build an unbounded $in list.
const SEARCH_MATCH_LIMIT = 500;

/**
 * The status filter for free inspections offered to a customer who has not
 * confirmed yet. They are not bookings (see pendingOffers), so they are listed
 * beside the bookings instead of being read from ServiceRequest.
 */
const AWAITING_CUSTOMER = "awaiting_customer";

/** Customers whose name or phone holds every word of the search. */
function searchCustomers(tokens) {
  const customerConditions = tokens.map((token) => {
    const rx = new RegExp(escapeRegex(token), "i");
    return { $or: [{ first_name: rx }, { last_name: rx }, { phone_number: rx }] };
  });
  return Customer.find({ $and: customerConditions })
    .select("_id")
    .limit(SEARCH_MATCH_LIMIT)
    .lean();
}

/**
 * Translate the free-text list search into a Mongo filter fragment so that
 * skip/limit and countDocuments both see it. Matching customers/vehicles are
 * resolved first because the searchable name/phone/plate live on those
 * collections.
 */
async function buildSearchFilter(search) {
  const tokens = String(search).split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;

  const termRegex = new RegExp(escapeRegex(search), "i");

  const [customers, vehicles] = await Promise.all([
    searchCustomers(tokens),
    CustomerVehicle.find({ plate_number: termRegex })
      .select("_id")
      .limit(SEARCH_MATCH_LIMIT)
      .lean(),
  ]);

  const or = [{ service_type: termRegex }];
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

/** Free inspection offers the customer has not confirmed, for the same search. */
async function offersMatching(search) {
  if (!search || new RegExp(escapeRegex(search), "i").test(FREE_INSPECTION)) {
    return pendingOffers();
  }
  const tokens = String(search).split(/\s+/).filter(Boolean);
  if (!tokens.length) return pendingOffers();
  const customers = await searchCustomers(tokens);
  return customers.length ? pendingOffers({ customerIds: customers.map((c) => c._id) }) : [];
}

/** The offers never stop the bookings from loading. */
async function offersOrNone(search, req) {
  try {
    return await offersMatching(search);
  } catch (err) {
    captureHandledError(err, req);
    console.error("service requests: free inspection offers not loaded:", err.message);
    return [];
  }
}

const MINUTE_MS = 60 * 1000;

/**
 * @param {{ withPhotos?: boolean, unansweredMinutes?: number, now?: Date }} [view]
 *   The list leaves the photos out (they can be large) and sends a count.
 */
function mapServiceRequest(doc, leadBySrId = {}, view = {}) {
  if (!doc) return null;
  const o = doc.toObject ? doc.toObject() : doc;
  const customer =
    o.customer_id && typeof o.customer_id === "object" ? o.customer_id : null;
  const vehicle =
    o.customer_vehicle_id && typeof o.customer_vehicle_id === "object"
      ? o.customer_vehicle_id
      : null;
  const [longitude, latitude] = o.location?.coordinates || [0, 0];
  const photos = Array.isArray(o.photos) ? o.photos : [];
  // How long a booking with no job has been waiting for staff.
  const waiting =
    o.status === "pending" && !o.job_id && o.createdAt
      ? Math.max(0, Math.floor(((view.now || new Date()) - new Date(o.createdAt)) / MINUTE_MS))
      : null;

  return {
    service_request_id: o._id.toString(),
    _id: o._id.toString(),
    status: o.status,
    service_type: o.service_type,
    timing: o.timing,
    scheduled_for: o.scheduled_for || null,
    customer_id: customer?._id?.toString() || o.customer_id?.toString(),
    customer_vehicle_id:
      vehicle?._id?.toString() || o.customer_vehicle_id?.toString() || null,
    customer: customer
      ? {
          id: customer._id.toString(),
          name:
            `${customer.first_name || ""} ${customer.last_name || ""}`.trim() ||
            "Unknown",
          phone: customer.phone_number || "Unknown",
        }
      : null,
    vehicle: vehicle
      ? {
          id: vehicle._id.toString(),
          make: vehicle.vehicle_make?.makeName || "Unknown",
          model: vehicle.vehicle_model?.modelName || "Unknown",
          year: vehicle.year || "Unknown",
          color: vehicle.vehicle_color || "Unknown",
          plate: vehicle.plate_number || "Unknown",
        }
      : null,
    location: {
      latitude,
      longitude,
      coordinates: `${latitude}, ${longitude}`,
      address: o.location_label || "",
      source: o.location_source || "gps",
      map_url: `https://www.google.com/maps?q=${latitude},${longitude}`,
    },
    note: o.customer_note || "",
    photo_count: photos.length,
    ...(view.withPhotos ? { photos } : {}),
    rescheduled_at: o.rescheduled_at || null,
    waiting_minutes: waiting,
    unanswered:
      waiting != null && view.unansweredMinutes > 0 && waiting >= view.unansweredMinutes,
    job_id: o.job_id?.toString() || null,
    lead_id:
      leadBySrId[o._id?.toString()] ||
      o.lead_id?.toString?.() ||
      null,
    cancel_reason: o.cancel_reason || null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

const getServiceRequests = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || "20", 10)));
    const status = req.query.status;
    const timing = req.query.timing;
    const search = (req.query.search || "").trim();

    // Free inspections offered in Customer Onboarding that the customer has
    // not confirmed yet: shown here too, so dispatch sees them coming. They
    // are scheduled by nature and are never "pending" bookings.
    if (status === AWAITING_CUSTOMER) {
      const offers = timing === "immediate" ? [] : await offersOrNone(search, req);
      const { unanswered_minutes: unansweredMinutes } = await getServiceBooking();
      return res.json({
        requests: offers.slice((page - 1) * limit, page * limit),
        pagination: { page, limit, total: offers.length },
        awaiting_customer: offers.length,
        unanswered_minutes: unansweredMinutes,
      });
    }
    // In the default view they come first, on the first page only, and are
    // not part of the bookings' count used for paging.
    const offers =
      !status && timing !== "immediate" && page === 1 ? await offersOrNone(search, req) : [];

    const filter = {};
    if (status) {
      filter.status = status;
    } else {
      filter.status = { $in: ["pending", "assigned"] };
    }
    if (timing === "immediate" || timing === "scheduled") {
      filter.timing = timing;
    }

    // The search has to be part of the Mongo filter: filtering the page in
    // JavaScript after skip/limit hid every match that was not on the current
    // page and reported the page's own length as the total.
    if (search) {
      const searchFilter = await buildSearchFilter(search);
      if (searchFilter) {
        Object.assign(filter, searchFilter);
      }
    }

    let query = ServiceRequest.find(filter)
      .populate("customer_id", "first_name last_name phone_number email")
      .populate({
        path: "customer_vehicle_id",
        populate: [
          { path: "vehicle_make", select: "makeName" },
          { path: "vehicle_model", select: "modelName" },
        ],
      })
      .sort(
        timing === "scheduled" || !timing
          ? { scheduled_for: 1, createdAt: -1 }
          : { createdAt: -1 }
      )
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const docs = await query;
    const srIds = docs.map((d) => d._id);
    const leads = await Lead.find({
      service_request_id: { $in: srIds },
    }).select("_id service_request_id");
    const leadBySrId = Object.fromEntries(
      leads.map((l) => [l.service_request_id.toString(), l._id.toString()])
    );

    const total = await cachedCount(ServiceRequest, filter, {
      ttlMs: 15000,
      key: `sr:${status || "default"}:${search}`,
    });

    const { unanswered_minutes: unansweredMinutes } = await getServiceBooking();
    const view = { unansweredMinutes, now: new Date() };
    res.json({
      requests: [...offers, ...docs.map((d) => mapServiceRequest(d, leadBySrId, view))],
      pagination: { page, limit, total },
      awaiting_customer: offers.length,
      unanswered_minutes: unansweredMinutes,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({
      error: "Failed to fetch service requests",
      details: err.message,
    });
  }
};

const getServiceRequestById = async (req, res) => {
  try {
    const doc = await ServiceRequest.findById(req.params.id)
      .populate("customer_id", "first_name last_name phone_number email")
      .populate({
        path: "customer_vehicle_id",
        populate: [
          { path: "vehicle_make", select: "makeName" },
          { path: "vehicle_model", select: "modelName" },
        ],
      });
    if (!doc) {
      return res.status(404).json({ error: "Service request not found" });
    }
    const linkedLead = await Lead.findOne({
      service_request_id: doc._id,
    }).select("_id");
    const leadBySrId = linkedLead
      ? { [doc._id.toString()]: linkedLead._id.toString() }
      : {};
    const { unanswered_minutes: unansweredMinutes } = await getServiceBooking();
    // ?photos=0: the booking popup only checks whether the booking is still
    // open and which lead it has; the photos can be large.
    const withPhotos = String(req.query?.photos ?? "1") !== "0";
    res.json({
      request: mapServiceRequest(doc, leadBySrId, { withPhotos, unansweredMinutes }),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({
      error: "Failed to fetch service request",
      details: err.message,
    });
  }
};

/**
 * POST /api/service-requests/:id/decline  { reason? }
 * Staff cannot take a booking: it is closed, its lead is marked lost, and the
 * customer is told (inbox + push), with the reason if one was given. Only a
 * booking with no job yet can be declined; after that, cancel the job.
 */
const declineServiceRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const reason = cleanText(req.body?.reason, 300);
    const adminId = req.user?.id || req.user?._id || null;

    const updated = await ServiceRequest.findOneAndUpdate(
      { _id: id, status: "pending", job_id: null },
      {
        $set: {
          status: "cancelled",
          cancel_reason: reason ? `Declined: ${reason}` : "Declined by staff",
          cancelled_at: new Date(),
          declined_by: adminId,
        },
      },
      { new: true }
    );
    if (!updated) {
      const current = await ServiceRequest.findById(id).select("status job_id");
      if (!current) return res.status(404).json({ error: "Service request not found" });
      if (current.job_id) {
        return res.status(409).json({
          error: "A job exists for this request. Cancel the job instead.",
          code: "SERVICE_REQUEST_HAS_JOB",
          job_id: String(current.job_id),
        });
      }
      return res.status(400).json({
        error: "Only a pending request can be declined",
        code: "SERVICE_REQUEST_NOT_DECLINABLE",
      });
    }

    await Lead.updateOne(
      { service_request_id: updated._id, status: { $in: ["new", "contacted", "qualified"] } },
      { $set: { status: "lost", lost_reason: reason || "Declined by staff" } }
    ).catch((err) => console.error("decline: lead update failed:", err.message));

    await notifyCustomerSafe(
      updated.customer_id,
      "bookingDeclined",
      {
        service_request_id: updated._id,
        service_type: updated.service_type,
        reason,
      },
      { dedupeKey: `bookingDeclined:${updated._id}` }
    );

    await recordAudit({
      req,
      action: "service_request.decline",
      entityType: "service_request",
      entityId: updated._id,
      changes: { status: { from: "pending", to: "cancelled" }, reason },
    }).catch((err) => console.error("decline: audit failed:", err.message));

    res.json({ message: "Service request declined", request: mapServiceRequest(updated) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to decline service request", details: err.message });
  }
};

/**
 * POST /api/service-requests/offers/:id/open-lead
 * Open (or create) a lead for a free-inspection offer so dispatch can convert
 * it to a job whether the customer has confirmed in the app or not.
 */
const openOfferLead = async (req, res) => {
  try {
    const doc = await FreeInspection.findById(req.params.offerId)
      .populate("customer_id", "first_name last_name phone_number email")
      .populate({
        path: "customer_vehicle_id",
        populate: [
          { path: "vehicle_make", select: "makeName" },
          { path: "vehicle_model", select: "modelName" },
        ],
      });
    if (!doc) {
      return res.status(404).json({ error: "Free inspection offer not found" });
    }
    const pending = ["proposed", "time_requested"];
    if (!pending.includes(doc.status) && !doc.lead_id) {
      return res.status(400).json({
        error: "This offer is no longer waiting for the customer",
        code: "OFFER_NOT_PENDING",
      });
    }
    const lead = await ensureLeadFromFreeInspectionOffer(doc);
    if (!lead) {
      return res.status(500).json({ error: "Could not open a lead for this offer" });
    }
    const populated = await Lead.findById(lead._id).populate("source", "mainSourceName");
    res.json({ lead: mapLead(populated) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to open lead", details: err.message });
  }
};

module.exports = {
  getServiceRequests,
  getServiceRequestById,
  declineServiceRequest,
  openOfferLead,
  mapServiceRequest,
};
