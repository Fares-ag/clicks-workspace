import React, { useEffect, useState } from "react";
import {
  useApproveAdminMoneyRequestMutation,
  useMarkAdminMoneyRequestSentMutation,
  useRefuseAdminMoneyRequestMutation,
} from "../../store/financeApi";
import { currentMarket } from "../../utils/market";

/**
 * Approve, refuse and mark sent, for full admins (owner, 3 Dec 2026). The
 * same steps and rules as the finance portal's dialogs: the server runs the
 * same checks and books the same settlement lines.
 */

const PURPOSE_LABELS = { job_part: "Parts", battery_stock: "Battery refill" };
/** Longest batch number the server keeps. */
const BATCH_NUMBER_MAX = 40;
/** Purposes whose money, with a job given, also becomes a cost on that job. */
const JOB_COST_PURPOSES = ["job_part"];
const REASON_MIN = 3;
const REASON_MAX = 300;

/** How the money went (owner, 5 Dec 2026). Sent requests saved before then read as Fawran. */
export const TRANSFER_METHODS = [
  { value: "fawran", label: "Fawran" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
];
export const DEFAULT_TRANSFER_METHOD = "fawran";
const TRANSFER_METHOD_LABELS = Object.fromEntries(TRANSFER_METHODS.map((item) => [item.value, item.label]));

/** "Fawran", "Bank transfer", "Cash"; "" for a request not sent yet. */
export function transferMethodLabel(request) {
  if (request?.transfer_method_label) return request.transfer_method_label;
  if (request?.transfer_method) return TRANSFER_METHOD_LABELS[request.transfer_method] || "";
  return request?.status === "sent" ? TRANSFER_METHOD_LABELS[DEFAULT_TRANSFER_METHOD] : "";
}

export const STALE_MESSAGE =
  "Someone else already acted on this request (here or in the finance portal). The list is up to date now.";

export function requestLabel(request) {
  if (request?.label) return request.label;
  return request?.number ? `MR-${request.number}` : "Request";
}

export function money(value, currency) {
  const num = Number(value);
  if (value === null || value === undefined || !Number.isFinite(num)) return "—";
  return `${currency || currentMarket().currency || "QAR"} ${num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function purposeWithJob(request) {
  const label = request?.purpose_label || PURPOSE_LABELS[request?.purpose] || "Purchase";
  if (!request?.job?.reference) return label;
  return `${label}${request.purpose === "job_part" ? " for job " : " · job "}${request.job.reference}`;
}

function firstName(request) {
  return String(request?.technician?.name || "").trim().split(/\s+/)[0] || "the technician";
}

/** Today in the market's calendar, YYYY-MM-DD. */
function marketToday() {
  return new Date().toLocaleDateString("en-CA", {
    timeZone: currentMarket()?.timezone || "Asia/Qatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

/** A typed amount: a number above zero with two decimals, or null. */
function amountFrom(text) {
  const value = Number(String(text).replace(/,/g, "").trim());
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

/** A failed action: stale (someone else acted first) or a message to show. */
function actionError(err) {
  if (err?.status === 409) return { stale: true, message: STALE_MESSAGE };
  const data = err?.data || {};
  return {
    stale: false,
    message: data.message || data.error || "Could not save. Check your connection and try again.",
  };
}

function Modal({ titleId, busy, onCancel, onSubmit, children }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div className="amr-overlay" role="presentation" onClick={() => !busy && onCancel()}>
      <form
        className="amr-dialog amr-dialog--form"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSubmit();
        }}
      >
        {children}
      </form>
    </div>
  );
}

function Heading({ id, title, request, extra }) {
  return (
    <div className="amr-dialog-head">
      <h2 id={id} className="amr-dialog-title">
        {title}
      </h2>
      <p className="amr-sub">
        {request?.technician?.name || "Technician"} · {purposeWithJob(request)} · {requestLabel(request)}
        {extra ? ` · ${extra}` : ""}
      </p>
    </div>
  );
}

function Actions({ busy, onCancel, children }) {
  return (
    <div className="amr-dialog-actions amr-dialog-actions--gap">
      <button type="button" className="amr-close-btn" disabled={busy} onClick={onCancel}>
        Cancel
      </button>
      {children}
    </div>
  );
}

export function ApproveDialog({ request, onClose }) {
  const [approve, { isLoading }] = useApproveAdminMoneyRequestMutation();
  const [amount, setAmount] = useState(String(request.amount_requested ?? ""));
  const [batch, setBatch] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const value = amountFrom(amount);
  const asked = Number(request.amount_requested) || 0;
  const batchNumber = batch.trim();

  const submit = async () => {
    setError("");
    if (value === null) {
      setError("Enter the amount to approve.");
      return;
    }
    if (!batchNumber) {
      setError("Enter the batch number.");
      return;
    }
    try {
      await approve({ id: request.id, amount: value, batchNumber, note: note.trim() }).unwrap();
      onClose({
        message: `Approved ${requestLabel(request)} for ${money(value, request.currency)} in batch ${batchNumber}. ${firstName(request)} was told. Mark it as sent once the money is transferred.`,
      });
    } catch (err) {
      const failure = actionError(err);
      if (failure.stale) onClose({ stale: true });
      else setError(failure.message);
    }
  };

  return (
    <Modal titleId="amr-approve-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading id="amr-approve-title" title="Approve money request" request={request} />
      <dl className="amr-summary">
        <div>
          <dt>Asked</dt>
          <dd className="amr-num">{money(asked, request.currency)}</dd>
        </div>
        {request.shop ? (
          <div>
            <dt>Shop</dt>
            <dd>{request.shop}</dd>
          </div>
        ) : null}
        {request.note ? (
          <div>
            <dt>Note</dt>
            <dd>{request.note}</dd>
          </div>
        ) : null}
      </dl>
      <div className="amr-field">
        <label htmlFor="amr-approve-amount">Amount to approve ({request.currency || currentMarket().currency})</label>
        <input
          id="amr-approve-amount"
          type="number"
          step="0.01"
          min="0.01"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          autoFocus
          required
        />
        <p className="amr-hint">
          {value !== null && value < asked
            ? "Less than asked. The technician sees the new amount and your note."
            : value !== null && value > asked
              ? "More than asked. The technician sees the new amount and your note."
              : "The technician is told as soon as you approve."}
        </p>
      </div>
      <div className="amr-field">
        <label htmlFor="amr-approve-batch">Batch number</label>
        <input
          id="amr-approve-batch"
          type="text"
          value={batch}
          maxLength={BATCH_NUMBER_MAX}
          autoComplete="off"
          onChange={(event) => setBatch(event.target.value)}
          required
        />
        <p className="amr-hint">The payment batch this request is paid in. Needed to approve.</p>
      </div>
      <div className="amr-field">
        <label htmlFor="amr-approve-note">
          Note to the technician <span className="amr-optional">(optional)</span>
        </label>
        <textarea
          id="amr-approve-note"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {error ? <p className="amr-form-error">{error}</p> : null}
      <Actions busy={isLoading} onCancel={() => onClose(null)}>
        <button type="submit" className="amr-act-btn" disabled={isLoading || value === null || !batchNumber}>
          {isLoading ? "Approving…" : `Approve ${money(value ?? asked, request.currency)}`}
        </button>
      </Actions>
    </Modal>
  );
}

export function RefuseDialog({ request, onClose }) {
  const [refuse, { isLoading }] = useRefuseAdminMoneyRequestMutation();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const trimmed = reason.trim();
  const amount = request.status === "approved" ? request.amount_approved : request.amount_requested;

  const submit = async () => {
    setError("");
    if (trimmed.length < REASON_MIN) {
      setError("Say why, so the technician knows what to do.");
      return;
    }
    try {
      await refuse({ id: request.id, reason: trimmed }).unwrap();
      onClose({ message: `Refused ${requestLabel(request)}. ${firstName(request)} was told why.` });
    } catch (err) {
      const failure = actionError(err);
      if (failure.stale) onClose({ stale: true });
      else setError(failure.message);
    }
  };

  return (
    <Modal titleId="amr-refuse-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading id="amr-refuse-title" title="Refuse money request" request={request} extra={money(amount, request.currency)} />
      <div className="amr-field">
        <label htmlFor="amr-refuse-reason">Reason</label>
        <textarea
          id="amr-refuse-reason"
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          autoFocus
          required
        />
        <p className="amr-hint">The technician sees this reason in the app.</p>
      </div>
      {error ? <p className="amr-form-error">{error}</p> : null}
      <Actions busy={isLoading} onCancel={() => onClose(null)}>
        <button type="submit" className="amr-act-btn amr-act-btn--danger" disabled={isLoading || trimmed.length < REASON_MIN}>
          {isLoading ? "Refusing…" : "Refuse"}
        </button>
      </Actions>
    </Modal>
  );
}

export function SentDialog({ request, onClose }) {
  const [markSent, { isLoading }] = useMarkAdminMoneyRequestSentMutation();
  const approved = Number(request.amount_approved ?? request.amount_requested) || 0;
  const today = marketToday();
  const [amount, setAmount] = useState(String(approved || ""));
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState(DEFAULT_TRANSFER_METHOD);
  const [error, setError] = useState("");
  const value = amountFrom(amount);
  const shown = value ?? approved;
  const addsJobCost = Boolean(request.job?.reference) && JOB_COST_PURPOSES.includes(request.purpose);
  const spendLine = request.purpose === "battery_stock" ? "Battery restock — Fawran" : "Work expense — Fawran";
  const methodLabel = TRANSFER_METHOD_LABELS[method] || "";

  const submit = async () => {
    setError("");
    if (value === null) {
      setError("Enter the amount sent.");
      return;
    }
    try {
      const result = await markSent({ id: request.id, amount: value, date, method }).unwrap();
      const settlement = result?.settlement;
      onClose({
        message: settlement
          ? `${requestLabel(request)} marked as sent. Added to settlement ${settlement.number}.`
          : `${requestLabel(request)} marked as sent. It goes into ${firstName(request)}'s next settlement.`,
      });
    } catch (err) {
      const failure = actionError(err);
      if (failure.stale) onClose({ stale: true });
      else setError(failure.message);
    }
  };

  return (
    <Modal titleId="amr-sent-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading
        id="amr-sent-title"
        title="Mark as sent"
        request={request}
        extra={`approved ${money(approved, request.currency)}${
          request.batch_number ? ` · batch ${request.batch_number}` : ""
        }`}
      />
      <p className="amr-hint amr-hint--top">Do this after the money has gone to {firstName(request)}.</p>
      <div className="amr-field-row">
        <div className="amr-field">
          <label htmlFor="amr-sent-amount">Amount sent ({request.currency || currentMarket().currency})</label>
          <input
            id="amr-sent-amount"
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            autoFocus
            required
          />
        </div>
        <div className="amr-field">
          <label htmlFor="amr-sent-date">Date sent</label>
          <input
            id="amr-sent-date"
            type="date"
            value={date}
            max={today}
            onChange={(event) => setDate(event.target.value)}
            required
          />
        </div>
      </div>
      <fieldset className="amr-method-choice">
        <legend>Transfer method</legend>
        <div className="amr-method-options">
          {TRANSFER_METHODS.map((item) => (
            <label key={item.value} className={`amr-method-option${method === item.value ? " selected" : ""}`}>
              <input
                type="radio"
                name="amr-sent-method"
                value={item.value}
                checked={method === item.value}
                onChange={() => setMethod(item.value)}
              />
              {item.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="amr-lines">
        <p className="amr-lines-title">Added to {firstName(request)}'s open settlement</p>
        <div className="amr-line">
          <span>Fawran sent by company</span>
          <span className="amr-num">{money(shown, request.currency)}</span>
        </div>
        <div className="amr-line">
          <span>{spendLine}</span>
          <span className="amr-num">{money(shown, request.currency)}</span>
        </div>
        <p className="amr-lines-note">
          They cancel out: the cash to collect from {firstName(request)} does not change.
          {method !== DEFAULT_TRANSFER_METHOD ? ` The lines keep these names; their note says “${methodLabel}”.` : ""}
          {addsJobCost ? (
            <>
              {" "}
              <span className="amr-nowrap">{money(shown, request.currency)}</span> is also added to job{" "}
              <span className="amr-nowrap">{request.job.reference}'s</span> costs.
            </>
          ) : null}{" "}
          With no open settlement, the lines go into the next one.
        </p>
      </div>
      {error ? <p className="amr-form-error">{error}</p> : null}
      <Actions busy={isLoading} onCancel={() => onClose(null)}>
        <button type="submit" className="amr-act-btn" disabled={isLoading || value === null}>
          {isLoading ? "Saving…" : "Mark as sent"}
        </button>
      </Actions>
    </Modal>
  );
}
