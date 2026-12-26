import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetSuperCashChaseQuery,
  useGetSuperLaunchQuery,
  useGetSuperLeagueQuery,
  useGetSuperSensitiveQuery,
  useGetSuperShiftCoverQuery,
  useGetSuperStaleJobsQuery,
} from "../../store/superInsightsApi";
import { CloseStaleJobs } from "./SuperWatch";
import { BarRows, HEAT_RAMP, Money, colourOf, minutes, num, percent, usd, useOpenCountry } from "./superKit";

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
      <CloseStaleJobs code={country.code} name={country.name} />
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
  const unrecorded = country.payment_not_recorded || { jobs: 0 };
  // Finance has never closed a settlement here, so the balances only grow.
  const noSettlements = country.settlements_recorded === 0 && country.technicians.length > 0;
  if (!country.technicians.length && !country.unpaid_jobs.length && !unrecorded.jobs) {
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
            Late first, then the longest wait. Someone who has never settled is late two weeks after their oldest cash job.
          </p>
          {noSettlements && (
            <p className="super-dim">
              No settlement has been closed in the finance portal here, so each amount is every cash payment since the
              first one, not cash in hand today.
            </p>
          )}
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
                        {!t.last_settled && t.holding_since && (
                          <span className="super-dim"> (cash since {dateOf(t.holding_since)})</span>
                        )}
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
          <p className="super-dim">
            Finished jobs not paid, with a payment method recorded. The oldest first. Pay Later jobs are settled by the
            provider and are not listed.
          </p>
          {unrecorded.jobs > 0 && (
            <p className="super-dim">
              Also {num(unrecorded.jobs)} finished {unrecorded.jobs === 1 ? "job" : "jobs"} (<Money value={unrecorded.amount} />)
              with no payment recorded: the system cannot tell if they were paid. Finance checks them.
            </p>
          )}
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

// ---------------------------------------------------------------------------
// Shift cover
// ---------------------------------------------------------------------------

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hourWords = (h) => `${String(h).padStart(2, "0")}:00`;

function CoverGrid({ country, measure }) {
  const [hover, setHover] = useState(null);
  const grid = measure === "arrive" ? country.arrive_minutes : country.minutes;
  const what = measure === "arrive" ? "to arrive" : "to assign";
  const top = Math.max(1, ...grid.flat().filter((v) => v !== null));
  // One hue, light to dark: the longer the wait, the darker.
  const shade = (value) => HEAT_RAMP[Math.min(HEAT_RAMP.length - 1, 1 + Math.floor((value / top) * (HEAT_RAMP.length - 2) + 0.0001))];
  const say = (d, h) => {
    const jobs = country.jobs[d][h];
    const wait = grid[d][h];
    if (!jobs) return `${WEEKDAY_NAMES[d]} ${hourWords(h)}: no jobs`;
    return `${WEEKDAY_NAMES[d]} ${hourWords(h)}: ${num(jobs)} ${jobs === 1 ? "job" : "jobs"}, ${wait === null ? "none timed" : `${minutes(wait)} ${what}`}, ${num(country.technicians[d][h])} ${country.technicians[d][h] === 1 ? "technician" : "technicians"} used`;
  };
  return (
    <div className="super-busy">
      <div className="super-busy-grid" onMouseLeave={() => setHover(null)}>
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="super-busy-hour">
            {h % 3 === 0 ? h : ""}
          </span>
        ))}
        {grid.map((row, d) => (
          <React.Fragment key={WEEKDAYS[d]}>
            <span className="super-busy-day">{WEEKDAYS[d]}</span>
            {row.map((value, h) => (
              <span
                key={h}
                className="super-busy-cell"
                style={{ background: value === null ? HEAT_RAMP[0] : shade(value) }}
                onMouseEnter={() => setHover({ d, h })}
                title={say(d, h)}
              />
            ))}
          </React.Fragment>
        ))}
      </div>
      <p className="super-dim">{hover ? say(hover.d, hover.h) : `Darker means longer ${what}. Point at a square for the figures.`}</p>
    </div>
  );
}

/** When jobs wait longest for a technician: where more cover is needed. */
export function ShiftCoverCard({ period }) {
  const { data, isLoading, isError } = useGetSuperShiftCoverQuery(period);
  const [numbers, setNumbers] = useState(false);
  const [measure, setMeasure] = useState("arrive");
  const arrive = measure === "arrive";
  const what = arrive ? "to arrive" : "to assign";
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Shift cover</h2>
          <p className="super-dim">
            {arrive
              ? "How long a technician took to arrive once assigned"
              : "How long a job waited for a technician to be assigned"}
            , by the day and hour the job was made, in each country's own time. The slowest hours are where more
            technicians are needed. Anything over {data ? num(data.cap_hours) : 6} hours is a booking for later and is
            left out.
          </p>
        </div>
        <div className="super-actions">
          <div className="super-period" role="group" aria-label="What is timed">
            <button type="button" className={`super-chip${arrive ? " is-on" : ""}`} aria-pressed={arrive} onClick={() => setMeasure("arrive")}>
              To arrive
            </button>
            <button type="button" className={`super-chip${!arrive ? " is-on" : ""}`} aria-pressed={!arrive} onClick={() => setMeasure("assign")}>
              To assign
            </button>
          </div>
          <button type="button" className="super-link" onClick={() => setNumbers((v) => !v)}>
            {numbers ? "Show the picture" : "Show the numbers"}
          </button>
        </div>
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">Shift cover could not be loaded. Try again.</p>}
      {data && (
        <div className="super-lists">
          {data.countries.map((c) => (
            <div key={c.code}>
              <h3>
                {c.name}
                {(arrive ? c.overall_arrive_minutes : c.overall_minutes) !== null && (
                  <span className="super-dim">
                    {" "}
                    · {minutes(arrive ? c.overall_arrive_minutes : c.overall_minutes)} {what} on average, over{" "}
                    {num(arrive ? c.arrived_jobs : c.timed_jobs)} jobs
                  </span>
                )}
              </h3>
              {(arrive ? c.arrived_jobs : c.timed_jobs) === 0 ? (
                <p className="super-dim">No timed jobs in this period.</p>
              ) : (
                <div className="super-cover">
                  {numbers ? (
                    <div className="super-table-wrap">
                      <table className="super-table super-table--plain super-table--tight">
                        <thead>
                          <tr>
                            <th scope="col">Day</th>
                            <th scope="col">Hour</th>
                            <th scope="col">Jobs</th>
                            <th scope="col">{arrive ? "To arrive" : "To assign"}</th>
                            <th scope="col">Technicians used</th>
                          </tr>
                        </thead>
                        <tbody>
                          {c.jobs.flatMap((row, d) =>
                            row.map((jobs, h) =>
                              jobs ? (
                                <tr key={`${d}-${h}`}>
                                  <th scope="row">{WEEKDAY_NAMES[d]}</th>
                                  <td>{hourWords(h)}</td>
                                  <td>{num(jobs)}</td>
                                  <td>{minutes((arrive ? c.arrive_minutes : c.minutes)[d][h])}</td>
                                  <td>{num(c.technicians[d][h])}</td>
                                </tr>
                              ) : null
                            )
                          )}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <CoverGrid country={c} measure={measure} />
                  )}
                  <div className="super-cover-side">
                    <h4>Slowest hours</h4>
                    {(arrive ? c.slowest_arrivals : c.slowest).length === 0 ? (
                      <p className="super-dim">No hour has three timed jobs yet.</p>
                    ) : (
                      <ol>
                        {(arrive ? c.slowest_arrivals : c.slowest).map((s) => (
                          <li key={`${s.weekday}-${s.hour}`}>
                            <strong>
                              {WEEKDAY_NAMES[s.weekday]} {hourWords(s.hour)}
                            </strong>
                            <span>
                              {minutes(s.minutes)} {what} · {num(s.jobs)} jobs · {num(s.technicians)}{" "}
                              {s.technicians === 1 ? "technician" : "technicians"}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Sensitive actions
// ---------------------------------------------------------------------------

const ACTION_WORDS = {
  "refund.request": "Asked for a refund",
  "refund.approve": "Approved a refund",
  "refund.reject": "Refused a refund",
  "refund.approve_failed": "A refund approval failed",
  "job.inspection_fee.waive": "Waived an inspection fee",
  "membership.grant": "Gave a package without payment",
  "membership.extend": "Extended a package",
  "membership.usage_adjust": "Changed how much of a package is used",
  "membership.refund_request": "Asked to refund a package",
  "country.cost.add": "Added a running cost",
  "country.cost.remove": "Removed a running cost",
  "job.delete": "Deleted a job",
  "job.cancel": "Cancelled a job",
  "admin.new_password.ask": "Asked someone for a new password",
  "admin.new_password.cancel": "Took back a new-password request",
  "admin.new_password.ask_set_up_accounts": "Asked every set-up account for a new password",
  "admin.two_step.reset": "Turned off someone's two-step sign-in",
  admin_country_enter: "Entered a country from head office",
  "ops_settings.update": "Changed App Settings",
  "membership_plan.create": "Added a package",
  "membership_plan.update": "Changed a package",
  "country.create": "Added a country",
  "country.update": "Changed a country's settings",
  "country.open": "Opened a country",
  "country.pause": "Paused a country",
  "zone.publish": "Published a zone",
  "zone.unpublish": "Took a zone out of use",
  "zone.restore": "Published an earlier zone version again",
  "outbox.replay": "Sent failed messages again",
};
const NOTE_WORDS = {
  amount: "Amount",
  price: "Price",
  reason: "Reason",
  category: "For",
  month: "Month",
  name: "Name",
  zone_name: "Zone",
  status: "Status",
  refund_amount: "Refund",
  asked: "Accounts",
};
const GROUPS = [
  ["all", "Everything"],
  ["money", "Money"],
  ["jobs", "Jobs removed"],
  ["access", "Access"],
  ["settings", "Settings"],
];
const noteWords = (note) =>
  note
    .map((n) => `${NOTE_WORDS[n.key] || n.key}: ${n.from !== undefined && n.from !== null ? `${n.from} → ` : ""}${n.to}`)
    .join(" · ");

/** What staff did that moves money, removes work, or changes access or settings, in every country. */
export function SensitiveCard() {
  const [days, setDays] = useState(7);
  const [group, setGroup] = useState("all");
  const { data, isLoading, isError, isFetching } = useGetSuperSensitiveQuery({ days });
  const rows = (data?.rows || []).filter((r) => group === "all" || r.group === group);
  const list = useShowAll(rows);
  const several = new Set((data?.rows || []).map((r) => r.country)).size > 1;
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Sensitive actions</h2>
          <p className="super-dim">
            What staff in any country did that moves money, removes a job, or changes who can sign in or how a country
            runs. Newest first.
          </p>
        </div>
        <div className="super-period" role="group" aria-label="How far back">
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" className={`super-chip${days === d ? " is-on" : ""}`} aria-pressed={days === d} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The list could not be loaded. Try again.</p>}
      {data && (
        <>
          <div className="super-period super-sensitive-groups" role="group" aria-label="Kind of action">
            {GROUPS.map(([key, label]) => (
              <button key={key} type="button" className={`super-chip${group === key ? " is-on" : ""}`} aria-pressed={group === key} onClick={() => setGroup(key)}>
                {label} ({num(data.counts[key])})
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="super-dim">{isFetching ? "Loading…" : `Nothing of this kind in the last ${days} days.`}</p>
          ) : (
            <div className="super-table-wrap">
              <table className="super-table super-table--plain super-table--tight">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Who</th>
                    {several && <th scope="col">Country</th>}
                    <th scope="col">What</th>
                    <th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {list.shown.map((r) => (
                    <tr key={r.id}>
                      <td>{new Date(r.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</td>
                      <th scope="row">
                        {r.who}
                        {r.role && <span className="super-dim"> · {r.role}</span>}
                      </th>
                      {several && <td>{r.country_name}</td>}
                      <td>{ACTION_WORDS[r.action] || r.action}</td>
                      <td>{r.note.length ? noteWords(r.note) : <span className="super-dim">–</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {list.more && (
            <button type="button" className="super-link" onClick={list.toggle}>
              {list.all ? "Show fewer" : `Show all ${num(rows.length)}`}
            </button>
          )}
          {data.truncated && <p className="super-note">Only the newest are listed; choose fewer days to see them all.</p>}
        </>
      )}
    </section>
  );
}
