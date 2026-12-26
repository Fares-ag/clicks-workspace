import React from "react";
import { cur } from "../../utils/market";
import { Field, Pill } from "./parts.jsx";
import { KIND_LABELS, PAID_WITH, RECEIPT_KINDS, amountFrom, dayText, plain } from "./papersUi";

/** A receipt as finance is about to count it, filled from what was sent. */
export const editable = (receipt, costOn = "extra") => ({
  client_id: receipt.client_id,
  sent: receipt,
  kind: receipt.kind,
  total: receipt.total ? String(receipt.total) : "",
  paid_with: receipt.paid_with || "customer_cash",
  shop: receipt.shop || "",
  receipt_no: receipt.receipt_no || "",
  date: receipt.date || "",
  cost_on: costOn,
  money_request_id: "",
  same_receipt_note: "",
  shared_with_job: "",
});
let made = 0;
export const blankReceipt = () => {
  made += 1;
  return editable({ client_id: `office-${Date.now()}-${made}`, kind: "other", total: 0 });
};

/** What the server is sent for one receipt. */
export const receiptBody = (r) => ({
  client_id: r.client_id,
  kind: r.kind,
  total: amountFrom(r.total),
  paid_with: r.paid_with,
  shop: r.shop.trim(),
  receipt_no: r.receipt_no.trim(),
  date: r.date,
  cost_on: r.cost_on,
  ...(r.paid_with === "company" && r.money_request_id ? { money_request_id: r.money_request_id } : {}),
  ...(r.same_receipt_note ? { same_receipt_note: r.same_receipt_note } : {}),
  ...(r.shared_with_job ? { shared_with_job: r.shared_with_job } : {}),
});

/** Price, costs and gross profit with these receipts counted. */
export function sumsOf({ job, billLines, extraCosts = 0, receipts, lot = null, lotTarget = "extra" }) {
  const byTarget = new Map();
  const add = (target, amount) => byTarget.set(target, (byTarget.get(target) || 0) + (amount || 0));
  receipts.forEach((r) => add(r.cost_on, amountFrom(r.total)));
  if (lot) add(lotTarget, lot.unit_cost);
  const lines = billLines.reduce((sum, line) => {
    const counted = byTarget.get(`repair:${line.id}`);
    return sum + (counted === undefined ? line.cost : counted);
  }, 0);
  const costs = lines + extraCosts + (byTarget.get("extra") || 0);
  return { price: job.total, costs, profit: job.total - costs };
}

export function Sums({ price, costs, profit }) {
  return (
    <dl className="jp-sums">
      <div>
        <dt>Price</dt>
        <dd>{plain(price)}</dd>
      </div>
      <div>
        <dt>Costs</dt>
        <dd>{plain(costs)}</dd>
      </div>
      <div>
        <dt>Gross profit</dt>
        <dd className={profit < 0 ? "bad" : "good"}>{plain(profit)}</dd>
      </div>
    </dl>
  );
}

export function RequestSelect({ requests, value, onChange, spent = null }) {
  const picked = requests.find((r) => r.id === value);
  const left = picked && spent !== null ? Math.round((picked.amount - spent) * 100) / 100 : null;
  return (
    <Field
      label="Which money request"
      hint={
        left > 0
          ? `${plain(left)} is left with the technician.`
          : left < 0
            ? `${plain(-left)} more than was sent.`
            : null
      }
    >
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not matched</option>
        {requests.map((r) => (
          <option key={r.id} value={r.id}>
            {`${r.label}, ${plain(r.amount)} sent ${dayText(r.day)}`}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function ReceiptEditor({ receipt, onChange, billLines, requests, onRemove = null }) {
  const { sent } = receipt;
  const set = (key) => (e) => onChange({ ...receipt, [key]: e.target.value });
  const typed = sent.total_source === "typed";
  return (
    <div className="jp-receipt">
      <div className="jp-receipt-head">
        <strong>{KIND_LABELS[receipt.kind]}</strong>
        <span className="jp-pills">
          {sent.no_receipt ? <Pill tone="amber">No receipt</Pill> : null}
          {sent.total_source === "read" ? <Pill tone="green">Read by the app</Pill> : null}
          {typed && sent.photo_id ? <Pill tone="amber">Typed by the technician</Pill> : null}
          {receipt.shared_with_job ? <Pill tone="blue">Shared with another job</Pill> : null}
          {onRemove ? (
            <button type="button" className="mr-link-btn" onClick={onRemove}>
              Remove
            </button>
          ) : null}
        </span>
      </div>
      <div className="jp-grid jp-grid--3">
        <Field label="What was bought">
          <select value={receipt.kind} onChange={set("kind")}>
            {RECEIPT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Shop">
          <input value={receipt.shop} maxLength={120} onChange={set("shop")} />
        </Field>
        <Field label={`Cost (${cur()})`}>
          <input
            inputMode="decimal"
            value={receipt.total}
            disabled={Boolean(receipt.shared_with_job)}
            aria-invalid={amountFrom(receipt.total) === null}
            onChange={set("total")}
          />
        </Field>
        <Field label="Receipt number">
          <input value={receipt.receipt_no} maxLength={60} onChange={set("receipt_no")} />
        </Field>
        <Field label="Date on it">
          <input type="date" value={receipt.date} onChange={set("date")} />
        </Field>
        <Field label="Paid with">
          <select value={receipt.paid_with} onChange={set("paid_with")}>
            {Object.entries(PAID_WITH).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="jp-grid jp-grid--2">
        <Field label="Where the cost goes">
          <select value={receipt.cost_on} onChange={set("cost_on")}>
            {billLines.map((line) => (
              <option key={line.id} value={`repair:${line.id}`}>
                This job: {line.name}
              </option>
            ))}
            <option value="extra">This job: its own line</option>
            <option value="none">Not a cost of this job</option>
          </select>
        </Field>
        {receipt.paid_with === "company" ? (
          <RequestSelect
            requests={requests}
            value={receipt.money_request_id}
            spent={amountFrom(receipt.total) || 0}
            onChange={(id) => onChange({ ...receipt, money_request_id: id })}
          />
        ) : null}
      </div>
      {receipt.paid_with === "own" ? (
        <p className="jp-hint">The technician’s own money: it is given back in the settlement.</p>
      ) : null}
    </div>
  );
}

/** The batteries in this technician's van, to say which one this job used. */
export function LotPicker({ lots, value, onChange, skip = false }) {
  return (
    <div className="jp-choices" role="radiogroup" aria-label="Which battery">
      {lots.map((lot) => (
        <label key={lot.id} className={`jp-choice${value === lot.id ? " selected" : ""}`}>
          <input type="radio" name="lot" checked={value === lot.id} onChange={() => onChange(lot.id)} />
          <span style={{ flex: 1 }}>
            <strong>{lot.size}</strong>
            <small>
              {`${lot.left} in the van`}
              {lot.bought_on ? ` · bought ${dayText(lot.bought_on)}` : ""}
              {lot.receipt_no ? `, receipt ${lot.receipt_no}` : ""}
            </small>
          </span>
          <strong>{plain(lot.unit_cost)}</strong>
        </label>
      ))}
      {skip ? (
        <label className={`jp-choice${value === "skip" ? " selected" : ""}`}>
          <input type="radio" name="lot" checked={value === "skip"} onChange={() => onChange("skip")} />
          <span>
            <strong>It is not in this list</strong>
            <small>The job is accepted without a battery cost. You add the cost on the job page.</small>
          </span>
        </label>
      ) : null}
    </div>
  );
}
