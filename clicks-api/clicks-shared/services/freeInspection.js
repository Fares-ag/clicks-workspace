/**
 * The free inspection for an onboarded customer (one per customer).
 *
 *   staff propose a time  ->  the customer confirms it in the app
 *                         ->  or asks for another time, and staff propose again
 *
 * Only the confirmation creates a booking: a scheduled ServiceRequest for
 * "Free Inspection" and its lead, which the job dispatcher converts into a
 * job like any other app booking. From then on the booking's own rules apply
 * (reminder, change of time, cancel), and this record follows it: a cancelled
 * booking frees the inspection to be offered again, a finished one uses it.
 *
 * Used by both APIs: the admin API proposes and withdraws, the customer API
 * confirms and asks for another time.
 */
const FreeInspection = require("../models/FreeInspection");
const CustomerOnboarding = require("../models/CustomerOnboarding");
const CustomerVehicle = require("../models/CustomerVehicle");
const ServiceRequest = require("../models/ServiceRequest");
const Lead = require("../models/Lead");
const Job = require("../models/Job");
const { assertDispatchWindow } = require("../utils/dispatchWindow");
const { assertSlotAvailable, cleanText, formatQatarWhen } = require("./serviceBooking");
const {
  ensureLeadFromServiceRequest,
  refreshLeadFromOffer,
} = require("./leadFromServiceRequest");
const { notifyCustomerSafe } = require("./notifyCustomer");

const { PENDING_STATUSES } = FreeInspection;

/** The service name on the booking, the lead and in the app's translations. */
const SERVICE_TYPE = "Free Inspection";
/** The job type the dispatcher's form starts from when converting the lead. */
const JOB_TYPE = "Inspection";
/** A minute of grace, as for every other booking time. */
const PAST_GRACE_MS = 60 * 1000;

const VEHICLE_POPULATE = {
  path: "customer_vehicle_id",
  populate: [
    { path: "vehicle_make", select: "makeName" },
    { path: "vehicle_model", select: "modelName" },
  ],
};

function inspectionError(status, code, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

/**
 * The clock of a market, by its code: an Egypt offer is read and checked in
 * Cairo time (18 Dec 2026). No code: the market being worked in, else Qatar.
 */
async function zoneOfCode(code) {
  const { currentTimezone } = require("../utils/countryContext");
  if (!code) return currentTimezone("Asia/Qatar");
  const country = await require("./countryRegistry").getCountry(code).catch(() => null);
  return country?.timezone || currentTimezone("Asia/Qatar");
}

/** A booking time that passes the same rules as a booking made in the app. */
function parseWhen(raw, { subject = "Choose the date and time", timeZone } = {}) {
  if (raw == null || raw === "") throw inspectionError(400, "SCHEDULED_FOR_REQUIRED", subject);
  const zone = timeZone || require("../utils/countryContext").currentTimezone("Asia/Qatar");
  try {
    return assertDispatchWindow(raw, { timeZone: zone });
  } catch (err) {
    if (err.code === "SCHEDULED_FOR_PAST") {
      throw inspectionError(400, err.code, "Choose a time in the future");
    }
    if (err.code === "SCHEDULED_FOR_REQUIRED") {
      throw inspectionError(400, err.code, subject);
    }
    if (err.code === "DISPATCH_WINDOW") {
      const tooFar = /too far/i.test(err.message);
      throw inspectionError(
        400,
        err.code,
        tooFar
          ? "That date is too far ahead. Choose a nearer date."
          : zone === "Asia/Qatar"
            ? "That time is outside working hours (06:00 to 22:00, Qatar time)"
            : "That time is outside working hours (06:00 to 22:00, local time)"
      );
    }
    throw err;
  }
}

function when(date, timeZone) {
  return formatQatarWhen(date, "en-GB", timeZone);
}

function vehicleSummary(vehicle) {
  if (!vehicle || typeof vehicle !== "object" || !vehicle._id) return null;
  return {
    id: String(vehicle._id),
    make: vehicle.vehicle_make?.makeName || "",
    model: vehicle.vehicle_model?.modelName || "",
    year: vehicle.year || null,
    color: vehicle.vehicle_color || "",
    plate: vehicle.plate_number || "",
  };
}

// ---------------------------------------------------------------------------
// The staff-side record (the onboarding list and the customer's page)
// ---------------------------------------------------------------------------

/**
 * Keep the onboarding record in step: its `inspection_status` is what the
 * list filters and counts by, and the note is the line staff read in the
 * customer's history. Never throws.
 */
async function mirrorToOnboarding(customerId, status, note, actor = null) {
  try {
    const update = { $set: { inspection_status: status, inspection_updated_at: new Date() } };
    if (note) {
      update.$push = {
        notes: {
          kind: "system",
          text: String(note).slice(0, 2000),
          by: actor?.id || null,
          by_name: actor?.name || "",
          at: new Date(),
        },
      };
    }
    await CustomerOnboarding.updateOne({ customer_id: customerId }, update);
  } catch (err) {
    console.error("[free-inspection] onboarding record not updated:", err.message);
  }
}

function pushEvent(doc, kind, { actor = null, at = new Date(), time = null, text = "" } = {}) {
  doc.events.push({
    kind,
    at,
    by_admin: actor?.id || null,
    by_name: actor?.name || (actor ? "Staff" : "Customer"),
    when: time,
    text: cleanText(text, 500),
  });
  // The history is for reading, not an audit log; keep it short.
  if (doc.events.length > 40) doc.events.splice(0, doc.events.length - 40);
}

/**
 * Bring confirmed inspections in step with their bookings: a booking that was
 * cancelled (by the customer, by staff, or with its job) frees the inspection
 * to be offered again; a finished one uses it. Bookings are closed in several
 * places, so this is checked on read instead of hooked into each of them.
 */
async function syncWithBookings(filter = {}) {
  const confirmed = await FreeInspection.find({ ...filter, status: "confirmed" })
    .select("_id customer_id service_request_id job_id")
    .limit(500)
    .lean();
  if (!confirmed.length) return 0;

  const ids = confirmed.map((c) => c.service_request_id).filter(Boolean);
  const bookings = ids.length
    ? await ServiceRequest.find({ _id: { $in: ids } })
        .select("status cancel_reason completed_at cancelled_at")
        .lean()
    : [];
  const byId = new Map(bookings.map((b) => [String(b._id), b]));

  // Offers dispatch made into a job before the customer confirmed: no
  // booking, so the job says whether the visit happened.
  const jobIds = confirmed.filter((c) => !c.service_request_id && c.job_id).map((c) => c.job_id);
  const jobs = jobIds.length
    ? await Job.find({ _id: { $in: jobIds } })
        .select("job_status completed_at cancelled_at cancellation_reason deleted_at")
        .lean()
    : [];
  const jobById = new Map(jobs.map((j) => [String(j._id), j]));

  let changed = 0;
  for (const row of confirmed) {
    let booking;
    if (!row.service_request_id && row.job_id) {
      const job = jobById.get(String(row.job_id));
      // The same shape as a booking, read from the job.
      booking = job
        ? {
            status: job.deleted_at ? "cancelled" : job.job_status,
            completed_at: job.completed_at,
            cancelled_at: job.cancelled_at || job.deleted_at,
            cancel_reason: job.cancellation_reason,
          }
        : null;
    } else {
      booking = row.service_request_id ? byId.get(String(row.service_request_id)) : null;
    }
    // A booking that no longer exists is a cancelled one.
    const closedAs = !booking ? "cancelled" : booking.status;
    if (closedAs !== "cancelled" && closedAs !== "completed") continue;

    const doc = await FreeInspection.findOne({ _id: row._id, status: "confirmed" });
    if (!doc) continue;
    const at =
      (closedAs === "completed" ? booking?.completed_at : booking?.cancelled_at) || new Date();
    if (closedAs === "completed") {
      doc.status = "completed";
      doc.completed_at = at;
      pushEvent(doc, "completed", { actor: { name: "System" }, at });
      await doc.save();
      await mirrorToOnboarding(doc.customer_id, "completed", "Free inspection done.");
    } else {
      const reason = cleanText(booking?.cancel_reason, 200);
      doc.status = "cancelled";
      doc.cancelled_at = at;
      doc.cancel_reason = "The booking was cancelled";
      pushEvent(doc, "booking_cancelled", { actor: { name: "System" }, at, text: reason });
      await doc.save();
      await mirrorToOnboarding(
        doc.customer_id,
        "cancelled",
        "The free inspection booking was cancelled. It can be offered again."
      );
    }
    changed += 1;
  }
  return changed;
}

/** What the booking and its job are doing, for staff who cannot open them. */
async function bookingProgress(doc) {
  if (!doc.service_request_id && doc.job_id) return jobProgress(doc);
  if (!doc.service_request_id) return null;
  const booking = await ServiceRequest.findById(doc.service_request_id)
    .select("status scheduled_for job_id location_label rescheduled_at")
    .lean();
  if (!booking) return null;
  const [lead, job] = await Promise.all([
    Lead.findOne({ service_request_id: booking._id }).select("status job_id").lean(),
    booking.job_id
      ? Job.findById(booking.job_id).select("job_status job_reference dateTime").lean()
      : null,
  ]);
  let stage = "waiting_for_dispatch";
  if (booking.status === "completed") stage = "done";
  else if (booking.status === "cancelled") stage = "cancelled";
  else if (job) stage = "job_created";
  return {
    stage,
    service_request_id: String(booking._id),
    scheduled_for: booking.scheduled_for || null,
    moved_by_customer: Boolean(booking.rescheduled_at),
    address: booking.location_label || "",
    lead_id: lead ? String(lead._id) : null,
    lead_status: lead?.status || null,
    job_id: job ? String(job._id) : null,
    job_reference: job?.job_reference || "",
    job_status: job?.job_status || null,
  };
}

/** bookingProgress for an offer dispatch made into a job without a booking. */
async function jobProgress(doc) {
  const [lead, job] = await Promise.all([
    doc.lead_id ? Lead.findById(doc.lead_id).select("status location_label").lean() : null,
    Job.findById(doc.job_id).select("job_status job_reference dateTime location_label").lean(),
  ]);
  let stage = "job_created";
  if (job?.job_status === "completed") stage = "done";
  else if (!job || job.job_status === "cancelled") stage = "cancelled";
  return {
    stage,
    // Made into a job by dispatch: the customer never confirmed in the app.
    by_dispatch: true,
    service_request_id: null,
    scheduled_for: job?.dateTime || doc.proposed_for || null,
    moved_by_customer: false,
    address: job?.location_label || lead?.location_label || "",
    lead_id: doc.lead_id ? String(doc.lead_id) : null,
    lead_status: lead?.status || null,
    job_id: job ? String(job._id) : String(doc.job_id),
    job_reference: job?.job_reference || "",
    job_status: job?.job_status || null,
  };
}

/** The inspection as staff see it on the customer's page, or null. */
async function staffView(customerId) {
  await syncWithBookings({ customer_id: customerId }).catch((err) =>
    console.error("[free-inspection] sync failed:", err.message)
  );
  const doc = await FreeInspection.findOne({ customer_id: customerId }).populate(VEHICLE_POPULATE);
  if (!doc) return null;
  const now = Date.now();
  return {
    id: String(doc._id),
    status: doc.status,
    proposed_for: doc.proposed_for,
    proposed_at: doc.proposed_at,
    proposed_by_name: doc.proposed_by_name || "",
    proposal_count: doc.proposal_count || 0,
    // The offered time went by without an answer.
    time_passed:
      doc.status === "proposed" && doc.proposed_for
        ? new Date(doc.proposed_for).getTime() < now
        : false,
    staff_note: doc.staff_note || "",
    vehicle: vehicleSummary(doc.customer_vehicle_id),
    requested_for: doc.requested_for,
    requested_note: doc.requested_note || "",
    requested_at: doc.requested_at,
    confirmed_at: doc.confirmed_at,
    completed_at: doc.completed_at,
    cancelled_at: doc.cancelled_at,
    cancel_reason: doc.cancel_reason || "",
    can_offer: doc.status !== "confirmed" && doc.status !== "completed",
    can_withdraw: PENDING_STATUSES.includes(doc.status),
    booking: doc.status === "confirmed" || doc.status === "completed" ? await bookingProgress(doc) : null,
    events: [...doc.events]
      .sort((a, b) => new Date(b.at) - new Date(a.at))
      .slice(0, 20)
      .map((e) => ({ kind: e.kind, at: e.at, by_name: e.by_name || "", when: e.when, text: e.text || "" })),
  };
}

// ---------------------------------------------------------------------------
// Staff: propose / change the time, withdraw
// ---------------------------------------------------------------------------

async function ownedVehicle(customerId, vehicleId) {
  if (!vehicleId) return null;
  return CustomerVehicle.findOne({ _id: vehicleId, customer_id: customerId })
    .populate("vehicle_make", "makeName")
    .populate("vehicle_model", "modelName");
}

/**
 * Offer the free inspection at a time, or change the time of an offer the
 * customer has not confirmed. The customer is told in the app.
 *
 * @param {{ customer: object, onboardingId?: any, actor: {id: any, name: string},
 *           scheduledFor: any, vehicleId?: any, note?: string }} input
 */
async function propose({ customer, onboardingId = null, actor, scheduledFor, vehicleId, note }) {
  if (!customer?._id) throw inspectionError(404, "NOT_FOUND", "The customer account no longer exists");
  if (customer.deleted_at) {
    throw inspectionError(409, "ACCOUNT_DELETED", "This account was deleted by the customer");
  }
  const time = parseWhen(scheduledFor);
  await assertSlotAvailable(time);

  let vehicle = null;
  if (vehicleId) {
    vehicle = await ownedVehicle(customer._id, vehicleId);
    if (!vehicle) throw inspectionError(400, "VEHICLE_NOT_FOUND", "That car is not on this account");
  }

  await syncWithBookings({ customer_id: customer._id });
  let doc = await FreeInspection.findOne({ customer_id: customer._id });
  if (!doc) {
    // A customer has one free inspection in all. One offered by another
    // market's staff is not this market's to change.
    const { runUnscoped } = require("../utils/countryContext");
    const elsewhere = await runUnscoped(() =>
      FreeInspection.findOne({ customer_id: customer._id }).select("_id").lean()
    );
    if (elsewhere) {
      throw inspectionError(
        409,
        "INSPECTION_OTHER_COUNTRY",
        "This customer's free inspection is with our team in another country"
      );
    }
  }
  if (doc?.status === "confirmed") {
    throw inspectionError(
      409,
      "INSPECTION_ALREADY_BOOKED",
      "The customer has already confirmed the free inspection. The booking is with dispatch."
    );
  }
  if (doc?.status === "completed") {
    throw inspectionError(
      409,
      "INSPECTION_ALREADY_USED",
      "This customer has already had their free inspection"
    );
  }

  const changing = doc && PENDING_STATUSES.includes(doc.status);
  if (!doc) doc = new FreeInspection({ customer_id: customer._id });
  const now = new Date();
  doc.onboarding_id = onboardingId || doc.onboarding_id || null;
  doc.status = "proposed";
  doc.proposed_for = time;
  doc.proposed_at = now;
  doc.proposed_by = actor?.id || null;
  doc.proposed_by_name = actor?.name || "";
  doc.proposal_count = (doc.proposal_count || 0) + 1;
  doc.customer_vehicle_id = vehicle ? vehicle._id : null;
  doc.staff_note = cleanText(note, 300);
  doc.requested_for = null;
  doc.requested_note = "";
  doc.requested_at = null;
  doc.confirmed_at = null;
  doc.service_request_id = null;
  // Re-linked just below when the offer's lead is still open.
  doc.lead_id = null;
  doc.job_id = null;
  doc.cancelled_at = null;
  doc.cancel_reason = "";
  pushEvent(doc, changing ? "time_changed" : "proposed", { actor, at: now, time });
  try {
    await doc.save();
  } catch (err) {
    // Two people offered it in the same instant; the first one stands.
    if (err?.code === 11000) {
      throw inspectionError(409, "INSPECTION_BUSY", "Someone else just offered it. Reload the page.");
    }
    throw err;
  }

  // A lead dispatch opened from this offer follows the new time and car; one
  // left from an earlier round (lost, or its job or booking was cancelled)
  // is let go, so "Open lead" makes a fresh one with this offer's time.
  const lead = await refreshLeadFromOffer(doc._id);
  if (lead) doc.lead_id = lead._id;

  await mirrorToOnboarding(
    customer._id,
    "proposed",
    changing
      ? `Free inspection time changed to ${when(time)}. Waiting for the customer to confirm.`
      : `Free inspection offered for ${when(time)}. Waiting for the customer to confirm.`,
    actor
  );

  // Inbox row always (it is there when they first sign in); the push reaches
  // them only once the app is installed and signed in.
  await notifyCustomerSafe(
    customer._id,
    "inspectionProposed",
    {
      inspection_id: String(doc._id),
      scheduled_for: time,
      when: formatQatarWhen(time, "en-GB"),
      when_ar: formatQatarWhen(time, "ar"),
      changed: Boolean(changing),
    },
    { dedupeKey: `inspectionProposed:${doc._id}:${doc.proposal_count}` }
  );
  return doc;
}

/** Take back an offer the customer has not confirmed. */
async function withdraw({ customerId, actor, reason }) {
  const doc = await FreeInspection.findOne({ customer_id: customerId });
  if (!doc || !PENDING_STATUSES.includes(doc.status)) {
    throw inspectionError(
      409,
      "INSPECTION_NOT_PENDING",
      doc?.status === "confirmed"
        ? "The customer has already confirmed. Dispatch can decline the booking."
        : "There is no open offer to withdraw"
    );
  }
  const why = cleanText(reason, 300);
  const now = new Date();
  const claimed = await FreeInspection.findOneAndUpdate(
    { _id: doc._id, status: { $in: PENDING_STATUSES } },
    { $set: { status: "cancelled", cancelled_at: now, cancel_reason: why || "Withdrawn by staff" } },
    { new: true }
  );
  if (!claimed) {
    throw inspectionError(409, "INSPECTION_NOT_PENDING", "The customer has just answered. Reload the page.");
  }
  pushEvent(claimed, "withdrawn", { actor, at: now, text: why });
  await claimed.save();
  // A lead dispatch opened from the offer must not send a technician now.
  await Lead.updateOne(
    {
      free_inspection_id: claimed._id,
      status: { $in: Lead.OPEN_LEAD_STATUSES || ["new", "contacted", "qualified"] },
      job_id: null,
    },
    {
      $set: {
        status: "lost",
        lost_reason: why ? `Free inspection offer withdrawn: ${why}` : "Free inspection offer withdrawn",
        lost_at: now,
      },
    }
  ).catch((err) => console.error("[free-inspection] lead not closed:", err.message));
  await mirrorToOnboarding(
    customerId,
    "cancelled",
    why ? `Free inspection offer withdrawn: ${why}` : "Free inspection offer withdrawn.",
    actor
  );
  // No message to the customer: staff withdraw after speaking to them, and
  // the card leaves Home the next time the app refreshes.
  return claimed;
}

// ---------------------------------------------------------------------------
// Customer: what they see, ask for another time, confirm
// ---------------------------------------------------------------------------

/** The open offer as the customer app shows it, or null. */
async function customerView(customerId) {
  if (!customerId) return null;
  const doc = await FreeInspection.findOne({
    customer_id: customerId,
    status: { $in: PENDING_STATUSES },
  }).populate(VEHICLE_POPULATE);
  if (!doc) return null;
  return {
    id: String(doc._id),
    status: doc.status,
    service_type: SERVICE_TYPE,
    proposed_for: doc.proposed_for,
    // The offered time has gone by: the app offers only "Ask for another time".
    time_passed: doc.proposed_for
      ? new Date(doc.proposed_for).getTime() < Date.now() - PAST_GRACE_MS
      : false,
    note: doc.staff_note || "",
    vehicle: vehicleSummary(doc.customer_vehicle_id),
    requested_for: doc.requested_for,
    requested_note: doc.requested_note || "",
  };
}

/** The customer cannot make the offered time and says when suits them. */
async function requestAnotherTime({ customerId, preferredFor, note }) {
  if (preferredFor == null || preferredFor === "") {
    throw inspectionError(400, "SCHEDULED_FOR_REQUIRED", "Choose the time that suits you");
  }
  const doc = await FreeInspection.findOne({ customer_id: customerId });
  if (!doc || !PENDING_STATUSES.includes(doc.status)) {
    throw inspectionError(409, "INSPECTION_NOT_PENDING", "This offer is no longer open");
  }
  // The hours are those of the market that made the offer.
  const zone = await zoneOfCode(doc.countryCode);
  const time = parseWhen(preferredFor, { subject: "Choose the time that suits you", timeZone: zone });
  const text = cleanText(note, 300);
  const now = new Date();
  const updated = await FreeInspection.findOneAndUpdate(
    { _id: doc._id, status: { $in: PENDING_STATUSES } },
    {
      $set: {
        status: "time_requested",
        requested_for: time,
        requested_note: text,
        requested_at: now,
      },
    },
    { new: true }
  );
  if (!updated) {
    throw inspectionError(409, "INSPECTION_NOT_PENDING", "This offer is no longer open");
  }
  pushEvent(updated, "time_requested", { at: now, time, text });
  await updated.save();
  // An open lead from the offer shows the time the customer asked for.
  await refreshLeadFromOffer(updated._id);
  await mirrorToOnboarding(
    customerId,
    "time_requested",
    text
      ? `Customer asked for another time for the free inspection: ${when(time, zone)}. "${text}"`
      : `Customer asked for another time for the free inspection: ${when(time, zone)}.`
  );
  return updated;
}

function populateBooking(id) {
  return ServiceRequest.findById(id)
    .populate("customer_id", "first_name last_name phone_number email")
    .populate(VEHICLE_POPULATE);
}

/**
 * The customer confirms the offered time and says where to come. Creates the
 * booking and its lead. Confirming twice returns the same booking.
 *
 * @returns {Promise<{ inspection: object, serviceRequest: object, created: boolean }>}
 */
async function confirm({
  customerId,
  latitude,
  longitude,
  address,
  locationSource,
  vehicleId,
}) {
  const doc = await FreeInspection.findOne({ customer_id: customerId });
  if (!doc) throw inspectionError(404, "INSPECTION_NOT_FOUND", "There is no free inspection to confirm");

  if (doc.status === "confirmed" && doc.service_request_id) {
    const existing = await populateBooking(doc.service_request_id);
    if (existing) return { inspection: doc, serviceRequest: existing, created: false };
  }
  if (doc.status === "confirmed" && doc.job_id) {
    // Dispatch arranged the visit with the customer and made the job already.
    throw inspectionError(
      409,
      "INSPECTION_ALREADY_BOOKED",
      "Our team has already arranged this visit with you."
    );
  }
  if (doc.status !== "proposed") {
    throw inspectionError(409, "INSPECTION_NOT_PENDING", "This offer is no longer open");
  }
  const time = doc.proposed_for;
  if (!time || new Date(time).getTime() < Date.now() - PAST_GRACE_MS) {
    throw inspectionError(
      409,
      "INSPECTION_TIME_PASSED",
      "That time has passed. Please ask for another time."
    );
  }

  const lat = Number(latitude);
  const lng = Number(longitude);
  if (
    latitude == null ||
    longitude == null ||
    latitude === "" ||
    longitude === "" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    throw inspectionError(400, "SERVICE_LOCATION_REQUIRED", "Location is required");
  }
  // The market of the booking is where its pin is.
  const { countryFromPoint } = require("../utils/serviceAreas");
  const { country: bookingCountry } = await countryFromPoint(lat, lng, "services");
  // The offer was made by one market's team: the visit is in that market.
  const registry = require("./countryRegistry");
  const offerCode = registry.countryCodeOf(doc);
  if (bookingCountry.code !== offerCode) {
    const offerCountry = await registry.getCountry(offerCode);
    const place = offerCountry?.names?.en || offerCountry?.brandName || "the country it was offered in";
    throw inspectionError(
      409,
      "INSPECTION_OTHER_COUNTRY",
      `This free inspection is offered in ${place}. Please choose a place there.`
    );
  }
  await assertSlotAvailable(time);

  // The car: the one the customer picked, else the one staff chose.
  let vehicle = null;
  if (vehicleId) {
    vehicle = await ownedVehicle(customerId, vehicleId);
    if (!vehicle) throw inspectionError(404, "SERVICE_VEHICLE_NOT_FOUND", "Vehicle not found");
  } else if (doc.customer_vehicle_id) {
    vehicle = await ownedVehicle(customerId, doc.customer_vehicle_id);
  }

  const { assertCustomerCanBook } = require("../utils/customerBookingGuard");
  await assertCustomerCanBook({
    customerId,
    timing: "scheduled",
    customerVehicleId: vehicle?._id || null,
  });

  // Claim it first, so two taps (or a tap and a staff change) cannot both win.
  const now = new Date();
  const claimed = await FreeInspection.findOneAndUpdate(
    { _id: doc._id, status: "proposed", proposed_for: time },
    { $set: { status: "confirmed", confirmed_at: now } },
    { new: true }
  );
  if (!claimed) {
    throw inspectionError(409, "INSPECTION_NOT_PENDING", "This offer has just changed. Please look again.");
  }

  let booking;
  try {
    booking = await ServiceRequest.create({
      countryCode: bookingCountry.code,
      customer_id: customerId,
      ...(vehicle ? { customer_vehicle_id: vehicle._id } : {}),
      service_type: SERVICE_TYPE,
      timing: "scheduled",
      scheduled_for: time,
      location: { type: "Point", coordinates: [lng, lat] },
      location_source: locationSource === "pin" ? "pin" : "gps",
      location_label: cleanText(address, 300),
      status: "pending",
      membership_cover: "none",
    });
  } catch (err) {
    await FreeInspection.updateOne(
      { _id: claimed._id, status: "confirmed", service_request_id: null },
      { $set: { status: "proposed", confirmed_at: null } }
    ).catch(() => {});
    throw err;
  }

  const populated = await populateBooking(booking._id);
  if (populated) populated.free_inspection_id = claimed._id;
  const lead = await ensureLeadFromServiceRequest(populated);
  if (lead) {
    // The dispatcher reads this before converting: it is free, and why.
    const lines = [
      `FREE INSPECTION for a customer brought into the app${
        claimed.proposed_by_name ? ` by ${claimed.proposed_by_name}` : ""
      }. No charge.`,
    ];
    if (claimed.staff_note) lines.push(`Note to the customer: ${claimed.staff_note}`);
    if (lead.internalNotes) lines.push(lead.internalNotes);
    await Lead.updateOne(
      { _id: lead._id },
      {
        $set: {
          proposedPrice: 0,
          // The lead's service type is what the convert form uses as the job
          // type; its inquiry still reads "Free Inspection".
          serviceType: JOB_TYPE,
          internalNotes: lines.join(" | ").slice(0, 2000),
        },
      }
    ).catch((err) => console.error("[free-inspection] lead not updated:", err.message));
  }

  claimed.service_request_id = booking._id;
  claimed.lead_id = lead?._id || null;
  if (vehicle) claimed.customer_vehicle_id = vehicle._id;
  pushEvent(claimed, "confirmed", { at: now, time });
  await claimed.save();
  await mirrorToOnboarding(
    customerId,
    "confirmed",
    `Customer confirmed the free inspection for ${when(time, bookingCountry.timezone)}. Sent to dispatch as a lead.`
  );
  return { inspection: claimed, serviceRequest: populated, created: true };
}

/**
 * Dispatch converted a free inspection's lead into a job.
 *
 * An offer the customer had not confirmed (or one staff had withdrawn) is
 * taken by that job: it stops waiting for the customer, the app no longer
 * offers it, and a confirmation can no longer make a second booking
 * (dispatcher QA, 28 Nov). The job then decides, in syncWithBookings, whether
 * the inspection is used or free to be offered again.
 *
 * A confirmed offer needs nothing: its booking already went to the job.
 * Never throws.
 *
 * @param {{ lead: object, job: object, actor?: {id: any, name: string} }} input
 */
async function markConvertedToJob({ lead, job, actor = null }) {
  try {
    const inspectionId = lead?.free_inspection_id;
    if (!inspectionId || !job?._id) return null;
    const now = new Date();
    const claimed = await FreeInspection.findOneAndUpdate(
      { _id: inspectionId, status: { $in: [...PENDING_STATUSES, "cancelled"] } },
      {
        $set: {
          status: "confirmed",
          confirmed_at: now,
          job_id: job._id,
          lead_id: lead._id,
          service_request_id: null,
          cancelled_at: null,
          cancel_reason: "",
        },
      },
      { new: true }
    );
    if (claimed) {
      pushEvent(claimed, "job_created", { actor, at: now, time: job.dateTime || null });
      await claimed.save();
      await mirrorToOnboarding(
        claimed.customer_id,
        "confirmed",
        `Dispatch made the free inspection into a job${
          job.dateTime ? ` for ${when(job.dateTime, await zoneOfCode(claimed.countryCode))}` : ""
        } without waiting for the customer to confirm in the app.`,
        actor
      );
      return claimed;
    }
    // The customer confirmed in the same instant: their booking is this job's.
    const doc = await FreeInspection.findById(inspectionId);
    if (doc?.status === "confirmed" && doc.service_request_id) {
      await ServiceRequest.updateOne(
        { _id: doc.service_request_id, status: "pending", job_id: null },
        { $set: { status: "assigned", job_id: job._id } }
      );
    }
    return doc;
  } catch (err) {
    console.error("[free-inspection] offer not closed by the job:", err.message);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Staff: offers still with the customer, for the Service Requests page
// ---------------------------------------------------------------------------

/**
 * Free inspections that were offered but are not booked yet: the customer has
 * not confirmed, or asked for another time. The Service Requests page lists
 * them next to the bookings so dispatch sees what is coming. There is no
 * booking behind them yet, so no place until the customer confirms. Dispatch
 * can still open a lead from the offer and convert it to a job.
 *
 * @param {{ customerIds?: any[] | null, limit?: number }} [options]
 *   customerIds narrows the list to these customers (the page's search).
 */
async function pendingOffers({ customerIds = null, limit = 100 } = {}) {
  const filter = { status: { $in: PENDING_STATUSES } };
  if (customerIds) filter.customer_id = { $in: customerIds };
  const docs = await FreeInspection.find(filter)
    .populate("customer_id", "first_name last_name phone_number")
    .populate(VEHICLE_POPULATE)
    .sort({ proposed_for: 1, updatedAt: -1 })
    .limit(limit)
    .lean();
  if (!docs.length) return [];

  // An offer made before it was linked to an onboarding record still has one.
  const customerIdOf = (d) => d.customer_id?._id || d.customer_id;
  const unlinked = docs.filter((d) => !d.onboarding_id).map(customerIdOf);
  const records = unlinked.length
    ? await CustomerOnboarding.find({ customer_id: { $in: unlinked } })
        .select("_id customer_id")
        .lean()
    : [];
  const recordByCustomer = new Map(records.map((r) => [String(r.customer_id), String(r._id)]));

  const now = Date.now();
  return docs.map((d) => {
    const customer = d.customer_id && typeof d.customer_id === "object" ? d.customer_id : null;
    const vehicle = vehicleSummary(d.customer_vehicle_id);
    const customerId = String(customerIdOf(d));
    return {
      kind: "free_inspection_offer",
      _id: `offer-${d._id}`,
      free_inspection_id: String(d._id),
      service_request_id: null,
      // "awaiting_customer": the customer has not answered the offered time.
      // "time_requested": the customer asked for another time; staff answer.
      status: d.status === "time_requested" ? "time_requested" : "awaiting_customer",
      service_type: SERVICE_TYPE,
      timing: "scheduled",
      scheduled_for: d.proposed_for || null,
      time_passed:
        d.status === "proposed" && d.proposed_for ? new Date(d.proposed_for).getTime() < now : false,
      requested_for: d.requested_for || null,
      requested_note: d.requested_note || "",
      offered_by: d.proposed_by_name || "",
      offered_at: d.proposed_at || null,
      onboarding_id: d.onboarding_id ? String(d.onboarding_id) : recordByCustomer.get(customerId) || null,
      customer_id: customerId,
      customer: customer
        ? {
            id: String(customer._id),
            name: `${customer.first_name || ""} ${customer.last_name || ""}`.trim() || "Unknown",
            phone: customer.phone_number || "Unknown",
          }
        : null,
      customer_vehicle_id: vehicle?.id || null,
      vehicle: vehicle
        ? {
            id: vehicle.id,
            make: vehicle.make,
            model: vehicle.model,
            year: vehicle.year || "",
            color: vehicle.color,
            plate: vehicle.plate,
          }
        : null,
      location: null,
      note: d.staff_note || "",
      photo_count: 0,
      waiting_minutes: null,
      unanswered: false,
      job_id: null,
      lead_id: d.lead_id ? String(d.lead_id) : null,
      createdAt: d.proposed_at || d.createdAt,
      updatedAt: d.updatedAt,
    };
  });
}

module.exports = {
  SERVICE_TYPE,
  JOB_TYPE,
  inspectionError,
  pendingOffers,
  propose,
  withdraw,
  confirm,
  markConvertedToJob,
  requestAnotherTime,
  customerView,
  staffView,
  syncWithBookings,
};
