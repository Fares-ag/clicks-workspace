const Job = require("../models/Job");
const SOSRequest = require("../models/SOSRequest");
const ServiceRequest = require("../models/ServiceRequest");
const {
  resolveJobLocationDetailedRequired,
} = require("../utils/resolveJobLocation");
const {
  formatGeoPointAsLocationString,
  parseJobLocationDetailed,
} = require("../utils/parseJobLocation");

/** Metres between two GeoJSON points (haversine). */
function metresBetween(a, b) {
  const [lng1, lat1] = a.coordinates;
  const [lng2, lat2] = b.coordinates;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Free text for the technician: trimmed, at most `max` characters. */
function cleanNote(value, max = 500) {
  if (value == null) return "";
  return String(value).replace(/\s+\n/g, "\n").trim().slice(0, max);
}
const { applyCanonicalJobFields } = require("../utils/dataCleaning");
const { createJobLinkedToSos } = require("./linkSosToJob");
const { currentCountryCode, runUnscoped } = require("../utils/countryContext");
const {
  DEFAULT_COUNTRY_CODE,
  getCountry,
  countryOf,
  jobCountryFields,
} = require("./countryRegistry");

/**
 * The market of a new job. A job made from an SOS, a booking or a lead is in
 * the market that request is already in (its pin decided that); any other job
 * is in the market of whoever creates it.
 */
async function countryForNewJob({ sos_request_id, service_request_id, lead_id }, country) {
  const parents = [
    [sos_request_id, SOSRequest],
    [service_request_id, ServiceRequest],
    [lead_id, require("../models/Lead")],
  ];
  for (const [id, Model] of parents) {
    if (!id) continue;
    let parent = null;
    let elsewhere = false;
    try {
      parent = await Model.findById(id).select("countryCode").lean();
      // Not in this market: is it another market's? Then this job must not be
      // made here pointing at it.
      if (!parent && currentCountryCode()) {
        elsewhere = Boolean(await runUnscoped(() => Model.exists({ _id: id })));
      }
    } catch (_) {
      // A malformed id is reported by the code that uses the request itself.
    }
    if (elsewhere) {
      const err = new Error("This request belongs to another country");
      err.status = 403;
      err.code = "COUNTRY_FORBIDDEN";
      throw err;
    }
    if (parent) return countryOf(parent);
  }
  return country || getCountry(DEFAULT_COUNTRY_CODE);
}

/** SOS pin as a GeoJSON point, or null when the SOS has no usable coordinates. */
function sosGeoPoint(sos) {
  const coords = sos?.location?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  return { type: "Point", coordinates: [lng, lat] };
}

/**
 * Validate and persist a Job from an admin-style payload.
 * Handles SOS/SR side effects and optional technician notify via callback.
 *
 * @param {object} body
 * @param {{ notifyTechnicianFn?: Function, adminId?: string, country?: object }} [opts]
 *   adminId: the dispatcher creating the job. For SOS jobs they must hold the
 *   SOS claim (see linkSosToJob).
 *   country: the market of whoever creates the job (req.country). The job is
 *   stamped with it unless it comes from an SOS, a booking or a lead, which
 *   already carry theirs.
 */
async function createJobRecord(body, { notifyTechnicianFn, adminId, country } = {}) {
  const {
    customer_id,
    customer_vehicle_id,
    clientName,
    clientMobileNumber,
    clientEmail,
    vehicleMake,
    vehicleModel,
    vehicleYear,
    licensePlate,
    vinNumber,
    issue,
    location,
    dateTime,
    jobType,
    assignedTechnician,
    price,
    source,
    subSource,
    job_status,
    sos_request_id,
    service_request_id,
    lead_id,
    business_id,
    businessName,
    businessCutType,
    businessCutPercent,
  } = body;

  if (!clientName || !clientMobileNumber || !location || !dateTime || !jobType || !source) {
    const err = new Error("Missing required fields");
    err.status = 400;
    throw err;
  }
  let parsedPrice;
  if (price != null && price !== "") {
    parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      const err = new Error("Invalid price");
      err.status = 400;
      throw err;
    }
  }
  if (!issue || !String(issue).trim()) {
    const err = new Error("Issue description is mandatory");
    err.status = 400;
    throw err;
  }

  // A new job starts waiting or assigned; later steps have their own routes
  // (a body status of "completed" made a finished job with no completion,
  // receipt or credit — dispatcher QA, 28 Nov).
  if (job_status && !["pending", "assigned"].includes(job_status)) {
    const err = new Error("A new job starts as pending or assigned");
    err.status = 400;
    err.code = "JOB_STATUS_INVALID";
    throw err;
  }
  let finalStatus = assignedTechnician ? "assigned" : "pending";

  // A booking the customer cancelled (or that is already done) must not send
  // a technician (dispatcher QA, 28 Nov: a cancelled booking's lead was
  // converted and Faisal was rung).
  if (service_request_id) {
    const sr = await ServiceRequest.findById(service_request_id).select("status").lean();
    if (sr && ["cancelled", "completed"].includes(sr.status)) {
      const err = new Error(
        sr.status === "cancelled"
          ? "The customer cancelled this booking, so no job can be made from it"
          : "This booking is already completed"
      );
      err.status = 409;
      err.code = "SERVICE_REQUEST_CLOSED";
      throw err;
    }
  }

  // SOS inspection fee: the job may have to wait for the customer's payment.
  // Held, it is created "pending" with no technician; the one dispatch chose
  // is kept on the fee and assigned when it is paid.
  // The job's market: decided once, here, and copied onto the job below.
  const jobCountry = await countryForNewJob(
    { sos_request_id, service_request_id, lead_id },
    country
  );

  // Insurer cover: a job for a covered car is the insurer's case.
  let insurerCover = null;
  // A car moved for a dealership (services/dealerCars.js) is no breakdown: it
  // takes no cover. Read from the lead itself, never from the request.
  let dealerMove = null;
  if (lead_id) {
    const lead = await require("../models/Lead").findById(lead_id).select("dealerMove").lean();
    if (lead?.dealerMove?.insurer_id) {
      dealerMove = lead.dealerMove;
      const called = await require("../models/DealerCarMove").exists({ _id: dealerMove.move_id, state: "cancelled", cancelledBy: "dealer" });
      if (called) {
        const err = new Error(`${dealerMove.insurerName || "The dealership"} cancelled this car move, so no job can be made from it`);
        err.status = 409;
        err.code = "MOVE_CANCELLED";
        throw err;
      }
    }
  }
  try {
    if (!dealerMove) insurerCover = await require("./insurerCover").coverForNewJob(body);
  } catch (err) {
    console.error("[createJobRecord] insurer cover check failed:", err.message);
  }

  const inspectionFee = require("./inspectionFee");
  const feeDecision = await inspectionFee.decideForNewJob({
    insurerName: insurerCover?.cover.covered ? insurerCover.cover.insurer.name : "",
    country: jobCountry,
    sosRequestId: sos_request_id,
    customerId: customer_id,
    vehicleId: customer_vehicle_id,
    technicianId: assignedTechnician,
    waiveReason: body.inspection_fee_waive_reason,
    adminId,
  });
  const heldForFee = Boolean(feeDecision?.hold);
  if (heldForFee) finalStatus = "pending";

  const jobData = {
    customer_id: customer_id || null,
    customer_vehicle_id: customer_vehicle_id || null,
    clientName,
    clientMobileNumber,
    clientEmail: clientEmail || "",
    vehicleMake: vehicleMake || "",
    vehicleModel: vehicleModel || "",
    vehicleYear: vehicleYear != null && vehicleYear !== "" ? Number(vehicleYear) : null,
    licensePlate: licensePlate || "",
    vinNumber: vinNumber || "",
    issue: String(issue).trim(),
    location: String(location).trim(),
    dateTime,
    jobType,
    assignedTechnician: heldForFee ? null : assignedTechnician || null,
    source,
    subSource: subSource || "",
    job_status: finalStatus,
    payment_status: "unpaid",
    assigned_at: assignedTechnician && !heldForFee ? new Date() : null,
    ...(feeDecision ? { inspection_fee: feeDecision.fee } : {}),
    sos_request_id: sos_request_id || null,
    service_request_id: service_request_id || null,
    lead_id: lead_id || null,
    business_id: business_id || null,
    businessName: businessName || null,
    businessCutType: businessCutType || undefined,
    businessCutPercent:
      businessCutPercent != null ? Number(businessCutPercent) : undefined,
    created_by_business_user: body.created_by_business_user || null,
    ...(insurerCover ? insurerCover.fields : {}),
    ...(dealerMove ? { dealerMove } : {}),
    // Market, currency and legal name are copied onto the job here and never
    // change afterwards: an old job and its receipt keep what they said.
    ...jobCountryFields(jobCountry),
  };
  if (parsedPrice != null) {
    jobData.price = parsedPrice;
  }
  applyCanonicalJobFields(jobData);

  if (service_request_id) {
    try {
      const sr = await ServiceRequest.findById(service_request_id);
      if (sr) {
        const {
          stampJobMembership,
        } = require("./membershipEntitlement");
        stampJobMembership(jobData, {
          cover: sr.membership_cover || "none",
          discountPercent: sr.membership_discount_percent || 0,
          subscription_id: sr.membership_subscription_id || null,
          subscription: sr.membership_subscription_id
            ? { _id: sr.membership_subscription_id }
            : null,
        });
      }
    } catch (e) {
      console.error("Error stamping job membership:", e.message);
    }
  }

  // Where the technician goes, and the words they read beside the pin.
  //
  // SOS jobs: the customer's GPS pin is the authoritative coordinate
  // (scenario 34), unless dispatch moved it: the website sends
  // use_typed_location when the dispatcher changed the pre-filled place, and
  // typed coordinates or a map link more than 30 m from the pin count as a
  // move too (the customer said where they are now). Plain words typed on an
  // SOS stay a label: they describe the pin, they do not replace it.
  //
  // Every other job: the typed place is resolved, and the typed words are
  // kept as the label (they used to be thrown away, leaving the technician
  // only "25.26, 51.48" — dispatcher QA, 28 Nov). A label sent with the job
  // (a booking's address, the dispatcher's own directions) wins.
  const typedPlace = jobData.location;
  const explicitLabel = cleanNote(body.location_label);
  let sosPoint = null;
  if (sos_request_id && body.use_typed_location !== true) {
    const sos = await SOSRequest.findById(sos_request_id).select("location").lean();
    sosPoint = sosGeoPoint(sos);
    if (sosPoint) {
      const typed = parseJobLocationDetailed(typedPlace);
      if (typed) {
        const typedPoint = { type: "Point", coordinates: [typed.lng, typed.lat] };
        if (metresBetween(sosPoint, typedPoint) > 30) sosPoint = null;
      }
    }
  }
  if (sosPoint) {
    jobData.locationCoordinates = sosPoint;
    const typed = parseJobLocationDetailed(typedPlace);
    jobData.location_label = explicitLabel || (typed ? "" : typedPlace.slice(0, 500));
  } else {
    const resolved = await resolveJobLocationDetailedRequired(typedPlace);
    jobData.locationCoordinates = resolved.geo;
    jobData.location_label = explicitLabel || resolved.label || "";
  }
  jobData.location =
    formatGeoPointAsLocationString(jobData.locationCoordinates) ||
    jobData.location;
  let customerNote = cleanNote(body.customer_note);
  if (insurerCover?.cover.covered) {
    // The technician reads this note: it is how they learn not to charge
    // the visit.
    const line = require("./insurerCover").coverNote(insurerCover.cover);
    customerNote = [line, customerNote].filter(Boolean).join(" ").slice(0, 500);
  }
  if (customerNote) jobData.customer_note = customerNote;

  // SOS jobs link atomically: the SOS is claimed for this job before the job
  // exists, so a double submit or a racing cancel cannot create a second job
  // or resurrect a cancelled SOS (scenarios 42-44).
  const job = sos_request_id
    ? (await createJobLinkedToSos({ sosId: sos_request_id, adminId, jobData })).job
    : await Job.create(jobData);
  await require("./membershipEntitlement").reserveMembershipQuota(job); // WS-E: hold the included visit atomically (never throws)
  if (heldForFee) {
    await inspectionFee.announceDue(job);
  } else if (feeDecision?.onSite && job.assignedTechnician) {
    // Confirmed without the card payment: the fee goes on the bill.
    await inspectionFee.addOnSiteLine(job, job.assignedTechnician).catch((err) => {
      console.error("[createJobRecord] inspection fee line failed:", err.message);
    });
  }

  const populatedJob = await Job.findById(job._id)
    .populate("assignedTechnician", "firstName lastName phone currentLocation")
    .populate("customer_id", "first_name last_name phone_number");

  if (service_request_id) {
    try {
      // Never resurrect a finished request.
      await ServiceRequest.updateOne(
        { _id: service_request_id, status: { $nin: ["cancelled", "completed"] } },
        { $set: { status: "assigned", job_id: job._id } }
      );
    } catch (e) {
      console.error("Error updating ServiceRequest:", e.message);
    }
  }

  if (assignedTechnician && !heldForFee && typeof notifyTechnicianFn === "function") {
    try {
      await notifyTechnicianFn(job._id.toString());
    } catch (e) {
      console.error("Failed to notify technician:", e.message);
    }
  }

  // An insurer's case: its portal hears it was opened (once per case number,
  // so a portal case converted by dispatch is not announced twice). Never throws.
  if (job.insurer?.insurer_id) {
    await require("./insurerAlerts").notifyCaseOpened(job);
  }

  return { job, populatedJob };
}

module.exports = { createJobRecord };
