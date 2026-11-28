const Lead = require("../models/Lead");
const Source = require("../models/Source");
const { countryCodeOf } = require("./countryRegistry");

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

/**
 * Create (or return existing) Lead linked to a ServiceRequest.
 * Never throws — logs and returns null on failure.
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

    const vehicle =
      populatedSr.customer_vehicle_id &&
      typeof populatedSr.customer_vehicle_id === "object"
        ? populatedSr.customer_vehicle_id
        : null;

    const coords = populatedSr.location?.coordinates || [];
    const [longitude, latitude] = coords;
    const locationStr =
      latitude != null && longitude != null
        ? `${latitude}, ${longitude}`
        : "";

    const clientName =
      `${customer.first_name || ""} ${customer.last_name || ""}`.trim() ||
      "Unknown";

    // What the customer told us beyond the service: where exactly, and any
    // note. Staff read it on the lead before they call.
    const extras = [];
    if (populatedSr.location_label) extras.push(`Address: ${populatedSr.location_label}`);
    if (populatedSr.customer_note) extras.push(`Customer note: ${populatedSr.customer_note}`);

    const payload = {
      countryCode: countryCodeOf(populatedSr),
      internalNotes: extras.join(" | ").slice(0, 2000),
      clientName,
      clientMobileNumber: customer.phone_number || "",
      clientEmail: customer.email || "",
      inquiry: populatedSr.service_type || "Service request",
      serviceType: populatedSr.service_type || "",
      timing: populatedSr.timing || undefined,
      preferredDateTime: populatedSr.scheduled_for || null,
      location: locationStr,
      vehicleMake: vehicle?.vehicle_make?.makeName || "",
      vehicleModel: vehicle?.vehicle_model?.modelName || "",
      vehicleYear: vehicle?.year || null,
      licensePlate: vehicle?.plate_number || "",
      customer_id: customer._id,
      customer_vehicle_id: vehicle?._id || null,
      source: source._id,
      subSource: "mobile",
      service_request_id: populatedSr._id,
      status: "new",
    };

    // A dispatcher may already have opened this free-inspection offer as a
    // lead before the customer confirmed. Reuse that lead instead of making
    // a second one.
    if (populatedSr.free_inspection_id) {
      payload.free_inspection_id = populatedSr.free_inspection_id;
      const fromOffer = await Lead.findOne({
        free_inspection_id: populatedSr.free_inspection_id,
      });
      if (fromOffer) {
        if (!fromOffer.service_request_id) {
          fromOffer.service_request_id = populatedSr._id;
          await fromOffer.save();
        }
        return fromOffer;
      }
    }

    return await Lead.create(payload);
  } catch (err) {
    console.error("ensureLeadFromServiceRequest failed:", err.message);
    return null;
  }
}

/**
 * Open (or return) a lead for a free-inspection offer the customer has not
 * confirmed yet, so dispatch can convert it to a job without waiting.
 */
async function ensureLeadFromFreeInspectionOffer(doc) {
  try {
    if (!doc?._id) return null;
    const existing = await Lead.findOne({ free_inspection_id: doc._id });
    if (existing) return existing;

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

    const vehicle =
      doc.customer_vehicle_id &&
      typeof doc.customer_vehicle_id === "object" &&
      doc.customer_vehicle_id._id
        ? doc.customer_vehicle_id
        : null;

    const extras = [
      "FREE INSPECTION offered in onboarding. Customer has not confirmed in the app yet. Convert to a job if dispatch is going ahead anyway.",
    ];
    if (doc.proposed_by_name) extras.push(`Offered by ${doc.proposed_by_name}`);
    if (doc.staff_note) extras.push(`Note to the customer: ${doc.staff_note}`);
    if (doc.status === "time_requested" && doc.requested_note) {
      extras.push(`Customer asked for another time: ${doc.requested_note}`);
    }

    const JOB_TYPE = "Inspection";
    const SERVICE_TYPE = "Free Inspection";
    const preferred =
      doc.status === "time_requested" && doc.requested_for
        ? doc.requested_for
        : doc.proposed_for || null;

    const lead = await Lead.create({
      countryCode: countryCodeOf(doc) || countryCodeOf(customer) || "QA",
      internalNotes: extras.join(" | ").slice(0, 2000),
      clientName:
        `${customer.first_name || ""} ${customer.last_name || ""}`.trim() || "Unknown",
      clientMobileNumber: customer.phone_number || "",
      clientEmail: customer.email || "",
      inquiry: SERVICE_TYPE,
      serviceType: JOB_TYPE,
      timing: "scheduled",
      preferredDateTime: preferred,
      location: "",
      vehicleMake: vehicle?.vehicle_make?.makeName || "",
      vehicleModel: vehicle?.vehicle_model?.modelName || "",
      vehicleYear: vehicle?.year || null,
      licensePlate: vehicle?.plate_number || "",
      customer_id: customer._id,
      customer_vehicle_id: vehicle?._id || null,
      source: source._id,
      subSource: "mobile",
      free_inspection_id: doc._id,
      proposedPrice: 0,
      status: "new",
    });

    if (!doc.lead_id) {
      const FreeInspection = require("../models/FreeInspection");
      await FreeInspection.updateOne(
        { _id: doc._id, lead_id: null },
        { $set: { lead_id: lead._id } }
      ).catch((err) =>
        console.error("ensureLeadFromFreeInspectionOffer: offer not linked:", err.message)
      );
    }

    return lead;
  } catch (err) {
    if (err.code === 11000) {
      return Lead.findOne({ free_inspection_id: doc._id });
    }
    console.error("ensureLeadFromFreeInspectionOffer failed:", err.message);
    return null;
  }
}

module.exports = {
  ensureLeadFromServiceRequest,
  ensureLeadFromFreeInspectionOffer,
  resolveAppSource,
};
