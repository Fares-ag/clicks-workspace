import React from "react";
import { Link } from "react-router-dom";
import { curCode } from "../../utils/market";
import "../BusinessManagement/Businesses.css";
import "./Shop.css";

export const CATEGORY_LABEL = { battery: "Batteries", tyre: "Tyres", oil: "Engine oil", part: "Spare parts" };
export const CATEGORY_ONE = { battery: "Battery", tyre: "Tyre", oil: "Engine oil", part: "Spare part" };

export const ORDER_STATUS_LABEL = {
  new: "New",
  preparing: "Preparing",
  ready: "Ready at seller",
  collected: "With technician",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  fitted: "Fitted",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const ORDER_STATUS_TONE = {
  new: "blue",
  preparing: "amber",
  ready: "amber",
  collected: "blue",
  out_for_delivery: "blue",
  delivered: "green",
  fitted: "green",
  completed: "muted",
  cancelled: "red",
};

export const ATTENTION_LABEL = {
  late: "Seller late",
  cannot_supply: "Seller can't supply",
  wrong_part: "Wrong part",
  claim: "Customer claim",
  cancelled_after_pickup: "Cancelled after pickup",
};

export const PRODUCT_STATUS_LABEL = { draft: "Draft", pending: "Waiting for approval", live: "Live", off: "Hidden", rejected: "Refused" };
export const PRODUCT_STATUS_TONE = { draft: "muted", pending: "amber", live: "green", off: "muted", rejected: "red" };

export const SELLER_STATUS_LABEL = { new: "New", active: "Active", paused: "Paused" };
export const STANDING_LABEL = { good: "Good", watch: "Watch", new: "New", paused: "Paused" };

export function money(value, { decimals = 2 } = {}) {
  const n = Number(value);
  if (value == null || value === "" || !Number.isFinite(n)) return "—";
  return `${curCode()} ${n.toFixed(decimals).replace(/\.00$/, "")}`;
}

export function pct(value) {
  if (value == null || value === "") return "—";
  return `${Number(value)}%`;
}

export function when(raw) {
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function day(raw) {
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function ago(raw) {
  if (!raw) return "";
  const ms = Date.now() - new Date(raw).getTime();
  const min = Math.round(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d`;
}

export function errorText(err, fallback = "Something went wrong. Try again.") {
  return err?.data?.message || err?.data?.error || err?.error || fallback;
}

export function Pill({ tone = "muted", children }) {
  return <span className={`shop-pill shop-pill--${tone}`}>{children}</span>;
}

export function StatusPill({ status }) {
  return <Pill tone={ORDER_STATUS_TONE[status] || "muted"}>{ORDER_STATUS_LABEL[status] || status}</Pill>;
}

export function AttentionPill({ kind }) {
  if (!kind) return null;
  return <Pill tone="red">{ATTENTION_LABEL[kind] || kind}</Pill>;
}

export function ModePill({ mode }) {
  return <Pill tone={mode === "fitting" ? "brand" : "muted"}>{mode === "fitting" ? "Deliver and fit" : "Delivery only"}</Pill>;
}

/** The tabs across the top of every Shop page. */
export function ShopTabs({ active, counts = {} }) {
  const tabs = [
    { to: "/shop", key: "overview", label: "Overview" },
    { to: "/shop/attention", key: "attention", label: "Needs attention", count: counts.attention },
    { to: "/shop/orders", key: "orders", label: "Orders" },
    { to: "/shop/sellers", key: "sellers", label: "Sellers" },
    { to: "/shop/products", key: "products", label: "Products", count: counts.products },
    { to: "/shop/cars", key: "cars", label: "Cars" },
    { to: "/shop/settings", key: "settings", label: "Settings" },
  ];
  return (
    <nav className="shop-tabs" aria-label="Shop sections">
      {tabs.map((t) => (
        <Link key={t.key} to={t.to} className={`shop-tab${active === t.key ? " is-active" : ""}`}>
          {t.label}
          {t.count ? <span className="shop-tab-count">{t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function ShopPage({ title, sub, active, actions, counts, children, wide = false }) {
  return (
    <div className={`biz-container shop-page${wide ? " shop-page--wide" : ""}`}>
      <div className="biz-header-row">
        <h1 className="biz-title">
          {title}
          {sub ? <span className="page-sub">{sub}</span> : null}
        </h1>
        {actions ? <div className="biz-header-actions">{actions}</div> : null}
      </div>
      <ShopTabs active={active} counts={counts} />
      <div className="shop-body">{children}</div>
    </div>
  );
}

export function Kpi({ label, value, hint, tone }) {
  return (
    <div className={`shop-kpi${tone ? ` shop-kpi--${tone}` : ""}`}>
      <div className="shop-kpi-value">{value}</div>
      <div className="shop-kpi-label">{label}</div>
      {hint ? <div className="shop-kpi-hint">{hint}</div> : null}
    </div>
  );
}

export function Field({ label, hint, children, full = false }) {
  return (
    <div className={`biz-field${full ? " full" : ""}`}>
      <label>{label}</label>
      {children}
      {hint ? <div className="shop-hint">{hint}</div> : null}
    </div>
  );
}

export function Modal({ title, onClose, children, width = 520 }) {
  return (
    <div className="biz-modal-backdrop" onClick={onClose}>
      <div className="biz-modal shop-modal" style={{ maxWidth: width }} onClick={(e) => e.stopPropagation()}>
        <div className="shop-modal-head">
          <h3 className="biz-section-title">{title}</h3>
          <button type="button" className="shop-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }) {
  return <div className="biz-empty">{children}</div>;
}

export function Loading({ children = "Loading…" }) {
  return <div className="biz-loading">{children}</div>;
}
