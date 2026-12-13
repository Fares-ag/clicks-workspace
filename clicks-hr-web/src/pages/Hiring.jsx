import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fileUrl, get, patch, post, sendForm } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
  Empty,
  Field,
  FileInput,
  FormModal,
  Input,
  Loaded,
  Modal,
  Notice,
  PageHeader,
  Person,
  Pill,
  Select,
  cap,
  fmtDay,
  fmtTime,
  money,
  useAction,
  useLoad,
} from "../components/ui.jsx";
import "./Hiring.css";

// Hiring: openings, and a board with one column for each stage the server
// names. A card opens the applicant: details, notes, the pay offered (only
// when the server sends it), the first-day checklist and the next step.

const STAGE_NAMES = {
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  accepted: "Starting",
  turned_down: "Turned down",
};
const stageName = (stage) => STAGE_NAMES[stage] || cap(stage);

const SOURCE_NAMES = { technician_app: "Technician app", manual: "Added by HR" };
const KIND_NAMES = { technician: "Technician", office: "Office" };
const KIND_OPTIONS = [
  { value: "office", label: "Office" },
  { value: "technician", label: "Technician" },
];

const nameOf = (person) => String(person?.name || "").trim() || "No name";

/** The calendar day of an instant in the country's clock, as "12 Dec". */
function shortDay(iso, timezone) {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone || "Asia/Qatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
  return fmtDay(day, { year: false });
}

function whenText(a, timezone) {
  if (a.employee_id) return "Staff file opened";
  if (a.stage === "accepted") {
    return a.expected_start ? `Starts ${fmtDay(a.expected_start, { year: false })}` : "Start day not set";
  }
  if (a.stage === "applied") {
    const day = shortDay(a.added_at, timezone);
    return `${a.source === "technician_app" ? "Signed up" : "Added"} ${day}`.trim();
  }
  const since = shortDay(a.stage_at, timezone);
  return since ? `${stageName(a.stage)} since ${since}` : stageName(a.stage);
}

function noteText(a, currency) {
  if (a.stage === "accepted" && a.onboarding_total) {
    return `Onboarding ${a.onboarding_done || 0} of ${a.onboarding_total} done`;
  }
  if (a.stage === "offer" && a.offer && (a.offer.basic || a.offer.allowances)) {
    return `Basic ${money(a.offer.basic, { currency })} · allowances ${money(a.offer.allowances, { currency })}`;
  }
  const notes = a.notes || [];
  if (notes.length) return notes[notes.length - 1].text || "";
  if (a.app_status) return `App account: ${String(a.app_status).toLowerCase()}`;
  return "";
}

// ------------------------------------------------------------------ forms --

/** "QAR 3,000 to 4,500 a month", or nothing when no range was set. */
function salaryRangeText(opening, currency) {
  const from = Number(opening?.salary_from) || 0;
  const to = Number(opening?.salary_to) || 0;
  if (!from && !to) return "";
  if (from && to && from !== to) return `${money(from, { currency })} to ${money(to, { currency }).replace(/^\D+/, "")} a month`;
  return `${from && !to ? "From " : !from && to ? "Up to " : ""}${money(from || to, { currency })} a month`;
}

function OpeningForm({ opening, canSetPay, currency, onClose, onSaved }) {
  const [form, setForm] = useState({
    title: opening?.title || "",
    team: opening?.team || "",
    kind: opening?.kind || "office",
    seats: String(opening?.seats || 1),
    salary_from: opening?.salary_from ? String(opening.salary_from) : "",
    salary_to: opening?.salary_to ? String(opening.salary_to) : "",
    note: opening?.note || "",
    status: opening?.status || "open",
  });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  // Only an HR manager sets what a job pays; nobody else sends it.
  const range = canSetPay ? { salary_from: form.salary_from || 0, salary_to: form.salary_to || 0 } : {};
  const save = async () => {
    if (opening) {
      await patch(`/hiring/openings/${opening.id}`, {
        title: form.title,
        team: form.team,
        seats: form.seats,
        note: form.note,
        status: form.status,
        ...range,
      });
    } else {
      await post("/hiring/openings", {
        title: form.title,
        team: form.team,
        kind: form.kind,
        seats: form.seats,
        note: form.note,
        ...range,
      });
    }
    await onSaved();
  };
  return (
    <FormModal
      title={opening ? "Change the opening" : "New opening"}
      onClose={onClose}
      onSubmit={save}
      submitLabel={opening ? "Save" : "Add opening"}
    >
      <Input label="Job title" value={form.title} onChange={set("title")} span={2} required maxLength={120} />
      <Input label="Team" value={form.team} onChange={set("team")} maxLength={80} />
      <Input label="Places" type="number" min={1} max={500} step={1} value={form.seats} onChange={set("seats")} />
      {canSetPay ? (
        <>
          <Input
            label={`Salary from, a month (${currency})`}
            type="number"
            min={0}
            step="any"
            value={form.salary_from}
            onChange={set("salary_from")}
          />
          <Input
            label={`Salary to, a month (${currency})`}
            hint="Seen by HR managers and head office only"
            type="number"
            min={0}
            step="any"
            value={form.salary_to}
            onChange={set("salary_to")}
          />
        </>
      ) : null}
      {opening ? (
        <Select
          label="Status"
          value={form.status}
          onChange={set("status")}
          options={[
            { value: "open", label: "Open" },
            { value: "closed", label: "Closed" },
          ]}
          span={2}
        />
      ) : (
        <Select label="Kind of job" value={form.kind} onChange={set("kind")} options={KIND_OPTIONS} span={2} />
      )}
      <Input label="Note" type="textarea" value={form.note} onChange={set("note")} span={2} maxLength={500} />
    </FormModal>
  );
}

function NewApplicantForm({ openings, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: "",
    opening_id: "",
    role: "",
    kind: "office",
    phone: "",
    email: "",
    nationality: "",
    note: "",
  });
  const [cv, setCv] = useState(null);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const open = openings.filter((o) => o.status === "open" || o.id === form.opening_id);
  const save = async () => {
    await sendForm("/hiring/applicants", { ...form, cv });
    await onSaved();
  };
  return (
    <FormModal title="Add an applicant" onClose={onClose} onSubmit={save} submitLabel="Add applicant">
      <Input label="Full name" value={form.name} onChange={set("name")} span={2} required maxLength={120} />
      <Select
        label="Opening"
        value={form.opening_id}
        onChange={set("opening_id")}
        options={[{ value: "", label: "No opening" }, ...open.map((o) => ({ value: o.id, label: o.title }))]}
        span={form.opening_id ? 2 : 1}
      />
      {form.opening_id ? null : <Select label="Kind of job" value={form.kind} onChange={set("kind")} options={KIND_OPTIONS} />}
      <Input
        label="Job"
        value={form.role}
        onChange={set("role")}
        span={2}
        maxLength={120}
        hint={form.opening_id ? "Leave empty to use the opening's title." : undefined}
      />
      <Input label="Phone" type="tel" value={form.phone} onChange={set("phone")} maxLength={40} />
      <Input label="Email" type="email" value={form.email} onChange={set("email")} maxLength={254} />
      <Input label="Nationality" value={form.nationality} onChange={set("nationality")} maxLength={80} />
      <FileInput label="CV" onChange={setCv} hint="A PDF or a picture, up to 5 MB." />
      <Input label="First note" type="textarea" value={form.note} onChange={set("note")} span={2} maxLength={1000} />
    </FormModal>
  );
}

function ApplicantForm({ applicant, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: applicant.name || "",
    role: applicant.role || "",
    phone: applicant.phone || "",
    email: applicant.email || "",
    nationality: applicant.nationality || "",
    expected_start: applicant.expected_start || "",
  });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const save = async () => {
    await patch(`/hiring/applicants/${applicant.id}`, form);
    await onSaved();
  };
  return (
    <FormModal title={`Change ${nameOf(applicant)}'s details`} onClose={onClose} onSubmit={save}>
      <Input label="Full name" value={form.name} onChange={set("name")} span={2} required maxLength={120} />
      <Input label="Job" value={form.role} onChange={set("role")} span={2} maxLength={120} />
      <Input label="Phone" type="tel" value={form.phone} onChange={set("phone")} maxLength={40} />
      <Input label="Email" type="email" value={form.email} onChange={set("email")} maxLength={254} />
      <Input label="Nationality" value={form.nationality} onChange={set("nationality")} maxLength={80} />
      <Input label="Expected first day" type="date" value={form.expected_start} onChange={set("expected_start")} />
    </FormModal>
  );
}

function OfferForm({ applicant, currency, onClose, onSaved }) {
  const [basic, setBasic] = useState(applicant.offer?.basic ? String(applicant.offer.basic) : "");
  const [allowances, setAllowances] = useState(applicant.offer?.allowances ? String(applicant.offer.allowances) : "");
  const save = async () => {
    await patch(`/hiring/applicants/${applicant.id}`, {
      offer: { basic: Number(basic) || 0, allowances: Number(allowances) || 0 },
    });
    await onSaved();
  };
  return (
    <FormModal title={`Pay offered to ${nameOf(applicant)}`} onClose={onClose} onSubmit={save} submitLabel="Save offer">
      <Input label={`Basic pay a month (${currency})`} type="number" min={0} step="any" value={basic} onChange={setBasic} />
      <Input
        label={`Allowances a month (${currency})`}
        type="number"
        min={0}
        step="any"
        value={allowances}
        onChange={setAllowances}
      />
    </FormModal>
  );
}

// ----------------------------------------------------------------- dialog --

/** The CV is fetched with the sign-in and opened in a new tab. */
function CvButton({ id }) {
  const action = useAction();
  const [link, setLink] = useState("");
  const made = useRef([]);
  useEffect(
    () => () => {
      // The new tab has read the file by then.
      const urls = made.current;
      setTimeout(() => urls.forEach((url) => URL.revokeObjectURL(url)), 60000);
    },
    []
  );
  const open = () =>
    action.run(async () => {
      const file = await fileUrl(id);
      made.current.push(file.url);
      const tab = window.open(file.url, "_blank");
      setLink(tab ? "" : file.url);
    });
  return (
    <span className="hr-row-actions" style={{ alignItems: "center" }}>
      <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={open} disabled={action.busy}>
        {action.busy ? "Opening…" : "View CV"}
      </button>
      {link ? (
        <a className="hr-link" href={link} target="_blank" rel="noreferrer">
          Open the CV
        </a>
      ) : null}
      {action.error ? <span className="hr-warn-text">{action.error}</span> : null}
    </span>
  );
}

function MoveTo({ applicant, stages, reload }) {
  const action = useAction();
  const [stage, setStage] = useState("");
  const others = stages.filter((s) => s !== applicant.stage);
  const move = () =>
    action.run(async () => {
      await patch(`/hiring/applicants/${applicant.id}`, { stage });
      setStage("");
      await reload();
    });
  return (
    <>
      <div className="hiring-inline">
        <Select
          label="Move to"
          value={stage}
          onChange={setStage}
          options={[{ value: "", label: "Pick a stage" }, ...others.map((s) => ({ value: s, label: stageName(s) }))]}
        />
        <button type="button" className="primary-btn" onClick={move} disabled={!stage || action.busy}>
          {action.busy ? "Moving…" : "Move"}
        </button>
      </div>
      {stage === "accepted" ? (
        <p className="hiring-inline-note">Starting opens the first-day checklist for this person.</p>
      ) : null}
      {action.error ? <Notice tone="red">{action.error}</Notice> : null}
    </>
  );
}

function Checklist({ applicant, canWrite, reload }) {
  const action = useAction();
  const tick = (step) =>
    action.run(async () => {
      await post(`/hiring/applicants/${applicant.id}/onboarding`, { key: step.key, done: !step.done });
      await reload();
    });
  return (
    <>
      <ul className="hr-checks">
        {applicant.onboarding.map((step) => (
          <li key={step.key}>
            <button
              type="button"
              className="hr-tick-btn"
              aria-pressed={Boolean(step.done)}
              aria-label={`${step.label}: ${step.done ? "done" : "not done"}`}
              disabled={!canWrite || action.busy}
              onClick={() => tick(step)}
            >
              <span className={`hr-tick ${step.done ? "hr-tick--ok" : "hr-tick--todo"}`}>✓</span>
            </button>
            <span>
              {step.label}
              {step.done && step.by ? <span className="hr-sub">Ticked by {step.by}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {action.error ? <Notice tone="red">{action.error}</Notice> : null}
    </>
  );
}

function StartForm({ applicant }) {
  const navigate = useNavigate();
  const action = useAction();
  const [day, setDay] = useState(applicant.expected_start || "");
  const open = (applicant.onboarding_total || 0) - (applicant.onboarding_done || 0);
  const start = () =>
    action.run(async () => {
      const answer = await post(`/hiring/applicants/${applicant.id}/start`, { start_date: day });
      navigate(`/staff/${answer.employee_id}`);
    });
  return (
    <>
      <div className="hiring-inline">
        <Input label="First working day" type="date" value={day} onChange={setDay} />
        <button type="button" className="primary-btn" onClick={start} disabled={!day || action.busy}>
          {action.busy ? "Opening…" : "Open staff file"}
        </button>
      </div>
      <p className="hiring-inline-note">
        {open > 0
          ? `${open} ${open === 1 ? "step is" : "steps are"} still open on the checklist. The staff file can be opened anyway.`
          : "This makes the person's staff file with this start day."}
      </p>
      {action.error ? <Notice tone="red">{action.error}</Notice> : null}
    </>
  );
}

function Notes({ applicant, canWrite, timezone, reload }) {
  const action = useAction();
  const [text, setText] = useState("");
  const notes = [...(applicant.notes || [])].reverse();
  const add = (e) => {
    e.preventDefault();
    action.run(async () => {
      await post(`/hiring/applicants/${applicant.id}/notes`, { text });
      setText("");
      await reload();
    });
  };
  return (
    <>
      {notes.length ? (
        <ul className="hiring-notes">
          {notes.map((note, i) => (
            <li key={`${note.at}-${i}`}>
              {note.text}
              <span className="hr-sub">{[note.by, fmtTime(note.at, timezone)].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No notes yet</Empty>
      )}
      {canWrite ? (
        <form className="hiring-note-form" onSubmit={add}>
          <Input label="Add a note" type="textarea" value={text} onChange={setText} maxLength={1000} rows={2} />
          <button type="submit" className="settlement-secondary-btn hr-btn-sm" disabled={!text.trim() || action.busy}>
            {action.busy ? "Saving…" : "Add note"}
          </button>
        </form>
      ) : null}
      {action.error ? <Notice tone="red">{action.error}</Notice> : null}
    </>
  );
}

function ApplicantDialog({ applicant, board, reload, onClose, onEdit, onOffer }) {
  const auth = useAuth();
  const timezone = auth.viewing?.timezone || undefined;
  const opening = (board.openings || []).find((o) => o.id === applicant.opening_id);
  const started = Boolean(applicant.employee_id);
  const onboarding = applicant.onboarding || [];
  const offer = applicant.offer;
  const tone = applicant.stage === "turned_down" ? "grey" : applicant.stage === "accepted" ? "green" : "blue";

  return (
    <Modal title={nameOf(applicant)} onClose={onClose} wide>
      <div className="hiring-dialog">
        <div className="hiring-top">
          <span className="hr-row-actions" style={{ alignItems: "center" }}>
            <Pill tone={tone}>{started ? "Started" : stageName(applicant.stage)}</Pill>
            <span className="hr-from">{SOURCE_NAMES[applicant.source] || cap(applicant.source)}</span>
          </span>
          <span className="hr-row-actions" style={{ alignItems: "center" }}>
            {applicant.cv ? <CvButton id={applicant.cv} /> : null}
            {auth.canWrite ? (
              <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={onEdit}>
                Change details
              </button>
            ) : null}
          </span>
        </div>

        <dl className="hr-fields">
          <Field label="Job" value={applicant.role || "Not set"} sub={KIND_NAMES[applicant.kind] || ""} />
          <Field label="Phone" value={applicant.phone || "Not given"} />
          <Field label="Email" value={applicant.email || "Not given"} />
          <Field label="Nationality" value={applicant.nationality || "Not given"} />
          <Field label="Opening" value={opening ? opening.title : "None"} />
          <Field
            label={applicant.source === "technician_app" ? "Signed up" : "Added"}
            value={fmtTime(applicant.added_at, timezone) || "Not known"}
          />
          <Field label="Expected first day" value={fmtDay(applicant.expected_start) || "Not set"} />
          <Field label="At this stage since" value={fmtTime(applicant.stage_at, timezone) || "Not known"} />
          {applicant.source === "technician_app" ? (
            <Field
              label="Technician app account"
              value={applicant.app_status || "Not known"}
              sub="Approved in the admin portal"
            />
          ) : null}
          {applicant.cv ? null : <Field label="CV" value="None on file" />}
        </dl>

        {started ? (
          <section className="hiring-section">
            <Notice tone="green">
              This person has started.{" "}
              <Link className="hr-link" to={`/staff/${applicant.employee_id}`}>
                Open the staff file
              </Link>
            </Notice>
          </section>
        ) : auth.canWrite ? (
          <section className="hiring-section">
            <MoveTo applicant={applicant} stages={board.stages || []} reload={reload} />
          </section>
        ) : null}

        {offer ? (
          <section className="hiring-section">
            <div className="hiring-section-head">
              <h3>Pay offered</h3>
              {auth.isManager ? (
                <button type="button" className="hr-link" onClick={onOffer}>
                  {offer.basic || offer.allowances ? "Change the offer" : "Set the offer"}
                </button>
              ) : null}
            </div>
            {offer.basic || offer.allowances ? (
              <dl className="hr-fields">
                <Field label="Basic pay a month" value={money(offer.basic, { currency: auth.currency })} />
                <Field label="Allowances a month" value={money(offer.allowances, { currency: auth.currency })} />
                <Field
                  label="Total a month"
                  value={money((Number(offer.basic) || 0) + (Number(offer.allowances) || 0), { currency: auth.currency })}
                />
              </dl>
            ) : (
              <Empty>No pay offered yet</Empty>
            )}
          </section>
        ) : null}

        {applicant.stage === "accepted" ? (
          <section className="hiring-section">
            <div className="hiring-section-head">
              <h3>First-day checklist</h3>
              {onboarding.length ? (
                <span className="hr-muted">
                  {applicant.onboarding_done || 0} of {applicant.onboarding_total || onboarding.length} done
                </span>
              ) : null}
            </div>
            {onboarding.length ? (
              <Checklist applicant={applicant} canWrite={auth.canWrite} reload={reload} />
            ) : (
              <Empty>No checklist for this person</Empty>
            )}
          </section>
        ) : null}

        {applicant.stage === "accepted" && !started && auth.canWrite ? (
          <section className="hiring-section">
            <StartForm applicant={applicant} />
          </section>
        ) : null}

        <section className="hiring-section">
          <div className="hiring-section-head">
            <h3>Notes</h3>
          </div>
          <Notes applicant={applicant} canWrite={auth.canWrite} timezone={timezone} reload={reload} />
        </section>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------- page --

function Board({ board, onOpen }) {
  const auth = useAuth();
  const timezone = auth.viewing?.timezone;
  const applicants = board.applicants || [];
  const stages = board.stages?.length ? board.stages : Object.keys(STAGE_NAMES);
  return (
    <div className="hr-board hiring-board" style={{ "--stages": stages.length }}>
      {stages.map((stage) => {
        const people = applicants.filter((a) => a.stage === stage);
        return (
          <div key={stage} className="hr-col hiring-col">
            <div className="hr-col-head">
              {stageName(stage)}
              <span className="hr-panel-count">{people.length}</span>
            </div>
            {people.length ? (
              people.map((a) => {
                const note = noteText(a, auth.currency);
                return (
                  <button key={a.id} type="button" className="hr-card hiring-card" onClick={() => onOpen(a.id)}>
                    <Person name={nameOf(a)} sub={a.role || KIND_NAMES[a.kind] || ""} size={32} />
                    {note ? <span className="hr-sub hiring-card-note">{note}</span> : null}
                    {stage === "accepted" && a.onboarding_total ? (
                      <span className="hr-progress" role="img" aria-label={note}>
                        <i style={{ width: `${((a.onboarding_done || 0) / a.onboarding_total) * 100}%` }} />
                      </span>
                    ) : null}
                    <span className="hr-card-foot">
                      <span className="hr-sub" style={{ marginTop: 0 }}>
                        {whenText(a, timezone)}
                      </span>
                      <span className="hr-from">{SOURCE_NAMES[a.source] || cap(a.source)}</span>
                    </span>
                  </button>
                );
              })
            ) : (
              <Empty>Nobody here</Empty>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Openings({ openings, canWrite, currency, onEdit }) {
  if (!openings.length) {
    return (
      <div className="hr-openings">
        <div className="hr-opening">
          <span className="hr-muted">No openings yet</span>
        </div>
      </div>
    );
  }
  // Open jobs first.
  const sorted = [...openings].sort((a, b) => Number(a.status !== "open") - Number(b.status !== "open"));
  return (
    <div className="hr-openings">
      {sorted.map((o) => (
        <div key={o.id} className="hr-opening">
          <span className="hiring-opening-text">
            <span className="hr-strong">{o.title}</span>
            <span className="hr-sub">
              {o.filled || 0} of {o.seats || 1} {Number(o.seats) === 1 ? "place" : "places"} filled
              {o.team ? ` · ${o.team}` : ""}
            </span>
            {salaryRangeText(o, currency) ? <span className="hr-sub">{salaryRangeText(o, currency)}</span> : null}
          </span>
          {o.status === "open" ? <Pill tone={o.filled ? "green" : "grey"}>Open</Pill> : <Pill tone="grey">Closed</Pill>}
          {canWrite ? (
            <button type="button" className="hr-link" onClick={() => onEdit(o)}>
              Change
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function Hiring() {
  const auth = useAuth();
  const state = useLoad(() => get("/hiring"), [auth.viewing?.code]);
  // One dialog at a time: { type, id?, opening? }.
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const board = state.data;
  const applicant = dialog?.id ? (board?.applicants || []).find((a) => a.id === dialog.id) : null;
  const backToApplicant = () => setDialog({ type: "applicant", id: dialog.id });

  return (
    <div className="hr-page">
      <PageHeader
        title="Hiring"
        subtitle="From applicant to first day. Technicians who sign up in the technician app arrive here by themselves."
      >
        {auth.canWrite && board ? (
          <>
            <button type="button" className="settlement-secondary-btn" onClick={() => setDialog({ type: "opening" })}>
              New opening
            </button>
            <button type="button" className="primary-btn" onClick={() => setDialog({ type: "new" })}>
              Add an applicant
            </button>
          </>
        ) : null}
      </PageHeader>

      {state.error && state.data ? (
        <Notice tone="red">
          {state.error.message}{" "}
          <button type="button" className="hr-link" onClick={state.reload}>
            Try again
          </button>
        </Notice>
      ) : null}

      <Loaded state={state}>
        {(data) => (
          <>
            <Openings
              openings={data.openings || []}
              canWrite={auth.canWrite}
              currency={auth.currency}
              onEdit={(opening) => setDialog({ type: "opening", opening })}
            />
            <Board board={data} onOpen={(id) => setDialog({ type: "applicant", id })} />
            <div className="hr-note-box">
              <span>
                <strong>Starting opens a first-day checklist for the person:</strong> contract, document scans, medical,
                bank account and what they are given. Open the staff file from the checklist when they start. A
                technician&rsquo;s app account is approved in the admin portal, not here. People who started or were
                turned down leave the board after 60 days.
              </span>
            </div>
          </>
        )}
      </Loaded>

      {dialog?.type === "opening" ? (
        <OpeningForm
          opening={dialog.opening}
          canSetPay={auth.isManager}
          currency={auth.currency}
          onClose={close}
          onSaved={async () => {
            await state.reload();
            close();
          }}
        />
      ) : null}
      {dialog?.type === "new" && board ? (
        <NewApplicantForm
          openings={board.openings || []}
          onClose={close}
          onSaved={async () => {
            await state.reload();
            close();
          }}
        />
      ) : null}
      {dialog?.type === "applicant" && applicant ? (
        <ApplicantDialog
          applicant={applicant}
          board={board}
          reload={state.reload}
          onClose={close}
          onEdit={() => setDialog({ type: "edit", id: applicant.id })}
          onOffer={() => setDialog({ type: "offer", id: applicant.id })}
        />
      ) : null}
      {dialog?.type === "edit" && applicant ? (
        <ApplicantForm
          applicant={applicant}
          onClose={backToApplicant}
          onSaved={async () => {
            await state.reload();
            backToApplicant();
          }}
        />
      ) : null}
      {dialog?.type === "offer" && applicant ? (
        <OfferForm
          applicant={applicant}
          currency={auth.currency}
          onClose={backToApplicant}
          onSaved={async () => {
            await state.reload();
            backToApplicant();
          }}
        />
      ) : null}
    </div>
  );
}

export default Hiring;
