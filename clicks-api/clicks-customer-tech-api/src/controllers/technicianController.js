const bcrypt = require("bcryptjs");
const { SETTLED_PAYMENT_STATUSES } = require("../../../clicks-shared/constants/jobStatuses");
const { Technician, Job } = require("../../../clicks-shared/models");
const {
  startOfQatarWeekSunday,
  startOfQatarMonth,
  addDays,
} = require("../../../clicks-shared/utils/qatarCalendar");
const { OTPVerification, TechnicianEarnings } = require("../../../clicks-shared/models");
const multer = require("multer");
const fileUploadService = require("../services/fileUploadService");
const { addSASToTechnician } = require("../utils/sasHelper");
const { assertJobAccess } = require("../utils/ownership");
const {
  getWeeklyOnlineHoursSummary,
  setTechnicianStatus,
} = require("../../../clicks-shared/services/technicianOnlineHours");
const {
  resolveJobLocationToGeoPointRequired,
} = require("../../../clicks-shared/utils/resolveJobLocation");
const { formatGeoPointAsLocationString } = require("../../../clicks-shared/utils/parseJobLocation");
const {
  applyTechnicianLocationWrite,
  parseCoordinatePair,
} = require("../../../clicks-shared/utils/technicianLocationWrite");
const { JOB_TYPES } = require("../../../clicks-shared/constants/jobTypes");
const {
  OFFLINE_BLOCKING_STATUSES,
} = require("../../../clicks-shared/constants/jobStatuses");
const {
  recordTechnicianActivity,
} = require("../../../clicks-shared/services/technicianActivityLog");
const {
  notifyAdminJobStatusFromReq,
} = require("../../../clicks-shared/utils/adminJobStatus");
const {
  applyTechnicianAppLifecycle,
} = require("../../../clicks-shared/utils/technicianAppLifecycle");
const { applyCanonicalJobFields } = require("../../../clicks-shared/utils/dataCleaning");

// OTP send/verify
const { sendSMS } = require("../services/smsService");

/**
 * An Egyptian mobile (10, 11, 12 or 15 and 8 more digits after +20) written
 * any common way, as E.164, else null: "01012345678", "1012345678",
 * "201012345678", "+201012345678", "00201012345678", and "+01012345678",
 * which technician app 1.2.18 and older send for it (18 Dec 2026).
 */
const egyptMobileE164 = (raw) => {
  const cleaned = String(raw || "").trim();
  let digits = cleaned.replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(2);
  if (digits.startsWith("20") && digits.length === 13 && digits[2] === "0") {
    digits = `20${digits.slice(3)}`;
  }
  if (digits.startsWith("20") && digits.length === 12) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  // Ten bare digits are Egypt's only when typed without a plus: "+1..." is
  // another country's code.
  else if (!(digits.length === 10 && !cleaned.startsWith("+"))) return null;
  return /^1[0125]\d{8}$/.test(digits) ? `+20${digits}` : null;
};

const normalizePhone = (raw) => {
  let phone = String(raw || "").trim().replace(/[\s-]/g, "");
  const egypt = egyptMobileE164(phone);
  if (egypt) return egypt;
  if (phone && !phone.startsWith("+") && /^\d+$/.test(phone)) {
    phone = `+${phone}`;
  }
  return phone;
};

/**
 * Normalise a raw phone string to E.164, honouring Qatar's 8-digit local format.
 * "11111111" → "+97411111111"; "+97411111111" → "+97411111111"; "97411111111" → "+97411111111"
 */
const { str, num, objectId } = require("../../../clicks-shared/utils/coerce");
const {
  getCachedPayload,
  deletePayloadCacheKey,
} = require("../../../clicks-shared/utils/payloadCache");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const crypto = require("crypto");
const { compareVersions } = require("../utils/appVersion");
const { addSASTokenIfNeeded } = require("../utils/sasHelper");
const { runInCountryScope } = require("../../../clicks-shared/utils/countryContext");
const { signTechnicianToken } = require("../middleware/auth");
const {
  auditedGrossProfitForTechnician,
  auditedGrossProfitByDay,
} = require("../../../clicks-shared/services/auditedGrossProfit");
const {
  findAndVerifyOtp,
  generateOtp,
} = require("../../../clicks-shared/utils/otpVerify");

/** All stored formats of a phone number, for OTP lookup. Mirrors
 *  buildPhoneQuery() but returns a plain array for findAndVerifyOtp. */
const phoneForms = (raw) => {
  const normalized = normalizePhoneE164(raw);
  const bare = normalized.startsWith("+") ? normalized.slice(1) : normalized;
  return [...new Set([normalized, bare, String(raw || "").trim()])].filter(Boolean);
};

const normalizePhoneE164 = (raw) => {
  const cleaned = String(raw || "").trim().replace(/[\s-]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  if (/^\d{8}$/.test(digits)) return `+974${digits}`;
  const egypt = egyptMobileE164(cleaned);
  if (egypt) return egypt;
  if (cleaned && !cleaned.startsWith("+") && /^\d+$/.test(cleaned)) return `+${cleaned}`;
  return cleaned;
};

/**
 * Build a Mongoose $or query that matches all plausible stored forms of a phone number.
 * Mirrors the multi-form lookup used in login() so password-reset and status checks
 * work regardless of how the number was originally stored.
 */
const buildPhoneQuery = (raw) => {
  const normalized = normalizePhoneE164(raw);
  const bare = normalized.startsWith("+") ? normalized.slice(1) : normalized;
  const original = String(raw || "").trim();
  const forms = [...new Set([normalized, bare, original])].filter(Boolean);
  return { $or: forms.map((f) => ({ phone: f })) };
};

const login = async (req, res) => {
  try {
  const { phone, email, password } = req.body;
    let technician;
    if (phone) {
      const normalized = normalizePhone(phone);
      const bare = normalized.startsWith("+") ? normalized.slice(1) : normalized;
      technician = await Technician.findOne({
        $or: [
          { phone: normalized },
          { phone: bare },
          { phone: String(phone).trim() },
        ],
      }).select(
        "+password firstName lastName email phone profilePicture applicationStatus rejectionReason isActive countryCode"
      );
    } else if (email) {
      // Coerced: {"email":{"$ne":null}} would otherwise match an arbitrary
      // technician and let an attacker enumerate accounts.
      technician = await Technician.findOne({ email: str(email, { maxLength: 254 }) }).select(
        "+password firstName lastName email phone profilePicture applicationStatus rejectionReason isActive countryCode"
      );
    } else {
      // No identifier typed at all — still a login attempt worth recording.
      recordTechnicianActivity({
        req,
        event: "auth.login.failed",
        outcome: "failure",
        message: "Login failed — no phone or email supplied",
        statusCode: 400,
        metadata: { reason: "missing_identifier" },
      });
      return res.status(400).json({ error: "Phone or email required" });
    }
    // `attempted` is what the technician typed: the only identity a failed
    // attempt against an unknown account has. Passwords are never recorded.
    const attempted = str(phone || email, { maxLength: 128 });
    if (!technician) {
      recordTechnicianActivity({
        req,
        event: "auth.login.failed",
        outcome: "failure",
        identifier: attempted,
        message: `Login failed — no account for ${attempted}`,
        statusCode: 401,
        metadata: { reason: "unknown_account", method: phone ? "phone" : "email" },
      });
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const valid = await bcrypt.compare(password, technician.password);
    if (!valid) {
      recordTechnicianActivity({
        req,
        technician,
        event: "auth.login.failed",
        outcome: "failure",
        identifier: attempted,
        message: "Login failed — wrong password",
        statusCode: 401,
        metadata: { reason: "wrong_password", method: phone ? "phone" : "email" },
      });
      return res.status(401).json({ error: "Invalid credentials" });
    }
    if (technician.isActive === false) {
      recordTechnicianActivity({
        req,
        technician,
        event: "account.blocked",
        outcome: "blocked",
        identifier: attempted,
        message: "Login blocked — account deactivated",
        statusCode: 403,
        metadata: { reason: "deactivated" },
      });
      return res.status(403).json({ error: "This account has been deactivated" });
    }
    if (!process.env.JWT_SECRET) {
      recordTechnicianActivity({
        req,
        technician,
        event: "auth.login.failed",
        outcome: "failure",
        identifier: attempted,
        message: "Login failed — auth not configured",
        statusCode: 503,
        metadata: { reason: "jwt_secret_missing" },
      });
      return res.status(503).json({ error: "Auth not configured" });
    }
    // Registration is public, so the token is deliberately NOT the approval
    // boundary — requireApprovedTechnician re-checks applicationStatus and
    // isActive on every technician-role route, which also revokes tokens that
    // were issued before an admin rejected the application. A Pending applicant
    // therefore gets a token that opens nothing, which is what the app needs:
    // the status screen sends it straight to Home the moment the 15s poll flips
    // to Approved, with no re-login.
    // Carries the market this technician was hired into. The same token is
    // renewed by authenticate() once it is a day old (X-Refreshed-Token).
    const token = signTechnicianToken(technician);
    recordTechnicianActivity({
      req,
      technician,
      event: "auth.login.success",
      identifier: technician.phone || technician.email || "",
      message: "Logged in to the technician app",
      statusCode: 200,
      metadata: {
        method: phone ? "phone" : "email",
        applicationStatus: technician.applicationStatus,
      },
    });
    // The market this technician was hired into: the app writes its currency
    // beside amounts and opens its map there. There is nothing to choose.
    const registry = require("../../../clicks-shared/services/countryRegistry");
    const market = await registry.countryOf(technician);
    res.json({
      token,
      technician: {
        id: technician._id,
        phone: technician.phone,
        firstName: technician.firstName,
        lastName: technician.lastName,
        email: technician.email,
        profilePicture: technician.profilePicture,
        applicationStatus: technician.applicationStatus,
        rejectionReason: technician.rejectionReason || null
      },
      market: registry.marketPayload(market),
    });
  } catch (err) {
    recordTechnicianActivity({
      req,
      event: "auth.login.failed",
      outcome: "failure",
      identifier: str(req.body?.phone || req.body?.email, { maxLength: 128 }),
      message: "Login failed — server error",
      statusCode: 500,
      metadata: { reason: "server_error", error: err.message },
    });
    captureHandledError(err, req);
    res.status(500).json({ error: "Login failed", details: err.message });
  }
};

/** Percent change helper — returns 0 when there is no baseline. */
const pctChange = (current, previous) => {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur > 0 ? 100 : 0;
  return Number((((cur - prev) / prev) * 100).toFixed(2));
};

/**
 * From this app version on, the dashboard names the home photo by version
 * and the app reads the photo itself from GET /home-hero, once per version.
 * Older apps on technicians' phones still get the photo inline.
 */
const HOME_HERO_BY_VERSION_FROM = "1.2.7";

function appReadsHomeHeroByVersion(req) {
  const cmp = compareVersions(req.headers["x-app-version"], HOME_HERO_BY_VERSION_FROM);
  return cmp != null && cmp >= 0;
}

/** Short and stable: changes exactly when the stored photo does. */
function homeHeroVersionOf(stored) {
  if (!stored) return null;
  return crypto.createHash("sha1").update(String(stored)).digest("hex").slice(0, 16);
}

/** `data:image/png;base64,...` -> { mime, buffer }; anything else -> null. */
function decodeImageDataUrl(stored) {
  const value = String(stored || "");
  if (!value.startsWith("data:")) return null;
  const comma = value.indexOf(",");
  if (comma < 0) return null;
  const [mime, ...params] = value.slice(5, comma).split(";");
  if (!/^image\/[\w.+-]+$/i.test(mime || "")) return null;
  const data = value.slice(comma + 1);
  const isBase64 = params.some((p) => p.trim().toLowerCase() === "base64");
  return {
    mime: mime.toLowerCase(),
    buffer: isBase64 ? Buffer.from(data, "base64") : Buffer.from(decodeURIComponent(data)),
  };
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false;
  return String(ifNoneMatch)
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag);
}

function dashboardCacheKey(technicianId, heroByVersion) {
  // The two shapes are cached apart: an old app must never be handed the
  // versioned answer, nor a new app the one with the photo inside.
  return heroByVersion
    ? `clicks:tech:payload:dashboard:hero-v:${technicianId}`
    : `clicks:tech:payload:dashboard:${technicianId}`;
}

const getDashboard = async (req, res) => {
  try {
    const { id } = req.user;
    const heroByVersion = appReadsHomeHeroByVersion(req);

    const payload = await getCachedPayload(
      dashboardCacheKey(id, heroByVersion),
      45000,
      async () => {
    const technician = await Technician.findById(id)
      .select("homeHeroUrl currentStatus onlineSessionStartedAt")
      .lean();
    if (!technician) {
      return null;
    }

    const earnings = await TechnicianEarnings.findOne({ technician_id: id })
      .select("total_earned cash_balance")
      .lean();

    const now = new Date();
    // Weeks and months turn over at midnight in Qatar, not at 03:00.
    const thisWeekStart = startOfQatarWeekSunday(now);
    const prevWeekStart = addDays(thisWeekStart, -7);
    const thisMonthStart = startOfQatarMonth(now);
    const lastMonthStart = startOfQatarMonth(now, -1);

    const techFilter = { assignedTechnician: id };

    const [
      completedJobs,
      cancelledJobs,
      rejectedJobs,
      weekCompleted,
      prevWeekCompleted,
      weekCancelled,
      prevWeekCancelled,
      weekRejected,
      prevWeekRejected,
      completedThisMonth,
      completedLastMonth,
      earningsData,
      cancelledAll,
      auditedProfit,
    ] = await Promise.all([
      Job.countDocuments({ ...techFilter, job_status: "completed" }),
      Job.countDocuments({
        ...techFilter,
        job_status: "cancelled",
        rejection_reasons: { $in: [null, []] },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "cancelled",
        "rejection_reasons.0": { $exists: true },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "completed",
        completed_at: { $gte: thisWeekStart },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "completed",
        completed_at: { $gte: prevWeekStart, $lt: thisWeekStart },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "cancelled",
        updatedAt: { $gte: thisWeekStart },
        rejection_reasons: { $in: [null, []] },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "cancelled",
        updatedAt: { $gte: prevWeekStart, $lt: thisWeekStart },
        rejection_reasons: { $in: [null, []] },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "cancelled",
        updatedAt: { $gte: thisWeekStart },
        "rejection_reasons.0": { $exists: true },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "cancelled",
        updatedAt: { $gte: prevWeekStart, $lt: thisWeekStart },
        "rejection_reasons.0": { $exists: true },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "completed",
        completed_at: { $gte: thisMonthStart },
      }),
      Job.countDocuments({
        ...techFilter,
        job_status: "completed",
        completed_at: { $gte: lastMonthStart, $lt: thisMonthStart },
      }),
      auditedGrossProfitByDay(id, thisWeekStart),
      Job.countDocuments({ ...techFilter, job_status: "cancelled" }),
      auditedGrossProfitForTechnician(id),
    ]);

    const finalCancelled = Math.max(cancelledJobs, cancelledAll - rejectedJobs);
    const finalRejected = rejectedJobs;

    // Every earnings figure is the gross profit of the jobs finance has
    // audited (owner, 6 and 7 Dec 2026): price minus the job's costs, as
    // finance signed it off, with refunds taken off. A finished job counts
    // once it is audited; 100 finished jobs with none audited show 0. The
    // weekly chart puts each audited job on the day it was done.
    const totalEarnings = auditedProfit.total;

    const onlineHours = await getWeeklyOnlineHoursSummary(id, technician);

    const performance = {
      totalEarnings,
      totalEarningsBasis: "audited_gross_profit",
      auditedJobs: auditedProfit.jobs,
      jobsAwaitingAudit: auditedProfit.awaiting,
      cashBalance: Number(earnings?.cash_balance) || 0,
      completedJobs,
      rejectedJobs: finalRejected,
      cancelledJobs: finalCancelled,
      weeklyCompletedJobs: weekCompleted,
      weeklyRejectedJobs: weekRejected,
      weeklyCancelledJobs: weekCancelled,
      weeklyOnlineHours: onlineHours.weeklyOnlineHours,
      weeklyOnlineHoursChangePct: onlineHours.weeklyOnlineHoursChangePct,
      completedJobsChangePct: pctChange(completedThisMonth, completedLastMonth),
      completedJobsTrendPct: pctChange(weekCompleted, prevWeekCompleted),
      rejectedJobsTrendPct: pctChange(weekRejected, prevWeekRejected),
      cancelledJobsTrendPct: pctChange(weekCancelled, prevWeekCancelled),
      weeklyEarningsTotal:
        Math.round(earningsData.reduce((s, d) => s + (Number(d.amount) || 0), 0) * 100) / 100,
      earningsData,
      // The photo is 0.2-3 MB inline, and the app reads this on every Home
      // and Earnings tap: since 1.2.7 only its version is sent.
      ...(heroByVersion
        ? { homeHeroVersion: homeHeroVersionOf(technician.homeHeroUrl) }
        : { homeHeroUrl: technician.homeHeroUrl || "" }),
    };

    return { performance };
      }
    );
    if (payload == null) {
      return res.status(404).json({ error: "Technician not found" });
    }
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Dashboard fetch failed", details: err.message });
  }
};

const updateAppLifecycle = async (req, res) => {
  try {
    const result = await applyTechnicianAppLifecycle({
      Technician,
      technicianId: String(req.user.id),
      state: req.body?.state,
      recordTechnicianActivity: (entry) =>
        recordTechnicianActivity({ ...entry, req }),
    });
    if (!result.ok) {
      return res.status(400).json({ error: "Invalid lifecycle state" });
    }
    return res.json({ ok: true, skipped: result.skipped === true });
  } catch (err) {
    captureHandledError(err, req);
    return res
      .status(500)
      .json({ error: "Lifecycle update failed", details: err.message });
  }
};

const updateLocation = async (req, res) => {
  try {
    const technicianId = String(req.user.id);
    const { latitude, longitude, job_id, accuracy, fix_time } = req.body;

    if (!parseCoordinatePair(latitude, longitude)) {
      return res.status(400).json({ error: "Invalid coordinates" });
    }

    const notifyLocation = req.app.get("notifyAdminTechnicianLocation");
    const result = await applyTechnicianLocationWrite({
      Technician,
      technicianId,
      latitude,
      longitude,
      accuracy,
      fixTime: fix_time,
      onAdminBroadcast:
        typeof notifyLocation === "function" ? notifyLocation : undefined,
    });

    if (!result.ok) {
      return res.status(200).json({
        ok: true,
        skipped: true,
        reason: result.reason,
      });
    }

    if (process.env.NODE_ENV === "development" && result.coordsChanged) {
      console.log(
        `[REST] Technician ${technicianId} location updated: [${result.lat}, ${result.lng}]`
      );
    }

    // Throttled inside the recorder (TECHNICIAN_ACTIVITY_LOCATION_MIN_INTERVAL_MS,
    // default 5 min) — the app pings every few seconds while online.
    if (result.coordsChanged) {
      recordTechnicianActivity({
        req,
        technicianId,
        event: "location.updated",
        message: "Location ping while online",
        statusCode: 200,
        latitude: result.lat,
        longitude: result.lng,
        jobId: objectId(job_id) || null,
        metadata: { accuracy: num(accuracy) ?? undefined, source: "rest" },
      });
    }

    if (result.coordsChanged && job_id) {
      const notifyCustomer = req.app.get("notifyCustomerJobEvent");
      const jobId = objectId(job_id);
      if (typeof notifyCustomer === "function" && jobId) {
        const job = await Job.findOne({
          _id: jobId,
          assignedTechnician: technicianId,
        }).select("customer_id");
        if (job?.customer_id) {
          await notifyCustomer(job.customer_id.toString(), "locationUpdate", {
            job_id,
            latitude: result.lat,
            longitude: result.lng,
            timestamp: result.lastLocationAt,
          });
          require("../services/liveActivityPush").onTechnicianLocation({
            customerId: job.customer_id.toString(),
            jobId: String(jobId),
          });
        }
      }
    }

    res.json({ ok: true, lastLocationAt: result.lastLocationAt });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Location update failed", details: err.message });
  }
};

const toggleStatus = async (req, res) => {
  try {
    const { id } = req.user; // Get technician ID from JWT token
    const { status } = req.body; // "Online" or "Offline"
    if (!["Online", "Offline"].includes(status)) {
      return res.status(400).json({ error: "Status must be Online or Offline" });
    }
    if (status === "Offline") {
      const blockingJob = await Job.findOne({
        assignedTechnician: id,
        $or: [
          {
            job_status: {
              $in: OFFLINE_BLOCKING_STATUSES,
            },
          },
          { job_status: "completed", payment_status: { $nin: SETTLED_PAYMENT_STATUSES } },
        ],
      }).select("_id job_status payment_status");
      if (blockingJob) {
        recordTechnicianActivity({
          req,
          technicianId: id,
          event: "session.offline_blocked",
          outcome: "blocked",
          message: "Tried to go offline with an active job",
          statusCode: 400,
          jobId: blockingJob._id,
          metadata: {
            job_status: blockingJob.job_status,
            payment_status: blockingJob.payment_status,
          },
        });
        return res.status(400).json({
          error: "Cannot go Offline while you have an active job",
        });
      }
    }
    if (status === "Online") {
      // HR's rules (approved leave, expired papers). Both are switches in the
      // HR portal and off by default: see clicks-shared/services/hrOnlineGate.
      const hrBlock = await require("../../../clicks-shared/services/hrOnlineGate").onlineBlock(
        await Technician.findById(id).select("countryCode workPermitExpiration drivingLicenseExpiration").lean()
      );
      if (hrBlock) {
        recordTechnicianActivity({
          req,
          technicianId: id,
          event: "session.online_blocked",
          outcome: "blocked",
          message: hrBlock.message,
          statusCode: 403,
          metadata: { reason: hrBlock.code },
        });
        return res.status(403).json({ error: hrBlock.message, code: hrBlock.code });
      }
    }
    const technician = await setTechnicianStatus(id, status);
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }

    // The technician chose this, so a later reconnect must not undo it.
    // Going Online is itself proof the app is alive right now. Without the
    // stamp the technician started every shift carrying the previous shift's
    // heartbeat: announced to the Live Map as already disconnected, and
    // eligible for the ghost-Online sweep before their first fix landed.
    await Technician.updateOne(
      { _id: technician._id },
      status === "Online"
        ? { autoOfflineAt: null, lastHeartbeatAt: new Date() }
        : { autoOfflineAt: null }
    );

    const notifyPresence = req.app.get("notifyAdminTechnicianPresence");
    if (typeof notifyPresence === "function") {
      await notifyPresence(technician._id, status);
    }

    recordTechnicianActivity({
      req,
      technician,
      event: status === "Online" ? "session.online" : "session.offline",
      message:
        status === "Online"
          ? "Went online (available for jobs)"
          : "Went offline",
      statusCode: 200,
      metadata: { currentStatus: technician.currentStatus },
    });
    res.json({ message: "Status updated", currentStatus: technician.currentStatus });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Status update failed", details: err.message });
  }
};

const {
  MOBILE_JOB_LIST_SELECT,
  TECHNICIAN_JOB_LIST_POPULATE,
  paginateQuery,
} = require("../../../clicks-shared/utils/mobileJobList");

const getJobs = async (req, res) => {
  try {
    const { id } = req.user;
    const { from, to } = req.query;
    const filter = {
      $or: [{ assignedTechnician: id }, { created_by_technician: id }],
    };
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from);
      if (to) filter.createdAt.$lte = new Date(to);
    }

    const { page, limit, skip } = paginateQuery(req.query.page, req.query.limit);

    const jobs = await Job.find(filter)
      .select(MOBILE_JOB_LIST_SELECT)
      .populate(TECHNICIAN_JOB_LIST_POPULATE)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const body = {
      jobs,
      page,
      has_more: jobs.length === limit,
    };
    // The app pages on has_more. Counting every job the technician ever had
    // cost a scan on each page-1 load, so it is done only when asked for.
    if (["1", "true"].includes(String(req.query.with_total || "").toLowerCase())) {
      body.total = await Job.countDocuments(filter);
    }

    res.json(body);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Fetch jobs failed", details: err.message });
  }
};

const acceptJob = async (req, res) => {
  try {
    const { id } = req.params;
    const techId = req.user.id;

    const existing = await Job.findOne({
      _id: id,
      assignedTechnician: techId,
    })
      .select("_id job_status customer_id")
      .lean();

    if (!existing) {
      return res.status(404).json({ error: "Job not found" });
    }
    if (existing.job_status !== "assigned") {
      return res.status(400).json({
        error: `Cannot accept job with status: ${existing.job_status}`,
      });
    }

    const accepted_at = new Date();
    const updated = await Job.findOneAndUpdate(
      { _id: id, job_status: "assigned", assignedTechnician: techId },
      { $set: { job_status: "accepted", accepted_at } },
      { new: true, select: "_id job_status accepted_at customer_id" }
    ).lean();

    if (!updated) {
      return res.status(400).json({ error: "Cannot accept job with current status" });
    }

    notifyAdminJobStatusFromReq(req, updated, { technician_id: techId });

    const { deletePayloadCacheKey } = require("../../../clicks-shared/utils/payloadCache");
    deletePayloadCacheKey(`clicks:tech:payload:session:${techId}`).catch(() => {});

    const notifyPresence = req.app.get("notifyAdminTechnicianPresence");
    const { notifyCustomerSafe: notifyCustomer } = require("../../../clicks-shared/services/notifyCustomer");
    const jobId = updated._id;
    const customerId = updated.customer_id;

    setImmediate(() => {
      (async () => {
        await setTechnicianStatus(techId, "On Job");
        if (typeof notifyPresence === "function") {
          await notifyPresence(techId, "On Job");
        }
        if (customerId) {
          const tech = await Technician.findById(techId)
            .select("firstName lastName phone profilePicture")
            .lean();
          if (tech) {
            await notifyCustomer(String(customerId), "technicianAccepted", {
              job_id: jobId,
              status: "accepted",
              technician: {
                id: techId,
                name: `${tech.firstName || ""} ${tech.lastName || ""}`.trim(),
                phone: tech.phone,
                photo: tech.profilePicture,
              },
              accepted_at,
            });
          }
        }
      })().catch((err) => {
        console.error("acceptJob async side effects:", err.message);
      });
    });

    recordTechnicianActivity({
      req,
      technicianId: techId,
      event: "job.accepted",
      message: "Accepted an assigned job",
      statusCode: 200,
      jobId: updated._id,
      metadata: { accepted_at },
    });

    res.json({
      message: "Job accepted",
      job_status: "accepted",
      accepted_at,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Accept job failed", details: err.message });
  }
};

const rejectJob = async (req, res) => {
  try {
    const { id } = req.params;
    const { rejection_reasons, rejection_description } = req.body;
    const job = await Job.findById(id);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    // P0-03: ensure only the assigned technician can reject
    if (!assertJobAccess(job, req.user)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    // Only assigned jobs can be rejected (before acceptance)
    if (job.job_status !== "assigned") {
      return res.status(400).json({
        error: `Cannot reject job with status: ${job.job_status}`,
      });
    }
    const previousTechnician = job.assignedTechnician;
    job.rejection_reasons = Array.isArray(rejection_reasons)
      ? rejection_reasons
      : rejection_reasons
      ? [rejection_reasons]
      : [];
    job.rejection_description = rejection_description || "";
    job.assignedTechnician = null;
    job.job_status = "pending";
    await job.save();
    const releasedAt = new Date();

    // P1-01: increment rejected-jobs counter in TechnicianEarnings (source of truth)
    await TechnicianEarnings.findOneAndUpdate(
      { technician_id: previousTechnician },
      {
        $inc: { "performance.total_rejected_jobs": 1 },
        $set: { updated_at: new Date() },
      },
      { upsert: true }
    );

    // P1-02: reset technician status to Online and keep Technician.performance in sync.
    // The counter is written atomically rather than piggy-backing on the save
    // inside setTechnicianStatus — that helper returns without saving when the
    // technician is already Online, which is the normal state here, so the
    // in-memory increment used to be thrown away.
    if (previousTechnician) {
      await Technician.updateOne(
        { _id: previousTechnician },
        { $inc: { "performance.rejectedJobs": 1 } }
      );
      await setTechnicianStatus(previousTechnician, "Online");
    }

    const notifyPresence = req.app.get("notifyAdminTechnicianPresence");
    if (typeof notifyPresence === "function" && previousTechnician) {
      await notifyPresence(previousTechnician, "Online");
    }

    if (job.customer_id) {
      try {
        // The technician's own reason is internal; the customer hears
        // "finding another technician" (scenario 46).
        const { notifyCustomer } = require("../../../clicks-shared/services/notifyCustomer");
        await notifyCustomer(job.customer_id.toString(), "jobReassigning", {
          job_id: job._id,
          sos_id: job.sos_request_id ? String(job.sos_request_id) : undefined,
          status: "pending",
          released_at: releasedAt,
        });
      } catch (notifyErr) {
        console.error("Failed to notify customer of rejection:", notifyErr.message);
      }
    }

    recordTechnicianActivity({
      req,
      technicianId: req.user.id,
      event: "job.rejected",
      message: "Rejected an assigned job",
      statusCode: 200,
      jobId: job._id,
      jobReference: job.job_reference,
      metadata: {
        rejection_reasons: job.rejection_reasons,
        rejection_description: job.rejection_description,
      },
    });

    res.json({
      message: "Job rejected and returned to dispatch",
      job_status: job.job_status,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Reject job failed", details: err.message });
  }
};



/**
 * Sliding per-phone window for registration SMS.
 *
 * The OTPVerification rows the DB counter looks at are removed by that
 * collection's TTL index a few minutes after they are written, so a 1-hour
 * lookback over them can never see a full hour of history. This in-process
 * window is keyed by the NORMALISED number, so "+97455512345", "97455512345"
 * and "+974 5551 2345" all bill against the same bucket instead of three.
 */
const OTP_SEND_WINDOW_MS = 60 * 60 * 1000;
const OTP_SENDS_PER_WINDOW = 3;
const _otpSendLog = new Map(); // normalised phone -> [timestamps]

const takeOtpSendSlot = (phone) => {
  const now = Date.now();
  const recent = (_otpSendLog.get(phone) || []).filter(
    (t) => now - t < OTP_SEND_WINDOW_MS
  );
  if (recent.length >= OTP_SENDS_PER_WINDOW) {
    _otpSendLog.set(phone, recent);
    return false;
  }
  recent.push(now);
  _otpSendLog.set(phone, recent);
  if (_otpSendLog.size > 5000) {
    for (const [key, stamps] of _otpSendLog) {
      if (!stamps.some((t) => now - t < OTP_SEND_WINDOW_MS)) {
        _otpSendLog.delete(key);
      }
    }
  }
  return true;
};

const sendOTP = async (req, res) => {
  try {
    const phone = normalizePhoneE164(str(req.body.phone, { maxLength: 24 }));
    if (!phone) {
      return res.status(400).json({ error: "phone is required" });
    }
    if (!/^\+\d{8,15}$/.test(phone)) {
      return res.status(400).json({ error: "Invalid phone number" });
    }

    // Per-phone cap. This route is public and each call bills a real SMS
    // through SMSala; IP limiting does not help because `trust proxy` puts
    // every caller in one bucket behind Railway's ingress. Draining the SMS
    // balance also takes down customer registration and password reset.
    const recent = await OTPVerification.countDocuments({
      phone: { $in: phoneForms(phone) },
      created_at: { $gt: new Date(Date.now() - OTP_SEND_WINDOW_MS) },
    });
    if (recent >= OTP_SENDS_PER_WINDOW || !takeOtpSendSlot(phone)) {
      return res
        .status(429)
        .json({ error: "Too many codes requested. Try again in an hour." });
    }

    const otp = generateOtp();
    await OTPVerification.create({
      phone,
      otp,
      purpose: "registration",
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });
    await sendSMS(phone, `Your Sanad RSA technician sign-up code is: ${otp}. Valid for 5 minutes.`);
    recordTechnicianActivity({
      req,
      event: "auth.otp.sent",
      identifier: phone,
      message: "Requested a registration OTP",
      statusCode: 200,
      metadata: { purpose: "registration" },
    });
    res.json({ message: "OTP sent", phone });
  } catch (err) {
    console.error("sendOTP failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ error: "OTP send failed" });
  }
};

const verifyOTP = async (req, res) => {
  try {
    const phone = normalizePhoneE164(str(req.body.phone, { maxLength: 24 }));
    const result = await findAndVerifyOtp(OTPVerification, {
      phones: phoneForms(phone),
      otp: req.body.otp,
      purpose: "registration",
    });

    if (!result.ok) {
      recordTechnicianActivity({
        req,
        event: "auth.otp.failed",
        outcome: "failure",
        identifier: phone,
        message: "Registration OTP rejected",
        statusCode: result.status,
        metadata: { reason: result.error, purpose: "registration" },
      });
      return res.status(result.status).json({ error: result.error });
    }

    // Keep the record — it is registerTechnician's only proof that the
    // applicant controls this number. Deleting it here left registration with
    // nothing to check. Signing up takes several minutes (five document
    // photos), so hold the proof well past the 5-minute code lifetime.
    // registerTechnician deletes it as soon as the account is created.
    result.record.verified = true;
    result.record.expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    await result.record.save();
    recordTechnicianActivity({
      req,
      event: "auth.otp.verified",
      identifier: phone,
      message: "Verified their phone number",
      statusCode: 200,
      metadata: { purpose: "registration" },
    });
    res.json({ message: "OTP verified", phone });
  } catch (err) {
    console.error("verifyOTP failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ error: "OTP verification failed" });
  }
};


/**
 * The open market whose calling code starts the applicant's number, else the
 * market of the request (Qatar). The longest code wins.
 */
async function applicantMarketCode(e164, req) {
  const registry = require("../../../clicks-shared/services/countryRegistry");
  const fallback = registry.requireCountry(req).code;
  const phone = String(e164 || "");
  if (!phone.startsWith("+")) return fallback;
  const markets = await registry.listActiveCountries().catch(() => []);
  const match = markets
    .filter((c) => c.callingCode && phone.startsWith(String(c.callingCode)))
    .sort((a, b) => String(b.callingCode).length - String(a.callingCode).length)[0];
  return match?.code || fallback;
}

const registerTechnician = async (req, res) => {
  try {
    const { phone, email, firstName, lastName, password } = req.body;
    const files = req.files || {};

    const applicantPhone = normalizePhoneE164(str(phone, { maxLength: 24 }));
    const applicantPassword = str(password, { maxLength: 200 });
    if (
      !applicantPhone ||
      !str(email, { maxLength: 254 }) ||
      !str(firstName, { maxLength: 80 }) ||
      !str(lastName, { maxLength: 80 }) ||
      !applicantPassword
    ) {
      return res.status(400).json({ error: "All fields are required" });
    }
    if (applicantPassword.length < 8) {
      return res
        .status(400)
        .json({ error: "Password must be at least 8 characters long" });
    }

    // This route is public, so possession of the number is the only thing
    // standing between an attacker and a technician account. Require the
    // registration OTP that sendOTP/verifyOTP already implement to have been
    // verified for this number first.
    const verifiedOtp = await OTPVerification.findOne({
      phone: { $in: phoneForms(applicantPhone) },
      purpose: "registration",
      verified: true,
      expiresAt: { $gt: new Date() },
    });
    if (!verifiedOtp) {
      return res
        .status(403)
        .json({ error: "Phone number not verified. Request a new code." });
    }

    const existing = await Technician.findOne({
      $or: [
        { email: str(email, { maxLength: 254 }) },
        { phone: { $in: phoneForms(applicantPhone) } },
      ],
    }).select("_id");
    if (existing) {
      return res
        .status(409)
        .json({ error: "Phone number or email already registered" });
    }

    // Upload each file to GCS and get public URLs
    let profilePictureUrl = "";
    let drivingLicenseFrontUrl = "";
    let drivingLicenseBackUrl = "";
    let workPermitFrontUrl = "";
    let workPermitBackUrl = "";

    if (files.profilePicture && files.profilePicture[0]) {
      const filename = `technician-profile/${Date.now()}_${files.profilePicture[0].originalname}`;
      profilePictureUrl = await fileUploadService.uploadFile(files.profilePicture[0], filename);
    }
    if (files.licenseFront && files.licenseFront[0]) {
      const filename = `technician-license-front/${Date.now()}_${files.licenseFront[0].originalname}`;
      drivingLicenseFrontUrl = await fileUploadService.uploadFile(files.licenseFront[0], filename);
    }
    if (files.licenseBack && files.licenseBack[0]) {
      const filename = `technician-license-back/${Date.now()}_${files.licenseBack[0].originalname}`;
      drivingLicenseBackUrl = await fileUploadService.uploadFile(files.licenseBack[0], filename);
    }
    if (files.permitFront && files.permitFront[0]) {
      const filename = `technician-permit-front/${Date.now()}_${files.permitFront[0].originalname}`;
      workPermitFrontUrl = await fileUploadService.uploadFile(files.permitFront[0], filename);
    }
    if (files.permitBack && files.permitBack[0]) {
      const filename = `technician-permit-back/${Date.now()}_${files.permitBack[0].originalname}`;
      workPermitBackUrl = await fileUploadService.uploadFile(files.permitBack[0], filename);
    }

    const hashedPassword = await bcrypt.hash(applicantPassword, 10);

    const technician = new Technician({
      // The market the application was sent to. The app does not know it
      // before sign-in, so the number tells it: an Egyptian number is
      // Egypt's once Egypt is open (18 Dec 2026), anything else the default.
      countryCode: await applicantMarketCode(applicantPhone, req),
      phone: applicantPhone,
      email,
      firstName,
      lastName,
      password: hashedPassword,
      profilePicture: profilePictureUrl,
      drivingLicenseFront: drivingLicenseFrontUrl,
      drivingLicenseBack: drivingLicenseBackUrl,
      workPermitFront: workPermitFrontUrl,
      workPermitBack: workPermitBackUrl,
      applicationStatus: "Pending",
      currentStatus: "Offline"
    });

    await technician.save();
    // Burn the phone-ownership proof so it cannot open a second account.
    await OTPVerification.deleteMany({
      phone: { $in: phoneForms(applicantPhone) },
      purpose: "registration",
    });
    recordTechnicianActivity({
      req,
      technician,
      event: "account.registered",
      identifier: technician.phone || "",
      message: "Submitted a technician application",
      statusCode: 200,
      metadata: { applicationStatus: technician.applicationStatus },
    });
    res.json({ message: "Technician registration successful", technicianId: technician._id });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Registration failed", details: err.message });
  }
};

// Application status
const getApplicationStatus = async (req, res) => {
  try {
    // Coerced + required: an empty value built `{$or: []}`, which Mongo
    // rejects with a driver error surfaced as a 500.
    const phone = str(req.query.phone, { maxLength: 24 });
    if (!phone) {
      return res.status(400).json({ error: "phone is required" });
    }
    const technician = await Technician.findOne(buildPhoneQuery(phone));
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }
    // Unauthenticated by necessity (the applicant has no token until an admin
    // approves them), so it answers with the application state only. It used
    // to return name, email and phone, which made the technician roster
    // harvestable by walking the 8-digit Qatari number space.
    res.json({
      status: technician.applicationStatus,
      rejectionReason: technician.rejectionReason || "",
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Fetch application status failed", details: err.message });
  }
};

// Forgot Password - Send OTP to phone number
const forgotPassword = async (req, res) => {
  try {
    const { phone } = req.body;
    
    if (!phone) {
      return res.status(400).json({ error: "Phone number is required" });
    }
    
    // Check if technician exists (try all stored forms of the phone number)
    const technician = await Technician.findOne(buildPhoneQuery(phone));

    // Only send when the account exists — but respond identically either way.
    // The old code returned 404 for unknown numbers, which made the whole
    // technician roster walkable from an unauthenticated endpoint.
    if (technician) {
      const storedPhone = technician.phone;
      const otp = generateOtp();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

      await OTPVerification.deleteMany({ phone: storedPhone, purpose: "password_reset" });

      // Key by the canonical stored phone so verifyResetOTP can find it
      await OTPVerification.create({
        phone: storedPhone,
        otp,
        expiresAt,
        purpose: "password_reset",
      });

      await sendSMS(
        storedPhone,
        `Your Sanad RSA technician password reset code is: ${otp}. Valid for 10 minutes.`
      );
    }

    recordTechnicianActivity({
      req,
      technicianId: technician?._id || null,
      technician: technician || undefined,
      event: "auth.password.forgot_requested",
      identifier: str(phone, { maxLength: 128 }),
      message: "Requested a password reset code",
      statusCode: 200,
      // `technician` is null when the number matches no account; the response
      // stays generic but the attempt is still recorded.
      metadata: { account_found: Boolean(technician) },
    });

    res.json({
      message: "If an account exists for that number, a code has been sent.",
      phone: String(phone).replace(/.(?=.{4})/g, "*"),
    });
  } catch (err) {
    console.error("technician forgotPassword failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to send OTP" });
  }
};

// Verify OTP for password reset
const verifyResetOTP = async (req, res) => {
  try {
    const result = await findAndVerifyOtp(OTPVerification, {
      // Match every stored format, exactly as the previous $in did — but with
      // each form coerced, and with the supplied code kept OUT of the filter.
      phones: phoneForms(req.body.phone),
      otp: req.body.otp,
      purpose: "password_reset",
    });

    if (!result.ok) {
      recordTechnicianActivity({
        req,
        event: "auth.password.reset_otp_failed",
        outcome: "failure",
        identifier: str(req.body.phone, { maxLength: 128 }),
        message: "Password reset code rejected",
        statusCode: result.status,
        metadata: { reason: result.error },
      });
      return res.status(result.status).json({ error: result.error });
    }

    result.record.verified = true;
    await result.record.save();

    recordTechnicianActivity({
      req,
      event: "auth.password.reset_otp_verified",
      identifier: str(req.body.phone, { maxLength: 128 }),
      message: "Verified the password reset code",
      statusCode: 200,
    });

    res.json({ message: "OTP verified successfully" });
  } catch (err) {
    console.error("technician verifyResetOTP failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ error: "OTP verification failed" });
  }
};

// Reset Password after OTP verification
const resetPassword = async (req, res) => {
  try {
    const phone = str(req.body.phone, { maxLength: 24 });
    const new_password = str(req.body.new_password, { maxLength: 200 });
    const confirm_password = str(req.body.confirm_password, { maxLength: 200 });

    if (!phone || !new_password || !confirm_password) {
      return res.status(400).json({ error: "All fields are required" });
    }
    if (new_password !== confirm_password) {
      return res.status(400).json({ error: "Passwords do not match" });
    }
    if (new_password.length < 8) {
      return res
        .status(400)
        .json({ error: "Password must be at least 8 characters long" });
    }

    const result = await findAndVerifyOtp(OTPVerification, {
      phones: phoneForms(phone),
      otp: req.body.otp,
      purpose: "password_reset",
      requireVerified: true,
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }

    const technician = await Technician.findOne(buildPhoneQuery(phone));
    if (!technician) {
      // Unreachable in practice — a verified OTP implies the account existed.
      return res.status(400).json({ error: "Invalid or expired code" });
    }

    technician.password = await bcrypt.hash(new_password, 10);
    await technician.save();

    await OTPVerification.deleteMany({
      phone: { $in: phoneForms(phone) },
      purpose: "password_reset",
    });

    recordTechnicianActivity({
      req,
      technician,
      event: "auth.password.reset",
      identifier: technician.phone || "",
      message: "Changed their password via reset code",
      statusCode: 200,
    });

    res.json({
      message: "Password reset successfully. You can now login with your new password.",
    });
  } catch (err) {
    console.error("technician resetPassword failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ error: "Password reset failed" });
  }
};

// Get technician profile
const getProfile = async (req, res) => {
  try {
    const { id } = req.user; // From auth middleware
    const technician = await Technician.findById(id).select('firstName lastName email phone profilePicture');
    
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }
    
    // Add SAS token to profile picture if needed
    const technicianWithSAS = addSASToTechnician(technician);
    
    res.json({
      firstName: technicianWithSAS.firstName,
      lastName: technicianWithSAS.lastName,
      email: technicianWithSAS.email,
      phone: technicianWithSAS.phone,
      profilePicture: technicianWithSAS.profilePicture
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to fetch profile", details: err.message });
  }
};

// Update technician profile
const updateProfile = async (req, res) => {
  try {
    const { id } = req.user; // From auth middleware
    const { firstName, lastName, email } = req.body;

    // Check if email is being changed and if it's already taken
    if (email) {
      const existingTechnician = await Technician.findOne({ email, _id: { $ne: id } });
      if (existingTechnician) {
        return res.status(409).json({ error: "Email already in use by another technician" });
      }
    }
    
    // `phone` is deliberately NOT accepted here: it is the login identifier and
    // the password-reset destination, and this route proves nothing about the
    // new number. Technician.phone also has no unique index, so an arbitrary
    // write could point two accounts at the same number. Changing it needs a
    // dedicated OTP-verified flow; the app sends the field, so ignore it
    // silently rather than failing an otherwise valid name/email edit.
    const updateData = {};
    if (firstName) updateData.firstName = firstName;
    if (lastName) updateData.lastName = lastName;
    if (email) updateData.email = email;

    const technician = await Technician.findByIdAndUpdate(
      id,
      updateData,
      { new: true, runValidators: true }
    ).select('firstName lastName email phone profilePicture');
    
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }
    
    const technicianWithSAS = addSASToTechnician(technician);
    
    recordTechnicianActivity({
      req,
      technicianId: req.user.id,
      event: "profile.updated",
      message: "Updated profile details",
      statusCode: 200,
      metadata: { fields: Object.keys(req.body || {}) },
    });

    res.json({
      message: "Profile updated successfully",
      technician: {
        firstName: technicianWithSAS.firstName,
        lastName: technicianWithSAS.lastName,
        email: technicianWithSAS.email,
        phone: technicianWithSAS.phone,
        profilePicture: technicianWithSAS.profilePicture
      }
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to update profile", details: err.message });
  }
};

const saveFcmToken = async (req, res) => {
  try {
    const { fcm_token } = req.body || {};
    if (!fcm_token || typeof fcm_token !== "string") {
      return res.status(400).json({ error: "fcm_token is required" });
    }
    await Technician.findByIdAndUpdate(req.user.id, { fcm_token: fcm_token.trim() });
    recordTechnicianActivity({
      req,
      technicianId: req.user.id,
      event: "device.push_token_registered",
      message: "Registered this device for job alerts",
      statusCode: 200,
      // The token itself is a credential — only its shape is recorded.
      metadata: { token_length: fcm_token.trim().length },
    });
    res.json({ message: "FCM token saved" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Save FCM token failed", details: err.message });
  }
};

const clearFcmToken = async (req, res) => {
  try {
    await Technician.findByIdAndUpdate(req.user.id, { fcm_token: null });
    // The app clears the push token as the last step of logout
    // (home_cubit.dart logout → clearTokenOnBackend), so this doubles as the
    // sign-out marker in the activity trail.
    recordTechnicianActivity({
      req,
      technicianId: req.user.id,
      event: "auth.logout",
      message: "Logged out of the technician app",
      statusCode: 200,
    });
    res.json({ message: "FCM token cleared" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Clear FCM token failed", details: err.message });
  }
};

/** Soft-delete / deactivate technician account (Figma Acc delete). */
const deleteAccount = async (req, res) => {
  try {
    const { id } = req.user;
    const technician = await Technician.findById(id);
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }
    await setTechnicianStatus(technician, "Offline");
    const notifyPresence = req.app.get("notifyAdminTechnicianPresence");
    if (typeof notifyPresence === "function") {
      await notifyPresence(id, "Offline");
    }
    technician.isActive = false;
    technician.fcm_token = null;
    if (technician.email && !String(technician.email).includes("+deleted")) {
      technician.email = `deleted+${Date.now()}+${technician.email}`;
    }
    // Release the phone number as well. registerTechnician 409s on any row that
    // still holds it and login/buildPhoneQuery would keep resolving this dead
    // one (isActive === false → 403), so leaving it in place would make the
    // in-app "delete account" a permanent, unrecoverable dead end: the user
    // could neither sign in nor apply again with the same number.
    if (technician.phone && !String(technician.phone).startsWith("deleted+")) {
      technician.phone = `deleted+${Date.now()}+${technician.phone}`;
    }
    await technician.save();
    recordTechnicianActivity({
      req,
      technicianId: id,
      event: "account.delete_requested",
      message: "Deleted their account from the app",
      statusCode: 200,
    });
    res.json({ message: "Account deactivated" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Account deletion failed", details: err.message });
  }
};

// Get assigned vehicle details
const getVehicle = async (req, res) => {
  try {
    const { id } = req.user; // From auth middleware
    const technician = await Technician.findById(id)
      .select('assignedVehicle')
      .populate({
        path: 'assignedVehicle',
        select: 'vehicleImage make model year plateNumber vinNumber color',
        populate: [
          { path: 'make', select: 'makeName' },
          { path: 'model', select: 'modelName' }
        ]
      });
    
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }
    
    if (!technician.assignedVehicle) {
      return res.status(404).json({ error: "No vehicle assigned to this technician" });
    }
    
    const vehicle = technician.assignedVehicle;
    
    res.json({
      vehicle: {
        vehicleImage: vehicle.vehicleImage,
        name: `${vehicle.make?.makeName || ''} ${vehicle.model?.modelName || ''}`.trim(),
        year: vehicle.year,
        plateNumber: vehicle.plateNumber,
        vinNumber: vehicle.vinNumber,
        color: vehicle.color
      }
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to fetch vehicle", details: err.message });
  }
};

const DEFAULT_COUNTRY_CODE = "+974";
const QATAR_LENGTH = Object.freeze({ min: 8, max: 8 });
/**
 * The national digits of a customer's number. Qatar's are 8, cut to 8 as
 * they always were; another market's are its own length (Egypt's 10, typed
 * with or without the leading 0 or the country code).
 */
const toLocalDigits = (raw, countryCode = DEFAULT_COUNTRY_CODE, length = QATAR_LENGTH) => {
  let digits = String(raw ?? "").replace(/\D/g, "");
  const cc = String(countryCode ?? "").replace(/\D/g, "");
  const qatarShape = Number(length?.max) === 8;
  if (!qatarShape && digits.startsWith("00")) digits = digits.slice(2);
  if (cc && digits.startsWith(cc) && digits.length > (qatarShape ? cc.length : Number(length.max))) {
    digits = digits.slice(cc.length);
  }
  if (qatarShape) {
    if (digits.length > 8 && digits.startsWith("974")) {
      digits = digits.slice(3);
    }
    return digits.slice(0, 8);
  }
  // Written the local way, with the 0 that is dropped abroad (Egypt's 010...).
  if (digits.length === Number(length.max) + 1 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
};
const toE164 = (localOrRaw, countryCode = DEFAULT_COUNTRY_CODE, length = QATAR_LENGTH) => {
  const local = toLocalDigits(localOrRaw, countryCode, length);
  const cc = String(countryCode || DEFAULT_COUNTRY_CODE).startsWith("+")
    ? String(countryCode || DEFAULT_COUNTRY_CODE)
    : `+${String(countryCode || "974").replace(/^\+/, "")}`;
  return `${cc}${local}`;
};
const isValidLocalPhone = (localDigits, length = QATAR_LENGTH) => {
  const digits = String(localDigits ?? "");
  return /^\d+$/.test(digits) && digits.length >= length.min && digits.length <= length.max;
};

async function resolveTechnicianAppSource() {
  const Source = require("../../../clicks-shared/models/Source");
  let source = await Source.findOne({ mainSourceName: "Technician App" });
  if (!source) {
    source = await Source.create({
      mainSourceName: "Technician App",
      isActive: true,
      subSources: [{ name: "Mobile App" }],
    });
  }
  return source;
}

/** Upper bound for a technician-entered job price (QAR). */
const MAX_TECHNICIAN_JOB_PRICE = Number(
  process.env.MAX_TECHNICIAN_JOB_PRICE || 100000
);

/** Technician creates a job, auto-assigned to themselves (accepted — no admin dispatch). */
const createTechnicianJob = async (req, res) => {
  try {
    const techId = req.user.id;
    const technician = await Technician.findById(techId);
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }

    const {
      clientName,
      clientMobileNumber,
      countryCode,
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
      price,
      subSource,
    } = req.body;

    if (!clientName || !clientMobileNumber || !location || !dateTime || !jobType || price == null) {
      return res.status(400).json({ error: "Missing required fields" });
    }
    if (!issue || !String(issue).trim()) {
      return res.status(400).json({ error: "Issue description is mandatory" });
    }
    if (!vehicleMake || !vehicleModel) {
      return res.status(400).json({ error: "Vehicle make and model are required" });
    }

    // The price the technician types here is credited to their own ledger on
    // completion ($inc into TechnicianEarnings.cash_balance), so a negative or
    // non-finite value would let them write off the cash they owe the company.
    const jobPrice = num(price, { min: 0, max: MAX_TECHNICIAN_JOB_PRICE });
    if (jobPrice === null) {
      return res.status(400).json({ error: "Invalid price" });
    }

    // The customer's number is checked by the technician's own market: 10
    // digits after +20 in Egypt, 8 after +974 in Qatar (18 Dec 2026).
    const market = req.country || {};
    const marketCc = market.callingCode || DEFAULT_COUNTRY_CODE;
    const given = countryCode ? `+${String(countryCode).replace(/\D/g, "")}` : "";
    const cc = given && given !== "+" ? given : marketCc;
    const length =
      cc === marketCc && Number(market.nationalLength?.min) > 0
        ? { min: Number(market.nationalLength.min), max: Number(market.nationalLength.max) }
        : QATAR_LENGTH;
    const local = toLocalDigits(clientMobileNumber, cc, length);
    if (!isValidLocalPhone(local, length)) {
      const size = length.min === length.max ? `${length.min}` : `${length.min} to ${length.max}`;
      return res.status(400).json({
        error: `Phone number must be exactly ${size} digits (without country code)`,
      });
    }

    const allowedTypes = JOB_TYPES;
    if (!allowedTypes.includes(jobType)) {
      return res.status(400).json({ error: "Invalid jobType" });
    }

    const source = await resolveTechnicianAppSource();
    const techName = `${technician.firstName || ""} ${technician.lastName || ""}`.trim();
    const acceptedAt = new Date();

    const locationStr = String(location).trim();
    const locationCoordinates = await resolveJobLocationToGeoPointRequired(
      locationStr
    );
    const locationDisplay =
      formatGeoPointAsLocationString(locationCoordinates) || locationStr;

    const jobPayload = {
      clientName: String(clientName).trim(),
      clientMobileNumber: toE164(local, cc, length),
      clientEmail: clientEmail ? String(clientEmail).trim() : "",
      vehicleMake: String(vehicleMake).trim(),
      vehicleModel: String(vehicleModel).trim(),
      vehicleYear:
        vehicleYear != null && vehicleYear !== "" ? Number(vehicleYear) : null,
      licensePlate: licensePlate ? String(licensePlate).trim() : "",
      vinNumber: vinNumber ? String(vinNumber).trim() : "",
      issue: String(issue).trim(),
      location: locationDisplay,
      locationCoordinates,
      dateTime: new Date(dateTime),
      jobType,
      price: jobPrice,
      source: source._id,
      subSource: subSource ? String(subSource).trim() : techName,
      assignedTechnician: technician._id,
      job_status: "accepted",
      accepted_at: acceptedAt,
      payment_status: "unpaid",
      created_by_technician: technician._id,
      createdByTechnicianName: techName,
      // A technician's own job is in the technician's market.
      ...require("../../../clicks-shared/services/countryRegistry").jobCountryFields(require("../../../clicks-shared/services/countryRegistry").requireCountry(req)),
    };
    applyCanonicalJobFields(jobPayload);
    const job = await Job.create(jobPayload);

    await setTechnicianStatus(technician._id, "On Job");

    const notifyPresence = req.app.get("notifyAdminTechnicianPresence");
    if (typeof notifyPresence === "function") {
      await notifyPresence(technician._id, "On Job");
    }

    const populated = await Job.findById(job._id)
      .populate("source", "mainSourceName")
      .populate(
        "assignedTechnician",
        "firstName lastName phone profilePicture currentLocation"
      )
      .lean();

    try {
      const notifyAdminTechnicianJob = req.app.get("notifyAdminTechnicianJob");
      if (typeof notifyAdminTechnicianJob === "function") {
        notifyAdminTechnicianJob({
          job_id: job._id.toString(),
          created_by_technician: technician._id.toString(),
          createdByTechnicianName: techName,
          assignedTechnician: technician._id.toString(),
          clientName: job.clientName,
          clientMobileNumber: job.clientMobileNumber,
          clientEmail: job.clientEmail || "",
          vehicle: {
            make: job.vehicleMake || "Unknown",
            model: job.vehicleModel || "Unknown",
            year: job.vehicleYear || "—",
            plate: job.licensePlate || "—",
          },
          location: { address: job.location || "" },
          issue: job.issue || "",
          jobType: job.jobType || "",
          price: job.price,
          dateTime: job.dateTime,
          status: "accepted",
        });
      }
    } catch (notifyErr) {
      console.error("Failed to notify admins of technician job:", notifyErr.message);
    }

    recordTechnicianActivity({
      req,
      technicianId: req.user.id,
      event: "job.created",
      message: "Created a walk-in job from the app",
      statusCode: 201,
      jobId: job._id,
      jobReference: job.job_reference,
      metadata: {
        jobType: job.jobType,
        price: job.price,
        clientName: job.clientName,
        location: job.location,
      },
    });

    res.status(201).json({ message: "Job created and assigned to you", job: populated });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) captureHandledError(err, req);
    res.status(status).json({
      error: err.message || "Failed to create job",
      details: err.message,
    });
  }
};

const uploadHomeHero = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "homeHero file is required" });
    }
    const filename = `technicians/${req.user.id}/home-hero-${Date.now()}-${req.file.originalname}`;
    const url = await fileUploadService.uploadFile(req.file, filename);
    const technician = await Technician.findByIdAndUpdate(
      req.user.id,
      { homeHeroUrl: url },
      { new: true }
    ).select("-password");
    if (!technician) {
      return res.status(404).json({ error: "Technician not found" });
    }
    const withSas = addSASToTechnician(technician.toObject());
    // The dashboard names the photo by version: drop both cached shapes so
    // the next one names this photo, not the last. Inside the technician's
    // market, which the file upload can lose on the way here.
    await runInCountryScope(req.country, () =>
      Promise.all([
        deletePayloadCacheKey(dashboardCacheKey(req.user.id, true)),
        deletePayloadCacheKey(dashboardCacheKey(req.user.id, false)),
      ])
    ).catch(() => {});
    recordTechnicianActivity({
      req,
      technician,
      event: "profile.home_hero_updated",
      message: "Changed their home screen image",
      statusCode: 200,
    });
    res.json({
      message: "Home hero updated",
      homeHeroUrl: withSas.homeHeroUrl || url,
      homeHeroVersion: homeHeroVersionOf(url),
      technician: withSas,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to upload home hero", details: err.message });
  }
};

/**
 * GET /api/technicians/home-hero — the home photo itself. Since 1.2.7 the
 * dashboard sends only its version (homeHeroVersion); the app reads the photo
 * from here once per version, and the ETag lets it ask "still the same?"
 * without downloading it again.
 */
const getHomeHero = async (req, res) => {
  try {
    const technician = await Technician.findById(req.user.id).select("homeHeroUrl").lean();
    const stored = technician?.homeHeroUrl || "";
    const notFound = () =>
      res.status(404).json({ error: "No home photo", code: "HOME_HERO_NOT_FOUND" });
    if (!stored) return notFound();

    if (!stored.startsWith("data:")) {
      // Kept in blob storage (when Azure is configured): send the app there.
      if (/^https?:\/\//i.test(stored)) {
        res.set("Cache-Control", "no-store");
        return res.redirect(302, addSASTokenIfNeeded(stored) || stored);
      }
      return notFound();
    }

    const etag = `"${homeHeroVersionOf(stored)}"`;
    res.set("Cache-Control", "private, max-age=86400");
    res.set("ETag", etag);
    if (etagMatches(req.headers["if-none-match"], etag)) {
      return res.status(304).end();
    }
    const image = decodeImageDataUrl(stored);
    if (!image) {
      res.removeHeader("ETag");
      res.set("Cache-Control", "no-store");
      return notFound();
    }
    res.type(image.mime);
    return res.send(image.buffer);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to load home photo" });
  }
};

/**
 * Retired 6 Dec 2026. This wrote a free-text row (a plan name and a price the
 * technician typed, no payment) that gave the customer no cover and never
 * showed in their app. Technicians now sell real packages:
 * /api/technicians/package-sales (controllers/packageSaleController.js).
 */
const createTechnicianSubscription = async (req, res) => {
  res.status(410).json({
    error: "This screen was replaced. Update the app and use Settings > Sell a package.",
    code: "TECH_SUBSCRIPTION_RETIRED",
  });
};

/**
 * The customer's phone number, for the technician who has the job (owner,
 * 12 Dec 2026). From app 1.2.18 the number shows hidden until the technician
 * taps Reveal; this answers the tap and writes it to Technician Logs, so the
 * office sees who looked at a number, on which job and when.
 *
 * Only on the technician's own job, and only once they have accepted it (the
 * place, the price and the job type are held back before that too); never on
 * a cancelled job. A refused tap is logged as blocked.
 */
const PHONE_REVEAL_SCREENS = new Set(["job", "client_sheet", "activity"]);

function phoneRevealRefusal(job, techId) {
  const status = String(job.job_status || "");
  if (status === "cancelled") return "This job was cancelled.";
  // A job the technician added themselves is theirs from the start.
  if (job.created_by_technician && String(job.created_by_technician) === String(techId)) {
    return null;
  }
  // A hold is asked for after accepting; one the office put on a job nobody
  // accepted yet keeps the number hidden (the app's JobReveal rule).
  const notAccepted =
    status === "on_hold"
      ? ["pending", "assigned"].includes(String(job.status_before_hold || ""))
      : ["", "pending", "assigned"].includes(status);
  return notAccepted ? "Accept the job to see the customer's phone." : null;
}

const revealCustomerPhone = async (req, res) => {
  try {
    const { id } = req.params;
    const techId = req.user.id;
    if (!require("mongoose").isValidObjectId(id)) {
      return res.status(404).json({ error: "Job not found" });
    }

    const job = await Job.findOne({ _id: id, assignedTechnician: techId })
      .select(
        "_id job_status status_before_hold clientMobileNumber clientName customer_id created_by_technician job_reference"
      )
      .lean();
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }

    const screen = String(req.body?.screen || "");
    const reference = job.job_reference || `#${String(job._id).slice(-6)}`;
    const entry = {
      req,
      technicianId: techId,
      event: "job.customer_phone_revealed",
      jobId: job._id,
      jobReference: job.job_reference,
      latitude: req.body?.latitude,
      longitude: req.body?.longitude,
      metadata: {
        job_status: job.job_status,
        screen: PHONE_REVEAL_SCREENS.has(screen) ? screen : undefined,
      },
    };

    const refusal = phoneRevealRefusal(job, techId);
    if (refusal) {
      recordTechnicianActivity({
        ...entry,
        event: "job.customer_phone_reveal_refused",
        outcome: "blocked",
        statusCode: 409,
        message: `Tried to reveal the customer's phone on job ${reference} (${job.job_status})`,
      });
      return res.status(409).json({ error: refusal, code: "PHONE_NOT_AVAILABLE" });
    }

    let phone = String(job.clientMobileNumber || "").trim();
    if (!phone && job.customer_id) {
      const { Customer } = require("../../../clicks-shared/models");
      const customer = await Customer.findById(job.customer_id)
        .select("phone_number")
        .lean();
      phone = String(customer?.phone_number || "").trim();
    }
    if (!phone) {
      return res
        .status(404)
        .json({ error: "This job has no customer phone number.", code: "NO_PHONE" });
    }

    const name = String(job.clientName || "").trim();
    recordTechnicianActivity({
      ...entry,
      statusCode: 200,
      message: `Revealed ${name ? `${name}'s` : "the customer's"} phone on job ${reference}`,
    });
    res.json({ phone });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Could not show the phone number" });
  }
};

module.exports = {
  login,
  getDashboard,
  toggleStatus,
  getJobs,
  createTechnicianJob,
  acceptJob,
  rejectJob,
  revealCustomerPhone,
  sendOTP,
  verifyOTP,
  registerTechnician,
  getApplicationStatus,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
  getProfile,
  updateProfile,
  deleteAccount,
  getVehicle,
  updateLocation,
  updateAppLifecycle,
  uploadHomeHero,
  getHomeHero,
  createTechnicianSubscription,
  saveFcmToken,
  clearFcmToken,
};
