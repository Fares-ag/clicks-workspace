import React, { useMemo, useState } from "react";
import {
  useGetComparisonQuery,
  useGetComparisonSeriesQuery,
  useEnterCountryMutation,
} from "../../store/countryApi";
import { opsUrl } from "../../utils/shell";
import { formatMetric, formatUsd, STATUS_LABEL } from "./superFormat";
import { countryName } from "../../utils/market";

/**
 * The countries side by side: one row each, the same measures in every row.
 *
 * Counts, minutes and rates can be read across rows. Money cannot: each
 * country's revenue is shown in its own currency, in its own cell, and this
 * page never adds one row's money to another's. There is no total row.
 */
const COLUMNS = [
  { key: "techs", label: "Technicians online / on the books", series: null },
  { key: "jobs", label: "Jobs today", series: "jobs" },
  { key: "jobs_per_online_tech", label: "Jobs per online technician", series: null },
  { key: "assign", label: "Median time to assign", series: null },
  { key: "cancel_rate", label: "Cancelled", series: "cancel_rate" },
  { key: "sos_waiting", label: "SOS waiting now", series: null },
  { key: "pins_outside_zone_7d", label: "Pins outside the zone, 7 days", series: null },
  { key: "revenue", label: "Revenue today", series: "revenue" },
  { key: "membership_attach", label: "Customers with a package", series: null },
];

function sortValue(row, key) {
  if (key === "techs") return row.techs_online?.value ?? -1;
  if (key === "assign") return row.median_minutes_to_assign_sos?.value ?? -1;
  return row[key]?.value ?? -1;
}

function Cell({ row, column }) {
  if (column.key === "techs") {
    return (
      <span>
        <strong>{formatMetric(row.techs_online)}</strong>
        <span className="super-dim"> / {formatMetric(row.techs_roster)}</span>
      </span>
    );
  }
  if (column.key === "assign") {
    return (
      <span className="super-stack">
        <span>
          <span className="super-dim">SOS</span> {formatMetric(row.median_minutes_to_assign_sos)}
        </span>
        <span>
          <span className="super-dim">Booked</span> {formatMetric(row.median_minutes_to_assign_booked)}
        </span>
      </span>
    );
  }
  if (column.key === "revenue") {
    const dollars = formatUsd(row.revenue);
    return (
      <span className="super-stack">
        <span>{formatMetric(row.revenue)}</span>
        {dollars && <span className="super-dim">{dollars}</span>}
      </span>
    );
  }
  return <span>{formatMetric(row[column.key])}</span>;
}

/** A thin line for one country's last 30 days. Its own scale, never shared money. */
function Sparkline({ points }) {
  const values = points.map((p) => (p.value == null ? 0 : p.value));
  const max = Math.max(...values, 1);
  const w = 260;
  const h = 56;
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const d = values
    .map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(1)},${(h - 4 - (v / max) * (h - 8)).toFixed(1)}`)
    .join(" ");
  return (
    <svg className="super-spark" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Last 30 days">
      <line x1="0" y1={h - 4} x2={w} y2={h - 4} className="super-spark-base" />
      <path d={d} className="super-spark-line" />
    </svg>
  );
}

function SeriesPanel({ column, onClose }) {
  const { data, isFetching, isError } = useGetComparisonSeriesQuery({ metric: column.series, days: 30 });
  return (
    <section className="super-card super-series" aria-label={`${column.label}, last 30 days`}>
      <header>
        <h2>{column.label}: last 30 days, country by country</h2>
        <button type="button" className="super-link" onClick={onClose}>
          Close
        </button>
      </header>
      {isFetching && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">This could not be loaded. Try again.</p>}
      {!isFetching && !isError && (
        <div className="super-series-grid">
          {(data?.countries || []).map((c) => {
            const last = c.points[c.points.length - 1];
            return (
              <div key={c.code} className="super-series-item">
                <div className="super-series-head">
                  <strong>{countryName(c)}</strong>
                  <span className="super-dim">
                    {formatMetric({ value: last?.value ?? null, unit: data.unit, currency: c.currency })} today
                  </span>
                </div>
                <Sparkline points={c.points} />
              </div>
            );
          })}
        </div>
      )}
      {column.series === "revenue" && (
        <p className="super-note">Each country is in its own currency. The lines are not on one scale and are never added together.</p>
      )}
    </section>
  );
}

function SuperHome() {
  const { data: rows = [], isLoading, isError, refetch, isFetching } = useGetComparisonQuery(undefined, {
    pollingInterval: 60000,
  });
  const [enterCountry, { isLoading: entering }] = useEnterCountryMutation();
  const [sortKey, setSortKey] = useState("jobs_per_online_tech");
  const [openSeries, setOpenSeries] = useState(null);
  const [enterError, setEnterError] = useState("");

  const sorted = useMemo(
    () => [...rows].sort((a, b) => sortValue(b, sortKey) - sortValue(a, sortKey)),
    [rows, sortKey]
  );

  async function open(row) {
    setEnterError("");
    try {
      // Written down on the server first, then on to that country's admin.
      await enterCountry(row.code).unwrap();
      window.location.assign(opsUrl(`/dashboard?enter=${row.code}`));
    } catch (err) {
      setEnterError(err?.data?.message || "That country could not be opened. Try again.");
    }
  }

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Today, country by country</h1>
          <p className="super-dim">
            Today in each country, by its own clock. Choose a row to open that country&apos;s admin.
          </p>
        </div>
        <button type="button" className="super-button" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The comparison could not be loaded. Try again.</p>}
      {enterError && <p className="super-error">{enterError}</p>}

      {!isLoading && !isError && (
        <div className="super-card super-table-wrap">
          <table className="super-table">
            <thead>
              <tr>
                <th scope="col">Country</th>
                {COLUMNS.map((column) => (
                  <th key={column.key} scope="col" className={sortKey === column.key ? "is-sorted" : ""}>
                    <button
                      type="button"
                      className="super-th"
                      title="Sort by this"
                      onClick={() => setSortKey(column.key)}
                    >
                      {column.label}
                    </button>
                    {column.series && (
                      <button
                        type="button"
                        className="super-link super-trend"
                        onClick={() => setOpenSeries(column)}
                      >
                        30 days
                      </button>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr
                  key={row.code}
                  tabIndex={0}
                  role="link"
                  aria-label={`Open ${countryName(row)}`}
                  aria-disabled={entering}
                  onClick={() => open(row)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") open(row);
                  }}
                >
                  <th scope="row">
                    <span className="super-country">{countryName(row)}</span>
                    <span className={`super-pill super-pill--${row.status}`}>
                      {STATUS_LABEL[row.status] || row.status}
                    </span>
                  </th>
                  {COLUMNS.map((column) => (
                    <td key={column.key}>
                      <Cell row={row} column={column} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="super-note">
            Revenue is shown in each country&apos;s own currency, with US dollars underneath. The group total, in
            dollars, is on the Overview.
          </p>
        </div>
      )}

      {openSeries && <SeriesPanel column={openSeries} onClose={() => setOpenSeries(null)} />}
    </div>
  );
}

export default SuperHome;
