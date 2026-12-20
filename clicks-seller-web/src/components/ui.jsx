// The small building blocks every page uses.
import React, { useEffect, useRef } from "react";
import { t } from "../i18n.js";
import { errorText } from "../api.js";
import { Icon, ORDER_STATUS_LABEL } from "./visuals.jsx";

export function Page({ title, sub, actions, children, wide = false }) {
  return (
    <div className={`sc-page${wide ? " sc-page--wide" : ""}`}>
      <div className="sc-page-head">
        <div>
          <h1 className="sc-page-title">{title}</h1>
          {sub ? <p className="sc-page-sub">{sub}</p> : null}
        </div>
        {actions ? <div className="sc-page-actions">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, icon, action, children, className = "", flush = false }) {
  return (
    <section className={`sc-card${flush ? " sc-card--flush" : ""}${className ? ` ${className}` : ""}`}>
      {title ? (
        <div className="sc-card-head">
          <h2>
            {icon ? <Icon name={icon} size={18} /> : null}
            {title}
          </h2>
          {action || null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Pill({ tone = "muted", children, icon }) {
  return (
    <span className={`sc-pill sc-pill--${tone}`}>
      {icon ? <Icon name={icon} size={13} strokeWidth={2.4} /> : null}
      {children}
    </span>
  );
}

const STATUS_TONE = {
  new: "red",
  preparing: "amber",
  ready: "blue",
  collected: "teal",
  out_for_delivery: "teal",
  delivered: "green",
  fitted: "green",
  completed: "muted",
  cancelled: "muted",
};

export function StatusPill({ status }) {
  return <Pill tone={STATUS_TONE[status] || "muted"}>{t(ORDER_STATUS_LABEL[status] || status)}</Pill>;
}

/** Who takes the part to the customer. */
export function ModePill({ mode }) {
  return mode === "delivery" ? (
    <Pill tone="outline" icon="truck">
      {t("Your courier")}
    </Pill>
  ) : (
    <Pill tone="outline" icon="wrench">
      {t("Sanad technician collects")}
    </Pill>
  );
}

export const PRODUCT_STATUS = {
  draft: { label: "Draft", tone: "muted" },
  pending: { label: "Waiting for Sanad", tone: "amber" },
  live: { label: "On the shop", tone: "green" },
  off: { label: "Switched off", tone: "muted" },
  rejected: { label: "Refused", tone: "red" },
};

export function ProductStatusPill({ status }) {
  const s = PRODUCT_STATUS[status] || { label: status, tone: "muted" };
  return <Pill tone={s.tone}>{t(s.label)}</Pill>;
}

export function Button({ kind = "secondary", icon, children, busy = false, className = "", ...rest }) {
  return (
    <button type="button" className={`sc-btn sc-btn--${kind}${className ? ` ${className}` : ""}`} disabled={busy || rest.disabled} {...rest}>
      {icon ? <Icon name={icon} size={17} /> : null}
      <span>{busy ? t("One moment…") : children}</span>
    </button>
  );
}

export function Loading() {
  return (
    <div className="sc-loading" role="status">
      <span className="sc-spinner" aria-hidden="true" />
      {t("Loading…")}
    </div>
  );
}

export function Empty({ icon = "box", children }) {
  return (
    <div className="sc-empty">
      <Icon name={icon} size={26} />
      <div>{children}</div>
    </div>
  );
}

export function ErrorBox({ error, children }) {
  if (!error && !children) return null;
  return (
    <div className="sc-notice sc-notice--red" role="alert">
      <Icon name="alert" size={18} />
      <span>{children || errorText(error)}</span>
    </div>
  );
}

export function Notice({ tone = "blue", icon = "alert", children }) {
  return (
    <div className={`sc-notice sc-notice--${tone}`}>
      <Icon name={icon} size={18} />
      <span>{children}</span>
    </div>
  );
}

export function Field({ label, hint, children, wide = false }) {
  return (
    <label className={`sc-field${wide ? " sc-field--wide" : ""}`}>
      <span className="sc-field-label">{label}</span>
      {children}
      {hint ? <span className="sc-field-hint">{hint}</span> : null}
    </label>
  );
}

/** A dialog over the page: closes on Escape or the backdrop. */
export function Dialog({ title, onClose, children, footer }) {
  const box = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    box.current?.querySelector("input, textarea, button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="sc-dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog" role="dialog" aria-modal="true" aria-label={title} ref={box}>
        <div className="sc-dialog-head">
          <h2>{title}</h2>
          <button type="button" className="sc-icon-btn" aria-label={t("Close")} onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="sc-dialog-body">{children}</div>
        {footer ? <div className="sc-dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/** A big figure with a label and an icon. */
export function Stat({ icon, label, value, hint, tone }) {
  return (
    <div className={`sc-stat${tone ? ` sc-stat--${tone}` : ""}`}>
      <span className="sc-stat-icon">
        <Icon name={icon} size={20} />
      </span>
      <div className="sc-stat-body">
        <div className="sc-stat-value">{value}</div>
        <div className="sc-stat-label">{label}</div>
        {hint ? <div className="sc-stat-hint">{hint}</div> : null}
      </div>
    </div>
  );
}

/** Keeps a phone number left to right inside Arabic text, and makes it a call link. */
export function Phone({ number }) {
  if (!number) return null;
  return (
    <a className="sc-phone" href={`tel:${String(number).replace(/\s+/g, "")}`} dir="ltr">
      {number}
    </a>
  );
}
