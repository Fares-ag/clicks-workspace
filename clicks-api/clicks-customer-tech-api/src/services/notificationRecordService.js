const Notification = require("../../../clicks-shared/models/Notification");
const { marketOfEvent, marketOfTechnician } = require("../../../clicks-shared/services/eventMarket");

const {
  CUSTOMER_EVENTS,
  customerTypeForEvent,
} = require("../../../clicks-shared/constants/customerEvents");

/** event name → inbox `type` (from the shared catalog). */
const CUSTOMER_EVENT_TYPES = Object.fromEntries(
  Object.entries(CUSTOMER_EVENTS).map(([event, spec]) => [event, spec.type])
);

/**
 * Persist an admin-broadcast notification. Best-effort — never throws to callers.
 */
async function recordAdminNotification({ type, title, body, data }) {
  if (!type || !title) return;
  await Notification.create({
    // Staff see the notifications of their own market: the market of the
    // job, SOS, booking, lead or ticket this one is about.
    countryCode: await marketOfEvent(data || {}),
    audience: "admin",
    type,
    title,
    body: body || "",
    data: data || {},
    read_by: [],
  });
}

function recordAdminNotificationFireAndForget(payload) {
  recordAdminNotification(payload).catch((err) => {
    console.error("[notification] failed to record admin notification:", err.message);
  });
}

/**
 * Low-level inbox write. Customer-facing transitions must go through
 * clicks-shared/services/notifyCustomer (inbox → socket → push) instead.
 */
async function recordCustomerNotification({
  customerId,
  type,
  title,
  body,
  data,
}) {
  if (!customerId || !title) return null;
  return Notification.create({
    countryCode: await marketOfEvent(data || {}),
    audience: "customer",
    customer_id: customerId,
    type: type || "update",
    title,
    body: body || "",
    data: data || {},
    read: false,
    read_by: [],
  });
}

function serializeCustomerNotification(doc) {
  const row = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    _id: row._id,
    id: row._id,
    customer_id: row.customer_id,
    title: row.title,
    body: row.body,
    message: row.body,
    type: row.type,
    read: Boolean(row.read),
    createdAt: row.createdAt,
    event: row.event || row.data?.event || null,
    job_id: row.data?.job_id || null,
    sos_id: row.data?.sos_id || null,
    data: row.data || {},
  };
}

/**
 * Persist a line for the technician's in-app Notifications list. The live
 * socket event and the push are what tell the technician; this is only the
 * history they can read later, so it is best-effort and never throws.
 *
 * `dedupeKey` makes a repeated notify for the same thing (a retry, or the same
 * cancel reported by both APIs) write one row.
 */
async function recordTechnicianNotification({
  technicianId,
  type,
  title,
  body,
  data,
  dedupeKey,
}) {
  if (!technicianId || !type || !title) return null;
  try {
    return await Notification.create({
      // A technician reads their list inside their own market, so the row
      // must carry it: the market they were hired into.
      countryCode: await marketOfTechnician(technicianId),
      audience: "technician",
      technician_id: technicianId,
      type,
      title,
      body: body || "",
      data: data || {},
      read: false,
      read_by: [],
      ...(dedupeKey ? { dedupe_key: String(dedupeKey) } : {}),
    });
  } catch (err) {
    // 11000: this notification is already recorded.
    if (err?.code !== 11000) {
      console.error("[notification] failed to record technician notification:", err.message);
      return null;
    }
    // The same thing reported twice (a cancel by both APIs) can be saved in
    // either order. When the report without the text won, add the text, so
    // the technician still reads the reason.
    if (dedupeKey && body) {
      await Notification.updateOne({ dedupe_key: String(dedupeKey), body: "" }, { $set: { body } }).catch(() => {});
    }
    return null;
  }
}

/** Never awaited by callers: a live job event must not wait for this write. */
function recordTechnicianNotificationFireAndForget(payload) {
  recordTechnicianNotification(payload).catch(() => {});
}

function serializeTechnicianNotification(doc) {
  const row = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    _id: row._id,
    id: row._id,
    title: row.title,
    body: row.body,
    message: row.body,
    type: row.type,
    read: Boolean(row.read),
    createdAt: row.createdAt,
    job_id: row.data?.job_id || null,
    data: row.data || {},
  };
}

module.exports = {
  CUSTOMER_EVENT_TYPES,
  customerTypeForEvent,
  recordAdminNotification,
  recordAdminNotificationFireAndForget,
  recordCustomerNotification,
  serializeCustomerNotification,
  recordTechnicianNotification,
  recordTechnicianNotificationFireAndForget,
  serializeTechnicianNotification,
};
