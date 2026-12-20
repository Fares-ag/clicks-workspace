import { count } from "../format.js";
import { useEffect } from "react";
import { pillOf } from "../format.js";

export function Pill({ kind, children }) {
  return <span className={`pill p-${kind}`}>{children}</span>;
}

export function StatusPill({ c }) {
  return <Pill kind={pillOf(c.status)}>{c.status_text}</Pill>;
}

export function Tile({ label, value, note }) {
  return (
    <div className="card tile">
      <div className="l">{label}</div>
      <div className="v">{typeof value === "number" ? count(value) : value}</div>
      <div className="n">{note}</div>
    </div>
  );
}

export function Field({ label, children, style }) {
  return (
    <div className="field" style={style}>
      <label>{label}</label>
      {children}
    </div>
  );
}

export function Note({ kind = "err", children }) {
  if (!children) return null;
  return (
    <div className={`note ${kind}`} role={kind === "err" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {children}
    </div>
  );
}

export function Loading() {
  return <div className="spin">Loading…</div>;
}

export function Dialog({ title, wide, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dh">
          <h2>{title}</h2>
          <button type="button" className="x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="db">{children}</div>
        <div className="df">{footer}</div>
      </div>
    </div>
  );
}

export function Pager({ page, pages, total, onPage, noun = "rows" }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <span className="mut">
        Page {page} of {pages} · {total} {noun}
      </span>
      <div className="row">
        <button type="button" className="btn g sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Earlier
        </button>
        <button type="button" className="btn g sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Later
        </button>
      </div>
    </div>
  );
}

/** How much of a limit is used: "1 of 4" with a bar; "1" when there is no limit. */
export function Used({ used, limit, width = 70 }) {
  if (limit == null) return <span>{used}</span>;
  const part = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
      <div className="bar" style={{ width }}>
        <i style={{ width: `${Math.max(3, part)}%` }} />
      </div>
      <span style={{ whiteSpace: "nowrap" }}>
        {used} of {limit}
      </span>
    </div>
  );
}
