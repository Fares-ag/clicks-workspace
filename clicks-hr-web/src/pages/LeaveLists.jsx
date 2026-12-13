import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { get, patch } from "../api.js";
import { Empty, FormModal, Input, Loaded, Notice, Panel, Person, Pill, cap, fmtDay, useLoad } from "../components/ui.jsx";
import { LEAVE_NAMES, LeavePill, days } from "../components/shared.jsx";

// The two lists behind the Leave page's other tabs: everyone's annual leave
// balance, and every leave of a year.

const STATUS_NAMES = {
  requested: "Waiting for the line manager",
  manager_approved: "Waiting for HR",
  approved: "Approved",
  refused: "Refused",
  cancelled: "Withdrawn",
};
const STATUS_TONES = { requested: "amber", manager_approved: "amber", approved: "green", refused: "red", cancelled: "grey" };

const nameOf = (row) => String(row?.name || "").trim() || "No name";
const half = (n) => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));

function Search({ id, value, onChange }) {
  return (
    <div className="hr-filter">
      <label htmlFor={id}>Search</label>
      <input
        id={id}
        className="hr-staff-search"
        type="search"
        placeholder="Name, job or staff number"
        value={value}
        maxLength={80}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

const matches = (row, search) => {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  return [row.name, row.job_title, row.team, row.staff_no].some((v) => String(v || "").toLowerCase().includes(needle));
};

// -------------------------------------------------------------- balances --

function CarriedInForm({ person, today, onClose, onSaved }) {
  const [daysIn, setDaysIn] = useState(person.carried_in ? String(person.carried_in.days) : "");
  const [asOf, setAsOf] = useState(person.carried_in?.as_of || today);
  return (
    <FormModal
      title={`Annual leave carried in, ${nameOf(person)}`}
      onClose={onClose}
      onSubmit={async () => {
        await patch(`/staff/${person.employee_id}`, {
          leave_opening: { days: daysIn === "" ? 0 : daysIn, as_of: asOf },
        });
        await onSaved();
      }}
    >
      <Notice>
        Type the days of annual leave {nameOf(person)} had left on the day below. From that day on the portal adds what
        is earned and takes off what is approved.
      </Notice>
      <Input label="Days left on that day" type="number" step="0.5" min="-60" max="400" value={daysIn} onChange={setDaysIn} required />
      <Input label="Balance as of" type="date" value={asOf} max={today} onChange={setAsOf} required />
    </FormModal>
  );
}

export function Balances({ canWrite }) {
  const state = useLoad(() => get("/leave/balances"), []);
  const [search, setSearch] = useState("");
  const [only, setOnly] = useState("");
  const [editing, setEditing] = useState(null);

  return (
    <>
      <Loaded state={state}>
        {(d) => {
          const missing = d.people.filter((p) => p.needs_carried_in).length;
          const rows = d.people.filter((p) => matches(p, search) && (only !== "missing" || p.needs_carried_in));
          return (
            <>
              {missing ? (
                <Notice tone="amber">
                  {missing} {missing === 1 ? "person" : "people"} joined before the HR portal and{" "}
                  {missing === 1 ? "has" : "have"} no balance carried in, so every day earned since the first working day
                  still counts as owed. Type what each had left and the balance becomes right.
                </Notice>
              ) : null}
              <div className="hr-toolbar">
                <div className="hr-filters">
                  <Search id="hr-balance-search" value={search} onChange={setSearch} />
                  <div className="hr-filter">
                    <label htmlFor="hr-balance-only">Show</label>
                    <select id="hr-balance-only" value={only} onChange={(e) => setOnly(e.target.value)}>
                      <option value="">Everyone</option>
                      <option value="missing">No balance carried in</option>
                    </select>
                  </div>
                </div>
              </div>
              <Panel pad={false}>
                {rows.length ? (
                  <div className="hr-table-wrap">
                    <table className="hr-table">
                      <thead>
                        <tr>
                          <th>Person</th>
                          <th>Started</th>
                          <th>Carried in</th>
                          <th>Days a year</th>
                          <th>Earned</th>
                          <th>Taken</th>
                          <th>Asked for</th>
                          <th>Left</th>
                          <th>Sick this year</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((p) => {
                          const b = p.balance || {};
                          const left = Number(b.left) || 0;
                          return (
                            <tr key={p.employee_id}>
                              <td>
                                <Link to={`/staff/${p.employee_id}`} className="hr-staff-name">
                                  <Person name={nameOf(p)} sub={p.job_title || p.staff_no} />
                                </Link>
                              </td>
                              <td className="hr-num">{fmtDay(p.start_date) || <span className="hr-muted">Not set</span>}</td>
                              <td>
                                {p.carried_in ? (
                                  <>
                                    <span className="hr-strong">{days(half(p.carried_in.days))}</span>
                                    <span className="hr-sub">as of {fmtDay(p.carried_in.as_of)}</span>
                                  </>
                                ) : p.needs_carried_in ? (
                                  <Pill tone="amber">Not typed in</Pill>
                                ) : (
                                  <span className="hr-muted">None</span>
                                )}
                                {canWrite ? (
                                  <button type="button" className="hr-link hr-sub" onClick={() => setEditing(p)}>
                                    {p.carried_in ? "Change" : "Type it in"}
                                  </button>
                                ) : null}
                              </td>
                              <td className="hr-num">{b.yearly ?? "—"}</td>
                              <td className="hr-num">{b.known ? half(b.earned) : "—"}</td>
                              <td className="hr-num">{b.taken ?? 0}</td>
                              <td className="hr-num">{b.waiting ?? 0}</td>
                              <td className="hr-num">
                                {b.known ? (
                                  <span className="hr-strong" style={left < 0 ? { color: "#b42318" } : undefined}>
                                    {half(left)}
                                  </span>
                                ) : (
                                  <span className="hr-muted">No start date</span>
                                )}
                              </td>
                              <td className="hr-num">{b.sick_this_year ?? 0}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>Nobody matches</Empty>
                )}
                <div className="hr-table-foot">
                  <span>
                    {rows.length} of {d.people.length} {d.people.length === 1 ? "person" : "people"} · annual leave in days,
                    counted to {fmtDay(d.today)}
                  </span>
                </div>
              </Panel>
            </>
          );
        }}
      </Loaded>
      {editing && state.data ? (
        <CarriedInForm
          person={editing}
          today={state.data.today}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await state.reload();
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}

// ------------------------------------------------------------- all leave --

export function AllLeave() {
  const [year, setYear] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (year) params.set("year", year);
    if (status) params.set("status", status);
    if (type) params.set("type", type);
    const text = params.toString();
    return text ? `?${text}` : "";
  }, [year, status, type]);
  const state = useLoad(() => get(`/leave/all${query}`), [query]);

  return (
    <Loaded state={state}>
      {(d) => {
        const rows = d.leave.filter((l) => matches(l, search));
        const total = rows.filter((l) => l.status === "approved").reduce((sum, l) => sum + (Number(l.days) || 0), 0);
        return (
          <>
            <div className="hr-toolbar">
              <div className="hr-filters">
                <Search id="hr-all-leave-search" value={search} onChange={setSearch} />
                <div className="hr-filter">
                  <label htmlFor="hr-all-leave-year">Year</label>
                  <select id="hr-all-leave-year" value={d.year} onChange={(e) => setYear(e.target.value)}>
                    {d.years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="hr-filter">
                  <label htmlFor="hr-all-leave-type">Type</label>
                  <select id="hr-all-leave-type" value={type} onChange={(e) => setType(e.target.value)}>
                    <option value="">All types</option>
                    {Object.keys(LEAVE_NAMES).map((key) => (
                      <option key={key} value={key}>
                        {LEAVE_NAMES[key]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="hr-filter">
                  <label htmlFor="hr-all-leave-status">Status</label>
                  <select id="hr-all-leave-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">Every status</option>
                    {Object.keys(STATUS_NAMES).map((key) => (
                      <option key={key} value={key}>
                        {STATUS_NAMES[key]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <Panel pad={false} className={state.loading ? "leave-busy" : ""}>
              {rows.length ? (
                <div className="hr-table-wrap">
                  <table className="hr-table">
                    <thead>
                      <tr>
                        <th>Person</th>
                        <th>Type</th>
                        <th>From</th>
                        <th>To</th>
                        <th>Days</th>
                        <th>Status</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((l) => (
                        <tr key={l.id}>
                          <td>
                            <Link to={`/staff/${l.employee_id}`} className="hr-staff-name">
                              <Person name={nameOf(l)} sub={l.job_title} />
                            </Link>
                          </td>
                          <td>
                            <LeavePill type={l.type} />
                          </td>
                          <td className="hr-num">{fmtDay(l.from)}</td>
                          <td className="hr-num">{fmtDay(l.to)}</td>
                          <td className="hr-num">
                            <span className="hr-strong">{l.days}</span>
                            {l.unpaid_days ? <span className="hr-sub">{days(l.unpaid_days)} not paid</span> : null}
                            {l.half_paid_days ? <span className="hr-sub">{days(l.half_paid_days)} on half pay</span> : null}
                          </td>
                          <td>
                            <Pill tone={STATUS_TONES[l.status] || "grey"}>{STATUS_NAMES[l.status] || cap(l.status)}</Pill>
                          </td>
                          <td>{l.reason || <span className="hr-muted">—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No leave in {d.year} matches</Empty>
              )}
              <div className="hr-table-foot">
                <span>
                  {rows.length} leave {rows.length === 1 ? "request" : "requests"} in {d.year} · {days(total)} approved
                </span>
              </div>
            </Panel>
          </>
        );
      }}
    </Loaded>
  );
}
