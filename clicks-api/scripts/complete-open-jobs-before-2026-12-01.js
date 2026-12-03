/**
 * Owner, 3 Dec 2026: "all open jobs before the 1st of december should be
 * changed to completed on the day it was created. only the open jobs."
 * Then: "status only, finance will later go and audit it".
 *
 * Open = pending, assigned, accepted, en_route, arrived, in_progress, on_hold
 * (the Open card). Before 1 Dec = created before 1 Dec 2026 00:00 Qatar.
 *
 * Status only: job_status "completed", completed_at = the job's createdAt,
 * price_locked false (as a normal completion), and a garage phase cleared (the
 * job is no longer at the garage). No technician earnings, receipts, partner
 * charges, membership use or customer messages. Payment status is untouched,
 * and finance_status stays as it is (not audited), so finance audits them.
 *
 * Writes a backup of every changed field BEFORE the first write, and an undo
 * that restores them (only on jobs still exactly as this script left them).
 *
 *   node complete-open-jobs-before-2026-12-01.js <clicks-api dir> <backup dir>            # dry run
 *   node complete-open-jobs-before-2026-12-01.js <clicks-api dir> <backup dir> --confirm  # write
 *   node complete-open-jobs-before-2026-12-01.js <clicks-api dir> <backup file> --undo     # restore
 * Run through `railway run --service clicks-tech-api` for production.
 */
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const fs = require("fs");
const path = require("path");

const [API, OUT] = process.argv.slice(2);
const CONFIRM = process.argv.includes("--confirm");
const UNDO = process.argv.includes("--undo");
if (!API || !OUT) {
  console.error("usage: <clicks-api dir> <backup dir|file> [--confirm|--undo]");
  process.exit(1);
}
const mongoose = require(require.resolve("mongoose", { paths: [path.join(API, "clicks-shared")] }));

const CUTOFF = new Date("2026-11-30T21:00:00.000Z"); // 1 Dec 2026 00:00 Qatar
const OPEN = ["pending", "assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];
const MATCH = { job_status: { $in: OPEN }, createdAt: { $lt: CUTOFF } };

const tally = (rows, key) =>
  Object.entries(rows.reduce((m, r) => ((m[key(r)] = (m[key(r)] || 0) + 1), m), {}))
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k}=${n}`)
    .join("  ");

async function undo(db) {
  const backup = JSON.parse(fs.readFileSync(OUT, "utf8"));
  const jobs = db.collection("jobs");
  let restored = 0;
  let skipped = 0;
  for (const row of backup.jobs) {
    const set = {
      job_status: row.job_status,
      price_locked: row.price_locked,
      updatedAt: row.updatedAt ? new Date(row.updatedAt) : new Date(),
    };
    const unset = {};
    if (row.completed_at) set.completed_at = new Date(row.completed_at);
    else unset.completed_at = "";
    if (row.garage_phase) set["garage.phase"] = row.garage_phase;
    const res = await jobs.updateOne(
      {
        _id: new mongoose.Types.ObjectId(row._id),
        job_status: "completed",
        completed_at: new Date(row.new_completed_at),
      },
      Object.keys(unset).length ? { $set: set, $unset: unset } : { $set: set }
    );
    if (res.modifiedCount) restored += 1;
    else skipped += 1;
  }
  console.log(`UNDO done. restored=${restored} skipped(changed since)=${skipped} of ${backup.jobs.length}`);
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  const db = mongoose.connection.db;
  if (UNDO) {
    await undo(db);
    await mongoose.disconnect();
    return;
  }

  const jobs = db.collection("jobs");
  const rows = await jobs
    .find(MATCH, {
      projection: {
        job_reference: 1, job_status: 1, createdAt: 1, completed_at: 1, price_locked: 1,
        "garage.phase": 1, updatedAt: 1, assignedTechnician: 1, payment_method: 1, price: 1,
      },
    })
    .sort({ createdAt: 1 })
    .toArray();

  console.log(`open jobs created before 1 Dec 2026 (Qatar): ${rows.length}`);
  console.log("  by status:", tally(rows, (r) => r.job_status));
  console.log("  completed on (month, Qatar):", tally(rows, (r) => new Date(r.createdAt.getTime() + 3 * 3600e3).toISOString().slice(0, 7)));
  console.log("  at the garage:", rows.filter((r) => r.garage && r.garage.phase).length);
  console.log("  payment method:", tally(rows, (r) => r.payment_method || "(none)"));

  // What finance's settlement screen will see: jobs after each technician's last period.
  const techIds = [...new Set(rows.filter((r) => r.assignedTechnician).map((r) => String(r.assignedTechnician)))];
  for (const id of techIds) {
    const last = await db
      .collection("techniciansettlements")
      .find({ technician_id: new mongoose.Types.ObjectId(id) })
      .sort({ period_to: -1 })
      .limit(1)
      .toArray();
    const lastTo = last[0] ? last[0].period_to : null;
    const mine = rows.filter((r) => String(r.assignedTechnician) === id);
    const after = lastTo
      ? mine.filter((r) => new Date(r.createdAt.getTime() + 3 * 3600e3).toISOString().slice(0, 10) > lastTo)
      : mine;
    const sum = after.reduce((s, r) => s + (Number(r.price) > 0 ? Number(r.price) : 0), 0);
    console.log(`  technician …${id.slice(-4)}: ${mine.length} jobs; last settlement to ${lastTo || "none"}; ${after.length} jobs after it (price sum ${sum})`);
  }

  if (!CONFIRM) {
    console.log("DRY RUN: nothing written. Re-run with --confirm to write.");
    await mongoose.disconnect();
    return;
  }

  // Backup first. The new completed_at is recorded so the undo touches only
  // jobs still exactly as this script left them.
  fs.mkdirSync(OUT, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(OUT, `backup-${stamp}.json`);
  const backup = {
    note: "Open jobs created before 1 Dec 2026 (Qatar) marked completed on their created time. Undo: --undo <this file>.",
    written_at: new Date().toISOString(),
    jobs: rows.map((r) => ({
      _id: String(r._id),
      job_reference: r.job_reference || "",
      job_status: r.job_status,
      completed_at: r.completed_at || null,
      price_locked: Boolean(r.price_locked),
      garage_phase: (r.garage && r.garage.phase) || null,
      updatedAt: r.updatedAt || null,
      new_completed_at: r.createdAt,
    })),
  };
  fs.writeFileSync(file, JSON.stringify(backup, null, 1));
  const check = JSON.parse(fs.readFileSync(file, "utf8"));
  if (check.jobs.length !== rows.length) throw new Error("backup check failed");
  console.log(`backup written: ${file} (${check.jobs.length} jobs)`);

  const now = new Date();
  let done = 0;
  let skipped = 0;
  for (const r of rows) {
    const update = {
      $set: { job_status: "completed", completed_at: r.createdAt, price_locked: false, updatedAt: now },
    };
    if (r.garage && r.garage.phase) update.$unset = { "garage.phase": "" };
    const res = await jobs.updateOne(
      { _id: r._id, job_status: r.job_status, createdAt: { $lt: CUTOFF } },
      update
    );
    if (res.modifiedCount) done += 1;
    else skipped += 1;
  }
  const left = await jobs.countDocuments(MATCH);
  const completed = await jobs.countDocuments({
    _id: { $in: rows.map((r) => r._id) },
    job_status: "completed",
  });
  console.log(`DONE. completed=${done} skipped(changed meanwhile)=${skipped} still-open-before-1-Dec=${left} now-completed-of-list=${completed}`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
