const TechnicianEarnings = require("../models/TechnicianEarnings");

const MS_HOUR = 3600000;
const MS_DAY = 86400000;

function startOfWeekSundayUtc(d = new Date()) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - x.getUTCDay());
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

function weekEndFromStart(weekStart) {
  const end = new Date(weekStart);
  end.setUTCDate(end.getUTCDate() + 7);
  return end;
}

function pctChange(current, previous) {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur > 0 ? 100 : 0;
  return Number((((cur - prev) / prev) * 100).toFixed(1));
}

/** Split a time range into per-week hour buckets (UTC Sunday weeks). */
function splitHoursByWeek(start, end) {
  const chunks = [];
  let cursor = new Date(start);
  const finish = new Date(end);
  if (!(cursor < finish)) return chunks;

  while (cursor < finish) {
    const weekStart = startOfWeekSundayUtc(cursor);
    const nextWeek = weekEndFromStart(weekStart);
    const sliceEnd = nextWeek < finish ? nextWeek : finish;
    const hours = (sliceEnd - cursor) / MS_HOUR;
    if (hours > 0) {
      chunks.push({ weekStart, weekEnd: nextWeek, hours });
    }
    cursor = sliceEnd;
  }
  return chunks;
}

async function addHoursToWeeklyBucket(technicianId, weekStart, weekEnd, hours) {
  if (!hours || hours <= 0) return;

  const updated = await TechnicianEarnings.updateOne(
    { technician_id: technicianId, "weekly_earnings.week_start": weekStart },
    { $inc: { "weekly_earnings.$.hours_online": hours }, $set: { updated_at: new Date() } }
  );

  if (updated.matchedCount === 0) {
    await TechnicianEarnings.findOneAndUpdate(
      { technician_id: technicianId },
      {
        $push: {
          weekly_earnings: {
            week_start: weekStart,
            week_end: weekEnd,
            amount: 0,
            jobs_completed: 0,
            jobs_rejected: 0,
            jobs_cancelled: 0,
            hours_online: hours,
          },
        },
        $set: { updated_at: new Date() },
        $setOnInsert: {
          total_earned: 0,
          cash_balance: 0,
          performance: {
            total_completed_jobs: 0,
            total_rejected_jobs: 0,
            total_cancelled_jobs: 0,
          },
        },
      },
      { upsert: true }
    );
  }
}

/**
 * Accrue elapsed Online/On Job time into weekly_earnings.hours_online
 * and clear the session start. Mutates technician in memory; caller saves.
 * @returns {Promise<number>} hours accrued
 */
/**
 * TECH_PRESENCE_MODE single/shared: an online session is counted exactly once.
 * The auto-Offline timer, the ghost sweep and a manual toggle can all end the
 * same session; without a claim each of them added its hours.
 */
function countOnceSessions(env = process.env) {
  const mode = String(env.TECH_PRESENCE_MODE || "legacy").trim().toLowerCase();
  return mode === "single" || mode === "shared";
}

async function addSessionHours(technicianId, start, end) {
  let total = 0;
  for (const chunk of splitHoursByWeek(start, end)) {
    await addHoursToWeeklyBucket(technicianId, chunk.weekStart, chunk.weekEnd, chunk.hours);
    total += chunk.hours;
  }
  return total;
}

/** Current week's bucket total (embedded `performance.weeklyOnlineHours`). */
async function currentWeekBucketHours(technicianId, at) {
  const thisWeek = startOfWeekSundayUtc(at);
  const earnings = await TechnicianEarnings.findOne({ technician_id: technicianId })
    .select("weekly_earnings")
    .lean();
  const bucket = earnings?.weekly_earnings?.find(
    (w) => w.week_start && new Date(w.week_start).getTime() === thisWeek.getTime()
  );
  return Number(bucket?.hours_online) || 0;
}

async function accrueOnlineSession(technician, endedAt = new Date()) {
  if (!technician?.onlineSessionStartedAt) return 0;

  const start = new Date(technician.onlineSessionStartedAt);
  const end = new Date(endedAt);

  if (countOnceSessions()) {
    // Claim the session before counting it: whoever clears this exact start
    // owns its hours; anyone else adds nothing.
    const Technician = require("../models/Technician");
    const claim = await Technician.updateOne(
      { _id: technician._id, onlineSessionStartedAt: start },
      { $set: { onlineSessionStartedAt: null } }
    );
    if (claim.matchedCount === 0) {
      technician.onlineSessionStartedAt = null;
      return 0;
    }
  }

  const total = await addSessionHours(technician._id, start, end);

  technician.onlineSessionStartedAt = null;

  // Keep embedded weeklyOnlineHours = current week total (bucket + no live session)
  if (!technician.performance) technician.performance = {};
  technician.performance.weeklyOnlineHours = await currentWeekBucketHours(
    technician._id,
    end
  );

  return total;
}

/**
 * Auto-Offline as one atomic write (TECH_PRESENCE_MODE single/shared).
 *
 * Only a technician who is still exactly "Online" with a heartbeat older than
 * `staleMs` is flipped — so it can never overwrite "On Job" (an assignment
 * that landed after the caller's read) or a technician whose app just
 * heartbeated. Of the timer, the ghost sweep and any other racer, exactly one
 * wins and accrues the session; the rest get null and must not announce an
 * Offline.
 *
 * @returns {Promise<object|null>} the updated technician, or null if not flipped
 */
async function autoOfflineIfStillOnline(technicianId, { staleMs, now = new Date() } = {}) {
  const Technician = require("../models/Technician");
  const cutoff = new Date(now.getTime() - staleMs);
  const before = await Technician.findOneAndUpdate(
    {
      _id: technicianId,
      currentStatus: "Online",
      $or: [
        { lastHeartbeatAt: { $lt: cutoff } },
        { lastHeartbeatAt: null, lastLocationAt: { $lt: cutoff } },
        { lastHeartbeatAt: null, lastLocationAt: null },
      ],
    },
    { $set: { currentStatus: "Offline", onlineSessionStartedAt: null, autoOfflineAt: now } },
    // Only what the accrual needs: never the pictures saved inside the record.
    { new: false, projection: { _id: 1, onlineSessionStartedAt: 1 } }
  );
  if (!before) return null;

  if (before.onlineSessionStartedAt) {
    await addSessionHours(before._id, new Date(before.onlineSessionStartedAt), now);
    await Technician.updateOne(
      { _id: before._id },
      { $set: { "performance.weeklyOnlineHours": await currentWeekBucketHours(before._id, now) } }
    );
  }
  // Without the pictures saved inside the record (as setTechnicianStatus).
  return Technician.findById(before._id).select("-profilePicture -homeHeroUrl");
}

/** Start (or keep) an online/on-job session. Mutates technician; caller saves. */
function startOnlineSession(technician, at = new Date()) {
  if (!technician.onlineSessionStartedAt) {
    technician.onlineSessionStartedAt = at;
  }
}

function liveSessionHours(technician, now = new Date()) {
  if (!technician?.onlineSessionStartedAt) return 0;
  const start = new Date(technician.onlineSessionStartedAt);
  return Math.max(0, (now - start) / MS_HOUR);
}

async function getWeeklyOnlineHoursSummary(technicianId, technicianDoc, now = new Date()) {
  const thisWeek = startOfWeekSundayUtc(now);
  const prevWeek = new Date(thisWeek);
  prevWeek.setUTCDate(prevWeek.getUTCDate() - 7);

  const earnings = await TechnicianEarnings.findOne({ technician_id: technicianId })
    .select("weekly_earnings")
    .lean();

  const weeks = earnings?.weekly_earnings || [];
  const thisBucket = weeks.find(
    (w) => w.week_start && new Date(w.week_start).getTime() === thisWeek.getTime()
  );
  const prevBucket = weeks.find(
    (w) => w.week_start && new Date(w.week_start).getTime() === prevWeek.getTime()
  );

  const status = technicianDoc?.currentStatus;
  const live =
    status === "Online" || status === "On Job"
      ? liveSessionHours(technicianDoc, now)
      : 0;

  const weeklyOnlineHours = (Number(thisBucket?.hours_online) || 0) + live;
  const prevHours = Number(prevBucket?.hours_online) || 0;

  return {
    weeklyOnlineHours: Number(weeklyOnlineHours.toFixed(2)),
    weeklyOnlineHoursChangePct: pctChange(weeklyOnlineHours, prevHours),
  };
}

const ONLINE_STATUSES = new Set(["Online", "On Job"]);

/**
 * Set technician presence and accrue/start online sessions.
 * Accepts an id or a loaded Technician document.
 */
async function setTechnicianStatus(technicianOrId, status) {
  const Technician = require("../models/Technician");
  const tech =
    technicianOrId && technicianOrId.save
      ? technicianOrId
      : // Without the pictures saved inside the record (up to 880 KB): a
        // status change read them every time and took seconds. Saving a
        // record read this way writes only what changed; the pictures stay.
        await Technician.findById(technicianOrId).select("-profilePicture -homeHeroUrl");
  if (!tech) return null;

  const prev = tech.currentStatus;
  if (prev === status) {
    if (ONLINE_STATUSES.has(status) && !tech.onlineSessionStartedAt) {
      startOnlineSession(tech);
      await tech.save();
    }
    return tech;
  }

  if (ONLINE_STATUSES.has(prev) && status === "Offline") {
    await accrueOnlineSession(tech);
  } else if (ONLINE_STATUSES.has(status)) {
    startOnlineSession(tech);
  }

  tech.currentStatus = status;
  await tech.save();
  return tech;
}

module.exports = {
  startOfWeekSundayUtc,
  weekEndFromStart,
  pctChange,
  splitHoursByWeek,
  accrueOnlineSession,
  autoOfflineIfStillOnline,
  startOnlineSession,
  liveSessionHours,
  getWeeklyOnlineHoursSummary,
  setTechnicianStatus,
};
