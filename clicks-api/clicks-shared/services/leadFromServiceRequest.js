const Lead = require("../models/Lead");
const Source = require("../models/Source");
const { publicEmail } = require("../utils/staffAccount");
const { countryCodeOf } = require("./countryRegistry");
const { jobTypeForService } = require("../constants/bookableServices");

const OPEN_LEAD_STATUSES = Lead.OPEN_LEAD_STATUSES || ["new", "contacted", "qualified"];

/**
 * Lines this file (and services/freeInspection.js) writes into a free
 * inspection lead's internal notes. They describe the offer as it stands, so
 * they are rewritten whenever the offer changes or the customer confirms;
 * anything else in the notes was typed by staff and is kept.
 */
const OFFER_NOTE_PREFIXES = [
  "FREE INSPECTION offered in onboarding",
  "FREE INSPECTION for a customer brought into the app",
  "Offered by ",
  "Note to the customer: ",
  "Customer asked for another time: ",
];

const VEHICLE_POPULATE = {
  path: "customer_vehicle_id",
  populate: [
    { path: "vehicle_make", select: "makeName" },
    { path: "vehicle_model", select: "modelName" },
  ],
};

async function resolveAppSource() {
  let source = await Source.findOne({
    mainSourceName: { $regex: /^app$/i },
    isActive: { $ne: false },
  });
  if (!source) {
    source = await Source.findOne({
      mainSourceName: { $regex: /^mobile$/i },
      isActive: { $ne: false },
    });
  }
  if (!source) {
    source = await Source.findOne({ isActive: { $ne: false } }).sort({ createdAt: 1 });
  }
  return source;
}

function text(value, max) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** The staff-typed part of a lead's internal notes (see OFFER_NOTE_PREFIXES). */
function staffNotesOnly(internalNotes) {
  return String(internalNotes || "")
    .split(" | ")
    .map((line) => line.trim())
    .filter((line) => line && !OFFER_NOTE_PREFIXES.some((p) => line.startsWith(p)))
    .join(" | ");
}

/** The car fields of a lead, from a populated CustomerVehicle (or none). */
function vehicleFields(vehicle) {
  const v = vehicle && typeof vehicle === "object" && vehicle._id ? vehicle : null;
  return {
    vehicleMake: v?.vehicle_make?.makeName || "",
    vehicleModel: v?.vehicle_model?.modelName || "",
    vehicleYear: v?.year || null,
    licensePlate: v?.plate_number || "",
    customer_vehicle_id: v?._id || null,
  };
}

/**
 * Create (or return existing) Lead linked to a ServiceRequest.
 * Never throws — logs and returns null on failure.
 *
 * The lead's service type is the job type the booking becomes ("Battery
 * Change" -> "Battery Replacement", see constants/bookableServices.js); the
 * customer's own service name stays the inquiry. The address and the
 * customer's note have their own fields, which convert copies to the job.
 */
async function ensureLeadFromServiceRequest(populatedSr) {
  try {
    if (!populatedSr?._id) return null;

    const existing = await Lead.findOne({
      service_request_id: populatedSr._id,
    });
    if (existing) return existing;

    const source = await resolveAppSource();
    if (!source) {
      console.warn("ensureLeadFromServiceRequest: no Source found for app channel");
      return null;
    }

    const customer =
      populatedSr.customer_id && typeof populatedSr.customer_id === "object"
        ? populatedSr.customer_id
        : null;
    if (!customer) {
      console.warn("ensureLeadFromServiceRequest: missing customer on SR");
      return null;
    }

    const coords = populatedSr.location?.coordinates || [];
    const [longitude, latitude] = coords;
    const locationStr =
      latitude != null && longitude != null
        ? `${latitude}, ${longitude}`
        : "";

    const clientName =
      `${customer.first_name || ""} ${customer.last_name || ""}`.trim() ||
      "Unknown";

    // What the booking says: shared by a new lead and by an offer's lead that
    // the confirmation brings up to date.
    const fromBooking = {
      clientName,
      clientMobileNumber: customer.phone_number || "",
      clientEmail: publicEmail(customer.email),
      inquiry: populatedSr.service_type || "Service request",
      serviceType: jobTypeForService(populatedSr.service_type),
      timing: populatedSr.timing || undefined,
      preferredDateTime: populatedSr.scheduled_for || null,
      location: locationStr,
      location_label: text(populatedSr.location_label, 500),
      customer_note: text(populatedSr.customer_note, 500),
      ...vehicleFields(populatedSr.customer_vehicle_id),
    };

    // A dispatcher may already have opened this free-inspection offer as a
    // lead before the customer confirmed. Reuse that lead instead of making
    // a second one, and give it what the customer has now told us.
    if (populatedSr.free_inspection_id) {
      const fromOffer = await Lead.findOne({
        free_inspection_id: populatedSr.free_inspection_id,
      });
      if (fromOffer) return adoptOfferLead(fromOffer, populatedSr, fromBooking);
    }

    const payload = {
      countryCode: countryCodeOf(populatedSr),
      internalNotes: "",
      ...fromBooking,
      customer_id: customer._id,
      source: source._id,
      subSource: "mobile",
      service_request_id: populatedSr._id,
      status: "new",
    };
    if (populatedSr.free_inspection_id) {
      payload.free_inspection_id = populatedSr.free_inspection_id;
    }

    try {
      return await Lead.create(payload);
    } catch (err) {
      // Two calls for the same booking at once: the first one's lead stands.
      if (err?.code === 11000) {
        return Lead.findOne({ service_request_id: populatedSr._id });
      }
      throw err;
    }
  } catch (err) {
    console.error("ensureLeadFromServiceRequest failed:", err.message);
    return null;
  }
}

/**
 * The customer confirmed an offer whose lead dispatch had already opened:
 * that lead now carries the booking's pin, address, note, car and time, and
 * loses the "has not confirmed in the app yet" line (dispatcher QA, 28 Nov).
 */
async function adoptOfferLead(lead, sr, fromBooking) {
  if (lead.status === "converted" && lead.job_id) {
    // Dispatch made the job in the instant the customer confirmed: the
    // booking belongs to that job, it must not wait for a second one.
    const ServiceRequest = require("../models/ServiceRequest");
    await ServiceRequest.updateOne(
      { _id: sr._id, status: "pending", job_id: null },
      { $set: { status: "assigned", job_id: lead.job_id } }
    ).catch((err) => console.error("adoptOfferLead: booking not linked:", err.message));
    if (!lead.service_request_id) {
      await Lead.updateOne(
        { _id: lead._id, service_request_id: null },
        { $set: { service_request_id: sr._id } }
      );
      lead.service_request_id = sr._id;
    }
    return lead;
  }

  Object.assign(lead, fromBooking);
  lead.service_request_id = sr._id;
  lead.internalNotes = staffNotesOnly(lead.internalNotes);
  if (lead.status === "lost") {
    // The customer said yes after all.
    lead.status = "new";
    lead.lost_reason = "";
    lead.lost_at = null;
  }
  await lead.save();
  return lead;
}

/** The lines describing an offer the customer has not confirmed yet. */
function offerNoteLines(doc) {
  const lines = [
    "FREE INSPECTION offered in onboarding. Customer has not confirmed in the app yet. Convert to a job if dispatch is going ahead anyway.",
  ];
  if (doc.proposed_by_name) lines.push(`Offered by ${doc.proposed_by_name}`);
  if (doc.staff_note) lines.push(`Note to the customer: ${doc.staff_note}`);
  if (doc.status === "time_requested" && doc.requested_note) {
    lines.push(`Customer asked for another time: ${doc.requested_note}`);
  }
  return lines;
}

/** The time dispatch should plan for: the customer's ask, else the offer. */
function offerTime(doc) {
  return doc.status === "time_requested" && doc.requested_for
    ? doc.requested_for
    : doc.proposed_for || null;
}

/** A lead that still stands for the current offer, not for a booking or a job. */
function isOpenOfferLead(lead) {
  return (
    OPEN_LEAD_STATUSES.includes(lead.status) &&
    !lead.service_request_id &&
    !lead.job_id
  );
}

/** Bring an unconfirmed offer's lead in line with the offer (time, car, notes). */
function applyOfferToLead(lead, doc) {
  lead.timing = "scheduled";
  lead.preferredDateTime = offerTime(doc);
  Object.assign(lead, vehicleFields(doc.customer_vehicle_id));
  const staff = staffNotesOnly(lead.internalNotes);
  lead.internalNotes = [...offerNoteLines(doc), staff].filter(Boolean).join(" | ").slice(0, 2000);
}

/**
 * Open (or return) a lead for a free-inspection offer the customer has not
 * confirmed yet, so dispatch can convert it to a job without waiting.
 *
 * A lead from an earlier round of the same offer (made into a job that was
 * cancelled, marked lost, or tied to a booking that was cancelled) is let go
 * and a fresh lead is made: "Open lead" must show the offer as it is now
 * (dispatcher QA, 28 Nov).
 */
async function ensureLeadFromFreeInspectionOffer(doc) {
  try {
    if (!doc?._id) return null;
    const existing = await Lead.findOne({ free_inspection_id: doc._id });
    if (existing) {
      if (isOpenOfferLead(existing)) {
        applyOfferToLead(existing, doc);
        await existing.save();
        await linkOfferToLead(doc, existing);
        return existing;
      }
      if (doc.lead_id && String(doc.lead_id) === String(existing._id)) return existing;
      await Lead.updateOne({ _id: existing._id }, { $unset: { free_inspection_id: 1 } });
    }

    const source = await resolveAppSource();
    if (!source) {
      console.warn("ensureLeadFromFreeInspectionOffer: no Source found for app channel");
      return null;
    }

    const customer =
      doc.customer_id && typeof doc.customer_id === "object" && doc.customer_id._id
        ? doc.customer_id
        : null;
    if (!customer) {
      console.warn("ensureLeadFromFreeInspectionOffer: missing customer");
      return null;
    }

    const JOB_TYPE = "Inspection";
    const SERVICE_TYPE = "Free Inspection";

    const lead = await Lead.create({
      countryCode: countryCodeOf(doc) || countryCodeOf(customer) || "QA",
      internalNotes: offerNoteLines(doc).join(" | ").slice(0, 2000),
      clientName:
        `${customer.first_name || ""} ${customer.last_name || ""}`.trim() || "Unknown",
      clientMobileNumber: customer.phone_number || "",
      clientEmail: publicEmail(customer.email),
      inquiry: SERVICE_TYPE,
      serviceType: JOB_TYPE,
      timing: "scheduled",
      preferredDateTime: offerTime(doc),
      // No place until the customer confirms: dispatch asks for it.
      location: "",
      ...vehicleFields(doc.customer_vehicle_id),
      customer_id: customer._id,
      source: source._id,
      subSource: "mobile",
      free_inspection_id: doc._id,
      proposedPrice: 0,
      status: "new",
    });

    await linkOfferToLead(doc, lead);
    return lead;
  } catch (err) {
    if (err.code === 11000) {
      return Lead.findOne({ free_inspection_id: doc._id });
    }
    console.error("ensureLeadFromFreeInspectionOffer failed:", err.message);
    return null;
  }
}

async function linkOfferToLead(doc, lead) {
  if (doc.lead_id && String(doc.lead_id) === String(lead._id)) return;
  const FreeInspection = require("../models/FreeInspection");
  await FreeInspection.updateOne(
    { _id: doc._id, lead_id: { $ne: lead._id } },
    { $set: { lead_id: lead._id } }
  ).catch((err) =>
    console.error("ensureLeadFromFreeInspectionOffer: offer not linked:", err.message)
  );
}

/**
 * The offer changed (a new time, another car, the customer asked for another
 * time): its open lead follows, or, if that lead belongs to an earlier round,
 * it is let go so the next "Open lead" makes a fresh one. Never throws.
 */
async function refreshLeadFromOffer(offerId) {
  try {
    const FreeInspection = require("../models/FreeInspection");
    const doc = await FreeInspection.findById(offerId).populate(VEHICLE_POPULATE);
    if (!doc) return null;
    const lead = await Lead.findOne({ free_inspection_id: doc._id });
    if (!lead) return null;
    if (!isOpenOfferLead(lead)) {
      if (!doc.lead_id || String(doc.lead_id) !== String(lead._id)) {
        await Lead.updateOne({ _id: lead._id }, { $unset: { free_inspection_id: 1 } });
      }
      return null;
    }
    applyOfferToLead(lead, doc);
    await lead.save();
    await linkOfferToLead(doc, lead);
    return lead;
  } catch (err) {
    console.error("refreshLeadFromOffer failed:", err.message);
    return null;
  }
}

module.exports = {
  ensureLeadFromServiceRequest,
  ensureLeadFromFreeInspectionOffer,
  refreshLeadFromOffer,
  resolveAppSource,
  staffNotesOnly,
};
