import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import {
  useApprovePayrollRunMutation,
  useGetPayrollRunQuery,
  useMarkPayrollRunPaidMutation,
  useReturnPayrollRunMutation,
} from "../../store/payrollApi";
import { formatMoney } from "../Jobs/jobFilters";
import {
  ADMIN_ONLY,
  HISTORY_LABELS,
  amount,
  changeTone,
  monthName,
  payrollError,
  runStatus,
  shortDayTime,
  signedMoney,
} from "./payrollUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "./Payroll.css";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

// The API names the bank file in Content-Disposition.
function filenameFromDisposition(header) {
  if (!header) return "";
  const quoted = /filename\s*=\s*"([^"]+)"/i.exec(header);
  if (quoted && quoted[1]) return quoted[1];
  const bare = /filename\s*=\s*([^;]+)/i.exec(header);
  return bare && bare[1] ? bare[1].trim() : "";
}

// A column with nothing in it stays quiet.
const quietMoney = (value) => (Number(value) ? formatMoney(value) : "—");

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
        className="settlement-modal"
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

function ChangeCell({ person }) {
  if (person.change === null || person.change === undefined) {
    return person.is_new ? <span className="payroll-tag">New</span> : "—";
  }
  return (
    <span className={`payroll-change ${changeTone(person.change)}`}>{signedMoney(person.change)}</span>
  );
}

/**
 * One month's payroll, as HR sent it. Finance reads it, then approves it
 * (which locks it for good) or sends it back with a note. Once approved:
 * the bank file, and the day it was paid.
 */
function PayrollMonth() {
  const { id } = useParams();
  const navigate = useNavigate();
  const token = useSelector((state) => state.auth.token);
  // The country chosen by someone who keeps several countries' books.
  const marketCode = useSelector((state) => state.auth.marketCode);
  // Always the month as it stands now: HR may have taken it back since.
  const { data, isFetching, error: loadError } = useGetPayrollRunQuery(id, {
    refetchOnMountOrArgChange: true,
  });
  const [approve, { isLoading: approving }] = useApprovePayrollRunMutation();
  const [sendBack, { isLoading: returning }] = useReturnPayrollRunMutation();
  const [markPaid, { isLoading: paying }] = useMarkPayrollRunPaidMutation();

  // Which question is open: "approve", "return", "paid" or none.
  const [dialog, setDialog] = useState("");
  const [note, setNote] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  // The path of the file being fetched, or "" when none is.
  const [downloading, setDownloading] = useState("");

  if (isFetching) {
    return (
      <div className="money-page">
        <p className="money-hint">Loading…</p>
      </div>
    );
  }
  if (loadError || !data?.run) {
    const refused = loadError?.status === 403;
    return (
      <div className="money-page">
        <div className="money-card">
          <p className="payroll-refused">{payrollError(loadError, "Could not load this payroll.")}</p>
          {refused ? null : (
            <Link to="/payroll" className="money-link">
              Back to payroll
            </Link>
          )}
        </div>
      </div>
    );
  }

  const { run, previous } = data;
  const people = data.people || [];
  const warnings = data.warnings || [];
  const history = run.history || [];
  const totals = run.totals || {};
  const title = monthName(run.month);
  const status = runStatus(run);
  const inReview = run.status === "review";
  const approved = run.status === "approved";
  const busy = approving || returning || paying;

  const previousName = previous ? monthName(previous.month) : "";
  const netChange = previous?.totals ? (Number(totals.net) || 0) - (Number(previous.totals.net) || 0) : null;
  const netChangeText =
    netChange === null
      ? "No earlier month to compare with"
      : netChange === 0
        ? `Same as ${previousName}`
        : `${amount(run, Math.abs(netChange))} ${netChange > 0 ? "more" : "less"} than ${previousName}`;

  const open = (which) => {
    setError("");
    setMessage("");
    setDialogError("");
    setNote("");
    setDialog(which);
  };
  const close = () => setDialog("");

  const handleApprove = async () => {
    setDialogError("");
    try {
      await approve(id).unwrap();
      close();
      setMessage(`${title} is approved and locked. You can download the bank file now.`);
    } catch (err) {
      setDialogError(payrollError(err, "Could not approve the payroll. Try again."));
    }
  };

  const handleReturn = async () => {
    setDialogError("");
    if (!note.trim()) {
      setDialogError("Write what HR should change.");
      return;
    }
    try {
      await sendBack({ id, note: note.trim() }).unwrap();
      // The month is HR's again: there is nothing left to show here.
      navigate("/payroll", { replace: true, state: { notice: `${title} was sent back to HR.` } });
    } catch (err) {
      setDialogError(payrollError(err, "Could not send the payroll back. Try again."));
    }
  };

  const handlePaid = async () => {
    setDialogError("");
    try {
      await markPaid(id).unwrap();
      close();
      setMessage(`${title} is marked as paid.`);
    } catch (err) {
      setDialogError(payrollError(err, "Could not mark the payroll as paid. Try again."));
    }
  };

  // A file needs the bearer token, so it is fetched and then saved, not
  // opened as a link. `file` is { path, what, fallback }.
  const saveFile = async (file) => {
    if (downloading) return;
    setDownloading(file.path);
    setError("");
    setMessage("");
    let objectUrl = "";
    try {
      const response = await fetch(`${API_BASE_URL}/finance/payroll/${id}/${file.path}`, {
        method: "GET",
        headers: token
          ? { authorization: `Bearer ${token}`, ...(marketCode ? { "X-Country": marketCode } : {}) }
          : {},
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          response.status === 403
            ? ADMIN_ONLY
            : body?.message || `Could not download the ${file.what} (${response.status}).`
        );
      }
      const blob = await response.blob();
      const filename =
        filenameFromDisposition(response.headers.get("content-disposition")) || file.fallback;
      objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      link.style.visibility = "hidden";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Revoking synchronously can abort the download in some browsers.
      const pendingUrl = objectUrl;
      objectUrl = "";
      window.setTimeout(() => URL.revokeObjectURL(pendingUrl), 1000);
    } catch (err) {
      setError(err?.message || `Could not download the ${file.what}. Try again.`);
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setDownloading("");
    }
  };
  const handleBankFile = () =>
    saveFile({ path: "bank-file", what: "bank file", fallback: `SIF_${run.month}.csv` });
  // The month as one sheet for the accountant: a row per person, then totals.
  const handleSummary = () =>
    saveFile({ path: "summary", what: "summary sheet", fallback: `Payroll_${run.month}.csv` });

  return (
    <div className="money-page">
      <div className="money-header">
        <div>
          <button type="button" className="settlement-back" onClick={() => navigate("/payroll")}>
            ← Payroll
          </button>
          <div className="payroll-title-row">
            <h1 className="money-title">{title}</h1>
            <span className={`payroll-pill ${status.tone}`}>{status.label}</span>
          </div>
        </div>
        <div className="payroll-actions">
          <div className="money-header-actions">
            {inReview || approved ? (
              <button
                type="button"
                className="settlement-secondary-btn"
                disabled={Boolean(downloading)}
                onClick={handleSummary}
              >
                {downloading === "summary" ? "Downloading…" : "Download summary sheet"}
              </button>
            ) : null}
            {inReview ? (
              <>
                <button
                  type="button"
                  className="settlement-secondary-btn"
                  disabled={busy}
                  onClick={() => open("return")}
                >
                  Send back to HR
                </button>
                <PrimaryButton disabled={busy} onClick={() => open("approve")}>
                  Approve and lock
                </PrimaryButton>
              </>
            ) : null}
            {approved ? (
              <>
                <button
                  type="button"
                  className="settlement-secondary-btn"
                  disabled={Boolean(downloading)}
                  onClick={handleBankFile}
                >
                  {downloading === "bank-file" ? "Downloading…" : "Download bank file"}
                </button>
                {run.paid_at ? null : (
                  <PrimaryButton disabled={busy} onClick={() => open("paid")}>
                    Mark as paid
                  </PrimaryButton>
                )}
              </>
            ) : null}
          </div>
          {approved ? (
            <p className="payroll-quiet">
              Check the layout of the first file with your bank before you upload it.
            </p>
          ) : null}
        </div>
      </div>

      {error ? <p className="money-error payroll-line">{error}</p> : null}
      {message ? <p className="money-message payroll-line">{message}</p> : null}

      <div className="money-tiles payroll-tiles">
        <div className="money-tile">
          <span className="money-tile-label">People</span>
          <strong>{totals.people ?? people.length}</strong>
          <span className="money-tile-sub">
            {previous?.totals ? `${previous.totals.people ?? 0} in ${previousName}` : ""}
          </span>
        </div>
        <div className="money-tile">
          <span className="money-tile-label">Total pay</span>
          <strong>{amount(run, totals.earnings)}</strong>
          <span className="money-tile-sub">Basic, allowances, commission and other pay</span>
        </div>
        <div className="money-tile">
          <span className="money-tile-label">Deductions</span>
          <strong>{amount(run, totals.deductions)}</strong>
          <span className="money-tile-sub">Taken off the total pay</span>
        </div>
        <div className="money-tile main">
          <span className="money-tile-label">Net to pay</span>
          <strong>{amount(run, totals.net)}</strong>
          <span className="money-tile-sub">{netChangeText}</span>
        </div>
      </div>

      {warnings.length > 0 ? (
        <div className="money-card payroll-warnings">
          <div className="money-card-head">
            <h2>{inReview ? "Check before you approve" : "Warnings"}</h2>
          </div>
          <ul className="payroll-warning-list">
            {warnings.map((warning, idx) => (
              <li key={`${warning.employee}-${idx}`}>
                <strong>{warning.name}</strong>
                <span>{warning.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="money-card">
        <div className="money-card-head">
          <h2>People</h2>
        </div>
        <div className="money-table-wrap">
          <table className="money-table payroll-people">
            <thead>
              <tr>
                <th>Name</th>
                <th className="num">Basic</th>
                <th className="num">Allowances</th>
                <th className="num">Commission</th>
                <th className="num">Other pay</th>
                <th className="num">Deductions</th>
                <th className="num">Net ({run.currency})</th>
                <th className="num">Against last month</th>
              </tr>
            </thead>
            <tbody>
              {people.length === 0 ? (
                <tr>
                  <td colSpan={8} className="money-empty">
                    Nobody is on this payroll.
                  </td>
                </tr>
              ) : (
                people.map((person) => (
                  <tr key={person.id}>
                    <td>
                      <span className="payroll-name">{person.name}</span>
                      {person.final ? <span className="payroll-tag final">Last pay</span> : null}
                      <span className="payroll-sub">
                        {[
                          person.job_title || (person.kind === "technician" ? "Technician" : "Office"),
                          person.staff_no,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {(person.warnings || []).map((text, idx) => (
                        <span key={idx} className="payroll-sub warn">
                          {text}
                        </span>
                      ))}
                    </td>
                    <td className="num">{formatMoney(person.basic)}</td>
                    <td className="num">{quietMoney(person.allowances)}</td>
                    <td className="num">{quietMoney(person.commission)}</td>
                    <td className="num">{quietMoney(person.extra)}</td>
                    <td className="num">
                      {quietMoney(person.deductions)}
                      {(person.reasons || []).length > 0 ? (
                        <span className="payroll-sub">{person.reasons.join(", ")}</span>
                      ) : null}
                    </td>
                    <td className="num strong">{formatMoney(person.net)}</td>
                    <td className="num">
                      <ChangeCell person={person} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {people.length > 0 ? (
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="num" colSpan={4}>
                    <span className="payroll-total-label">Total pay</span>
                    {formatMoney(totals.earnings)}
                  </td>
                  <td className="num">{formatMoney(totals.deductions)}</td>
                  <td className="num strong">{formatMoney(totals.net)}</td>
                  <td className="num">
                    {netChange === null ? (
                      "—"
                    ) : (
                      <span className={`payroll-change ${changeTone(netChange)}`}>
                        {signedMoney(netChange)}
                      </span>
                    )}
                  </td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>

      {history.length > 0 ? (
        <div className="money-card">
          <div className="money-card-head">
            <h2>History</h2>
          </div>
          <ol className="payroll-timeline">
            {[...history].reverse().map((row, idx) => (
              <li key={`${row.action}-${row.at}-${idx}`}>
                <span className="payroll-timeline-what">
                  {HISTORY_LABELS[row.action] || row.action}
                  {row.by ? ` by ${row.by}` : ""}
                </span>
                <span className="payroll-timeline-at">, {shortDayTime(row.at)}</span>
                {row.note ? <p className="payroll-timeline-note">{row.note}</p> : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {dialog === "approve" && (
        <Modal titleId="payroll-approve-title" busy={approving} onCancel={close} onSubmit={handleApprove}>
          <h2 id="payroll-approve-title" className="settlement-modal-title">
            Approve and lock
          </h2>
          <p className="settlement-modal-copy">
            Approve and lock {title}? It cannot be changed afterwards.
          </p>
          <p className="settlement-form-hint">
            {totals.people ?? people.length} people, net to pay {amount(run, totals.net)}.
            {warnings.length > 0
              ? ` ${warnings.length} warning${warnings.length === 1 ? " is" : "s are"} still open.`
              : ""}
          </p>
          {dialogError && <p className="settlement-form-error">{dialogError}</p>}
          <div className="settlement-modal-actions">
            <button type="button" className="settlement-secondary-btn" disabled={approving} onClick={close}>
              Cancel
            </button>
            <PrimaryButton type="submit" disabled={approving}>
              {approving ? "Approving…" : "Approve and lock"}
            </PrimaryButton>
          </div>
        </Modal>
      )}

      {dialog === "return" && (
        <Modal titleId="payroll-return-title" busy={returning} onCancel={close} onSubmit={handleReturn}>
          <h2 id="payroll-return-title" className="settlement-modal-title">
            Send back to HR
          </h2>
          <p className="settlement-modal-copy">
            Tell HR what to change in {title}. They get the month back with your note.
          </p>
          <div className="settlement-form-group">
            <label htmlFor="payroll-return-note">Note for HR</label>
            <textarea
              id="payroll-return-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              autoFocus
            />
          </div>
          {dialogError && <p className="settlement-form-error">{dialogError}</p>}
          <div className="settlement-modal-actions">
            <button type="button" className="settlement-secondary-btn" disabled={returning} onClick={close}>
              Cancel
            </button>
            <PrimaryButton type="submit" disabled={returning}>
              {returning ? "Sending…" : "Send back"}
            </PrimaryButton>
          </div>
        </Modal>
      )}

      {dialog === "paid" && (
        <Modal titleId="payroll-paid-title" busy={paying} onCancel={close} onSubmit={handlePaid}>
          <h2 id="payroll-paid-title" className="settlement-modal-title">
            Mark as paid
          </h2>
          <p className="settlement-modal-copy">
            Mark {title} as paid? Do this once the bank has sent the pay.
          </p>
          {dialogError && <p className="settlement-form-error">{dialogError}</p>}
          <div className="settlement-modal-actions">
            <button type="button" className="settlement-secondary-btn" disabled={paying} onClick={close}>
              Cancel
            </button>
            <PrimaryButton type="submit" disabled={paying}>
              {paying ? "Saving…" : "Mark as paid"}
            </PrimaryButton>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default PayrollMonth;
