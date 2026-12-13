import React, { useState } from "react";
import { post } from "../api.js";
import { useAuth } from "../auth.jsx";
import { FormModal, Input, Pill, Select, fmtDay } from "./ui.jsx";

// What a person's documents say against their staff file ("needs a look")
// and the days they set (coming up), with what HR can do about each. Used
// on the staff file and on the Needs a look page.

const DEADLINE_NAMES = { probation: "Probation", contract_end: "Contract", passport_before_qid: "Passport" };
export const deadlineName = (key) => (String(key).startsWith("leave_by") ? "Visa" : DEADLINE_NAMES[key] || "Coming up");

/** When a coming day is, in words. */
export function whenText(daysLeft) {
  if (daysLeft === 0) return "Today";
  if (daysLeft > 0) return `In ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
  return `${-daysLeft} ${daysLeft === -1 ? "day" : "days"} ago`;
}

function LookForm({ employeeId, issue, onClose, onSaved }) {
  const [note, setNote] = useState("");
  return (
    <FormModal
      title="Looked at it"
      submitLabel="Leave it as it is"
      onClose={onClose}
      onSubmit={async () => {
        await post(`/staff/${employeeId}/checks`, { key: issue.key, sig: issue.sig, note });
        onSaved();
      }}
    >
      <p className="hr-confirm-text" style={{ gridColumn: "span 2" }}>
        {issue.text}
      </p>
      <Input
        label="Why it is right as it is"
        hint="Kept on the file with your name. If what the documents or the file say changes, it shows again."
        type="textarea"
        value={note}
        onChange={setNote}
        maxLength={300}
        span={2}
      />
    </FormModal>
  );
}

export function ProbationForm({ employeeId, end, onClose, onSaved }) {
  const [form, setForm] = useState({ outcome: "passed", until: "", note: "" });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <FormModal
      title="End of probation"
      submitLabel={form.outcome === "passed" ? "Confirm the person" : "Extend the probation"}
      onClose={onClose}
      onSubmit={async () => {
        await post(`/staff/${employeeId}/probation`, { ...form, until: form.outcome === "extended" ? form.until : undefined });
        onSaved();
      }}
    >
      <Select
        label="Decision"
        value={form.outcome}
        onChange={set("outcome")}
        options={[
          { value: "passed", label: "Passed: confirm the person" },
          { value: "extended", label: "Extend the probation" },
        ]}
        hint={end ? `Probation ${end < new Date().toISOString().slice(0, 10) ? "ended" : "ends"} on ${fmtDay(end)}` : undefined}
      />
      {form.outcome === "extended" ? (
        <Input label="New end of probation" type="date" value={form.until} onChange={set("until")} required min={end || undefined} />
      ) : (
        <span />
      )}
      <Input label="Note" hint="Kept on the file with your name" type="textarea" value={form.note} onChange={set("note")} maxLength={300} span={2} />
    </FormModal>
  );
}

/**
 * One person's checks. `only` shows one part: "open" (to look at),
 * "coming" (days coming up) or "seen" (looked at and left). `onChange`
 * runs after HR acts on one, to load the person again.
 */
export function CheckList({ employeeId, checks, only = "", onChange }) {
  const auth = useAuth();
  const [dialog, setDialog] = useState(null);
  const [seenOpen, setSeenOpen] = useState(only === "seen");
  const open = !only || only === "open" ? checks.open || [] : [];
  const deadlines = !only || only === "coming" ? checks.deadlines || [] : [];
  const seen = !only || only === "seen" ? checks.seen || [] : [];
  const done = () => {
    setDialog(null);
    onChange();
  };
  const reopen = async (issue) => {
    await post(`/staff/${employeeId}/checks`, { key: issue.key, undo: true });
    onChange();
  };
  return (
    <>
      {deadlines.length || open.length ? (
        <ul className="hr-checks">
          {deadlines.map((d) => (
            <li key={`d-${d.key}`} className={`hr-check hr-check--${d.tone}`}>
              <span className="hr-check-main">
                <span className="hr-check-head">
                  <Pill tone={d.tone}>{deadlineName(d.key)}</Pill>
                  <span className="hr-check-when">{whenText(d.days_left)}</span>
                </span>
                <span className="hr-check-text">{d.text}</span>
              </span>
              {d.action === "probation" && auth.canWrite ? (
                <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => setDialog({ kind: "probation", end: d.day })}>
                  Decide
                </button>
              ) : null}
            </li>
          ))}
          {open.map((issue) => (
            <li key={`i-${issue.key}`} className={`hr-check hr-check--${issue.tone}`}>
              <span className="hr-check-main">
                <span className="hr-check-text">{issue.text}</span>
              </span>
              {auth.canWrite ? (
                <button type="button" className="hr-link hr-check-act" onClick={() => setDialog({ kind: "look", issue })}>
                  Looked at it
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {seen.length ? (
        <div className="hr-checks-seen">
          {only !== "seen" ? (
            <button type="button" className="hr-link" onClick={() => setSeenOpen((v) => !v)} aria-expanded={seenOpen}>
              {seenOpen ? "Hide" : "Show"} {seen.length} looked at and left as {seen.length === 1 ? "it is" : "they are"}
            </button>
          ) : null}
          {seenOpen ? (
            <ul className="hr-checks">
              {seen.map((issue) => (
                <li key={`s-${issue.key}`} className="hr-check hr-check--seen">
                  <span className="hr-check-main">
                    <span className="hr-check-text">{issue.text}</span>
                    <span className="hr-sub">
                      Looked at by {issue.looked?.by || "HR"}
                      {issue.looked?.at ? ` on ${fmtDay(String(issue.looked.at).slice(0, 10))}` : ""}
                      {issue.looked?.note ? `: ${issue.looked.note}` : ""}
                    </span>
                  </span>
                  {auth.canWrite ? (
                    <button type="button" className="hr-link hr-check-act" onClick={() => reopen(issue)}>
                      Show again
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {dialog?.kind === "look" ? (
        <LookForm employeeId={employeeId} issue={dialog.issue} onClose={() => setDialog(null)} onSaved={done} />
      ) : null}
      {dialog?.kind === "probation" ? (
        <ProbationForm employeeId={employeeId} end={dialog.end} onClose={() => setDialog(null)} onSaved={done} />
      ) : null}
    </>
  );
}
