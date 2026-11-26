import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetSuperCashChaseQuery,
  useGetSuperLaunchQuery,
  useGetSuperLeagueQuery,
  useGetSuperStaleJobsQuery,
} from "../../store/superInsightsApi";
import { BarRows, Money, colourOf, minutes, num, percent, usd, useOpenCountry } from "./superKit";

/**
 * Head office lists that ask for action: jobs left under way, cash to chase,
 * and what a country still needs before it opens. Each is a card that sits on
 * the page it belongs to (Operations, Financials, Countries).
 */

const STATUS_WORDS = {
  assigned: "Assigned",
  accepted: "Accepted",
  en_route: "On the way",
  arrived: "Arrived",
  in_progress: "In progress",
  on_hold: "On hold",
};
const dateOf = (value) => (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");
const daysWords = (n) => (n === null || n === undefined ? "Never" : n === 0 ? "Today" : `${num(n)} ${n === 1 ? "day" : "days"} ago`);
const SHOWN = 8;

/** Rows with a "Show all" button once there are more than a screenful. */
function useShowAll(rows) {
  const [all, setAll] = useState(false);
  return { shown: all ? rows : rows.slice(0, SHOWN), more: rows.length > SHOWN, all, toggle: () => setAll((v) => !v) };
}

function StaleCountry({ country, open }) {
  const list = useShowAll(country.rows);
  if (!country.jobs) {
    return (
      <div>
        <h3>{country.name}</h3>
        <p className="super-fine">Nothing left under way.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="super-map-list-head">
        <h3>
          {country.name}: {num(country.jobs)} {country.jobs === 1 ? "job" : "jobs"}
        </h3>
        <button type="button" className="super-link" onClick={() => open(country.code, "/jobs")}>
          Open in {country.name}
        </button>
      </div>
      <BarRows rows={country.by_age.map((b) => ({ label: b.label, value: b.jobs }))} colour={colourOf(country.code)} />
      <div className="super-table-wrap">
        <table className="super-table super-table--plain super-table--tight">
          <thead>
            <tr>
              <th scope="col">Job</th>
              <th scope="col">Customer</th>
              <th scope="col">Service</th>
              <th scope="col">Marked as</th>
              <th scope="col">Technician</th>
              <th scope="col">Last touched</th>
            </tr>
          </thead>
          <tbody>
            {list.shown.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.reference}</th>
                <td>{row.customer || "–"}</td>
                <td>{row.service || "–"}</td>
                <td>{STATUS_WORDS[row.status] || row.status}</td>
                <td>{row.technician || "Nobody"}</td>
                <td>
                  {dateOf(row.last_change)} <span className="super-dim">({daysWords(row.days)})</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.more && (
        <button type="button" className="super-link" onClick={list.toggle}>
          {list.all ? "Show fewer" : `Show the oldest ${num(country.listed)}`}
        </button>
      )}
    </div>
  );
}

/** Jobs still marked as under way long after anyone touched them. */
export function StaleJobsCard() {
  const { data, isLoading, isError } = useGetSuperStaleJobsQuery({ hours: 24 });
  const { open, error } = useOpenCountry();
  const countries = data?.countries || [];
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Jobs left under way</h2>
          <p className="super-dim">
            Marked as under way but not touched for over a day. Until they are closed they inflate "jobs under way" and
            the time-to-arrive averages. They are closed in the country's own admin.
          </p>
        </div>
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The list could not be loaded. Try again.</p>}
      {error && <p className="super-error">{error}</p>}
      {data && (
        <div className="super-lists">
          {countries.map((c) => (
            <StaleCountry key={c.code} country={c} open={open} />
          ))}
        </div>
      )}
    </section>
  );
}

function CashCountry({ country, open }) {
  const people = useShowAll(country.technicians);
  const jobs = useShowAll(country.unpaid_jobs);
  if (!country.technicians.length && !country.unpaid_jobs.length) {
    return (
      <div>
        <h3>{country.name}</h3>
        <p className="super-fine">No cash waiting and no unpaid jobs.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="super-map-list-head">
        <h3>{country.name}</h3>
        <button type="button" className="super-link" onClick={() => open(country.code, "/finance")}>
          Open in {country.name}
        </button>
      </div>
      <div className="super-grid-2">
        <div>
          <p className="super-dim">
            {num(country.technicians_holding)} {country.technicians_holding === 1 ? "technician holds" : "technicians hold"} cash.
            The longest wait first.
          </p>
          {country.technicians.length > 0 && (
            <div className="super-table-wrap">
              <table className="super-table super-table--plain super-table--tight">
                <thead>
                  <tr>
                    <th scope="col">Technician</th>
                    <th scope="col">Cash held</th>
                    <th scope="col">Last settled</th>
                  </tr>
                </thead>
                <tbody>
                  {people.shown.map((t) => (
                    <tr key={t.id}>
                      <th scope="row">
                        {t.name}
                        {!t.active && <span className="super-dim"> (no longer active)</span>}
                      </th>
                      <td>
                        <Money value={t.cash} />
                      </td>
                      <td>
                        {t.last_settled ? dateOf(t.last_settled) : "Never"}
                        {t.last_settled && <span className="super-dim"> ({daysWords(t.days_since)})</span>}
                        {t.overdue && <span className="super-pill super-pill--paused">Overdue</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {people.more && (
            <button type="button" className="super-link" onClick={people.toggle}>
              {people.all ? "Show fewer" : `Show all ${num(country.technicians.length)}`}
            </button>
          )}
        </div>
        <div>
          <p className="super-dim">Finished jobs nobody has paid for. The oldest first.</p>
          {country.unpaid_jobs.length > 0 && (
            <div className="super-table-wrap">
              <table className="super-table super-table--plain super-table--tight">
                <thead>
                  <tr>
                    <th scope="col">Job</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Finished</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.shown.map((j) => (
                    <tr key={j.id}>
                      <th scope="row">{j.reference}</th>
                      <td>{j.customer || "–"}</td>
                      <td>
                        <Money value={j.amount} />
                      </td>
                      <td>
                        {dateOf(j.finished)} <span className="super-dim">({daysWords(j.days)})</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {jobs.more && (
            <button type="button" className="super-link" onClick={jobs.toggle}>
              {jobs.all ? "Show fewer" : `Show the oldest ${num(country.unpaid_jobs.length)}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Who holds cash and since when, and the oldest finished jobs not paid. */
export function CashChaseCard() {
  const { data, isLoading, isError } = useGetSuperCashChaseQuery({});
  const { open, error } = useOpenCountry();
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Cash to chase</h2>
          <p className="super-dim">The names and jobs behind the cash and unpaid figures above, as they stand now.</p>
        </div>
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The list could not be loaded. Try again.</p>}
      {error && <p className="super-error">{error}</p>}
      {data && (
        <div className="super-lists">
          {data.countries.map((c) => (
            <CashCountry key={c.code} country={c} open={open} />
          ))}
        </div>
      )}
    </section>
  );
}

/** What one country still needs. Sits at the top of its card on Countries. */
export function LaunchChecklist({ code }) {
  const { data } = useGetSuperLaunchQuery({});
  const { open } = useOpenCountry();
  const [shown, setShown] = useState(null);
  const country = data?.countries?.find((c) => c.code === code);
  if (!country) return null;
  const complete = country.done === country.total;
  // Open by itself while something is missing; a finished one stays folded.
  const expanded = shown ?? !complete;
  return (
    <div className="super-launch">
      <div className="super-launch-head">
        <div>
          <strong>{complete ? "Ready: everything is in place" : `Getting ready: ${country.done} of ${country.total} done`}</strong>
          {!complete && country.next && <span className="super-dim"> Next: {country.next.toLowerCase()}.</span>}
        </div>
        <button type="button" className="super-link" onClick={() => setShown(!expanded)} aria-expanded={expanded}>
          {expanded ? "Hide the list" : "Show the list"}
        </button>
      </div>
      <div className="super-launch-bar" role="img" aria-label={`${country.done} of ${country.total} done`}>
        <span style={{ width: `${(country.done / country.total) * 100}%` }} />
      </div>
      {expanded && (
        <ul className="super-launch-steps">
          {country.steps.map((step) => {
            const [place, path] = step.where.split(":");
            return (
              <li key={step.key} className={step.done ? "is-done" : ""}>
                <span className="super-launch-mark" aria-hidden="true">
                  {step.done ? "✓" : ""}
                </span>
                <span>
                  <strong>{step.label}</strong>
                  {step.optional && <span className="super-dim"> (optional)</span>}
                  <span className="super-dim"> {step.detail}.</span>
                </span>
                {!step.done &&
                  (place === "ops" ? (
                    <button type="button" className="super-link" onClick={() => open(code, path)}>
                      Go there
                    </button>
                  ) : path === "/countries" ? (
                    <span className="super-dim">On this card</span>
                  ) : (
                    <Link className="super-link" to={path}>
                      Go there
                    </Link>
                  ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Every country's technicians in one table, most jobs completed first. */
export function LeagueCard({ period }) {
  const { data, isLoading, isError } = useGetSuperLeagueQuery(period);
  const list = useShowAll(data?.rows || []);
  const several = new Set((data?.rows || []).map((r) => r.country)).size > 1;
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Technician league</h2>
          <p className="super-dim">
            Technicians from every country ranked together by the jobs they completed in the period.
            {data ? ` ${num(data.technicians)} had jobs; together they completed ${num(data.total.completed)}, worth ${usd(data.total.revenue_usd)}.` : ""}
          </p>
        </div>
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The league could not be loaded. Try again.</p>}
      {data && data.rows.length === 0 && <p className="super-dim">No technician had a job in this period.</p>}
      {data && data.rows.length > 0 && (
        <>
          <div className="super-table-wrap">
            <table className="super-table super-table--plain super-table--tight">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Technician</th>
                  {several && <th scope="col">Country</th>}
                  <th scope="col">Completed</th>
                  <th scope="col">Given</th>
                  <th scope="col">Finished of those given</th>
                  <th scope="col">Revenue</th>
                  <th scope="col">Rating</th>
                  <th scope="col">To arrive</th>
                </tr>
              </thead>
              <tbody>
                {list.shown.map((t) => (
                  <tr key={`${t.country}-${t.id}`}>
                    <td>{t.rank}</td>
                    <th scope="row">
                      {t.name}
                      {!t.active && <span className="super-dim"> (no longer active)</span>}
                    </th>
                    {several && (
                      <td>
                        <span className="super-key-dot" style={{ background: colourOf(t.country) }} aria-hidden="true" /> {t.country_name}
                      </td>
                    )}
                    <td>
                      <strong>{num(t.completed)}</strong>
                    </td>
                    <td>{num(t.given)}</td>
                    <td>{percent(t.completion_rate)}</td>
                    <td>
                      <Money value={t.revenue} />
                    </td>
                    <td>{t.rating == null ? "–" : `${t.rating} (${num(t.rated)})`}</td>
                    <td>{minutes(t.minutes_to_arrive)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.more && (
            <button type="button" className="super-link" onClick={list.toggle}>
              {list.all ? "Show fewer" : `Show the top ${num(data.rows.length)}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
