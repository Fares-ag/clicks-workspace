#!/usr/bin/env node
/**
 * READ-ONLY, second pass. Why do some technicians save a price far less often,
 * and what happened on the jobs they could not finish in the app?
 * Counts, time gaps and event names only. Technicians are T-labels by job volume.
 */
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const path = require("path");
const apiRoot = process.argv[2];
const mongoose = require(path.join(apiRoot, "node_modules", "mongoose"));
const DAYS = 45;
const since = new Date(Date.now() - DAYS * 24 * 3600 * 1000);
const pad = (v, n) => String(v).padStart(n);
const day = (d) => new Date(new Date(d).getTime() + 3 * 3600000).toISOString().slice(0, 10);
const hm = (d) => new Date(new Date(d).getTime() + 3 * 3600000).toISOString().slice(5, 16).replace("T", " ");

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  const db = mongoose.connection.db;
  const logs = db.collection("technicianactivitylogs");
  const jobs = db.collection("jobs");
  const leads = db.collection("leads");

  // Stable labels: by number of "arrived" rows in the window, largest first (matches pass 1).
  const order = await logs
    .aggregate([
      { $match: { at: { $gte: since }, category: "job", technician_id: { $ne: null } } },
      { $group: { _id: "$technician_id", first: { $min: "$at" } } },
      { $sort: { first: 1 } },
    ])
    .toArray();
  // Pass 1 labelled in order of first appearance in time-sorted rows: reproduce that.
  const label = new Map(order.map((o, i) => [String(o._id), `T${i + 1}`]));
  const T = (id) => label.get(String(id)) || "T?";

  const rows = await logs
    .find(
      { at: { $gte: since }, category: "job", technician_id: { $ne: null } },
      { projection: { technician_id: 1, event: 1, outcome: 1, at: 1, job_id: 1, metadata: 1, app_version: 1, user_agent: 1, platform: 1 } }
    )
    .sort({ at: 1 })
    .toArray();

  // 1. build fingerprint per technician
  console.log("1. app build seen per technician (job rows): version | user agent | rows | first day .. last day");
  const fp = new Map();
  for (const r of rows) {
    const k = `${T(r.technician_id)} | ${r.app_version || "no version"} | ${(r.user_agent || "none").slice(0, 40)}`;
    if (!fp.has(k)) fp.set(k, { n: 0, first: r.at, last: r.at });
    const f = fp.get(k);
    f.n += 1;
    f.last = r.at;
  }
  for (const [k, f] of [...fp.entries()].sort()) console.log(`  ${k} | ${f.n} | ${day(f.first)} .. ${day(f.last)}`);

  // 2. weekly: arrived vs price saves per technician
  console.log("\n2. per week: arrived / price saves");
  const wk = new Map();
  for (const r of rows) {
    if (r.event !== "job.arrived" && !(r.event === "job.details_updated" && (r.metadata?.fields || []).includes("price"))) continue;
    const d = new Date(r.at);
    const w = day(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000));
    const k = `${w} ${T(r.technician_id)}`;
    if (!wk.has(k)) wk.set(k, { a: 0, p: 0 });
    if (r.event === "job.arrived") wk.get(k).a += 1; else wk.get(k).p += 1;
  }
  const weeks = [...new Set([...wk.keys()].map((k) => k.split(" ")[0]))].sort();
  const techs = [...new Set(label.values())];
  console.log(`  week of     ${techs.map((t) => t.padStart(9)).join("")}`);
  for (const w of weeks) {
    console.log(`  ${w}  ${techs.map((t) => { const v = wk.get(`${w} ${t}`); return (v ? `${v.a}/${v.p}` : "-").padStart(9); }).join("")}`);
  }

  // 3. For jobs completed in the app: quoted price (lead) vs final price, by technician
  const perJob = new Map();
  for (const r of rows) {
    if (!r.job_id) continue;
    const k = String(r.job_id);
    if (!perJob.has(k)) perJob.set(k, { tech: T(r.technician_id), ev: [] });
    perJob.get(k).ev.push(r);
  }
  const doneIds = [...perJob.entries()].filter(([, j]) => j.ev.some((e) => e.event === "job.completed")).map(([id]) => new mongoose.Types.ObjectId(id));
  const doneJobs = await jobs
    .find({ _id: { $in: doneIds } }, { projection: { price: 1, lead_id: 1, payment_method: 1, jobType: 1, source: 1, businessName: 1, created_by_technician: 1, membership: 1, created_by_role: 1 } })
    .toArray();
  const leadIds = doneJobs.map((j) => j.lead_id).filter(Boolean);
  const leadDocs = await leads.find({ _id: { $in: leadIds } }, { projection: { price: 1, quotedPrice: 1, partnerPrice: 1, estimatedPrice: 1 } }).toArray();
  const leadKeys = new Set();
  for (const l of leadDocs) Object.keys(l).forEach((k) => leadKeys.add(k));
  console.log(`\n3. lead price fields present: ${[...leadKeys].filter((k) => k !== "_id").join(", ") || "none"}`);
  const adminAudit = await db
    .collection("adminauditlogs")
    .find({ entity_type: "job", "changes.price": { $exists: true } }, { projection: { entity_id: 1, at: 1 } })
    .toArray();
  const adminPriceJobs = new Set(adminAudit.map((a) => String(a.entity_id)));
  const by = new Map();
  const typeBy = new Map();
  for (const j of doneJobs) {
    const pj = perJob.get(String(j._id));
    const t = pj.tech;
    if (!by.has(t)) by.set(t, { n: 0, zero: 0, zeroNoSave: 0, saved: 0, adminPrice: 0, methods: {}, own: 0, member: 0, paidPrice: [], finalDiffersFromPaid: 0 });
    const b = by.get(t);
    b.n += 1;
    const saved = pj.ev.some((e) => e.event === "job.details_updated" && (e.metadata?.fields || []).includes("price"));
    if (saved) b.saved += 1;
    if (j.price === 0) { b.zero += 1; if (!saved) b.zeroNoSave += 1; }
    if (adminPriceJobs.has(String(j._id))) b.adminPrice += 1;
    if (j.created_by_technician) b.own += 1;
    if (j.membership && (j.membership.coverage && j.membership.coverage !== "none")) b.member += 1;
    b.methods[j.payment_method || "?"] = (b.methods[j.payment_method || "?"] || 0) + 1;
    const tk = `${t} ${j.jobType}`;
    typeBy.set(tk, (typeBy.get(tk) || 0) + 1);
  }
  console.log("   jobs completed in the app: total / with a price save / final price 0 / price 0 and never saved / price changed by the office / made by the technician / membership / payment methods");
  for (const [t, b] of [...by.entries()].sort()) {
    console.log(`  ${t.padEnd(4)}${pad(b.n, 5)}${pad(b.saved, 6)}${pad(b.zero, 5)}${pad(b.zeroNoSave, 5)}${pad(b.adminPrice, 5)}${pad(b.own, 5)}${pad(b.member, 5)}   ${Object.entries(b.methods).map(([m, n]) => `${m}:${n}`).join(" ")}`);
  }
  console.log("   job types per technician (app-completed):");
  for (const t of techs) {
    const list = [...typeBy.entries()].filter(([k]) => k.startsWith(`${t} `)).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k.slice(t.length + 1)}:${n}`);
    console.log(`  ${t.padEnd(4)} ${list.join("  ")}`);
  }

  // 3b. price at creation vs final: does the price the job was created with differ from the final?
  // Use the first admin audit "create" snapshot if present; otherwise compare payment_collected price with job.price.

  // 4. Event sequences for jobs that reached Arrived but were not completed in the app and are not cancelled
  const stuckIds = [...perJob.entries()]
    .filter(([, j]) => j.ev.some((e) => e.event === "job.arrived") && !j.ev.some((e) => e.event === "job.completed"))
    .map(([id]) => new mongoose.Types.ObjectId(id));
  const stuck = await jobs
    .find({ _id: { $in: stuckIds }, job_status: { $ne: "cancelled" } }, { projection: { job_status: 1, payment_status: 1, payment_method: 1, customerSignedAt: 1, completed_at: 1, price: 1, job_reference: 1, on_hold_at: 1 } })
    .toArray();
  console.log(`\n4. jobs that reached Arrived, were not cancelled, and were not completed in the app: ${stuck.length}`);
  const short = (e) => {
    const f = e.metadata?.fields;
    const extra = e.event === "job.details_updated" ? `(${(f || []).join(",")})` : e.event === "job.payment_collected" ? `(${e.metadata?.payment_method})` : e.event.endsWith("blocked") ? `(${e.metadata?.reason})` : "";
    return e.event.replace("job.", "") + extra;
  };
  for (const j of stuck.sort((a, b) => String(a.job_status).localeCompare(String(b.job_status)))) {
    const pj = perJob.get(String(j._id));
    const ev = pj.ev;
    const t0 = new Date(ev[0].at);
    // other jobs the same technician touched while this one was open
    const end = j.completed_at ? new Date(j.completed_at) : new Date(ev[ev.length - 1].at.getTime() + 6 * 3600000);
    const arrivedAt = new Date(ev.find((e) => e.event === "job.arrived").at);
    let others = 0;
    for (const [id, o] of perJob) {
      if (id === String(j._id) || o.tech !== pj.tech) continue;
      if (o.ev.some((e) => new Date(e.at) > arrivedAt && new Date(e.at) < end && ["job.accepted", "job.en_route", "job.arrived"].includes(e.event))) others += 1;
    }
    console.log(
      `  ${pj.tech} now ${j.job_status}/${j.payment_status}${j.payment_method ? "/" + j.payment_method : ""} sig ${j.customerSignedAt ? "yes" : "no"} | ${hm(t0)} | ${ev.map((e) => `${short(e)}+${Math.round((new Date(e.at) - t0) / 60000)}m`).join(" > ")} | closed ${j.completed_at ? hm(j.completed_at) : "-"} | other jobs taken meanwhile: ${others}`
    );
  }

  // 5. Jobs where the office changed the price: when, relative to the technician's steps
  console.log("\n5. office price changes on jobs in the window, against the technician's steps");
  const audits = await db
    .collection("adminauditlogs")
    .find({ at: { $gte: since }, entity_type: "job", "changes.price": { $exists: true } }, { projection: { entity_id: 1, at: 1, changes: 1 } })
    .sort({ at: 1 })
    .toArray();
  for (const a of audits) {
    const pj = perJob.get(String(a.entity_id));
    const from = Number(a.changes.price?.from);
    const to = Number(a.changes.price?.to);
    const dir = !Number.isFinite(from) ? "set" : to > from ? "raised" : to < from ? "lowered" : "same";
    const fromZero = from === 0 ? " (was 0)" : "";
    if (!pj) { console.log(`  ${hm(a.at)} ${dir}${fromZero} | no technician activity on this job`); continue; }
    const before = pj.ev.filter((e) => new Date(e.at) <= new Date(a.at)).map(short);
    const after = pj.ev.filter((e) => new Date(e.at) > new Date(a.at)).map(short);
    console.log(`  ${hm(a.at)} ${pj.tech} ${dir}${fromZero} | before: ${before.slice(-3).join(" > ") || "-"} | after: ${after.slice(0, 4).join(" > ") || "-"}`);
  }

  // 6. Complete blocked + start blocked rows in full (no personal data in them)
  console.log("\n6. blocked attempts");
  for (const r of rows.filter((e) => e.outcome === "blocked")) {
    console.log(`  ${hm(r.at)} ${T(r.technician_id)} ${short(r)} ${r.metadata?.distanceMeters != null ? r.metadata.distanceMeters + " m" : ""}`);
  }

  // 7. Time from payment to completion (how long the last step takes), per technician
  console.log("\n7. minutes from payment collected to completed (app-completed jobs): median / 90th / longest; and Arrived to completed median");
  const dur = new Map();
  for (const [, j] of perJob) {
    const paid = j.ev.find((e) => e.event === "job.payment_collected");
    const done = j.ev.find((e) => e.event === "job.completed");
    const arr = j.ev.find((e) => e.event === "job.arrived");
    if (!paid || !done) continue;
    if (!dur.has(j.tech)) dur.set(j.tech, { pc: [], ac: [] });
    dur.get(j.tech).pc.push((new Date(done.at) - new Date(paid.at)) / 60000);
    if (arr) dur.get(j.tech).ac.push((new Date(done.at) - new Date(arr.at)) / 60000);
  }
  for (const [t, d] of [...dur.entries()].sort()) {
    const s = d.pc.slice().sort((a, b) => a - b);
    const ac = d.ac.slice().sort((a, b) => a - b);
    console.log(`  ${t.padEnd(4)} ${s[Math.floor(s.length / 2)].toFixed(1)} / ${s[Math.floor(s.length * 0.9)].toFixed(1)} / ${s[s.length - 1].toFixed(0)}   arrived-to-completed ${ac.length ? ac[Math.floor(ac.length / 2)].toFixed(0) : "-"}`);
  }

  // 8. Signature captured more than once on a job, and signatures per completion
  let multiSig = 0;
  for (const [, j] of perJob) if (j.ev.filter((e) => e.event === "job.signature_captured").length > 1) multiSig += 1;
  console.log(`\n8. jobs where the signature was captured more than once: ${multiSig}`);

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("check failed:", err.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});
