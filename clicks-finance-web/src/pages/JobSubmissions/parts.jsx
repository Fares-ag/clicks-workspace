import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { financeHeaders } from "../../store/apiSlice";
import { useGetPapersCountsQuery } from "../../store/papersApi";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

const stroke = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};
export const Tick = () => (
  <svg {...stroke} width="16" height="16"><path d="M20 6 9 17l-5-5" /></svg>
);
export const Cross = () => (
  <svg {...stroke} width="16" height="16"><path d="M18 6 6 18M6 6l12 12" /></svg>
);
export const Clock = () => (
  <svg {...stroke}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);
export const Warning = () => (
  <svg {...stroke}><path d="M12 3 2 20h20L12 3zM12 10v4M12 17h.01" /></svg>
);
export const Camera = () => (
  <svg {...stroke}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
);
export const Building = () => (
  <svg {...stroke} width="22" height="22"><path d="M3 21V9l9-5 9 5v12M7 21v-8h10v8M7 17h10" /></svg>
);

export function Pill({ tone = "grey", children }) {
  return <span className={`jp-pill jp-pill--${tone}`}>{children}</span>;
}
/** A finished thing: a green tick and words, not a coloured box. */
export function Ok({ children }) {
  return (
    <span className="jp-ok">
      <Tick />
      {children}
    </span>
  );
}

export function Banner({ tone = "amber", icon = <Clock />, children, action = null }) {
  return (
    <div className={`jp-banner jp-banner--${tone}`} role="status">
      {icon}
      <div>{children}</div>
      {action}
    </div>
  );
}

export function PageHead({ title, sub, children, back = null }) {
  return (
    <div className="money-header">
      <div>
        {back}
        <h1 className="money-title">{title}</h1>
        {sub ? <p className="money-subtitle">{sub}</p> : null}
      </div>
      {children ? <div className="money-header-actions jp-head-actions">{children}</div> : null}
    </div>
  );
}

/** Jobs, Van receipts, Skipped job cards, Salary advances. */
export function PapersTabs() {
  const { data: counts } = useGetPapersCountsQuery();
  const tabs = [
    counts?.enabled !== false ? ["/job-submissions", "Jobs", counts?.jobs, true] : null,
    counts?.enabled !== false ? ["/job-submissions/van-receipts", "Van receipts", counts?.van_receipts] : null,
    counts?.enabled !== false ? ["/job-submissions/skipped", "Skipped job cards", counts?.skipped] : null,
    counts?.salary_advance !== false ? ["/job-submissions/salary-advances", "Salary advances", counts?.salary_advances] : null,
  ].filter(Boolean);
  // On a phone the tabs run past the edge: bring the open one into view.
  const nav = useRef(null);
  const { pathname } = useLocation();
  useEffect(() => {
    const active = nav.current?.querySelector(".active");
    if (active) nav.current.scrollLeft = active.offsetLeft - nav.current.offsetLeft - 16;
  }, [pathname, tabs.length]);
  return (
    <nav className="jp-tabs" aria-label="Job submissions" ref={nav}>
      {tabs.map(([to, label, count, end]) => (
        <NavLink key={to} to={to} end={Boolean(end)} className={({ isActive }) => `jp-tab${isActive ? " active" : ""}`}>
          {label}
          {count > 0 ? <span className="jp-tab-count">{count}</span> : null}
        </NavLink>
      ))}
    </nav>
  );
}

export function Tiles({ items }) {
  return (
    <div className={`jp-tiles jp-tiles--${items.length}`}>
      {items.map(({ label, value, tone = "", onClick, active }) => {
        const Tag = onClick ? "button" : "div";
        return (
          <Tag
            key={label}
            {...(onClick ? { type: "button", onClick, "aria-pressed": Boolean(active) } : {})}
            className={`jp-tile${tone ? ` jp-tile--${tone}` : ""}${active ? " active" : ""}`}
          >
            <span>{label}</span>
            <strong>{value}</strong>
          </Tag>
        );
      })}
    </div>
  );
}

export function Field({ label, children, hint = null, className = "" }) {
  return (
    <label className={`jp-field${className ? ` ${className}` : ""}`}>
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

/** Big choices, one of them picked: a radio with a title and a line. */
export function Choices({ name, value, onChange, options, row = false }) {
  return (
    <div className={`jp-choices${row ? " jp-choices--row" : ""}`} role="radiogroup">
      {options.map(({ value: key, label, hint }) => (
        <label key={key} className={`jp-choice${value === key ? " selected" : ""}`}>
          <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />
          <span>
            <strong>{label}</strong>
            {hint ? <small>{hint}</small> : null}
          </span>
        </label>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, label, hint, disabled = false, boxed = false }) {
  return (
    <label className={`jp-check${boxed ? " jp-check--boxed" : ""}${checked ? " checked" : ""}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <strong>{label}</strong>
        {hint ? <small>{hint}</small> : null}
      </span>
    </label>
  );
}

export function Dialog({ title, sub, busy = false, onClose, onSubmit, submitLabel, submitDisabled = false, error = "", children }) {
  const box = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  return (
    <div className="settlement-modal-backdrop" onClick={() => !busy && onClose()}>
      <form
        ref={box}
        tabIndex={-1}
        className="settlement-modal mr-modal jp-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !submitDisabled) onSubmit();
        }}
      >
        <h2 className="settlement-modal-title">{title}</h2>
        {sub ? <p className="mr-modal-sub">{sub}</p> : null}
        <div className="jp-dialog-body">{children}</div>
        {error ? <p className="settlement-form-error" role="alert">{error}</p> : null}
        <div className="settlement-modal-actions">
          <button type="button" className="settlement-secondary-btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary-btn jp-btn" disabled={busy || submitDisabled}>
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

/** What the technician will read in the app, before it is sent. */
export function TheySee({ children }) {
  return (
    <div className="jp-they-see">
      <span>What the technician sees</span>
      <strong>{children}</strong>
    </div>
  );
}

// Photos are fetched with the sign-in, so an <img> cannot point at them.
// Kept while the page is open: moving between papers does not load twice.
const urls = new Map();
export function usePhoto(id) {
  const auth = useSelector((state) => state.auth);
  const [state, setState] = useState({ url: urls.get(id) || "", failed: false });
  useEffect(() => {
    if (!id) return undefined;
    if (urls.has(id)) {
      setState({ url: urls.get(id), failed: false });
      return undefined;
    }
    let gone = false;
    setState({ url: "", failed: false });
    fetch(`${API_BASE_URL}/finance/papers/photos/${id}`, { headers: financeHeaders({ auth }) })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        // Only a few dozen are kept; the oldest is let go.
        if (urls.size >= 40) {
          const [oldest] = urls.keys();
          URL.revokeObjectURL(urls.get(oldest));
          urls.delete(oldest);
        }
        urls.set(id, url);
        if (!gone) setState({ url, failed: false });
      })
      .catch(() => {
        if (!gone) setState({ url: "", failed: true });
      });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return state;
}

export function Thumb({ id }) {
  const { url } = usePhoto(id);
  return <span className="jp-thumb">{url ? <img src={url} alt="" /> : null}</span>;
}

/** The big photo, with "Open full size" for reading small handwriting. */
export function Photo({ id, label, empty = "No photo" }) {
  const { url, failed } = usePhoto(id);
  return (
    <div className="jp-photo">
      {url ? (
        <>
          <img src={url} alt={label} />
          <a className="jp-photo-open" href={url} target="_blank" rel="noreferrer">
            Open full size
          </a>
        </>
      ) : (
        <p>{!id ? empty : failed ? "Could not load the photo. Reload the page." : "Loading the photo…"}</p>
      )}
    </div>
  );
}

/** Loading, an error, or the page. */
export function Loaded({ query, children }) {
  if (query.data) return children(query.data);
  if (query.isLoading || query.isFetching) return <p className="jp-state">Loading…</p>;
  return (
    <p className="jp-state money-error" role="alert">
      {query.error?.data?.message || "Could not load this page. Try again."}{" "}
      <button type="button" className="mr-link-btn" onClick={() => query.refetch()}>
        Try again
      </button>
    </p>
  );
}

export function Pager({ page, total, limit, onPage }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages < 2) return null;
  return (
    <div className="mr-pager">
      <button type="button" className="settlement-secondary-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ← Previous
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button type="button" className="settlement-secondary-btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next →
      </button>
    </div>
  );
}

export function Notice({ notice, onClose }) {
  if (!notice) return null;
  return (
    <div className={`mr-notice ${notice.error ? "error" : "ok"}`} role="status">
      <span>{notice.text}</span>
      <button type="button" className="mr-notice-close" aria-label="Dismiss" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
