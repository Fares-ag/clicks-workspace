import React from "react";

export function money(value, { decimals = 0, currency = "QAR" } = {}) {
  const n = Number(value) || 0;
  const text = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${n < 0 ? "−" : ""}${currency ? `${currency} ` : ""}${text}`;
}

export function num(value) {
  return (Number(value) || 0).toLocaleString("en-US");
}

/** Soft one-line status badge: green, amber, red, blue, grey or brand. */
export function Pill({ tone = "grey", children }) {
  return <span className={`hr-pill hr-pill--${tone}`}>{children}</span>;
}

const AVATAR_TONES = ["#f2f4f7", "#eef4ff", "#fdf1f1", "#ecfdf3", "#fffaeb", "#f4f3ff"];
const AVATAR_INK = ["#344054", "#3538cd", "#981f1f", "#027a48", "#b54708", "#5925dc"];

export function Avatar({ name = "", size = 36 }) {
  const text = String(name || "").trim();
  const initials =
    text
      .split(/\s+/)
      .filter((w) => /[A-Za-z]/.test(w[0] || ""))
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("") || text.slice(0, 1);
  const i = [...text].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % AVATAR_TONES.length;
  return (
    <span
      className="hr-avatar"
      style={{ width: size, height: size, fontSize: size * 0.36, background: AVATAR_TONES[i], color: AVATAR_INK[i] }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function Person({ name, sub, size }) {
  return (
    <span className="hr-person">
      <Avatar name={name} size={size} />
      <span className="hr-person-text">
        <span className="hr-strong">{name}</span>
        {sub ? <span className="hr-sub">{sub}</span> : null}
      </span>
    </span>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="hr-header">
      <div>
        <h1 className="hr-title">{title}</h1>
        {subtitle ? <p className="hr-subtitle">{subtitle}</p> : null}
      </div>
      {children ? <div className="hr-actions">{children}</div> : null}
    </div>
  );
}

/** A figure with a coloured edge, as the finance portal's summary cards. */
export function SummaryCard({ label, value, lines = [], tone = "grey", active = false }) {
  return (
    <div className={`hr-sum hr-sum--${tone}${active ? " active" : ""}`}>
      <span className="hr-sum-label">{label}</span>
      <strong className="hr-sum-value">{value}</strong>
      {lines.map((line) => (
        <span key={line} className="hr-sum-line">
          {line}
        </span>
      ))}
    </div>
  );
}

export function Panel({ title, count, action, children, className = "", pad = true }) {
  return (
    <section className={`hr-panel${pad ? "" : " hr-panel--flush"} ${className}`}>
      {title ? (
        <div className="hr-panel-head">
          <h2 className="hr-panel-title">
            {title}
            {count !== undefined ? <span className="hr-panel-count">{count}</span> : null}
          </h2>
          {action || null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Tabs({ tabs, active }) {
  return (
    <div className="hr-tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={tab.key === active}
          className={`hr-tab${tab.key === active ? " active" : ""}`}
          onClick={tab.onClick}
        >
          {tab.label}
          {tab.count !== undefined ? (
            <span className={`hr-tab-count${tab.hot ? " hot" : ""}`}>{tab.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, value, sub }) {
  return (
    <div className="hr-field">
      <dt>{label}</dt>
      <dd>
        {value}
        {sub ? <span className="hr-sub">{sub}</span> : null}
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------- dates --

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-12-25" -> "25 Dec 2026". */
export function fmtDay(day, { year = true } = {}) {
  if (!day) return "";
  const [y, m, d] = String(day).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ""}`;
}

/** "2026-12" -> "December 2026". */
export function fmtMonth(month) {
  if (!month) return "";
  const [y, m] = String(month).split("-").map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** An instant, in the country's own clock: "12 Dec, 14:02". */
export function fmtTime(iso, timezone = "Asia/Qatar") {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

export function minutesText(minutes) {
  if (minutes === null || minutes === undefined) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} m` : `${m} m`;
}

export const cap = (text) => (text ? text[0].toUpperCase() + text.slice(1).replace(/_/g, " ") : "");

// ---------------------------------------------------------------- loading --

/** Loads something when the page opens and again when `deps` change. */
export function useLoad(loader, deps = []) {
  const [state, setState] = React.useState({ data: null, error: null, loading: true });
  // Only the newest request counts: a slow earlier answer never overwrites it.
  const latest = React.useRef(0);
  const run = React.useCallback(async () => {
    const mine = (latest.current += 1);
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loader();
      if (mine === latest.current) setState({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (mine === latest.current) setState((s) => ({ ...s, error, loading: false }));
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  React.useEffect(() => {
    run();
  }, [run]);
  return { ...state, reload: run, setData: (data) => setState({ data, error: null, loading: false }) };
}

/** Runs a save and keeps its "saving" and error states. */
export function useAction() {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const run = async (fn) => {
    if (busy) return undefined;
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (err) {
      setError(err?.message || "Something went wrong. Try again.");
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** What a page shows while it loads, when loading failed, or its content. */
export function Loaded({ state, children }) {
  if (state.error && !state.data) {
    return (
      <Notice tone="red">
        {String(state.error.message || "").replace(/[.\s]+$/, "")}.{" "}
        {state.error.status === 403 ? null : (
          <button type="button" className="hr-link" onClick={state.reload}>
            Try again
          </button>
        )}
      </Notice>
    );
  }
  if (!state.data) return <div className="hr-loading" role="status">Loading…</div>;
  return children(state.data);
}

export function Notice({ tone = "grey", children }) {
  return (
    <div className={`hr-notice hr-notice--${tone}`} role={tone === "red" ? "alert" : undefined}>
      {children}
    </div>
  );
}

export function Empty({ children }) {
  return <div className="hr-empty">{children}</div>;
}

// ------------------------------------------------------------------ forms --

/** A dialog. Escape and the backdrop close it; the first field takes focus. */
export function Modal({ title, onClose, children, footer, wide = false }) {
  const ref = React.useRef(null);
  const close = React.useRef(onClose);
  close.current = onClose;
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") close.current();
    };
    document.addEventListener("keydown", onKey);
    const first = ref.current?.querySelector("input, select, textarea, button.primary-btn");
    first?.focus();
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="hr-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`hr-modal${wide ? " hr-modal--wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="hr-modal-head">
          <h2>{title}</h2>
          <button type="button" className="hr-modal-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="hr-modal-body">{children}</div>
        {footer ? <div className="hr-modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/** A dialog with a form: Cancel and a save button, the save's error above them. */
export function FormModal({ title, onClose, onSubmit, submitLabel = "Save", children, wide, danger = false }) {
  const action = useAction();
  return (
    <Modal title={title} onClose={onClose} wide={wide}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          action.run(onSubmit);
        }}
      >
        <div className="hr-form">{children}</div>
        {action.error ? <Notice tone="red">{action.error}</Notice> : null}
        <div className="hr-modal-foot hr-modal-foot--form">
          <button type="button" className="settlement-secondary-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={`primary-btn${danger ? " hr-btn-danger" : ""}`} disabled={action.busy}>
            {action.busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

let fieldSeq = 0;
function useFieldId() {
  const ref = React.useRef(null);
  if (!ref.current) ref.current = `hr-f-${(fieldSeq += 1)}`;
  return ref.current;
}

export function Input({ label, hint, value, onChange, type = "text", span, ...rest }) {
  const id = useFieldId();
  return (
    <div className="hr-input" style={span ? { gridColumn: `span ${span}` } : undefined}>
      <label htmlFor={id}>{label}</label>
      {type === "textarea" ? (
        <textarea id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} rows={3} {...rest} />
      ) : (
        <input id={id} type={type} value={value ?? ""} onChange={(e) => onChange(e.target.value)} {...rest} />
      )}
      {hint ? <span className="hr-hint">{hint}</span> : null}
    </div>
  );
}

export function Select({ label, hint, value, onChange, options, span, ...rest }) {
  const id = useFieldId();
  return (
    <div className="hr-input" style={span ? { gridColumn: `span ${span}` } : undefined}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint ? <span className="hr-hint">{hint}</span> : null}
    </div>
  );
}

export function FileInput({ label, hint, onChange, span, accept = "image/jpeg,image/png,image/webp,application/pdf" }) {
  const id = useFieldId();
  return (
    <div className="hr-input" style={span ? { gridColumn: `span ${span}` } : undefined}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="file" accept={accept} onChange={(e) => onChange(e.target.files?.[0] || null)} />
      {hint ? <span className="hr-hint">{hint}</span> : null}
    </div>
  );
}

/** Asks before something that cannot be undone. */
export function Confirm({ title, children, confirmLabel, onConfirm, onClose, danger = false }) {
  return (
    <FormModal title={title} onClose={onClose} onSubmit={onConfirm} submitLabel={confirmLabel} danger={danger}>
      <p className="hr-confirm-text" style={{ gridColumn: "1 / -1" }}>
        {children}
      </p>
    </FormModal>
  );
}
