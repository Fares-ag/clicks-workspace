const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  ServiceRequest,
  SOSRequest,
  Customer,
  CustomerVehicle,
} = require("../../../clicks-shared/models");
const {
  ensureLeadFromServiceRequest,
} = require("../../../clicks-shared/services/leadFromServiceRequest");
const {
  resolveBookableService,
  assertSlotAvailable,
  fullSlotsForDay,
  cleanText,
  OPEN_STATUSES,
  bookingPhotosEnabled,
} = require("../../../clicks-shared/services/serviceBooking");
const Lead = require("../../../clicks-shared/models/Lead");

/** Photos a customer may attach to one booking. */
const MAX_PHOTOS = 4;
/** Without blob storage a photo is kept inline; refuse ones too big for that. */
const MAX_INLINE_PHOTO_CHARS = 600 * 1024;

/**
 * The booking as the app and the admin alerts see it.
 *
 * `lead_id` is the booking's lead, so "Open lead" on the admin popup opens it
 * (dispatcher QA, 28 Nov). populateForResponse looks it up; a caller that
 * has just made the lead passes it in.
 */
function mapServiceRequest(doc, { leadId } = {}) {
  if (!doc) return null;
  const knownLeadId = leadId || doc.$locals?.lead_id || null;
  const o = doc.toObject ? doc.toObject() : doc;
  const customer =
    o.customer_id && typeof o.customer_id === "object" ? o.customer_id : null;
  const vehicle =
    o.customer_vehicle_id && typeof o.customer_vehicle_id === "object"
      ? o.customer_vehicle_id
      : null;
  const [longitude, latitude] = o.location?.coordinates || [0, 0];

  return {
    id: o._id.toString(),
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
    },
    note: o.customer_note || "",
    photos: Array.isArray(o.photos) ? o.photos : [],
    rescheduled_at: o.rescheduled_at || null,
    job_id: o.job_id?.toString() || null,
    lead_id: knownLeadId ? String(knownLeadId) : null,
    cancel_reason: o.cancel_reason || null,
    membership_cover: o.membership_cover || "none",
    membership_subscription_id:
      o.membership_subscription_id?.toString() || null,
    membership_discount_percent: Number(o.membership_discount_percent || 0),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

/** Resubmits of the same booking inside this window return the original. */
const DEDUPE_WINDOW_MS = 2 * 60 * 1000;

function parseClientRequestId(raw) {
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 64) : null;
}

async function populateForResponse(id) {
  const doc = await ServiceRequest.findById(id)
    .populate("customer_id", "first_name last_name phone_number email")
    .populate({
      path: "customer_vehicle_id",
      populate: [
        { path: "vehicle_make", select: "makeName" },
        { path: "vehicle_model", select: "modelName" },
      ],
    });
  if (doc) {
    // Read by mapServiceRequest: every alert built from this (new booking,
    // new time, still unanswered) can open the booking's lead.
    const lead = await Lead.findOne({ service_request_id: doc._id })
      .select("_id")
      .lean()
      .catch(() => null);
    doc.$locals.lead_id = lead ? String(lead._id) : null;
  }
  return doc;
}

async function respondExisting(res, existing) {
  const populated = await populateForResponse(existing._id);
  return res.status(200).json({
    message: "Service request already received",
    duplicate: true,
    service_request: mapServiceRequest(populated || existing),
  });
}

/**
 * Same customer, same service, same vehicle (or both skipped), same timing
 * and slot, submitted within DEDUPE_WINDOW_MS — a timed-out resubmit, not a
 * second booking (scenario 53).
 *
 * The service is part of the match. Without it a customer who booked an oil
 * change and then a car wash for the same slot got the oil change back with
 * a 200, and the app confirmed a car wash that was never created.
 */
function findRecentDuplicate({ customerId, serviceType, vehicleId, timing, scheduledFor }) {
  const filter = {
    customer_id: customerId,
    service_type: serviceType,
    timing,
    status: { $in: ["pending", "assigned"] },
    createdAt: { $gte: new Date(Date.now() - DEDUPE_WINDOW_MS) },
    customer_vehicle_id: vehicleId || null,
  };
  if (timing === "scheduled") filter.scheduled_for = scheduledFor;
  return ServiceRequest.findOne(filter).sort({ createdAt: -1 });
}

async function createServiceRequest(req, res) {
  try {
    const customer_id = String(req.user.id);
    const {
      customer_vehicle_id,
      latitude,
      longitude,
      service_type,
      timing,
      scheduled_for,
      skip_vehicle: skipVehicleRaw,
    } = req.body;
    const clientRequestId = parseClientRequestId(req.body?.client_request_id);

    // Idempotent replay: answer with the request this key already created,
    // before any rule that would now 409 because that request exists.
    if (clientRequestId) {
      const replay = await ServiceRequest.findOne({
        customer_id,
        client_request_id: clientRequestId,
      });
      if (replay) return respondExisting(res, replay);
    }

    let serviceType =
      typeof service_type === "string" && service_type.trim()
        ? service_type.trim()
        : null;
    if (!serviceType) {
      return res.status(400).json({
        error: "service_type is required",
        code: "SERVICE_TYPE_REQUIRED",
      });
    }

    const timingValue = timing === "scheduled" ? "scheduled" : "immediate";
    let scheduledFor = null;
    if (timingValue === "scheduled") {
      scheduledFor = scheduled_for ? new Date(scheduled_for) : null;
      if (!scheduledFor || Number.isNaN(scheduledFor.getTime())) {
        return res.status(400).json({
          error: "scheduled_for is required for scheduled requests",
          code: "SCHEDULED_FOR_REQUIRED",
        });
      }
      if (scheduledFor.getTime() < Date.now() - 60_000) {
        return res.status(400).json({
          error: "scheduled_for must be in the future",
          code: "SCHEDULED_FOR_PAST",
        });
      }
    }

    // Only services on the list, switched on, and asked for in a way that
    // service allows ("now" or a chosen time).
    serviceType = await resolveBookableService(serviceType, timingValue);

    if (
      latitude == null ||
      longitude == null ||
      Number.isNaN(Number(latitude)) ||
      Number.isNaN(Number(longitude))
    ) {
      return res.status(400).json({
        error: "Location is required",
        code: "SERVICE_LOCATION_REQUIRED",
      });
    }

    // The market of a booking is where its pin is, whatever the app says.
    const { countryFromPoint } = require("../../../clicks-shared/utils/serviceAreas");
    req.country = (await countryFromPoint(latitude, longitude, "services")).country;
    require("../utils/customerMarket").rememberCustomerMarket(req.user.id, req.country.code);

    const skipVehicle =
      skipVehicleRaw === true ||
      skipVehicleRaw === "true" ||
      (!customer_vehicle_id && skipVehicleRaw !== false);

    if (timingValue === "scheduled") {
      const { assertDispatchWindow } = require("../../../clicks-shared/utils/dispatchWindow");
      // Hours on the clock of the country the pin is in.
      scheduledFor = assertDispatchWindow(scheduledFor, { timeZone: req.country?.timezone });
    }

    // Timed-out resubmit without a key (older client) — same answer.
    const duplicate = await findRecentDuplicate({
      customerId: customer_id,
      serviceType,
      vehicleId: skipVehicle ? null : customer_vehicle_id,
      timing: timingValue,
      scheduledFor,
    }).catch(() => null);
    if (duplicate) return respondExisting(res, duplicate);

    if (timingValue === "scheduled") await assertSlotAvailable(scheduledFor);

    const {
      assertCustomerCanBook,
    } = require("../../../clicks-shared/utils/customerBookingGuard");
    await assertCustomerCanBook({
      customerId: customer_id,
      timing: timingValue,
      customerVehicleId: skipVehicle ? null : customer_vehicle_id,
    });

    if (timingValue === "immediate") {
      const activeSos = await SOSRequest.findOne({
        customer_id,
        status: { $in: ["pending", "in_call"] },
      });
      if (activeSos) {
        return res.status(409).json({
          error: "You already have an active SOS request",
          code: "SOS_ALREADY_ACTIVE",
          sos_id: activeSos._id.toString(),
        });
      }

      const pendingImmediate = await ServiceRequest.findOne({
        customer_id,
        timing: "immediate",
        status: "pending",
      });
      if (pendingImmediate) {
        return res.status(409).json({
          error: "You already have a pending service request",
          code: "SERVICE_REQUEST_ALREADY_ACTIVE",
          service_request_id: pendingImmediate._id.toString(),
        });
      }
    }

    const customer = await Customer.findById(customer_id);
    if (!customer) {
      return res.status(404).json({ error: "Customer not found" });
    }

    let vehicle = null;
    if (!skipVehicle) {
      if (!customer_vehicle_id) {
        return res.status(400).json({
          error: "Please select a vehicle or choose Skip vehicle",
          code: "SERVICE_VEHICLE_REQUIRED",
        });
      }
      // Ownership check: the vehicle must belong to the authenticated customer,
      // otherwise a stranger's plate/details leak back in the 201 response.
      vehicle = await CustomerVehicle.findOne({
        _id: customer_vehicle_id,
        customer_id,
      })
        .populate("vehicle_make")
        .populate("vehicle_model");
      if (!vehicle) {
        return res.status(404).json({
          error: "Vehicle not found",
          code: "SERVICE_VEHICLE_NOT_FOUND",
        });
      }
    }

    const {
      resolveCover,
      stampRequestMembership,
    } = require("../../../clicks-shared/services/membershipEntitlement");
    // Counted in the week or month of the appointment, not of the booking.
    const cover = await resolveCover({
      customerId: customer_id,
      vehicleId: vehicle?._id,
      serviceType,
      at: scheduledFor || undefined,
      // A package only ever pays in its own market.
      countryCode: req.country.code,
    });
    const requestFields = {
      countryCode: req.country.code,
      customer_id,
      ...(vehicle ? { customer_vehicle_id: vehicle._id } : {}),
      service_type: serviceType,
      timing: timingValue,
      scheduled_for: scheduledFor,
      location: {
        type: "Point",
        coordinates: [Number(longitude), Number(latitude)],
      },
      location_source: req.body?.location_source === "pin" ? "pin" : "gps",
      location_label: cleanText(req.body?.address, 300),
      customer_note: cleanText(req.body?.note, 500),
      status: "pending",
      client_request_id: clientRequestId,
    };
    stampRequestMembership(requestFields, cover);

    let doc;
    try {
      doc = await ServiceRequest.create(requestFields);
    } catch (createErr) {
      // Two submits with the same key raced past the replay check.
      if (createErr?.code === 11000 && clientRequestId) {
        const winner = await ServiceRequest.findOne({
          customer_id,
          client_request_id: clientRequestId,
        });
        if (winner) return respondExisting(res, winner);
      }
      throw createErr;
    }

    const populated = await populateForResponse(doc._id);

    // Only a genuinely new request creates a Lead (duplicates return above).
    // Made before the alert, so the alert carries its id.
    const lead = await ensureLeadFromServiceRequest(populated);

    const payload = mapServiceRequest(populated, { leadId: lead?._id });

    const notify = req.app.get("notifyAdminServiceRequest");
    if (typeof notify === "function") {
      notify(payload);
    }

    res.status(201).json({
      message: "Service request created",
      service_request: payload,
    });
  } catch (err) {
    console.error("createServiceRequest error:", err);
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      error: err.message || "Failed to create service request",
      code: err.code,
      details: err.message,
    });
  }
}

async function getActiveServiceRequest(req, res) {
  try {
    const {
      findActiveServiceRequest,
    } = require("../../../clicks-shared/utils/customerBookingGuard");
    // Finished jobs no longer count, and a scheduled booking only counts from
    // its active window (scenarios 54, 55).
    const found = await findActiveServiceRequest(req.user.id);
    const active = found
      ? await found.populate({
          path: "customer_vehicle_id",
          populate: [
            { path: "vehicle_make" },
            { path: "vehicle_model" },
          ],
        })
      : null;

    res.json({
      active_service_request: active ? mapServiceRequest(active) : null,
      has_active_service_request: !!active,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({
      error: "Fetch active service request failed",
      details: err.message,
    });
  }
}

async function cancelServiceRequest(req, res) {
  try {
    const customer_id = String(req.user.id);
    const { id } = req.params;
    const reason = req.body?.reason || "cancelled_by_customer";

    const doc = await ServiceRequest.findById(id);
    if (!doc) {
      return res.status(404).json({ error: "Service request not found" });
    }
    if (String(doc.customer_id) !== customer_id) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (doc.status === "cancelled") {
      return res.json({
        message: "Service request cancelled",
        service_request: mapServiceRequest(doc),
      });
    }

    const updated = await ServiceRequest.findOneAndUpdate(
      { _id: id, customer_id, status: "pending" },
      {
        $set: {
          status: "cancelled",
          cancel_reason: String(reason).slice(0, 500),
          cancelled_at: new Date(),
        },
      },
      { new: true }
    );
    if (!updated) {
      const current = await ServiceRequest.findById(id).select("status job_id");
      if (current?.job_id && current.status === "assigned") {
        // A job exists now — cancel that instead (same free/fee rules).
        return res.status(409).json({
          error: "A job has been created for this request — cancel the job instead",
          code: "SERVICE_REQUEST_HAS_JOB",
          job_id: String(current.job_id),
        });
      }
      return res.status(400).json({
        error: "Only pending service requests can be cancelled",
        code: "SERVICE_REQUEST_NOT_CANCELLABLE",
      });
    }

    // Its lead must not be sent to a technician: lost, the way a booking
    // staff decline closes its lead (dispatcher QA, 28 Nov).
    await Lead.updateOne(
      {
        service_request_id: updated._id,
        status: { $in: Lead.OPEN_LEAD_STATUSES || ["new", "contacted", "qualified"] },
      },
      {
        $set: {
          status: "lost",
          lost_reason: "Customer cancelled the booking",
          lost_at: new Date(),
        },
      }
    ).catch((err) => console.error("cancel: lead not closed:", err.message));

    const notify = req.app.get("notifyAdminServiceRequestCancelled");
    if (typeof notify === "function") {
      notify({
        service_request_id: updated._id.toString(),
        customer_id,
      });
    }

    res.json({
      message: "Service request cancelled",
      service_request: mapServiceRequest(updated),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({
      error: "Failed to cancel service request",
      details: err.message,
    });
  }
}

/**
 * GET /api/service-requests/slots?date=YYYY-MM-DD
 * The times on that (Qatar) day that are already full, so the app can grey
 * them out. Empty until an admin sets a limit per time slot.
 */
async function getSlotAvailability(req, res) {
  try {
    const date = String(req.query.date || "");
    const { capacity, full } = await fullSlotsForDay(date);
    res.json({ date, capacity, full });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Could not load available times" });
  }
}

/**
 * POST /api/service-requests/:id/reschedule  { scheduled_for }
 * The customer moves a booking to another time. Only while no job exists:
 * once staff have created the job, the time is theirs to change.
 */
async function rescheduleServiceRequest(req, res) {
  try {
    const customer_id = String(req.user.id);
    const { id } = req.params;
    const { assertDispatchWindow } = require("../../../clicks-shared/utils/dispatchWindow");

    const doc = await ServiceRequest.findById(id);
    if (!doc) return res.status(404).json({ error: "Service request not found" });
    if (String(doc.customer_id) !== customer_id) {
      return res.status(403).json({ error: "Forbidden" });
    }
    // The hours are those of the booking's own market: an Egypt booking
    // is moved by Cairo's clock, not Doha's.
    const { getCountry } = require("../../../clicks-shared/services/countryRegistry");
    const bookingCountry = await getCountry(doc.countryCode || "QA");
    const when = assertDispatchWindow(req.body?.scheduled_for, {
      timeZone: bookingCountry?.timezone,
    });
    if (doc.job_id) {
      return res.status(409).json({
        error: "A technician is already arranged for this booking. Contact us to change the time.",
        code: "SERVICE_REQUEST_HAS_JOB",
        job_id: String(doc.job_id),
      });
    }
    if (doc.status !== "pending") {
      return res.status(400).json({
        error: "This booking can no longer be changed",
        code: "SERVICE_REQUEST_NOT_RESCHEDULABLE",
      });
    }
    const unchanged =
      doc.timing === "scheduled" &&
      doc.scheduled_for &&
      new Date(doc.scheduled_for).getTime() === when.getTime();
    if (unchanged) {
      const same = await populateForResponse(doc._id);
      return res.json({
        message: "Booking time unchanged",
        service_request: mapServiceRequest(same),
      });
    }

    await assertSlotAvailable(when, { excludeId: doc._id });

    const updated = await ServiceRequest.findOneAndUpdate(
      { _id: id, customer_id, status: "pending", job_id: null },
      {
        $set: {
          timing: "scheduled",
          scheduled_for: when,
          rescheduled_at: new Date(),
          // The new time gets its own reminder.
          reminder_sent_at: null,
        },
      },
      { new: true }
    );
    if (!updated) {
      return res.status(409).json({
        error: "This booking can no longer be changed",
        code: "SERVICE_REQUEST_NOT_RESCHEDULABLE",
      });
    }

    await Lead.updateOne(
      { service_request_id: updated._id, status: { $nin: ["converted", "lost"] } },
      { $set: { timing: "scheduled", preferredDateTime: when } }
    ).catch((err) => console.error("reschedule: lead update failed:", err.message));

    const populated = await populateForResponse(updated._id);
    const payload = mapServiceRequest(populated);
    const notify = req.app.get("notifyAdminServiceRequest");
    if (typeof notify === "function") notify({ ...payload, rescheduled: true });

    res.json({ message: "Booking time changed", service_request: payload });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      error: err.message || "Failed to change the booking time",
      code: err.code,
    });
  }
}

/**
 * POST /api/service-requests/:id/photos  (multipart, field "photo")
 * One photo per call, up to MAX_PHOTOS on a booking that is still open.
 * Refused while BOOKING_PHOTOS_ENABLED is not "true".
 */
async function addServiceRequestPhoto(req, res) {
  try {
    if (!bookingPhotosEnabled()) {
      return res.status(403).json({
        error: "Photos are not available yet",
        code: "PHOTOS_DISABLED",
      });
    }
    const customer_id = String(req.user.id);
    const { id } = req.params;
    const doc = await ServiceRequest.findById(id).select("customer_id status photos");
    if (!doc) return res.status(404).json({ error: "Service request not found" });
    if (String(doc.customer_id) !== customer_id) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (!OPEN_STATUSES.includes(doc.status)) {
      return res.status(400).json({
        error: "This booking is closed",
        code: "SERVICE_REQUEST_CLOSED",
      });
    }
    if (!req.file || !String(req.file.mimetype || "").startsWith("image/")) {
      return res.status(400).json({ error: "A photo is required", code: "PHOTO_REQUIRED" });
    }
    if ((doc.photos || []).length >= MAX_PHOTOS) {
      return res.status(400).json({
        error: `At most ${MAX_PHOTOS} photos per booking`,
        code: "PHOTO_LIMIT",
      });
    }

    const fileUploadService = require("../services/fileUploadService");
    const ext = (req.file.mimetype.split("/")[1] || "jpg").replace("jpeg", "jpg");
    const filename = `service-requests/${id}/photo-${Date.now()}.${ext}`;
    const url = await fileUploadService.uploadFile(req.file, filename);
    if (url.startsWith("data:") && url.length > MAX_INLINE_PHOTO_CHARS) {
      return res.status(503).json({
        error: "Photos cannot be saved right now",
        code: "PHOTO_STORAGE_UNAVAILABLE",
      });
    }

    // The size guard is in the filter, so two uploads at once cannot pass it.
    const updated = await ServiceRequest.findOneAndUpdate(
      { _id: id, customer_id, [`photos.${MAX_PHOTOS - 1}`]: { $exists: false } },
      { $push: { photos: url } },
      { new: true }
    );
    if (!updated) {
      return res.status(400).json({
        error: `At most ${MAX_PHOTOS} photos per booking`,
        code: "PHOTO_LIMIT",
      });
    }
    res.status(201).json({ photos: updated.photos });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to save the photo", details: err.message });
  }
}

module.exports = {
  createServiceRequest,
  getActiveServiceRequest,
  cancelServiceRequest,
  getSlotAvailability,
  rescheduleServiceRequest,
  addServiceRequestPhoto,
  mapServiceRequest,
  populateForResponse,
};
