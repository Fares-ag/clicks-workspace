/**
 * Mark all Job Management rows for Oct 2026 (scheduled dateTime, Qatar calendar)
 * as completed, except cancelled, on_hold, and already completed.
 *
 * Uses shared completeJob() so credits, receipts, and membership paths match admin Complete.
 *
 *   node scripts/complete-october-2026-jobs.js           # dry-run
 *   node scripts/complete-october-2026-jobs.js --confirm
 */
const path = require("path");

require("../clicks-admin-api/node_modules/dotenv").config({
  path: path.join(__dirname, "../clicks-admin-api/.env"),
});

const mongoose = require("../clicks-shared/mongoose");
const { Job } = require("../clicks-shared/models");
const { qatarBoundsForCalendarDate } = require("../clicks-shared/utils/adminJobListFilters");
const { completeJob } = require("../clicks-shared/services/completeJob");
const { isCompletionCasMiss } = require("../clicks-shared/utils/mongoTransactions");

const confirm = process.argv.includes("--confirm");

function october2026Filter() {
  const start = qatarBoundsForCalendarDate("2026-10-01").start;
  const end = qatarBoundsForCalendarDate("2026-10-31").end;
  return {
    dateTime: { $gte: start, $lte: end },
    job_status: { $nin: ["cancelled", "on_hold", "completed"] },
  };
}

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI required");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  const filter = october2026Filter();

  const byStatus = await Job.aggregate([
    { $match: filter },
    { $group: { _id: "$job_status", n: { $sum: 1 } } },
    { $sort: { n: -1 } },
  ]);
  const total = byStatus.reduce((s, r) => s + r.n, 0);

  console.log("October 2026 jobs (dateTime in Asia/Qatar), excluding cancelled / on_hold / completed");
  console.log("to complete:", total);
  console.log(byStatus);

  if (!confirm) {
    console.log("Dry-run only — re-run with --confirm to complete jobs");
    await mongoose.disconnect();
    return;
  }

  const jobs = await Job.find(filter).select("_id job_status job_reference clientName dateTime").sort({ dateTime: 1 });
  let ok = 0;
  let skipped = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      await completeJob({
        jobId: job._id,
        fromStatuses: [job.job_status],
        completedBy: "admin",
        notify: false,
      });
      ok += 1;
      if (ok % 25 === 0) console.log(`completed ${ok}/${jobs.length}`);
    } catch (err) {
      if (isCompletionCasMiss(err)) {
        skipped += 1;
        continue;
      }
      failed += 1;
      console.error("FAIL", job._id.toString(), job.job_status, err.message);
    }
  }

  console.log(`Done. completed=${ok} skipped(cas)=${skipped} failed=${failed}`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});