/**
 * The technician's cash balance (TechnicianEarnings.cash_balance) is the cash
 * they are holding for the company: it grows as cash jobs complete. When the
 * accountant closes a settlement in the finance portal, the cash actually
 * received comes off it; reopening that settlement puts it back.
 *
 * Set FINANCE_SETTLEMENT_BALANCE_LINK=off to switch the link off. With it on,
 * the admin panel's older "settle balance" is closed, so the same cash cannot
 * be taken off twice.
 */
const TechnicianEarnings = require("../models/TechnicianEarnings");

function settlementBalanceLinkEnabled() {
  return String(process.env.FINANCE_SETTLEMENT_BALANCE_LINK || "").toLowerCase() !== "off";
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Take received cash off the balance. The balance never goes below zero: if
 * more was received than the system thought the technician held, only what
 * was there comes off. Returns what was actually taken off, so a reopen can
 * put back exactly that.
 * @returns {Promise<number>}
 */
async function debitCashBalance(technicianId, amount) {
  const value = roundMoney(amount);
  if (!(value > 0)) return 0;
  // One pipeline update: read and write in a single step, so two settlements
  // closed at the same moment cannot both spend the same balance.
  const before = await TechnicianEarnings.findOneAndUpdate(
    { technician_id: technicianId },
    [
      {
        $set: {
          cash_balance: {
            $max: [0, { $subtract: [{ $ifNull: ["$cash_balance", 0] }, value] }],
          },
          updated_at: "$$NOW",
        },
      },
    ],
    { new: false }
  ).lean();
  if (!before) return 0;
  return roundMoney(Math.min(value, Math.max(Number(before.cash_balance) || 0, 0)));
}

/** Put back what an earlier debit took off. */
async function creditCashBalance(technicianId, amount) {
  const value = roundMoney(amount);
  if (!(value > 0)) return 0;
  const updated = await TechnicianEarnings.findOneAndUpdate(
    { technician_id: technicianId },
    { $inc: { cash_balance: value }, $set: { updated_at: new Date() } },
    { new: true }
  ).lean();
  return updated ? value : 0;
}

module.exports = {
  settlementBalanceLinkEnabled,
  debitCashBalance,
  creditCashBalance,
};
