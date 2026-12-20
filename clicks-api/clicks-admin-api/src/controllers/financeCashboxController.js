/**
 * Cash box: where the cash collected from technicians is now.
 *
 *   in hand = collected on closed settlements − deposited to the bank + adjustments
 *
 * This is the running tally the accountant kept at the side of the settlement
 * spreadsheet. Cash comes in when a settlement is closed; it goes out when a
 * deposit is recorded here.
 */
const {
  TechnicianSettlement,
  Technician,
  FinanceCashMovement,
  FinanceUser,
} = require("../../../clicks-shared/models");
const { str, num, objectId } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const LIST_LIMIT = 300;

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function isCalendarDay(value) {
  if (!ISO_DATE_RE.test(value)) return false;
  const at = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

function qatarDay(value) {
  const ms = (value instanceof Date ? value : new Date(value)).getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + QATAR_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** Totals for the whole cash box, or for the days in [from, to] when given. */
async function cashTotals({ from, to } = {}) {
  const settlementMatch = { status: "closed", collected_amount: { $ne: null } };
  const movementMatch = { is_void: false };
  if (from && to) {
    settlementMatch.closed_at = {
      $gte: new Date(`${from}T00:00:00.000+03:00`),
      $lte: new Date(`${to}T23:59:59.999+03:00`),
    };
    movementMatch.date = { $gte: from, $lte: to };
  }
  const [received, movements] = await Promise.all([
    TechnicianSettlement.aggregate([
      { $match: settlementMatch },
      { $group: { _id: null, total: { $sum: "$collected_amount" }, count: { $sum: 1 } } },
    ]),
    FinanceCashMovement.aggregate([
      { $match: movementMatch },
      { $group: { _id: "$type", total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
  ]);
  const byType = Object.fromEntries(movements.map((row) => [row._id, row]));
  const receivedTotal = roundMoney(received[0]?.total);
  const deposited = roundMoney(byType.deposit?.total);
  const adjustments = roundMoney(byType.adjustment?.total);
  return {
    received: receivedTotal,
    settlements: received[0]?.count || 0,
    deposited,
    deposits: byType.deposit?.count || 0,
    adjustments,
    in_hand: roundMoney(receivedTotal - deposited + adjustments),
  };
}

async function getCashbox(req, res) {
  try {
    const [totals, closed, manual] = await Promise.all([
      cashTotals(),
      TechnicianSettlement.find({ status: "closed", collected_amount: { $ne: null } })
        .select("technician_id number collected_amount closed_at period_from period_to")
        .sort({ closed_at: -1 })
        .limit(LIST_LIMIT)
        .lean(),
      FinanceCashMovement.find({})
        .sort({ date: -1, createdAt: -1 })
        .limit(LIST_LIMIT)
        .lean(),
    ]);

    const techIds = [...new Set(closed.map((row) => String(row.technician_id)))];
    const userIds = [
      ...new Set(
        manual.flatMap((row) => [row.created_by, row.voided_by]).filter(Boolean).map(String)
      ),
    ];
    const [techs, users] = await Promise.all([
      techIds.length
        ? Technician.find({ _id: { $in: techIds } }).select("firstName lastName").lean()
        : [],
      // A finance login's name, whichever countries it works in now.
      userIds.length
        ? require("../../../clicks-shared/utils/countryContext").runUnscoped(() =>
            FinanceUser.find({ _id: { $in: userIds } }).select("name").lean()
          )
        : [],
    ]);
    const techName = new Map(
      techs.map((tech) => [String(tech._id), `${tech.firstName || ""} ${tech.lastName || ""}`.trim()])
    );
    const userName = new Map(users.map((user) => [String(user._id), user.name || ""]));

    const movements = [
      ...closed.map((row) => ({
        _id: `settlement-${row._id}`,
        kind: "received",
        date: qatarDay(row.closed_at),
        at: row.closed_at,
        // Positive: cash came in. A settlement that paid the technician is negative.
        amount: roundMoney(row.collected_amount),
        label: `${techName.get(String(row.technician_id)) || "Technician"} · settlement #${row.number}`,
        settlement_id: row._id,
        reference: "",
        note: "",
        by: "",
        is_void: false,
      })),
      ...manual.map((row) => ({
        _id: row._id,
        kind: row.type,
        date: row.date,
        at: row.createdAt,
        // Signed the way it moves the cash in hand.
        amount: roundMoney(row.type === "deposit" ? -row.amount : row.amount),
        label: row.type === "deposit" ? "Deposited to the bank" : "Adjustment",
        settlement_id: null,
        reference: row.reference || "",
        note: row.note || "",
        by: userName.get(String(row.created_by)) || "",
        is_void: row.is_void === true,
        voided_by: row.is_void ? userName.get(String(row.voided_by)) || "" : "",
      })),
    ].sort((a, b) => (a.date === b.date ? new Date(b.at) - new Date(a.at) : a.date < b.date ? 1 : -1));

    res.json({ totals, movements: movements.slice(0, LIST_LIMIT) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the cash box", error: err.message });
  }
}

async function createMovement(req, res) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const type = str(body.type).trim();
    if (type !== "deposit" && type !== "adjustment") {
      return res.status(400).json({ message: "Choose deposit or adjustment" });
    }
    const amount = num(body.amount);
    if (amount === null || amount === 0) {
      return res.status(400).json({ message: "Enter an amount" });
    }
    if (type === "deposit" && amount < 0) {
      return res.status(400).json({ message: "A deposit is a positive amount" });
    }
    const date = str(body.date).trim();
    if (!isCalendarDay(date)) return res.status(400).json({ message: "Choose the date" });
    if (date > qatarDay(new Date())) {
      return res.status(400).json({ message: "The date cannot be in the future" });
    }
    const note = str(body.note, { maxLength: 500 }).trim();
    if (type === "adjustment" && !note) {
      return res.status(400).json({ message: "Say what the adjustment is for" });
    }

    const created = await FinanceCashMovement.create({
      type,
      amount: roundMoney(amount),
      date,
      reference: str(body.reference, { maxLength: 120 }).trim(),
      note,
      created_by: req.financeUser._id,
    });
    res.status(201).json({ movement: created.toObject(), totals: await cashTotals() });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to record the cash movement", error: err.message });
  }
}

/** Entries are struck out, never deleted, so the trail stays complete. */
async function voidMovement(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Entry not found" });
    const updated = await FinanceCashMovement.findOneAndUpdate(
      { _id: id, is_void: false },
      { $set: { is_void: true, voided_by: req.financeUser._id, voided_at: new Date() } },
      { new: true }
    ).lean();
    if (!updated) return res.status(404).json({ message: "Entry not found" });
    res.json({ movement: updated, totals: await cashTotals() });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to remove the entry", error: err.message });
  }
}

module.exports = { getCashbox, createMovement, voidMovement, cashTotals };
