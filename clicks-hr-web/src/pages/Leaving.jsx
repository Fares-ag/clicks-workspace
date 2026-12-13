import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
  Avatar,
  Confirm,
  Empty,
  Field,
  FormModal,
  Input,
  Loaded,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Person,
  Pill,
  Select,
  Tabs,
  fmtDay,
  fmtMonth,
  money,
  useAction,
  useLoad,
} from "../components/ui.jsx";
import { days } from "../components/shared.jsx";

// Leaving: one checklist per person on the way out, and the people who have
// left. Some lines tick themselves from the other systems (the van, cash,
// money requests, the app login, the final pay); the rest HR ticks by hand.
// End-of-service figures are shown only to roles that may see pay.

const safeName = (name) => String(name || "").trim() || "—";
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const plainLink = { color: "inherit", textDecoration: "none" };

/** Today's day in the country being looked at, as "YYYY-MM-DD". */
function todayIn(timezone) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/** The final pay line names its payroll as "2026-12": write the month out. */
const detailOf = (step) =>
  step.key === "final_pay"
    ? String(step.detail || "").replace(/\b\d{4}-(0[1-9]|1[0-2])\b/g, (month) => fmtMonth(month))
    : step.detail;

/** Start a leaving (with a person picker), or change the last day of one. */
function LeavingForm({ person = null, onClose, onSaved }) {
  const state = useLoad(async () => (person ? { staff: [] } : get("/staff")), []);
  const [form, setForm] = React.useState({
    employee_id: person?.id || "",
    last_working_day: person?.last_working_day || "",
    reason: person?.reason || "",
  });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const title = person ? `Change ${safeName(person.name)}'s leaving` : "Start a leaving";

  if (!state.data) {
    return (
      <Modal title={title} onClose={onClose}>
        <Loaded state={state}>{() => null}</Loaded>
      </Modal>
    );
  }

  const staff = (state.data.staff || []).filter((s) => s.status !== "leaving" && s.status !== "left");
  const save = async () => {
    const answer = await post(`/staff/${form.employee_id}/leaving`, {
      last_working_day: form.last_working_day,
      reason: form.reason.trim(),
    });
    onSaved(answer?.person?.id || form.employee_id);
  };

  return (
    <FormModal title={title} onClose={onClose} onSubmit={save} submitLabel={person ? "Save" : "Start the leaving"}>
      {person ? null : (
        <Select
          label="Person"
          span={2}
          required
          value={form.employee_id}
          onChange={set("employee_id")}
          options={[
            { value: "", label: staff.length ? "Pick the person" : "Nobody to pick" },
            ...staff.map((s) => ({ value: s.id, label: `${safeName(s.name)}${s.staff_no ? ` · ${s.staff_no}` : ""}` })),
          ]}
        />
      )}
      <Input
        label="Last working day"
        type="date"
        required
        value={form.last_working_day}
        onChange={set("last_working_day")}
        hint="Their final pay goes into that month's payroll."
      />
      <Input label="Reason" maxLength={300} value={form.reason} onChange={set("reason")} hint="Resigned, contract ended…" />
    </FormModal>
  );
}

/** One person who is leaving: who they are, the checklist, end of service. */
function Leaver({ person, canSeePay, tick, onTick, onAsk }) {
  const auth = useAuth();
  const m = (value) => money(value, { currency: auth.currency, decimals: 2 });
  const name = safeName(person.name);
  const list = person.checklist || [];
  const done = list.filter((step) => step.done).length;
  const eos = person.end_of_service || null;
  const lastDay = person.last_working_day || "";
  const ahead = Boolean(lastDay) && lastDay > todayIn(auth.viewing?.timezone);

  const checklist = (
    <Panel
      title="Checklist"
      count={`${done} of ${list.length}`}
      action={
        auth.canWrite ? (
          <button type="button" className="primary-btn hr-btn-sm" onClick={() => onAsk("close")}>
            Close the file
          </button>
        ) : null
      }
    >
      {tick.error ? <Notice tone="red">{tick.error}</Notice> : null}
      {list.length ? (
        list.map((step) => {
          const byHand = !step.auto && auth.canWrite;
          const warn = step.auto && !step.done;
          const tone = step.done ? "hr-tick--ok" : warn ? "hr-tick--warn" : "hr-tick--todo";
          const mark = <span className={`hr-tick ${tone}`}>{step.done ? "✓" : warn ? "!" : ""}</span>;
          return (
            <div key={step.key} className="hr-task">
              {byHand ? (
                <button
                  type="button"
                  className="hr-tick-btn"
                  disabled={tick.busy}
                  aria-pressed={Boolean(step.done)}
                  aria-label={step.label}
                  onClick={() => onTick(step)}
                >
                  {mark}
                </button>
              ) : (
                mark
              )}
              <span>
                <span className="hr-strong">{step.label}</span>
                {step.detail ? (
                  <span className="hr-sub" style={warn ? { color: "#b54708" } : undefined}>
                    {detailOf(step)}
                  </span>
                ) : null}
              </span>
              {step.auto ? (
                step.from ? (
                  <span className="hr-from">From {step.from}</span>
                ) : (
                  <span />
                )
              ) : byHand ? (
                <button type="button" className="hr-link" disabled={tick.busy} onClick={() => onTick(step)}>
                  {step.done ? "Undo" : "Mark done"}
                </button>
              ) : (
                <span />
              )}
            </div>
          );
        })
      ) : (
        <Empty>No checklist lines for this person.</Empty>
      )}
      {ahead ? (
        <p className="hr-sub" style={{ margin: "12px 0 0" }}>
          The file can be closed after the last working day, {fmtDay(lastDay)}.
        </p>
      ) : null}
    </Panel>
  );

  return (
    <>
      <Panel>
        <div className="hr-header" style={{ alignItems: "center" }}>
          <div className="hr-profile">
            <Avatar name={name} size={56} />
            <div>
              <h2 className="hr-profile-name" style={{ fontSize: 20, lineHeight: "28px" }}>
                <Link to={`/staff/${person.id}`} style={plainLink}>
                  {name}
                </Link>
              </h2>
              <div className="hr-profile-meta">
                <Pill tone="amber">Leaving</Pill>
                {person.job_title ? <span>{person.job_title}</span> : null}
                <span className="hr-dot-sep">Last day {fmtDay(lastDay) || "not set"}</span>
              </div>
            </div>
          </div>
          <dl className="hr-fields" style={{ "--cols": 3, minWidth: 560 }}>
            <Field label="Started" value={fmtDay(person.start_date) || "Not on file"} />
            <Field label="Reason" value={person.reason || "Not recorded"} />
            <Field label="Service" value={person.service || "—"} />
          </dl>
        </div>
        {auth.canWrite ? (
          <div className="hr-row-actions" style={{ marginTop: 16 }}>
            <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => onAsk("change")}>
              Change the last day or reason
            </button>
            <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => onAsk("cancel")}>
              Cancel the leaving
            </button>
          </div>
        ) : null}
      </Panel>

      {canSeePay ? (
        <div className="hr-grid hr-grid--main-side">
          {checklist}
          <div className="hr-stack">
            <Panel title="End of service">
              {eos ? (
                <>
                  <ul className="hr-calc">
                    <li>
                      <span className="hr-muted">Last basic salary</span>
                      <span className="hr-num">{m(eos.basic)}</span>
                    </li>
                    <li>
                      <span className="hr-muted">Service</span>
                      <span className="hr-num">{person.service || `${eos.years} years`}</span>
                    </li>
                    <li>
                      <span className="hr-muted">For each year of service</span>
                      <span className="hr-num">{m(eos.per_year)}</span>
                    </li>
                    <li>
                      <span className="hr-muted">End of service</span>
                      <span className="hr-num">{eos.qualifies ? m(eos.gratuity) : "None: under one year of service"}</span>
                    </li>
                    <li>
                      <span className="hr-muted">{days(Math.round((Number(eos.leave_days) || 0) * 100) / 100)} of annual leave not taken</span>
                      <span className="hr-num">{m(eos.leave_pay)}</span>
                    </li>
                    <li className="total">
                      <span>Total due</span>
                      <span className="hr-num">{m(eos.total)}</span>
                    </li>
                  </ul>
                  <p className="hr-sub" style={{ margin: "8px 0 0" }}>
                    Paid with the final pay in the {fmtMonth(lastDay.slice(0, 7))} payroll.{" "}
                    <Link to="/payroll" className="hr-link">
                      Open payroll
                    </Link>
                  </p>
                </>
              ) : (
                <p className="hr-sub" style={{ margin: 0 }}>
                  {lastDay
                    ? "There is no salary on this staff file, so end of service cannot be worked out yet."
                    : "Set the last working day first."}
                </p>
              )}
              {auth.isManager ? (
                <button
                  type="button"
                  className="settlement-secondary-btn hr-btn-sm"
                  style={{ marginTop: 14 }}
                  onClick={() => onAsk("statement")}
                >
                  End of service statement
                </button>
              ) : null}
            </Panel>
          </div>
        </div>
      ) : (
        checklist
      )}
    </>
  );
}

function Leaving() {
  const auth = useAuth();
  const navigate = useNavigate();
  const state = useLoad(() => get("/leaving"), []);
  const tick = useAction();
  const [picked, setPicked] = React.useState("");
  // { kind: "start" | "change" | "cancel" | "close" | "statement", person }
  const [dialog, setDialog] = React.useState(null);
  const close = () => setDialog(null);

  const setPerson = (person) => {
    if (!person || !state.data) return;
    state.setData({ ...state.data, leaving: (state.data.leaving || []).map((p) => (p.id === person.id ? person : p)) });
  };
  const onTick = (person, step) =>
    tick.run(async () => {
      const answer = await post(`/staff/${person.id}/leaving/check`, { key: step.key, done: !step.done });
      setPerson(answer.person);
    });

  const who = dialog?.person || null;
  const whoName = safeName(who?.name);
  const openLines = who ? (who.checklist || []).filter((step) => !step.done).length : 0;

  return (
    <div className="hr-page">
      <PageHeader title="Leaving" subtitle="One checklist per person, so nothing is missed on the way out.">
        {auth.canWrite ? (
          <button type="button" className="primary-btn" onClick={() => setDialog({ kind: "start", person: null })}>
            Start a leaving
          </button>
        ) : null}
      </PageHeader>

      <Loaded state={state}>
        {(data) => {
          const leaving = data.leaving || [];
          const left = data.left || [];
          const person = leaving.find((p) => p.id === picked) || leaving[0] || null;
          return (
            <>
              {leaving.length > 1 ? (
                <Tabs
                  active={person.id}
                  tabs={leaving.map((p) => ({
                    key: p.id,
                    label: safeName(p.name),
                    count: `${p.done ?? 0}/${(p.checklist || []).length}`,
                    onClick: () => {
                      tick.setError("");
                      setPicked(p.id);
                    },
                  }))}
                />
              ) : null}

              {person ? (
                <Leaver
                  key={person.id}
                  person={person}
                  canSeePay={Boolean(data.can_see_pay)}
                  tick={tick}
                  onTick={(step) => onTick(person, step)}
                  onAsk={(kind) => setDialog({ kind, person })}
                />
              ) : (
                <Panel>
                  <Empty>Nobody is leaving.</Empty>
                </Panel>
              )}

              <Panel pad={false} title="People who have left" count={left.length}>
                {left.length ? (
                  <div className="hr-table-wrap">
                    <table className="hr-table">
                      <thead>
                        <tr>
                          <th>Person</th>
                          <th>Staff no</th>
                          <th>Started</th>
                          <th>Last day</th>
                          <th>Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {left.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <Link to={`/staff/${p.id}`} style={plainLink}>
                                <Person name={safeName(p.name)} sub={p.job_title} size={30} />
                              </Link>
                            </td>
                            <td>{p.staff_no || <span className="hr-muted">—</span>}</td>
                            <td>{fmtDay(p.start_date) || <span className="hr-muted">—</span>}</td>
                            <td>{fmtDay(p.last_working_day) || <span className="hr-muted">—</span>}</td>
                            <td>{p.reason || <span className="hr-muted">Not recorded</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>Nobody has left yet.</Empty>
                )}
              </Panel>
            </>
          );
        }}
      </Loaded>

      {dialog?.kind === "start" || dialog?.kind === "change" ? (
        <LeavingForm
          person={who}
          onClose={close}
          onSaved={async (id) => {
            close();
            tick.setError("");
            setPicked(id);
            await state.reload();
          }}
        />
      ) : null}
      {dialog?.kind === "cancel" ? (
        <Confirm
          danger
          title={`Cancel ${whoName}'s leaving?`}
          confirmLabel="Yes, cancel the leaving"
          onClose={close}
          onConfirm={async () => {
            await post(`/staff/${who.id}/leaving/cancel`);
            close();
            await state.reload();
          }}
        >
          {whoName} goes back to working as normal. The last working day, the reason and the lines ticked on this
          checklist are cleared.
        </Confirm>
      ) : null}
      {dialog?.kind === "close" ? (
        <Confirm
          title={`Close ${whoName}'s file?`}
          confirmLabel="Close the file"
          onClose={close}
          onConfirm={async () => {
            await post(`/staff/${who.id}/leaving/complete`);
            close();
            await state.reload();
          }}
        >
          {openLines
            ? `${count(openLines, "line is", "lines are")} still open on the checklist. `
            : "Every line on the checklist is done. "}
          {whoName} moves to the people who have left. This cannot be undone here.
        </Confirm>
      ) : null}
      {dialog?.kind === "statement" ? (
        <Confirm
          title="Issue the end of service statement?"
          confirmLabel="Issue the statement"
          onClose={close}
          onConfirm={async () => {
            const answer = await post(`/staff/${who.id}/letters`, { type: "end_of_service" });
            navigate(`/letters/${answer.letter.id}`);
          }}
        >
          It is issued for {whoName} with its own reference number, on the company letterhead, and kept with their
          letters.
        </Confirm>
      ) : null}
    </div>
  );
}

export default Leaving;
