import React from "react";
import { Link } from "react-router-dom";
import { get } from "../api.js";
import { ROLE_NAMES, useAuth } from "../auth.jsx";
import {
  PageHeader,
  SummaryCard,
  Panel,
  Pill,
  Person,
  Empty,
  Loaded,
  useLoad,
  money,
  num,
  fmtDay,
  fmtMonth,
  fmtTime,
  cap,
} from "../components/ui.jsx";
import { DocPill, LeavePill, LEAVE_NAMES, days } from "../components/shared.jsx";
import { deadlineName } from "../components/checks.jsx";
import "./Home.css";

// The HR home: what needs doing today, each piece a link to the page where
// the work is done. Everything shown comes from GET /home.

const shownName = (name) => String(name || "").trim() || "—";
const path = (to) => (typeof to === "string" && to.startsWith("/") ? to : "/home");

function CardLink({ to, ...card }) {
  return (
    <Link to={to} className="hr-home-card">
      <SummaryCard {...card} />
    </Link>
  );
}

function dayRange(from, to) {
  if (!to || from === to) return fmtDay(from, { year: false });
  return `${fmtDay(from, { year: false })} to ${fmtDay(to, { year: false })}`;
}

/** Where the month's payroll stands: the step it is on and a word for it. */
function payrollStage(run) {
  if (!run) return { now: -1, text: "Not started" };
  if (run.paid_at) return { now: 4, text: "Paid" };
  if (run.status === "approved") return { now: 3, text: "Approved" };
  if (run.status === "review") return { now: 1, text: "With finance" };
  return { now: 0, text: "Draft" };
}

/** Everything that waits for HR, as rows that each open the right page. */
function waitingRows(home) {
  const rows = [];
  for (const task of home.tasks || []) {
    rows.push({ key: `task-${task.key}`, to: path(task.to), title: task.text, pill: "To do", tone: "amber" });
  }
  for (const leave of home.leave_waiting || []) {
    const yours = leave.status === "manager_approved";
    rows.push({
      key: `leave-${leave.id}`,
      to: "/leave",
      title: leave.name || "Leave request",
      sub: `${LEAVE_NAMES[leave.type] || cap(leave.type)} leave · ${dayRange(leave.from, leave.to)} · ${days(leave.days)}`,
      pill: yours ? "Your turn" : "With manager",
      tone: yours ? "amber" : "grey",
    });
  }
  const moreLeave = (home.counts?.leave_waiting || 0) - (home.leave_waiting || []).length;
  if (moreLeave > 0) {
    rows.push({
      key: "leave-more",
      to: "/leave",
      title: `${num(moreLeave)} more leave ${moreLeave === 1 ? "request" : "requests"}`,
      pill: "Leave",
      tone: "grey",
      stands: moreLeave,
    });
  }
  for (const person of home.leaving || []) {
    rows.push({
      key: `leaving-${person.id}`,
      to: "/leaving",
      title: `${shownName(person.name)} is leaving`,
      sub: person.last_working_day ? `Last day ${fmtDay(person.last_working_day)}` : "Last day not set",
      pill: "Checklist",
      tone: "amber",
    });
  }
  for (const person of home.starting || []) {
    const steps = person.total ? `${person.done || 0} of ${person.total} steps done` : "";
    rows.push({
      key: `starting-${person.id}`,
      to: "/hiring",
      title: `${shownName(person.name)} is joining`,
      sub: [person.role, person.start ? `Starts ${fmtDay(person.start)}` : "Start date not set", steps].filter(Boolean).join(" · "),
      pill: "Joining",
      tone: "blue",
    });
  }
  // Days the documents set: the end of probation, a contract ending, a visa's last day, a passport before the QID.
  for (const item of home.coming_up || []) {
    rows.push({
      key: `coming-${item.employee_id}-${item.key}`,
      to: `/staff/${item.employee_id}`,
      title: shownName(item.name),
      sub: item.text,
      pill: deadlineName(item.key),
      tone: item.tone,
    });
  }
  const moreComing = (home.counts?.coming_up || 0) - (home.coming_up || []).length;
  if (moreComing > 0) {
    rows.push({
      key: "coming-more",
      to: "/checks",
      title: `${num(moreComing)} more ${moreComing === 1 ? "day" : "days"} coming up`,
      pill: "Coming up",
      tone: "grey",
      stands: moreComing,
    });
  }
  return rows;
}

/** Head office: every country side by side, counts only. A country's name opens it. */
function EveryCountry() {
  const auth = useAuth();
  const state = useLoad(() => get("/overview"), []);
  const n = (value) => (value ? num(value) : <span className="hr-muted">0</span>);
  return (
    <Panel title="Every country" pad={false}>
      <Loaded state={state}>
        {({ countries }) =>
          countries.length ? (
            <div className="hr-table-wrap">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Country</th>
                    <th className="num">Staff</th>
                    <th className="num">Documents expired</th>
                    <th className="num">Due soon</th>
                    <th className="num">Contracts ending</th>
                    <th className="num">Probation ending</th>
                    <th className="num">Visas running out</th>
                    <th className="num">To look at</th>
                    <th>Nationalities</th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((c) => {
                    const top = c.nationalities.slice(0, 4).map((x) => `${x.name} ${x.count}`);
                    const rest = c.nationalities.length - top.length;
                    return (
                      <tr key={c.code}>
                        <td>
                          {auth.viewing?.code === c.code ? (
                            <span className="hr-strong">{c.name}</span>
                          ) : (
                            <button type="button" className="hr-link" onClick={() => auth.setCountry(c.code)}>
                              {c.name}
                            </button>
                          )}
                          <span className="hr-sub">
                            {num(c.technicians)} technicians · {num(c.office)} office
                          </span>
                        </td>
                        <td className="num hr-num">{n(c.staff)}</td>
                        <td className="num hr-num">{c.documents_expired ? <span className="hr-text-red">{num(c.documents_expired)}</span> : n(0)}</td>
                        <td className="num hr-num">{n(c.documents_due)}</td>
                        <td className="num hr-num">{n(c.contracts_ending)}</td>
                        <td className="num hr-num">{n(c.probation_ending)}</td>
                        <td className="num hr-num">{n(c.visas_running_out)}</td>
                        <td className="num hr-num">{n(c.needs_look)}</td>
                        <td className="hr-sub">
                          {top.join(" · ") || "None on file"}
                          {rest > 0 ? ` · ${rest} more` : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No country is open yet.</Empty>
          )
        }
      </Loaded>
    </Panel>
  );
}

/**
 * Someone who works in several countries (not head office): their countries,
 * with their role in each. A country's name opens it; the page loads again,
 * so nothing of the last country stays on screen.
 */
function YourCountries() {
  const auth = useAuth();
  const open = (code) => auth.setCountry(code).then(() => window.location.reload());
  return (
    <Panel title="Your countries" pad={false}>
      <div className="hr-table-wrap">
        <table className="hr-table">
          <thead>
            <tr>
              <th>Country</th>
              <th>Your role there</th>
            </tr>
          </thead>
          <tbody>
            {auth.countries.map((c) => (
              <tr key={c.code}>
                <td>
                  {auth.viewing?.code === c.code ? (
                    <>
                      <span className="hr-strong">{c.name}</span>
                      <span className="hr-sub">Looking at it now</span>
                    </>
                  ) : (
                    <button type="button" className="hr-link" onClick={() => open(c.code)}>
                      {c.name}
                    </button>
                  )}
                </td>
                <td>{ROLE_NAMES[c.role] || c.role || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Expiring({ rows }) {
  if (!rows.length) return <Empty>No documents are running out.</Empty>;
  return (
    <div className="hr-table-wrap">
      <table className="hr-table">
        <thead>
          <tr>
            <th>Person</th>
            <th>Document</th>
            <th>Expires</th>
            <th>When</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const person = <Person name={shownName(row.employee_name)} sub={row.job_title} size={32} />;
            const detail = row.state === "override" ? row.override_reason : row.note;
            return (
              <tr key={row.id || `${row.employee_id}-${row.type}-${row.number}-${i}`}>
                <td>
                  {row.employee_id ? (
                    <Link to={`/staff/${row.employee_id}?tab=documents`} className="hr-home-person">
                      {person}
                    </Link>
                  ) : (
                    person
                  )}
                </td>
                <td>
                  <span className="hr-strong">{row.label}</span>
                  {detail ? <span className="hr-sub">{detail}</span> : null}
                </td>
                <td className="hr-num">{fmtDay(row.expires)}</td>
                <td>
                  <DocPill doc={row} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PayrollPanel({ payroll, currency, timezone }) {
  const run = payroll.run;
  const stage = payrollStage(run);
  const steps = run
    ? [
        { label: "Draft", sub: run.calculated_at ? `Worked out ${fmtTime(run.calculated_at, timezone)}` : "HR prepares the month" },
        { label: "With finance", sub: stage.now === 1 ? "Waiting for approval" : "Finance checks and approves" },
        { label: "Approved", sub: run.locked_at ? `Locked ${fmtTime(run.locked_at, timezone)}` : "Locked for good" },
        { label: "Paid", sub: run.paid_at ? fmtTime(run.paid_at, timezone) : "Marked by finance" },
      ]
    : [];
  return (
    <Panel
      title={`Payroll · ${fmtMonth(payroll.month)}`}
      action={
        <Link to="/payroll" className="settlement-secondary-btn hr-btn-sm">
          Open payroll
        </Link>
      }
    >
      {run ? (
        <>
          <ol className="hr-steps" style={{ marginBottom: 18 }}>
            {steps.map((step, i) => (
              <li key={step.label} className={`hr-step${i < stage.now ? " done" : i === stage.now ? " now" : ""}`}>
                <span className="hr-step-dot">{i < stage.now ? "✓" : i + 1}</span>
                <span className="hr-step-text">
                  <span className="hr-strong">{step.label}</span>
                  <span className="hr-sub">{step.sub}</span>
                </span>
              </li>
            ))}
          </ol>
          <dl className="hr-fields" style={{ "--cols": 3 }}>
            <div className="hr-field">
              <dt>Net to pay</dt>
              <dd className="hr-strong hr-num">{money(run.totals?.net, { currency })}</dd>
            </div>
            <div className="hr-field">
              <dt>People</dt>
              <dd className="hr-num">{num(run.totals?.people)}</dd>
            </div>
            <div className="hr-field">
              <dt>To check</dt>
              <dd className="hr-num">{run.warnings ? num(run.warnings) : "Nothing"}</dd>
            </div>
          </dl>
        </>
      ) : (
        <Empty>
          The payroll for {fmtMonth(payroll.month)} has not been started.{" "}
          <Link to="/payroll" className="hr-link">
            Open payroll
          </Link>
        </Empty>
      )}
    </Panel>
  );
}

function Home() {
  const auth = useAuth();
  // Loaded again when another country is opened from this page.
  const state = useLoad(() => get("/home"), [auth.viewing?.code]);
  const place = auth.viewing?.name || "";
  const today = state.data?.today ? fmtDay(state.data.today) : "";

  return (
    <div className="hr-page">
      <PageHeader title="Home" subtitle={[place, today].filter(Boolean).join(" · ")} />

      <Loaded state={state}>
        {(home) => {
          const counts = home.counts || {};
          const expiring = home.expiring || [];
          const offToday = (home.off_today || []).filter((p) => p.name);
          const waiting = waitingRows(home);
          const hiring = home.hiring || [];
          const documents = (counts.documents_expired || 0) + (counts.documents_due || 0);
          const offKinds = Object.entries(
            offToday.reduce((all, p) => ({ ...all, [p.type]: (all[p.type] || 0) + 1 }), {})
          ).map(([type, count]) => `${count} ${(LEAVE_NAMES[type] || cap(type)).toLowerCase()}`);
          const stage = home.payroll ? payrollStage(home.payroll.run) : null;

          return (
            <>
              {auth.role === "head_office" ? (
                <EveryCountry />
              ) : auth.countries.length > 1 ? (
                <YourCountries />
              ) : null}

              <div className="hr-sums" style={{ "--cols": home.payroll ? 5 : 4 }}>
                <CardLink
                  to="/staff"
                  label="Staff"
                  value={num(counts.staff)}
                  lines={[`${num(counts.technicians)} technicians · ${num(counts.office)} office`]}
                />
                <CardLink
                  to="/leave"
                  label="Off today"
                  value={num(counts.off_today)}
                  tone="blue"
                  lines={[offKinds.length ? offKinds.join(" · ") : counts.off_today ? "On approved leave" : "No one is on leave"]}
                />
                <CardLink
                  to="/leave"
                  label="Leave requests"
                  value={num(counts.leave_waiting)}
                  tone={counts.leave_waiting ? "red" : "green"}
                  lines={[counts.leave_waiting ? "Waiting for an answer" : "All answered"]}
                />
                <CardLink
                  to="/documents"
                  label="Documents running out"
                  value={num(documents)}
                  tone="amber"
                  lines={[`${num(counts.documents_expired)} expired · ${num(counts.documents_due)} due soon`]}
                />
                {home.payroll ? (
                  <CardLink
                    to="/payroll"
                    label={`${fmtMonth(home.payroll.month).split(" ")[0]} payroll`}
                    value={stage.text}
                    tone="brand"
                    lines={[
                      home.payroll.run
                        ? `Net ${money(home.payroll.run.totals?.net, { currency: auth.currency })}`
                        : "Start it in Payroll",
                    ]}
                  />
                ) : null}
              </div>

              <div className="hr-grid hr-grid--main-side">
                <Panel
                  pad={false}
                  title="Documents running out"
                  count={documents}
                  action={
                    <Link to="/documents" className="settlement-secondary-btn hr-btn-sm">
                      View all
                    </Link>
                  }
                >
                  <Expiring rows={expiring} />
                  {documents > expiring.length && expiring.length ? (
                    <div className="hr-table-foot">
                      <span>
                        Showing the {expiring.length} most urgent of {num(documents)}
                      </span>
                      <Link to="/documents" className="hr-link">
                        View all
                      </Link>
                    </div>
                  ) : null}
                </Panel>

                <div className="hr-stack">
                  <Panel
                    title="Waiting for you"
                    count={waiting.reduce((sum, row) => sum + (row.stands || 1), 0)}
                    action={
                      <Link to="/leave" className="settlement-secondary-btn hr-btn-sm">
                        Leave
                      </Link>
                    }
                  >
                    {waiting.length ? (
                      <ul className="hr-list">
                        {waiting.map((row) => (
                          <li key={row.key}>
                            <Link to={row.to} className="hr-home-row">
                              <span>
                                <span className="hr-strong">{row.title}</span>
                                {row.sub ? <span className="hr-sub">{row.sub}</span> : null}
                              </span>
                              <Pill tone={row.tone}>{row.pill}</Pill>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty>Nothing is waiting for you.</Empty>
                    )}
                  </Panel>

                  <Panel title="Off today" count={offToday.length}>
                    {offToday.length ? (
                      <ul className="hr-list">
                        {offToday.map((p) => (
                          <li key={`${p.employee_id}-${p.type}`}>
                            <Link to={`/staff/${p.employee_id}`} className="hr-home-row">
                              <Person name={shownName(p.name)} sub={p.to ? `Until ${fmtDay(p.to)}` : ""} size={28} />
                              <LeavePill type={p.type} />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty>No one is on leave today.</Empty>
                    )}
                  </Panel>
                </div>
              </div>

              <div className={`hr-grid${home.payroll ? " hr-grid--two" : ""}`}>
                {home.payroll ? (
                  <PayrollPanel payroll={home.payroll} currency={auth.currency} timezone={auth.viewing?.timezone} />
                ) : null}

                <Panel
                  title="Hiring"
                  action={
                    <Link to="/hiring" className="settlement-secondary-btn hr-btn-sm">
                      Open hiring
                    </Link>
                  }
                >
                  {hiring.length ? (
                    <div className="hr-sums" style={{ "--cols": hiring.length, marginBottom: 14 }}>
                      {hiring.map((h) => (
                        <Link key={h.stage} to="/hiring" className="hr-home-card">
                          <div className="hr-sum">
                            <span className="hr-sum-label">{cap(h.stage)}</span>
                            <strong className="hr-sum-value">{num(h.count)}</strong>
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <Empty>No one is being hired right now.</Empty>
                  )}
                  <p className="hr-sub" style={{ margin: 0 }}>
                    Technicians who sign up in the technician app arrive here by themselves.
                  </p>
                </Panel>
              </div>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

export default Home;
