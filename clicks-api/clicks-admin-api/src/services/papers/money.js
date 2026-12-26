/**
 * What a counted receipt does to the books: one line in the technician's
 * settlement (when customers' cash or their own money paid for it), and its
 * cost on the job. The pattern is the money requests' (services/moneyRequests).
 */
const {
  Job,
  JobPapers,
  RepairProcedure,
  PaperMoneyLine,
  TechnicianSettlement,
} = require("../../../../clicks-shared/models");
const { computeSettlementTotals, roundMoney } = require("../../../../clicks-shared/utils/technicianSettlement");
const { BATTERY_RE, FUEL_RE } = require("../../../../clicks-shared/services/jobPapers");

const KIND_LABELS = {
  battery: "Battery",
  tyre: "Tyre",
  car_key: "Car key",
  spare_part: "Spare part",
  garage: "Garage",
  fuel: "Fuel",
  other: "Purchase",
  batteries: "Batteries for the van",
  petrol: "Petrol",
};

/** The settlement line a receipt belongs to, or "" when finance's own money paid. */
function lineTypeFor({ source, kind, paidWith }) {
  if (paidWith === "company") return "";
  if (kind === "battery" || kind === "batteries") return "battery_restock_cash";
  if (source === "van" && kind === "petrol") return "petrol";
  return "work_expense_cash";
}

const entryFor = (line) => ({
  type: line.type,
  amount: line.amount,
  date: line.date || "",
  note: line.note || "",
  paper_line_id: line._id,
});

/** Adds lines to a draft, guarded on its revision. Null when it was closed or kept changing. */
async function appendToDraft(settlementId, lines) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await TechnicianSettlement.findById(settlementId).lean();
    if (!current || current.status !== "draft") return null;
    const already = new Set((current.entries || []).map((e) => String(e.paper_line_id || "")).filter(Boolean));
    const added = lines.filter((line) => !already.has(String(line._id))).map(entryFor);
    if (!added.length) return current;
    const entries = [...(current.entries || []), ...added];
    const updated = await TechnicianSettlement.findOneAndUpdate(
      { _id: current._id, status: "draft", revision: current.revision },
      { $set: { entries, totals: computeSettlementTotals(current.jobs, entries) }, $inc: { revision: 1 } },
      { new: true, lean: true }
    );
    if (updated) return updated;
  }
  return null;
}

/** The technician's open settlements, the one whose period holds `day` first. */
async function draftsFor(technicianId, day) {
  const drafts = await TechnicianSettlement.find({ technician_id: technicianId, status: "draft" })
    .sort({ period_to: -1, number: -1 })
    .select("_id number period_from period_to")
    .lean();
  const holds = (d) => Boolean(day && d.period_from <= day && day <= d.period_to);
  return [...drafts.filter(holds), ...drafts.filter((d) => !holds(d))];
}

/**
 * Books one receipt. Made once per receipt, whatever is retried. Returns
 * { line, settlement } with settlement null while it waits for the next one,
 * or null when the receipt puts nothing in the settlement.
 */
async function bookReceipt({ source, receiptId, technicianId, jobId = null, jobReference = "", receipt, date }) {
  const type = lineTypeFor({ source, kind: receipt.kind, paidWith: receipt.paid_with });
  if (!type || !(receipt.total > 0)) return null;
  const own = receipt.paid_with === "own";
  const note = [
    `${KIND_LABELS[receipt.kind] || "Purchase"}${jobReference ? ` for job ${jobReference}` : ""}`,
    receipt.receipt_no ? `receipt ${receipt.receipt_no}` : receipt.no_receipt ? "no receipt" : "",
    receipt.shop,
    own ? "own money, give back" : "",
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 500);
  let line;
  try {
    line = (
      await PaperMoneyLine.create({
        technician_id: technicianId,
        receipt_id: receiptId,
        source,
        job_id: jobId,
        type,
        amount: roundMoney(receipt.total),
        date: date || "",
        note,
        own_money: own,
      })
    ).toObject();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    line = await PaperMoneyLine.findOne({ receipt_id: receiptId }).lean();
    if (!line || line.settlement_id) return { line, settlement: null };
  }
  for (const draft of await draftsFor(technicianId, line.date)) {
    const updated = await appendToDraft(draft._id, [line]);
    if (!updated) continue;
    await PaperMoneyLine.updateOne({ _id: line._id }, { $set: { settlement_id: updated._id } });
    return { line, settlement: { id: String(updated._id), number: updated.number } };
  }
  return { line, settlement: null };
}

/** A settlement was just created: the lines that waited for one go in. */
async function attachWaitingPaperLines(settlement) {
  const waiting = await PaperMoneyLine.find({ technician_id: settlement.technician_id, settlement_id: null })
    .sort({ createdAt: 1 })
    .lean();
  if (!waiting.length) return settlement;
  const updated = await appendToDraft(settlement._id, waiting);
  if (!updated) return settlement;
  await PaperMoneyLine.updateMany(
    { _id: { $in: waiting.map((line) => line._id) }, settlement_id: null },
    { $set: { settlement_id: updated._id } }
  );
  return updated;
}

/** A draft was deleted: its lines go into the next one. */
async function releasePaperLines(settlementId) {
  await PaperMoneyLine.updateMany({ settlement_id: settlementId }, { $set: { settlement_id: null } });
}

/**
 * The tip and the battery cost found on the papers, on the job's line of an
 * open settlement that already holds the job. A job added later gets them
 * from the candidates list.
 */
async function updateJobLine({ technicianId, jobId, tip = null, batteryCost = null }) {
  if (!(tip > 0) && !(batteryCost > 0)) return null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const draft = await TechnicianSettlement.findOne({ technician_id: technicianId, status: "draft", job_ids: jobId }).lean();
    if (!draft) return null;
    const jobs = draft.jobs.map((line) =>
      String(line.job_id) === String(jobId)
        ? { ...line, ...(tip > 0 ? { tip } : {}), ...(batteryCost > 0 ? { battery_cost: batteryCost } : {}) }
        : line
    );
    const updated = await TechnicianSettlement.findOneAndUpdate(
      { _id: draft._id, status: "draft", revision: draft.revision },
      { $set: { jobs, totals: computeSettlementTotals(jobs, draft.entries) }, $inc: { revision: 1 } },
      { new: true, lean: true }
    );
    if (updated) return { id: String(updated._id), number: updated.number };
  }
  return null;
}

const wordsOf = (repair) => `${repair.name || ""} ${repair.description || ""}`;
const costOf = (repair) => roundMoney((Number(repair.cost) || 0) * (repair.quantity || 1));

/**
 * Where a receipt's cost belongs on the job: "repair:<id>" for the bill line
 * it pays for (its cost is replaced, so nothing is counted twice), else
 * "extra" for a cost of its own.
 */
function suggestCostTarget(receipt, repairs) {
  const byWords = (re) => repairs.find((r) => re.test(wordsOf(r)));
  const line =
    receipt.kind === "battery"
      ? byWords(BATTERY_RE)
      : receipt.kind === "fuel"
        ? byWords(FUEL_RE)
        : receipt.kind === "tyre"
          ? byWords(/tyre|tire|wheel|إطار|اطار|كفر/i)
          : receipt.kind === "car_key"
            ? byWords(/key|مفتاح/i)
            : null;
  const same = repairs.filter((r) => costOf(r) > 0 && costOf(r) === roundMoney(receipt.total));
  const only = repairs.length === 1 ? repairs[0] : null;
  const pick = line || (same.length === 1 ? same[0] : null) || only;
  return pick ? `repair:${pick._id}` : "extra";
}

/**
 * Puts costs on a job. `costs`: [{ target, amount, label, receipt_ref }].
 * Costs for the same bill line are added together, then replace the cost
 * typed there. An audited job is left as it is. Returns { note, applied }.
 */
async function applyJobCosts(jobId, costs) {
  const wanted = costs.filter((c) => c.amount > 0 && c.target !== "none");
  if (!wanted.length) return { applied: 0, note: "" };
  const open = await Job.exists({ _id: jobId, finance_status: { $ne: "audited" } });
  if (!open) return { applied: 0, note: "The job was already audited, so its costs were not changed." };
  const perLine = new Map();
  const extras = [];
  for (const cost of wanted) {
    if (cost.target.startsWith("repair:")) {
      const id = cost.target.slice(7);
      perLine.set(id, roundMoney((perLine.get(id) || 0) + cost.amount));
    } else {
      extras.push({
        label: cost.label.slice(0, 200),
        amount: roundMoney(cost.amount),
        vendor_id: null,
        receipt_ref: String(cost.receipt_ref || "").slice(0, 100),
        discount: 0,
      });
    }
  }
  for (const [id, amount] of perLine) {
    const repair = await RepairProcedure.findOne({ _id: id, job_id: jobId }).select("quantity").lean();
    if (!repair) throw new Error("The bill line for this cost is no longer on the job");
    await RepairProcedure.updateOne({ _id: id }, { $set: { cost: amount / (repair.quantity || 1) } });
  }
  if (extras.length) {
    await Job.updateOne({ _id: jobId, finance_status: { $ne: "audited" } }, { $push: { finance_extra_costs: { $each: extras } } });
  }
  return { applied: wanted.length, note: "" };
}

/**
 * One receipt for two jobs: the first job counted all of it, so the second
 * job's part comes off its cost. The money stays counted once. Returns what
 * finance has to do by hand, or "".
 */
async function takeShare({ jobId, clientId, reference, amount, technicianId, by, toReference }) {
  const doc = await JobPapers.findOneAndUpdate(
    { job_id: jobId, receipts: { $elemMatch: { client_id: clientId, "counted.total": { $gte: amount } } } },
    {
      $inc: { "receipts.$.counted.total": -amount, revision: 1 },
      $push: { history: { at: new Date(), action: "receipt_shared", by, note: `${amount.toFixed(2)} of a receipt is for job ${toReference}` } },
    },
    { new: true, lean: true }
  );
  const receipt = doc?.receipts.find((r) => r.client_id === clientId);
  const byHand = `Lower the cost of job ${reference} by ${amount.toFixed(2)} yourself: it could not be changed here.`;
  if (!receipt) return byHand;
  if (!(await Job.exists({ _id: jobId, finance_status: { $ne: "audited" } }))) {
    return `Job ${reference} is already audited, so its cost was not lowered by ${amount.toFixed(2)}. Audit it again to correct it.`;
  }
  const target = receipt.counted.cost_on || "";
  let changed = null;
  if (target.startsWith("repair:")) {
    const repair = await RepairProcedure.findOne({ _id: target.slice(7), job_id: jobId }).select("quantity cost").lean();
    if (repair && costOf(repair) >= amount) {
      changed = await RepairProcedure.updateOne({ _id: repair._id, cost: repair.cost }, { $inc: { cost: -amount / (repair.quantity || 1) } });
    }
  } else if (target === "extra") {
    changed = await Job.updateOne(
      { _id: jobId, finance_extra_costs: { $elemMatch: { amount: roundMoney(receipt.counted.total + amount), receipt_ref: String(receipt.receipt_no || "").slice(0, 100) } } },
      { $inc: { "finance_extra_costs.$.amount": -amount } }
    );
  }
  if (receipt.kind === "battery") {
    const batteryCost = roundMoney(Math.max(0, (doc.battery_cost || 0) - amount));
    await JobPapers.updateOne({ _id: doc._id }, { $set: { battery_cost: batteryCost } });
    await updateJobLine({ technicianId: doc.technician_id || technicianId, jobId, batteryCost });
  }
  return changed?.modifiedCount || target === "none" ? "" : byHand;
}

module.exports = {
  KIND_LABELS,
  lineTypeFor,
  bookReceipt,
  attachWaitingPaperLines,
  releasePaperLines,
  updateJobLine,
  suggestCostTarget,
  applyJobCosts,
  takeShare,
};
