const mongoose = require("mongoose");
const CustomerSubscription = require("../models/CustomerSubscription");
const { addMonths } = require("./membershipPlans");

const SOS_OR_EMERGENCY = new Set([
  "SOS",
  "sos",
  "Towing",
  "Jump Start",
  "Jump start",
  "Breakdown Vehicle",
]);

function isEmergencyServiceType(serviceType) {
  const t = String(serviceType || "").trim();
  if (!t) return false;
  if (SOS_OR_EMERGENCY.has(t)) return true;
  const lower = t.toLowerCase();
  return lower.includes("sos") || lower === "towing" || lower === "jump start";
}

const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since the epoch in Qatar time (UTC+3, no DST): the same number all day. */
function qatarDayNumber(date) {
  return Math.floor((new Date(date).getTime() + QATAR_UTC_OFFSET_MS) / DAY_MS);
}

/** Midnight (Qatar time) at the start of the given Qatar day number. */
function qatarDayStart(dayNumber) {
  return new Date(dayNumber * DAY_MS - QATAR_UTC_OFFSET_MS);
}

/** What a row is counted under when it has no window: its bucket, or its first service. */
function baseUsageKey(includedRow) {
  return String(includedRow?.bucket || includedRow?.serviceTypes?.[0] || "").trim();
}

/**
 * An allowance can be for the whole package ("period", the default and the
 * only kind before packages), per week or per month. Weeks and months are the
 * PACKAGE's, not the calendar's: they start on the day the package started
 * (Qatar time), so "3 washes a week" bought on a Wednesday resets every
 * Wednesday at midnight.
 *
 * @returns {number|null} 0-based index of the week/month `at` falls in, or
 *   null for a whole-package allowance.
 */
function windowIndex(sub, includedRow, at) {
  const per = includedRow?.per;
  if ((per !== "week" && per !== "month") || !sub?.startDate) return null;
  const startDay = qatarDayNumber(sub.startDate);
  const day = qatarDayNumber(at || new Date());
  if (day <= startDay) return 0;
  if (per === "week") return Math.floor((day - startDay) / 7);
  const start = qatarDayStart(startDay);
  const when = qatarDayStart(day);
  let n = 0;
  while (n < 600 && addMonths(start, n + 1) <= when) n += 1;
  return n;
}

/** First and last moment (exclusive) of package week/month `index`. */
function windowBounds(sub, includedRow, index) {
  const per = includedRow?.per;
  if (index == null || !sub?.startDate) return null;
  const start = qatarDayStart(qatarDayNumber(sub.startDate));
  if (per === "week") {
    return {
      from: new Date(start.getTime() + index * 7 * DAY_MS),
      to: new Date(start.getTime() + (index + 1) * 7 * DAY_MS),
    };
  }
  return { from: addMonths(start, index), to: addMonths(start, index + 1) };
}

/**
 * The counter a visit on `at` is counted under. A whole-package allowance
 * keeps the key it always had ("wash"); a weekly or monthly one gets one
 * counter per package week or month ("wash#w3", "steam#m0"), so unused visits
 * lapse by themselves when the next week or month begins.
 */
function usageKey(includedRow, sub, at) {
  const base = baseUsageKey(includedRow);
  const index = windowIndex(sub, includedRow, at);
  if (index == null) return base;
  return `${base}#${includedRow.per === "week" ? "w" : "m"}${index}`;
}

function findIncludedRow(sub, serviceType) {
  const type = String(serviceType || "").trim();
  const rows = Array.isArray(sub?.included) ? sub.included : [];
  return (
    rows.find((row) =>
      (row.serviceTypes || []).some((t) => String(t).trim() === type)
    ) || null
  );
}

function usageMatches(u, key) {
  return Boolean(
    u && ((u.bucket && u.bucket === key) || (u.serviceType && u.serviceType === key))
  );
}

function usageIndex(sub, key) {
  const usage = Array.isArray(sub?.usage) ? sub.usage : [];
  return usage.findIndex((u) => usageMatches(u, key));
}

function usedFor(sub, includedRow, at) {
  const key = usageKey(includedRow, sub, at);
  const usage = Array.isArray(sub?.usage) ? sub.usage : [];
  const hit = usage.find((u) => usageMatches(u, key));
  return Number(hit?.used || 0);
}

function reservedFor(sub, includedRow, at) {
  const key = usageKey(includedRow, sub, at);
  const usage = Array.isArray(sub?.usage) ? sub.usage : [];
  const hit = usage.find((u) => usageMatches(u, key));
  return Number(hit?.reserved || 0);
}

/** Quota still free: neither used by completed jobs nor held by open ones. */
function remainingQuota(sub, includedRow, at) {
  if (!includedRow) return 0;
  return Math.max(
    0,
    Number(includedRow.quota || 0) -
      usedFor(sub, includedRow, at) -
      reservedFor(sub, includedRow, at)
  );
}

/**
 * What is left of each allowance right now, for the app and the admin:
 * one row per included line with the count for the current week/month (or the
 * whole package) and when it resets.
 */
function allowanceSummary(sub, now = new Date()) {
  const rows = Array.isArray(sub?.included) ? sub.included : [];
  return rows.map((row) => {
    const per = row.per === "week" || row.per === "month" ? row.per : "period";
    const index = windowIndex(sub, row, now);
    const bounds = windowBounds(sub, row, index);
    const end = sub?.endDate ? new Date(sub.endDate) : null;
    const resetsAt = bounds && (!end || bounds.to < end) ? bounds.to : null;
    return {
      key: baseUsageKey(row),
      serviceTypes: row.serviceTypes || [],
      quota: Number(row.quota || 0),
      per,
      used: usedFor(sub, row, now),
      reserved: reservedFor(sub, row, now),
      remaining: remainingQuota(sub, row, now),
      resets_at: resetsAt,
    };
  });
}

function isDiscountEligible(sub, serviceType) {
  const type = String(serviceType || "").trim();
  const list = Array.isArray(sub?.eligibleServiceTypes)
    ? sub.eligibleServiceTypes
    : [];
  return list.includes(type);
}

function serializeCover(cover) {
  if (!cover || cover.cover === "none") {
    return {
      cover: "none",
      discountPercent: 0,
      included: false,
      subscription_id: null,
      planCode: "",
      planName: "",
    };
  }
  return {
    cover: cover.cover,
    discountPercent: Number(cover.discountPercent || 0),
    included: cover.cover === "included",
    subscription_id: cover.subscription?._id || cover.subscription_id || null,
    planCode: cover.subscription?.planCode || "",
    planName: cover.subscription?.planName || "",
  };
}

async function expireStale(sub, now = new Date()) {
  if (!sub) return sub;
  if (sub.status === "active" && sub.endDate && new Date(sub.endDate) < now) {
    sub.status = "expired";
    await sub.save();
  }
  return sub;
}

/**
 * Every live package on this car. A car can hold one per category (a wash
 * package and a maintenance package, say), so this is a list.
 */
async function getActiveListForVehicle(customerId, vehicleId, { countryCode } = {}) {
  if (!customerId || !vehicleId) return [];
  if (
    !mongoose.isValidObjectId(customerId) ||
    !mongoose.isValidObjectId(vehicleId)
  ) {
    return [];
  }
  const subs = await CustomerSubscription.find({
    customer_id: customerId,
    customer_vehicle_id: vehicleId,
    status: "active",
  }).sort({ startDate: 1, _id: 1 });
  const { countryCodeOf, normalizeCode } = require("./countryRegistry");
  const market = normalizeCode(countryCode);
  const live = [];
  for (const sub of subs) {
    await expireStale(sub);
    // A package belongs to one market and only ever pays there: a Qatar
    // package does not cover a job in Egypt, whoever holds it.
    if (market && countryCodeOf(sub) !== market) continue;
    if (sub.status === "active") live.push(sub);
  }
  return live;
}

/** The first live package on this car (kept for callers that want one). */
async function getActiveForVehicle(customerId, vehicleId) {
  const [first] = await getActiveListForVehicle(customerId, vehicleId);
  return first || null;
}

/** Category of a plan or membership; older rows have none and count as "general". */
function categoryOf(doc) {
  return String(doc?.category || "general").trim().toLowerCase() || "general";
}

/** Mongo filter for "this category", matching older rows that have no field. */
function categoryFilter(category) {
  const cat = categoryOf({ category });
  return cat === "general"
    ? { $or: [{ category: "general" }, { category: { $exists: false } }, { category: null }, { category: "" }] }
    : { category: cat };
}

/**
 * Emergency types are covered only when the admin enabled `coversEmergency`
 * on the plan (or on this one subscription). Default false = never covered.
 */
async function subscriptionCoversEmergency(sub) {
  if (!sub) return false;
  if (sub.coversEmergency === true || sub.coversEmergency === false) {
    return sub.coversEmergency;
  }
  if (!sub.plan_id) return false;
  const SubscriptionPlan = require("../models/SubscriptionPlan");
  const plan = await SubscriptionPlan.findById(sub.plan_id).select("coversEmergency").lean();
  return plan?.coversEmergency === true;
}

/**
 * What the car's packages do for one visit.
 *
 * @param {Date} [at] when the visit takes place (the appointment for a
 *   booking; now otherwise). A weekly or monthly allowance is counted in the
 *   week or month of the VISIT, not of the booking, and a visit after a
 *   package has ended is not covered by it.
 */
async function resolveCover({ customerId, vehicleId, serviceType, at, countryCode }) {
  const none = { cover: "none", discountPercent: 0, subscription: null };
  const when = at ? new Date(at) : new Date();
  // countryCode: the market of the job or booking being covered. Only
  // packages of that market are looked at.
  const subs = await getActiveListForVehicle(customerId, vehicleId, { countryCode });
  const emergency = isEmergencyServiceType(serviceType);
  let discounted = null;
  for (const sub of subs) {
    if (sub.endDate && when >= new Date(sub.endDate)) continue;
    if (emergency && !(await subscriptionCoversEmergency(sub))) continue;

    const includedRow = findIncludedRow(sub, serviceType);
    if (includedRow && remainingQuota(sub, includedRow, when) > 0) {
      return {
        cover: "included",
        discountPercent: 0,
        subscription: sub,
        includedRow,
      };
    }
    const percent = Number(sub.discountPercent || 0);
    if (
      percent > 0 &&
      isDiscountEligible(sub, serviceType) &&
      (!discounted || percent > discounted.discountPercent)
    ) {
      discounted = { cover: "discounted", discountPercent: percent, subscription: sub };
    }
  }
  return discounted || none;
}

function roundMoney(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function adjustPricing(priced, membership) {
  const snap = membership
    ? {
        cover: membership.cover || "none",
        discountPercent: Number(membership.discountPercent || 0),
        included: membership.cover === "included" || membership.included === true,
        subscription_id: membership.subscription_id || null,
      }
    : { cover: "none", discountPercent: 0, included: false, subscription_id: null };

  const kind = snap.cover || "none";
  if (kind === "included") {
    const extrasTotal = roundMoney(priced.repairsTotal || 0);
    return {
      ...priced,
      basePrice: 0,
      distanceFee: 0,
      timeFee: 0,
      serviceCharge: 0,
      subtotal: extrasTotal,
      tax: 0,
      total: extrasTotal,
      profit: roundMoney(extrasTotal - Number(priced.costTotal || 0)),
      membership: snap,
    };
  }
  if (kind === "discounted") {
    const pct = Math.min(100, Math.max(0, snap.discountPercent));
    const total = roundMoney(Number(priced.total || 0) * (1 - pct / 100));
    return {
      ...priced,
      total,
      profit: roundMoney(total - Number(priced.costTotal || 0)),
      membership: snap,
    };
  }
  return {
    ...priced,
    membership: { cover: "none", discountPercent: 0, included: false, subscription_id: null },
  };
}

function applyToPricing(job, repairs, cover, computeJobPricing) {
  const membership = cover ? serializeCover(cover) : job?.membership;
  const jobWithCover = { ...(job?.toObject?.() || job || {}), membership };
  return computeJobPricing(jobWithCover, repairs);
}

function sessionOpts(session, extra = {}) {
  return session ? { ...extra, session } : extra;
}

function jobServiceCandidates(job) {
  return [job?.issue, job?.jobType].map((v) => String(v || "").trim()).filter(Boolean);
}

/**
 * Service types to match a job against plan rows. The linked service
 * request's `service_type` comes first: job.issue is canonicalised on save
 * ("Car Wash - Exterior" becomes "Car wash"), so it no longer matches the
 * plan's exact service-type names.
 */
async function jobServiceTypes(job, session = null) {
  const list = [];
  if (job?.service_request_id) {
    try {
      const ServiceRequest = require("../models/ServiceRequest");
      const sr = await ServiceRequest.findById(job.service_request_id)
        .select("service_type")
        .session(session)
        .lean();
      if (sr?.service_type) list.push(String(sr.service_type).trim());
    } catch (err) {
      console.error("membership service type lookup failed:", err.message);
    }
  }
  for (const t of jobServiceCandidates(job)) if (!list.includes(t)) list.push(t);
  return list;
}

/**
 * The service types to match and the moment the visit takes place: the
 * appointment for a scheduled booking, else the job's own date, else now.
 */
async function jobVisitInfo(job, session = null) {
  const types = [];
  let at = null;
  if (job?.service_request_id) {
    try {
      const ServiceRequest = require("../models/ServiceRequest");
      const sr = await ServiceRequest.findById(job.service_request_id)
        .select("service_type timing scheduled_for")
        .session(session)
        .lean();
      if (sr?.service_type) types.push(String(sr.service_type).trim());
      if (sr?.timing === "scheduled" && sr.scheduled_for) at = new Date(sr.scheduled_for);
    } catch (err) {
      console.error("membership visit lookup failed:", err.message);
    }
  }
  for (const t of jobServiceCandidates(job)) if (!types.includes(t)) types.push(t);
  if (!at || Number.isNaN(at.getTime())) at = new Date();
  return { types, at };
}

function includedRowFor(sub, serviceTypes) {
  for (const serviceType of serviceTypes) {
    const row = findIncludedRow(sub, serviceType);
    if (row) return row;
  }
  return null;
}

async function ensureUsageRow(subId, includedRow, session, key = baseUsageKey(includedRow)) {
  const windowed = key !== baseUsageKey(includedRow);
  await CustomerSubscription.updateOne(
    {
      _id: subId,
      usage: {
        $not: { $elemMatch: { $or: [{ bucket: key }, { serviceType: key }] } },
      },
    },
    {
      $push: {
        usage: {
          bucket: windowed ? key : includedRow.bucket || "",
          serviceType: windowed || includedRow.bucket ? "" : key,
          used: 0,
          reserved: 0,
        },
      },
    },
    sessionOpts(session)
  );
}

/**
 * Filter: usage[idx] still has exactly these counters (missing counts as 0).
 * Must be $expr: a dotted "usage.0.reserved" query is ambiguous in MongoDB
 * (index 0, or a field named "0" in every element), so a null/0 match on it
 * is always true and would let concurrent writers all "win".
 */
function usageCountersAre(idx, used, reserved) {
  const field = (name) => ({
    $let: {
      vars: { row: { $arrayElemAt: [{ $ifNull: ["$usage", []] }, idx] } },
      in: { $ifNull: [`$$row.${name}`, 0] },
    },
  });
  return {
    $expr: {
      $and: [
        { $gt: [{ $size: { $ifNull: ["$usage", []] } }, idx] },
        { $eq: [field("used"), used] },
        { $eq: [field("reserved"), reserved] },
      ],
    },
  };
}

/** Job keeps no free visit: fall back to the member discount, or no cover. */
async function downgradeJobCover(job, sub, session, serviceTypes, { discountAllowed = true } = {}) {
  const Job = require("../models/Job");
  const candidates = serviceTypes || jobServiceCandidates(job);
  const discount =
    discountAllowed &&
    sub &&
    sub.resolveStatus?.() === "active" &&
    Number(sub.discountPercent || 0) > 0 &&
    candidates.some((t) => isDiscountEligible(sub, t))
      ? Number(sub.discountPercent)
      : 0;
  const membership = {
    cover: discount > 0 ? "discounted" : "none",
    discountPercent: discount,
    included: false,
    subscription_id: discount > 0 ? sub._id : null,
    consumedAt: null,
    reserved_at: null,
    reserved_key: "",
    released_at: null,
    visit_at: null,
    visit_day: null,
    forfeited_at: null,
  };
  if (job._id) {
    await Job.updateOne({ _id: job._id }, { $set: { membership } }, sessionOpts(session));
  }
  if (job.membership && typeof job.membership.set === "function") {
    job.membership.set(membership);
  } else {
    job.membership = membership;
  }
  return { reserved: false, downgradedTo: membership.cover };
}

/**
 * Hold one included visit for this job at creation, atomically: the counters
 * read are the counters the write is conditioned on, so two jobs racing for
 * the last free visit cannot both get it (used + reserved < quota). When
 * nothing is left the job is re-stamped as discounted (or not covered) before
 * anyone prices it. Never throws — job creation must not fail on membership.
 */
async function reserveMembershipQuota(job, { session = null } = {}) {
  try {
    const mem = job?.membership;
    if (!job?._id || !mem || mem.cover !== "included" || !mem.subscription_id) {
      return { reserved: false, reason: "not_included" };
    }
    if (mem.reserved_at) return { reserved: true, reason: "already_reserved" };

    const Job = require("../models/Job");
    const { types, at } = await jobVisitInfo(job, session);
    const visitDay = qatarDayNumber(at);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const sub = await CustomerSubscription.findById(mem.subscription_id).session(session);
      if (!sub || sub.resolveStatus() !== "active") {
        return downgradeJobCover(job, sub, session, types);
      }
      // A visit after the package has ended is an ordinary, paid visit.
      if (sub.endDate && at >= new Date(sub.endDate)) {
        return downgradeJobCover(job, sub, session, types, { discountAllowed: false });
      }
      const includedRow = includedRowFor(sub, types);
      if (!includedRow) return downgradeJobCover(job, sub, session, types);
      // One covered visit per service, per car, per day: three bookings for
      // the same afternoon do not use three allowances.
      const sameDay = await Job.exists({
        _id: { $ne: job._id },
        "membership.subscription_id": sub._id,
        "membership.cover": "included",
        "membership.visit_day": visitDay,
        "membership.reserved_key": keyPattern(baseUsageKey(includedRow)),
        "membership.reserved_at": { $ne: null },
        "membership.released_at": null,
      }).session(session);
      if (sameDay) return downgradeJobCover(job, sub, session, types);

      const key = usageKey(includedRow, sub, at);
      const idx = usageIndex(sub, key);
      if (idx < 0) {
        await ensureUsageRow(sub._id, includedRow, session, key);
        continue;
      }
      const row = sub.usage[idx];
      const used = Number(row.used || 0);
      const reserved = Number(row.reserved || 0);
      if (used + reserved >= Number(includedRow.quota || 0)) {
        return downgradeJobCover(job, sub, session, types);
      }
      const res = await CustomerSubscription.updateOne(
        { _id: sub._id, ...usageCountersAre(idx, used, reserved) },
        { $set: { [`usage.${idx}.reserved`]: reserved + 1 } },
        sessionOpts(session)
      );
      if (res.modifiedCount === 1) {
        const reservedAt = new Date();
        await Job.updateOne(
          { _id: job._id },
          {
            $set: {
              "membership.reserved_at": reservedAt,
              "membership.reserved_key": key,
              "membership.visit_at": at,
              "membership.visit_day": visitDay,
            },
          },
          sessionOpts(session)
        );
        if (job.membership) {
          job.membership.reserved_at = reservedAt;
          job.membership.reserved_key = key;
          job.membership.visit_at = at;
          job.membership.visit_day = visitDay;
        }
        return { reserved: true, key };
      }
    }
    const sub = await CustomerSubscription.findById(mem.subscription_id).session(session);
    return downgradeJobCover(job, sub, session, types);
  } catch (err) {
    console.error("reserveMembershipQuota failed:", err.message);
    return { reserved: false, reason: "error", error: err.message };
  }
}

/** Matches a counter key for `base`, whole-package ("wash") or windowed ("wash#w3"). */
function keyPattern(base) {
  const escaped = String(base).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}(#[wm]\\d+)?$`);
}

/**
 * A customer who cancels a covered visit too late has used it: less than
 * this long before the appointment, or once the appointment has passed.
 */
const LATE_CANCEL_MS = 2 * 60 * 60 * 1000;

function isLateCancel(job, now = new Date()) {
  const visitAt = job?.membership?.visit_at ? new Date(job.membership.visit_at) : null;
  if (!visitAt || Number.isNaN(visitAt.getTime())) return false;
  return visitAt.getTime() - now.getTime() < LATE_CANCEL_MS;
}

/**
 * The held visit counts as used although the job was not done: the customer
 * cancelled late. Same bookkeeping as completing (reserved -1, used +1),
 * marked `forfeited_at` on the job. Idempotent; a job whose visit was already
 * returned or used is left alone.
 */
async function forfeitMembershipVisit(job, { session = null } = {}) {
  const Job = require("../models/Job");
  if (!job?._id) return false;
  const now = new Date();
  const claimed = await Job.findOneAndUpdate(
    {
      _id: job._id,
      "membership.reserved_at": { $ne: null },
      "membership.consumedAt": null,
      "membership.released_at": null,
    },
    { $set: { "membership.consumedAt": now, "membership.forfeited_at": now } },
    sessionOpts(session, { new: true })
  );
  if (!claimed) return false;
  if (job.membership) {
    job.membership.consumedAt = now;
    job.membership.forfeited_at = now;
  }
  const key = claimed.membership?.reserved_key;
  const subId = claimed.membership?.subscription_id;
  if (!key || !subId) return true;
  await CustomerSubscription.updateOne(
    {
      _id: subId,
      usage: {
        $elemMatch: { $or: [{ bucket: key }, { serviceType: key }], reserved: { $gt: 0 } },
      },
    },
    { $inc: { "usage.$.used": 1, "usage.$.reserved": -1 } },
    sessionOpts(session)
  );
  return true;
}

/**
 * Give back the visit held by a job that will not be completed (cancel).
 * Idempotent: the job-level claim on `released_at` runs once.
 */
async function releaseMembershipQuota(job, { session = null } = {}) {
  const Job = require("../models/Job");
  if (!job?._id) return false;
  const claimed = await Job.findOneAndUpdate(
    {
      _id: job._id,
      "membership.reserved_at": { $ne: null },
      "membership.consumedAt": null,
      "membership.released_at": null,
    },
    { $set: { "membership.released_at": new Date() } },
    sessionOpts(session, { new: true })
  );
  if (!claimed) return false;
  const key = claimed.membership?.reserved_key;
  const subId = claimed.membership?.subscription_id;
  if (job.membership) job.membership.released_at = claimed.membership.released_at;
  if (!key || !subId) return true;
  await CustomerSubscription.updateOne(
    {
      _id: subId,
      usage: {
        $elemMatch: { $or: [{ bucket: key }, { serviceType: key }], reserved: { $gt: 0 } },
      },
    },
    { $inc: { "usage.$.reserved": -1 } },
    sessionOpts(session)
  );
  return true;
}

/**
 * Count the included visit as used. A reservation taken at job creation is
 * converted (reserved -1, used +1); a job without one (created before
 * reservations existed) increments `used` directly. Runs once per job.
 */
async function consumeOnComplete(job, { session = null } = {}) {
  const membership = job?.membership;
  if (!membership || membership.cover !== "included") return false;
  if (membership.consumedAt) return false;
  const subId = membership.subscription_id;
  if (!subId || !job._id) return false;

  const Job = require("../models/Job");
  const consumedAt = new Date();
  const claimed = await Job.findOneAndUpdate(
    { _id: job._id, "membership.consumedAt": null },
    { $set: { "membership.consumedAt": consumedAt } },
    sessionOpts(session, { new: true })
  );
  if (!claimed) return false;
  if (job.membership) job.membership.consumedAt = consumedAt;

  const held = claimed.membership;
  if (held?.reserved_at && !held.released_at && held.reserved_key) {
    const converted = await CustomerSubscription.updateOne(
      {
        _id: subId,
        usage: {
          $elemMatch: {
            $or: [{ bucket: held.reserved_key }, { serviceType: held.reserved_key }],
            reserved: { $gt: 0 },
          },
        },
      },
      { $inc: { "usage.$.used": 1, "usage.$.reserved": -1 } },
      sessionOpts(session)
    );
    if (converted.modifiedCount === 1) return true;
  }

  const sub = await CustomerSubscription.findById(subId).session(session);
  if (!sub || (!held?.reserved_at && sub.resolveStatus() !== "active")) return false;
  const visit = await jobVisitInfo(job, session);
  const includedRow = includedRowFor(sub, visit.types);
  if (!includedRow) return false;
  const key = usageKey(includedRow, sub, visit.at);
  await ensureUsageRow(sub._id, includedRow, session, key);
  await CustomerSubscription.updateOne(
    { _id: sub._id, usage: { $elemMatch: { $or: [{ bucket: key }, { serviceType: key }] } } },
    { $inc: { "usage.$.used": 1 } },
    sessionOpts(session)
  );
  return true;
}

/** Deliberate cancellations that a late payment must never revive. */
const FINAL_CANCEL_REASONS = new Set(["account_deleted", "admin", "fraud"]);

function pushHistory(sub, action, extra = {}) {
  const row = { action, at: new Date(), by_type: "system", ...extra };
  sub.history = [...(sub.history || []), row].slice(-100);
}

/**
 * A captured membership payment. Activates the subscription — even one an
 * older checkout marked cancelled before it was paid — unless the vehicle
 * already has a different active membership, or this one was deliberately
 * cancelled (account deletion, admin) or already used. Those become
 * `paid_duplicate`; the caller opens a refund case.
 *
 * @returns {Promise<{ subscription: object|null, outcome: "activated"|"already_active"|"paid_duplicate"|"missing" }>}
 */
async function activateSubscription(sub, skipcashSnap, now = new Date()) {
  if (!sub) return { subscription: null, outcome: "missing" };
  if (skipcashSnap) {
    sub.skipcash = {
      ...(sub.skipcash?.toObject?.() || sub.skipcash || {}),
      ...skipcashSnap,
    };
  }
  const status = sub.resolveStatus(now);
  if (status === "active") {
    await sub.save();
    return { subscription: sub, outcome: "already_active" };
  }
  if (status === "paid_duplicate") {
    await sub.save();
    return { subscription: sub, outcome: "paid_duplicate" };
  }

  const wasLive = Boolean(sub.startDate);
  const deliberatelyCancelled =
    status === "cancelled" && FINAL_CANCEL_REASONS.has(String(sub.cancel_reason || ""));
  let otherActive = await CustomerSubscription.findOne({
    customer_vehicle_id: sub.customer_vehicle_id,
    status: "active",
    _id: { $ne: sub._id },
    ...categoryFilter(sub.category),
  });
  if (otherActive) {
    otherActive = await expireStale(otherActive, now);
    if (otherActive.status !== "active") otherActive = null;
  }

  const markDuplicate = async (why) => {
    sub.status = "paid_duplicate";
    sub.paid_at = sub.paid_at || now;
    pushHistory(sub, "paid_duplicate", { note: why });
    await sub.save();
    return { subscription: sub, outcome: "paid_duplicate" };
  };

  if (wasLive || deliberatelyCancelled || status === "expired") {
    return markDuplicate(wasLive ? "subscription already used" : `cancelled: ${sub.cancel_reason}`);
  }
  if (otherActive) {
    return markDuplicate(
      `vehicle already has a ${categoryOf(sub)} package (${otherActive._id})`
    );
  }

  sub.status = "active";
  sub.startDate = now;
  sub.endDate = periodEnd(now, sub.durationMonths);
  sub.paid_at = now;
  sub.usage = [];
  sub.cancel_at_period_end = false;
  sub.cancelled_at = null;
  sub.cancel_reason = "";
  pushHistory(sub, "activated");
  try {
    await sub.save();
  } catch (err) {
    if (err.code !== 11000) throw err;
    // Lost the race on the one-live-package-per-category index to another payment.
    await CustomerSubscription.updateOne(
      { _id: sub._id },
      {
        $set: {
          status: "paid_duplicate",
          paid_at: now,
          startDate: null,
          endDate: null,
          skipcash: sub.skipcash,
        },
        $push: { history: { action: "paid_duplicate", note: "activation race", at: now } },
      }
    );
    const fresh = await CustomerSubscription.findById(sub._id);
    return { subscription: fresh, outcome: "paid_duplicate" };
  }
  return { subscription: sub, outcome: "activated" };
}

/**
 * A later SkipCash instalment for a live (or just-expired) package: push the
 * end date by another period and reset visit counters. Same document — the
 * one-live-package index stays satisfied. startDate is left alone so weekly
 * / monthly windows stay anchored to the original signup day.
 */
async function renewSubscription(sub, skipcashSnap, now = new Date()) {
  if (!sub) return { subscription: null, outcome: "missing" };
  const from =
    sub.endDate && new Date(sub.endDate).getTime() > now.getTime()
      ? new Date(sub.endDate)
      : now;
  if (skipcashSnap) {
    const prev = sub.skipcash?.toObject?.() || sub.skipcash || {};
    sub.skipcash = {
      ...prev,
      ...skipcashSnap,
      recurring_subscription_id:
        skipcashSnap.recurring_subscription_id || prev.recurring_subscription_id || "",
    };
  }
  sub.status = "active";
  sub.endDate = periodEnd(from, sub.durationMonths);
  sub.paid_at = now;
  sub.usage = [];
  pushHistory(sub, "renewed", { data: { endDate: sub.endDate } });
  await sub.save();
  return { subscription: sub, outcome: "renewed" };
}

function stampJobMembership(jobFields, cover) {
  const snap = serializeCover(cover);
  jobFields.membership = {
    cover: snap.cover,
    discountPercent: snap.discountPercent,
    included: snap.included,
    subscription_id: snap.subscription_id,
    consumedAt: null,
  };
  return jobFields;
}

function stampRequestMembership(fields, cover) {
  const snap = serializeCover(cover);
  fields.membership_cover = snap.cover;
  fields.membership_subscription_id = snap.subscription_id;
  fields.membership_discount_percent = snap.discountPercent;
  return fields;
}

function periodEnd(startDate, durationMonths) {
  return addMonths(startDate, durationMonths);
}

module.exports = {
  isEmergencyServiceType,
  subscriptionCoversEmergency,
  reserveMembershipQuota,
  releaseMembershipQuota,
  pushHistory,
  resolveCover,
  applyToPricing,
  adjustPricing,
  consumeOnComplete,
  activateSubscription,
  renewSubscription,
  serializeCover,
  stampJobMembership,
  stampRequestMembership,
  getActiveForVehicle,
  getActiveListForVehicle,
  categoryOf,
  categoryFilter,
  periodEnd,
  findIncludedRow,
  remainingQuota,
  allowanceSummary,
  usageKey,
  baseUsageKey,
  windowIndex,
  windowBounds,
  usageIndex,
  usageCountersAre,
  forfeitMembershipVisit,
  isLateCancel,
  LATE_CANCEL_MS,
  qatarDayNumber,
};
