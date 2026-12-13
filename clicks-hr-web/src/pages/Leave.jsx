import React, { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { get, post } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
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
  SummaryCard,
  Tabs,
  cap,
  fmtDay,
  fmtMonth,
  fmtTime,
  useLoad,
} from "../components/ui.jsx";
import { LEAVE_NAMES, LeavePill, days } from "../components/shared.jsx";
import { AllLeave, Balances } from "./LeaveLists.jsx";
import "./Leave.css";

// Leave: who is off, who asked, and the month's calendar. A request takes two
// steps: HR records the line manager's answer, then approves.

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TYPE_OPTIONS = ["annual", "sick", "emergency", "unpaid"].map((value) => ({ value, label: LEAVE_NAMES[value] }));
const STATUS_NAMES = {
  requested: "Waiting for the line manager",
  manager_approved: "Waiting for HR",
  approved: "Approved",
  refused: "Refused",
  cancelled: "Withdrawn",
};
const STATUS_TONES = { requested: "amber", manager_approved: "amber", approved: "green", refused: "red", cancelled: "grey" };
const STEP_NAMES = {
  manager_approve: "Line manager agreed",
  approve: "Approved by HR",
  refuse: "Refused",
  cancel: "Withdrawn",
};
const OPEN = ["requested", "manager_approved"];
const HOLDING = ["requested", "manager_approved", "approved"];

const pad = (n) => String(n).padStart(2, "0");
const nameOf = (row) => String(row?.name || "").trim() || "No name";
const typeName = (type) => LEAVE_NAMES[type] || cap(type);
const weekdayOf = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();

function daysIn(month) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function shiftMonth(month, by) {
  const [y, m] = month.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}`;
}

/** Calendar days from the first to the last day, both counted. */
function countDays(from, to) {
  if (!from || !to || to < from) return 0;
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000) + 1;
}

/** "22 Dec to 4 Jan 2027". */
function range(from, to) {
  if (!from || !to || from === to) return fmtDay(from || to);
  return `${fmtDay(from, { year: from.slice(0, 4) !== to.slice(0, 4) })} to ${fmtDay(to)}`;
}

const usesBalance = (type) => type === "annual" || type === "emergency";

function balanceText(type, balance) {
  if (!balance) return "";
  if (type === "sick") return `${days(balance.sick_this_year || 0)} of sick leave this year`;
  if (type === "unpaid") return "Not taken from the balance";
  const left = Number(balance.left) || 0;
  const text = left < 0 ? `${days(-left)} over the balance` : `${days(left)} left`;
  return balance.known ? text : `${text} · no start date on file`;
}

function findLeave(data, id) {
  return [...(data.waiting || []), ...(data.calendar || []), ...(data.off_today || [])].find((l) => l.id === id) || null;
}

// --------------------------------------------------------------- calendar --

function Calendar({ data, onOpen }) {
  const count = daysIn(data.month);
  const first = `${data.month}-01`;
  const last = `${data.month}-${pad(count)}`;
  const holidays = new Map((data.holidays || []).map((h) => [h.day, h.name]));
  const off = data.weekly_days_off || [];
  const columns = Array.from({ length: count }, (_, i) => {
    const day = `${data.month}-${pad(i + 1)}`;
    const weekday = weekdayOf(day);
    const marks = `${off.includes(weekday) ? " weekend" : ""}${holidays.has(day) ? " holiday" : ""}${
      day === data.today ? " today" : ""
    }`;
    return { number: i + 1, day, weekday: WEEKDAYS[weekday], marks, holiday: holidays.get(day) || "" };
  });

  // One row per person, with every leave of theirs that touches the month.
  const byPerson = new Map();
  for (const leave of data.calendar || []) {
    if (!leave.from || !leave.to) continue;
    if (!byPerson.has(leave.employee_id)) {
      byPerson.set(leave.employee_id, { id: leave.employee_id, name: nameOf(leave), team: leave.team || "", leaves: [] });
    }
    byPerson.get(leave.employee_id).leaves.push(leave);
  }
  const rows = [...byPerson.values()].sort((a, b) => a.name.localeCompare(b.name));
  const dayNumber = (day) => Number(day.slice(8, 10));

  return (
    <>
      <div className="hr-table-wrap">
        <div
          className="hr-cal leave-cal"
          role="group"
          aria-label={`Leave in ${fmtMonth(data.month)}`}
          style={{ gridTemplateColumns: `188px repeat(${count}, minmax(0, 1fr))` }}
        >
          <div className="hr-cal-head leave-cal-month">{fmtMonth(data.month)}</div>
          {columns.map((c) => (
            <div key={c.day} className={`hr-cal-head${c.marks}`} title={c.holiday || undefined}>
              {c.number}
              <small>{c.weekday}</small>
            </div>
          ))}
          {rows.map((row) => (
            <React.Fragment key={row.id}>
              <div className="hr-cal-name">
                <span className="hr-strong">{row.name}</span>
                <span className="hr-sub">{row.team}</span>
              </div>
              {columns.map((c) => {
                const leave = row.leaves.find((l) => (l.from < first ? first : l.from) === c.day);
                let bar = null;
                if (leave) {
                  const end = leave.to > last ? last : leave.to;
                  const width = dayNumber(end) - c.number + 1;
                  const approved = leave.status === "approved";
                  const label = approved ? typeName(leave.type) : "Asked for";
                  const about = `${row.name}: ${typeName(leave.type)} leave, ${range(leave.from, leave.to)}, ${days(leave.days)}${
                    approved ? "" : ", waiting for approval"
                  }`;
                  bar = (
                    <button
                      type="button"
                      className={`hr-cal-bar hr-cal-bar--${approved ? leave.type : "requested"}`}
                      style={{ left: 2, width: `calc(${width * 100}% + ${width - 1}px - 4px)` }}
                      title={about}
                      aria-label={about}
                      onClick={() => onOpen(leave.id)}
                    >
                      {width >= 3 ? label : ""}
                    </button>
                  );
                }
                return (
                  <div key={c.day} className={`hr-cal-cell${c.marks}`}>
                    {bar}
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      {rows.length ? null : <Empty>Nobody has leave in {fmtMonth(data.month)}</Empty>}
    </>
  );
}

// ---------------------------------------------------------------- dialogs --

const DECISIONS = {
  manager_approve: {
    title: "The line manager's answer",
    submit: "Manager agreed",
    text: "Record that the person's line manager agreed. HR approves the leave after this.",
    noteLabel: "Note",
    noteHint: "Who agreed and how, if it helps later.",
  },
  approve: {
    title: "Approve the leave",
    submit: "Approve",
    text: "Approving puts the leave on the calendar and sets how its days are paid.",
    noteLabel: "Note",
  },
  refuse: {
    title: "Refuse the leave",
    submit: "Refuse",
    text: "The person does not get these days off.",
    noteLabel: "Why it is refused",
    required: true,
    danger: true,
  },
  cancel: {
    title: "Withdraw the leave",
    submit: "Withdraw leave",
    text: "The leave comes off the calendar and no days are taken from the balance.",
    noteLabel: "Note",
    danger: true,
  },
};

function DecisionForm({ leave, action, onClose, onSaved }) {
  const [note, setNote] = useState("");
  const kind = DECISIONS[action];
  const save = async () => {
    await post(`/leave/${leave.id}/decision`, { action, note });
    await onSaved();
  };
  const over =
    action === "approve" && usesBalance(leave.type) && leave.balance && Number(leave.days) > Number(leave.balance.left);
  return (
    <FormModal title={kind.title} onClose={onClose} onSubmit={save} submitLabel={kind.submit} danger={Boolean(kind.danger)}>
      <p className="hr-confirm-text leave-wide">
        <strong>{nameOf(leave)}</strong>: {typeName(leave.type).toLowerCase()} leave, {range(leave.from, leave.to)},{" "}
        {days(leave.days)}. {kind.text}
        {action === "approve" && leave.type === "sick"
          ? " Sick days are split into full pay, half pay and unpaid by the leave rules."
          : ""}
      </p>
      {over ? (
        <div className="leave-wide">
          <Notice tone="amber">
            This is more than the {days(leave.balance.left)} the person has left.
          </Notice>
        </div>
      ) : null}
      <Input
        label={kind.noteLabel}
        type="textarea"
        value={note}
        onChange={setNote}
        span={2}
        maxLength={300}
        required={Boolean(kind.required)}
        hint={kind.noteHint}
      />
    </FormModal>
  );
}

function LeaveDialog({ leave, canWrite, timezone, onClose, onDecide }) {
  const decisions = leave.decisions || [];
  const approved = leave.status === "approved";
  return (
    <Modal title={`${nameOf(leave)}: ${typeName(leave.type).toLowerCase()} leave`} onClose={onClose} wide>
      <div className="leave-dialog">
        <dl className="hr-fields">
          <Field label="Person" value={nameOf(leave)} sub={[leave.job_title, leave.team].filter(Boolean).join(" · ")} />
          <Field label="Days off" value={range(leave.from, leave.to)} sub={days(leave.days)} />
          <Field
            label="Status"
            value={<Pill tone={STATUS_TONES[leave.status] || "grey"}>{STATUS_NAMES[leave.status] || cap(leave.status)}</Pill>}
          />
          <Field label="Kind of leave" value={<LeavePill type={leave.type} />} />
          <Field label="Reason" value={leave.reason || "None given"} />
          <Field label="Entered by" value={leave.entered_by || "Not known"} />
          {approved ? (
            <Field
              label="How the days are paid"
              value={
                [
                  leave.paid_days ? `${days(leave.paid_days)} full pay` : "",
                  leave.half_paid_days ? `${days(leave.half_paid_days)} half pay` : "",
                  leave.unpaid_days ? `${days(leave.unpaid_days)} unpaid` : "",
                ]
                  .filter(Boolean)
                  .join(" · ") || "Not set"
              }
            />
          ) : null}
          {leave.balance ? <Field label="Balance" value={balanceText(leave.type, leave.balance)} /> : null}
        </dl>

        <section className="leave-section">
          <h3>What happened</h3>
          {decisions.length ? (
            <ul className="hr-list">
              {decisions.map((d, i) => (
                <li key={`${d.at}-${i}`}>
                  <span>
                    <span className="hr-strong">{STEP_NAMES[d.step] || cap(d.step)}</span>
                    {d.note ? <span className="hr-sub">{d.note}</span> : null}
                  </span>
                  <span className="hr-sub" style={{ marginTop: 0, textAlign: "end" }}>
                    {[d.by, fmtTime(d.at, timezone)].filter(Boolean).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing yet: the line manager has not answered</Empty>
          )}
        </section>

        {canWrite && HOLDING.includes(leave.status) ? (
          <div className="leave-dialog-foot">
            <button type="button" className="settlement-secondary-btn" onClick={() => onDecide("cancel")}>
              Withdraw leave
            </button>
            {OPEN.includes(leave.status) ? (
              <button type="button" className="settlement-secondary-btn" onClick={() => onDecide("refuse")}>
                Refuse
              </button>
            ) : null}
            {leave.status === "requested" ? (
              <button type="button" className="primary-btn" onClick={() => onDecide("manager_approve")}>
                Manager agreed
              </button>
            ) : null}
            {leave.status === "manager_approved" ? (
              <button type="button" className="primary-btn" onClick={() => onDecide("approve")}>
                Approve
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/** The person's balance and the leave they already hold, once a person is picked. */
function PersonBalance({ state, employeeId, form, today }) {
  if (!employeeId) return null;
  const current = state.data && state.data.id === employeeId ? state.data : null;
  if (!current) {
    if (state.error && !state.loading) return <Notice tone="red">{state.error.message}</Notice>;
    return <Notice>Loading the balance…</Notice>;
  }
  const b = current.balance;
  const held = (current.leave || []).filter((l) => HOLDING.includes(l.status) && l.to >= today);
  const asked = countDays(form.from, form.to);
  const over = b && usesBalance(form.type) && asked > Number(b.left);
  return (
    <Notice tone={over ? "amber" : "blue"}>
      {b ? (
        <>
          <strong>
            {Number(b.left) < 0
              ? `${days(-Number(b.left))} over the annual leave balance`
              : `${days(Number(b.left) || 0)} of annual leave left`}
          </strong>
          : {Number(b.earned) || 0} earned, {Number(b.taken) || 0} taken
          {b.waiting ? `, ${days(b.waiting)} waiting for approval` : ""}. Sick leave this year: {days(b.sick_this_year || 0)}.
          {b.known ? "" : " No start date on file, so only the opening days are counted."}
        </>
      ) : (
        "No balance for this person."
      )}
      {over ? ` This request is ${days(asked)}, more than the days left.` : ""}
      {held.length ? (
        <span className="leave-line">
          Leave already entered: {held.map((l) => `${range(l.from, l.to)} (${typeName(l.type).toLowerCase()})`).join(", ")}.
        </span>
      ) : null}
    </Notice>
  );
}

function NewLeaveForm({ today, onClose, onSaved }) {
  const staff = useLoad(() => get("/staff"), []);
  const [find, setFind] = useState("");
  const [form, setForm] = useState({ employee_id: "", type: "annual", from: "", to: "", reason: "" });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  // The balance of the person picked. If another person is picked while an
  // answer is on its way, that load fetches the newer pick, so the answer that
  // lands last is always for the person shown.
  const wanted = useRef("");
  wanted.current = form.employee_id;
  const person = useLoad(async () => {
    let id = wanted.current;
    let answer = null;
    while (id) {
      answer = await get(`/leave/person/${id}`);
      if (wanted.current === id) break;
      id = wanted.current;
    }
    return id ? { id, ...answer } : null;
  }, [form.employee_id]);

  const everyone = (staff.data?.staff || []).filter((p) => p.status !== "left");
  const words = find.trim().toLowerCase();
  const matches = everyone.filter(
    (p) =>
      p.id === form.employee_id ||
      !words ||
      [p.name, p.name_ar, p.staff_no, p.job_title, p.team, p.phone].some((v) => String(v || "").toLowerCase().includes(words))
  );
  const options = [
    { value: "", label: staff.loading && !staff.data ? "Loading staff…" : "Pick a person" },
    ...matches.map((p) => ({
      value: p.id,
      label: [nameOf(p), p.job_title, p.staff_no].filter(Boolean).join(" · "),
    })),
  ];
  const asked = countDays(form.from, form.to);

  const save = async () => {
    await post("/leave", form);
    await onSaved();
  };

  return (
    <FormModal title="New leave request" onClose={onClose} onSubmit={save} submitLabel="Add request">
      {staff.error ? (
        <div className="leave-wide">
          <Notice tone="red">
            {staff.error.message}{" "}
            <button type="button" className="hr-link" onClick={staff.reload}>
              Try again
            </button>
          </Notice>
        </div>
      ) : null}
      <Input
        label="Find a person"
        type="search"
        value={find}
        onChange={setFind}
        placeholder="Name, staff number, job or team"
        span={2}
      />
      <Select
        label="Person"
        value={form.employee_id}
        onChange={set("employee_id")}
        options={options}
        span={2}
        required
        hint={
          staff.data
            ? words
              ? `${matches.length} of ${everyone.length} match`
              : `${everyone.length} ${everyone.length === 1 ? "person" : "people"}`
            : undefined
        }
      />
      {form.employee_id ? (
        <div className="leave-wide">
          <PersonBalance state={person} employeeId={form.employee_id} form={form} today={today} />
        </div>
      ) : null}
      <Select label="Kind of leave" value={form.type} onChange={set("type")} options={TYPE_OPTIONS} span={2} />
      <Input label="First day" type="date" value={form.from} onChange={set("from")} required />
      <Input
        label="Last day"
        type="date"
        value={form.to}
        onChange={set("to")}
        min={form.from || undefined}
        required
        hint={asked ? `${days(asked)}, every calendar day counted` : undefined}
      />
      <Input label="Reason" type="textarea" value={form.reason} onChange={set("reason")} span={2} maxLength={300} />
    </FormModal>
  );
}

// ------------------------------------------------------------------- page --

function Summary({ data }) {
  const offToday = data.off_today || [];
  const waiting = data.waiting || [];
  const calendar = data.calendar || [];
  const holidays = (data.holidays || []).filter((h) => h?.day);

  const byType = { annual: 0, sick: 0, other: 0 };
  for (const l of offToday) byType[l.type === "annual" || l.type === "sick" ? l.type : "other"] += 1;
  const offLine =
    ["annual", "sick", "other"]
      .filter((k) => byType[k])
      .map((k) => `${byType[k]} ${k}`)
      .join(" · ") || "Everyone is in today";

  const withHr = waiting.filter((l) => l.status === "manager_approved").length;
  const waitingLine = waiting.length
    ? `${withHr} with HR · ${waiting.length - withHr} with a line manager`
    : "Nothing to decide";

  const people = new Set(calendar.map((l) => l.employee_id)).size;
  const approved = calendar.filter((l) => l.status === "approved").length;
  const monthLine = calendar.length ? `${approved} approved · ${calendar.length - approved} asked for` : "No leave this month";

  const sorted = [...holidays].sort((a, b) => String(a.day).localeCompare(String(b.day)));
  const next = sorted.find((h) => h.day >= data.today) || sorted[0];
  const holidayLines = next
    ? [
        [next.name, WEEKDAYS_LONG[weekdayOf(next.day)]].filter(Boolean).join(" · "),
        ...(holidays.length > 1 ? [`${holidays.length} public holidays this month`] : []),
      ]
    : [`None in ${fmtMonth(data.month)}`];

  return (
    <div className="hr-sums" style={{ "--cols": 4 }}>
      <SummaryCard label="Off today" value={offToday.length} tone="blue" lines={[offLine]} />
      <SummaryCard label="Waiting for approval" value={waiting.length} tone="amber" lines={[waitingLine]} />
      <SummaryCard label={`On leave in ${fmtMonth(data.month).split(" ")[0]}`} value={people} lines={[monthLine]} />
      <SummaryCard label="Public holiday" value={next ? fmtDay(next.day, { year: false }) : "None"} lines={holidayLines} />
    </div>
  );
}

function WaitingRow({ leave, canWrite, onOpen, onDecide }) {
  const agreed = leave.status === "manager_approved";
  const answer = (leave.decisions || []).find((d) => d.step === "manager_approve");
  const balance = balanceText(leave.type, leave.balance);
  const over = usesBalance(leave.type) && leave.balance && Number(leave.days) > Number(leave.balance.left);
  const clash = Number(leave.clash) || 0;
  return (
    <div className="hr-request leave-request">
      <Person name={nameOf(leave)} sub={[leave.job_title, leave.team].filter(Boolean).join(" · ")} size={36} />
      <span>
        <span className="hr-strong">
          {range(leave.from, leave.to)} · {days(leave.days)}
        </span>
        <span className="hr-sub">
          <LeavePill type={leave.type} /> &nbsp;{balance}
        </span>
        {over ? <span className="hr-warn-text leave-line">More than the days left</span> : null}
      </span>
      <span>
        <span className="hr-sub" style={{ marginTop: 0 }}>
          {agreed
            ? `✓ Line manager agreed${answer?.by ? ` · recorded by ${answer.by}` : ""}`
            : "Waiting for the line manager's answer"}
        </span>
        {clash ? (
          <span className="hr-warn-text leave-line">
            {clash === 1 ? "1 other person" : `${clash} others`} on the {leave.team || "same"} team{" "}
            {clash === 1 ? "is" : "are"} off on these days
          </span>
        ) : null}
      </span>
      <span className="hr-request-actions">
        <button type="button" className="hr-link" onClick={() => onOpen(leave.id)}>
          Details
        </button>
        {canWrite ? (
          <>
            <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => onDecide(leave.id, "refuse")}>
              Refuse
            </button>
            {agreed ? (
              <button type="button" className="primary-btn hr-btn-sm" onClick={() => onDecide(leave.id, "approve")}>
                Approve
              </button>
            ) : (
              <button type="button" className="primary-btn hr-btn-sm" onClick={() => onDecide(leave.id, "manager_approve")}>
                Manager agreed
              </button>
            )}
          </>
        ) : null}
      </span>
    </div>
  );
}

function rulesText(rules) {
  if (!rules || rules.annualDays === undefined) return "";
  return (
    `Annual leave: ${days(rules.annualDays)} a year, ${rules.annualDaysAfter5Years} from the fifth year. ` +
    `Sick leave after ${rules.sickAfterMonths} months of work: ${days(rules.sickFullPayDays)} on full pay, ` +
    `then ${days(rules.sickHalfPayDays)} on half pay.`
  );
}

function Leave() {
  const auth = useAuth();
  const timezone = auth.viewing?.timezone || undefined;
  // Empty means this month, as the server reads the country's calendar.
  const [month, setMonth] = useState("");
  const [params, setParams] = useSearchParams();
  // Bumped when a request is added, so the Balances and All leave lists read again.
  const [stamp, setStamp] = useState(0);
  const tab = ["balances", "all"].includes(params.get("tab")) ? params.get("tab") : "requests";
  const state = useLoad(() => get(`/leave${month ? `?month=${month}` : ""}`), [month, auth.viewing?.code]);
  // One dialog at a time: { type: "new" | "detail" | "decide", id?, action?, from? }.
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const data = state.data;
  const leave = dialog?.id && data ? findLeave(data, dialog.id) : null;

  return (
    <div className="hr-page">
      <PageHeader title="Leave" subtitle="Who is off, who asked, and how many days each person has left.">
        <Link to="/settings?tab=leave" className="settlement-secondary-btn">
          Leave rules and holidays
        </Link>
        {auth.canWrite && data ? (
          <button type="button" className="primary-btn" onClick={() => setDialog({ type: "new" })}>
            New leave request
          </button>
        ) : null}
      </PageHeader>

      <Tabs
        active={tab}
        tabs={[
          {
            key: "requests",
            label: "Requests and calendar",
            count: data ? (data.waiting || []).length : undefined,
            hot: Boolean(data && (data.waiting || []).length),
            onClick: () => setParams({}),
          },
          { key: "balances", label: "Balances", onClick: () => setParams({ tab: "balances" }) },
          { key: "all", label: "All leave", onClick: () => setParams({ tab: "all" }) },
        ]}
      />

      {tab === "balances" ? <Balances key={`${auth.viewing?.code || ""}-${stamp}`} canWrite={auth.canWrite} /> : null}
      {tab === "all" ? <AllLeave key={`${auth.viewing?.code || ""}-${stamp}`} /> : null}

      {tab === "requests" && state.error && state.data ? (
        <Notice tone="red">
          {state.error.message}{" "}
          <button type="button" className="hr-link" onClick={state.reload}>
            Try again
          </button>
        </Notice>
      ) : null}

      {tab !== "requests" ? null : (
      <Loaded state={state}>
        {(d) => {
          const waiting = d.waiting || [];
          const people = new Set((d.calendar || []).map((l) => l.employee_id)).size;
          const thisMonth = String(d.today || "").slice(0, 7);
          return (
            <>
              <Summary data={d} />

              <Panel pad={false} title="Waiting for approval" count={waiting.length}>
                {waiting.length ? (
                  waiting.map((r) => (
                    <WaitingRow
                      key={r.id}
                      leave={r}
                      canWrite={auth.canWrite}
                      onOpen={(id) => setDialog({ type: "detail", id })}
                      onDecide={(id, action) => setDialog({ type: "decide", id, action })}
                    />
                  ))
                ) : (
                  <Empty>Nothing is waiting for approval</Empty>
                )}
              </Panel>

              <div className="hr-toolbar">
                <div className="leave-month">
                  <button
                    type="button"
                    className="settlement-secondary-btn hr-btn-sm"
                    onClick={() => setMonth(shiftMonth(d.month, -1))}
                  >
                    ‹ Previous
                  </button>
                  <span className="leave-month-name" aria-live="polite">
                    {fmtMonth(d.month)}
                  </span>
                  <button
                    type="button"
                    className="settlement-secondary-btn hr-btn-sm"
                    onClick={() => setMonth(shiftMonth(d.month, 1))}
                  >
                    Next ›
                  </button>
                  {d.month !== thisMonth ? (
                    <button type="button" className="hr-link" onClick={() => setMonth("")}>
                      This month
                    </button>
                  ) : null}
                </div>
                <div className="hr-legend">
                  <span><i style={{ background: "#d1e9ff" }} /> Annual</span>
                  <span><i style={{ background: "#fef0c7" }} /> Sick</span>
                  <span><i style={{ background: "#ebe9fe" }} /> Emergency</span>
                  <span><i style={{ background: "#eaecf0" }} /> Unpaid</span>
                  <span><i style={{ border: "1.5px dashed #84caff", background: "#fff" }} /> Asked for</span>
                  <span><i style={{ background: "#f4f3ff" }} /> Public holiday</span>
                </div>
              </div>

              <Panel pad={false} className={state.loading ? "leave-busy" : ""}>
                <Calendar data={d} onOpen={(id) => setDialog({ type: "detail", id })} />
                <div className="hr-table-foot leave-foot">
                  <span>{rulesText(d.rules)}</span>
                  <span>
                    {people} {people === 1 ? "person has" : "people have"} leave in {fmtMonth(d.month)}
                  </span>
                </div>
              </Panel>
            </>
          );
        }}
      </Loaded>
      )}

      {dialog?.type === "new" && data ? (
        <NewLeaveForm
          today={data.today}
          onClose={close}
          onSaved={async () => {
            await state.reload();
            setStamp((n) => n + 1);
            close();
          }}
        />
      ) : null}
      {dialog?.type === "detail" && leave ? (
        <LeaveDialog
          leave={leave}
          canWrite={auth.canWrite}
          timezone={timezone}
          onClose={close}
          onDecide={(action) => setDialog({ type: "decide", id: leave.id, action, from: "detail" })}
        />
      ) : null}
      {dialog?.type === "decide" && leave && DECISIONS[dialog.action] ? (
        <DecisionForm
          leave={leave}
          action={dialog.action}
          onClose={dialog.from === "detail" ? () => setDialog({ type: "detail", id: leave.id }) : close}
          onSaved={async () => {
            await state.reload();
            close();
          }}
        />
      ) : null}
    </div>
  );
}

export default Leave;
