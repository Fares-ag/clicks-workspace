import React, { useEffect, useState } from "react";
import {
  useLazyDownloadInspectionFeeReceiptQuery,
  useWaiveInspectionFeeMutation,
} from "../store/jobApi";
import { canConfirmWithoutPayment, feeView, hasFeeReceipt } from "../utils/inspectionFee.js";
import { useAdminRole } from "../utils/adminRoles";
import "./ConfirmationModal.css";
import "./InspectionFee.css";

/** The fee's state under a job's status in the list. */
export function InspectionFeeTag({ job }) {
  const view = feeView(job);
  if (!view || view.tone === "muted" || view.tone === "ok") return null;
  return (
    <span className={`fee-tag fee-tag--${view.tone}`} title={view.detail}>
      {view.label}
    </span>
  );
}

/**
 * The SOS inspection fee on the job page: where it stands, and for a job
 * still waiting, the dispatcher's way to confirm it without the payment.
 */
function InspectionFeePanel({ job }) {
  const { isFullAdmin } = useAdminRole();
  const [, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [onBill, setOnBill] = useState(true);
  const [error, setError] = useState("");
  const [waive, { isLoading }] = useWaiveInspectionFeeMutation();
  const [downloadReceipt, { isFetching: downloading }] = useLazyDownloadInspectionFeeReceiptQuery();

  const view = feeView(job);
  const counting = view?.state === "due";

  // The time left to pay counts down while the job is waiting.
  useEffect(() => {
    if (!counting) return undefined;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [counting]);

  if (!view) return null;
  const canConfirm = canConfirmWithoutPayment(job);

  const close = () => {
    setOpen(false);
    setReason("");
    setOnBill(true);
    setError("");
  };

  async function saveReceipt() {
    try {
      const blob = await downloadReceipt(job._id).unwrap();
      if (!(blob instanceof Blob)) throw { data: blob };
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const ref = String(job.job_reference || job._id).replace(/[^\w.-]+/g, "-");
      link.href = url;
      link.download = `sanad-inspection-fee-receipt-${ref}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err?.data?.error || err?.data?.message || "Could not download the fee receipt.");
    }
  }

  async function confirm() {
    const why = reason.trim();
    if (!why) {
      setError("Say why the job is being confirmed without the payment.");
      return;
    }
    setError("");
    try {
      const result = await waive({ id: job._id, reason: why, collect_on_site: isFullAdmin ? onBill : true }).unwrap();
      close();
      // Say what happened: with no technician chosen yet (or the chosen one
      // Offline) the job is confirmed but still needs one assigned.
      if (result?.message) alert(result.message);
    } catch (err) {
      setError(err?.data?.message || "Could not confirm the job. Please try again.");
    }
  }

  return (
    <div className={`fee-panel fee-panel--${view.tone}`}>
      <div className="fee-panel-text">
        <div className="fee-panel-label">{view.label}</div>
        {view.detail && <div className="fee-panel-detail">{view.detail}</div>}
      </div>
      {canConfirm && (
        <button type="button" className="fee-panel-action" onClick={() => setOpen(true)}>
          Confirm without payment
        </button>
      )}
      {hasFeeReceipt(job) && (
        <button
          type="button"
          className="fee-panel-action"
          onClick={saveReceipt}
          disabled={downloading}
        >
          {downloading ? "Downloading…" : "Fee receipt"}
        </button>
      )}

      {open && (
        <div className="confirmation-modal-backdrop" role="presentation">
          <div className="confirmation-modal fee-modal" role="dialog" aria-modal="true">
            <div className="confirmation-modal-title">Confirm without the inspection fee?</div>
            <p className="fee-modal-text">
              The technician is assigned now, without waiting for the customer's card payment. Use
              this for a real emergency, or when the customer cannot pay by card.
            </p>
            <label className="fee-modal-label" htmlFor="fee-reason">
              Reason
            </label>
            <textarea
              id="fee-reason"
              className="fee-modal-input"
              rows={3}
              maxLength={500}
              placeholder="e.g. Customer has no card, stranded on the highway at night"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            {isFullAdmin ? (
              <label className="fee-modal-check">
                <input type="checkbox" checked={onBill} onChange={(e) => setOnBill(e.target.checked)} />
                Add the fee to the bill, to be collected on site
              </label>
            ) : (
              <p className="fee-modal-text">The fee goes on the bill and is collected on site.</p>
            )}
            {error && <div className="fee-modal-error">{error}</div>}
            <div className="confirmation-modal-actions">
              <button className="confirmation-modal-cancel" onClick={close} disabled={isLoading}>
                Keep waiting
              </button>
              <button className="confirmation-modal-confirm" onClick={confirm} disabled={isLoading}>
                {isLoading ? "Confirming…" : "Confirm job"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default InspectionFeePanel;
