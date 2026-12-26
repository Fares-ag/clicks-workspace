import React, { useEffect, useState } from "react";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import {
  useApproveMoneyRequestMutation,
  useLazyGetMoneyRequestPhotoQuery,
  useMarkMoneyRequestSentMutation,
  useRefuseMoneyRequestMutation,
} from "../../store/moneyRequestsApi";
import { qatarToday } from "../Jobs/jobFilters";
import {
  BATCH_NUMBER_MAX,
  DEFAULT_TRANSFER_METHOD,
  JOB_COST_PURPOSES,
  TRANSFER_METHODS,
  actionError,
  money,
  purposeWithJob,
  requestLabel,
  spendLineLabel,
} from "./moneyRequestUi";

function firstName(request) {
  return String(request?.technician?.name || "").trim().split(/\s+/)[0] || "the technician";
}

function Modal({ titleId, busy, onCancel, onSubmit, children, wide = false }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div className="settlement-modal-backdrop" onClick={() => !busy && onCancel()}>
      <form
        className={`settlement-modal mr-modal${wide ? " mr-modal--photo" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSubmit?.();
        }}
      >
        {children}
      </form>
    </div>
  );
}

function Heading({ id, title, request, extra }) {
  return (
    <div className="mr-modal-head">
      <h2 id={id} className="settlement-modal-title">
        {title}
      </h2>
      <p className="mr-modal-sub">
        {request?.technician?.name || "Technician"} · {purposeWithJob(request)} · {requestLabel(request)}
        {extra ? ` · ${extra}` : ""}
      </p>
    </div>
  );
}

/** Parses a typed amount. Returns a number above zero, or null. */
function amountFrom(text) {
  const value = Number(String(text).replace(/,/g, "").trim());
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

export function ApproveDialog({ request, onClose }) {
  const [approve, { isLoading }] = useApproveMoneyRequestMutation();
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
    <Modal titleId="mr-approve-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading id="mr-approve-title" title="Approve money request" request={request} />
      <dl className="mr-summary">
        <div>
          <dt>Asked</dt>
          <dd className="mr-num">{money(asked, request.currency)}</dd>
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
      <div className="settlement-form-group">
        <label htmlFor="mr-approve-amount">Amount to approve ({request.currency})</label>
        <input
          id="mr-approve-amount"
          type="number"
          step="0.01"
          min="0.01"
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          autoFocus
          required
        />
        <p className="settlement-form-hint">
          {value !== null && value < asked
            ? "Less than asked. The technician sees the new amount and your note."
            : value !== null && value > asked
              ? "More than asked. The technician sees the new amount and your note."
              : "The technician is told as soon as you approve."}
        </p>
      </div>
      <div className="settlement-form-group mr-gap-top">
        <label htmlFor="mr-approve-batch">Batch number</label>
        <input
          id="mr-approve-batch"
          type="text"
          value={batch}
          maxLength={BATCH_NUMBER_MAX}
          autoComplete="off"
          onChange={(event) => setBatch(event.target.value)}
          required
        />
        <p className="settlement-form-hint">The payment batch this request is paid in. Needed to approve.</p>
      </div>
      <div className="settlement-form-group mr-gap-top">
        <label htmlFor="mr-approve-note">
          Note to the technician <span className="mr-optional">(optional)</span>
        </label>
        <textarea
          id="mr-approve-note"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {error && <p className="settlement-form-error">{error}</p>}
      <div className="settlement-modal-actions">
        <button
          type="button"
          className="settlement-secondary-btn"
          disabled={isLoading}
          onClick={() => onClose(null)}
        >
          Cancel
        </button>
        <PrimaryButton type="submit" disabled={isLoading || value === null || !batchNumber}>
          {isLoading ? "Approving…" : `Approve ${money(value ?? asked, request.currency)}`}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

const REASON_MIN = 3;
const REASON_MAX = 300;

export function RefuseDialog({ request, onClose }) {
  const [refuse, { isLoading }] = useRefuseMoneyRequestMutation();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const trimmed = reason.trim();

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

  const amount = request.status === "approved" ? request.amount_approved : request.amount_requested;

  return (
    <Modal titleId="mr-refuse-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading
        id="mr-refuse-title"
        title="Refuse money request"
        request={request}
        extra={money(amount, request.currency)}
      />
      <div className="settlement-form-group">
        <label htmlFor="mr-refuse-reason">Reason</label>
        <textarea
          id="mr-refuse-reason"
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          autoFocus
          required
        />
        <p className="settlement-form-hint">The technician sees this reason in the app.</p>
      </div>
      {error && <p className="settlement-form-error">{error}</p>}
      <div className="settlement-modal-actions">
        <button
          type="button"
          className="settlement-secondary-btn"
          disabled={isLoading}
          onClick={() => onClose(null)}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="settlement-danger-btn"
          disabled={isLoading || trimmed.length < REASON_MIN}
        >
          {isLoading ? "Refusing…" : "Refuse"}
        </button>
      </div>
    </Modal>
  );
}

export function SentDialog({ request, onClose }) {
  const [markSent, { isLoading }] = useMarkMoneyRequestSentMutation();
  const approved = Number(request.amount_approved ?? request.amount_requested) || 0;
  // Batteries missing from the van that finance said this technician pays for.
  // Offered only while they leave something to send.
  const missing = (request.missing_batteries || []).filter(Boolean);
  const missingTotal = Math.round(missing.reduce((sum, row) => sum + row.value, 0) * 100) / 100;
  const canTakeOff = missingTotal > 0 && missingTotal < approved;
  const [takeOff, setTakeOff] = useState(canTakeOff);
  const [amount, setAmount] = useState(String((canTakeOff ? Math.round((approved - missingTotal) * 100) / 100 : approved) || ""));
  const [date, setDate] = useState(qatarToday());
  const [method, setMethod] = useState(DEFAULT_TRANSFER_METHOD);
  const [error, setError] = useState("");
  const value = amountFrom(amount);
  const shown = value ?? approved;
  const addsJobCost = Boolean(request.job?.reference) && JOB_COST_PURPOSES.includes(request.purpose);
  const methodLabel = TRANSFER_METHODS.find((item) => item.value === method)?.label || "";

  const submit = async () => {
    setError("");
    if (value === null) {
      setError("Enter the amount sent.");
      return;
    }
    try {
      const result = await markSent({
        id: request.id,
        amount: value,
        method,
        date,
        missingBatteryIds: takeOff ? missing.map((row) => row.id) : [],
      }).unwrap();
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
    <Modal titleId="mr-sent-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading
        id="mr-sent-title"
        title="Mark as sent"
        request={request}
        extra={`approved ${money(approved, request.currency)}${
          request.batch_number ? ` · batch ${request.batch_number}` : ""
        }`}
      />
      {missingTotal > 0 ? (
        <div className="mr-lines mr-missing">
          <div className="mr-line">
            <span>Approved</span>
            <span className="mr-num">{money(approved, request.currency)}</span>
          </div>
          {missing.map((row) => (
            <div className="mr-line" key={row.id}>
              <span>
                Missing battery, {row.size}
                {row.quantity > 1 ? ` × ${row.quantity}` : ""}
              </span>
              <span className="mr-num">− {money(row.value, request.currency)}</span>
            </div>
          ))}
          {canTakeOff ? (
            <label className="mr-missing-tick">
              <input
                type="checkbox"
                checked={takeOff}
                onChange={(event) => {
                  setTakeOff(event.target.checked);
                  setAmount(String(event.target.checked ? Math.round((approved - missingTotal) * 100) / 100 : approved));
                }}
              />
              Take it off this request
            </label>
          ) : (
            <p className="mr-lines-note">This request is too small to take it off. It stays for the next one.</p>
          )}
        </div>
      ) : null}
      <div className="settlement-form-grid">
        <div className="settlement-form-group">
          <label htmlFor="mr-sent-amount">Amount sent ({request.currency})</label>
          <input
            id="mr-sent-amount"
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
        <div className="settlement-form-group">
          <label htmlFor="mr-sent-date">Date sent</label>
          <input
            id="mr-sent-date"
            type="date"
            value={date}
            max={qatarToday()}
            onChange={(event) => setDate(event.target.value)}
            required
          />
        </div>
      </div>
      <fieldset className="mr-method-choice">
        <legend>Transfer method</legend>
        <div className="mr-method-options">
          {TRANSFER_METHODS.map((item) => (
            <label
              key={item.value}
              className={`mr-method-option${method === item.value ? " selected" : ""}`}
            >
              <input
                type="radio"
                name="mr-sent-method"
                value={item.value}
                checked={method === item.value}
                onChange={() => setMethod(item.value)}
              />
              {item.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mr-lines">
        <p className="mr-lines-title">Added to {firstName(request)}'s open settlement</p>
        <div className="mr-line">
          <span>Fawran sent by company</span>
          <span className="mr-num">{money(shown, request.currency)}</span>
        </div>
        <div className="mr-line">
          <span>{spendLineLabel(request.purpose)}</span>
          <span className="mr-num">{money(shown, request.currency)}</span>
        </div>
        <p className="mr-lines-note">
          They cancel out: the cash to collect from {firstName(request)} does not change.
          {method !== DEFAULT_TRANSFER_METHOD
            ? ` The lines keep these names; their note says “${methodLabel}”.`
            : ""}
          {addsJobCost ? (
            <>
              {" "}
              <span className="mr-nowrap">{money(shown, request.currency)}</span> is also added to job{" "}
              <span className="mr-nowrap">{request.job.reference}'s</span> costs.
            </>
          ) : null}{" "}
          With no open settlement, the lines go into the next one.
        </p>
      </div>
      {error && <p className="settlement-form-error">{error}</p>}
      <div className="settlement-modal-actions">
        <button
          type="button"
          className="settlement-secondary-btn"
          disabled={isLoading}
          onClick={() => onClose(null)}
        >
          Cancel
        </button>
        <PrimaryButton type="submit" disabled={isLoading || value === null}>
          {isLoading ? "Saving…" : "Mark as sent"}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

export function PhotoDialog({ request, onClose }) {
  const [load, { data, isFetching, error }] = useLazyGetMoneyRequestPhotoQuery();

  useEffect(() => {
    load(request.id, true);
  }, [load, request.id]);

  return (
    <Modal titleId="mr-photo-title" busy={false} onCancel={onClose} wide>
      <Heading id="mr-photo-title" title="Photo from the technician" request={request} />
      <div className="mr-photo-frame">
        {isFetching ? (
          <p className="mr-photo-state">Loading the photo…</p>
        ) : error ? (
          <p className="mr-photo-state">
            {error.status === 404 ? "This request has no photo." : "Could not load the photo. Try again."}
          </p>
        ) : data?.photo ? (
          <img src={data.photo} alt={`Photo sent with ${requestLabel(request)}`} className="mr-photo" />
        ) : (
          <p className="mr-photo-state">This request has no photo.</p>
        )}
      </div>
      <div className="settlement-modal-actions">
        <button type="button" className="settlement-secondary-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
