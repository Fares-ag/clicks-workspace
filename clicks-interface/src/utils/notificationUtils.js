/* global Intl */

export function formatRelativeTime(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

  if (abs < 60) return rtf.format(diffSec, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 604800) return rtf.format(Math.round(diffSec / 86400), "day");
  return date.toLocaleDateString();
}

/** Where an SOS bell row opens: the inbox on the filter that holds it. */
const SOS_FILTER_FOR_TYPE = {
  "sos.new": "pending",
  "sos.escalated": "pending",
  "sos.claim_released": "pending",
  "sos.throttled": "pending",
  "sos.claimed": "in_call",
  "sos.cancelled": "cancelled",
  "sos.expired": "expired",
};

/**
 * The page a bell row opens. `type` decides first: a "job needs a new
 * technician" row about an SOS job opens the job, not the SOS inbox.
 */
export function notificationDeepLink(data = {}, type = "") {
  const d = data || {};
  if (type === "job.redispatch" || type === "job.inspection_fee") {
    if (d.job_id) return `/jobs/${d.job_id}`;
  }
  if (d.ticket_id) return `/support-tickets/${d.ticket_id}`;
  if (d.sos_id || SOS_FILTER_FOR_TYPE[type]) {
    const filter = SOS_FILTER_FOR_TYPE[type];
    return filter ? `/sos?status=${filter}` : "/sos";
  }
  if (d.service_request_id) {
    return `/service-requests?highlight=${encodeURIComponent(d.service_request_id)}`;
  }
  if (d.lead_id) return `/leads/${d.lead_id}`;
  if (d.job_id) return `/jobs/${d.job_id}`;
  return null;
}

export function notificationTypeLabel(type) {
  switch (type) {
    case "sos.new":
    case "sos.claimed":
    case "sos.cancelled":
    case "sos.expired":
    case "sos.throttled":
      return "SOS";
    case "sos.escalated":
      return "SOS escalated";
    case "sos.claim_released":
      return "SOS back in queue";
    case "service_request.new":
    case "service_request.cancelled":
      return "Service";
    case "lead.new":
      return "Lead";
    case "job.business":
      return "Business";
    case "job.tech_created":
      return "Tech job";
    case "job.hold_request":
      return "Hold";
    case "job.redispatch":
      return "Needs technician";
    case "job.inspection_fee":
      return "Payment";
    case "job.unhappy_driver":
      return "Unhappy driver";
    case "support_ticket.new":
      return "Support";
    default:
      return "Update";
  }
}

// ---------------------------------------------------------------------------
// The popup queue (AdminLayout). One popup is on screen at a time: the first
// item. SOS go before everything else, oldest SOS first; the rest wait in the
// order they came. The same request never appears twice.
// ---------------------------------------------------------------------------

export const NOTIFICATION_TYPES = {
  SOS: "sos",
  SERVICE_REQUEST: "serviceRequest",
  BUSINESS_LEAD: "businessLead",
  BUSINESS_JOB: "businessJob",
  TECHNICIAN_JOB: "technicianJob",
  HOLD_REQUEST: "holdRequest",
};

export function notificationId(type, data = {}) {
  const d = data || {};
  switch (type) {
    case NOTIFICATION_TYPES.SOS:
      return String(d.sos_id || d.id || d._id || "");
    case NOTIFICATION_TYPES.BUSINESS_LEAD:
      return String(d.lead_id || d.id || d._id || "");
    case NOTIFICATION_TYPES.BUSINESS_JOB:
    case NOTIFICATION_TYPES.TECHNICIAN_JOB:
    case NOTIFICATION_TYPES.HOLD_REQUEST:
      return String(d.job_id || d.id || d._id || "");
    case NOTIFICATION_TYPES.SERVICE_REQUEST:
      return String(d.service_request_id || d.id || d._id || "");
    default:
      return String(Date.now());
  }
}

function sameItem(a, type, id) {
  return a.type === type && a.id === String(id);
}

function sosAge(item) {
  const t = new Date(item.data?.createdAt || item.queuedAt || 0).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Add (or refresh) a popup.
 * - Already queued: its data is updated where it stands (an escalated SOS
 *   shows its new level; a booking alerted again shows "still waiting").
 * - An SOS goes ahead of every booking, hold and job popup, at once; among
 *   SOS the oldest is first. An SOS already on screen is never pushed aside
 *   by another SOS, so a dispatcher typing a close reason keeps their popup.
 */
export function enqueueNotification(queue, { type, data }) {
  const id = notificationId(type, data);
  const existing = queue.find((item) => sameItem(item, type, id));
  if (existing) {
    return queue.map((item) =>
      sameItem(item, type, id) ? { ...item, data: { ...item.data, ...data } } : item
    );
  }
  const item = { type, id, data, queuedAt: new Date().toISOString() };
  if (type !== NOTIFICATION_TYPES.SOS) return [...queue, item];

  const onScreen = queue[0]?.type === NOTIFICATION_TYPES.SOS ? [queue[0]] : [];
  const rest = queue.slice(onScreen.length);
  const sos = [...rest.filter((q) => q.type === NOTIFICATION_TYPES.SOS), item].sort(
    (a, b) => sosAge(a) - sosAge(b)
  );
  const others = rest.filter((q) => q.type !== NOTIFICATION_TYPES.SOS);
  return [...onScreen, ...sos, ...others];
}

/** The queue without that popup (by its own id, never "the first one"). */
export function withoutNotification(queue, type, id) {
  if (!id) return queue;
  return queue.filter((item) => !sameItem(item, type, id));
}
