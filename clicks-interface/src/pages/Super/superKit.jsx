import React, { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useEnterCountryMutation } from "../../store/countryApi";
import { opsUrl } from "../../utils/shell";

/**
 * The pieces head office's analytics pages share: how money is written (the
 * country's own currency with US dollars beside it), one colour per country,
 * the period and month pickers, and the charts.
 */

// ---------------------------------------------------------------------------
// Numbers and money
// ---------------------------------------------------------------------------

export const num = (value, digits = 0) =>
  value == null || !Number.isFinite(Number(value))
    ? "–"
    : Number(value).toLocaleString("en", { maximumFractionDigits: digits });

export const percent = (value) => (value == null ? "–" : `${num(value, 1)}%`);
export const minutes = (value) => (value == null ? "–" : `${num(value, 1)} min`);

/** "$1,234". Cents only for small amounts. */
export const usd = (value) =>
  value == null || !Number.isFinite(Number(value))
    ? "no dollar rate"
    : `$${Number(value).toLocaleString(
        "en",
        Math.abs(value) < 100 && !Number.isInteger(Number(value))
          ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
          : { maximumFractionDigits: 0 }
      )}`;

/** "EGP 5,000" from { amount, currency }. */
export const local = (money) =>
  money ? `${money.currency || ""} ${num(money.amount, Math.abs(money.amount) < 100 ? 2 : 0)}`.trim() : "–";

/** An amount as head office reads it: its own currency, dollars underneath. */
export function Money({ value, strong = false }) {
  if (!value) return <span>–</span>;
  return (
    <span className="super-money">
      <span className={strong ? "super-money-main is-strong" : "super-money-main"}>{local(value)}</span>
      <span className="super-money-usd">{usd(value.usd)}</span>
    </span>
  );
}

/** "+12.3%" against the period before, with an arrow; never colour alone. */
export function Change({ value, goodWhenUp = true, suffix = "%" }) {
  if (value == null) return <span className="super-change super-change--flat">no earlier figure</span>;
  const up = value > 0;
  const flat = value === 0;
  const good = flat ? null : up === goodWhenUp;
  return (
    <span className={`super-change super-change--${flat ? "flat" : good ? "good" : "bad"}`}>
      <span aria-hidden="true">{flat ? "→" : up ? "▲" : "▼"}</span> {up ? "+" : ""}
      {num(value, 1)}
      {suffix}
    </span>
  );
}

/** `tone="hero"` is the one red tile a page leads with, as the admin's earnings panel does. */
export function Tile({ label, value, sub, children, tone }) {
  return (
    <div className={`super-tile${tone ? ` super-tile--${tone}` : ""}`}>
      <div className="super-tile-label">{label}</div>
      <div className="super-tile-value">{value}</div>
      {sub && <div className="super-tile-sub">{sub}</div>}
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One colour per country
// ---------------------------------------------------------------------------

/**
 * A country keeps its colour on every chart and whichever countries are
 * shown beside it. Qatar, where Sanad began, wears the Sanad red, so a page
 * with one country reads as the brand. The eight colours were checked
 * together, in this order, for colour-blind readers; every chart also names
 * its lines and has a table of the numbers, so colour is never the only way
 * to tell countries apart.
 */
const SLOTS = ["#1f6f8b", "#b59a5b", "#eda100", "#1baf7a", "#6250d6", "#e87ba4", "#008300", "#3bb2c4"];
const FIXED = { QA: 0, EG: 1, AE: 2, SA: 3, KW: 4, BH: 5, OM: 6, JO: 7 };
const OTHER = "#667085";

export function colourOf(code) {
  if (FIXED[code] !== undefined) return SLOTS[FIXED[code]];
  // A country added later takes a colour from its code, always the same one.
  const text = String(code || "");
  if (text.length !== 2) return OTHER;
  return SLOTS[(text.charCodeAt(0) * 7 + text.charCodeAt(1)) % SLOTS.length];
}

export function CountryKey({ countries }) {
  return (
    <ul className="super-key" aria-label="Countries">
      {countries.map((c) => (
        <li key={c.code}>
          <span className="super-key-dot" style={{ background: colourOf(c.code) }} aria-hidden="true" />
          {c.name}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Period and month
// ---------------------------------------------------------------------------

const iso = (date) => date.toISOString().slice(0, 10);
const daysAgo = (n) => iso(new Date(Date.now() - n * 86400000));

export const PERIODS = [
  { key: "today", label: "Today", range: () => ({ from: iso(new Date()), to: iso(new Date()) }) },
  { key: "7", label: "7 days", range: () => ({ from: daysAgo(6), to: iso(new Date()) }) },
  { key: "30", label: "30 days", range: () => ({ from: daysAgo(29), to: iso(new Date()) }) },
  { key: "90", label: "90 days", range: () => ({ from: daysAgo(89), to: iso(new Date()) }) },
  {
    key: "month",
    label: "This month",
    range: () => ({ from: `${iso(new Date()).slice(0, 7)}-01`, to: iso(new Date()) }),
  },
];

/** The period a page shows: a preset, or two dates. */
export function usePeriod(initial = "30") {
  const [key, setKey] = useState(initial);
  const [custom, setCustom] = useState(() => PERIODS.find((p) => p.key === initial).range());
  const period = useMemo(
    () => (key === "custom" ? custom : PERIODS.find((p) => p.key === key).range()),
    [key, custom]
  );
  return { key, setKey, custom, setCustom, period };
}

export function PeriodPicker({ state }) {
  const { key, setKey, custom, setCustom, period } = state;
  return (
    <div className="super-period" role="group" aria-label="Period">
      {PERIODS.map((p) => (
        <button
          key={p.key}
          type="button"
          className={`super-chip${key === p.key ? " is-on" : ""}`}
          aria-pressed={key === p.key}
          onClick={() => setKey(p.key)}
        >
          {p.label}
        </button>
      ))}
      <label className="super-period-date">
        <span>From</span>
        <input
          type="date"
          value={period.from}
          max={period.to}
          onChange={(e) => {
            setCustom({ from: e.target.value || period.from, to: period.to });
            setKey("custom");
          }}
        />
      </label>
      <label className="super-period-date">
        <span>To</span>
        <input
          type="date"
          value={period.to}
          min={period.from}
          max={iso(new Date())}
          onChange={(e) => {
            setCustom({ from: custom.from || period.from, to: e.target.value || period.to });
            setKey("custom");
          }}
        />
      </label>
    </div>
  );
}

export const thisMonth = () => iso(new Date()).slice(0, 7);

export function MonthPicker({ value, onChange }) {
  return (
    <label className="super-period-date">
      <span>Month</span>
      <input type="month" value={value} max={thisMonth()} onChange={(e) => onChange(e.target.value || thisMonth())} />
    </label>
  );
}

export const monthLabel = (month) => {
  const [y, m] = String(month).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
};

export const dayLabel = (day) => {
  const [y, m, d] = String(day).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });
};

// ---------------------------------------------------------------------------
// Going into a country
// ---------------------------------------------------------------------------

/**
 * Opens a page of one country's own admin (written down on the server first,
 * as every entry is). `path` is a page of the country admin, "/jobs" say.
 */
export function useOpenCountry() {
  const [enterCountry, { isLoading }] = useEnterCountryMutation();
  const [error, setError] = useState("");
  async function open(code, path = "/dashboard") {
    setError("");
    try {
      await enterCountry(code).unwrap();
      const join = path.includes("?") ? "&" : "?";
      window.location.assign(opsUrl(`${path}${join}enter=${code}`));
    } catch (err) {
      setError(err?.data?.message || "That country could not be opened. Try again.");
    }
  }
  return { open, opening: isLoading, error };
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

const INK = "#101828";
const INK_2 = "#344054";
const INK_3 = "#667085";
const GRID = "#eef0f3";
const AXIS = { fontSize: 12, fill: INK_3 };

function TipBox({ title, rows }) {
  return (
    <div className="super-tip">
      <div className="super-tip-title">{title}</div>
      {rows.map((row) => (
        <div key={row.label} className="super-tip-row">
          {row.colour && <span className="super-key-dot" style={{ background: row.colour }} aria-hidden="true" />}
          <span>{row.label}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

/** A card with a title, a chart, and the same numbers as a table on request. */
export function ChartCard({ title, note, table, children, action }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="super-card super-chart-card">
      <header>
        <div>
          <h2>{title}</h2>
          {note && <p className="super-dim">{note}</p>}
        </div>
        <div className="super-actions">
          {action}
          {table && (
            <button type="button" className="super-link" onClick={() => setShowTable((v) => !v)}>
              {showTable ? "Show the chart" : "Show the numbers"}
            </button>
          )}
        </div>
      </header>
      {showTable && table ? <div className="super-table-wrap">{table}</div> : children}
    </section>
  );
}

/**
 * One line per country over the same days. `value(point)` reads the measure.
 * Lines are named at their right-hand end as well as in the key.
 */
export function CountryLines({ countries, value, format = num, height = 260, pointsKey = "series", xKey = "day", xLabel = dayLabel }) {
  const rows = useMemo(() => {
    const length = Math.max(0, ...countries.map((c) => (c[pointsKey] || []).length));
    return Array.from({ length }, (_, i) => {
      const row = { x: countries.find((c) => c[pointsKey]?.[i])?.[pointsKey][i][xKey] };
      for (const c of countries) {
        const point = c[pointsKey]?.[i];
        row[c.code] = point ? value(point) : null;
      }
      return row;
    });
  }, [countries, value, pointsKey, xKey]);
  if (!rows.length) return <p className="super-dim">Nothing in this period.</p>;
  const tick = Math.max(0, Math.ceil(rows.length / 8) - 1);
  return (
    <>
      <CountryKey countries={countries} />
      <div style={{ width: "100%", height }}>
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="x" tickFormatter={xLabel} interval={tick} tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} />
            <YAxis tickFormatter={(v) => format(v)} tick={AXIS} tickLine={false} axisLine={false} width={64} />
            <Tooltip
              cursor={{ stroke: INK_3, strokeDasharray: "3 3" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TipBox
                    title={xLabel(label)}
                    rows={countries.map((c) => ({
                      label: c.name,
                      colour: colourOf(c.code),
                      value: format(payload.find((p) => p.dataKey === c.code)?.value),
                    }))}
                  />
                ) : null
              }
            />
            {countries.map((c) => (
              <Line
                key={c.code}
                type="monotone"
                dataKey={c.code}
                name={c.name}
                stroke={colourOf(c.code)}
                strokeWidth={2}
                dot={rows.length <= 12 ? { r: 4, strokeWidth: 2, stroke: "#fff", fill: colourOf(c.code) } : false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "#fff" }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** The group in US dollars, one bar per day or month, split by country. */
export function UsdStack({ rows, countries, xKey, xLabel, height = 260 }) {
  if (!rows.length) return <p className="super-dim">Nothing in this period.</p>;
  const tick = Math.max(0, Math.ceil(rows.length / 8) - 1);
  return (
    <>
      <CountryKey countries={countries} />
      <div style={{ width: "100%", height }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barCategoryGap="22%">
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey={xKey} tickFormatter={xLabel} interval={tick} tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} />
            <YAxis tickFormatter={(v) => usd(v)} tick={AXIS} tickLine={false} axisLine={false} width={72} />
            <Tooltip
              cursor={{ fill: "rgba(16,24,40,0.04)" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TipBox
                    title={xLabel(label)}
                    rows={[
                      ...countries.map((c) => ({
                        label: c.name,
                        colour: colourOf(c.code),
                        value: usd(payload.find((p) => p.dataKey === c.code)?.value ?? 0),
                      })),
                      { label: "All countries", value: usd(payload.reduce((n, p) => n + (p.value || 0), 0)) },
                    ]}
                  />
                ) : null
              }
            />
            {countries.map((c, i) => (
              <Bar
                key={c.code}
                dataKey={c.code}
                name={c.name}
                stackId="usd"
                fill={colourOf(c.code)}
                stroke="#fff"
                strokeWidth={2}
                radius={i === countries.length - 1 ? [4, 4, 0, 0] : 0}
                maxBarSize={36}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** Horizontal bars for one measure: a row per item, value written at the end. */
export function BarRows({ rows, format = num, colour = "#0e3b50", max = null }) {
  const top = max ?? Math.max(1, ...rows.map((r) => Number(r.value) || 0));
  if (!rows.length) return <p className="super-dim">Nothing in this period.</p>;
  return (
    <ul className="super-bars">
      {rows.map((row) => (
        <li key={row.label} title={row.title || undefined}>
          <span className="super-bars-label">{row.label}</span>
          <span className="super-bars-track">
            <span
              className="super-bars-fill"
              style={{ width: `${Math.max(0, Math.min(100, ((Number(row.value) || 0) / top) * 100))}%`, background: row.colour || colour }}
            />
          </span>
          <span className="super-bars-value">
            {format(row.value)}
            {row.note ? <em> {row.note}</em> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One bar split into shares (payment methods, who cancelled, revenue by country). */
export function ShareBar({ parts, format = percent }) {
  const total = parts.reduce((n, p) => n + (Number(p.value) || 0), 0);
  if (!total) return <p className="super-dim">Nothing in this period.</p>;
  return (
    <div className="super-share">
      <div className="super-share-bar" role="img" aria-label={parts.map((p) => `${p.label} ${format(p.share ?? (p.value / total) * 100)}`).join(", ")}>
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <span key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.colour }} title={`${p.label}: ${format(p.share ?? (p.value / total) * 100)}`} />
          ))}
      </div>
      <ul className="super-key">
        {parts.map((p) => (
          <li key={p.label}>
            <span className="super-key-dot" style={{ background: p.colour }} aria-hidden="true" />
            {p.label} <strong>{format(p.share ?? (p.value / total) * 100)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// One hue, light to dark: more jobs, darker.
const HEAT = ["#f4f1eb", "#e3ecef", "#c4d6dd", "#9dbac6", "#6f97a8", "#45738a", "#1f4f66", "#0a3344"];

/** Jobs by weekday and hour of the country's own clock. */
export function BusyGrid({ matrix, busiest }) {
  const top = Math.max(1, ...matrix.flat());
  const step = (n) => (n <= 0 ? 0 : Math.min(HEAT.length - 1, 1 + Math.floor((n / top) * (HEAT.length - 2) + 0.0001)));
  const [hover, setHover] = useState(null);
  return (
    <div className="super-busy">
      <div className="super-busy-grid" onMouseLeave={() => setHover(null)}>
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="super-busy-hour">
            {h % 3 === 0 ? h : ""}
          </span>
        ))}
        {matrix.map((row, d) => (
          <React.Fragment key={WEEKDAYS[d]}>
            <span className="super-busy-day">{WEEKDAYS[d]}</span>
            {row.map((n, h) => (
              <span
                key={h}
                className="super-busy-cell"
                style={{ background: HEAT[step(n)] }}
                onMouseEnter={() => setHover({ d, h, n })}
                title={`${WEEKDAYS[d]} ${h}:00, ${n} ${n === 1 ? "job" : "jobs"}`}
              />
            ))}
          </React.Fragment>
        ))}
      </div>
      <p className="super-dim">
        {hover
          ? `${WEEKDAYS[hover.d]} ${hover.h}:00 to ${hover.h + 1}:00: ${hover.n} ${hover.n === 1 ? "job" : "jobs"}`
          : busiest
            ? `Busiest: ${WEEKDAYS[busiest.weekday]} at ${busiest.hour}:00, ${busiest.jobs} ${busiest.jobs === 1 ? "job" : "jobs"}. Darker means more jobs.`
            : "No jobs in this period."}
      </p>
    </div>
  );
}

export const HEAT_RAMP = HEAT;

/** Heat on the maps stays warm, as on the QTree HQ phone app: quiet places pale, busy ones deep red. */
export const MAP_HEAT_RAMP = ["#f4f5f7", "#fbe6e6", "#f4c4c4", "#e79a9a", "#d36a6a", "#b84040", "#981f1f", "#6e1414"];
export const INKS = { INK, INK_2, INK_3, GRID };
