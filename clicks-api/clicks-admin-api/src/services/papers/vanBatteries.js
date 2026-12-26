/**
 * The batteries in each technician's van: added from a van receipt or the
 * first count, taken when a job used one, counted by finance, and what
 * happens when one is missing.
 */
const {
  VanBatteryLot,
  VanBatteryCount,
  VanBatteryMissing,
} = require("../../../../clicks-shared/models");
const { roundMoney } = require("../../../../clicks-shared/utils/technicianSettlement");
const { refuse, text, dayOf } = require("../../../../clicks-shared/services/jobPapers");

const MAX_QUANTITY = 200;

/** "70 ah" → "70Ah": one spelling per size, or the same battery is two rows. */
function cleanSize(raw) {
  const value = text(raw, 40).replace(/\s+/g, " ");
  const ah = value.match(/^(\d{2,3})\s*(ah|a\.h\.?|amp|أمبير)?$/i);
  return ah ? `${Number(ah[1])}Ah` : value;
}

function parseLine(raw) {
  const size = cleanSize(raw?.size);
  const quantity = Number(raw?.quantity);
  const unitCost = Number(raw?.unit_cost);
  if (!size) throw refuse(400, "BAD_SIZE", "Say which battery it is, for example 70Ah.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw refuse(400, "BAD_QUANTITY", "Enter how many batteries, a whole number.");
  }
  if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 100000) {
    throw refuse(400, "BAD_PRICE", "Enter the price of one battery.");
  }
  return { size, quantity, unit_cost: roundMoney(unitCost) };
}

async function addLots({ technicianId, lines, receipt = null, note = "", by }) {
  const made = [];
  for (const line of lines) {
    const doc = {
      technician_id: technicianId,
      size: line.size,
      quantity: line.quantity,
      left: line.quantity,
      unit_cost: line.unit_cost,
      van_receipt_id: receipt?._id || null,
      shop: receipt?.shop || "",
      receipt_no: receipt?.receipt_no || "",
      bought_on: receipt?.date || dayOf(),
      note,
      added_by: by,
    };
    try {
      made.push((await VanBatteryLot.create(doc)).toObject());
    } catch (err) {
      // The same line of the same receipt, sent twice.
      if (err?.code !== 11000) throw err;
    }
  }
  return made;
}

/** Takes one battery out of a lot for a job. Refuses when none is left. */
async function takeOne({ lotId, technicianId, job, reference, by }) {
  const lot = await VanBatteryLot.findOneAndUpdate(
    { _id: lotId, technician_id: technicianId, left: { $gt: 0 }, "uses.job_id": { $ne: job._id } },
    { $inc: { left: -1 }, $push: { uses: { job_id: job._id, job_reference: reference, at: new Date(), by } } },
    { new: true, lean: true }
  );
  if (!lot) throw refuse(409, "NONE_LEFT", "None of that battery is left in the van. Choose another one, or add it first.");
  return lot;
}

/** Undoes takeOne, when the rest of the answer could not be saved. */
async function putBack({ lotId, jobId }) {
  await VanBatteryLot.updateOne(
    { _id: lotId, "uses.job_id": jobId },
    { $inc: { left: 1 }, $pull: { uses: { job_id: jobId } } }
  );
}

/** Each technician's sizes: bought, used, missing, what should be there, the last count. */
async function stock({ technicianId = null } = {}) {
  const filter = technicianId ? { technician_id: technicianId } : {};
  const [lots, counts, missing] = await Promise.all([
    VanBatteryLot.find(filter).sort({ createdAt: 1 }).lean(),
    VanBatteryCount.aggregate([
      { $match: filter },
      { $sort: { createdAt: -1 } },
      { $group: { _id: { t: "$technician_id", s: "$size" }, last: { $first: "$$ROOT" } } },
    ]),
    VanBatteryMissing.find({ ...filter, status: { $in: ["open", "charged"] } }).sort({ createdAt: 1 }).lean(),
  ]);
  const rows = new Map();
  for (const lot of lots) {
    const key = `${lot.technician_id}|${lot.size}`;
    if (!rows.has(key)) {
      rows.set(key, {
        technician_id: String(lot.technician_id),
        size: lot.size,
        bought: 0,
        used: 0,
        expected: 0,
        value: 0,
        lots: [],
        last_count: null,
        missing: [],
      });
    }
    const row = rows.get(key);
    row.bought += lot.quantity;
    row.used += lot.uses.length;
    row.expected += lot.left;
    row.value = roundMoney(row.value + lot.left * lot.unit_cost);
    row.lots.push({
      id: String(lot._id),
      left: lot.left,
      quantity: lot.quantity,
      unit_cost: lot.unit_cost,
      receipt_no: lot.receipt_no,
      shop: lot.shop,
      bought_on: lot.bought_on,
      uses: lot.uses.map((u) => ({ job_id: String(u.job_id), job_reference: u.job_reference, at: u.at })),
    });
  }
  for (const { _id, last } of counts) {
    const row = rows.get(`${_id.t}|${_id.s}`);
    if (row) row.last_count = { counted: last.counted, expected: last.expected, by: last.by, at: last.createdAt };
  }
  for (const m of missing) {
    const row = rows.get(`${m.technician_id}|${m.size}`);
    if (row) row.missing.push(missingView(m));
  }
  return [...rows.values()];
}

const missingView = (m) => ({
  id: String(m._id),
  technician_id: String(m.technician_id),
  size: m.size,
  quantity: m.quantity,
  value: m.value,
  status: m.status,
  reason: m.reason,
  receipt_no: m.lots?.[0]?.receipt_no || "",
  decided_by: m.decided_by,
  created_at: m.createdAt,
});

/**
 * Finance counted one size in one van. Fewer than expected: the difference
 * leaves the stock and waits for finance's answer. More than expected:
 * batteries reported missing before are found first; anything above that has
 * to be added with its price.
 */
async function count({ technicianId, size: rawSize, counted, by }) {
  const size = cleanSize(rawSize);
  if (!Number.isInteger(counted) || counted < 0 || counted > 1000) {
    throw refuse(400, "BAD_COUNT", "Enter how many batteries you counted.");
  }
  const lots = await VanBatteryLot.find({ technician_id: technicianId, size }).sort({ createdAt: 1 }).lean();
  if (!lots.length) throw refuse(404, "NOT_FOUND", "This technician has no battery of that size.");
  const expected = lots.reduce((sum, lot) => sum + lot.left, 0);
  let missing = null;
  if (counted < expected) {
    // The newest batteries are the ones still on the shelf: take the oldest away.
    let short = expected - counted;
    const taken = [];
    for (const lot of lots) {
      if (!short) break;
      const n = Math.min(short, lot.left);
      if (!n) continue;
      const done = await VanBatteryLot.updateOne({ _id: lot._id, left: { $gte: n } }, { $inc: { left: -n } });
      if (!done.modifiedCount) continue;
      taken.push({ lot_id: lot._id, quantity: n, unit_cost: lot.unit_cost, receipt_no: lot.receipt_no });
      short -= n;
    }
    const quantity = taken.reduce((sum, t) => sum + t.quantity, 0);
    if (quantity) {
      missing = (
        await VanBatteryMissing.create({
          technician_id: technicianId,
          size,
          quantity,
          lots: taken,
          value: roundMoney(taken.reduce((sum, t) => sum + t.quantity * t.unit_cost, 0)),
          found_by: by,
        })
      ).toObject();
    }
  } else if (counted > expected) {
    let extra = counted - expected;
    const open = await VanBatteryMissing.find({ technician_id: technicianId, size, status: { $in: ["open", "charged"] } })
      .sort({ createdAt: -1 })
      .lean();
    const returnable = open.filter((m) => m.quantity <= extra);
    const plan = [];
    for (const m of returnable) {
      if (m.quantity <= extra) {
        plan.push(m);
        extra -= m.quantity;
      }
    }
    if (extra > 0) {
      throw refuse(
        409,
        "MORE_THAN_EXPECTED",
        `There should be ${expected}. Add the extra ${extra === 1 ? "battery" : "batteries"} with the price first.`
      );
    }
    for (const m of plan) await resolveMissing({ id: String(m._id), action: "found", reason: "Counted again", by });
  }
  await VanBatteryCount.create({ technician_id: technicianId, size, expected, counted, by });
  return { expected, counted, missing: missing ? missingView(missing) : null };
}

/** charge: off the next money request. found: back in the van. not_charge: with the reason. */
async function resolveMissing({ id, action, reason = "", by }) {
  const status = { charge: "charged", found: "found", not_charge: "not_charged" }[action];
  if (!status) throw refuse(400, "BAD_ACTION", "Choose what to do about it.");
  const why = text(reason, 300);
  if (action === "not_charge" && !why) throw refuse(400, "REASON_NEEDED", "Write why the technician does not pay for it.");
  const row = await VanBatteryMissing.findOneAndUpdate(
    { _id: id, status: { $in: ["open", "charged"] } },
    { $set: { status, reason: why, decided_by: by, decided_at: new Date() } },
    { new: true, lean: true }
  );
  if (!row) throw refuse(409, "DONE", "This one is already answered.");
  if (status === "found") {
    for (const lot of row.lots) await VanBatteryLot.updateOne({ _id: lot.lot_id }, { $inc: { left: lot.quantity } });
  }
  return row;
}

/** What finance decided to take off this technician's next money request. */
async function chargesFor(technicianIds) {
  const rows = await VanBatteryMissing.find({ technician_id: { $in: technicianIds }, status: "charged" })
    .sort({ createdAt: 1 })
    .lean();
  const map = new Map();
  for (const row of rows) {
    const key = String(row.technician_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(missingView(row));
  }
  return map;
}

/**
 * Claims charges for a money request about to be marked sent: each can come
 * off one request only. Returns { amount, note, ids }.
 */
async function claimCharges({ technicianId, ids, requestId }) {
  const claimed = [];
  for (const id of ids) {
    const row = await VanBatteryMissing.findOneAndUpdate(
      { _id: id, technician_id: technicianId, status: "charged" },
      { $set: { status: "deducted", money_request_id: requestId, deducted_at: new Date() } },
      { new: true, lean: true }
    );
    if (!row) {
      await releaseCharges(claimed.map((c) => c._id));
      throw refuse(409, "CHARGE_CHANGED", "A missing battery on this request was just changed. Reload and try again.");
    }
    claimed.push(row);
  }
  return {
    ids: claimed.map((c) => c._id),
    amount: roundMoney(claimed.reduce((sum, c) => sum + c.value, 0)),
    note: claimed.map((c) => `Missing battery ${c.size}${c.quantity > 1 ? ` × ${c.quantity}` : ""}`).join(", "),
  };
}

async function releaseCharges(ids) {
  if (!ids.length) return;
  await VanBatteryMissing.updateMany(
    { _id: { $in: ids }, status: "deducted" },
    { $set: { status: "charged", money_request_id: null, deducted_at: null } }
  );
}

module.exports = {
  cleanSize,
  parseLine,
  addLots,
  takeOne,
  putBack,
  stock,
  count,
  resolveMissing,
  chargesFor,
  claimCharges,
  releaseCharges,
};
