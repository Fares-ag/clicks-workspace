/**
 * After the Oct 2026 bulk complete, completed_at was "now". Stamp those jobs
 * finished on the day they were created (createdAt), and move receipts / paid
 * stamps / weekly technician buckets off today.
 *
 *   node scripts/backdate-october-2026-completions.js
 *   node scripts/backdate-october-2026-completions.js --confirm
 */
const path = require("path");

require("../clicks-admin-api/node_modules/dotenv").config({
  path: path.join(__dirname, "../clicks-admin-api/.env"),
});

const mongoose = require("../clicks-shared/mongoose");
const {
  Job,
  Receipt,
  TechnicianEarningEntry,
  TechnicianEarnings,
  ServiceRequest,
} = require("../clicks-shared/models");
const { qatarBoundsForCalendarDate } = require("../clicks-shared/utils/adminJobListFilters");
const {
  startOfWeekSundayUtc,
  weekEndFromStart,
} = require("../clicks-shared/services/technicianOnlineHours");

const confirm = process.argv.includes("--confirm");

function inRange(date, start, end) {
  if (!date) return false;
  const t = new Date(date).getTime();
  return t >= start.getTime() && t <= end.getTime();
}

async function moveWeeklyBucket(technicianId, amount, fromWeek, toWeek) {
  if (!technicianId) return;
  if (fromWeek.getTime() === toWeek.getTime()) return;

  await TechnicianEarnings.updateOne(
    { technician_id: technicianId, "weekly_earnings.week_start": fromWeek },
    {
      $inc: {
        "weekly_earnings.$.amount": -amount,
        "weekly_earnings.$.jobs_completed": -1,
      },
    }
  );

  const bumped = await TechnicianEarnings.updateOne(
    { technician_id: technicianId, "weekly_earnings.week_start": toWeek },
    {
      $inc: {
        "weekly_earnings.$.amount": amount,
        "weekly_earnings.$.jobs_completed": 1,
      },
    }
  );

  if (bumped.modifiedCount === 0) {
    await TechnicianEarnings.updateOne(
      { technician_id: technicianId },
      {
        $push: {
          weekly_earnings: {
            week_start: toWeek,
            week_end: weekEndFromStart(toWeek),
            amount,
            jobs_completed: 1,
            jobs_rejected: 0,
            jobs_cancelled: 0,
            hours_online: 0,
          },
        },
      }
    );
  }
}

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI required");
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });

  const octStart = qatarBoundsForCalendarDate("2026-10-01").start;
  const octEnd = qatarBoundsForCalendarDate("2026-10-31").end;
  const today = qatarBoundsForCalendarDate("2026-11-20");
  const thisWeek = startOfWeekSundayUtc(today.start);

  const jobs = await Job.find({
    dateTime: { $gte: octStart, $lte: octEnd },
    job_status: "completed",
    completed_at: { $gte: today.start, $lte: today.end },
  }).select(
    "_id createdAt dateTime completed_at paid_at payment_status assignedTechnician price membership"
  );

  console.log("October jobs completed today (to backdate to createdAt):", jobs.length);
  console.log("this week UTC Sunday:", thisWeek.toISOString());

  if (!confirm) {
    const sample = jobs.slice(0, 5).map((j) => ({
      id: String(j._id),
      createdAt: j.createdAt,
      completed_at: j.completed_at,
      paid_at: j.paid_at,
    }));
    console.log("sample", sample);
    console.log("Dry-run only — re-run with --confirm to write");
    await mongoose.disconnect();
    return;
  }

  let updated = 0;
  let receipts = 0;
  let bookings = 0;
  let weeklyMoved = 0;

  for (const job of jobs) {
    const finishedAt = job.createdAt || job.dateTime;
    if (!finishedAt) {
      console.error("no createdAt/dateTime", job._id.toString());
      continue;
    }

    const set = { completed_at: finishedAt };
    if (inRange(job.paid_at, today.start, today.end)) {
      set.paid_at = finishedAt;
    }
    if (inRange(job.membership?.consumedAt, today.start, today.end)) {
      set["membership.consumedAt"] = finishedAt;
    }

    await Job.updateOne({ _id: job._id }, { $set: set });
    updated += 1;

    const receiptRes = await Receipt.updateMany(
      { job_id: job._id, issued_at: { $gte: today.start, $lte: today.end } },
      { $set: { issued_at: finishedAt } }
    );
    receipts += receiptRes.modifiedCount || 0;

    const srRes = await ServiceRequest.updateMany(
      { job_id: job._id, completed_at: { $gte: today.start, $lte: today.end } },
      { $set: { completed_at: finishedAt } }
    );
    bookings += srRes.modifiedCount || 0;

    const entry = await TechnicianEarningEntry.findOne({ job_id: job._id });
    if (entry) {
      const entrySet = {};
      if (inRange(entry.applied_at, today.start, today.end)) entrySet.applied_at = finishedAt;
      if (inRange(entry.created_at, today.start, today.end)) entrySet.created_at = finishedAt;
      if (Object.keys(entrySet).length) {
        await TechnicianEarningEntry.updateOne({ _id: entry._id }, { $set: entrySet });
      }
      if (entry.applied && job.assignedTechnician) {
        const toWeek = startOfWeekSundayUtc(finishedAt);
        await moveWeeklyBucket(
          job.assignedTechnician,
          Number(entry.amount) || 0,
          thisWeek,
          toWeek
        );
        weeklyMoved += 1;
      }
    }

    if (updated % 25 === 0) console.log(`backdated ${updated}/${jobs.length}`);
  }

  const leftover = await Job.countDocuments({
    dateTime: { $gte: octStart, $lte: octEnd },
    job_status: "completed",
    completed_at: { $gte: today.start, $lte: today.end },
  });

  console.log(
    `Done. jobs=${updated} receipts=${receipts} bookings=${bookings} weeklyMoved=${weeklyMoved} leftoverToday=${leftover}`
  );
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
