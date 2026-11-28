import React, { useState } from "react";
import { Link } from "react-router-dom";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import {
  useCreateCashMovementMutation,
  useGetCashboxQuery,
  useVoidCashMovementMutation,
} from "../../store/portalApi";
import { formatMoney, qatarToday } from "../Jobs/jobFilters";
import "./Money.css";
import { cur } from "../../utils/market";

function formatDay(day) {
  if (!day) return "—";
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return day;
  return at.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

const blankForm = () => ({ type: "deposit", amount: "", date: qatarToday(), reference: "", note: "" });

/**
 * Where the cash collected from technicians is now: what came in from closed
 * settlements, what was paid into the bank, and what is left in hand.
 */
function CashBox() {
  const { data, isLoading } = useGetCashboxQuery();
  const [createMovement, { isLoading: saving }] = useCreateCashMovementMutation();
  const [voidMovement] = useVoidCashMovementMutation();
  const [form, setForm] = useState(blankForm);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const totals = data?.totals;
  const movements = data?.movements || [];
  const isDeposit = form.type === "deposit";

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    const amount = Number(form.amount);
    if (!form.amount || !Number.isFinite(amount) || amount === 0) {
      setError("Enter the amount.");
      return;
    }
    if (isDeposit && amount < 0) {
      setError("A deposit is a positive amount.");
      return;
    }
    if (!isDeposit && !form.note.trim()) {
      setError("Say what this adjustment is for.");
      return;
    }
    try {
      await createMovement({
        type: form.type,
        amount,
        date: form.date,
        reference: form.reference.trim(),
        note: form.note.trim(),
      }).unwrap();
      setMessage(isDeposit ? "Deposit recorded." : "Adjustment recorded.");
      setForm({ ...blankForm(), type: form.type });
    } catch (err) {
      setError(err?.data?.message || "Could not save. Try again.");
    }
  };

  const remove = async (row) => {
    setError("");
    setMessage("");
    try {
      await voidMovement(row._id).unwrap();
      setMessage("Entry removed. It stays in the list, struck out.");
    } catch (err) {
      setError(err?.data?.message || "Could not remove the entry.");
    }
  };

  return (
    <div className="money-page">
      <div className="money-header">
        <div>
          <h1 className="money-title">Cash box</h1>
          <p className="money-subtitle">
            Cash collected from technicians, what was paid into the bank, and what is still in
            hand.
          </p>
        </div>
      </div>

      <div className="money-tiles four">
        <div className="money-tile main">
          <span className="money-tile-label">Cash in hand</span>
          <strong>{cur()} {totals ? formatMoney(totals.in_hand) : "—"}</strong>
          <span className="money-tile-sub">Received − deposited + adjustments</span>
        </div>
        <div className="money-tile">
          <span className="money-tile-label">Received from technicians</span>
          <strong>{cur()} {totals ? formatMoney(totals.received) : "—"}</strong>
          <span className="money-tile-sub">
            {totals ? `${totals.settlements} closed settlement${totals.settlements === 1 ? "" : "s"}` : ""}
          </span>
        </div>
        <div className="money-tile">
          <span className="money-tile-label">Deposited to the bank</span>
          <strong>{cur()} {totals ? formatMoney(totals.deposited) : "—"}</strong>
          <span className="money-tile-sub">
            {totals ? `${totals.deposits} deposit${totals.deposits === 1 ? "" : "s"}` : ""}
          </span>
        </div>
        <div className="money-tile">
          <span className="money-tile-label">Adjustments</span>
          <strong>{cur()} {totals ? formatMoney(totals.adjustments) : "—"}</strong>
          <span className="money-tile-sub">Opening balance and corrections</span>
        </div>
      </div>

      <form className="money-card" onSubmit={submit}>
        <div className="money-card-head">
          <h2>{isDeposit ? "Record a deposit" : "Add an opening balance or correction"}</h2>
          <button
            type="button"
            className="settlement-link-btn"
            onClick={() => {
              setError("");
              setMessage("");
              setForm({ ...blankForm(), type: isDeposit ? "adjustment" : "deposit" });
            }}
          >
            {isDeposit ? "Add an opening balance or correction instead" : "Record a deposit instead"}
          </button>
        </div>
        <p className="money-hint">
          {isDeposit
            ? "Cash you paid into the bank. It comes out of the cash in hand."
            : "Use this once for the cash already in the box when you start, and for corrections. A minus amount takes cash out."}
        </p>
        <div className="money-form-row">
          <label className="money-field">
            <span>Date</span>
            <input
              type="date"
              value={form.date}
              max={qatarToday()}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              required
            />
          </label>
          <label className="money-field">
            <span>Amount ({cur()})</span>
            <input
              type="number"
              step="0.01"
              min={isDeposit ? "0.01" : undefined}
              placeholder="0"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              required
            />
          </label>
          <label className="money-field">
            <span>{isDeposit ? "Bank slip or reference" : "Reference (optional)"}</span>
            <input
              type="text"
              maxLength={120}
              placeholder={isDeposit ? "Slip number" : ""}
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
            />
          </label>
          <label className="money-field grow">
            <span>{isDeposit ? "Note (optional)" : "What it is for"}</span>
            <input
              type="text"
              maxLength={500}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </label>
          <PrimaryButton type="submit" disabled={saving}>
            {saving ? "Saving…" : isDeposit ? "Record deposit" : "Add adjustment"}
          </PrimaryButton>
        </div>
        {error ? <p className="money-error">{error}</p> : null}
        {message ? <p className="money-message">{message}</p> : null}
      </form>

      <div className="money-card">
        <div className="money-card-head">
          <h2>Cash in and out</h2>
        </div>
        <div className="money-table-wrap">
          <table className="money-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>What</th>
                <th>Reference / note</th>
                <th className="num">In</th>
                <th className="num">Out</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="money-empty">
                    Loading…
                  </td>
                </tr>
              ) : movements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="money-empty">
                    Nothing yet. Cash appears here when a settlement is closed.
                  </td>
                </tr>
              ) : (
                movements.map((row) => (
                  <tr key={row._id} className={row.is_void ? "void" : ""}>
                    <td>{formatDay(row.date)}</td>
                    <td>
                      {row.settlement_id ? (
                        <Link to={`/settlements/${row.settlement_id}`} className="money-link">
                          {row.label}
                        </Link>
                      ) : (
                        row.label
                      )}
                      {row.is_void ? <span className="money-void-tag">Removed</span> : null}
                    </td>
                    <td>
                      {[row.reference, row.note].filter(Boolean).join(" · ") || "—"}
                      {row.by ? <span className="money-by"> · {row.by}</span> : null}
                    </td>
                    <td className="num in">{row.amount > 0 ? formatMoney(row.amount) : ""}</td>
                    <td className="num out">{row.amount < 0 ? formatMoney(-row.amount) : ""}</td>
                    <td className="num">
                      {!row.settlement_id && !row.is_void ? (
                        <button type="button" className="job-detail-remove" onClick={() => remove(row)}>
                          Remove
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default CashBox;
