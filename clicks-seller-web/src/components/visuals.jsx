// Drawings and small charts for the seller centre, in the same look as the
// admin's Sanad Parts pages: one colour per kind of part, line icons, the
// drawn battery, tyre, oil can and gear.
import React, { useState } from "react";
import { t } from "../i18n.js";

/* One colour per kind of part, in a fixed order, checked for colour-blind
   readers: red, blue, teal, purple. */
export const CATEGORY_COLOR = { battery: "#981f1f", tyre: "#2b74c7", oil: "#0d9488", part: "#9b59b6" };
export const CATEGORY_TINT = { battery: "#fbeaea", tyre: "#e8f1fb", oil: "#e2f4f1", part: "#f3eaf8" };
export const CATEGORY_ORDER = ["battery", "tyre", "oil", "part"];
export const CATEGORY_LABEL = { battery: "Battery", tyre: "Tyre", oil: "Oil", part: "Spare part" };
export const CATEGORY_PLURAL = { battery: "Batteries", tyre: "Tyres", oil: "Oil", part: "Spare parts" };

const BRAND = "#981f1f";

const ICONS = {
  print: (
    <>
      <path d="M6 9V2h12v7" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </>
  ),
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </>
  ),
  home: (
    <>
      <path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z" />
    </>
  ),
  camera: (
    <>
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" />
      <circle cx="12" cy="13" r="3" />
    </>
  ),
  x: <path d="M18 6 6 18M6 6l12 12" />,
  power: (
    <>
      <path d="M12 2v10" />
      <path d="M18.4 6.6a9 9 0 1 1-12.77.04" />
    </>
  ),
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4z" />
      <path d="M22 2 11 13" />
    </>
  ),
  chevronLeft: <path d="m15 18-6-6 6-6" />,
  chevronRight: <path d="m9 18 6-6-6-6" />,
  download: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5M12 15V3" />
    </>
  ),
  lock: (
    <>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" />
    </>
  ),
  tag: (
    <>
      <path d="M12 2H2v10l9.29 9.29a1 1 0 0 0 1.41 0l8.59-8.59a1 1 0 0 0 0-1.41z" />
      <circle cx="7" cy="7" r="1.5" />
    </>
  ),
  layers: (
    <>
      <path d="m12 2 10 5-10 5L2 7z" />
      <path d="m2 17 10 5 10-5M2 12l10 5 10-5" />
    </>
  ),
  sheet: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M8 13h8M8 17h8M10 9H8" />
    </>
  ),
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
      className={`sc-icon${className ? ` ${className}` : ""}`}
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

/** A tinted round tile with the drawing of the kind of part. */
export function CategoryArt({ category, size = 44, className = "" }) {
  const color = CATEGORY_COLOR[category] || CATEGORY_COLOR.part;
  const tint = CATEGORY_TINT[category] || CATEGORY_TINT.part;
  return (
    <span className={`sc-art${className ? ` ${className}` : ""}`} style={{ width: size, height: size, background: tint }} title={t(CATEGORY_LABEL[category] || category)}>
      <svg width={size * 0.7} height={size * 0.7} viewBox="0 0 48 48" aria-hidden="true">
        <Art category={category} color={color} />
      </svg>
    </span>
  );
}

/** A part's picture, or the drawing of its kind while there is none. */
export function Thumb({ photo, category, size = 44, className = "" }) {
  if (photo) {
    return (
      <span className={`sc-art sc-art--photo${className ? ` ${className}` : ""}`} style={{ width: size, height: size }}>
        <img src={photo} alt="" width={size} height={size} />
      </span>
    );
  }
  return <CategoryArt category={category} size={size} className={className} />;
}

/** The shop's logo, or its initials on a tinted circle. */
export function Avatar({ name = "", logo, size = 36 }) {
  const initials = String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  if (logo) {
    return (
      <span className="sc-avatar sc-avatar--logo" style={{ width: size, height: size }}>
        <img src={logo} alt="" width={size} height={size} />
      </span>
    );
  }
  return (
    <span className="sc-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }} aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

/** One value against a whole, as a thin track. */
export function Meter({ value, max = 100, label, color = BRAND }) {
  const v = Number(value);
  const share = Number.isFinite(v) && max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
  return (
    <span className="sc-meter" title={label}>
      <span className="sc-meter-track">
        <span className="sc-meter-fill" style={{ width: `${share * 100}%`, background: color }} />
      </span>
    </span>
  );
}

/** Columns for a run of days, one colour, a tooltip on the hovered or focused column. */
export function ColumnChart({ days, valueKey = "count", labelOf, tooltipOf, maxLabel, height = 110 }) {
  const [hover, setHover] = useState(null);
  if (!days || !days.length) return <div className="sc-empty">{t("Nothing to show yet.")}</div>;
  const max = Math.max(...days.map((d) => Number(d[valueKey]) || 0), 1);
  return (
    <div className="sc-chart">
      <div className="sc-chart-max">{maxLabel ? maxLabel(max) : max}</div>
      <div className="sc-chart-plot" style={{ height }}>
        {days.map((d, idx) => {
          const v = Number(d[valueKey]) || 0;
          const active = hover === idx;
          return (
            <div
              key={d.day || idx}
              className="sc-chart-col"
              onMouseEnter={() => setHover(idx)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(idx)}
              onBlur={() => setHover(null)}
              tabIndex={0}
            >
              {active ? <div className="sc-chart-tip">{tooltipOf ? tooltipOf(d) : v}</div> : null}
              <div className="sc-chart-bar" style={{ height: `${Math.max(v > 0 ? 4 : 0, (v / max) * 100)}%`, background: active ? "#5e1212" : BRAND }} />
              <div className="sc-chart-x">{labelOf ? labelOf(d) : String(d.day).slice(8)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* An order's steps                                                    */
/* ------------------------------------------------------------------ */

export const ORDER_STATUS_LABEL = {
  new: "New",
  preparing: "Preparing",
  ready: "Ready for pickup",
  collected: "With the technician",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  fitted: "Fitted",
  completed: "Completed",
  cancelled: "Cancelled",
};

const STEP_ICON = { new: "ticket", preparing: "clock", ready: "store", collected: "wrench", out_for_delivery: "truck", delivered: "box", fitted: "check", completed: "shield" };

function stepsOf(order) {
  return order.mode === "delivery"
    ? ["new", "preparing", "ready", "out_for_delivery", "delivered", "completed"]
    : ["new", "preparing", "ready", "collected", "fitted", "completed"];
}

/** The order's road, with the time each step was reached. */
export function StepTracker({ order, timeOf }) {
  const steps = stepsOf(order);
  const cancelled = order.status === "cancelled";
  const reached = {};
  for (const e of order.events || []) if (e.status && !reached[e.status]) reached[e.status] = e.at;
  let at = steps.indexOf(order.status);
  if (cancelled) at = Math.max(...steps.map((s, i) => (reached[s] ? i : -1)));
  return (
    <ol className={`sc-steps${cancelled ? " is-cancelled" : ""}`}>
      {steps.map((key, i) => {
        const state = i < at ? "done" : i === at ? (cancelled ? "stopped" : "now") : "todo";
        return (
          <li key={key} className={`sc-step sc-step--${state}`}>
            <span className="sc-step-dot">
              <Icon name={state === "done" ? "check" : STEP_ICON[key] || "box"} size={14} strokeWidth={2.5} />
            </span>
            <span className="sc-step-label">{t(ORDER_STATUS_LABEL[key])}</span>
            {reached[key] && timeOf ? <span className="sc-step-time">{timeOf(reached[key])}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}
