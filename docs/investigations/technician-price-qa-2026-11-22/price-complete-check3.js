#!/usr/bin/env node
/**
 * READ-ONLY, third pass. What kind of characters does each technician's phone
 * type (Job ID, notes), and what do their final prices look like?
 * Prints character classes and price counts only; never a Job ID or a note.
 */
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const path = require("path");
const apiRoot = process.argv[2];
const mongoose = require(path.join(apiRoot, "node_modules", "mongoose"));
const since = new Date(Date.now() - 45 * 24 * 3600 * 1000);
const pad = (v, n) => String(v).padStart(n);

const classOf = (s) => {
  const out = new Set();
  for (const ch of String(s)) {
    if (/[0-9]/.test(ch)) out.add("western-digits");
    else if (/[٠-٩۰-۹]/.test(ch)) out.add("ARABIC-DIGITS");
    else if (/[०-९০-৯]/.test(ch)) out.add("INDIC-DIGITS");
    else if (/[A-Za-z]/.test(ch)) out.add("latin");
    else if (/[؀-ۿ]/.test(ch)) out.add("arabic-script");
    else if (/[ऀ-ॿঀ-৿]/.test(ch)) out.add("indic-script");
    else if (/\s/.test(ch)) out.add("space");
    else out.add("symbol");
  }
  return [...out].sort().join("+") || "empty";
};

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

  const done = await logs
    .find({ at: { $gte: since }, event: "job.completed" }, { projection: { technician_id: 1, job_id: 1 } })
    .toArray();
  const saves = await logs
    .find({ at: { $gte: since }, event: "job.details_updated", "metadata.fields": "price" }, { projection: { job_id: 1 } })
    .toArray();
  const saved = new Set(saves.map((s) => String(s.job_id)));
  const techOf = new Map(done.map((d) => [String(d.job_id), label.get(String(d.technician_id)) || "T?"]));
  const docs = await jobs
    .find({ _id: { $in: done.map((d) => d.job_id) } }, { projection: { job_reference: 1, completion_notes: 1, price: 1, payment_method: 1 } })
    .toArray();

  const per = new Map();
  for (const j of docs) {
    const t = techOf.get(String(j._id));
    if (!per.has(t)) per.set(t, { ref: {}, notes: {}, len: [], priceNoSave: {}, priceSaved: {}, n: 0, zeroBy: {} });
    const p = per.get(t);
    p.n += 1;
    const rc = classOf(j.job_reference || "");
    p.ref[rc] = (p.ref[rc] || 0) + 1;
    p.len.push(String(j.job_reference || "").length);
    if (j.completion_notes) {
      const nc = classOf(j.completion_notes);
      p.notes[nc] = (p.notes[nc] || 0) + 1;
    }
    const bucket = saved.has(String(j._id)) ? p.priceSaved : p.priceNoSave;
    bucket[j.price] = (bucket[j.price] || 0) + 1;
    if (j.price === 0) p.zeroBy[j.payment_method || "?"] = (p.zeroBy[j.payment_method || "?"] || 0) + 1;
  }
  const top = (o, n = 8) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}:${v}`).join("  ");
  for (const [t, p] of [...per.entries()].sort()) {
    const lens = p.len.slice().sort((a, b) => a - b);
    console.log(`\n${t}  (${p.n} jobs completed in the app)`);
    console.log(`  Job ID typed as: ${top(p.ref)}   length median ${lens[Math.floor(lens.length / 2)]}`);
    console.log(`  notes typed as: ${top(p.notes) || "no notes"}`);
    console.log(`  final price where the technician never saved a price (QAR:jobs): ${top(p.priceNoSave, 10)}`);
    console.log(`  final price where the technician saved a price (QAR:jobs): ${top(p.priceSaved, 10)}`);
    console.log(`  price-0 jobs by payment method: ${top(p.zeroBy) || "none"}`);
  }

  // Price at creation: how often do jobs start at 0?  Look at jobs not yet touched by a technician price save.
  const created = await jobs
    .aggregate([
      { $match: { createdAt: { $gte: since }, job_status: { $in: ["pending", "assigned", "accepted", "en_route"] } } },
      { $group: { _id: "$price", n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 8 },
    ])
    .toArray();
  console.log(`\nprices on jobs not yet reached (still the dispatcher's figure): ${created.map((c) => `${c._id}:${c.n}`).join("  ") || "none"}`);

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("check failed:", err.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
