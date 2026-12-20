// A dialog over the page: closes on Escape, on the backdrop, or on its button.
import React, { useEffect, useRef } from "react";
import { t } from "../i18n.js";
import { Close } from "./Icons.jsx";

export default function Modal({ open, onClose, title, children, wide = false }) {
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    const key = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    document.body.classList.add("sp-noscroll");
    // The first field when there is one, else the dialog itself, so the
    // reader starts at the top and no close button sits highlighted.
    setTimeout(() => (box.current?.querySelector("select, input, textarea") || box.current)?.focus(), 30);
    return () => {
      document.removeEventListener("keydown", key);
      document.body.classList.remove("sp-noscroll");
      before?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sp-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sp-modal__box${wide ? " sp-modal__box--wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1}>
        <div className="sp-modal__head">
          <h2>{title}</h2>
          <button type="button" className="sp-iconbtn" aria-label={t("Close")} onClick={onClose}>
            <Close size={22} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
