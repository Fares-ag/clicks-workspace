import React, { useState } from "react";
import { Link } from "react-router-dom";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import { useListRefundsQuery, useMarkJobPaidMutation } from "../../store/refundsApi";
import {
  RefundDetailModal,
  RefundStatusBadge,
  RequestRefundModal,
  errorText,
  formatDateTime,
  formatMoney,
} from "./refundUi.jsx";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
} from "../Jobs/jobFilters";
import "./Refunds.css";

// Waiving a balance is an admin-console action; finance records real payments.
const METHODS = [
  ["card", "Card (outside SkipCash)"],
  ["wallet", "Wallet"],
  ["fawran", "Fawran"],
  ["cash", "Cash"],
];

function MarkPaidModal({ jobId, onClose, onDone }) {
  const [markPaid] = useMarkJobPaidMutation();
  const [method, setMethod] = useState("card");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const ref = reference.trim();
    if (!ref) return setError("A payment reference is required");
    setBusy(true);
    setError("");
    try {
      await markPaid({ id: jobId, payment_method: method, reference: ref, reason: note.trim() || undefined }).unwrap();
      onDone();
    } catch (err) {
      setError(errorText(err, "Mark paid failed"));
      setBusy(false);
    }
    return undefined;
  };

  return (
    <div className="job-detail-modal-backdrop" role="presentation">
      <div className="job-detail-modal" role="dialog" aria-modal="true">
        <h2 className="job-detail-modal-title">Mark paid</h2>
        <p className="job-detail-modal-copy">
          For a card / wallet / Fawran / cash payment confirmed outside SkipCash. Issues the
          receipt and is recorded in the audit log with the reference.
        </p>
        <label className="refund-field">
          <span className="job-detail-notes-label">Paid by</span>
          <select value={method} disabled={busy} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="refund-field">
          <span className="job-detail-notes-label">Payment reference</span>
          <input
            className="refund-input"
            maxLength={200}
            value={reference}
            disabled={busy}
            placeholder="Transfer / terminal / portal reference"
            onChange={(e) => setReference(e.target.value)}
          />
        </label>
        <label className="refund-field">
          <span className="job-detail-notes-label">
            Note<span className="refund-optional"> (optional)</span>
          </span>
          <textarea
            className="job-detail-notes"
            rows={3}
            maxLength={1000}
            value={note}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error && <p className="job-detail-modal-error">{error}</p>}
        <div className="job-detail-modal-actions">
          <button type="button" className="job-detail-secondary-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <PrimaryButton width="170px" onClick={submit} disabled={busy || !reference.trim()}>
            {busy ? "Saving…" : "Mark paid"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function paymentMethodOptions(current) {
  const options = PAYMENT_METHODS.map((item) => ({ ...item }));
  if (current && !options.some((item) => item.value === current)) {
    options.unshift({
      value: current,
      label: PAYMENT_METHOD_LABELS[current] || current,
    });
  }
  return options;
}

/** Finance job detail: payment state, mark paid, request refund, refund cases. */
function JobPayments({
  job,
  settlement,
  paymentMethod,
  locked,
  reauditing,
  onPaymentMethodChange,
  onStartReaudit,
  onChanged,
}) {
  const [modal, setModal] = useState(null);
  const [openRefundId, setOpenRefundId] = useState(null);
  const [message, setMessage] = useState("");
  const { data } = useListRefundsQuery({ jobId: job._id, limit: 50 });
  const refunds = data?.refunds || [];
  const status = job.payment_status || "unpaid";
  const paid = status === "paid" || status === "partially_refunded";
  const method = paymentMethod || job.payment_method || "";
  const canMarkPaid =
    status === "unpaid" && job.job_status !== "cancelled" && method !== "pay_later";
  const methodOptions = paymentMethodOptions(method);

  return (
    <section className="job-detail-card">
      <h2>Payment &amp; refunds</h2>
      <dl className="job-detail-dl">
        <dt>Payment status</dt>
        <dd>{PAYMENT_STATUS_LABELS[status] || status}</dd>
        <dt>Paid by</dt>
        <dd>
          {locked ? (
            <div className="job-payments-method-stack">
              <span className={`job-pay-pill ${method || "empty"}`}>
                {PAYMENT_METHOD_LABELS[method] || method || "Not recorded"}
              </span>
              {job.job_status !== "cancelled" ? (
                <button
                  type="button"
                  className="job-detail-secondary-btn"
                  onClick={onStartReaudit}
                  disabled={reauditing}
                >
                  Change payment
                </button>
              ) : null}
            </div>
          ) : (
            <div className="job-payments-method-stack job-payments-method-stack--edit">
              <select
                className="job-payments-method"
                aria-label="Payment method"
                value={method}
                onChange={(e) => onPaymentMethodChange?.(e.target.value)}
              >
                {!method ? <option value="">Not recorded</option> : null}
                {methodOptions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
              <span className="job-payments-hint">
                {method === "pay_later"
                  ? "Not collected yet — this is not cash the technician is holding."
                  : "Save or audit after you change this."}
              </span>
            </div>
          )}
        </dd>
        {job.paid_amount != null && (
          <>
            <dt>Amount paid</dt>
            <dd>{formatMoney(job.paid_amount)}</dd>
          </>
        )}
        {job.paid_at && (
          <>
            <dt>Paid on</dt>
            <dd>{formatDateTime(job.paid_at)}</dd>
          </>
        )}
        {job.payment_reference && (
          <>
            <dt>Reference</dt>
            <dd>{job.payment_reference}</dd>
          </>
        )}
        {method === "cash" && (
          <>
            <dt>Cash settlement</dt>
            <dd>
              {settlement ? (
                <Link to={`/settlements/${settlement._id}`}>
                  Settlement #{settlement.number}
                  {settlement.status === "closed" ? " (closed)" : " (open)"}
                </Link>
              ) : (
                "Not in a settlement yet"
              )}
            </dd>
          </>
        )}
        {job.refunded_amount > 0 && (
          <>
            <dt>Refunded</dt>
            <dd>{formatMoney(job.refunded_amount)}</dd>
          </>
        )}
      </dl>
      {refunds.length > 0 && (
        <ul className="job-payments-list">
          {refunds.map((r) => (
            <li key={r._id} onClick={() => setOpenRefundId(r._id)}>
              <span>
                <strong>{formatMoney(r.amount)}</strong> · {r.reason}
                <span className="refund-sub"> · {formatDateTime(r.createdAt)}</span>
              </span>
              <RefundStatusBadge status={r.status} />
            </li>
          ))}
        </ul>
      )}
      {message && <p className="job-detail-modal-hint">{message}</p>}
      <div className="job-payments-actions">
        {canMarkPaid && (
          <button type="button" className="job-detail-secondary-btn" onClick={() => setModal("markPaid")}>
            Mark paid
          </button>
        )}
        {paid && (
          <button type="button" className="job-detail-secondary-btn" onClick={() => setModal("refund")}>
            Request refund
          </button>
        )}
      </div>
      {modal === "markPaid" && (
        <MarkPaidModal
          jobId={job._id}
          onClose={() => setModal(null)}
          onDone={() => {
            setModal(null);
            setMessage("Job marked paid.");
            onChanged?.();
          }}
        />
      )}
      {modal === "refund" && (
        <RequestRefundModal
          jobId={job._id}
          label={[job.job_reference, job.clientName].filter(Boolean).join(" · ")}
          onClose={() => setModal(null)}
          onDone={(refund) => {
            setModal(null);
            setMessage(`Refund of ${formatMoney(refund?.amount)} requested — awaiting approval by another finance admin.`);
            onChanged?.();
          }}
        />
      )}
      {openRefundId && (
        <RefundDetailModal
          refundId={openRefundId}
          onClose={() => {
            setOpenRefundId(null);
            onChanged?.();
          }}
        />
      )}
    </section>
  );
}

export default JobPayments;
