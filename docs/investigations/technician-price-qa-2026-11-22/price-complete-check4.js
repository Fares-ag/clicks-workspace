#!/usr/bin/env node
/**
 * READ-ONLY, fourth pass. Initials for the T-labels, unusually large saved
 * prices, and what happens to jobs technicians create themselves.
 * Initials only; no names, numbers or job text.
 */
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const path = require("path");
const apiRoot = process.argv[2];
const mongoose = require(path.join(apiRoot, "node_modules", "mongoose"));
const since = new Date(Date.now() - 45 * 24 * 3600 * 1000);
const hm = (d) => new Date(new Date(d).getTime() + 3 * 3600000).toISOString().slice(5, 16).replace("T", " ");

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  const db = mongoose.connection.db;
  const logs = db.collection("technicianactivitylogs");
  const jobs = db.collection("jobs");

  const order = await logs
    .aggregate([
      { $match: { at: { $gte: since }, category: "job", technician_id: { $ne: null } } },
      { $group: { _id: "$technician_id", first: { $min: "$at" } } },
      { $sort: { first: 1 } },
    ])
    .toArray();
  const label = new Map(order.map((o, i) => [String(o._id), `T${i + 1}`]));
  const techs = await db.collection("technicians").find({ _id: { $in: order.map((o) => o._id) } }, { projection: { firstName: 1, lastName: 1 } }).toArray();
  console.log("labels (initials):");
  for (const t of techs.sort((a, b) => label.get(String(a._id)).localeCompare(label.get(String(b._id))))) {
    console.log(`  ${label.get(String(t._id))} = ${String(t.firstName || "?").trim()[0] || "?"}.${String(t.lastName || "?").trim()[0] || "?"}.`);
  }

  // Large or odd saved prices on jobs where the technician saved a price
  const saves = await logs
    .find({ at: { $gte: since }, event: "job.details_updated", "metadata.fields": "price" }, { projection: { job_id: 1, technician_id: 1, at: 1 } })
    .sort({ at: 1 })
    .toArray();
  const byJob = new Map();
  for (const s of saves) {
    const k = String(s.job_id);
    if (!byJob.has(k)) byJob.set(k, { tech: label.get(String(s.technician_id)), saves: [] });
    byJob.get(k).saves.push(s.at);
  }
  const docs = await jobs
    .find({ _id: { $in: [...byJob.keys()].map((k) => new mongoose.Types.ObjectId(k)) } }, { projection: { price: 1, jobType: 1, job_status: 1, payment_status: 1 } })
    .toArray();
  const all = docs.map((d) => d.price).filter((p) => typeof p === "number").sort((a, b) => a - b);
  console.log(`\nfinal price on the ${docs.length} jobs with a technician price save: median ${all[Math.floor(all.length / 2)]}, 90th ${all[Math.floor(all.length * 0.9)]}, 99th ${all[Math.floor(all.length * 0.99)]}, highest ${all[all.length - 1]}`);
  console.log("jobs with a technician price save and a final price of 2,000 or more:");
  for (const d of docs.filter((x) => x.price >= 2000).sort((a, b) => b.price - a.price)) {
    const j = byJob.get(String(d._id));
    console.log(`  QAR ${d.price}  ${d.jobType}  ${j.tech}  saved ${j.saves.length}x on ${hm(j.saves[0])}  now ${d.job_status}/${d.payment_status}`);
  }
  const odd = docs.filter((x) => typeof x.price === "number" && x.price > 0 && x.price < 10);
  console.log(`jobs with a technician price save and a final price under 10: ${odd.length}`);

  // Jobs technicians created themselves (last 90 days)
  const own = await jobs
    .find({ createdAt: { $gte: new Date(Date.now() - 90 * 24 * 3600 * 1000) }, created_by_technician: { $ne: null, $exists: true } }, { projection: { job_status: 1, payment_status: 1, createdAt: 1, created_by_technician: 1, started_at: 1, completed_at: 1, price: 1 } })
    .sort({ createdAt: 1 })
    .toArray();
  console.log(`\njobs made in the technician app, last 90 days: ${own.length}`);
  const g = {};
  for (const j of own) {
    const k = `${label.get(String(j.created_by_technician)) || "other"} ${new Date(j.createdAt).toISOString().slice(0, 7)} ${j.job_status}/${j.payment_status} started:${j.started_at ? "yes" : "no"}`;
    g[k] = (g[k] || 0) + 1;
  }
  for (const [k, n] of Object.entries(g).sort()) console.log(`  ${String(n).padStart(3)}  ${k}`);

  // Stale active jobs per technician (what each technician's app keeps listing)
  const stale = await jobs
    .aggregate([
      { $match: { job_status: { $in: ["assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"] }, assignedTechnician: { $ne: null } } },
      { $group: { _id: "$assignedTechnician", n: { $sum: 1 }, old: { $sum: { $cond: [{ $lt: ["$updatedAt", new Date(Date.now() - 7 * 24 * 3600 * 1000)] }, 1, 0] } } } },
    ])
    .toArray();
  console.log("\nopen jobs each technician's app is carrying: total / untouched for a week or more");
  for (const s of stale.sort((a, b) => b.n - a.n)) console.log(`  ${label.get(String(s._id)) || "other"}: ${s.n} / ${s.old}`);

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("check failed:", err.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
