#!/usr/bin/env node
/**
 * READ-ONLY. Can every technician change the price and complete a job?
 * Counts only. Technicians are shown as T1, T2…; no names, numbers or job text.
 */
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const path = require("path");
const apiRoot = process.argv[2];
const mongoose = require(path.join(apiRoot, "node_modules", "mongoose"));
const { ALL_JOB_TYPES } = require(path.join(apiRoot, "clicks-shared", "constants", "jobTypes.js"));
const DAYS = Number(process.argv[3] || 45);
const since = new Date(Date.now() - DAYS * 24 * 3600 * 1000);
const pad = (v, n) => String(v).padStart(n);
const median = (a) => {
  if (!a.length) return null;
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  const db = mongoose.connection.db;
  const logs = db.collection("technicianactivitylogs");
  const jobs = db.collection("jobs");

  const first = await logs.find({ category: "job" }).sort({ at: 1 }).limit(1).toArray();
  console.log(`window: last ${DAYS} days; oldest job-activity row in the log: ${first[0] ? new Date(first[0].at).toISOString().slice(0, 10) : "none"}`);

  const label = new Map();
  const T = (id) => {
    const k = String(id);
    if (!label.has(k)) label.set(k, `T${label.size + 1}`);
    return label.get(k);
  };

  // A. job events by outcome
  const byEvent = await logs
    .aggregate([
      { $match: { at: { $gte: since }, category: "job" } },
      { $group: { _id: { e: "$event", o: "$outcome" }, n: { $sum: 1 }, techs: { $addToSet: "$technician_id" } } },
      { $sort: { n: -1 } },
    ])
    .toArray();
  console.log("\nA. job events");
  for (const r of byEvent) console.log(`  ${pad(r.n, 6)}  ${r._id.e} [${r._id.o}]  (${r.techs.length} technicians)`);

  // Pull all job rows in the window (small collection slice).
  const rows = await logs
    .find(
      { at: { $gte: since }, category: "job" },
      { projection: { technician_id: 1, event: 1, outcome: 1, at: 1, job_id: 1, metadata: 1, app_version: 1, platform: 1, status_code: 1 } }
    )
    .sort({ at: 1 })
    .toArray();

  // B. per technician
  const per = new Map();
  const get = (id) => {
    const k = T(id);
    if (!per.has(k))
      per.set(k, {
        arrived: 0, started: 0, startBlocked: 0, priceSave: 0, otherSave: 0, sig: 0, paid: 0,
        completed: 0, blocked: {}, versions: new Map(), platforms: new Set(), dist: [], id,
      });
    return per.get(k);
  };
  const perJob = new Map();
  const J = (id) => {
    const k = String(id);
    if (!perJob.has(k)) perJob.set(k, { tech: null, arrivedAt: null, startedAt: null, paidAt: null, completedAt: null, priceSaves: [], otherSaves: [], sigs: [], blocked: [], startBlocked: 0 });
    return perJob.get(k);
  };
  for (const r of rows) {
    if (!r.technician_id) continue;
    const p = get(r.technician_id);
    if (r.app_version) p.versions.set(r.app_version, (p.versions.get(r.app_version) || 0) + 1);
    if (r.platform) p.platforms.add(r.platform);
    const j = r.job_id ? J(r.job_id) : null;
    if (j) j.tech = T(r.technician_id);
    const fields = Array.isArray(r.metadata?.fields) ? r.metadata.fields : [];
    switch (r.event) {
      case "job.arrived": p.arrived += 1; if (j) j.arrivedAt = r.at; break;
      case "job.started": p.started += 1; if (j) j.startedAt = r.at; break;
      case "job.start_blocked":
        p.startBlocked += 1;
        if (Number.isFinite(r.metadata?.distanceMeters)) p.dist.push(r.metadata.distanceMeters);
        if (j) j.startBlocked += 1;
        break;
      case "job.details_updated":
        if (fields.includes("price")) { p.priceSave += 1; if (j) j.priceSaves.push({ at: r.at, only: fields.length === 1 }); }
        else { p.otherSave += 1; if (j) j.otherSaves.push({ at: r.at, cleared: r.metadata?.signatureCleared === true, fields }); }
        break;
      case "job.signature_captured": p.sig += 1; if (j) j.sigs.push(r.at); break;
      case "job.payment_collected": p.paid += 1; if (j) j.paidAt = r.at; break;
      case "job.completed": p.completed += 1; if (j) j.completedAt = r.at; break;
      case "job.complete_blocked": {
        const reason = r.metadata?.reason || "unknown";
        p.blocked[reason] = (p.blocked[reason] || 0) + 1;
        if (j) j.blocked.push(reason);
        break;
      }
      default:
    }
  }
  console.log("\nB. per technician (log rows)");
  console.log("     arrived started startBlk priceSave otherSave signature paid completed | completeBlocked | app versions (rows) | platform");
  for (const [k, p] of [...per.entries()].sort((a, b) => b[1].completed - a[1].completed)) {
    const vers = [...p.versions.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v}(${n})`).join(" ");
    const bl = Object.entries(p.blocked).map(([r, n]) => `${r}:${n}`).join(" ") || "-";
    console.log(
      `  ${k.padEnd(4)}${pad(p.arrived, 6)}${pad(p.started, 8)}${pad(p.startBlocked, 9)}${pad(p.priceSave, 10)}${pad(p.otherSave, 10)}${pad(p.sig, 10)}${pad(p.paid, 5)}${pad(p.completed, 10)} | ${bl} | ${vers || "none"} | ${[...p.platforms].join(",") || "?"}`
    );
    if (p.dist.length) console.log(`        start blocked distances (m): median ${median(p.dist)}, max ${Math.max(...p.dist)}`);
  }

  // C. per job funnel
  const jl = [...perJob.values()].filter((j) => j.arrivedAt);
  const funnel = { arrived: jl.length, started: 0, priceChanged: 0, paid: 0, completedByTech: 0 };
  const saveCount = {};
  const gaps = [];
  let quickRepeat = 0;
  let saveAfterStart = 0;
  let saveBeforeStart = 0;
  for (const j of jl) {
    if (j.startedAt) funnel.started += 1;
    if (j.priceSaves.length) funnel.priceChanged += 1;
    if (j.paidAt) funnel.paid += 1;
    if (j.completedAt) funnel.completedByTech += 1;
    const n = j.priceSaves.length >= 4 ? "4+" : String(j.priceSaves.length);
    saveCount[n] = (saveCount[n] || 0) + 1;
    for (let i = 0; i < j.priceSaves.length; i += 1) {
      const s = j.priceSaves[i];
      if (i === 0) gaps.push(Math.round((new Date(s.at) - new Date(j.arrivedAt)) / 1000));
      if (i > 0 && new Date(s.at) - new Date(j.priceSaves[i - 1].at) < 120000) quickRepeat += 1;
      if (j.startedAt && new Date(s.at) >= new Date(j.startedAt)) saveAfterStart += 1;
      else saveBeforeStart += 1;
    }
  }
  console.log("\nC. jobs the technician marked Arrived");
  console.log(`  arrived ${funnel.arrived} -> started ${funnel.started} -> payment collected by technician ${funnel.paid} -> completed by technician ${funnel.completedByTech}`);
  console.log(`  jobs with at least one price save: ${funnel.priceChanged}`);
  console.log(`  price saves per job: ${Object.entries(saveCount).sort().map(([k, v]) => `${k}x=${v}`).join("  ")}`);
  console.log(`  price saves made before Start Job: ${saveBeforeStart}; after Start Job: ${saveAfterStart}`);
  console.log(`  a second price save within 2 minutes of the previous one: ${quickRepeat}`);
  console.log(`  seconds from Arrived to first price save: median ${median(gaps)}, shortest ${gaps.length ? Math.min(...gaps) : "-"}`);

  // per technician: share of their completed jobs that had a price save
  console.log("\nC2. per technician: jobs arrived / with a price save / saved 2+ times / completed by them");
  const perTechJob = new Map();
  for (const j of jl) {
    if (!perTechJob.has(j.tech)) perTechJob.set(j.tech, { arrived: 0, withSave: 0, multi: 0, done: 0, notDone: 0, sigAgain: 0 });
    const t = perTechJob.get(j.tech);
    t.arrived += 1;
    if (j.priceSaves.length) t.withSave += 1;
    if (j.priceSaves.length >= 2) t.multi += 1;
    if (j.completedAt) t.done += 1; else t.notDone += 1;
    if (j.sigs.length >= 2) t.sigAgain += 1;
  }
  for (const [k, t] of [...perTechJob.entries()].sort((a, b) => b[1].arrived - a[1].arrived)) {
    console.log(`  ${k.padEnd(4)} arrived ${pad(t.arrived, 4)}  price saved on ${pad(t.withSave, 4)} (${Math.round((100 * t.withSave) / t.arrived)}%)  saved 2+ times ${pad(t.multi, 3)}  completed by them ${pad(t.done, 4)}  not completed by them ${pad(t.notDone, 3)}  signed twice or more ${pad(t.sigAgain, 3)}`);
  }

  // D. What happened to arrived jobs the technician did not complete
  const notDoneIds = [...perJob.entries()].filter(([, j]) => j.arrivedAt && !j.completedAt).map(([id]) => new mongoose.Types.ObjectId(id));
  const nd = await jobs
    .find({ _id: { $in: notDoneIds } }, { projection: { job_status: 1, payment_status: 1, price: 1, customerSignedAt: 1, assignedTechnician: 1, arrived_at: 1, started_at: 1, completed_at: 1, job_reference: 1 } })
    .toArray();
  const ndBy = {};
  for (const j of nd) {
    const pj = perJob.get(String(j._id));
    const k = `${j.job_status} / ${j.payment_status || "?"} / price ${j.price == null ? "missing" : "set"} / signature ${j.customerSignedAt ? "yes" : "no"} / Job ID ${j.job_reference ? "yes" : "no"} / blocked: ${[...new Set(pj.blocked)].join(",") || "-"} / start blocked ${pj.startBlocked}`;
    ndBy[k] = ndBy[k] || { n: 0, techs: new Set() };
    ndBy[k].n += 1;
    ndBy[k].techs.add(pj.tech);
  }
  console.log(`\nD. arrived jobs the technician did not complete in the app (${nd.length}; ${notDoneIds.length - nd.length} no longer in jobs)`);
  for (const [k, v] of Object.entries(ndBy).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${pad(v.n, 4)}  ${k}  [${[...v.techs].join(" ")}]`);

  // E. Jobs completed in the window: how many have no technician "completed" row (closed by someone else)
  const done = await jobs
    .find({ job_status: "completed", completed_at: { $gte: since } }, { projection: { assignedTechnician: 1, price: 1, payment_status: 1, payment_method: 1, customerSignedAt: 1, started_at: 1, arrived_at: 1, created_by_technician: 1 } })
    .toArray();
  const eBy = new Map();
  for (const j of done) {
    const t = j.assignedTechnician ? T(j.assignedTechnician) : "none";
    if (!eBy.has(t)) eBy.set(t, { total: 0, byTech: 0, byOther: 0, noSig: 0, noArrive: 0, unpaid: 0, price0: 0, priceNull: 0 });
    const e = eBy.get(t);
    e.total += 1;
    const pj = perJob.get(String(j._id));
    if (pj?.completedAt) e.byTech += 1; else e.byOther += 1;
    if (!j.customerSignedAt) e.noSig += 1;
    if (!j.arrived_at) e.noArrive += 1;
    if (j.payment_status !== "paid") e.unpaid += 1;
    if (j.price === 0) e.price0 += 1;
    if (j.price == null) e.priceNull += 1;
  }
  console.log(`\nE. jobs completed in the window (${done.length}), by assigned technician`);
  for (const [k, e] of [...eBy.entries()].sort((a, b) => b[1].total - a[1].total)) {
    console.log(`  ${k.padEnd(5)} completed ${pad(e.total, 4)}  in the technician app ${pad(e.byTech, 4)}  closed another way ${pad(e.byOther, 4)}  no signature ${pad(e.noSig, 4)}  never marked Arrived ${pad(e.noArrive, 4)}  not paid ${pad(e.unpaid, 3)}  price 0 ${pad(e.price0, 3)}  price missing ${pad(e.priceNull, 3)}`);
  }

  // F. Active jobs right now by stage and age
  const active = await jobs
    .find({ job_status: { $in: ["arrived", "in_progress"] } }, { projection: { job_status: 1, assignedTechnician: 1, arrived_at: 1, started_at: 1, payment_status: 1, price: 1, customerSignedAt: 1, price_locked: 1 } })
    .toArray();
  console.log(`\nF. jobs sitting at Arrived / In progress right now: ${active.length}`);
  for (const j of active) {
    const ageH = Math.round((Date.now() - new Date(j.started_at || j.arrived_at || 0)) / 3600000);
    console.log(`  ${j.assignedTechnician ? T(j.assignedTechnician) : "none"}  ${j.job_status}  for ${ageH} h  ${j.payment_status}  price ${j.price == null ? "missing" : "set"}  signature ${j.customerSignedAt ? "yes" : "no"}  price locked ${j.price_locked ? "yes" : "no"}`);
  }

  // G. Records that would make every save fail (the server re-checks the whole job on each save)
  const recent = { createdAt: { $gte: new Date(Date.now() - 90 * 24 * 3600 * 1000) } };
  const badType = await jobs.countDocuments({ ...recent, jobType: { $nin: ALL_JOB_TYPES } });
  const emptyReq = {};
  for (const f of ["clientName", "clientMobileNumber", "issue", "location"]) {
    emptyReq[f] = await jobs.countDocuments({ ...recent, $or: [{ [f]: { $exists: false } }, { [f]: null }, { [f]: "" }] });
  }
  const noSource = await jobs.countDocuments({ ...recent, $or: [{ source: { $exists: false } }, { source: null }] });
  const noDate = await jobs.countDocuments({ ...recent, $or: [{ dateTime: { $exists: false } }, { dateTime: null }] });
  const negPrice = await jobs.countDocuments({ ...recent, price: { $lt: 0 } });
  const total90 = await jobs.countDocuments(recent);
  const noCoords = await jobs.countDocuments({ ...recent, $or: [{ "locationCoordinates.coordinates": { $exists: false } }, { "locationCoordinates.coordinates": { $size: 0 } }] });
  const priceNull = await jobs.countDocuments({ ...recent, price: null });
  const distanceFee = await jobs.countDocuments({ ...recent, distance_km: { $gt: 0 } });
  const locked = await jobs.countDocuments({ price_locked: true });
  const techMade = await jobs.countDocuments({ ...recent, created_by_technician: { $ne: null, $exists: true } });
  console.log(`\nG. jobs created in the last 90 days: ${total90}`);
  console.log(`  job type not in the allowed list: ${badType}`);
  console.log(`  empty required text: ${Object.entries(emptyReq).map(([k, v]) => `${k}=${v}`).join("  ")}`);
  console.log(`  no source: ${noSource}; no date: ${noDate}; negative price: ${negPrice}`);
  console.log(`  no map coordinates saved: ${noCoords}; price missing: ${priceNull}; with a distance fee: ${distanceFee}; made in the technician app: ${techMade}`);
  console.log(`  jobs with the price locked by an open card payment (all time): ${locked}`);

  // H. Admin price changes on jobs (someone at the office changing the price instead)
  const audits = await db
    .collection("adminauditlogs")
    .find({ at: { $gte: since }, "changes.price": { $exists: true } }, { projection: { entity_type: 1, entity_id: 1, admin_role: 1, at: 1 } })
    .toArray();
  const hBy = {};
  for (const a of audits) {
    const k = `${a.entity_type} by ${a.admin_role}`;
    hBy[k] = (hBy[k] || 0) + 1;
  }
  console.log(`\nH. price changes made from the admin side in the window: ${audits.length}`);
  for (const [k, n] of Object.entries(hBy)) console.log(`  ${pad(n, 4)}  ${k}`);
  const jobAudits = audits.filter((a) => a.entity_type === "job");
  if (jobAudits.length) {
    const aj = await jobs.find({ _id: { $in: jobAudits.map((a) => a.entity_id) } }, { projection: { assignedTechnician: 1, job_status: 1, completed_at: 1 } }).toArray();
    const byId = new Map(aj.map((j) => [String(j._id), j]));
    const hT = {};
    for (const a of jobAudits) {
      const j = byId.get(String(a.entity_id));
      if (!j) continue;
      const when = j.completed_at && new Date(a.at) > new Date(j.completed_at) ? "after completion" : "before completion";
      const k = `${j.assignedTechnician ? T(j.assignedTechnician) : "none"} ${when}`;
      hT[k] = (hT[k] || 0) + 1;
    }
    for (const [k, n] of Object.entries(hT).sort()) console.log(`    ${k}: ${n}`);
  }

  // I. technicians: approved + active, and who has no job activity at all in the window
  const techs = await db.collection("technicians").find({ applicationStatus: "Approved", isActive: { $ne: false } }, { projection: { _id: 1 } }).toArray();
  const quiet = techs.filter((t) => !label.has(String(t._id))).length;
  console.log(`\nI. approved active technicians: ${techs.length}; with no job activity in the window: ${quiet}`);

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("check failed:", err.message);
  try {
    await mongoose.disconnect();
  } catch (_) {}
  process.exit(1);
});
