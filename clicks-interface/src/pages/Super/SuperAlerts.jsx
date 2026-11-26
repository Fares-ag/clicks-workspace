import React from "react";
import { useGetSuperAlertsQuery } from "../../store/superInsightsApi";
import { num, useOpenCountry } from "./superKit";

/**
 * What needs someone's attention in any country, most urgent first. Worked
 * out from the live data each time; nothing here is stored or dismissed.
 */
const LEVEL = {
  urgent: { label: "Urgent", mark: "!" },
  warning: { label: "Look at this", mark: "▲" },
  note: { label: "For information", mark: "i" },
};

import { DigestCard } from "./SuperExtras";

function SuperAlerts() {
  const { data, isLoading, isError, isFetching, refetch } = useGetSuperAlertsQuery(undefined, {
    pollingInterval: 30000,
  });
  const { open, error: openError } = useOpenCountry();
  const alerts = data?.alerts || [];

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Alerts</h1>
          <p className="super-dim">What needs attention in any country, most urgent first. Checked every 30 seconds.</p>
        </div>
        <button type="button" className="super-button super-button--quiet" onClick={refetch} disabled={isFetching}>
          {isFetching ? "Checking…" : "Check now"}
        </button>
      </div>
      {isError && <p className="super-error">The alerts could not be loaded. Try again.</p>}
      {openError && <p className="super-error">{openError}</p>}
      {isLoading && <p className="super-dim">Loading…</p>}

      {data && (
        <div className="super-tiles">
          {["urgent", "warning", "note"].map((level) => (
            <div key={level} className={`super-tile super-tile--${level}`}>
              <div className="super-tile-label">{LEVEL[level].label}</div>
              <div className="super-tile-value">{num(data.counts[level])}</div>
            </div>
          ))}
        </div>
      )}

      {data && alerts.length === 0 && (
        <section className="super-card">
          <p>Nothing needs attention right now.</p>
        </section>
      )}

      {alerts.length > 0 && (
        <section className="super-card">
          <ul className="super-alerts">
            {alerts.map((a, i) => (
              <li key={`${a.country}-${a.kind}-${i}`} className={`super-alert super-alert--${a.severity}`}>
                <span className="super-alert-mark" aria-hidden="true">
                  {LEVEL[a.severity].mark}
                </span>
                <div className="super-alert-body">
                  <div className="super-alert-title">
                    <span className="super-alert-level">{LEVEL[a.severity].label}</span>
                    <strong>
                      {a.country_name}: {a.title}
                    </strong>
                  </div>
                  <div className="super-dim">{a.detail}</div>
                </div>
                {a.open && (
                  <button type="button" className="super-link" onClick={() => open(a.country, a.open)}>
                    Open in {a.country_name}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <DigestCard />
    </div>
  );
}

export default SuperAlerts;
