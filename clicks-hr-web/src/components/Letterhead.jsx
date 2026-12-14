import React from "react";
import { useNavigate } from "react-router-dom";

// The company letterhead (styles/letter.css). Every document HR prints goes
// on a <Sheet>: the logo and legal details on top, the hazard tape and one
// footer line at the bottom. The company's details come from HR Settings;
// none are written in the code.

const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-12-11" -> "December 11, 2026", as on the template. */
export function longDate(day) {
  if (!day) return "";
  const [y, m, d] = String(day).slice(0, 10).split("-").map(Number);
  return `${MONTHS_LONG[m - 1]} ${d}, ${y}`;
}

/** "2026-11-16" -> "16/11/2026". */
export function slashDate(day) {
  if (!day) return "";
  const [y, m, d] = String(day).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** "2026-11" -> "November 2026". */
export function longMonth(month) {
  if (!month) return "";
  const [y, m] = String(month).split("-").map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

export function amount(value, currency, { decimals = 0 } = {}) {
  const n = Number(value) || 0;
  const places = decimals || (Number.isInteger(n) ? 0 : 2);
  const text = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
  return `${n < 0 ? "-" : ""}${currency ? `${currency} ` : ""}${text}`;
}

export function Sheet({ company, children, className = "" }) {
  const footer = [company.website, company.email].filter(Boolean);
  return (
    <article className={`doc-sheet${className ? ` ${className}` : ""}`}>
      <header className="doc-head">
        <img className="doc-logo" src="/letterhead/logo.png" alt="" />
        <div className="doc-company">
          <div className="doc-company-name">{company.legal_name}</div>
          {company.registration_no ? <div>Commercial Registration No: {company.registration_no}</div> : null}
          {(company.address_lines || []).map((line) => (
            <div key={line}>{line}</div>
          ))}
          {company.email ? <div>{company.email}</div> : null}
        </div>
      </header>
      <hr className="doc-rule" />
      <div className="doc-body">{children}</div>
      <footer className="doc-foot">
        <img className="doc-tape" src="/letterhead/hazard-tape.png" alt="" />
        <div className="doc-foot-text">
          <strong>{company.footer_name || company.legal_name}</strong>
          {footer.map((part) => (
            <React.Fragment key={part}>
              <span className="doc-dot">·</span>
              {part}
            </React.Fragment>
          ))}
        </div>
      </footer>
    </article>
  );
}

/** "To Whom It May Concern" on the left, the date (and reference) on the right. */
export function Addressee({ to = "To Whom It May Concern", date, refNo }) {
  return (
    <div className="doc-to">
      <span className="doc-to-whom">{to}</span>
      <span className="doc-date">
        <strong>Date:</strong> {longDate(date)}
        {refNo ? <span className="doc-ref">Ref: {refNo}</span> : null}
      </span>
    </div>
  );
}

export function Signature({ company, forLine = true }) {
  return (
    <>
      {forLine ? (
        <p className="doc-for">
          For <strong>{company.legal_name}</strong>
        </p>
      ) : null}
      <div className="doc-sign">
        <div className="doc-sign-line" />
        <div className="doc-sign-name">{company.signatory_name}</div>
        <div className="doc-sign-title">{company.signatory_title}</div>
      </div>
    </>
  );
}

/** The screen around a sheet: back, print, and the sheet on a grey desk. */
export function DocPage({ back, note, children }) {
  const navigate = useNavigate();
  return (
    <div className="doc-page">
      <div className="doc-toolbar">
        <button type="button" className="settlement-secondary-btn" onClick={() => (back ? navigate(back) : navigate(-1))}>
          Back
        </button>
        <span className="doc-toolbar-note">{note}</span>
        <button type="button" className="primary-btn" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </div>
      {children}
    </div>
  );
}
