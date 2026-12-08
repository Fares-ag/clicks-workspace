import React, { useEffect, useState } from "react";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import { useConfirmFawranSaleMutation, useRejectFawranSaleMutation } from "../../store/packageSalesApi";
import { money } from "../MoneyRequests/moneyRequestUi";
import { carLine, durationLabel, firstName } from "./packageSaleUi";

function Modal({ titleId, busy, onCancel, onSubmit, children }) {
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
        className="settlement-modal mr-modal"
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

function Heading({ id, title, sale }) {
  return (
    <div className="mr-modal-head">
      <h2 id={id} className="settlement-modal-title">
        {title}
      </h2>
      <p className="mr-modal-sub">
        {sale.sold_by?.name || "Technician"} · {sale.number} · {money(sale.price, sale.currency)}
      </p>
    </div>
  );
}

/** What was sold, to whom: the facts finance checks the transfer against. */
function SaleFacts({ sale }) {
  return (
    <dl className="mr-summary">
      <div>
        <dt>Customer</dt>
        <dd>
          {sale.customer?.name || "—"}
          {sale.customer?.phone ? ` · ${sale.customer.phone}` : ""}
        </dd>
      </div>
      {carLine(sale) ? (
        <div>
          <dt>Car</dt>
          <dd>{carLine(sale)}</dd>
        </div>
      ) : null}
      <div>
        <dt>Package</dt>
        <dd>
          {sale.plan?.name || "—"} · {durationLabel(sale.duration_months)}
        </dd>
      </div>
      <div>
        <dt>Amount</dt>
        <dd className="mr-num">{money(sale.price, sale.currency)}</dd>
      </div>
    </dl>
  );
}

/** The message for a failed action; a 409 means someone else got there first. */
function failureOf(err) {
  if (err?.status === 409) return { stale: true };
  const data = err?.data || {};
  return { message: data.message || data.error || "Could not save. Check your connection and try again." };
}

export function ConfirmFawranDialog({ sale, onClose }) {
  const [confirm, { isLoading }] = useConfirmFawranSaleMutation();
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const tech = firstName(sale.sold_by?.name, "The technician");
  const customer = firstName(sale.customer?.name, "the customer");

  const submit = async () => {
    setError("");
    try {
      const result = await confirm({ id: sale.id, reference: reference.trim(), note: note.trim() }).unwrap();
      if (result.outcome === "activated") {
        onClose({
          message: `Confirmed ${sale.number}. ${sale.plan?.name || "The package"} is on for ${customer}, ${tech} was told, and ${customer} gets a receipt text.`,
        });
      } else {
        onClose({
          kind: "error",
          message: `Recorded ${sale.number} as received, but the car already had a package of this kind, so nothing new was switched on. The ${money(sale.price, sale.currency)} has to go back to ${customer}. ${tech} was told.`,
        });
      }
    } catch (err) {
      const failure = failureOf(err);
      if (failure.stale) onClose({ stale: true });
      else setError(failure.message);
    }
  };

  return (
    <Modal titleId="ps-confirm-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading id="ps-confirm-title" title="Confirm the Fawran transfer arrived" sale={sale} />
      <SaleFacts sale={sale} />
      <p className="settlement-form-hint ps-dialog-hint">
        Look for {money(sale.price, sale.currency)} with <strong>{sale.number}</strong> in the company&apos;s
        Fawran account before you confirm.
      </p>
      <div className="settlement-form-group mr-gap-top">
        <label htmlFor="ps-confirm-reference">
          Fawran reference <span className="mr-optional">(optional)</span>
        </label>
        <input
          id="ps-confirm-reference"
          type="text"
          maxLength={80}
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          autoFocus
        />
      </div>
      <div className="settlement-form-group mr-gap-top">
        <label htmlFor="ps-confirm-note">
          Note <span className="mr-optional">(optional)</span>
        </label>
        <textarea id="ps-confirm-note" rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        <p className="settlement-form-hint">
          The package goes on as soon as you confirm. {tech} is told and {customer} gets a receipt text.
        </p>
      </div>
      {error && <p className="settlement-form-error">{error}</p>}
      <div className="settlement-modal-actions">
        <button type="button" className="settlement-secondary-btn" disabled={isLoading} onClick={() => onClose(null)}>
          Cancel
        </button>
        <PrimaryButton type="submit" disabled={isLoading}>
          {isLoading ? "Confirming…" : `Confirm ${money(sale.price, sale.currency)} received`}
        </PrimaryButton>
      </div>
    </Modal>
  );
}

const REASON_MIN = 3;

export function RejectFawranDialog({ sale, onClose }) {
  const [reject, { isLoading }] = useRejectFawranSaleMutation();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const trimmed = reason.trim();
  const tech = firstName(sale.sold_by?.name, "The technician");

  const submit = async () => {
    setError("");
    if (trimmed.length < REASON_MIN) {
      setError("Say why, so the technician can tell the customer.");
      return;
    }
    try {
      await reject({ id: sale.id, note: trimmed }).unwrap();
      onClose({ message: `Recorded ${sale.number} as not received. Nothing was switched on, and ${tech} was told why.` });
    } catch (err) {
      const failure = failureOf(err);
      if (failure.stale) onClose({ stale: true });
      else setError(failure.message);
    }
  };

  return (
    <Modal titleId="ps-reject-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading id="ps-reject-title" title="Fawran transfer not received" sale={sale} />
      <SaleFacts sale={sale} />
      <div className="settlement-form-group mr-gap-top">
        <label htmlFor="ps-reject-reason">Reason</label>
        <textarea
          id="ps-reject-reason"
          rows={3}
          maxLength={500}
          value={reason}
          placeholder="e.g. Nothing arrived with this number by 7 Dec"
          onChange={(event) => setReason(event.target.value)}
          autoFocus
          required
        />
        <p className="settlement-form-hint">
          {tech} sees this reason and tells the customer. The offer ends and the package is not switched on.
        </p>
      </div>
      {error && <p className="settlement-form-error">{error}</p>}
      <div className="settlement-modal-actions">
        <button type="button" className="settlement-secondary-btn" disabled={isLoading} onClick={() => onClose(null)}>
          Cancel
        </button>
        <button type="submit" className="settlement-danger-btn" disabled={isLoading || trimmed.length < REASON_MIN}>
          {isLoading ? "Saving…" : "Not received"}
        </button>
      </div>
    </Modal>
  );
}
