import React, { useState } from "react";
import { money, ORDER_STATUS_LABEL, CATEGORY_LABEL } from "./shopShared.jsx";

/* ------------------------------------------------------------------ */
/* Colours                                                             */
/* One colour per category, in a fixed order, checked for colour-      */
/* blind readers: red, blue, teal, purple.                             */
/* ------------------------------------------------------------------ */

export const CATEGORY_COLOR = { battery: "#981f1f", tyre: "#2b74c7", oil: "#0d9488", part: "#9b59b6" };
export const CATEGORY_TINT = { battery: "#fbeaea", tyre: "#e8f1fb", oil: "#e2f4f1", part: "#f3eaf8" };
export const CATEGORY_ORDER = ["battery", "tyre", "oil", "part"];

const BRAND = "#981f1f";
const GREY = "#d0d5dd";
const GREY_DARK = "#98a2b3";

/* ------------------------------------------------------------------ */
/* Small line icons (24 × 24, stroke only)                              */
/* ------------------------------------------------------------------ */

const ICONS = {
  cart: (
    <>
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </>
  ),
  wrench: <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />,
  wallet: (
    <>
      <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
      <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
    </>
  ),
  alert: (
    <>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </>
  ),
  swap: (
    <>
      <path d="M8 3 4 7l4 4" />
      <path d="M4 7h16" />
      <path d="m16 21 4-4-4-4" />
      <path d="M20 17H4" />
    </>
  ),
  flag: (
    <>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <line x1="4" x2="4" y1="22" y2="15" />
    </>
  ),
  undo: (
    <>
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
    </>
  ),
  truck: (
    <>
      <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
      <path d="M15 18H9" />
      <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
      <circle cx="17" cy="18" r="2" />
      <circle cx="7" cy="18" r="2" />
    </>
  ),
  box: (
    <>
      <path d="m7.5 4.27 9 5.15" />
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  store: (
    <>
      <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
      <path d="M2 7h20" />
      <path d="M22 7v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  user: (
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>
  ),
  percent: (
    <>
      <line x1="19" x2="5" y1="5" y2="19" />
      <circle cx="6.5" cy="6.5" r="2.5" />
      <circle cx="17.5" cy="17.5" r="2.5" />
    </>
  ),
  phone: <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />,
  pin: (
    <>
      <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  car: (
    <>
      <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
      <circle cx="7" cy="17" r="2" />
      <path d="M9 17h6" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  calendar: (
    <>
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
    </>
  ),
  shield: (
    <>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  key: (
    <>
      <path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4" />
      <path d="m21 2-9.6 9.6" />
      <circle cx="7.5" cy="15.5" r="5.5" />
    </>
  ),
  cash: (
    <>
      <rect width="20" height="12" x="2" y="6" rx="2" />
      <circle cx="12" cy="12" r="2" />
      <path d="M6 12h.01M18 12h.01" />
    </>
  ),
  ticket: (
    <>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2" />
      <path d="M13 17v2" />
      <path d="M13 11v2" />
    </>
  ),
  grid: (
    <>
      <rect width="7" height="7" x="3" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="14" rx="1" />
      <rect width="7" height="7" x="3" y="14" rx="1" />
    </>
  ),
  list: (
    <>
      <path d="M3 6h18" />
      <path d="M3 12h18" />
      <path d="M3 18h18" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </>
  ),
};

export function Icon({ name, size = 18, color = "currentColor", strokeWidth = 2, className = "" }) {
  const body = ICONS[name];
  if (!body) return null;
  return (
    <svg
      className={`shop-icon${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {body}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Category art: a drawing of a battery, a tyre, an oil can, a gear    */
/* ------------------------------------------------------------------ */

function gearPath(cx, cy, outer, inner, teeth) {
  const pts = [];
  for (let i = 0; i < teeth * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a0 = (Math.PI * 2 * i) / (teeth * 2) - Math.PI / (teeth * 4);
    const a1 = (Math.PI * 2 * i) / (teeth * 2) + Math.PI / (teeth * 4);
    pts.push(`${(cx + r * Math.cos(a0)).toFixed(2)},${(cy + r * Math.sin(a0)).toFixed(2)}`);
    pts.push(`${(cx + r * Math.cos(a1)).toFixed(2)},${(cy + r * Math.sin(a1)).toFixed(2)}`);
  }
  return `M${pts.join("L")}Z`;
}

const GEAR = gearPath(24, 24, 17, 12.5, 8);

function Art({ category, color }) {
  switch (category) {
    case "battery":
      return (
        <>
          <rect x="11" y="8" width="7" height="7" rx="1.5" fill={color} />
          <rect x="30" y="8" width="7" height="7" rx="1.5" fill={color} />
          <rect x="5" y="13" width="38" height="27" rx="4" fill={color} />
          <path d="M11.5 26.5h9M16 22v9" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          <path d="M27.5 26.5h9" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
        </>
      );
    case "tyre":
      return (
        <>
          <circle cx="24" cy="24" r="18" fill={color} />
          <circle cx="24" cy="24" r="18" fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="3 4.1" />
          <circle cx="24" cy="24" r="11" fill="#fff" />
          <circle cx="24" cy="24" r="7.5" fill="none" stroke={color} strokeWidth="2.5" />
          <circle cx="24" cy="24" r="2.2" fill={color} />
          {[0, 72, 144, 216, 288].map((a) => (
            <circle key={a} cx={24 + 5 * Math.cos((a * Math.PI) / 180)} cy={24 + 5 * Math.sin((a * Math.PI) / 180)} r="1.3" fill={color} />
          ))}
        </>
      );
    case "oil":
      return (
        <>
          <rect x="17" y="5" width="12" height="5" rx="1.5" fill={color} />
          <rect x="19" y="9" width="8" height="6" fill={color} />
          <path d="M14 14h18a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" fill={color} />
          <path d="M36 19h2a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-2" fill="none" stroke={color} strokeWidth="3" />
          <path d="M23 20c-4 5.5-5 8-5 10a5 5 0 0 0 10 0c0-2-1-4.5-5-10z" fill="#fff" />
        </>
      );
    default:
      return (
        <>
          <path d={GEAR} fill={color} />
          <circle cx="24" cy="24" r="6" fill="#fff" />
        </>
      );
  }
}

/** A tinted round tile with the category's drawing. */
export function CategoryArt({ category, size = 44, className = "" }) {
  const color = CATEGORY_COLOR[category] || CATEGORY_COLOR.part;
  const tint = CATEGORY_TINT[category] || CATEGORY_TINT.part;
  return (
    <span className={`shop-art${className ? ` ${className}` : ""}`} style={{ width: size, height: size, background: tint }} title={CATEGORY_LABEL[category] || category}>
      <svg width={size * 0.7} height={size * 0.7} viewBox="0 0 48 48" aria-hidden="true">
        <Art category={category} color={color} />
      </svg>
    </span>
  );
}

/** A product picture, or the category's drawing while the seller has not sent one. */
export function Thumb({ photo, category, size = 44, className = "" }) {
  if (photo) {
    return (
      <span className={`shop-art shop-art--photo${className ? ` ${className}` : ""}`} style={{ width: size, height: size }}>
        <img src={photo} alt="" width={size} height={size} />
      </span>
    );
  }
  return <CategoryArt category={category} size={size} className={className} />;
}

/** A seller's logo, or its initials on a tinted circle. */
export function Avatar({ name = "", logo, size = 40, className = "" }) {
  const initials = String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  if (logo) {
    return (
      <span className={`shop-avatar shop-avatar--logo${className ? ` ${className}` : ""}`} style={{ width: size, height: size }}>
        <img src={logo} alt="" width={size} height={size} />
      </span>
    );
  }
  return (
    <span className={`shop-avatar${className ? ` ${className}` : ""}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

/** A row of category tiles with the names, for "sells batteries and oil". */
export function CategoryChips({ categories = [], size = 24 }) {
  const list = CATEGORY_ORDER.filter((c) => categories.includes(c));
  if (!list.length) return <span className="biz-muted">—</span>;
  return (
    <span className="shop-cat-chips">
      {list.map((c) => (
        <span key={c} className="shop-cat-chip" style={{ background: CATEGORY_TINT[c], color: CATEGORY_COLOR[c] }}>
          <CategoryArt category={c} size={size} />
          {CATEGORY_LABEL[c]}
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Figures                                                             */
/* ------------------------------------------------------------------ */

/** A KPI tile with an icon on the left. */
export function StatTile({ icon, label, value, hint, tone }) {
  return (
    <div className={`shop-stat${tone ? ` shop-stat--${tone}` : ""}`}>
      <span className="shop-stat-icon">
        <Icon name={icon} size={22} />
      </span>
      <div className="shop-stat-body">
        <div className="shop-stat-value">{value}</div>
        <div className="shop-stat-label">{label}</div>
        {hint ? <div className="shop-stat-hint">{hint}</div> : null}
      </div>
    </div>
  );
}

/** One value against a whole, as a thin track: on-time rate, stock left. */
export function Meter({ value, max = 100, label, color = BRAND, width }) {
  const v = Number(value);
  const share = Number.isFinite(v) && max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
  return (
    <span className="shop-meter" style={width ? { width } : undefined} title={label}>
      <span className="shop-meter-track">
        <span className="shop-meter-fill" style={{ width: `${share * 100}%`, background: color }} />
      </span>
      {label != null ? <span className="shop-meter-label">{label}</span> : null}
    </span>
  );
}

/** Columns for a run of days, with a hover tooltip on each. One colour; the hovered column goes darker. */
export function ColumnChart({ days, valueKey = "count", labelOf, tooltipOf, maxLabel, height = 120, emptyText = "Nothing to show yet." }) {
  const [hover, setHover] = useState(null);
  if (!days || !days.length) return <div className="biz-empty">{emptyText}</div>;
  const max = Math.max(...days.map((d) => Number(d[valueKey]) || 0), 1);
  return (
    <div className="shop-chart">
      <div className="shop-chart-max">{maxLabel ? maxLabel(max) : max}</div>
      <div className="shop-chart-plot" style={{ height }}>
        {days.map((d, idx) => {
          const v = Number(d[valueKey]) || 0;
          const active = hover === idx;
          return (
            <div key={d.day || idx} className="shop-chart-col" onMouseEnter={() => setHover(idx)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(idx)} onBlur={() => setHover(null)} tabIndex={0}>
              {active ? <div className="shop-chart-tip">{tooltipOf ? tooltipOf(d) : `${d.day}: ${v}`}</div> : null}
              <div className="shop-chart-bar" style={{ height: `${Math.max(v > 0 ? 4 : 0, (v / max) * 100)}%`, background: active ? "#5e1212" : BRAND }} />
              <div className="shop-chart-x">{labelOf ? labelOf(d) : String(d.day).slice(8)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A whole split into parts: a thin bar with a 2 px gap between parts, and a legend with the figures. */
export function SegmentBar({ segments, format = (v) => v, thin = false, legend = true }) {
  const list = (segments || []).filter((s) => Number(s.value) > 0);
  const total = list.reduce((a, s) => a + Number(s.value), 0);
  if (!total) return <div className="biz-empty">Nothing to split yet.</div>;
  return (
    <div className={`shop-segbar${thin ? " shop-segbar--thin" : ""}`}>
      <div className="shop-segbar-track">
        {list.map((s) => (
          <span key={s.label} className="shop-segbar-seg" style={{ flexGrow: Number(s.value), background: s.color }} title={`${s.label}: ${format(s.value)}`} />
        ))}
      </div>
      {legend ? (
        <div className="shop-segbar-legend">
          {list.map((s) => (
            <span key={s.label} className="shop-segbar-item">
              <span className="shop-swatch" style={{ background: s.color }} />
              {s.label}
              <strong>{format(s.value)}</strong>
              <span className="biz-muted">{Math.round((Number(s.value) / total) * 100)}%</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Rows ranked largest first, one hue, the figure at the end of each bar. */
export function RankedBars({ rows, format = (v) => v, emptyText = "Nothing to show yet.", color = BRAND }) {
  const list = [...(rows || [])].filter((r) => Number(r.value) > 0).sort((a, b) => Number(b.value) - Number(a.value));
  if (!list.length) return <div className="biz-empty">{emptyText}</div>;
  const max = Math.max(...list.map((r) => Number(r.value)));
  return (
    <div className="shop-ranked">
      {list.map((r) => (
        <div key={r.key || r.label} className="shop-ranked-row" onClick={r.onClick} role={r.onClick ? "button" : undefined}>
          {r.icon ? <span className="shop-ranked-icon">{r.icon}</span> : null}
          <div className="shop-ranked-body">
            <div className="shop-ranked-head">
              <span className="shop-ranked-label">{r.label}</span>
              <span className="shop-ranked-value">{format(r.value)}</span>
            </div>
            <div className="shop-ranked-track">
              <div className="shop-ranked-fill" style={{ width: `${(Number(r.value) / max) * 100}%`, background: r.color || color }} />
            </div>
            {r.sub ? <div className="shop-ranked-sub">{r.sub}</div> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The life of an order                                                */
/* ------------------------------------------------------------------ */

export const STAGES = [
  { key: "new", label: "New", icon: "ticket" },
  { key: "preparing", label: "Preparing", icon: "clock" },
  { key: "ready", label: "Ready at seller", icon: "store" },
  { key: "collected", label: "With technician", icon: "wrench" },
  { key: "out_for_delivery", label: "Out for delivery", icon: "truck" },
];

/** Where the open orders stand right now: one tile per stage, joined by arrows. Click a tile to see those orders. */
export function Pipeline({ counts = {}, onPick, active }) {
  return (
    <div className="shop-pipeline">
      {STAGES.map((s, idx) => {
        const n = counts[s.key] || 0;
        return (
          <React.Fragment key={s.key}>
            {idx ? <span className="shop-pipeline-arrow" aria-hidden="true" /> : null}
            <button type="button" className={`shop-stage${n ? " has-orders" : ""}${active === s.key ? " is-active" : ""}`} onClick={onPick ? () => onPick(s.key) : undefined}>
              <span className="shop-stage-icon">
                <Icon name={s.icon} size={18} />
              </span>
              <span className="shop-stage-count">{n}</span>
              <span className="shop-stage-label">{s.label}</span>
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function stepsFor(order) {
  const fitting = order.mode === "fitting";
  const list = ["new", "preparing", "ready", fitting ? "collected" : "out_for_delivery", fitting ? "fitted" : "delivered", "completed"];
  // An order can end "delivered" on a fitting job or "fitted" on a delivery one; show the step it took.
  if (["delivered", "fitted"].includes(order.status) && !list.includes(order.status)) list[4] = order.status;
  if (["collected", "out_for_delivery"].includes(order.status) && !list.includes(order.status)) list[3] = order.status;
  return list;
}

const STEP_ICON = { new: "ticket", preparing: "clock", ready: "store", collected: "wrench", out_for_delivery: "truck", delivered: "box", fitted: "check", completed: "shield" };

/** The order's journey as a row of steps: done, current, still to come. */
export function StepTracker({ order }) {
  const steps = stepsFor(order);
  const cancelled = order.status === "cancelled";
  // When cancelled, the furthest step reached comes from the history.
  const reached = cancelled ? Math.max(0, ...(order.events || []).map((e) => steps.indexOf(e.status))) : steps.indexOf(order.status);
  const doneAt = (key) => (order.events || []).find((e) => e.status === key)?.at;
  return (
    <div className={`shop-steps${cancelled ? " is-cancelled" : ""}`}>
      {steps.map((key, idx) => {
        const state = idx < reached ? "done" : idx === reached ? (cancelled ? "stopped" : "now") : "todo";
        const at = doneAt(key);
        return (
          <React.Fragment key={key}>
            {idx ? <span className={`shop-step-line${idx <= reached ? " is-done" : ""}`} aria-hidden="true" /> : null}
            <div className={`shop-step shop-step--${state}`}>
              <span className="shop-step-dot">
                <Icon name={state === "done" ? "check" : STEP_ICON[key] || "box"} size={14} strokeWidth={2.5} />
              </span>
              <span className="shop-step-label">{key === "new" ? "Placed" : ORDER_STATUS_LABEL[key] || key}</span>
              {at ? (
                <span className="shop-step-when">
                  {new Date(at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                </span>
              ) : null}
            </div>
          </React.Fragment>
        );
      })}
      {cancelled ? (
        <div className="shop-step shop-step--cancelled">
          <span className="shop-step-dot">
            <Icon name="undo" size={14} strokeWidth={2.5} />
          </span>
          <span className="shop-step-label">Cancelled</span>
          {order.cancellation?.at ? (
            <span className="shop-step-when">
              {new Date(order.cancellation.at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A tiny version of the tracker for a table row: six dots, filled up to the current step. */
export function StepDots({ order }) {
  const steps = stepsFor(order);
  const reached = order.status === "cancelled" ? -1 : steps.indexOf(order.status);
  return (
    <span className="shop-dots" title={ORDER_STATUS_LABEL[order.status] || order.status}>
      {steps.map((key, idx) => (
        <span key={key} className={`shop-dot${idx <= reached ? " is-done" : ""}${idx === reached ? " is-now" : ""}`} />
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Money helpers for the split bars                                     */
/* ------------------------------------------------------------------ */

/** How an order's total splits: what the seller keeps, Sanad's share, fitting and delivery. */
export function orderMoneySegments(totals) {
  if (!totals) return [];
  return [
    { label: "Seller gets", value: totals.sellerPayout || 0, color: GREY_DARK },
    { label: "Sanad's share", value: totals.commission || 0, color: BRAND },
    { label: "Fitting", value: totals.fitting || 0, color: CATEGORY_COLOR.tyre },
    { label: "Delivery", value: totals.delivery || 0, color: GREY },
  ];
}

export const SPLIT_COLORS = { seller: GREY_DARK, sanad: BRAND, costs: GREY };

export { money };
