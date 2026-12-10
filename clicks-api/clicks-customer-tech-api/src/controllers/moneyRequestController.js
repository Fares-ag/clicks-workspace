/**
 * Technician app: ask finance for purchase money (parts, for a job or not, and
 * the van's battery stock) instead of asking on WhatsApp. Finance approves,
 * sends it by Fawran and marks it sent from the finance portal.
 * See docs/specs/money-requests.md.
 */
const MoneyRequest = require("../../../clicks-shared/models/MoneyRequest");
const Job = require("../../../clicks-shared/models/Job");
const Technician = require("../../../clicks-shared/models/Technician");
const Vendor = require("../../../clicks-shared/models/Vendor");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const {
  JOB_REQUIRED_FROM_APP_VERSION,
  jobRequired,
  VENDOR_REQUIRED_FROM_APP_VERSION,
  MAX_WAITING_PER_TECHNICIAN,
  MAX_AMOUNT,
  ensureMoneyRequestIndexes,
  serializeForTechnician,
  marketToday,
  isObjectId,
} = require("../../../clicks-shared/services/moneyRequests");
const { nextSequence } = require("../../../clicks-shared/services/sequence");
const { roundMoney } = require("../../../clicks-shared/utils/technicianSettlement");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { uploadFile } = require("../services/fileUploadService");
const { compareVersions } = require("../utils/appVersion");

const PURPOSES = MoneyRequest.MONEY_REQUEST_PURPOSES;
/** A stored photo larger than this is refused: the app shrinks photos first. */
const MAX_PHOTO_BYTES = 600 * 1024;
const LIST_FILTERS = {
  all: null,
  waiting: ["waiting"],
  approved: ["approved"],
  sent: ["sent"],
  refused: ["refused", "cancelled"],
};

function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function fail(res, status, code, message) {
  return res.status(status).json({ code, message, error: message });
}

function jobReference(job) {
  const reference = String(job?.job_reference || "").trim();
  return reference || `#${String(job?._id || "").slice(-6)}`;
}

/** Monday 00:00 of this week, in the market's own calendar (as a UTC instant, rough is fine). */
function startOfWeek() {
  const today = new Date(`${marketToday()}T00:00:00Z`);
  const day = (today.getUTCDay() + 6) % 7;
  return new Date(today.getTime() - day * 24 * 60 * 60 * 1000 - 3 * 60 * 60 * 1000);
}

/**
 * One of this technician's jobs (not cancelled), by its id or by the job ID
 * as the app shows it: the job reference ("SAN-4821", any case) or, for a job
 * without one, "#" and the last six characters of its id ("#c60013").
 */
async function findOwnJob(technicianId, { jobId, typed }) {
  const own = { assignedTechnician: technicianId, job_status: { $ne: "cancelled" } };
  if (jobId) {
    if (!isObjectId(jobId)) return null;
    return Job.findOne({ ...own, _id: jobId }).select("_id job_reference").lean();
  }
  const wanted = typed
    // Arabic-Indic and Persian digits, as an Arabic keyboard types them.
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/^job\s*(id)?\s*:?\s*/i, "")
    .trim();
  if (!wanted) return null;
  const byReference = await Job.findOne({
    ...own,
    job_reference: { $regex: `^${escapeRegex(wanted)}$`, $options: "i" },
  })
    .select("_id job_reference")
    .lean();
  if (byReference) return byReference;
  const suffix = wanted.replace(/^#/, "").toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(suffix)) return null;
  const candidates = await Job.find(own).select("_id job_reference").sort({ createdAt: -1 }).limit(2000).lean();
  const matches = candidates.filter((candidate) => String(candidate._id).endsWith(suffix));
  return matches.length === 1 ? matches[0] : null;
}

async function findOwn(req) {
  const id = String(req.params.id || "");
  if (!isObjectId(id)) return null;
  return MoneyRequest.findOne({ _id: id, technician_id: req.user.id }).lean();
}

/**
 * GET /api/technicians/money-requests/vendors
 * Finance's active vendors in the technician's market, for the form's list:
 * the two names only (the app searches both). Phone and transfer details are
 * finance's and stay in the finance portal.
 */
async function listVendors(req, res) {
  try {
    const vendors = await Vendor.find({ isActive: { $ne: false } })
      .select("name nameAr category")
      .sort({ name: 1 })
      .limit(2000)
      .lean();
    res.json({
      vendors: vendors.map((vendor) => ({
        id: String(vendor._id),
        name: vendor.name || "",
        name_ar: vendor.nameAr || "",
        category: vendor.category || "",
      })),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the vendors", error: err.message });
  }
}

// GET /api/technicians/money-requests
async function listMoneyRequests(req, res) {
  try {
    await ensureMoneyRequestIndexes();
    const key = Object.prototype.hasOwnProperty.call(LIST_FILTERS, req.query.status)
      ? req.query.status
      : "all";
    const page = Math.max(1, Math.min(1000, parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(50, parseInt(req.query.limit, 10) || 20));
    const technicianId = req.user.id;
    const filter = { technician_id: technicianId };
    if (LIST_FILTERS[key]) filter.status = { $in: LIST_FILTERS[key] };

    const [docs, total, waiting, approved, sentThisWeek] = await Promise.all([
      MoneyRequest.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      MoneyRequest.countDocuments(filter),
      MoneyRequest.countDocuments({ technician_id: technicianId, status: "waiting" }),
      MoneyRequest.countDocuments({ technician_id: technicianId, status: "approved" }),
      MoneyRequest.countDocuments({
        technician_id: technicianId,
        status: "sent",
        sent_at: { $gte: startOfWeek() },
      }),
    ]);
    res.json({
      requests: docs.map(serializeForTechnician),
      page,
      limit,
      total,
      summary: { waiting, approved, sent_this_week: sentThisWeek },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load your money requests", error: err.message });
  }
}

// POST /api/technicians/money-requests (multipart with an optional "photo", or JSON)
async function createMoneyRequest(req, res) {
  try {
    await ensureMoneyRequestIndexes();
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const technicianId = req.user.id;

    const purpose = text(body.purpose, 40);
    if (!PURPOSES.includes(purpose)) {
      return fail(res, 400, "INVALID_PURPOSE", "Choose what the money is for.");
    }
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
      return fail(res, 400, "INVALID_AMOUNT", "Enter an amount above 0.");
    }
    const note = text(body.note, 500);
    if (note.length < 3) {
      return fail(res, 400, "NOTE_REQUIRED", "Write what you need to buy.");
    }
    // A request names its job by the Job ID the technician types or by the
    // job the form was opened from; a job that is named must be one of the
    // technician's own. Naming one is not required for now (owner, 10 Dec
    // 2026; see jobRequired). When the rule is on (owner, 9 Dec 2026) the one
    // exception is a battery refill from an app older than the rule, whose
    // form has no job box for it.
    const jobId = String(body.job_id || "").trim();
    const typed = text(body.job, 64);
    let job = null;
    if (jobId || typed) {
      job = await findOwnJob(technicianId, { jobId, typed });
      if (!job) {
        return fail(
          res,
          404,
          "JOB_NOT_FOUND",
          jobRequired()
            ? "That Job ID is not one of your jobs. Check the number, or open the job and ask from there."
            : "That Job ID is not one of your jobs. Check the number, or leave it empty."
        );
      }
    } else if (jobRequired()) {
      const appIsOlder =
        compareVersions(req.headers["x-app-version"], JOB_REQUIRED_FROM_APP_VERSION) === -1;
      if (!(purpose === "battery_stock" && appIsOlder)) {
        return fail(res, 400, "JOB_REQUIRED", "Enter the Job ID this money is for.");
      }
    }

    // The vendor, picked from finance's list (owner, 9 Dec 2026). An app from
    // before the list types a shop's name instead, or nothing.
    const vendorId = String(body.vendor_id || "").trim();
    let vendor = null;
    if (vendorId) {
      vendor = isObjectId(vendorId)
        ? await Vendor.findOne({ _id: vendorId, isActive: { $ne: false } }).select("name nameAr").lean()
        : null;
      if (!vendor) {
        return fail(res, 404, "VENDOR_NOT_FOUND", "Choose the vendor from the list.");
      }
    } else {
      const cmp = compareVersions(req.headers["x-app-version"], VENDOR_REQUIRED_FROM_APP_VERSION);
      if (cmp !== null && cmp >= 0) {
        return fail(res, 400, "VENDOR_REQUIRED", "Choose the vendor.");
      }
    }
    const shop = vendor ? String(vendor.name || "").slice(0, 200) : text(body.shop, 120);

    const waiting = await MoneyRequest.countDocuments({ technician_id: technicianId, status: "waiting" });
    if (waiting >= MAX_WAITING_PER_TECHNICIAN) {
      return fail(
        res,
        409,
        "TOO_MANY_WAITING",
        `You already have ${waiting} requests waiting for finance. Wait for an answer first.`
      );
    }

    let photo = "";
    if (req.file) {
      if (!req.file.buffer || req.file.buffer.length > MAX_PHOTO_BYTES) {
        return fail(res, 413, "PHOTO_TOO_LARGE", "The photo is too large. Take it again or choose a smaller one.");
      }
      photo = await uploadFile(req.file, `money-requests/${technicianId}-${Date.now()}.jpg`);
    }

    // The technician's market: requests go to that market's finance.
    const technician = await Technician.findById(technicianId).select("countryCode").lean();
    const number = await nextSequence("money_request");
    const now = new Date();
    const created = await MoneyRequest.create({
      number,
      technician_id: technicianId,
      purpose,
      job_id: job?._id || null,
      job_reference: job ? jobReference(job) : "",
      amount_requested: roundMoney(amount),
      shop,
      vendor_id: vendor?._id || null,
      vendor_name_ar: vendor ? String(vendor.nameAr || "").slice(0, 200) : "",
      note,
      photo,
      has_photo: Boolean(photo),
      status: "waiting",
      history: [{ action: "create", at: now, amount: roundMoney(amount) }],
      ...(technician?.countryCode ? { countryCode: technician.countryCode } : {}),
    });
    res.status(201).json({ request: serializeForTechnician(created.toObject()) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to send your request", error: err.message });
  }
}

// GET /api/technicians/money-requests/:id
async function getMoneyRequest(req, res) {
  try {
    const doc = await findOwn(req);
    if (!doc) return fail(res, 404, "NOT_FOUND", "Request not found.");
    res.json({ request: serializeForTechnician(doc) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the request", error: err.message });
  }
}

// GET /api/technicians/money-requests/:id/photo
async function getMoneyRequestPhoto(req, res) {
  try {
    const id = String(req.params.id || "");
    if (!isObjectId(id)) return fail(res, 404, "NOT_FOUND", "Request not found.");
    const doc = await MoneyRequest.findOne({ _id: id, technician_id: req.user.id })
      .select("+photo")
      .lean();
    if (!doc) return fail(res, 404, "NOT_FOUND", "Request not found.");
    if (!doc.photo) return fail(res, 404, "NO_PHOTO", "This request has no photo.");
    res.set("Cache-Control", "private, max-age=3600");
    res.json({ photo: doc.photo });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the photo", error: err.message });
  }
}

// POST /api/technicians/money-requests/:id/cancel
async function cancelMoneyRequest(req, res) {
  try {
    const id = String(req.params.id || "");
    if (!isObjectId(id)) return fail(res, 404, "NOT_FOUND", "Request not found.");
    const now = new Date();
    const updated = await MoneyRequest.findOneAndUpdate(
      { _id: id, technician_id: req.user.id, status: "waiting" },
      {
        $set: { status: "cancelled", cancelled_at: now },
        $push: { history: { action: "cancel", at: now } },
      },
      { new: true, lean: true }
    );
    if (!updated) {
      const doc = await findOwn(req);
      if (!doc) return fail(res, 404, "NOT_FOUND", "Request not found.");
      return fail(res, 409, "NOT_WAITING", "Finance already answered this request.");
    }
    res.json({ request: serializeForTechnician(updated) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to cancel the request", error: err.message });
  }
}

/**
 * Admin API → here (outbox), after finance approved, sent or refused a
 * request: the socket event for an open app and a push for one in the
 * background. The inbox row was written by the admin API.
 */
async function notifyMoneyRequestUpdated(req, res) {
  try {
    const { technician_id, request_id, status, title, body } = req.body || {};
    if (!isObjectId(String(technician_id || "")) || !isObjectId(String(request_id || ""))) {
      return res.status(400).json({ message: "technician_id and request_id are required" });
    }
    const notifyTechnicianJobEvent = req.app.get("notifyTechnicianJobEvent");
    if (notifyTechnicianJobEvent) {
      await notifyTechnicianJobEvent(String(technician_id), "moneyRequestUpdated", {
        request_id: String(request_id),
        status: String(status || ""),
      });
    }
    try {
      const tech = await Technician.findById(technician_id).select("fcm_token").lean();
      if (tech?.fcm_token && title) {
        const { sendMoneyRequestPush } = require("../services/fcmService");
        sendMoneyRequestPush(tech, {
          request_id: String(request_id),
          status: String(status || ""),
          title: String(title).slice(0, 120),
          body: String(body || "").slice(0, 300),
        }).catch(() => {});
      }
    } catch (pushErr) {
      console.error("[money-request-updated] push failed:", pushErr.message);
    }
    res.json({ message: "Technician told" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to tell the technician" });
  }
}

module.exports = {
  listVendors,
  listMoneyRequests,
  createMoneyRequest,
  getMoneyRequest,
  getMoneyRequestPhoto,
  cancelMoneyRequest,
  notifyMoneyRequestUpdated,
  MAX_PHOTO_BYTES,
};
