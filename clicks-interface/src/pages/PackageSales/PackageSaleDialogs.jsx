import React, { useEffect, useState } from "react";
import { useConfirmAdminFawranSaleMutation, useRejectAdminFawranSaleMutation } from "../../store/packageSalesApi";
import { carLine, durationLabel, firstName, money } from "./packageSaleUi";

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

function Heading({ id, title, sale }) {
  return (
    <div className="amr-dialog-head">
      <h2 id={id} className="amr-dialog-title">
        {title}
      </h2>
      <p className="amr-sub">
        {sale.sold_by?.name || "Technician"} · {sale.number} · {money(sale.price, sale.currency)}
      </p>
    </div>
  );
}

/** What was sold, to whom: the facts the transfer is checked against. */
function SaleFacts({ sale }) {
  return (
    <dl className="amr-summary">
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
        <dd className="amr-num">{money(sale.price, sale.currency)}</dd>
      </div>
    </dl>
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

/** A 409 means finance (or another admin) got there first. */
function failureOf(err) {
  if (err?.status === 409) return { stale: true };
  const data = err?.data || {};
  return { message: data.message || data.error || "Could not save. Check your connection and try again." };
}

export function ConfirmFawranDialog({ sale, onClose }) {
  const [confirm, { isLoading }] = useConfirmAdminFawranSaleMutation();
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
    <Modal titleId="aps-confirm-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading id="aps-confirm-title" title="Confirm the Fawran transfer arrived" sale={sale} />
      <SaleFacts sale={sale} />
      <p className="amr-hint amr-hint--top">
        Look for {money(sale.price, sale.currency)} with <strong>{sale.number}</strong> in the company&apos;s Fawran
        account before you confirm. Finance sees the same sale in the finance portal.
      </p>
      <div className="amr-field">
        <label htmlFor="aps-confirm-reference">
          Fawran reference <span className="amr-optional">(optional)</span>
        </label>
        <input
          id="aps-confirm-reference"
          type="text"
          maxLength={80}
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          autoFocus
        />
      </div>
      <div className="amr-field">
        <label htmlFor="aps-confirm-note">
          Note <span className="amr-optional">(optional)</span>
        </label>
        <textarea id="aps-confirm-note" rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        <p className="amr-hint">
          The package goes on as soon as you confirm. {tech} is told and {customer} gets a receipt text.
        </p>
      </div>
      {error ? <p className="amr-form-error">{error}</p> : null}
      <Actions busy={isLoading} onCancel={() => onClose(null)}>
        <button type="submit" className="amr-act-btn" disabled={isLoading}>
          {isLoading ? "Confirming…" : `Confirm ${money(sale.price, sale.currency)} received`}
        </button>
      </Actions>
    </Modal>
  );
}

const REASON_MIN = 3;

export function RejectFawranDialog({ sale, onClose }) {
  const [reject, { isLoading }] = useRejectAdminFawranSaleMutation();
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
    <Modal titleId="aps-reject-title" busy={isLoading} onCancel={() => onClose(null)} onSubmit={submit}>
      <Heading id="aps-reject-title" title="Fawran transfer not received" sale={sale} />
      <SaleFacts sale={sale} />
      <div className="amr-field">
        <label htmlFor="aps-reject-reason">Reason</label>
        <textarea
          id="aps-reject-reason"
          rows={3}
          maxLength={500}
          value={reason}
          placeholder="e.g. Nothing arrived with this number by 7 Dec"
          onChange={(event) => setReason(event.target.value)}
          autoFocus
          required
        />
        <p className="amr-hint">
          {tech} sees this reason and tells the customer. The offer ends and the package is not switched on.
        </p>
      </div>
      {error ? <p className="amr-form-error">{error}</p> : null}
      <Actions busy={isLoading} onCancel={() => onClose(null)}>
        <button type="submit" className="amr-act-btn amr-act-btn--danger" disabled={isLoading || trimmed.length < REASON_MIN}>
          {isLoading ? "Saving…" : "Not received"}
        </button>
      </Actions>
    </Modal>
  );
}
