import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useUpdateJobReferenceMutation } from "../../store/portalApi";

const JOB_ID_MAX = 64;

/**
 * The Job ID on the audit page, with a way for finance to correct it (owner,
 * 9 Dec 2026). The technician types it from their paper book when completing
 * the job; a slip there is fixed here. The server refuses a number the same
 * technician already has on another job, and names that job.
 */
function JobIdEditor({ jobId, shown, reference, canEdit }) {
  const [save, { isLoading }] = useUpdateJobReferenceMutation();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [otherJob, setOtherJob] = useState(null);
  const [saved, setSaved] = useState(false);

  const open = () => {
    setValue(reference || "");
    setError("");
    setOtherJob(null);
    setSaved(false);
    setEditing(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    const typed = value.trim();
    setError("");
    setOtherJob(null);
    if (!typed) {
      setError("Enter the Job ID.");
      return;
    }
    if (typed === (reference || "")) {
      setEditing(false);
      return;
    }
    try {
      await save({ id: jobId, jobReference: typed }).unwrap();
      setEditing(false);
      setSaved(true);
    } catch (err) {
      const data = err?.data || {};
      setError(data.message || "Could not save the Job ID. Check your connection and try again.");
      setOtherJob(data.other_job?.id ? data.other_job : null);
    }
  };

  if (!editing) {
    return (
      <span className="job-id-editor">
        <span className="job-detail-job-id">{shown}</span>
        {canEdit ? (
          <button type="button" className="job-id-edit-btn" onClick={open}>
            Edit
          </button>
        ) : null}
        {saved ? (
          <span className="job-id-saved" role="status">
            Saved
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <form className="job-id-editor job-id-editor--open" onSubmit={submit}>
      <label className="job-id-visually-hidden" htmlFor="job-id-input">
        Job ID
      </label>
      <input
        id="job-id-input"
        type="text"
        className="job-id-input"
        value={value}
        maxLength={JOB_ID_MAX}
        autoComplete="off"
        autoFocus
        disabled={isLoading}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !isLoading) setEditing(false);
        }}
      />
      <button type="submit" className="job-id-save-btn" disabled={isLoading || !value.trim()}>
        {isLoading ? "Saving…" : "Save"}
      </button>
      <button type="button" className="job-id-edit-btn" disabled={isLoading} onClick={() => setEditing(false)}>
        Cancel
      </button>
      {error ? (
        <p className="job-id-error" role="alert">
          {error}{" "}
          {otherJob ? (
            <Link to={`/jobs/${otherJob.id}`} className="job-id-other-link">
              Open that job
            </Link>
          ) : null}
        </p>
      ) : (
        <p className="job-id-hint">The number in the technician's book. The change is kept in the job's history.</p>
      )}
    </form>
  );
}

export default JobIdEditor;
