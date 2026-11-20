import React from "react";
import { useLazyDownloadInspectionFeeReceiptQuery } from "../../store/portalApi";
import { errorText, formatDateTime, formatMoney } from "../Refunds/refundUi.jsx";
import { feeHeadline, feeNote } from "../Money/inspectionFees.js";

/**
 * The SOS inspection fee on the finance job page: how it was settled, and
 * where it is counted, so the auditor neither misses it nor counts it twice.
 */
function JobInspectionFee({ job, fee }) {
  const [downloadReceipt, { isFetching }] = useLazyDownloadInspectionFeeReceiptQuery();
  if (!fee) return null;
  const byCard = fee.how === "card";

  const download = async () => {
    try {
      const blob = await downloadReceipt(job._id).unwrap();
      if (!(blob instanceof Blob)) throw { data: blob };
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const ref = String(job.job_reference || job._id).replace(/[^\w.-]+/g, "-");
      a.href = url;
      a.download = `sanadcom-inspection-fee-receipt-${ref}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(errorText(err, "Failed to download the receipt"));
    }
  };

  return (
    <section className="job-detail-card">
      <h2>Inspection fee</h2>
      <dl className="job-detail-dl">
        <dt>Amount</dt>
        <dd>{formatMoney(fee.amount)}</dd>
        <dt>Settled</dt>
        <dd>{feeHeadline(fee)}</dd>
        {byCard && fee.paid_at ? (
          <>
            <dt>Paid on</dt>
            <dd>{formatDateTime(fee.paid_at)}</dd>
          </>
        ) : null}
        {byCard && Number(fee.refunded_amount) > 0 ? (
          <>
            <dt>Refunded</dt>
            <dd>{formatMoney(fee.refunded_amount)}</dd>
          </>
        ) : null}
        {byCard && fee.reference ? (
          <>
            <dt>SkipCash reference</dt>
            <dd>{fee.reference}</dd>
          </>
        ) : null}
        {byCard && fee.receipt_number ? (
          <>
            <dt>Receipt</dt>
            <dd>{fee.receipt_number}</dd>
          </>
        ) : null}
        {!byCard && fee.reason ? (
          <>
            <dt>Reason</dt>
            <dd>{fee.reason}</dd>
          </>
        ) : null}
      </dl>
      <p className="job-detail-card-note">{feeNote(fee)}</p>
      {byCard ? (
        <div className="job-payments-actions">
          <button
            type="button"
            className="job-detail-secondary-btn"
            onClick={download}
            disabled={isFetching}
          >
            {isFetching ? "Downloading…" : "Download fee receipt"}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export default JobInspectionFee;
