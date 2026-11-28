/**
 * Which market something belongs to, when all there is to go on is an id.
 *
 * A notification, an alert or a ticket is about a job, an SOS, a booking, a
 * lead or a technician. Its market is that row's market. These lookups read
 * one field by id, outside any market scope (the caller may be anywhere),
 * and never throw: with nothing to go on the answer is the default market,
 * which is where every row from before markets belongs.
 */
const mongoose = require("mongoose");
const { countryCodeOf, normalizeCode, DEFAULT_COUNTRY_CODE } = require("./countryRegistry");
const { runUnscoped } = require("../utils/countryContext");

function validId(id) {
  return id != null && id !== "" && mongoose.isValidObjectId(String(id));
}

async function codeOfRow(Model, id) {
  if (!validId(id)) return null;
  try {
    const row = await runUnscoped(() => Model.findById(String(id)).select("countryCode").lean());
    return row ? countryCodeOf(row) : null;
  } catch (_) {
    return null;
  }
}

/**
 * The market an event is about, from the ids in its payload:
 * `countryCode`, else the SOS, the job, the lead, the booking, the ticket.
 */
async function marketOfEvent(payload = {}) {
  const direct = normalizeCode(payload?.countryCode || payload?.country_code);
  if (direct) return direct;
  const lookups = [
    [payload?.sos_id, () => require("../models/SOSRequest")],
    [payload?.job_id, () => require("../models/Job")],
    [payload?.lead_id, () => require("../models/Lead")],
    [payload?.service_request_id, () => require("../models/ServiceRequest")],
    [payload?.ticket_id, () => require("../models/ContactUs")],
    // A booking alert carries the booking itself, under `id` or `_id`.
    [payload?.id || payload?._id, () => require("../models/ServiceRequest")],
  ];
  for (const [id, model] of lookups) {
    const code = await codeOfRow(model(), id);
    if (code) return code;
  }
  return DEFAULT_COUNTRY_CODE;
}

const technicianMarkets = new Map(); // technician id -> market code

/** The market a technician was hired into. Remembered: it never changes. */
async function marketOfTechnician(technicianId) {
  const id = String(technicianId || "");
  if (!id) return DEFAULT_COUNTRY_CODE;
  if (technicianMarkets.has(id)) return technicianMarkets.get(id);
  const code = (await codeOfRow(require("../models/Technician"), id)) || DEFAULT_COUNTRY_CODE;
  if (technicianMarkets.size > 5000) technicianMarkets.clear();
  technicianMarkets.set(id, code);
  return code;
}

/** A technician just signed in: their market is known without a lookup. */
function rememberTechnicianMarket(technicianId, code) {
  const market = normalizeCode(code);
  if (technicianId && market) technicianMarkets.set(String(technicianId), market);
}

function clearEventMarketCache() {
  technicianMarkets.clear();
}

module.exports = {
  marketOfEvent,
  marketOfTechnician,
  rememberTechnicianMarket,
  clearEventMarketCache,
};
