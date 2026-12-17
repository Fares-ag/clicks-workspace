import React, { useMemo, useState } from "react";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { curCode, marketPlace } from "../../utils/market";

/**
 * Charts for the Data Analysis page.
 *
 * Every chart here shows ONE measure, so they all use the one brand red: the
 * colour means "how much", never "which one". Names and numbers are written in
 * the text colours next to the marks. The only other colours are the green and
 * red of a change against the previous period, which always carry an arrow and
 * words as well.
 */

const RED = "#981f1f";
const INK_3 = "#667085";
const GRID = "#eef0f3";

/** Light to dark, one hue: used wherever a cell's shade means "how many". */
const HEAT_STEPS = ["#fbe6e6", "#f4c4c4", "#e79a9a", "#d36a6a", "#b84040", "#981f1f", "#6e1414"];
const HEAT_EMPTY = "#f4f5f7";

export function formatNumber(value) {
  return Number(value || 0).toLocaleString();
}

export function formatMoney(value) {
  return `${curCode()} ${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

function compact(value) {
  const n = Number(value) || 0;
  if (Math.abs(n) >= 1000000) return `${(n / 1000000).toFixed(n % 1000000 ? 1 : 0)}M`;
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(n % 1000 ? 1 : 0)}k`;
  return String(Math.round(n));
}

export function formatHour(hour) {
  return `${String(hour).padStart(2, "0")}:00`;
}

export function formatMinutes(minutes) {
  if (minutes == null) return "—";
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

function heatColor(value, max) {
  if (!value) return HEAT_EMPTY;
  const index = Math.min(HEAT_STEPS.length - 1, Math.floor((value / Math.max(1, max)) * HEAT_STEPS.length));
  return HEAT_STEPS[index];
}

/* ------------------------------------------------------------------ */
/* Card shell and loading placeholders                                  */
/* ------------------------------------------------------------------ */

export function ChartCard({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={`data-analysis-card data-analysis-chart-card ${className}`}>
      <div className="data-analysis-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p className="data-analysis-chart-subtitle">{subtitle}</p> : null}
        </div>
        {action || null}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children = "No rows for this filter." }) {
  return <div className="data-analysis-empty">{children}</div>;
}

/** Grey blocks in the shape of the page, shown only the first time it loads. */
export function OverviewSkeleton() {
  return (
    <div className="data-analysis-skeleton" aria-busy="true" aria-label="Loading">
      <div className="data-analysis-kpis">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="da-skel" style={{ height: 104 }} />
        ))}
      </div>
      <div className="da-skel" style={{ height: 44 }} />
      <div className="da-skel" style={{ height: 340 }} />
      <div className="data-analysis-grid-2">
        <div className="da-skel" style={{ height: 320 }} />
        <div className="da-skel" style={{ height: 320 }} />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 8 }) {
  return (
    <div className="data-analysis-card data-analysis-skeleton" aria-busy="true" aria-label="Loading">
      <div className="da-skel" style={{ height: 20, width: 160, marginBottom: 16 }} />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="da-skel" style={{ height: 18, marginBottom: 12, width: `${96 - (i % 4) * 9}%` }} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Headline numbers                                                     */
/* ------------------------------------------------------------------ */

/** Change against the previous period: arrow + number + words, never colour alone. */
export function Delta({ value, label = "vs previous period" }) {
  if (value == null || !Number.isFinite(Number(value))) return null;
  const n = Number(value);
  const tone = n > 0.05 ? "up" : n < -0.05 ? "down" : "flat";
  const arrow = tone === "up" ? "▲" : tone === "down" ? "▼" : "•";
  const shown = Math.abs(n) >= 1000 ? `${Math.round(Math.abs(n)).toLocaleString()}%` : `${Math.abs(n).toFixed(1)}%`;
  return (
    <div className={`da-delta da-delta--${tone}`}>
      <span className="da-delta-mark" aria-hidden="true">
        {arrow}
      </span>
      <span className="da-delta-value">
        {tone === "up" ? "Up " : tone === "down" ? "Down " : ""}
        {shown}
      </span>
      <span className="da-delta-label">{label}</span>
    </div>
  );
}

export function Sparkline({ values, label }) {
  const points = (values || []).map((v) => Number(v) || 0);
  if (points.length < 2) return null;
  const width = 120;
  const height = 32;
  const pad = 3;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const xy = points.map((v, i) => [
    pad + (i * (width - pad * 2)) / (points.length - 1),
    height - pad - ((v - min) / span) * (height - pad * 2),
  ]);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${xy[xy.length - 1][0].toFixed(1)} ${height} L${xy[0][0].toFixed(1)} ${height} Z`;
  const [lastX, lastY] = xy[xy.length - 1];
  return (
    <svg className="da-spark" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <path d={area} fill={RED} opacity="0.08" />
      <path d={line} fill="none" stroke={RED} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastX} cy={lastY} r="3" fill={RED} stroke="#fff" strokeWidth="1.5" />
    </svg>
  );
}

export function KpiTile({ label, value, change, spark, sparkLabel, note }) {
  return (
    <div className="data-analysis-kpi">
      <div className="data-analysis-kpi-row">
        <div className="data-analysis-kpi-label">{label}</div>
        {spark ? <Sparkline values={spark} label={sparkLabel} /> : null}
      </div>
      <div className="data-analysis-kpi-value">{value}</div>
      {change != null ? <Delta value={change} /> : note ? <div className="da-kpi-note">{note}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Trend                                                                */
/* ------------------------------------------------------------------ */

/** A point for a week or month the period only partly covers is drawn hollow. */
function TrendDot({ cx, cy, payload, index, total }) {
  if (cx == null || cy == null) return null;
  if (payload?.partial) {
    return <circle key={index} cx={cx} cy={cy} r={4} fill="#fff" stroke={RED} strokeWidth={2} />;
  }
  if (total > 14) return null;
  return <circle key={index} cx={cx} cy={cy} r={3} fill={RED} stroke="#fff" strokeWidth={1.5} />;
}

const MEASURES = [
  { id: "jobs", label: "Jobs", format: formatNumber },
  { id: "revenue", label: "Revenue", format: formatMoney },
  { id: "avgTicket", label: "Avg ticket", format: formatMoney },
];

function TrendTooltip({ active, payload, measure, grainWord }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="da-tooltip">
      <div className="da-tooltip-title">{row.label}</div>
      {row.partial ? <div className="da-tooltip-note">Only part of this {grainWord} is in the period</div> : null}
      {MEASURES.map((item) => (
        <div key={item.id} className={`da-tooltip-row ${item.id === measure ? "is-active" : ""}`}>
          <span>{item.label}</span>
          <strong>{item.format(row[item.id])}</strong>
        </div>
      ))}
    </div>
  );
}

export function TrendCard({ trend }) {
  const [measure, setMeasure] = useState("jobs");
  const items = trend?.items || [];
  const grain = trend?.grain || "day";
  const active = MEASURES.find((item) => item.id === measure);
  const grainWord = grain === "week" ? "week" : grain === "month" ? "month" : "day";
  const hasPartial = items.some((row) => row.partial);
  return (
    <ChartCard
      title="Jobs and revenue over time"
      subtitle={`One point per ${grainWord}, ${marketPlace()} time${
        hasPartial ? `. A hollow point is a ${grainWord} only partly inside the period` : ""
      }`}
      action={
        <div className="da-segment" role="group" aria-label="Measure">
          {MEASURES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={measure === item.id ? "active" : ""}
              aria-pressed={measure === item.id}
              onClick={() => setMeasure(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      }
    >
      {items.length < 2 ? (
        <Empty>Not enough days in this period to draw a trend.</Empty>
      ) : (
        <div className="data-analysis-chart">
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={items} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="daTrendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={RED} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={RED} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: INK_3 }}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                minTickGap={28}
              />
              <YAxis
                tick={{ fontSize: 12, fill: INK_3 }}
                tickLine={false}
                axisLine={false}
                width={48}
                allowDecimals={false}
                tickFormatter={compact}
              />
              <Tooltip
                content={<TrendTooltip measure={measure} grainWord={grainWord} />}
                cursor={{ stroke: "#98a2b3", strokeWidth: 1 }}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey={measure}
                name={active.label}
                stroke={RED}
                strokeWidth={2}
                fill="url(#daTrendFill)"
                dot={(props) => <TrendDot {...props} total={items.length} />}
                activeDot={{ r: 5, fill: RED, stroke: "#fff", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

/* ------------------------------------------------------------------ */
/* Ranked bars: a table whose first number is also drawn                */
/* ------------------------------------------------------------------ */

/**
 * rows: [{ ...any }]
 * columns after the bar: [{ key, title, render }]
 * The bar shows `valueKey`; every number stays readable as text beside it.
 */
export function BarList({
  rows,
  labelKey,
  labelTitle = "",
  subKey,
  valueKey = "count",
  valueTitle = "Jobs",
  valueFormat = formatNumber,
  columns = [],
  limit = 8,
  onRowClick,
  empty,
}) {
  const data = (rows || []).slice(0, limit);
  const max = Math.max(1, ...data.map((row) => Number(row[valueKey]) || 0));
  if (!data.length) return <Empty>{empty}</Empty>;
  return (
    <table className="da-barlist">
      <thead>
        <tr>
          <th>{labelTitle}</th>
          <th aria-hidden="true" />
          <th className="num">{valueTitle}</th>
          {columns.map((col) => (
            <th key={col.key} className="num">
              {col.title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.map((row, index) => {
          const value = Number(row[valueKey]) || 0;
          const label = row[labelKey] || "Unmapped";
          return (
            <tr
              key={`${label}-${index}`}
              className={onRowClick ? "is-clickable" : ""}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              <td className="da-barlist-label">
                <span className="da-barlist-name" title={String(label)}>
                  {label}
                </span>
                {subKey && row[subKey] && String(row[subKey]).toLowerCase() !== String(label).toLowerCase() ? (
                  <span className="da-barlist-sub">{row[subKey]}</span>
                ) : null}
              </td>
              <td className="da-barlist-track">
                {value > 0 ? (
                  <span className="da-barlist-bar" style={{ width: `${Math.max(1.5, (value / max) * 100)}%` }} />
                ) : null}
              </td>
              <td className="num da-barlist-value">{valueFormat(value)}</td>
              {columns.map((col) => (
                <td key={col.key} className="num">
                  {col.render ? col.render(row) : row[col.key]}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export const shareColumn = { key: "share", title: "Share", render: (row) => `${row.share}%` };
export const revenueColumn = { key: "revenue", title: "Revenue", render: (row) => formatMoney(row.revenue) };
export const ticketColumn = { key: "avgTicket", title: "Avg ticket", render: (row) => formatMoney(row.avgTicket) };

/* ------------------------------------------------------------------ */
/* Busiest times: weekday x hour                                        */
/* ------------------------------------------------------------------ */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function HeatLegend({ unit = "jobs" }) {
  return (
    <div className="da-heat-legend" aria-hidden="true">
      <span>Fewer {unit}</span>
      <span className="da-heat-legend-ramp">
        {HEAT_STEPS.map((color) => (
          <i key={color} style={{ background: color }} />
        ))}
      </span>
      <span>More</span>
    </div>
  );
}

export function BusyTimesCard({ time, title = "Busiest times", className = "" }) {
  const [hover, setHover] = useState(null);
  const matrix = time?.matrix || [];
  const max = useMemo(() => Math.max(0, ...matrix.flat()), [matrix]);
  const busiest = useMemo(() => {
    if (time?.busiest) return time.busiest;
    let best = null;
    matrix.forEach((row, day) =>
      row.forEach((count, hour) => {
        if (count > 0 && (!best || count > best.count)) best = { weekday: day + 1, hour, count };
      })
    );
    return best;
  }, [time, matrix]);
  const subtitle = busiest
    ? `Busiest: ${WEEKDAYS_LONG[busiest.weekday - 1] || busiest.label} around ${formatHour(busiest.hour)} (${formatNumber(
        busiest.count
      )} jobs)`
    : `Day of week against hour of day, ${marketPlace()} time`;
  return (
    <ChartCard title={title} subtitle={subtitle} action={<HeatLegend />} className={className}>
      {!max ? (
        <Empty>No jobs with a time in this period.</Empty>
      ) : (
        <div className="da-heat" onMouseLeave={() => setHover(null)}>
          <div className="da-heat-grid" role="table" aria-label="Jobs by weekday and hour">
            <div className="da-heat-row da-heat-row--head" role="row">
              <span className="da-heat-day" />
              {Array.from({ length: 24 }, (_, hour) => (
                <span key={hour} className="da-heat-hour" role="columnheader">
                  {hour % 3 === 0 ? String(hour).padStart(2, "0") : ""}
                </span>
              ))}
            </div>
            {matrix.map((row, day) => (
              <div key={WEEKDAYS[day]} className="da-heat-row" role="row">
                <span className="da-heat-day" role="rowheader">
                  {WEEKDAYS[day]}
                </span>
                {row.map((count, hour) => (
                  <span
                    key={hour}
                    role="cell"
                    className={`da-heat-cell ${hover && hover.day === day && hover.hour === hour ? "is-hover" : ""}`}
                    style={{ background: heatColor(count, max) }}
                    aria-label={`${WEEKDAYS_LONG[day]} ${formatHour(hour)}: ${count} jobs`}
                    onMouseEnter={() => setHover({ day, hour, count })}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="da-heat-readout" aria-live="polite">
            {hover ? (
              <>
                <strong>
                  {WEEKDAYS_LONG[hover.day]} {formatHour(hover.hour)}–{formatHour((hover.hour + 1) % 24)}
                </strong>
                <span>
                  {formatNumber(hover.count)} {hover.count === 1 ? "job" : "jobs"}
                </span>
              </>
            ) : (
              <span>Point at a square to see its number.</span>
            )}
          </div>
        </div>
      )}
    </ChartCard>
  );
}

/* ------------------------------------------------------------------ */
/* Columns: hours of the day, days of the week                          */
/* ------------------------------------------------------------------ */

function ColumnTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="da-tooltip">
      <div className="da-tooltip-title">{row.tip || row.label}</div>
      <div className="da-tooltip-row is-active">
        <span>Jobs</span>
        <strong>{formatNumber(row.count)}</strong>
      </div>
      {row.revenue != null ? (
        <div className="da-tooltip-row">
          <span>Revenue</span>
          <strong>{formatMoney(row.revenue)}</strong>
        </div>
      ) : null}
    </div>
  );
}

function Columns({ data, height = 220, interval = 0 }) {
  return (
    <div className="data-analysis-chart">
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 12, fill: INK_3 }}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            interval={interval}
          />
          <YAxis
            tick={{ fontSize: 12, fill: INK_3 }}
            tickLine={false}
            axisLine={false}
            width={40}
            allowDecimals={false}
            tickFormatter={compact}
          />
          <Tooltip content={<ColumnTooltip />} cursor={{ fill: "rgba(152, 31, 31, 0.06)" }} isAnimationActive={false} />
          <Bar dataKey="count" fill={RED} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HourCard({ hours }) {
  const data = (hours || []).map((row) => ({
    ...row,
    label: String(row.hour).padStart(2, "0"),
    tip: `${formatHour(row.hour)}–${formatHour((row.hour + 1) % 24)}`,
  }));
  const peak = data.reduce((best, row) => (row.count > (best?.count || 0) ? row : best), null);
  return (
    <ChartCard
      title={`Hour of day (${marketPlace()})`}
      subtitle={peak ? `Peak hour: ${peak.tip} with ${formatNumber(peak.count)} jobs` : ""}
    >
      {data.some((row) => row.count) ? <Columns data={data} interval={1} /> : <Empty>No hourly data.</Empty>}
    </ChartCard>
  );
}

export function WeekdayCard({ weekdays }) {
  const data = (weekdays || []).map((row, index) => ({
    ...row,
    label: WEEKDAYS[index] || row.label,
    tip: WEEKDAYS_LONG[index] || row.label,
  }));
  const peak = data.reduce((best, row) => (row.count > (best?.count || 0) ? row : best), null);
  return (
    <ChartCard
      title={`Day of week (${marketPlace()})`}
      subtitle={peak ? `Busiest day: ${peak.tip} with ${formatNumber(peak.count)} jobs` : ""}
    >
      {data.some((row) => row.count) ? <Columns data={data} /> : <Empty>No weekday data.</Empty>}
    </ChartCard>
  );
}

/* ------------------------------------------------------------------ */
/* Ratings, speed, customers                                            */
/* ------------------------------------------------------------------ */

export function RatingsCard({ ratings }) {
  const rows = [...(ratings?.distribution || [])].sort((a, b) => b.stars - a.stars);
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ChartCard title="Customer ratings" subtitle={ratings?.rated ? `${ratings.ratedShare}% of jobs were rated` : ""}>
      {!ratings?.rated ? (
        <Empty>No ratings in this period.</Empty>
      ) : (
        <div className="da-ratings">
          <div className="da-ratings-score">
            <div className="da-big-number">{Number(ratings.average).toFixed(2)}</div>
            <div className="da-kpi-note">out of 5</div>
            <div className="da-kpi-note">{formatNumber(ratings.rated)} ratings</div>
          </div>
          <div className="da-ratings-bars">
            {rows.map((row) => (
              <div key={row.stars} className="da-ratings-row" title={`${row.count} ratings of ${row.stars}`}>
                <span className="da-ratings-star">{row.stars} ★</span>
                <span className="da-ratings-track">
                  {row.count > 0 ? (
                    <span className="da-barlist-bar" style={{ width: `${Math.max(1.5, (row.count / max) * 100)}%` }} />
                  ) : null}
                </span>
                <span className="da-ratings-count">
                  {formatNumber(row.count)} <em>{row.share}%</em>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </ChartCard>
  );
}

export function SpeedCard({ durations, statuses }) {
  const arrival = durations?.arrival;
  const onSite = durations?.onSite;
  return (
    <ChartCard title="Service speed" subtitle="Half of the jobs were at or under these times">
      <div className="da-stat-pair">
        <div className="da-stat">
          <div className="data-analysis-kpi-label">Time to arrive</div>
          <div className="da-big-number">{formatMinutes(arrival?.median)}</div>
          <div className="da-kpi-note">
            {arrival?.jobs ? `Average ${formatMinutes(arrival.average)} · ${formatNumber(arrival.jobs)} jobs` : "No arrival times recorded"}
          </div>
        </div>
        <div className="da-stat">
          <div className="data-analysis-kpi-label">Time on site</div>
          <div className="da-big-number">{formatMinutes(onSite?.median)}</div>
          <div className="da-kpi-note">
            {onSite?.jobs ? `Average ${formatMinutes(onSite.average)} · ${formatNumber(onSite.jobs)} jobs` : "No work times recorded"}
          </div>
        </div>
        <div className="da-stat">
          <div className="data-analysis-kpi-label">Cancelled</div>
          <div className="da-big-number">{statuses?.total ? `${statuses.cancelRate}%` : "—"}</div>
          <div className="da-kpi-note">
            {statuses?.total
              ? `${formatNumber(statuses.cancelled)} of ${formatNumber(statuses.total)} requests`
              : "No requests in this period"}
          </div>
        </div>
      </div>
    </ChartCard>
  );
}

export function CustomersCard({ data }) {
  const split = data?.customerSplit;
  const total = split ? split.new + split.returning : 0;
  const returningShare = total ? Math.round((split.returning / total) * 1000) / 10 : 0;
  return (
    <ChartCard title="New and returning customers" subtitle="Returning = had a job with us before this period">
      {!total ? (
        <Empty>No customers with a phone number in this period.</Empty>
      ) : (
        <div className="da-split">
          <div className="da-split-bar" role="img" aria-label={`${returningShare}% returning, ${(100 - returningShare).toFixed(1)}% new`}>
            <span className="da-split-a" style={{ width: `${returningShare}%` }} />
            <span className="da-split-b" style={{ width: `${100 - returningShare}%` }} />
          </div>
          <div className="da-split-legend">
            <div>
              <i className="da-split-a" />
              <span>Returning</span>
              <strong>{formatNumber(split.returning)}</strong>
              <em>{returningShare}%</em>
            </div>
            <div>
              <i className="da-split-b" />
              <span>New</span>
              <strong>{formatNumber(split.new)}</strong>
              <em>{(100 - returningShare).toFixed(1)}%</em>
            </div>
          </div>
          <div className="da-split-facts">
            <div>
              <strong>{data.repeatRate}%</strong> booked more than once in this period
            </div>
            <div>
              <strong>{data.repeatRevenueShare}%</strong> of revenue came from those repeat customers
            </div>
          </div>
        </div>
      )}
    </ChartCard>
  );
}

/* ------------------------------------------------------------------ */
/* Technicians                                                          */
/* ------------------------------------------------------------------ */

export function TechniciansCard({ technicians }) {
  return (
    <ChartCard title="Technicians" subtitle="Jobs finished in this period, with rating and time to arrive">
      <BarList
        rows={technicians}
        labelKey="name"
        labelTitle="Technician"
        limit={8}
        empty="No technician is recorded on these jobs."
        columns={[
          revenueColumn,
          {
            key: "rating",
            title: "Rating",
            render: (row) => (row.rating == null ? "—" : `${Number(row.rating).toFixed(1)} ★ (${row.rated})`),
          },
          {
            key: "arrivalMinutes",
            title: "Avg arrival",
            render: (row) => formatMinutes(row.arrivalMinutes),
          },
        ]}
      />
    </ChartCard>
  );
}

/* ------------------------------------------------------------------ */
/* Two-way grid: issue x make                                           */
/* ------------------------------------------------------------------ */

export function MatrixCard({ title, subtitle, data, rowLimit = 8, colLimit = 8, unit = ["job", "jobs"] }) {
  const [hover, setHover] = useState(null);
  const prepared = useMemo(() => {
    const cells = data?.cells || [];
    const rowTotals = new Map();
    const colTotals = new Map();
    const lookup = new Map();
    for (const cell of cells) {
      rowTotals.set(cell.rowKey, (rowTotals.get(cell.rowKey) || 0) + cell.count);
      colTotals.set(cell.colKey, (colTotals.get(cell.colKey) || 0) + cell.count);
      lookup.set(`${cell.rowKey}|${cell.colKey}`, cell.count);
    }
    const label = (list, key) => list?.find((item) => item.key === key)?.label || key || "Unmapped";
    const top = (totals, limit) =>
      [...totals.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([key]) => key);
    const rows = top(rowTotals, rowLimit).map((key) => ({ key, label: label(data?.rows, key) }));
    const cols = top(colTotals, colLimit).map((key) => ({ key, label: label(data?.cols, key) }));
    let max = 0;
    for (const row of rows) for (const col of cols) max = Math.max(max, lookup.get(`${row.key}|${col.key}`) || 0);
    return { rows, cols, lookup, max };
  }, [data, rowLimit, colLimit]);

  return (
    <ChartCard title={title} subtitle={subtitle} action={<HeatLegend unit={unit[1]} />}>
      {!prepared.max ? (
        <Empty />
      ) : (
        <div className="da-matrix-wrap" onMouseLeave={() => setHover(null)}>
          <table className="da-matrix">
            <thead>
              <tr>
                <th />
                {prepared.cols.map((col) => (
                  <th key={col.key} title={col.label}>
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {prepared.rows.map((row) => (
                <tr key={row.key}>
                  <th title={row.label}>{row.label}</th>
                  {prepared.cols.map((col) => {
                    const count = prepared.lookup.get(`${row.key}|${col.key}`) || 0;
                    const strong = count / Math.max(1, prepared.max) > 0.45;
                    return (
                      <td
                        key={col.key}
                        style={{ background: heatColor(count, prepared.max), color: strong ? "#fff" : "#344054" }}
                        onMouseEnter={() => setHover({ row: row.label, col: col.label, count })}
                      >
                        {count || ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="da-heat-readout" aria-live="polite">
            {hover ? (
              <>
                <strong>
                  {hover.row} × {hover.col}
                </strong>
                <span>
                  {formatNumber(hover.count)} {hover.count === 1 ? unit[0] : unit[1]}
                </span>
              </>
            ) : (
              <span>Darker squares are the combinations seen most often.</span>
            )}
          </div>
        </div>
      )}
    </ChartCard>
  );
}

/* ------------------------------------------------------------------ */
/* What stands out                                                      */
/* ------------------------------------------------------------------ */

/** Plain sentences worked out from the numbers on screen. No guesses. */
export function buildHighlights(data) {
  if (!data || !data.jobs) return [];
  const lines = [];
  const busiest = data.time?.busiest;
  if (busiest?.count) {
    lines.push({
      key: "busiest",
      title: "Busiest time",
      text: `${WEEKDAYS_LONG[busiest.weekday - 1] || busiest.label} around ${formatHour(busiest.hour)}, with ${formatNumber(
        busiest.count
      )} jobs in that hour over the period.`,
    });
  }
  const issue = (data.topIssues || []).find((row) => row.id !== "unmapped");
  if (issue) {
    lines.push({
      key: "issue",
      title: "Most common issue",
      text: `${issue.label}: ${issue.share}% of jobs and ${formatMoney(issue.revenue)} in revenue.`,
    });
  }
  const priced = (data.services || []).filter((row) => row.jobType !== "Unmapped" && row.share >= 3);
  const dearest = priced.reduce((best, row) => (row.avgTicket > (best?.avgTicket || 0) ? row : best), null);
  if (dearest && dearest.avgTicket > data.avgTicket) {
    lines.push({
      key: "ticket",
      title: "Highest average ticket",
      text: `${dearest.jobType} at ${formatMoney(dearest.avgTicket)} a job, against ${formatMoney(data.avgTicket)} overall.`,
    });
  }
  if (data.repeatCustomers) {
    lines.push({
      key: "repeat",
      title: "Repeat customers",
      text: `${data.repeatRate}% of customers booked more than once and brought ${data.repeatRevenueShare}% of the revenue.`,
    });
  }
  const unmapped = (data.topIssues || []).find((row) => row.id === "unmapped");
  if (unmapped && unmapped.share >= 10) {
    lines.push({
      key: "unmapped",
      title: "Issue text to clean",
      text: `${unmapped.share}% of jobs have an issue the cleaner could not match. Approving fixes in Data quality will sharpen every chart here.`,
    });
  }
  return lines.slice(0, 4);
}

export function Highlights({ data }) {
  const lines = buildHighlights(data);
  if (!lines.length) return null;
  return (
    <section className="data-analysis-card da-highlights">
      <h2>What stands out</h2>
      <div className="da-highlights-grid">
        {lines.map((line) => (
          <div key={line.key} className="da-highlight">
            <div className="da-highlight-title">{line.title}</div>
            <div className="da-highlight-text">{line.text}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
