import React from "react";

/** Small pieces shared by the package list and the package editor. */

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

export function PlusIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CloseIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function CheckIcon({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke} strokeWidth={3}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function TrashIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
    </svg>
  );
}

export function InfoIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}

/** An on/off switch. A real checkbox underneath, so keyboard and screen readers work. */
export function Switch({ checked, onChange, disabled = false, label }) {
  return (
    <span className="pk-switch">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="pk-switch-track" />
    </span>
  );
}

/** Dialog frame: dimmed page, header with a close button, scrolling body, footer. */
export function Dialog({ title, sub, small = false, onClose, busy = false, children, foot, errors }) {
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  return (
    <div className="pk-backdrop" role="presentation">
      <div
        className={`pk-dialog${small ? " pk-dialog--small" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="pk-dialog-head">
          <div>
            <h2 className="pk-dialog-title">{title}</h2>
            {sub && <p className="pk-dialog-sub">{sub}</p>}
          </div>
          <button type="button" className="pk-close" onClick={onClose} disabled={busy} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        <div className="pk-dialog-body">{children}</div>
        {errors}
        <div className="pk-dialog-foot">{foot}</div>
      </div>
    </div>
  );
}
