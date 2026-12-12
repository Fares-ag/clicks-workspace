import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetStaffActivityQuery,
  useGetStaffActivityFiltersQuery,
  useLazyExportStaffActivityCSVQuery,
} from "../../store/staffActivityApi";
import DataTable from "../../components/DataTable/DataTable.jsx";
import { currentMarket } from "../../utils/market";
import { wallClockInZone, zonedWallClockToDate } from "../../utils/marketTime";
import "../TechnicianLogs/TechnicianLogs.css";
import "./DispatcherLogs.css";

/**
 * Dispatcher Logs (owner, 12 Dec 2026): everything office staff do, in words.
 * Who, when, which job, which technicians, from which device. Full admins only.
 */

const PAGE_SIZE = 50;
const DEFAULT_ROLE = "Job Dispatcher";

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "custom", label: "Pick dates" },
];

/** The instant a calendar day starts on the market's clock. */
function startOfDay(date, timeZone) {
  const wall = wallClockInZone(date, timeZone);
  return zonedWallClockToDate({ year: wall.year, month: wall.month, day: wall.day, hour: 0, minute: 0 }, timeZone);
}

/** A "Pick dates" box value ("2026-12-12T16:30"), read on the market's clock. */
function fromBox(value, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || "");
  if (!m) return undefined;
  return zonedWallClockToDate(
    { year: +m[1], month: +m[2] - 1, day: +m[3], hour: +m[4], minute: +m[5] },
    timeZone
  ).toISOString();
}

function periodRange(period, custom, timeZone) {
  const now = new Date();
  const today = startOfDay(now, timeZone);
  const day = 864e5;
  switch (period) {
    case "today":
      return { from: today.toISOString() };
    case "yesterday":
      return { from: new Date(today.getTime() - day).toISOString(), to: new Date(today.getTime() - 1).toISOString() };
    case "7d":
      return { from: new Date(today.getTime() - 6 * day).toISOString() };
    case "30d":
      return { from: new Date(today.getTime() - 29 * day).toISOString() };
    default:
      return { from: fromBox(custom.from, timeZone), to: fromBox(custom.to, timeZone) };
  }
}

function formatWhen(value, timeZone) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZone,
  });
}

const FLAG_TEXT = {
  on_the_way: "Taken while on the way",
  failed_sign_in: "Failed sign-in",
  deleted: "Deleted",
};

function ChangesToggle({ changes }) {
  const [open, setOpen] = useState(false);
  if (!changes || typeof changes !== "object" || !Object.keys(changes).length) return null;
  return (
    <>
      <button type="button" className="tech-log-meta-toggle" onClick={() => setOpen((v) => !v)}>
        {open ? "Hide changes" : "Changes"}
      </button>
      {open ? <pre className="tech-log-meta-json">{JSON.stringify(changes, null, 2)}</pre> : null}
    </>
  );
}

function DispatcherLogs() {
  const timeZone = currentMarket().timezone || "Asia/Qatar";
  const [page, setPage] = useState(1);
  const [period, setPeriod] = useState("today");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [role, setRole] = useState(DEFAULT_ROLE);
  const [adminId, setAdminId] = useState("");
  const [group, setGroup] = useState("");
  // One kind of step, from a summary card ("Cancelled").
  const [action, setAction] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const range = useMemo(() => periodRange(period, custom, timeZone), [period, custom, timeZone]);
  const queryArgs = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      search: debouncedSearch || undefined,
      admin_id: adminId || undefined,
      // One person chosen: their steps whatever their role.
      role: adminId ? undefined : role || undefined,
      group: action ? undefined : group || undefined,
      action: action || undefined,
      from: range.from,
      to: range.to,
    }),
    [page, debouncedSearch, adminId, role, group, action, range]
  );

  // Today's view refreshes itself, so a move shows up while the page is open.
  const { data, isLoading, isFetching } = useGetStaffActivityQuery(queryArgs, {
    pollingInterval: period === "today" && page === 1 ? 30000 : 0,
  });
  const { data: filters } = useGetStaffActivityFiltersQuery();
  const [exportCSV, { isLoading: isExporting }] = useLazyExportStaffActivityCSVQuery();

  const entries = data?.entries || [];
  const total = data?.pagination?.total || 0;
  const summary = data?.summary;

  const staffOptions = useMemo(() => {
    const all = filters?.staff || [];
    return role && !adminId ? all.filter((s) => s.role === role) : all;
  }, [filters, role, adminId]);

  const reset = (fn) => (value) => {
    fn(value);
    setPage(1);
  };

  const handleExport = async () => {
    try {
      const csv = await exportCSV({ ...queryArgs, page: 1, tz: timeZone }).unwrap();
      const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `dispatcher-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      alert("Failed to export the log. Please try again.");
    }
  };

  const columns = [
    {
      title: "When",
      key: "at",
      width: "13%",
      render: (row) => <span className="tech-log-when">{formatWhen(row.at, timeZone)}</span>,
    },
    {
      title: "Who",
      key: "admin",
      width: "15%",
      render: (row) => (
        <button
          type="button"
          className="dl-person"
          title="Show only this person"
          onClick={() => {
            setAdminId(row.admin.id);
            setPage(1);
          }}
        >
          <span className="tech-log-tech-name">{row.admin.name}</span>
          <span className="tech-log-tech-phone">{row.admin.role || "—"}</span>
        </button>
      ),
    },
    {
      title: "What",
      key: "action",
      width: "16%",
      render: (row) => (
        <span className={`dl-badge dl-badge--${row.flag ? "alert" : row.group}`}>{row.action_label}</span>
      ),
    },
    {
      title: "Details",
      key: "text",
      width: "40%",
      render: (row) => (
        <div className="dl-details">
          <span className="dl-text">{row.text}</span>
          <div className="dl-details-links">
            {row.flag ? <span className="dl-flag">{FLAG_TEXT[row.flag] || row.flag}</span> : null}
            {row.job?.id ? (
              <Link className="dl-link" to={`/jobs/${row.job.id}`}>
                Open job
              </Link>
            ) : null}
            {row.lead_id ? (
              <Link className="dl-link" to={`/leads/${row.lead_id}`}>
                Open lead
              </Link>
            ) : null}
            <ChangesToggle changes={row.changes} />
          </div>
        </div>
      ),
    },
    {
      title: "Device",
      key: "device",
      width: "16%",
      render: (row) => (
        <div className="tech-log-device">
          <span>{row.device || "—"}</span>
          {row.ip ? <span className="tech-log-status-code">{row.ip}</span> : null}
        </div>
      ),
    },
  ];

  const cards = summary
    ? [
        { key: "", label: "Steps", value: summary.total },
        { label: "Jobs made", value: summary.jobs_made, note: "from leads or Add Job", still: true },
        {
          key: "reassign",
          label: "Moved to another technician",
          value: summary.reassigns,
          note: summary.reassigns_on_the_way
            ? `${summary.reassigns_on_the_way} taken while on the way`
            : null,
          alert: summary.reassigns_on_the_way > 0,
        },
        { action: "job.cancel", label: "Cancelled", value: summary.cancels },
        {
          key: "signins",
          label: "Sign-ins",
          value: summary.sign_ins,
          note: summary.failed_sign_ins ? `${summary.failed_sign_ins} failed` : null,
          alert: summary.failed_sign_ins > 0,
        },
      ]
    : [];

  const chosenPerson = adminId ? (filters?.staff || []).find((s) => s.id === adminId) : null;

  return (
    <div className="tech-logs-container">
      <div className="tech-logs-header">
        <div>
          <h1 className="tech-logs-title">Dispatcher Logs</h1>
          <p className="tech-logs-subtitle">
            Everything office staff do: sign-ins, leads, jobs made, technicians given and moved,
            edits, holds and cancellations, with the device it came from.
          </p>
        </div>
        <button
          type="button"
          className="tech-logs-export"
          onClick={handleExport}
          disabled={isExporting || total === 0}
        >
          {isExporting ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      <div className="dl-toolbar">
        <div className="dl-periods" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              type="button"
              key={p.value}
              className={`dl-period${period === p.value ? " active" : ""}`}
              onClick={() => {
                setPeriod(p.value);
                setPage(1);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        {period === "custom" ? (
          <div className="dl-custom">
            <label>
              From
              <input
                type="datetime-local"
                value={custom.from}
                onChange={(e) => reset(setCustom)({ ...custom, from: e.target.value })}
              />
            </label>
            <label>
              To
              <input
                type="datetime-local"
                value={custom.to}
                onChange={(e) => reset(setCustom)({ ...custom, to: e.target.value })}
              />
            </label>
          </div>
        ) : null}
        <div className="dl-selects">
          <label>
            Role
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setAdminId("");
                setPage(1);
              }}
            >
              <option value="">All office staff</option>
              {(filters?.roles || [DEFAULT_ROLE]).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            Person
            <select value={adminId} onChange={(e) => reset(setAdminId)(e.target.value)}>
              <option value="">Everyone</option>
              {staffOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.active ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Type
            <select
              value={action ? "" : group}
              onChange={(e) => {
                setAction("");
                reset(setGroup)(e.target.value);
              }}
            >
              <option value="">Everything</option>
              {(filters?.groups || []).map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {summary ? (
        <div className="dl-cards">
          {cards.map((card) => (
            <button
              type="button"
              key={card.label}
              className={`dl-card${card.alert ? " dl-card--alert" : ""}${
                (card.action ? action === card.action : !action && card.key && group === card.key)
                  ? " active"
                  : ""
              }`}
              disabled={card.still}
              onClick={() => {
                if (card.action) {
                  setAction(action === card.action ? "" : card.action);
                } else {
                  setAction("");
                  setGroup(group === card.key ? "" : card.key);
                }
                setPage(1);
              }}
            >
              <span className="dl-card-value">{card.value}</span>
              <span className="dl-card-label">{card.label}</span>
              {card.note ? <span className="dl-card-note">{card.note}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {summary?.people?.length && !adminId ? (
        <div className="dl-people">
          {summary.people.map((p) => (
            <button
              type="button"
              key={p.id}
              className="tech-logs-chip"
              onClick={() => reset(setAdminId)(p.id)}
              title={p.role}
            >
              {p.name} <strong>{p.count}</strong>
            </button>
          ))}
        </div>
      ) : null}

      {chosenPerson ? (
        <div className="tech-logs-scope">
          Showing {chosenPerson.name} only.
          <button type="button" onClick={() => reset(setAdminId)("")}>
            Show everyone
          </button>
        </div>
      ) : null}

      <DataTable
        title="Activity"
        columns={columns}
        data={entries}
        loading={isLoading}
        fetching={isFetching}
        onSearch={setSearch}
        searchPlaceholder="Search Job ID, customer name or phone…"
        actionIcons={[]}
        hasBorders
        pagination={{
          current: page,
          total,
          pageSize: PAGE_SIZE,
          onChange: setPage,
        }}
      />
    </div>
  );
}

export default DispatcherLogs;
