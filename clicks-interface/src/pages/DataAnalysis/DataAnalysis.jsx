import React, { useMemo, useState } from "react";
import { useDispatch } from "react-redux";
import { Link } from "react-router-dom";
import { useGetSourcesQuery } from "../../store/sourceApi";
import {
  dataAnalysisApi,
  useGetAnalysisDashboardQuery,
  useGetAnalysisIssuesQuery,
  useGetAnalysisVehiclesQuery,
  useGetAnalysisCustomersQuery,
  useGetAnalysisServicesQuery,
  useGetAnalysisSourcesQuery,
  useGetAnalysisTimeQuery,
  useGetAnalysisLocationsQuery,
  useGetAnalysisCrosstabsQuery,
  useGetAnalysisJobsQuery,
  useGetAnalysisCatalogsQuery,
  useGetAnalysisQualityQuery,
  usePreviewAnalysisQualityMutation,
  useApplyAnalysisQualityMutation,
  useAddAnalysisAliasMutation,
  useLazyExportAnalysisQuery,
} from "../../store/dataAnalysisApi";
import { isHiddenSourceName } from "../../utils/systemSources";
import {
  BarList,
  BusyTimesCard,
  ChartCard,
  CustomersCard,
  Highlights,
  HourCard,
  KpiTile,
  MatrixCard,
  OverviewSkeleton,
  RatingsCard,
  SpeedCard,
  TableSkeleton,
  TechniciansCard,
  TrendCard,
  WeekdayCard,
  formatMoney,
  formatNumber,
  revenueColumn,
  shareColumn,
  ticketColumn,
} from "./DataAnalysisCharts";
import "./DataAnalysis.css";
import LostLeadsTab from "./LostLeadsTab";
import { curCode } from "../../utils/market";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "issues", label: "Issues" },
  { id: "vehicles", label: "Vehicles" },
  { id: "customers", label: "Customers" },
  { id: "services", label: "Services" },
  { id: "sources", label: "Sources & time" },
  { id: "locations", label: "Locations" },
  { id: "quality", label: "Data quality" },
  { id: "jobs", label: "Jobs" },
  { id: "lost", label: "Lost leads" },
];

const DATE_PRESETS = [
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "12m", label: "12 months", days: 365 },
  { id: "all", label: "All time", days: null },
];

function toYmd(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function rangeFromPreset(preset) {
  if (preset === "all") return { from: "", to: "" };
  const days = DATE_PRESETS.find((row) => row.id === preset)?.days || 365;
  const to = new Date();
  const from = new Date();
  from.setDate(to.getDate() - days);
  return { from: toYmd(from), to: toYmd(to) };
}

function money(value) {
  return `${curCode()} ${Number(value || 0).toLocaleString()}`;
}

function maxCount(rows, key = "count") {
  return Math.max(1, ...rows.map((row) => Number(row[key]) || 0));
}

const PAYMENT_LABELS = {
  cash: "Cash",
  card: "Card",
  fawran: "Fawran",
  wallet: "Wallet",
  membership: "Membership",
  waived: "Waived",
  pay_later: "Pay later",
};

const COVERAGE_LABELS = {
  issueMatched: "issue matched",
  vehicleMatched: "vehicle matched",
  hasPlate: "has plate",
  hasCoords: "has coords",
};

function paymentLabel(method) {
  if (!method || method === "unknown") return "Not recorded";
  return PAYMENT_LABELS[method] || String(method).replace(/_/g, " ");
}

/** Adds each row's share of the total, for lists the server sends without one. */
function withShare(rows, key = "count") {
  const total = (rows || []).reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
  return (rows || []).map((row) => ({
    ...row,
    share: total ? Math.round(((Number(row[key]) || 0) / total) * 1000) / 10 : 0,
  }));
}

function Confidence({ value }) {
  const score = Number(value) || 0;
  const cls = score >= 0.85 ? "high" : score < 0.6 ? "low" : "";
  return <span className={`data-analysis-confidence ${cls}`}>{Math.round(score * 100)}%</span>;
}

function SimpleTable({ columns, rows, empty = "No rows for this filter." }) {
  if (!rows?.length) return <div className="data-analysis-empty">{empty}</div>;
  return (
    <table className="data-analysis-table">
      <thead>
        <tr>
          {columns.map((col) => (
            <th key={col.key}>{col.title}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={row.id || row.key || index}>
            {columns.map((col) => (
              <td key={col.key}>{col.render ? col.render(row) : row[col.key]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DataAnalysis() {
  const [tab, setTab] = useState("overview");
  const [preset, setPreset] = useState("12m");
  const [jobStatus, setJobStatus] = useState("completed");
  const [sourceId, setSourceId] = useState("");
  const [view, setView] = useState("canonical");
  const [excludeHistorical, setExcludeHistorical] = useState(true);
  const [canonicalIssueId, setCanonicalIssueId] = useState("");
  const [canonicalMake, setCanonicalMake] = useState("");
  const [qualityField, setQualityField] = useState("issue");
  const [expanded, setExpanded] = useState("");
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(null);
  const [aliasDraft, setAliasDraft] = useState({ alias: "", canonicalIssueId: "" });

  const filters = useMemo(() => {
    const range = rangeFromPreset(preset);
    return {
      ...range,
      jobStatus,
      sourceId,
      view,
      excludeHistoricalImport: excludeHistorical,
      canonicalIssueId,
      canonicalMake,
    };
  }, [preset, jobStatus, sourceId, view, excludeHistorical, canonicalIssueId, canonicalMake]);

  const { data: sourceData } = useGetSourcesQuery();
  const sources = (sourceData?.sources || []).filter(
    (row) => row && !isHiddenSourceName(row.mainSourceName)
  );
  const { data: catalogs } = useGetAnalysisCatalogsQuery();

  // The Overview is ONE request. It used to ask for the overview and the whole
  // issues list (which that tab never showed) every time the page opened.
  const dashboard = useGetAnalysisDashboardQuery(filters, {
    skip: tab !== "overview" && tab !== "customers",
  });
  const issues = useGetAnalysisIssuesQuery(filters, { skip: tab !== "issues" });
  const vehicles = useGetAnalysisVehiclesQuery(filters, { skip: tab !== "vehicles" });
  const customers = useGetAnalysisCustomersQuery(
    { ...filters, page, limit: 20 },
    { skip: tab !== "customers" }
  );
  const services = useGetAnalysisServicesQuery(filters, { skip: tab !== "services" });
  const sourcesMix = useGetAnalysisSourcesQuery(filters, { skip: tab !== "sources" });
  const time = useGetAnalysisTimeQuery(filters, { skip: tab !== "sources" });
  const locations = useGetAnalysisLocationsQuery(filters, { skip: tab !== "locations" });
  const crosstabs = useGetAnalysisCrosstabsQuery(
    { ...filters, rows: "issue", cols: "make" },
    { skip: tab !== "issues" }
  );
  const jobs = useGetAnalysisJobsQuery({ ...filters, page, limit: 20 }, { skip: tab !== "jobs" });
  const quality = useGetAnalysisQualityQuery(
    { ...filters, field: qualityField, page, limit: 20 },
    { skip: tab !== "quality" }
  );

  const [previewQuality] = usePreviewAnalysisQualityMutation();
  const [applyQuality, { isLoading: applying }] = useApplyAnalysisQualityMutation();
  const [addAlias, { isLoading: aliasing }] = useAddAnalysisAliasMutation();
  const [exportCsv] = useLazyExportAnalysisQuery();

  // Start loading a tab when the pointer reaches it, so it is usually ready by
  // the time it is clicked. Answers already in memory are not asked for again.
  const dispatch = useDispatch();
  const warmTab = (id) => {
    const paged = { ...filters, page: 1, limit: 20 };
    const plan =
      {
        overview: [["getAnalysisDashboard", filters]],
        issues: [
          ["getAnalysisIssues", filters],
          ["getAnalysisCrosstabs", { ...filters, rows: "issue", cols: "make" }],
        ],
        vehicles: [["getAnalysisVehicles", filters]],
        customers: [
          ["getAnalysisCustomers", paged],
          ["getAnalysisDashboard", filters],
        ],
        services: [["getAnalysisServices", filters]],
        sources: [
          ["getAnalysisSources", filters],
          ["getAnalysisTime", filters],
        ],
        locations: [["getAnalysisLocations", filters]],
        jobs: [["getAnalysisJobs", paged]],
        lost: [["getAnalysisLostLeads", { from: filters.from, to: filters.to, page: 1, limit: 25 }]],
      }[id] || [];
    plan.forEach(([endpoint, args]) =>
      dispatch(dataAnalysisApi.util.prefetch(endpoint, args, { ifOlderThan: 60 }))
    );
  };

  const download = async (dataset) => {
    const csv = await exportCsv({ ...filters, dataset }).unwrap();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `data-analysis-${dataset}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openPreview = async (row) => {
    const result = await previewQuality({
      ...filters,
      field: qualityField,
      raw: row.raw,
      canonical: row.suggested,
    }).unwrap();
    setPreview({ row, result });
  };

  const confirmApply = async () => {
    if (!preview) return;
    await applyQuality({
      ...filters,
      field: qualityField,
      raw: preview.row.raw,
      canonical: preview.row.suggested,
      alsoUpdateLeads: true,
      matchedCount: preview.result.matchedCount,
    }).unwrap();
    setPreview(null);
  };

  const activeQuery = {
    overview: dashboard,
    issues,
    vehicles,
    customers,
    services,
    sources: sourcesMix,
    locations,
    quality,
    jobs,
  }[tab === "sources" ? "sources" : tab];

  const board = dashboard.data;
  const trendItems = board?.trend?.items || [];
  // Filters changed and the new answer is on its way: the old one stays on
  // screen, slightly faded, instead of the page blanking.
  const updating = Boolean(activeQuery?.isFetching && !activeQuery?.isLoading);

  return (
    <div className="data-analysis-page">
      <div className="data-analysis-header">
        <div>
          <h1 className="data-analysis-title">Data Analysis</h1>
          <p className="data-analysis-subtitle">
            Cleaned customers, vehicles, issues, services, sources, and locations.
            Expand any row to see the original spellings behind the number.
          </p>
        </div>
        <div className="data-analysis-actions">
          <button type="button" onClick={() => download(tab === "overview" ? "issues" : tab)}>
            Export CSV
          </button>
        </div>
      </div>

      <div className="data-analysis-banner">
        <span>
          Numbers use cleaned values by default. Toggle raw to see stored text, or open Data quality
          to approve fixes.
        </span>
        <button
          type="button"
          className={`data-analysis-chip ${view === "canonical" ? "active" : ""}`}
          onClick={() => setView(view === "canonical" ? "raw" : "canonical")}
        >
          {view === "canonical" ? "Canonical" : "Raw"}
        </button>
      </div>

      <div className="data-analysis-filters">
        {DATE_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`data-analysis-chip ${preset === item.id ? "active" : ""}`}
            onClick={() => {
              setPreset(item.id);
              setPage(1);
            }}
          >
            {item.label}
          </button>
        ))}
        {tab !== "lost" && (
        <>
        <select value={jobStatus} onChange={(e) => setJobStatus(e.target.value)}>
          <option value="completed">Completed</option>
          <option value="all">All statuses</option>
        </select>
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          <option value="">All sources</option>
          {sources.map((row) => (
            <option key={row._id} value={row._id}>
              {row.mainSourceName}
            </option>
          ))}
        </select>
        <select
          value={canonicalIssueId}
          onChange={(e) => setCanonicalIssueId(e.target.value)}
        >
          <option value="">All issues</option>
          {(catalogs?.issues || []).map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={excludeHistorical}
            onChange={(e) => setExcludeHistorical(e.target.checked)}
          />{" "}
          Hide historical import
        </label>
        </>
        )}
      </div>

      <div className="data-analysis-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`data-analysis-tab ${tab === item.id ? "active" : ""}`}
            onMouseEnter={() => warmTab(item.id)}
            onFocus={() => warmTab(item.id)}
            onClick={() => {
              setTab(item.id);
              setPage(1);
              setExpanded("");
            }}
          >
            {item.label}
          </button>
        ))}
        {updating && <span className="data-analysis-updating">Updating…</span>}
      </div>

      {activeQuery?.isError && (
        <div className="data-analysis-error">
          {activeQuery.error?.data?.message || "Failed to load data analysis."}
        </div>
      )}
      {activeQuery?.isLoading && (tab === "overview" ? <OverviewSkeleton /> : <TableSkeleton />)}

      <div className={`data-analysis-body ${updating ? "is-updating" : ""}`}>
      {tab === "lost" && <LostLeadsTab range={{ from: filters.from, to: filters.to }} />}
      {tab === "overview" && board && (
        <>
          <div className="data-analysis-kpis">
            <KpiTile
              label="Jobs"
              value={formatNumber(board.jobs)}
              change={board.changes?.jobs}
              spark={trendItems.map((row) => row.jobs)}
              sparkLabel="Jobs over the period"
            />
            <KpiTile
              label="Revenue"
              value={money(board.revenue)}
              change={board.changes?.revenue}
              spark={trendItems.map((row) => row.revenue)}
              sparkLabel="Revenue over the period"
            />
            <KpiTile
              label="Avg ticket"
              value={money(board.avgTicket)}
              change={board.changes?.avgTicket}
              spark={trendItems.filter((row) => row.jobs).map((row) => row.avgTicket)}
              sparkLabel="Average ticket over the period"
            />
            <KpiTile
              label="Customers"
              value={formatNumber(board.uniqueCustomers)}
              change={board.changes?.uniqueCustomers}
            />
            <KpiTile
              label="Repeat rate"
              value={`${board.repeatRate}%`}
              note={`${formatNumber(board.repeatCustomers)} customers booked again`}
            />
          </div>
          <div className="data-analysis-coverage">
            {Object.entries(board.coverage || {}).map(([key, value]) => (
              <div key={key} className="data-analysis-coverage-item">
                <div>
                  <strong>{value}%</strong> {COVERAGE_LABELS[key] || key.replace(/([A-Z])/g, " $1").toLowerCase()}
                </div>
                <div className="data-analysis-meter" aria-hidden="true">
                  <span style={{ width: `${Math.max(0, Math.min(100, Number(value) || 0))}%` }} />
                </div>
              </div>
            ))}
          </div>
          {board.sampled && (
            <div className="data-analysis-hint">
              This period has more jobs than one screen can summarise: the charts use the most recent 60,000.
            </div>
          )}

          <Highlights data={board} />
          <TrendCard trend={board.trend} />

          <div className="data-analysis-grid-2">
            <ChartCard title="Top issues" subtitle="What customers called about">
              <BarList
                rows={board.topIssues}
                labelKey="label"
                labelTitle="Issue"
                subKey="jobType"
                columns={[shareColumn, revenueColumn]}
              />
            </ChartCard>
            <ChartCard title="Services" subtitle="Jobs by service type, with what a job brings in">
              <BarList
                rows={board.services}
                labelKey="jobType"
                labelTitle="Service"
                columns={[shareColumn, ticketColumn]}
              />
            </ChartCard>
          </div>

          <div className="data-analysis-grid-2 data-analysis-grid-2--wide">
            <BusyTimesCard time={board.time} />
            <ChartCard title="Sources" subtitle="Where the jobs came from">
              <BarList
                rows={board.sources}
                labelKey="name"
                labelTitle="Source"
                columns={[shareColumn, revenueColumn]}
              />
            </ChartCard>
          </div>

          <div className="data-analysis-grid-3">
            <ChartCard title="Top areas" subtitle="Where the jobs were">
              <BarList rows={board.topAreas} labelKey="areaLabel" labelTitle="Area" columns={[shareColumn]} />
            </ChartCard>
            <ChartCard title="Top makes" subtitle="Which cars we served">
              <BarList rows={board.topMakes} labelKey="make" labelTitle="Make" columns={[shareColumn]} />
            </ChartCard>
            <ChartCard title="Payment methods" subtitle="How customers paid">
              <BarList
                rows={(board.payments || []).map((row) => ({ ...row, name: paymentLabel(row.method) }))}
                labelKey="name"
                labelTitle="Method"
                columns={[shareColumn]}
              />
            </ChartCard>
          </div>

          <div className="data-analysis-grid-3">
            <SpeedCard durations={board.durations} statuses={board.statuses} />
            <RatingsCard ratings={board.ratings} />
            <CustomersCard data={board} />
          </div>

          <TechniciansCard technicians={board.technicians} />
        </>
      )}

      {tab === "issues" && issues.data && (
        <>
        <div className="data-analysis-card">
          <h2>Issues</h2>
          <SimpleTable
            rows={issues.data.items || []}
            columns={[
              {
                key: "label",
                title: "Canonical issue",
                render: (row) => (
                  <div>
                    <button
                      type="button"
                      className="data-analysis-link"
                      onClick={() => setExpanded(expanded === row.id ? "" : row.id)}
                    >
                      {row.label}
                    </button>
                    {expanded === row.id && (
                      <div className="data-analysis-raw">
                        {(row.rawValues || []).map((raw) => (
                          <div key={raw.raw}>
                            {raw.raw || "(blank)"} — {raw.count}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ),
              },
              { key: "jobType", title: "Job type" },
              { key: "count", title: "Jobs" },
              {
                key: "bar",
                title: "",
                render: (row) => (
                  <div className="data-analysis-bar">
                    <span style={{ width: `${(row.count / maxCount(issues.data.items || [])) * 100}%` }} />
                  </div>
                ),
              },
              {
                key: "revenue",
                title: "Revenue",
                render: (row) => money(row.revenue),
              },
              { key: "percentage", title: "%" },
              { key: "topMake", title: "Top make" },
              { key: "topArea", title: "Top area" },
              {
                key: "open",
                title: "",
                render: (row) => (
                  <button
                    type="button"
                    className="data-analysis-link"
                    onClick={() => {
                      setCanonicalIssueId(row.id);
                      setTab("jobs");
                    }}
                  >
                    View jobs
                  </button>
                ),
              },
            ]}
          />
        </div>
        <MatrixCard
          title="Issue × make"
          subtitle="Which issues come with which cars"
          data={crosstabs.data}
        />
        </>
      )}

      {tab === "vehicles" && vehicles.data && (
        <>
        <div className="data-analysis-grid-2">
          <ChartCard title="Makes" subtitle="Jobs and revenue by make">
            <BarList
              rows={withShare(vehicles.data.makes)}
              labelKey="make"
              labelTitle="Make"
              limit={12}
              columns={[shareColumn, revenueColumn]}
            />
          </ChartCard>
          <ChartCard title="Top models" subtitle="With the issue seen most on each">
            <BarList
              rows={(vehicles.data.models || []).map((row) => ({
                ...row,
                name: [row.make, row.model].filter(Boolean).join(" ") || "Unmapped",
              }))}
              labelKey="name"
              labelTitle="Model"
              limit={12}
              columns={[{ key: "topIssue", title: "Top issue" }]}
            />
          </ChartCard>
        </div>
        <div className="data-analysis-card">
          <h2>Models</h2>
          <SimpleTable
            rows={vehicles.data.models || []}
            columns={[
              { key: "make", title: "Make" },
              { key: "model", title: "Model" },
              { key: "count", title: "Jobs" },
              { key: "topIssue", title: "Top issue" },
              {
                key: "raw",
                title: "Raw spellings",
                render: (row) =>
                  (row.rawValues || [])
                    .map((item) => item.raw)
                    .filter(Boolean)
                    .slice(0, 4)
                    .join(" · "),
              },
            ]}
          />
        </div>
        </>
      )}

      {tab === "customers" && customers.data && (
        <>
        <div className="data-analysis-grid-2">
          <CustomersCard data={board} />
          <ChartCard title="Most frequent customers" subtitle="Jobs in this period, on this page of the list">
            <BarList
              rows={customers.data.items || []}
              labelKey="displayName"
              labelTitle="Customer"
              subKey="topIssue"
              valueKey="jobs"
              limit={8}
              columns={[revenueColumn]}
            />
          </ChartCard>
        </div>
        <div className="data-analysis-card">
          <h2>Repeat customers</h2>
          <SimpleTable
            rows={customers.data.items || []}
            columns={[
              { key: "displayName", title: "Name" },
              { key: "phoneKey", title: "Phone key" },
              { key: "jobs", title: "Jobs" },
              { key: "revenue", title: "Revenue", render: (row) => money(row.revenue) },
              { key: "topIssue", title: "Top issue" },
              { key: "topMake", title: "Car" },
              { key: "nameVariantCount", title: "Name variants" },
            ]}
          />
          <div className="data-analysis-actions" style={{ marginTop: 12 }}>
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <span>
              Page {customers.data.page} of{" "}
              {Math.max(1, Math.ceil((customers.data.total || 0) / (customers.data.limit || 20)))}
            </span>
            <button
              type="button"
              disabled={page * (customers.data.limit || 20) >= (customers.data.total || 0)}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
        </>
      )}

      {tab === "services" && services.data && (
        <>
        <div className="data-analysis-grid-2">
          <ChartCard title="Jobs by service" subtitle="How often each service is asked for">
            <BarList
              rows={withShare(services.data.items)}
              labelKey="jobType"
              labelTitle="Service"
              limit={12}
              columns={[shareColumn]}
            />
          </ChartCard>
          <ChartCard title="Revenue by service" subtitle="What each service brings in">
            <BarList
              rows={[...(services.data.items || [])]
                .sort((a, b) => (b.revenue || 0) - (a.revenue || 0))
                .map((row) => ({ ...row, avgTicket: row.count ? row.revenue / row.count : 0 }))}
              labelKey="jobType"
              labelTitle="Service"
              valueKey="revenue"
              valueTitle="Revenue"
              valueFormat={formatMoney}
              limit={12}
              columns={[ticketColumn]}
            />
          </ChartCard>
        </div>
        <div className="data-analysis-card">
          <h2>Services</h2>
          <SimpleTable
            rows={services.data.items || []}
            columns={[
              { key: "jobType", title: "Job type" },
              { key: "count", title: "Jobs" },
              { key: "revenue", title: "Revenue", render: (row) => money(row.revenue) },
              {
                key: "issues",
                title: "Nested issues",
                render: (row) =>
                  (row.issues || [])
                    .map((item) => `${item.label} (${item.count})`)
                    .join(" · "),
              },
            ]}
          />
        </div>
        </>
      )}

      {tab === "sources" && (
        <>
          {sourcesMix.data && (
            <ChartCard title="Sources" subtitle="Where the jobs came from">
              <BarList
                rows={withShare(sourcesMix.data.items)}
                labelKey="name"
                labelTitle="Source"
                limit={20}
                columns={[shareColumn, revenueColumn, { key: "topIssue", title: "Top issue" }]}
              />
            </ChartCard>
          )}
          {time.data && (
            <>
              <BusyTimesCard time={time.data} />
              <div className="data-analysis-grid-2">
                <HourCard hours={time.data.hours} />
                <WeekdayCard weekdays={time.data.weekdays} />
              </div>
              <details className="data-analysis-card data-analysis-details">
                <summary>Hour of day as a table</summary>
                <SimpleTable
                  rows={time.data.hours || []}
                  columns={[
                    { key: "hour", title: "Hour" },
                    { key: "count", title: "Jobs" },
                    {
                      key: "bar",
                      title: "",
                      render: (row) => (
                        <div className="data-analysis-bar">
                          <span
                            style={{
                              width: `${(row.count / maxCount(time.data.hours || [])) * 100}%`,
                            }}
                          />
                        </div>
                      ),
                    },
                  ]}
                />
              </details>
            </>
          )}
        </>
      )}

      {tab === "locations" && locations.data && (
        <ChartCard title="Areas" subtitle="Jobs by area, with how each area was recognised">
          <BarList
            rows={withShare(locations.data.items)}
            labelKey="areaLabel"
            labelTitle="Area"
            limit={60}
            columns={[shareColumn, { key: "method", title: "Match" }]}
          />
        </ChartCard>
      )}

      {tab === "quality" && quality.data && (
        <div className="data-analysis-card">
          <div className="data-analysis-filters">
            <select
              value={qualityField}
              onChange={(e) => {
                setQualityField(e.target.value);
                setPage(1);
              }}
            >
              {["issue", "vehicle", "jobType", "customerName", "location", "plate"].map((field) => (
                <option key={field} value={field}>
                  {field}
                </option>
              ))}
            </select>
          </div>
          <SimpleTable
            rows={quality.data.items || []}
            empty="No dirty clusters for this field."
            columns={[
              {
                key: "raw",
                title: "Raw",
                render: (row) => JSON.stringify(row.raw),
              },
              {
                key: "suggested",
                title: "Suggested",
                render: (row) =>
                  row.suggested.issue ||
                  [row.suggested.vehicleMake, row.suggested.vehicleModel].filter(Boolean).join(" ") ||
                  row.suggested.jobType ||
                  row.suggested.clientName ||
                  row.suggested.areaLabel ||
                  row.suggested.licensePlate ||
                  "—",
              },
              {
                key: "confidence",
                title: "Confidence",
                render: (row) => <Confidence value={row.confidence} />,
              },
              { key: "jobCount", title: "Jobs" },
              {
                key: "act",
                title: "",
                render: (row) => (
                  <button type="button" className="data-analysis-link" onClick={() => openPreview(row)}>
                    Preview
                  </button>
                ),
              },
            ]}
          />
          <h2 style={{ marginTop: 24 }}>Add issue alias</h2>
          <div className="data-analysis-filters">
            <input
              placeholder="Alias (EN or Arabic)"
              value={aliasDraft.alias}
              onChange={(e) => setAliasDraft({ ...aliasDraft, alias: e.target.value })}
            />
            <select
              value={aliasDraft.canonicalIssueId}
              onChange={(e) => setAliasDraft({ ...aliasDraft, canonicalIssueId: e.target.value })}
            >
              <option value="">Canonical issue</option>
              {(catalogs?.issues || []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={aliasing || !aliasDraft.alias || !aliasDraft.canonicalIssueId}
              onClick={() =>
                addAlias({
                  field: "issue",
                  alias: aliasDraft.alias,
                  canonicalIssueId: aliasDraft.canonicalIssueId,
                })
              }
            >
              Save alias
            </button>
          </div>
        </div>
      )}

      {tab === "jobs" && jobs.data && (
        <div className="data-analysis-card">
          <h2>Jobs behind this filter</h2>
          <SimpleTable
            rows={jobs.data.items || []}
            columns={[
              {
                key: "jobReference",
                title: "Job",
                render: (row) => <Link to={`/jobs/${row.id}`}>{row.jobReference || row.id.slice(-6)}</Link>,
              },
              { key: "clientName", title: "Customer" },
              { key: "rawIssue", title: "Raw issue" },
              { key: "canonicalIssue", title: "Cleaned issue" },
              { key: "rawVehicle", title: "Raw vehicle" },
              { key: "canonicalVehicle", title: "Cleaned vehicle" },
              { key: "price", title: "Price", render: (row) => money(row.price) },
            ]}
          />
        </div>
      )}

      </div>

      {preview && (
        <div className="data-analysis-modal-backdrop" onClick={() => setPreview(null)}>
          <div className="data-analysis-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Preview apply</h3>
            <p>
              {preview.result.matchedCount} jobs match this raw value.
              {preview.result.error ? ` ${preview.result.error}` : ""}
            </p>
            <pre className="data-analysis-raw">
              {JSON.stringify(preview.result.wouldChange || preview.row.suggested, null, 2)}
            </pre>
            <div className="data-analysis-actions">
              <button type="button" onClick={() => setPreview(null)}>
                Cancel
              </button>
              <button
                type="button"
                disabled={applying || Boolean(preview.result.error)}
                onClick={confirmApply}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default DataAnalysis;
