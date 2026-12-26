import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useGetLeadsQuery, useGetLeadStatsQuery } from "../../store/leadApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { usePageVisible } from "../../hooks/usePageVisible";
import DataTable from "../../components/DataTable/DataTable.jsx";
import LeadFilterDropdown, { EMPTY_LEAD_FILTERS } from "../../components/LeadFilterDropdown.jsx";
import LeadStatsStrip from "../../components/LeadStatsStrip.jsx";
import { MissedCalls } from "../../components/PhoneCalls.jsx";
import { CarMoveTag, InsurerTag } from "../../components/InsurerCover.jsx";
import "../SOSInbox/SOSInbox.css";

const LEAD_KPI_WHEN = {
  createdToday: { path: "createdAt", label: "Received" },
  convertedToday: { path: "converted_at", label: "Converted" },
  lostToday: { path: "lost_at", label: "Lost" },
};
const LEAD_KPI_KEYS = new Set([
  "createdToday",
  "convertedToday",
  "lostToday",
  "open",
  "new",
  "contacted",
  "qualified",
  "converted",
  "lost",
]);

const STATUS_COLORS = {
  new: { bg: "#EEF4FF", color: "#3538CD", border: "#C7D7FE", label: "New" },
  contacted: { bg: "#FEF4E6", color: "#F79009", border: "#FECF85", label: "Contacted" },
  qualified: { bg: "#E8F7FF", color: "#0D6EFD", border: "#B8E6FF", label: "Qualified" },
  converted: { bg: "#ECFDF5", color: "#12B76A", border: "#A6F4C5", label: "Converted" },
  lost: { bg: "#F2F4F7", color: "#475467", border: "#D0D5DD", label: "Lost" },
};

const LEADS_LIST_STATE_KEY = "clicks.admin.leads.list";
const LEADS_PAGE_SIZE = 15;
const LEAD_FILTER_KEYS = Object.keys(EMPTY_LEAD_FILTERS);

function StatusBadge({ status }) {
  const s = STATUS_COLORS[status] || STATUS_COLORS.new;
  return (
    <span
      className="sos-status-badge"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}
    >
      {s.label}
    </span>
  );
}

function emptyLeadsListState() {
  return {
    filters: { ...EMPTY_LEAD_FILTERS },
    page: 1,
    kpi: null,
    search: "",
  };
}

function parseLeadsListParams(searchParams) {
  const filters = { ...EMPTY_LEAD_FILTERS };
  let hasAny = false;
  for (const key of LEAD_FILTER_KEYS) {
    const value = searchParams.get(key);
    if (value) {
      filters[key] = value;
      hasAny = true;
    }
  }
  const pageRaw = parseInt(searchParams.get("page") || "1", 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 1 ? pageRaw : 1;
  if (page > 1) hasAny = true;
  const search = searchParams.get("search") || "";
  if (search) hasAny = true;
  const kpiRaw = searchParams.get("kpi");
  const kpi = kpiRaw && LEAD_KPI_KEYS.has(kpiRaw) ? kpiRaw : null;
  if (kpi) hasAny = true;
  return { hasAny, state: { filters, page, kpi, search } };
}

function serializeLeadsListParams({ filters, page, kpi, search }) {
  const params = new URLSearchParams();
  const searchTrim = String(search || "").trim();
  if (searchTrim) params.set("search", searchTrim);
  if (page > 1) params.set("page", String(page));
  if (kpi && LEAD_KPI_KEYS.has(kpi)) params.set("kpi", kpi);
  for (const key of LEAD_FILTER_KEYS) {
    const value = String(filters?.[key] || "").trim();
    if (value) params.set(key, value);
  }
  return params;
}

function readStoredLeadsListState() {
  try {
    const raw = sessionStorage.getItem(LEADS_LIST_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const filters = { ...EMPTY_LEAD_FILTERS };
    for (const key of LEAD_FILTER_KEYS) {
      filters[key] = String(parsed.filters?.[key] || "");
    }
    const pageRaw = parseInt(parsed.page, 10);
    const page = Number.isFinite(pageRaw) && pageRaw > 1 ? pageRaw : 1;
    const search = String(parsed.search || "");
    const kpi = parsed.kpi && LEAD_KPI_KEYS.has(parsed.kpi) ? parsed.kpi : null;
    return { filters, page, kpi, search };
  } catch {
    return null;
  }
}

function writeStoredLeadsListState(state) {
  try {
    sessionStorage.setItem(LEADS_LIST_STATE_KEY, JSON.stringify(state));
  } catch {
    /* private mode / quota */
  }
}

function initialLeadsListState(searchParams) {
  const fromUrl = parseLeadsListParams(searchParams);
  if (fromUrl.hasAny) return fromUrl.state;
  return readStoredLeadsListState() || emptyLeadsListState();
}

function formatLeadWhen(value) {
  if (!value) return { date: "—", time: "" };
  const d = new Date(value);
  return {
    date: d.toLocaleDateString(),
    time: d.toLocaleTimeString(),
  };
}

function leadEventTimestamp(lead, kpi) {
  const meta = LEAD_KPI_WHEN[kpi];
  if (!meta) return { at: lead.createdAt, label: null };
  const at =
    meta.path === "lost_at" ? lead.lost_at || lead.updatedAt : lead[meta.path];
  return { at, label: meta.label };
}

function Leads() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [initialListState] = useState(() => initialLeadsListState(searchParams));
  const [page, setPage] = useState(initialListState.page);
  const [searchInput, setSearchInput] = useState(initialListState.search);
  const debouncedSearch = useDebouncedValue(searchInput, 400);
  const filterButtonRef = useRef(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filters, setFilters] = useState(() => ({ ...initialListState.filters }));
  const [activeStatFilter, setActiveStatFilter] = useState(initialListState.kpi);
  const pageVisible = usePageVisible();

  const statsQueryParams = useMemo(() => {
    const params = { search: debouncedSearch };
    for (const key of LEAD_FILTER_KEYS) {
      if (key === "status") continue;
      const value = String(filters?.[key] || "").trim();
      if (value) params[key] = value;
    }
    return params;
  }, [debouncedSearch, filters]);

  const {
    data: summary,
    isLoading: summaryLoading,
    isFetching: summaryFetching,
    refetch: refetchSummary,
    dataUpdatedAt,
  } = useGetLeadStatsQuery(statsQueryParams, {
    refetchOnFocus: true,
    pollingInterval: pageVisible ? 30000 : 0,
  });

  const leadQueryParams = useMemo(() => {
    const params = {
      page,
      limit: LEADS_PAGE_SIZE,
      search: debouncedSearch,
    };
    for (const key of LEAD_FILTER_KEYS) {
      const value = String(filters?.[key] || "").trim();
      if (value) params[key] = value;
    }
    if (activeStatFilter) {
      params.kpi = activeStatFilter;
      delete params.status;
    }
    return params;
  }, [page, debouncedSearch, filters, activeStatFilter]);

  const activeFilterCount = useMemo(() => {
    return Object.entries(filters).filter(([, v]) => String(v || "").trim()).length;
  }, [filters]);

  const { data, isLoading, isFetching, refetch } = useGetLeadsQuery(leadQueryParams);
  const leads = data?.leads || [];
  const total = data?.pagination?.total || 0;

  // The page comes back from the last visit (sessionStorage or the address);
  // with fewer leads now it pointed past the end and showed an empty table.
  useEffect(() => {
    if (!data || isFetching) return;
    const lastPage = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));
    if (page > lastPage) setPage(lastPage);
  }, [data, isFetching, total, page]);

  useEffect(() => {
    const next = serializeLeadsListParams({
      filters,
      page,
      kpi: activeStatFilter,
      search: debouncedSearch,
    });
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
    writeStoredLeadsListState({
      filters,
      page,
      kpi: activeStatFilter,
      search: debouncedSearch,
    });
  }, [filters, page, activeStatFilter, debouncedSearch, searchParams, setSearchParams]);

  const handleSearch = useCallback((value) => {
    setSearchInput(value);
    setPage(1);
  }, []);

  const handleFilterApply = (newFilters) => {
    setFilters(newFilters);
    setActiveStatFilter(null);
    setPage(1);
    setFilterOpen(false);
  };

  const handleFilterClear = useCallback(() => {
    setFilters({ ...EMPTY_LEAD_FILTERS });
    setActiveStatFilter(null);
    setPage(1);
  }, []);

  const handleStatFilterChange = useCallback((filter) => {
    setActiveStatFilter(filter);
    setFilters((prev) => ({ ...prev, status: "" }));
    setPage(1);
  }, []);

  const handleStatsReset = useCallback(() => {
    handleFilterClear();
    refetchSummary();
    refetch();
  }, [handleFilterClear, refetchSummary, refetch]);

  const handleStatsRefresh = useCallback(() => {
    refetchSummary();
    refetch();
  }, [refetchSummary, refetch]);

  const statsFilterActive = Boolean(activeStatFilter) || activeFilterCount > 0;

  const columns = [
    {
      title: "Lead ID",
      key: "id",
      width: "10%",
      mobile: { featured: true, order: 1 },
      render: (row) => (
        <span className="sos-id-cell">
          #{(row.lead_id || row._id || "").slice(-8).toUpperCase()}
        </span>
      ),
    },
    {
      title: "Customer",
      key: "customer",
      width: "18%",
      mobile: { order: 2 },
      render: (row) => (
        <div className="sos-customer-cell">
          <span className="sos-customer-name">{row.clientName || "—"}</span>
          <span className="sos-customer-phone">{row.clientMobileNumber || "—"}</span>
        </div>
      ),
    },
    {
      title: (LEAD_KPI_WHEN[activeStatFilter] && LEAD_KPI_WHEN[activeStatFilter].label) || "Received",
      key: "received",
      width: "12%",
      render: (row) => {
        const { at, label } = leadEventTimestamp(row, activeStatFilter);
        const when = formatLeadWhen(at || row.createdAt);
        return (
          <div className="job-datetime-cell">
            {label ? <div className="job-datetime-kicker">{label}</div> : null}
            <div className="job-date">{when.date}</div>
            <div className="job-time">{when.time}</div>
          </div>
        );
      },
    },
    {
      title: "Inquiry",
      key: "inquiry",
      width: "18%",
      render: (row) => row.inquiry || "—",
    },
    {
      title: "Source",
      key: "source",
      width: "12%",
      render: (row) => {
        const sourceLabel =
          typeof row.source === "object"
            ? row.source.mainSourceName
            : row.source || "—";
        // An insurer's case carries the insurer and its case number.
        if (row.dealerMove) {
          return (
            <div className="ins-cell-stack">
              <span>{sourceLabel}</span>
              <CarMoveTag move={row.dealerMove} />
            </div>
          );
        }
        if (!row.insurer?.insurer_id) return sourceLabel;
        return (
          <div className="ins-cell-stack">
            <span>{sourceLabel}</span>
            <InsurerTag insurer={row.insurer} />
          </div>
        );
      },
    },
    {
      title: "Status",
      key: "status",
      width: "10%",
      mobile: { featured: true, order: 0 },
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      title: "Actions",
      key: "actions",
      width: "14%",
      render: (row) => {
        const id = row.lead_id || row._id;
        const open = ["new", "contacted", "qualified"].includes(row.status);
        const canEdit = open || row.status === "lost";
        return (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              className="sos-action-btn"
              onClick={() => navigate(`/leads/${id}`)}
            >
              {open ? "Open" : "View"}
            </button>
            {canEdit && (
              <button
                className="sos-action-btn"
                onClick={() => navigate(`/leads/${id}/edit`)}
              >
                Edit
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="sos-inbox-container">
      <div className="sos-inbox-header-row">
        <div>
          <span className="sos-inbox-title">Leads</span>
          <p className="sos-inbox-subtitle">
            Phone and walk-in inquiries. Convert to a job when the customer commits.
          </p>
        </div>
        <div className="sos-inbox-filters">
          <button
            className="jobs-add-btn"
            type="button"
            onClick={() => navigate("/leads/new")}
          >
            + Add New Lead
          </button>
        </div>
      </div>

      <MissedCalls />

      <LeadStatsStrip
        summary={summary}
        loading={summaryLoading && !summary}
        refreshing={summaryFetching}
        activeFilter={activeStatFilter}
        onFilterChange={handleStatFilterChange}
        updatedAt={dataUpdatedAt}
        filterActive={statsFilterActive}
        onRefresh={handleStatsRefresh}
        onReset={handleStatsReset}
      />

      <DataTable
        columns={columns}
        data={leads}
        loading={isLoading && !data}
        fetching={isFetching && !!data}
        onSearch={handleSearch}
        searchValue={searchInput}
        searchPlaceholder="Search name, phone, inquiry, lead #…"
        onFilter={() => setFilterOpen(!filterOpen)}
        filterButtonRef={filterButtonRef}
        filterButtonText={
          activeFilterCount > 0 ? `Filter (${activeFilterCount})` : "Filter"
        }
        filterDropdown={
          <LeadFilterDropdown
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            onApply={handleFilterApply}
            onClear={handleFilterClear}
            initialFilters={filters}
            anchorEl={filterButtonRef}
          />
        }
        pagination={{
          current: page,
          total,
          pageSize: LEADS_PAGE_SIZE,
          onChange: (newPage) => setPage(newPage),
        }}
        title="Leads"
        hideTitle
      />
    </div>
  );
}

export default Leads;
