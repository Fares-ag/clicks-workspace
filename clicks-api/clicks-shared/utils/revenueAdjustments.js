/**
 * Money that was priced but did not stay with the company: refunds, and the
 * uncollected part of a job that was waived. Taken off revenue and gross
 * profit wherever they are shown (the finance portal, the technician's
 * Earnings). The audited snapshot itself stays as it was signed off, so a
 * refund made after the audit still counts.
 */
function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function revenueAdjustments(job, grossRevenue) {
  const gross = Math.max(Number(grossRevenue) || 0, 0);
  const refunded = Math.min(Math.max(Number(job?.refunded_amount) || 0, 0), gross);
  const waived =
    job?.payment_method === "waived"
      ? Math.max(gross - refunded - (Number(job?.paid_amount) || 0), 0)
      : 0;
  return {
    refunded: roundMoney(refunded),
    waived: roundMoney(waived),
    total: roundMoney(refunded + waived),
  };
}

module.exports = { revenueAdjustments };
