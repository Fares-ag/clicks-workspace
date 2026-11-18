import React, { useState } from "react";
import {
  useClearJobIssueMutation,
  useFlagJobIssueMutation,
} from "../../store/portalApi";
import { ATTENTION_LABELS, FINANCE_ISSUE_OPTIONS } from "../Jobs/jobFilters";
import "./JobDetailIssues.css";

const OTHER_NOTE_MIN = 10;

function financeAccountLabel(user) {
  if (!user || typeof user !== "object") return "";
  return String(user.name || user.email || "").trim();
}

function issueLabel(type) {
  return (
    FINANCE_ISSUE_OPTIONS.find((row) => row.value === type)?.label ||
    ATTENTION_LABELS[type]?.short ||
    type
  );
}

function FlagIssueModal({ onClose, onSubmit, busy, error }) {
  const [type, setType] = useState(FINANCE_ISSUE_OPTIONS[0].value);
  const [note, setNote] = useState("");

  const submit = () => {
    onSubmit({ type, note: note.trim() });
  };

  const needsNote = type === "other";
  const noteOk = !needsNote || note.trim().length >= OTHER_NOTE_MIN;

  return (
    <div className="job-detail-modal-backdrop" role="presentation">
      <div className="job-detail-modal" role="dialog" aria-modal="true">
        <h2 className="job-detail-modal-title">Flag an issue</h2>
        <p className="job-detail-modal-copy">
          Use this when paperwork is missing or something does not match. The job stays on{" "}
          <strong>Needs attention</strong> until you clear the flag.
        </p>
        <label className="job-issues-field">
          <span className="job-detail-notes-label">Issue type</span>
          <select value={type} disabled={busy} onChange={(e) => setType(e.target.value)}>
            {FINANCE_ISSUE_OPTIONS.map((row) => (
              <option key={row.value} value={row.value}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <label className="job-issues-field">
          <span className="job-detail-notes-label">
            Note{needsNote ? "" : " (optional)"}
          </span>
          <textarea
            className="job-detail-notes"
            rows={3}
            maxLength={500}
            value={note}
            disabled={busy}
            placeholder={
              needsNote
                ? "Describe the issue (required for Other)"
                : "e.g. waiting for copy from technician"
            }
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error ? <p className="job-detail-modal-error">{error}</p> : null}
        <div className="job-detail-modal-actions">
          <button type="button" className="job-detail-secondary-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="job-detail-secondary-btn job-issues-flag-btn"
            onClick={submit}
            disabled={busy || !noteOk}
          >
            {busy ? "Saving…" : "Flag issue"}
          </button>
        </div>
      </div>
    </div>
  );
}

function JobDetailIssues({ jobId, openIssues = [], disabled, onChanged }) {
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagError, setFlagError] = useState("");
  const [flagJobIssue, { isLoading: flagging }] = useFlagJobIssueMutation();
  const [clearJobIssue, { isLoading: clearing }] = useClearJobIssueMutation();
  const busy = flagging || clearing || disabled;

  const submitFlag = async ({ type, note }) => {
    setFlagError("");
    try {
      await flagJobIssue({ id: jobId, type, note }).unwrap();
      setFlagOpen(false);
      onChanged?.();
    } catch (err) {
      setFlagError(err?.data?.message || "Could not flag issue");
    }
  };

  const clearIssue = async (issueId) => {
    try {
      await clearJobIssue({ id: jobId, issueId }).unwrap();
      onChanged?.();
    } catch (err) {
      window.alert(err?.data?.message || "Could not clear issue");
    }
  };

  return (
    <section className="job-detail-card job-detail-issues">
      <div className="job-detail-issues-head">
        <h2>Issues</h2>
        <button
          type="button"
          className="job-detail-secondary-btn"
          disabled={busy}
          onClick={() => {
            setFlagError("");
            setFlagOpen(true);
          }}
        >
          Flag issue
        </button>
      </div>
      <p className="job-detail-issues-intro">
        Missing invoices, receipt mismatches, and other paperwork problems show on the jobs list
        under <strong>Needs attention</strong>.
      </p>
      {openIssues.length === 0 ? (
        <p className="job-detail-issues-empty">No open issues.</p>
      ) : (
        <ul className="job-detail-issues-list">
          {openIssues.map((row) => (
            <li key={row._id} className="job-detail-issues-item">
              <div className="job-detail-issues-main">
                <span className="job-flag job-flag-issue">{issueLabel(row.type)}</span>
                {row.note ? <p className="job-detail-issues-note">{row.note}</p> : null}
                <p className="job-detail-issues-meta">
                  Flagged{" "}
                  {row.raised_at ? new Date(row.raised_at).toLocaleString() : "—"}
                  {financeAccountLabel(row.raised_by)
                    ? ` · ${financeAccountLabel(row.raised_by)}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                className="job-detail-secondary-btn"
                disabled={busy}
                onClick={() => clearIssue(row._id)}
              >
                Clear
              </button>
            </li>
          ))}
        </ul>
      )}
      {flagOpen ? (
        <FlagIssueModal
          busy={flagging}
          error={flagError}
          onClose={() => !flagging && setFlagOpen(false)}
          onSubmit={submitFlag}
        />
      ) : null}
    </section>
  );
}

export default JobDetailIssues;