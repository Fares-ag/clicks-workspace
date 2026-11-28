import React from "react";
import "../pages/JobManagement/Jobs.css";
import { marketPlace } from "../utils/market";

function formatUpdatedAt(ms) {
  if (!ms) return null;
  return new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function StatChip({ label, hint, value, active, onClick, variant, loading }) {
  if (loading) {
    return (
      <div className="jobs-stat-chip jobs-stat-chip--loading" aria-hidden="true">
        <span className="jobs-stat-chip-label">&nbsp;</span>
        <span className="jobs-stat-chip-value">&nbsp;</span>
      </div>
    );
  }

  const variantClass = variant ? `jobs-stat-chip--${variant}` : "";
  const activeClass = active ? "jobs-stat-chip--active" : "";

  return (
    <button
      type="button"
      className={`jobs-stat-chip ${variantClass} ${activeClass}`.trim()}
      onClick={onClick}
      aria-pressed={active}
      title={hint}
    >
      <span className="jobs-stat-chip-label">{label}</span>
      <span className="jobs-stat-chip-value">{value}</span>
      {hint ? <span className="jobs-stat-chip-hint">{hint}</span> : null}
    </button>
  );
}

function LeadStatsStrip({
  summary,
  loading,
  refreshing = false,
  activeFilter,
  onFilterChange,
  updatedAt,
  filterActive = false,
  onRefresh,
  onReset,
}) {
  const leads = summary?.leads ?? {};
  const scopedByDate = Boolean(summary?.scopedByDate);
  const scopedByFilters = Boolean(summary?.scopedByFilters);

  const toggle = (key) => {
    onFilterChange(activeFilter === key ? null : key);
  };

  const n = (value) => Number(value) || 0;
  const fmt = (value) => n(value).toLocaleString();

  return (
    <section className="jobs-stats-panel" aria-label="Lead statistics">
      <div className="jobs-stats-panel-header">
        <div>
          <h2 className="jobs-stats-panel-title">
            {scopedByDate ? "Filtered snapshot" : "Today\u2019s snapshot"}
          </h2>
          <p className="jobs-stats-panel-subtitle">
            {scopedByDate
              ? "Today cards follow the selected dates. Live cards are open leads received in that range. Tap a card to list the same leads."
              : scopedByFilters
                ? "Counts match your search and filters. Tap a card to list the same leads."
                : `Today cards use ${marketPlace()} time. Live cards are open leads right now. Tap a card to list the same leads.`}
            {updatedAt ? (
              <span className="jobs-stats-updated">
                {" "}
                Updated {formatUpdatedAt(updatedAt)}
                {refreshing ? " · refreshing…" : ""}
              </span>
            ) : null}
          </p>
        </div>
        <div className="jobs-stats-panel-actions">
          {filterActive ? (
            <button
              type="button"
              className="jobs-stats-action jobs-stats-action--ghost"
              onClick={onReset}
            >
              Clear filters
            </button>
          ) : null}
          <button
            type="button"
            className="jobs-stats-action"
            onClick={onRefresh}
            disabled={refreshing}
          >
            {refreshing ? "Refreshing…" : "Refresh stats"}
          </button>
        </div>
      </div>

      <div className="jobs-stats-section">
        <h3 className="jobs-stats-section-title">
          {scopedByDate ? "In selected dates" : `Today (${marketPlace()})`}
        </h3>
        <div className="jobs-stats-grid" role="group" aria-label="Today lead counts">
          <StatChip
            label={scopedByDate ? "Received" : "Created today"}
            hint={
              scopedByDate
                ? "Leads received in the selected dates"
                : `Opened today by received time (${marketPlace()})`
            }
            value={fmt(leads.createdToday)}
            active={activeFilter === "createdToday"}
            onClick={() => toggle("createdToday")}
            loading={loading}
          />
          <StatChip
            label={scopedByDate ? "Converted" : "Converted today"}
            hint={
              scopedByDate
                ? "Leads converted to jobs in the selected dates"
                : `Converted to a job today (${marketPlace()})`
            }
            value={fmt(leads.convertedToday)}
            active={activeFilter === "convertedToday"}
            onClick={() => toggle("convertedToday")}
            variant={n(leads.convertedToday) > 0 ? "revenue" : undefined}
            loading={loading}
          />
          <StatChip
            label={scopedByDate ? "Lost" : "Lost today"}
            hint={
              scopedByDate
                ? "Leads marked lost in the selected dates"
                : `Marked lost today (${marketPlace()})`
            }
            value={fmt(leads.lostToday)}
            active={activeFilter === "lostToday"}
            onClick={() => toggle("lostToday")}
            variant={n(leads.lostToday) > 0 ? "warn" : undefined}
            loading={loading}
          />
        </div>
      </div>

      <div className="jobs-stats-section">
        <h3 className="jobs-stats-section-title">Live pipeline</h3>
        <div className="jobs-stats-grid" role="group" aria-label="Live lead counts">
          <StatChip
            label="Open"
            hint="New, contacted, and qualified — not converted or lost"
            value={fmt(leads.open)}
            active={activeFilter === "open"}
            onClick={() => toggle("open")}
            loading={loading}
          />
          <StatChip
            label="New"
            hint="Not contacted yet"
            value={fmt(leads.new)}
            active={activeFilter === "new"}
            onClick={() => toggle("new")}
            variant={n(leads.new) > 0 ? "warn" : undefined}
            loading={loading}
          />
          <StatChip
            label="Contacted"
            hint="Reached, still in progress"
            value={fmt(leads.contacted)}
            active={activeFilter === "contacted"}
            onClick={() => toggle("contacted")}
            variant="info"
            loading={loading}
          />
          <StatChip
            label="Qualified"
            hint="Ready to convert to a job"
            value={fmt(leads.qualified)}
            active={activeFilter === "qualified"}
            onClick={() => toggle("qualified")}
            variant="info"
            loading={loading}
          />
        </div>
      </div>
    </section>
  );
}

export default LeadStatsStrip;
