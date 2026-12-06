/**
 * Finance portal: what has gone to Repzo's books, what is waiting and what
 * failed (clicks-shared/services/repzoSync.js does the sending).
 *
 * Finance can send a failed item again, or say it was handled by hand in
 * Repzo. Nothing here changes a job, a refund or a payment.
 */
const { RepzoSyncItem, Job } = require("../../../clicks-shared/models");
const {
  getSyncConfig,
  runRepzoSweep,
  checkRepzoSetup,
} = require("../../../clicks-shared/services/repzoSync");
const { currentCountryCode } = require("../../../clicks-shared/utils/countryContext");
const { str, objectId } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const STATUSES = ["pending", "waiting", "sent", "failed", "skipped"];
const KINDS = ["job", "refund", "package", "inspection_fee"];
const MAX_LIMIT = 100;

/** Repzo keeps one market's books; other markets' finance sees it as off. */
function marketUsesRepzo() {
  const cfg = getSyncConfig();
  const mine = currentCountryCode() || "QA";
  return { cfg, mine, uses: mine === cfg.country };
}

function serialize(item) {
  return {
    id: String(item._id),
    kind: item.kind,
    job_id: item.job_id ? String(item.job_id) : null,
    label: item.label || "",
    customer_name: item.customer_name || "",
    amount: item.amount,
    currency: item.currency || "QAR",
    doc_date: item.doc_date,
    status: item.status,
    attempts: item.attempts || 0,
    next_attempt_at: item.next_attempt_at,
    last_tried_at: item.last_tried_at,
    last_error: item.last_error || "",
    sent_at: item.sent_at,
    note: item.note || "",
    payment_open: Boolean(item.payment_open),
    changed_after_sent: Boolean(item.changed_after_sent),
    invoice_number: item.repzo?.invoice_number || "",
    credit_note_number: item.repzo?.credit_note_number || "",
    handled_by: item.skipped_by?.name || "",
    created_at: item.createdAt,
  };
}

async function counts() {
  const rows = await RepzoSyncItem.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
  const out = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  for (const row of rows) if (row._id in out) out[row._id] = row.count;
  out.changed = await RepzoSyncItem.countDocuments({ status: "sent", changed_after_sent: true });
  out.payment_open = await RepzoSyncItem.countDocuments({ status: "sent", payment_open: true });
  return out;
}

async function status(req, res) {
  try {
    const { cfg, uses } = marketUsesRepzo();
    if (!uses) return res.json({ available: false });
    const last = await RepzoSyncItem.findOne({ status: "sent" })
      .sort({ sent_at: -1 })
      .select("sent_at")
      .lean();
    return res.json({
      available: true,
      on: cfg.on,
      ready: cfg.ready,
      from: cfg.fromDay,
      missing: cfg.missing,
      counts: await counts(),
      last_sent_at: last?.sent_at || null,
    });
  } catch (err) {
    console.error("repzo status error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not load the Repzo status" });
  }
}

async function listItems(req, res) {
  try {
    if (!marketUsesRepzo().uses) return res.json({ items: [], total: 0, page: 1, pages: 1 });
    const filter = {};
    const wanted = str(req.query.status);
    if (wanted === "changed") {
      filter.status = "sent";
      filter.changed_after_sent = true;
    } else if (wanted === "payment_open") {
      filter.status = "sent";
      filter.payment_open = true;
    } else {
      // One status, or several: "pending,waiting".
      const list = wanted.split(",").filter((status) => STATUSES.includes(status));
      if (list.length) filter.status = { $in: list };
    }
    const kind = str(req.query.kind);
    if (KINDS.includes(kind)) filter.kind = kind;
    const q = str(req.query.q).trim();
    if (q) {
      const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 80);
      filter.$or = [
        { label: { $regex: safe, $options: "i" } },
        { customer_name: { $regex: safe, $options: "i" } },
        { "repzo.invoice_number": { $regex: safe, $options: "i" } },
        { "repzo.credit_note_number": { $regex: safe, $options: "i" } },
      ];
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), MAX_LIMIT);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const [items, total] = await Promise.all([
      RepzoSyncItem.find(filter)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      RepzoSyncItem.countDocuments(filter),
    ]);
    return res.json({
      items: items.map(serialize),
      total,
      page,
      pages: Math.max(Math.ceil(total / limit), 1),
    });
  } catch (err) {
    console.error("repzo list error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not load the Repzo list" });
  }
}

/** Everything sent for one job: its invoice, refunds and inspection fee. */
async function jobItems(req, res) {
  try {
    const jobId = objectId(req.params.jobId);
    if (!jobId) return res.status(400).json({ message: "Invalid job" });
    const { cfg, uses } = marketUsesRepzo();
    if (!uses) return res.json({ available: false, items: [] });
    const items = await RepzoSyncItem.find({ job_id: jobId }).sort({ createdAt: 1 }).lean();
    return res.json({ available: true, on: cfg.ready, items: items.map(serialize) });
  } catch (err) {
    console.error("repzo job items error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not load the job's Repzo status" });
  }
}

async function retryItem(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid item" });
    const item = await RepzoSyncItem.findOneAndUpdate(
      { _id: id, status: { $in: ["failed", "waiting", "pending", "skipped"] } },
      {
        $set: {
          status: "pending",
          next_attempt_at: new Date(),
          attempts: 0,
          last_error: "",
          "skipped_by.id": null,
          "skipped_by.name": "",
        },
      },
      { new: true }
    );
    if (!item) {
      return res.status(409).json({ message: "This one is already in Repzo, or no longer exists" });
    }
    // Sent now when the sender is free; otherwise within a couple of minutes.
    let ran = { ran: false };
    try {
      ran = await runRepzoSweep({ only: String(item._id) });
    } catch (err) {
      console.error("repzo retry sweep error:", err.message);
    }
    const fresh = await RepzoSyncItem.findById(item._id).lean();
    return res.json({ item: serialize(fresh || item), tried_now: Boolean(ran.ran) });
  } catch (err) {
    console.error("repzo retry error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not send it again" });
  }
}

/** Finance did it in Repzo themselves: stop trying, keep their note. */
async function markHandled(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid item" });
    const note = str(req.body?.note).trim().slice(0, 300);
    if (!note) return res.status(400).json({ message: "Say what was done in Repzo" });
    const item = await RepzoSyncItem.findOneAndUpdate(
      { _id: id, status: { $in: ["failed", "waiting", "pending"] } },
      {
        $set: {
          status: "skipped",
          note: `Handled by hand: ${note}`,
          next_attempt_at: null,
          "skipped_by.id": req.financeUser._id,
          "skipped_by.name": req.financeUser.name || req.financeUser.email || "",
        },
      },
      { new: true }
    ).lean();
    if (!item) {
      return res.status(409).json({ message: "This one is already in Repzo, or no longer exists" });
    }
    return res.json({ item: serialize(item) });
  } catch (err) {
    console.error("repzo handled error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not mark it handled" });
  }
}

/** A change made after sending was put right in Repzo: clear the flag. */
async function clearChanged(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ message: "Invalid item" });
    const item = await RepzoSyncItem.findById(id);
    if (!item || item.status !== "sent") return res.status(409).json({ message: "Nothing to clear" });
    const job =
      item.kind === "job"
        ? await Job.findById(item.ref_id).select("finance_revenue payment_method paid_amount").lean()
        : null;
    if (job && job.finance_revenue != null) {
      const revenue = Number(job.finance_revenue) || 0;
      const waived =
        job.payment_method === "waived" ? Math.max(revenue - (Number(job.paid_amount) || 0), 0) : 0;
      item.amount = Math.round((revenue - waived) * 100) / 100;
    }
    item.changed_after_sent = false;
    await item.save();
    return res.json({ item: serialize(item) });
  } catch (err) {
    console.error("repzo clear changed error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not clear it" });
  }
}

async function checkSetup(req, res) {
  try {
    if (!marketUsesRepzo().uses) return res.json({ available: false });
    return res.json({ available: true, ...(await checkRepzoSetup()) });
  } catch (err) {
    console.error("repzo check error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not check Repzo" });
  }
}

async function runNow(req, res) {
  try {
    if (!marketUsesRepzo().uses) {
      return res.json({ ran: false, reason: "Repzo is not used for this market" });
    }
    return res.json(await runRepzoSweep());
  } catch (err) {
    console.error("repzo run error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Could not send to Repzo" });
  }
}

module.exports = {
  status,
  listItems,
  jobItems,
  retryItem,
  markHandled,
  clearChanged,
  checkSetup,
  runNow,
};
