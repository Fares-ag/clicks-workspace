import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate, useSearchParams } from "react-router-dom";
import DataTable from "../../components/DataTable/DataTable.jsx";
import {
  useJobsSummaryQuery,
  useListJobsQuery,
  useListSourcesQuery,
  useListTechniciansQuery,
  useListVendorsQuery,
} from "../../store/portalApi";
import {
  ATTENTION_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  STATUS_TABS,
  apiFiltersFromParams,
  datePresets,
  formatMoney,
  hasBarFilters,
  qatarToday,
  rememberList,
} from "./jobFilters";
import "./Jobs.css";
import { cur, tz } from "../../utils/market";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";
const PAGE_SIZE = 25;

function financeAccountLabel(user) {
  if (!user || typeof user !== "object") return "";
  return String(user.name || user.email || "").trim();
}

function AuditStatusPill({ status, reauditCount = 0, auditedBy, reauditedBy }) {
  const audited = status === "audited";
  const times = Number(reauditCount) || 0;
  const auditor = financeAccountLabel(auditedBy);
  const reauditor = financeAccountLabel(reauditedBy);
  return (
    <div className="job-audit-stack">
      <span className={`job-audit-pill ${audited ? "audited" : "pending"}`}>
        {audited ? "Audited" : "Not audited"}
      </span>
      {audited && auditor ? <span className="job-audit-by">by {auditor}</span> : null}
      {times > 0 ? (
        <span
          className="job-audit-pill reaudited"
          title={`Re-audited ${times} time${times === 1 ? "" : "s"}`}
        >
          {times > 1 ? `Re-audited ×${times}` : "Re-audited"}
        </span>
      ) : null}
      {times > 0 && reauditor ? <span className="job-audit-by">by {reauditor}</span> : null}
    </div>
  );
}

// Pinned to Qatar time: the From/To filters resolve as Qatar calendar days
// server-side and the CSV renders Qatar time, so a viewer on another timezone
// would otherwise see a table that disagrees with both.
function formatCompletedAt(value) {
  if (!value) return { date: "—", time: "" };
  const d = new Date(value);
  return {
    date: d.toLocaleDateString(undefined, { dateStyle: "medium", timeZone: tz() }),
    time: d.toLocaleTimeString(undefined, { timeStyle: "short", timeZone: tz() }),
  };
}

// Every job's display name is its technician-entered Job ID; legacy rows that
// never captured one fall back to the tail of the Mongo id.
function jobDisplayId(row) {
  const reference = String(row?.job_reference || "").trim();
  if (reference) return reference;
  const id = String(row?._id || "");
  return id ? `#${id.slice(-6)}` : "—";
}

function technicianDisplayName(row) {
  const tech = row?.assignedTechnician;
  if (tech && typeof tech === "object") {
    const name = `${tech.firstName || ""} ${tech.lastName || ""}`.trim();
    if (name) return name;
  }
  return String(row?.legacyTechnicianName || "").trim();
}

// The API names the file in Content-Disposition; cross-origin responses only
// expose that header when the server allows it, so fall back to the same shape.
function filenameFromDisposition(header) {
  if (!header) return "";
  const utf8 = /filename\*=\s*UTF-8''([^;]+)/i.exec(header);
  if (utf8 && utf8[1]) {
    try {
      return decodeURIComponent(utf8[1].trim());
    } catch {
      return utf8[1].trim();
    }
  }
  const quoted = /filename\s*=\s*"([^"]+)"/i.exec(header);
  if (quoted && quoted[1]) return quoted[1];
  const bare = /filename\s*=\s*([^;]+)/i.exec(header);
  if (bare && bare[1]) return bare[1].trim();
  return "";
}

function SummaryTile({ label, value, sub, tone = "" }) {
  return (
    <div className={`jobs-summary-tile${tone ? ` ${tone}` : ""}`}>
      <span className="jobs-summary-label">{label}</span>
      <strong className="jobs-summary-value">{value}</strong>
      {sub ? <span className="jobs-summary-sub">{sub}</span> : null}
    </div>
  );
}

function Jobs() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const token = useSelector((state) => state.auth.token);
  // The country chosen by someone who keeps several countries' books.
  const marketCode = useSelector((state) => state.auth.marketCode);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  // Everything that shapes the list lives in the address bar, so a refresh,
  // the back button and a shared link all show the same jobs.
  const statusFilter = searchParams.get("status") || "all";
  const currentPage = Math.max(Number(searchParams.get("page")) || 1, 1);
  const fromDate = searchParams.get("from") || "";
  const toDate = searchParams.get("to") || "";
  const paymentMethod = searchParams.get("method") || "";
  const vendorId = searchParams.get("vendor") || "";
  const technicianId = searchParams.get("tech") || "";
  const sourceId = searchParams.get("source") || "";
  const subSource = searchParams.get("sub") || "";
  const searchTerm = searchParams.get("q") || "";

  const filters = useMemo(() => apiFiltersFromParams(searchParams), [searchParams]);

  const { data, isLoading, isFetching } = useListJobsQuery({
    page: currentPage,
    limit: PAGE_SIZE,
    ...filters,
  });
  const { data: summary } = useJobsSummaryQuery(filters);
  const { data: vendorData } = useListVendorsQuery({});
  const { data: technicianData } = useListTechniciansQuery();
  const { data: sourceData } = useListSourcesQuery();

  const jobs = data?.jobs || [];
  const total = data?.total || 0;
  const vendors = vendorData?.vendors || [];
  const technicians = technicianData?.technicians || [];
  const sources = sourceData?.sources || [];
  // Sub sources follow the source chosen; with none chosen, every sub source
  // name once (the same name can sit under two sources).
  const subSourceOptions = useMemo(() => {
    const pool = sourceId ? sources.filter((source) => source._id === sourceId) : sources;
    const names = [...new Set(pool.flatMap((source) => source.subSources || []))];
    // One kept in the address but no longer listed still shows as chosen.
    if (subSource && !names.includes(subSource)) names.push(subSource);
    return names.sort((a, b) => a.localeCompare(b));
  }, [sources, sourceId, subSource]);
  const presets = useMemo(() => datePresets(), []);
  const activePreset = presets.find((p) => p.from === fromDate && p.to === toDate)?.key || "";

  // Any change to a filter starts again from page 1: page 2 of the old result
  // set means nothing against the new one.
  const updateParams = (changes, { keepPage = false } = {}) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === "" || value === null || value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    if (!keepPage) next.delete("page");
    setSearchParams(next, { replace: true });
  };

  // The delayed search must apply to the address bar as it is then, not as
  // it was when the timer started.
  const updateParamsRef = useRef(updateParams);
  updateParamsRef.current = updateParams;

  const setStatusFilter = (key) => updateParams({ status: key === "all" ? "" : key });
  const setPage = (page) => updateParams({ page: page > 1 ? page : "" }, { keepPage: true });
  const clearBarFilters = () =>
    updateParams({ from: "", to: "", method: "", vendor: "", tech: "", source: "", sub: "" });

  // Wait for a pause in typing before searching: every search reloads the
  // list and its totals.
  const searchTimer = useRef(null);
  const onSearch = (value) => {
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => updateParamsRef.current({ q: value.trim() }), 300);
  };
  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  const openJob = (row) => {
    rememberList(searchParams);
    navigate(`/jobs/${row._id}`);
  };

  // RTK Query cannot stream a file download, so the CSV goes out as a plain
  // fetch carrying the same bearer token the api slice attaches.
  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError("");
    let objectUrl = "";
    try {
      const qs = new URLSearchParams(filters).toString();
      const response = await fetch(
        `${API_BASE_URL}/finance/jobs/export.csv${qs ? `?${qs}` : ""}`,
        {
          method: "GET",
          headers: token
            ? { authorization: `Bearer ${token}`, ...(marketCode ? { "X-Country": marketCode } : {}) }
            : {},
        }
      );
      if (!response.ok) {
        throw new Error(
          response.status === 401 || response.status === 403
            ? "Your session expired. Sign in again to export."
            : `Export failed (${response.status})`
        );
      }
      const blob = await response.blob();
      const filename =
        filenameFromDisposition(response.headers.get("content-disposition")) ||
        `finance-jobs-${qatarToday()}.csv`;
      objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      link.style.visibility = "hidden";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Revoking synchronously can abort the download in some browsers.
      const pendingUrl = objectUrl;
      objectUrl = "";
      window.setTimeout(() => URL.revokeObjectURL(pendingUrl), 1000);
    } catch (err) {
      setExportError(err?.message || "Export failed. Please try again.");
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setExporting(false);
    }
  };

  const moneyCell = (value, className = "") => (
    <span className={`job-money ${className}`}>{formatMoney(value)}</span>
  );

  const columns = [
    {
      title: "Job",
      key: "job_reference",
      width: "12%",
      render: (row) => (
        <div className="job-id-cell">
          {/* The whole row is clickable; this button keeps it reachable by keyboard. */}
          <button
            type="button"
            className="job-id-link"
            onClick={(e) => {
              e.stopPropagation();
              openJob(row);
            }}
          >
            {jobDisplayId(row)}
          </button>
          {(row.attention || []).map((flag) => (
            <span
              key={flag}
              className="job-flag"
              title={ATTENTION_LABELS[flag]?.detail || ""}
            >
              {ATTENTION_LABELS[flag]?.short || flag}
            </span>
          ))}
        </div>
      ),
    },
    {
      title: "Client",
      key: "client",
      width: "13%",
      render: (row) => (
        <div className="job-client-cell">
          <div className="job-client-name">{row.clientName || "—"}</div>
          {row.clientMobileNumber ? (
            <div className="job-client-mobile">{row.clientMobileNumber}</div>
          ) : null}
          {row.businessName ? <span className="job-business-tag">{row.businessName}</span> : null}
        </div>
      ),
    },
    {
      // Where the job came from (owner, 5 Dec 2026).
      title: "Source",
      key: "source",
      width: "10%",
      render: (row) => {
        const name = row.source?.mainSourceName || "";
        const sub = String(row.subSource || "").trim();
        if (!name && !sub) return <span className="job-no-tech">—</span>;
        return (
          <div className="job-source-cell">
            <div className="job-source-name">{name || "—"}</div>
            {sub ? <div className="job-source-sub">{sub}</div> : null}
          </div>
        );
      },
    },
    {
      title: "Technician",
      key: "technician",
      width: "10%",
      render: (row) => {
        const name = technicianDisplayName(row);
        if (!name) return <span className="job-no-tech">—</span>;
        return <span className="job-tech-name">{name}</span>;
      },
    },
    {
      title: "Payment",
      key: "payment_method",
      width: "11%",
      render: (row) => {
        const method = String(row.payment_method || "").toLowerCase();
        const status = PAYMENT_STATUS_LABELS[row.payment_status] || "";
        return (
          <div className="job-pay-cell">
            {method ? (
              <span className={`job-pay-pill ${method}`}>
                {PAYMENT_METHOD_LABELS[method] || method}
              </span>
            ) : (
              <span className="job-pay-empty">—</span>
            )}
            <span className="job-pay-sub">
              {status}
              {row.settlement ? `${status ? " · " : ""}Settlement #${row.settlement.number}` : ""}
            </span>
          </div>
        );
      },
    },
    {
      title: "Completed",
      key: "completed_at",
      width: "10%",
      render: (row) => {
        // createdAt, not updatedAt: the server filters and exports legacy rows
        // (no completed_at) on createdAt.
        const { date, time } = formatCompletedAt(row.completed_at || row.createdAt);
        return (
          <div className="job-datetime-cell">
            <div className="job-date">{date}</div>
            {time ? <div className="job-time">{time}</div> : null}
          </div>
        );
      },
    },
    {
      title: "Revenue",
      key: "revenue",
      width: "8%",
      align: "right",
      render: (row) => {
        const money = row.finance_money || {};
        const off = (money.refunded || 0) + (money.waived || 0);
        return (
          <span className="job-money-stack">
            {moneyCell(money.revenue)}
            {off > 0 ? (
              <span
                className="job-money-note"
                title={`${cur()} ${formatMoney(money.gross)} charged`}
              >
                {money.waived ? "waived" : `−${formatMoney(off)} refund`}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      title: "Cost",
      key: "cost",
      width: "7%",
      align: "right",
      render: (row) => moneyCell(row.finance_money?.cost, "muted"),
    },
    {
      title: "Gross profit",
      key: "net",
      width: "8%",
      align: "right",
      render: (row) =>
        moneyCell(row.finance_money?.net, Number(row.finance_money?.net) < 0 ? "negative" : "strong"),
    },
    {
      title: "Audit",
      key: "finance_status",
      width: "11%",
      render: (row) => (
        <AuditStatusPill
          status={row.finance_status || "pending"}
          reauditCount={row.finance_reaudit_count}
          auditedBy={row.finance_audited_by}
          reauditedBy={row.finance_last_reaudited_by}
        />
      ),
    },
  ];

  const auditedShare =
    summary && summary.audited + summary.pending > 0
      ? Math.round((summary.audited / (summary.audited + summary.pending)) * 100)
      : 0;

  return (
    <div className="jobs-container">
      <div className="jobs-header-row">
        <div className="jobs-header-copy">
          <h1 className="jobs-title">Jobs</h1>
          <p className="jobs-subtitle">
            Completed jobs. Click a row to check its costs and mark it audited.
          </p>
        </div>
        <div className="jobs-filter-tabs" role="tablist" aria-label="Audit filter">
          {STATUS_TABS.map((tab) => {
            const active = tab.key === statusFilter;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`jobs-filter-tab${active ? " active" : ""}${
                  tab.key === "attention" ? " attention" : ""
                }${tab.key === "reaudited" ? " reaudited" : ""}`}
                onClick={() => setStatusFilter(tab.key)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="jobs-summary" aria-live="polite">
        <SummaryTile
          label="Jobs"
          value={(summary?.count ?? total).toLocaleString()}
          sub={
            summary
              ? `${summary.audited.toLocaleString()} audited · ${summary.pending.toLocaleString()} to do`
              : ""
          }
        />
        <SummaryTile
          label={`Revenue (${cur()})`}
          value={summary ? formatMoney(summary.revenue) : "—"}
          sub={
            summary && summary.refunded + summary.waived > 0
              ? `after ${formatMoney(summary.refunded + summary.waived)} refunded or waived`
              : ""
          }
        />
        <SummaryTile label={`Cost (${cur()})`} value={summary ? formatMoney(summary.cost) : "—"} />
        <SummaryTile
          label={`Gross profit (${cur()})`}
          value={summary ? formatMoney(summary.net) : "—"}
          tone={summary && summary.net < 0 ? "negative" : "positive"}
        />
        <div className="jobs-summary-tile">
          <span className="jobs-summary-label">Audited</span>
          <strong className="jobs-summary-value">{summary ? `${auditedShare}%` : "—"}</strong>
          <span className="jobs-progress" aria-hidden="true">
            <span style={{ width: `${auditedShare}%` }} />
          </span>
        </div>
        <button
          type="button"
          className={`jobs-summary-tile jobs-summary-button${
            summary?.attention ? " warning" : ""
          }`}
          onClick={() => setStatusFilter(statusFilter === "attention" ? "all" : "attention")}
          title="Jobs with a payment or price problem to look at"
        >
          <span className="jobs-summary-label">Needs attention</span>
          <strong className="jobs-summary-value">
            {summary ? summary.attention.toLocaleString() : "—"}
          </strong>
          <span className="jobs-summary-sub">
            {statusFilter === "attention" ? "Showing these · click to clear" : "Click to show only these"}
          </span>
        </button>
      </div>
      {summary?.truncated ? (
        <p className="jobs-summary-note">
          More than 10,000 jobs match. The totals above cover the newest 10,000; narrow the dates
          for exact totals.
        </p>
      ) : null}

      <div className="jobs-filter-bar">
        <div className="jobs-presets" role="group" aria-label="Date range">
          {presets.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className={`jobs-preset${activePreset === preset.key ? " active" : ""}`}
              onClick={() =>
                updateParams(
                  activePreset === preset.key
                    ? { from: "", to: "" }
                    : { from: preset.from, to: preset.to }
                )
              }
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="jobs-filter-field narrow">
          <label className="jobs-filter-label" htmlFor="jobs-filter-from">
            From
          </label>
          <input
            id="jobs-filter-from"
            type="date"
            className="jobs-filter-input"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => updateParams({ from: e.target.value })}
          />
        </div>

        <div className="jobs-filter-field narrow">
          <label className="jobs-filter-label" htmlFor="jobs-filter-to">
            To
          </label>
          <input
            id="jobs-filter-to"
            type="date"
            className="jobs-filter-input"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => updateParams({ to: e.target.value })}
          />
        </div>

        <div className="jobs-filter-field">
          <label className="jobs-filter-label" htmlFor="jobs-filter-technician">
            Technician
          </label>
          <select
            id="jobs-filter-technician"
            className="jobs-filter-input"
            value={technicianId}
            onChange={(e) => updateParams({ tech: e.target.value })}
          >
            <option value="">All technicians</option>
            {technicians.map((tech) => {
              const name = `${tech.firstName || ""} ${tech.lastName || ""}`.trim() || "Technician";
              return (
                <option key={tech._id} value={tech._id}>
                  {name}
                </option>
              );
            })}
          </select>
        </div>

        <div className="jobs-filter-field">
          <label className="jobs-filter-label" htmlFor="jobs-filter-source">
            Source
          </label>
          <select
            id="jobs-filter-source"
            className="jobs-filter-input"
            value={sourceId}
            onChange={(e) => {
              const next = e.target.value;
              const chosen = sources.find((source) => source._id === next);
              // A sub source that is not under the new source would match nothing.
              const keepSub = !next || !subSource || (chosen?.subSources || []).includes(subSource);
              updateParams({ source: next, sub: keepSub ? subSource : "" });
            }}
          >
            <option value="">All sources</option>
            {sources.map((source) => (
              <option key={source._id} value={source._id}>
                {source.isActive === false ? `${source.name} (inactive)` : source.name}
              </option>
            ))}
          </select>
        </div>

        <div className="jobs-filter-field">
          <label className="jobs-filter-label" htmlFor="jobs-filter-sub-source">
            Sub source
          </label>
          <select
            id="jobs-filter-sub-source"
            className="jobs-filter-input"
            value={subSource}
            disabled={!subSourceOptions.length}
            onChange={(e) => updateParams({ sub: e.target.value })}
          >
            <option value="">All sub sources</option>
            {subSourceOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="jobs-filter-field">
          <label className="jobs-filter-label" htmlFor="jobs-filter-payment">
            Payment method
          </label>
          <select
            id="jobs-filter-payment"
            className="jobs-filter-input"
            value={paymentMethod}
            onChange={(e) => updateParams({ method: e.target.value })}
          >
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((method) => (
              <option key={method.value} value={method.value}>
                {method.label}
              </option>
            ))}
          </select>
        </div>

        <div className="jobs-filter-field">
          <label className="jobs-filter-label" htmlFor="jobs-filter-vendor">
            Vendor
          </label>
          <select
            id="jobs-filter-vendor"
            className="jobs-filter-input"
            value={vendorId}
            onChange={(e) => updateParams({ vendor: e.target.value })}
          >
            <option value="">All vendors</option>
            {vendors.map((vendor) => (
              <option key={vendor._id} value={vendor._id}>
                {vendor.isActive === false ? `${vendor.name} (inactive)` : vendor.name}
              </option>
            ))}
          </select>
        </div>

        <div className="jobs-filter-actions">
          {hasBarFilters(searchParams) ? (
            <button type="button" className="jobs-filter-clear" onClick={clearBarFilters}>
              Clear filters
            </button>
          ) : null}
          <button
            type="button"
            className="jobs-export-btn"
            onClick={handleExportCsv}
            disabled={exporting}
          >
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
        </div>
      </div>

      {exportError ? (
        <div className="jobs-export-error" role="alert">
          {exportError}
        </div>
      ) : null}

      <DataTable
        title={`${total.toLocaleString()} job${total === 1 ? "" : "s"}${isFetching && !isLoading ? " · updating…" : ""}`}
        columns={columns}
        data={jobs}
        loading={isLoading}
        onRowClick={openJob}
        onSearch={onSearch}
        searchValue={searchTerm}
        searchPlaceholder="Search Job ID, client, phone, location…"
        hideFilterIcon
        filterButtonText=""
        pagination={{
          current: currentPage,
          total,
          pageSize: PAGE_SIZE,
          onChange: setPage,
        }}
      />
    </div>
  );
}

export default Jobs;
