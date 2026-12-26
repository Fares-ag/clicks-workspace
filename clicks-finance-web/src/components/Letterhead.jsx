import React from "react";

// The company letterhead, as the HR portal prints it (clicks-hr-web, the same
// file). The company's details come with the form; none are written here.

/** "2026-11-16" -> "16/11/2026". */
export function slashDate(day) {
  if (!day) return "";
  const [y, m, d] = String(day).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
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
