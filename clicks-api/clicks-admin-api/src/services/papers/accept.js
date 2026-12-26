/**
 * Finance's answers about one job's papers: accepted after a check, handed in
 * at the office, accepted without a paper, or sent back.
 */
const { Job, JobPapers, MoneyRequest, PaperPhoto, Technician } = require("../../../../clicks-shared/models");
const papers = require("../../../../clicks-shared/services/jobPapers");
const { roundMoney } = require("../../../../clicks-shared/utils/technicianSettlement");
const money = require("./money");
const batteries = require("./vanBatteries");

const { refuse, text, isDay, isObjectId, parseAmount } = papers;
const { RECEIPT_KINDS, PAID_WITH, SEND_BACK_REASONS, WITHOUT_REASONS, PAPER_KEYS } = JobPapers;

/** The job with everything an answer needs. Refuses one that needs no papers. */
async function loadJob(id) {
  if (!isObjectId(String(id || ""))) throw refuse(404, "NOT_FOUND", "Job not found.");
  const [job, setting] = await Promise.all([Job.findById(id).select(papers.JOB_FIELDS).lean(), papers.getSetting()]);
  if (!job) throw refuse(404, "NOT_FOUND", "Job not found.");
  if (!setting.enabled) throw refuse(409, "OFF", "Job submissions are switched off in this country.");
  const repairs = (await papers.repairsByJobFor([job])).get(String(job._id)) || [];
  const view = papers.jobView(job, repairs);
  if (!papers.needsPapers(job, setting, view.total)) throw refuse(409, "NOT_NEEDED", "This job does not need papers.");
  const doc = await JobPapers.findOne({ job_id: job._id }).lean();
  return { job, repairs, view, doc, setting };
}

/** One receipt as finance confirmed it: what the technician sent, with finance's corrections. */
function decideReceipt(raw, sent, repairs) {
  const src = raw && typeof raw === "object" ? raw : {};
  const base = sent || {
    client_id: text(src.client_id, 64) || `office-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    photo_id: null,
    photo_client_id: "",
    no_receipt: src.no_receipt === true,
    total_source: "typed",
  };
  const kind = src.kind === undefined ? base.kind : src.kind;
  if (!RECEIPT_KINDS.includes(kind)) throw refuse(400, "BAD_KIND", "Choose what was bought.");
  const total = src.total === undefined ? base.total : parseAmount(src.total);
  if (total === null || total === undefined) throw refuse(400, "BAD_TOTAL", "Enter the total of every receipt.");
  const paidWith = src.paid_with === undefined ? base.paid_with || "customer_cash" : src.paid_with;
  if (!PAID_WITH.includes(paidWith)) throw refuse(400, "BAD_MONEY", "Say whose money was used.");
  if (src.date !== undefined && src.date !== "" && !isDay(src.date)) throw refuse(400, "BAD_DATE", "The date on the receipt is not a real day.");
  const receipt = {
    ...base,
    kind,
    total: roundMoney(total),
    paid_with: paidWith,
    shop: src.shop === undefined ? base.shop || "" : text(src.shop, 120),
    receipt_no: src.receipt_no === undefined ? base.receipt_no || "" : text(src.receipt_no, 60),
    date: src.date === undefined ? base.date || "" : src.date,
    sent_back: null,
  };
  const target = src.cost_on === undefined ? money.suggestCostTarget(receipt, repairs) : text(src.cost_on, 40);
  const known =
    target === "extra" || target === "none" || (target.startsWith("repair:") && repairs.some((r) => `repair:${r._id}` === target));
  if (!known) throw refuse(400, "BAD_COST", "Choose where the cost goes.");
  return {
    receipt,
    target,
    moneyRequestId: isObjectId(String(src.money_request_id || "")) ? String(src.money_request_id) : null,
    sameNote: text(src.same_receipt_note, 300),
    sharedWith: isObjectId(String(src.shared_with_job || "")) ? String(src.shared_with_job) : null,
  };
}

/** Scans finance added at the office: { job_card: photoId, invoice: photoId, ... }. */
async function officeScans(photos, job) {
  const set = {};
  for (const key of PAPER_KEYS) {
    const id = String(photos?.[key] || "");
    if (!id) continue;
    const photo = isObjectId(id) ? await PaperPhoto.findOne({ _id: id, job_id: job._id }).select("client_id").lean() : null;
    if (!photo) throw refuse(400, "BAD_PHOTO", "That scan is not here any more. Add it again.");
    set[`papers.${key}`] = { photo_id: photo._id, client_id: photo.client_id, missing: false, read_number: "", sent_at: new Date(), sent_back: null };
  }
  return set;
}

/**
 * Accepts a job's papers. `how`: "checked" (sent in the app), "office"
 * (handed in at the office) or "without" (a paper is lost).
 *
 *   receipts      [{ client_id, kind, total, paid_with, shop, receipt_no, date,
 *                 cost_on, money_request_id, same_receipt_note,
 *                 shared_with_job }]; a receipt
 *                 the technician sent and finance does not mention is taken as sent
 *   van_lot_id    the battery taken from the van
 *   tip, old_battery, originals_received
 */
async function accept({ jobId, how, input, by }) {
  const body = input && typeof input === "object" ? input : {};
  const { job, repairs, view, doc } = await loadJob(jobId);
  if (doc?.status === "accepted") throw refuse(409, "DONE", "These papers are already accepted.");
  if (how === "checked" && doc?.status !== "submitted") {
    throw refuse(409, "NOT_SUBMITTED", "The technician has not sent all the papers of this job yet.");
  }
  if (body.revision !== undefined && doc && Number(body.revision) !== doc.revision) {
    throw refuse(409, "CHANGED", "The technician just changed something on this job. Reload it to see the latest.");
  }

  const now = new Date();
  const accepted = { how, by, at: now };
  if (how === "office") {
    const handedIn = [...new Set((Array.isArray(body.handed_in) ? body.handed_in : []).filter((k) => [...PAPER_KEYS, "receipts"].includes(k)))];
    for (const key of ["job_card", "invoice"]) {
      if (!handedIn.includes(key)) {
        throw refuse(400, "PAPER_NEEDED", "Tick the job card and the invoice. If one is lost, use Accept without papers.");
      }
    }
    if (view.needs_card_slip && !handedIn.includes("card_slip")) {
      throw refuse(400, "PAPER_NEEDED", "This job was paid by card: tick the card slip too, or use Accept without papers.");
    }
    const receivedOn = body.received_on || papers.dayOf();
    if (!isDay(receivedOn) || receivedOn > papers.dayOf()) throw refuse(400, "BAD_DATE", "Enter the day you received them, today or before.");
    const cardTotal = body.card_total === undefined || body.card_total === "" || body.card_total === null ? null : Number(body.card_total);
    if (cardTotal !== null && (!Number.isFinite(cardTotal) || cardTotal < 0)) throw refuse(400, "BAD_TOTAL", "The total on the job card is not a number.");
    Object.assign(accepted, { handed_in: handedIn, card_number: text(body.card_number, 40), card_total: cardTotal, received_on: receivedOn });
  } else if (how === "without") {
    const missing = [...new Set((Array.isArray(body.missing) ? body.missing : []).filter((k) => [...PAPER_KEYS, "receipts"].includes(k)))];
    if (!missing.length) throw refuse(400, "MISSING_WHAT", "Say which paper is missing.");
    if (!WITHOUT_REASONS.includes(body.reason)) throw refuse(400, "REASON_NEEDED", "Say why it is missing.");
    const note = text(body.note, 600);
    if (note.length < 3) throw refuse(400, "NOTE_NEEDED", "Write a short note.");
    Object.assign(accepted, { missing, reason: body.reason, note });
  }

  // The receipts: the technician's, with finance's corrections, and any
  // finance typed in from the papers in hand.
  const sentById = new Map((doc?.receipts || []).map((r) => [r.client_id, r]));
  const given = Array.isArray(body.receipts) ? body.receipts : [];
  const decisions = given.map((raw) => decideReceipt(raw, sentById.get(text(raw?.client_id, 64)) || null, repairs));
  const mentioned = new Set(decisions.map((d) => d.receipt.client_id));
  for (const sent of doc?.receipts || []) if (!mentioned.has(sent.client_id)) decisions.push(decideReceipt({}, sent, repairs));

  for (const decision of decisions) {
    if (decision.sameNote || decision.sharedWith) continue;
    const same = (
      await papers.findSameReceipts({
        receipt: decision.receipt,
        technicianId: job.assignedTechnician,
        excludeId: decision.receipt._id || null,
      })
    ).filter((row) => row.reason !== "same_day_and_shop" && row.job_id !== String(job._id));
    if (same.length) {
      throw refuse(409, "SAME_RECEIPT", "This receipt looks like one that is already here.", {
        client_id: decision.receipt.client_id,
        same,
      });
    }
  }
  // One receipt for two jobs: its money is counted on the first one already,
  // so here it only takes its share of the cost from there.
  const shares = [];
  for (const decision of decisions) {
    if (!decision.sharedWith) continue;
    const found = (
      await papers.findSameReceipts({
        receipt: { ...decision.receipt, total: sentById.get(decision.receipt.client_id)?.total ?? decision.receipt.total },
        technicianId: job.assignedTechnician,
        excludeId: decision.receipt._id || null,
      })
    ).find((row) => row.job_id === decision.sharedWith && row.counted);
    if (!found) throw refuse(400, "BAD_SHARE", "The other job has not counted this receipt. Count the whole receipt on one of them first.");
    if (decision.receipt.total >= found.receipt.total) {
      throw refuse(400, "BAD_SHARE", `Enter this job's part, less than ${found.receipt.total.toFixed(2)}.`);
    }
    if (!decision.sameNote) decision.sameNote = `One receipt for this job and job ${found.job_reference}`;
    shares.push({ jobId: found.job_id, clientId: found.receipt.client_id, reference: found.job_reference, amount: decision.receipt.total });
  }
  for (const decision of decisions) {
    if (!decision.moneyRequestId) continue;
    const ok = await MoneyRequest.exists({ _id: decision.moneyRequestId, technician_id: job.assignedTechnician, status: "sent" });
    if (!ok) throw refuse(400, "BAD_REQUEST", "Choose a money request that was sent to this technician.");
  }

  const tip = body.tip === undefined || body.tip === "" || body.tip === null ? 0 : Number(body.tip);
  if (!Number.isFinite(tip) || tip < 0 || tip > 100000) throw refuse(400, "BAD_TIP", "The tip is not a number.");
  const oldBattery = ["returned", "not_returned"].includes(body.old_battery) ? body.old_battery : "";

  // From the van: one battery leaves the stock before anything is saved, so
  // the last one cannot be used on two jobs.
  const fromVan = view.question === "battery" && !decisions.some((d) => d.receipt.kind === "battery");
  const lotId = isObjectId(String(body.van_lot_id || "")) ? String(body.van_lot_id) : null;
  if (how === "checked" && doc.battery_from === "van" && !lotId && body.van_lot_skip !== true) {
    throw refuse(400, "BATTERY_NEEDED", "Choose which battery came from the van.");
  }
  let lot = null;
  if (lotId && fromVan) {
    lot = await batteries.takeOne({ lotId, technicianId: job.assignedTechnician, job, reference: view.reference, by });
  }

  const originals = how === "office" ? true : body.originals_received === true;
  const receipts = decisions.map((d) => ({
    ...d.receipt,
    counted: {
      total: d.receipt.total,
      by,
      at: now,
      cost_on: d.target,
      money_request_id: d.moneyRequestId,
      same_receipt_note: d.sameNote,
      shared_with_job: d.sharedWith,
    },
  }));
  const scans = how === "office" ? await officeScans(body.photos, job) : {};
  const set = {
    status: "accepted",
    accepted,
    ...scans,
    receipts,
    tip: roundMoney(tip),
    old_battery: oldBattery,
    van_lot_id: lot?._id || null,
    ...(lot ? { battery_from: "van" } : {}),
    ...(originals && !doc?.originals_received
      ? { originals_received: true, originals_received_at: now, originals_received_by: by }
      : {}),
  };
  const history = {
    at: now,
    action: { checked: "accepted", office: "handed_in_office", without: "accepted_without" }[how],
    by,
    note: how === "without" ? `${accepted.missing.join(", ")}: ${accepted.reason}. ${accepted.note}` : "",
  };

  let saved = null;
  try {
    if (doc) {
      saved = await JobPapers.findOneAndUpdate(
        { _id: doc._id, revision: doc.revision, status: { $ne: "accepted" } },
        { $set: set, $push: { history }, $inc: { revision: 1 } },
        { new: true, lean: true, runValidators: true }
      );
    } else {
      saved = (
        await JobPapers.create({
          job_id: job._id,
          technician_id: job.assignedTechnician,
          ...(job.countryCode ? { countryCode: job.countryCode } : {}),
          ...set,
          history: [history],
        })
      ).toObject();
    }
  } catch (err) {
    if (lot) await batteries.putBack({ lotId: lot._id, jobId: job._id });
    if (err?.code !== 11000) throw err;
  }
  if (!saved) {
    if (lot) await batteries.putBack({ lotId: lot._id, jobId: job._id });
    throw refuse(409, "CHANGED", "This job was just changed. Reload it and try again.");
  }
  await Job.updateOne({ _id: job._id }, { $set: { papers_status: "accepted" } });

  // The answer stands from here on. Each step below reports what it could
  // not do, so finance can put it right by hand.
  const warnings = [];
  let settlement = null;
  for (const receipt of saved.receipts) {
    if (receipt.counted?.shared_with_job) continue;
    const booked = await money.bookReceipt({
      source: "job",
      receiptId: receipt._id,
      technicianId: job.assignedTechnician,
      jobId: job._id,
      jobReference: view.reference,
      receipt,
      date: papers.dayOf(job.completed_at),
    });
    if (booked?.settlement) settlement = booked.settlement;
  }
  const costs = saved.receipts.map((receipt) => ({
    target: receipt.counted.cost_on,
    amount: receipt.total,
    label: `${money.KIND_LABELS[receipt.kind]}${receipt.receipt_no ? ` (receipt ${receipt.receipt_no})` : ""}${receipt.shop ? `: ${receipt.shop}` : ""}`,
    receipt_ref: receipt.receipt_no,
  }));
  if (lot) {
    costs.push({
      target: money.suggestCostTarget({ kind: "battery", total: lot.unit_cost }, repairs),
      amount: lot.unit_cost,
      label: `Battery from the van, ${lot.size}${lot.receipt_no ? ` (receipt ${lot.receipt_no})` : ""}`,
      receipt_ref: lot.receipt_no,
    });
  }
  try {
    const applied = await money.applyJobCosts(job._id, costs);
    if (applied.note) warnings.push(applied.note);
  } catch (err) {
    warnings.push(`${err.message}. Add the cost on the job page.`);
  }
  for (const share of shares) {
    const problem = await money.takeShare({ ...share, technicianId: job.assignedTechnician, by, toReference: view.reference });
    if (problem) warnings.push(problem);
  }
  const batteryCost = roundMoney(
    (lot?.unit_cost || 0) + saved.receipts.filter((r) => r.kind === "battery").reduce((sum, r) => sum + r.total, 0)
  );
  await JobPapers.updateOne({ _id: saved._id }, { $set: { battery_cost: batteryCost } });
  const line = await money.updateJobLine({
    technicianId: job.assignedTechnician,
    jobId: job._id,
    tip: saved.tip,
    batteryCost,
  });
  return { doc: saved, view: { ...view, state: "accepted" }, settlement: settlement || line, warnings };
}

/** Sends papers or receipts back to the technician, each with its reason. */
async function sendBack({ jobId, input, by }) {
  const { job, view, doc } = await loadJob(jobId);
  if (doc?.status !== "submitted") throw refuse(409, "NOT_SUBMITTED", "Only papers that are waiting for a check can be sent back.");
  const now = new Date();
  const parse = (raw) => {
    if (!SEND_BACK_REASONS.includes(raw?.reason)) throw refuse(400, "REASON_NEEDED", "Say why it goes back.");
    return { reason: raw.reason, note: text(raw.note, 300), by, at: now };
  };
  const set = {};
  const what = [];
  for (const raw of Array.isArray(input?.papers) ? input.papers : []) {
    if (!PAPER_KEYS.includes(raw?.key) || !doc.papers?.[raw.key]) throw refuse(400, "BAD_PAPER", "Choose a paper that was sent.");
    set[`papers.${raw.key}.sent_back`] = parse(raw);
    what.push({ what: raw.key, reason: raw.reason });
  }
  const receipts = doc.receipts.map((r) => ({ ...r }));
  for (const raw of Array.isArray(input?.receipts) ? input.receipts : []) {
    const receipt = receipts.find((r) => r.client_id === raw?.client_id);
    if (!receipt) throw refuse(400, "BAD_PAPER", "Choose a receipt that was sent.");
    receipt.sent_back = parse(raw);
    what.push({ what: "receipt", reason: raw.reason });
  }
  if (!what.length) throw refuse(400, "NOTHING", "Choose which paper goes back.");
  const saved = await JobPapers.findOneAndUpdate(
    { _id: doc._id, revision: doc.revision, status: "submitted" },
    {
      $set: { ...set, receipts, status: "sent_back" },
      $push: { history: { at: now, action: "sent_back", by, note: what.map((w) => `${w.what}: ${w.reason}`).join(", ") } },
      $inc: { revision: 1 },
    },
    { new: true, lean: true, runValidators: true }
  );
  if (!saved) throw refuse(409, "CHANGED", "This job was just changed. Reload it and try again.");
  await Job.updateOne({ _id: job._id }, { $set: { papers_status: "sent_back" } });
  return { doc: saved, view: { ...view, state: "sent_back" }, technicianId: job.assignedTechnician, what };
}

/**
 * Takes an answer back, for a wrong tap: only while it changed nothing in
 * the books and the job is not audited.
 */
async function reopen({ jobId, by }) {
  const { job, view, doc } = await loadJob(jobId);
  if (doc?.status !== "accepted") throw refuse(409, "NOT_ACCEPTED", "These papers are not accepted yet.");
  if (job.finance_status === "audited") throw refuse(409, "AUDITED", "The job is audited. Reopen the audit first.");
  if (doc.receipts.length || doc.van_lot_id || doc.tip > 0) {
    throw refuse(409, "COUNTED", "Its receipts are already counted. Correct them on the job and in the settlement.");
  }
  const complete = !papers.stillDue(doc, view).length;
  const status = complete ? "submitted" : "open";
  const saved = await JobPapers.findOneAndUpdate(
    { _id: doc._id, revision: doc.revision },
    { $set: { status, accepted: null }, $push: { history: { at: new Date(), action: "reopened", by, note: "" } }, $inc: { revision: 1 } },
    { new: true, lean: true }
  );
  if (!saved) throw refuse(409, "CHANGED", "This job was just changed. Reload it and try again.");
  await Job.updateOne({ _id: job._id }, { $set: { papers_status: status } });
  return { doc: saved, view: { ...view, state: status } };
}

const technicianName = (tech) => `${tech?.firstName || ""} ${tech?.lastName || ""}`.trim() || "Unknown technician";

async function namesOf(ids) {
  const unique = [...new Set(ids.map(String))];
  const rows = unique.length ? await Technician.find({ _id: { $in: unique } }).select("firstName lastName").lean() : [];
  return new Map(rows.map((t) => [String(t._id), technicianName(t)]));
}

module.exports = { loadJob, accept, sendBack, reopen, namesOf, technicianName };
