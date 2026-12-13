import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { get, post } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
  PageHeader,
  Panel,
  Pill,
  Person,
  Tabs,
  Empty,
  Loaded,
  Notice,
  FormModal,
  Input,
  Select,
  useLoad,
  useAction,
  num,
  fmtDay,
  cap,
} from "../components/ui.jsx";
import "./Staff.css";

// Everyone with a staff file (GET /staff). Managers and officers add people
// and open files for those who sign in to the apps but have none yet.

const STATUS = {
  working: { tone: "green", text: "Working" },
  leave: { tone: "blue", text: "On leave" },
  probation: { tone: "grey", text: "Probation" },
  leaving: { tone: "amber", text: "Leaving" },
  left: { tone: "grey", text: "Left" },
};

const DOCUMENT_FILTERS = [
  { value: "", label: "Any" },
  { value: "red", label: "Expired" },
  { value: "amber", label: "Running out" },
  { value: "green", label: "All valid" },
  { value: "grey", label: "None on file" },
];

const shownName = (name) => String(name || "").trim() || "—";
const people = (n) => `${num(n)} ${n === 1 ? "person" : "people"}`;

/** The server's line about a status, with its days written out and no echo of the badge. */
function statusDetail(row, label) {
  const text = String(row.status_text || "").replace(/\d{4}-\d{2}-\d{2}/g, (day) => fmtDay(day));
  const rest = text.toLowerCase().startsWith(label.toLowerCase()) ? text.slice(label.length).trim() : text;
  return cap(rest);
}

/** The list on screen as a spreadsheet file. */
function exportList(rows, fileName) {
  const cell = (value) => {
    let text = String(value ?? "");
    // A cell a spreadsheet would run as a formula is kept as plain text.
    if (/^[=\-@\t\r]/.test(text) || (text.startsWith("+") && !/^\+[\d\s()-]+$/.test(text))) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const lines = [
    ["Staff number", "Name", "Name in Arabic", "Works as", "Job", "Team", "Phone", "Started", "Signs in to", "Status", "Documents"],
    ...rows.map((p) => [
      p.staff_no,
      p.name,
      p.name_ar,
      cap(p.kind),
      p.job_title,
      p.team,
      p.phone,
      p.start_date,
      p.app,
      p.status_text,
      p.docs?.text,
    ]),
  ];
  const blob = new Blob([`﻿${lines.map((line) => line.map(cell).join(",")).join("\r\n")}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function AddPerson({ teams, onClose, onAdded }) {
  const [form, setForm] = useState({
    name: "",
    name_ar: "",
    kind: "office",
    job_title: "",
    team: "",
    phone: "",
    email: "",
    start_date: "",
  });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const submit = async () => {
    const body = {};
    for (const [key, value] of Object.entries(form)) {
      if (value.trim()) body[key] = value.trim();
    }
    const answer = await post("/staff", body);
    onAdded(answer.staff);
  };
  return (
    <FormModal title="Add person" submitLabel="Add person" onClose={onClose} onSubmit={submit}>
      <Input label="Full name" value={form.name} onChange={set("name")} required maxLength={120} autoComplete="off" />
      <Input label="Name in Arabic" value={form.name_ar} onChange={set("name_ar")} maxLength={120} dir="rtl" lang="ar" autoComplete="off" />
      <Select
        label="Works as"
        value={form.kind}
        onChange={set("kind")}
        options={[
          { value: "office", label: "Office staff" },
          { value: "technician", label: "Technician" },
        ]}
      />
      <Input label="Job title" value={form.job_title} onChange={set("job_title")} maxLength={120} />
      <Input label="Team" value={form.team} onChange={set("team")} maxLength={80} list="hr-staff-teams" />
      <Input label="Start date" type="date" value={form.start_date} onChange={set("start_date")} />
      <Input label="Phone" type="tel" value={form.phone} onChange={set("phone")} maxLength={40} />
      <Input label="Email" type="email" value={form.email} onChange={set("email")} maxLength={254} />
      <datalist id="hr-staff-teams">
        {teams.map((team) => (
          <option key={team} value={team} />
        ))}
      </datalist>
      <p className="hr-hint" style={{ gridColumn: "1 / -1", margin: 0 }}>
        The file opens next, for documents, leave and the rest. People who already sign in to the apps get their file
        with “Open HR files” on the staff list.
      </p>
    </FormModal>
  );
}

function Staff() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [team, setTeam] = useState("");
  const [docs, setDocs] = useState("");
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState(0);
  const bring = useAction();
  const latest = useRef(null);

  // The list follows the search box a moment after the typing stops.
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const state = useLoad(async () => {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (tab === "technicians") query.set("kind", "technician");
    if (tab === "office") query.set("kind", "office");
    if (tab === "left") query.set("status", "left");
    if (team) query.set("team", team);
    const text = query.toString();
    const request = get(`/staff${text ? `?${text}` : ""}`);
    // An answer to an older search never replaces the newest one.
    latest.current = request;
    try {
      const data = await request;
      return latest.current === request ? data : latest.current;
    } catch (err) {
      if (latest.current !== request) return latest.current;
      throw err;
    }
  }, [q, tab, team]);

  const counts = state.data?.counts || {};
  const teams = state.data?.teams || [];
  const place = auth.viewing?.name || "";
  const filtered = Boolean(q || team || docs);

  const visible = (data) =>
    (data.staff || [])
      .filter((p) => tab !== "leave" || p.status === "leave")
      .filter((p) => !docs || p.docs?.tone === docs);

  const bringIn = () =>
    bring.run(async () => {
      const result = await post("/staff/bring-in");
      setOpened(result?.opened || 0);
      await state.reload();
    });

  const pick = (key) => () => setTab(key);

  return (
    <div className="hr-page">
      <PageHeader
        title="Staff"
        subtitle={`Everyone who works for Sanad RSA${place ? ` in ${place}` : ""}, each with one file.`}
      >
        <button
          type="button"
          className="settlement-secondary-btn"
          disabled={!state.data || !visible(state.data).length}
          onClick={() =>
            exportList(visible(state.data), `sanad-rsa-staff${auth.viewing?.code ? `-${auth.viewing.code.toLowerCase()}` : ""}.csv`)
          }
        >
          Export list
        </button>
        {auth.canWrite ? (
          <button type="button" className="primary-btn" onClick={() => setAdding(true)}>
            Add person
          </button>
        ) : null}
      </PageHeader>

      {state.data?.not_in_hr > 0 ? (
        <div className="hr-notice hr-notice--amber hr-staff-banner">
          <span>
            <strong>
              {people(state.data.not_in_hr)} {state.data.not_in_hr === 1 ? "signs" : "sign"} in to the apps but{" "}
              {state.data.not_in_hr === 1 ? "has" : "have"} no HR file yet.
            </strong>{" "}
            {auth.canWrite
              ? "Open a file for each of them, then add start dates and documents."
              : "An HR manager or officer can open their files."}
          </span>
          {auth.canWrite ? (
            <button type="button" className="primary-btn hr-btn-sm" disabled={bring.busy} onClick={bringIn}>
              {bring.busy ? "Opening…" : "Open HR files"}
            </button>
          ) : null}
        </div>
      ) : null}
      {bring.error ? <Notice tone="red">{bring.error}</Notice> : null}
      {opened > 0 ? (
        <Notice tone="green">
          {opened === 1 ? "1 HR file was opened." : `${num(opened)} HR files were opened.`} Add each person’s start date and
          documents in their file.
        </Notice>
      ) : null}

      <div className="hr-toolbar">
        <Tabs
          active={tab}
          tabs={[
            { key: "all", label: "All", count: state.data ? num(counts.all) : undefined, onClick: pick("all") },
            {
              key: "technicians",
              label: "Technicians",
              count: state.data ? num(counts.technicians) : undefined,
              onClick: pick("technicians"),
            },
            { key: "office", label: "Office", count: state.data ? num(counts.office) : undefined, onClick: pick("office") },
            { key: "leave", label: "On leave", onClick: pick("leave") },
            { key: "left", label: "Left", onClick: pick("left") },
          ]}
        />
        <div className="hr-filters">
          <div className="hr-filter">
            <label htmlFor="hr-staff-search">Search</label>
            <input
              id="hr-staff-search"
              className="hr-staff-search"
              type="search"
              placeholder="Name, phone, job, staff number, or a QID or passport number"
              value={search}
              maxLength={80}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="hr-filter">
            <label htmlFor="hr-staff-team">Team</label>
            <select id="hr-staff-team" value={team} onChange={(e) => setTeam(e.target.value)}>
              <option value="">All teams</option>
              {teams.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="hr-filter">
            <label htmlFor="hr-staff-docs">Documents</label>
            <select id="hr-staff-docs" value={docs} onChange={(e) => setDocs(e.target.value)}>
              {DOCUMENT_FILTERS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <Loaded state={state}>
        {(data) => {
          const rows = visible(data);
          return (
            <Panel pad={false}>
              {rows.length ? (
                <div className="hr-table-wrap">
                  <table className="hr-table">
                    <thead>
                      <tr>
                        <th>Person</th>
                        <th>Job</th>
                        <th>Phone</th>
                        <th>Started</th>
                        <th>Signs in to</th>
                        <th>Status</th>
                        <th>Documents</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((p) => {
                        const status = STATUS[p.status] || { tone: "grey", text: cap(p.status) };
                        const detail = statusDetail(p, status.text);
                        return (
                          <tr
                            key={p.id}
                            className="hr-staff-row"
                            onClick={(e) => {
                              if (!e.target.closest("a")) navigate(`/staff/${p.id}`);
                            }}
                          >
                            <td>
                              <Link to={`/staff/${p.id}`} className="hr-staff-name">
                                <Person
                                  name={shownName(p.name)}
                                  sub={
                                    p.name_ar ? (
                                      <span className="hr-ar" style={{ fontSize: 13 }}>
                                        {p.name_ar}
                                      </span>
                                    ) : (
                                      p.staff_no
                                    )
                                  }
                                />
                              </Link>
                            </td>
                            <td>
                              <span className="hr-strong">{p.job_title || "—"}</span>
                              {p.team ? <span className="hr-sub">{p.team}</span> : null}
                            </td>
                            <td className="hr-num">{p.phone || "—"}</td>
                            <td className="hr-num">{fmtDay(p.start_date) || <span className="hr-muted">Not set</span>}</td>
                            <td>{p.app ? <span className="hr-from">{p.app}</span> : <span className="hr-muted">—</span>}</td>
                            <td>
                              <Pill tone={status.tone}>{status.text}</Pill>
                              {detail ? <span className="hr-sub">{detail}</span> : null}
                            </td>
                            <td>{p.docs ? <Pill tone={p.docs.tone}>{p.docs.text}</Pill> : null}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  {filtered || tab !== "all"
                    ? "No one matches. Change the search or the filters."
                    : auth.canWrite
                      ? "No staff files yet. Add the first person."
                      : "No staff files yet."}
                </Empty>
              )}
              {rows.length ? (
                <div className="hr-table-foot">
                  <span>Showing {people(rows.length)}</span>
                  {(data.staff || []).length >= 1000 ? <span>Only the first 1,000 are listed. Search to find someone.</span> : null}
                </div>
              ) : null}
            </Panel>
          );
        }}
      </Loaded>

      {adding ? (
        <AddPerson
          teams={teams}
          onClose={() => setAdding(false)}
          onAdded={(person) => {
            setAdding(false);
            if (person?.id) navigate(`/staff/${person.id}`);
            else state.reload();
          }}
        />
      ) : null}
    </div>
  );
}

export default Staff;
