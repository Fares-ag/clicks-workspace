#!/usr/bin/env node
/**
 * READ-ONLY, fifth pass. Old open jobs each technician still carries, and how
 * big the "session" answer is that the app downloads every 45 seconds.
 * Counts and sizes only.
 */
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const path = require("path");
const apiRoot = process.argv[2];
const mongoose = require(path.join(apiRoot, "node_modules", "mongoose"));
const since = new Date(Date.now() - 45 * 24 * 3600 * 1000);
const SELECT =
  "job_reference clientName clientMobileNumber clientEmail customer_id customer_vehicle_id vehicleMake vehicleModel vehicleYear licensePlate issue location locationCoordinates dateTime jobType assignedTechnician price source subSource job_status payment_status payment_method assigned_at accepted_at en_route_at arrived_at started_at completed_at hold_request hold_reason hold_status previous_status started_latitude started_longitude rating businessName customerSignatureUrl customerSignedAt customerSignatureInvalidatedAt completion_notes membership createdAt updatedAt";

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
  const ACTIVE = ["assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];

  const open = await jobs
    .find({ job_status: { $in: ACTIVE }, assignedTechnician: { $ne: null } }, { projection: { job_status: 1, assignedTechnician: 1, createdAt: 1, updatedAt: 1 } })
    .toArray();
  const g = {};
  for (const j of open) {
    const t = label.get(String(j.assignedTechnician)) || "other";
    const ageD = Math.floor((Date.now() - new Date(j.createdAt || 0)) / 86400000);
    const bucket = ageD <= 1 ? "today/yesterday" : ageD <= 7 ? "2-7 days" : ageD <= 30 ? "8-30 days" : ageD <= 90 ? "31-90 days" : "over 90 days";
    g[t] = g[t] || {};
    g[t][j.job_status] = g[t][j.job_status] || {};
    g[t][j.job_status][bucket] = (g[t][j.job_status][bucket] || 0) + 1;
  }
  console.log("open jobs by technician, stage and age (by date created)");
  for (const [t, st] of Object.entries(g).sort()) {
    for (const [s, b] of Object.entries(st)) console.log(`  ${t.padEnd(6)} ${s.padEnd(12)} ${Object.entries(b).map(([k, n]) => `${k}: ${n}`).join("   ")}`);
  }

  // Unpaid completed jobs also ride in the session (completed + not settled)
  const SETTLED = ["paid", "partially_refunded", "refunded"];
  console.log("\nwhat the app downloads on every session refresh (25 jobs at most)");
  for (const [id, t] of label) {
    const _id = new mongoose.Types.ObjectId(id);
    const filter = { assignedTechnician: _id, $or: [{ job_status: { $in: ACTIVE } }, { job_status: "completed", payment_status: { $nin: SETTLED } }] };
    const total = await jobs.countDocuments(filter);
    const proj = Object.fromEntries(SELECT.split(" ").map((f) => [f, 1]));
    const page = await jobs.find(filter, { projection: proj }).sort({ createdAt: -1 }).limit(25).toArray();
    const bytes = Buffer.byteLength(JSON.stringify(page));
    const sig = page.reduce((s, j) => s + String(j.customerSignatureUrl || "").length, 0);
    const completedUnpaid = await jobs.countDocuments({ assignedTechnician: _id, job_status: "completed", payment_status: { $nin: SETTLED } });
    const newest = page[0] ? Math.floor((Date.now() - new Date(page[0].createdAt)) / 86400000) : null;
    const oldest = page.length ? Math.floor((Date.now() - new Date(page[page.length - 1].createdAt)) / 86400000) : null;
    const st = {};
    for (const j of page) st[j.job_status] = (st[j.job_status] || 0) + 1;
    console.log(`  ${t}: ${total} jobs match (${completedUnpaid} completed but unpaid); sends ${page.length}, ${Math.round(bytes / 1024)} KB (${Math.round(sig / 1024)} KB of that is signature images); newest ${newest} d old, oldest ${oldest} d old; ${Object.entries(st).map(([k, n]) => `${k}:${n}`).join(" ")}`);
  }

  // Session calls per technician per day, from the app (rough: location pings are separate)
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("check failed:", err.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
