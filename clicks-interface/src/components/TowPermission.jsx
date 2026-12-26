import React, { useEffect, useState } from "react";
import "./TowPermission.css";

/**
 * The two questions the office asks before a car is towed: did the owner
 * agree, and was anyone hurt (then: did the police release the car).
 * The rules are the server's (clicks-shared/services/towPermission.js).
 */
const TOW_JOB_TYPES = ["Towing", "Accident"];
const ALLOWED_BY = [
  ["owner", "The car's owner"],
  ["driver", "The driver, for the owner"],
  ["authority", "The police or the Licensing Authority"],
];
const EMPTY = { allowed: null, allowed_by: "owner", name: "", hurt: null, police_released: null };

export const isTowJob = (jobType) => TOW_JOB_TYPES.includes(jobType);

/** What is still to be answered, in words; "" when complete. */
export function towMissing(v) {
  if (v.allowed == null) return "Say whether the owner agreed to the tow.";
  if (v.hurt == null) return "Say whether anyone was hurt.";
  if (v.hurt && v.police_released == null) return "Say whether the police released the car.";
  return "";
}

export function towPayload(v) {
  return {
    allowed: v.allowed,
    ...(v.allowed ? { allowed_by: v.allowed_by, name: v.name.trim() } : {}),
    hurt: v.hurt,
    ...(v.hurt ? { police_released: v.police_released } : {}),
  };
}

const isBlocked = (v) => v.allowed === false || (v.hurt === true && v.police_released === false);

function Choice({ label, value, onChange, yes = "Yes", no }) {
  return (
    <fieldset className="tow-q">
      <legend>{label}</legend>
      <div className="tow-q-options">
        {[
          [true, yes],
          [false, no],
        ].map(([key, text]) => (
          <button key={text} type="button" aria-pressed={value === key} className={value === key ? "on" : ""} onClick={() => onChange(key)}>
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** The questions, on the new job form, the convert form and the job's page. */
export function TowPermissionFields({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="tow-fields">
      <div className="tow-group">
        <Choice label="Did the owner agree to the tow?" value={value.allowed} onChange={(allowed) => set({ allowed })} no="Not yet" />
        {value.allowed && (
          <div className="tow-more">
            <label>
              <span>Who said yes?</span>
              <select value={value.allowed_by} onChange={(e) => set({ allowed_by: e.target.value })}>
                {ALLOWED_BY.map(([key, text]) => (
                  <option key={key} value={key}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Their name (optional)</span>
              <input value={value.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
            </label>
          </div>
        )}
      </div>
      <div className="tow-group">
        <Choice label="Was anyone hurt?" value={value.hurt} onChange={(hurt) => set({ hurt, police_released: null })} no="No" />
        {value.hurt && (
          <div className="tow-more">
            <Choice label="Did the police release the car?" value={value.police_released} onChange={(police_released) => set({ police_released })} no="Not yet" />
          </div>
        )}
      </div>
      {isBlocked(value) && (
        <p className="tow-note" role="status">
          The technician can go to the car, but can&apos;t start the job until you change &quot;Not yet&quot; to &quot;Yes&quot;.
        </p>
      )}
    </div>
  );
}

/** The answers on a form that makes a job. `missing` is "" for a job that is no tow. */
export function useTowPermission(jobType) {
  const [value, setValue] = useState(EMPTY);
  const applies = isTowJob(jobType);
  return {
    applies,
    value,
    setValue,
    missing: applies ? towMissing(value) : "",
    payload: applies ? { tow_permission: towPayload(value) } : {},
  };
}

const when = (d) =>
  d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

/** On a job's page: the answers, a warning when the car must not move yet, and a way to change them. */
export function TowPermissionPanel({ job, onSave }) {
  const saved = job?.towPermission || null;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(EMPTY);
  const [state, setState] = useState({ busy: false, error: "" });
  useEffect(() => {
    setValue(
      saved
        ? {
            allowed: saved.allowed,
            allowed_by: saved.allowed_by || "owner",
            name: saved.name || "",
            hurt: saved.hurt,
            police_released: saved.hurt ? saved.police_released : null,
          }
        : EMPTY
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved?.recorded_at, job?._id, open]);

  if (!job || !isTowJob(job.jobType)) return null;
  const closed = job.archived || ["cancelled", "completed"].includes(job.job_status);
  if (closed && !saved) return null;
  const blocked = saved && isBlocked(saved);
  const warn = !closed && (!saved || blocked);

  const save = async (e) => {
    e.preventDefault();
    const missing = towMissing(value);
    if (missing) {
      setState({ busy: false, error: missing });
      return;
    }
    setState({ busy: true, error: "" });
    try {
      await onSave(towPayload(value));
      setState({ busy: false, error: "" });
      setOpen(false);
    } catch (err) {
      setState({ busy: false, error: err?.data?.message || "The answers could not be saved. Try again." });
    }
  };

  const who = (ALLOWED_BY.find(([key]) => key === saved?.allowed_by) || [])[1];
  return (
    <section className={`tow-panel${warn ? " is-warn" : ""}`} aria-label="Permission to tow">
      <div className="tow-panel-head">
        <div>
          <h3>Permission to tow</h3>
          {!saved ? (
            <p>Not recorded. Ask the owner, and ask if anyone was hurt.</p>
          ) : (
            <ul>
              <li className={saved.allowed ? "" : "is-stop"}>
                {saved.allowed
                  ? `${who || "The owner"} agreed${saved.name ? `: ${saved.name}` : ""}, ${when(saved.allowed_at)}`
                  : "The owner has not agreed yet"}
              </li>
              <li className={saved.hurt && !saved.police_released ? "is-stop" : ""}>
                {!saved.hurt
                  ? "No one was hurt"
                  : saved.police_released
                    ? `Someone was hurt. The police released the car, ${when(saved.police_released_at)}`
                    : "Someone was hurt. The police have not released the car yet"}
              </li>
              {blocked && !closed && <li>The technician can&apos;t start this job until this changes.</li>}
            </ul>
          )}
          {saved?.recorded_by && <small>Recorded by {saved.recorded_by}, {when(saved.recorded_at)}</small>}
        </div>
        {!closed && !open && (
          <button type="button" className="tow-btn" onClick={() => setOpen(true)}>
            {saved ? "Change" : "Record it"}
          </button>
        )}
      </div>
      {open && !closed && (
        <form onSubmit={save}>
          <TowPermissionFields
            value={value}
            onChange={(next) => {
              setValue(next);
              setState({ busy: false, error: "" });
            }}
          />
          {state.error && (
            <p className="tow-error" role="alert">
              {state.error}
            </p>
          )}
          <div className="tow-actions">
            <button type="submit" className="tow-btn is-main" disabled={state.busy}>
              {state.busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className="tow-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
