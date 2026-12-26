import React, { useState } from "react";
import { useGetSuperOperationsQuery } from "../../store/superInsightsApi";
import { LeagueCard, ShiftCoverCard, StaleJobsCard } from "./SuperLists";
import { DispatchersCard, OdditiesCard, WorkforceCard, ZonesCard } from "./SuperWatch";
import {
  BarRows,
  BusyGrid,
  ChartCard,
  CountryLines,
  Money,
  PeriodPicker,
  ShareBar,
  colourOf,
  dayLabel,
  minutes,
  num,
  percent,
  usd,
  useOpenCountry,
  usePeriod,
} from "./superKit";

/**
 * How each country is running: the same measures side by side, in each
 * country's own days and hours.
 */
const TRENDS = [
  { key: "jobs", label: "Jobs made", value: (p) => p.jobs, format: num },
  { key: "completed", label: "Jobs completed", value: (p) => p.completed, format: num },
  { key: "cancel_rate", label: "Cancelled, %", value: (p) => p.cancel_rate, format: percent },
  { key: "revenue_usd", label: "Revenue, US dollars", value: (p) => p.revenue_usd, format: usd },
  { key: "minutes_to_assign", label: "Minutes to assign", value: (p) => p.minutes_to_assign, format: minutes },
  { key: "minutes_to_arrive", label: "Minutes to arrive", value: (p) => p.minutes_to_arrive, format: minutes },
  { key: "rating", label: "Rating", value: (p) => p.rating, format: (v) => num(v, 2) },
  { key: "technicians_with_jobs", label: "Technicians with jobs", value: (p) => p.technicians_with_jobs, format: num },
  { key: "new_customers", label: "New customers", value: (p) => p.new_customers, format: num },
];

const WHO = {
  customer: { label: "Customer", colour: "#2a78d6" },
  technician: { label: "Technician", colour: "#eb6834" },
  admin: { label: "Staff", colour: "#1baf7a" },
  unknown: { label: "Not recorded", colour: "#98a2b3" },
};

function SuperOperations() {
  const periodState = usePeriod("30");
  const { data, isLoading, isError, isFetching } = useGetSuperOperationsQuery(periodState.period);
  const [trend, setTrend] = useState("jobs");
  const { open, error: openError } = useOpenCountry();
  const countries = data?.countries || [];
  const picked = TRENDS.find((t) => t.key === trend);
  const launch = countries.filter((c) => c.launch.weeks.length);

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Operations</h1>
          <p className="super-dim">The same measures in every country, each by its own clock.</p>
        </div>
        <PeriodPicker state={periodState} />
      </div>
      {isError && <p className="super-error">Operations could not be loaded. Try again.</p>}
      {openError && <p className="super-error">{openError}</p>}
      {(isLoading || isFetching) && <p className="super-dim">Loading…</p>}

      {countries.length > 0 && (
        <>
          <ChartCard
            title={`${picked.label}, day by day`}
            action={
              <label className="super-period-date">
                <span>Measure</span>
                <select value={trend} onChange={(e) => setTrend(e.target.value)}>
                  {TRENDS.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            }
            table={
              <table className="super-table super-table--plain">
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    {countries.map((c) => (
                      <th key={c.code} scope="col">
                        {c.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {countries[0].series.map((point, i) => (
                    <tr key={point.day}>
                      <td>{dayLabel(point.day)}</td>
                      {countries.map((c) => (
                        <td key={c.code}>{picked.format(picked.value(c.series[i]))}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          >
            <CountryLines countries={countries} value={picked.value} format={picked.format} />
          </ChartCard>

          <StaleJobsCard />

          <section className="super-card">
            <header>
              <div>
                <h2>Where jobs are lost</h2>
                <p className="super-dim">Of the jobs made in the period, how many reached each step.</p>
              </div>
            </header>
            <div className="super-grid-3">
              {countries.map((c) => (
                <div key={c.code}>
                  <h3>{c.name}</h3>
                  <BarRows
                    colour={colourOf(c.code)}
                    max={c.funnel.stages[0].value || 1}
                    rows={c.funnel.stages.map((s) => ({ label: s.label, value: s.value, note: s.share == null ? "" : `(${percent(s.share)})` }))}
                  />
                  <p className="super-dim">
                    From the app: {num(c.funnel.app_requests.sos.count)} SOS ({percent(c.funnel.app_requests.sos.share)} became
                    jobs), {num(c.funnel.app_requests.bookings.count)} bookings (
                    {percent(c.funnel.app_requests.bookings.share)} became jobs).
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="super-card">
            <header>
              <div>
                <h2>Busy hours</h2>
                <p className="super-dim">Jobs by weekday and hour, in each country's own time.</p>
              </div>
            </header>
            <div className="super-grid-3">
              {countries.map((c) => (
                <div key={c.code}>
                  <h3>{c.name}</h3>
                  <BusyGrid matrix={c.busy_hours.matrix} busiest={c.busy_hours.busiest} />
                </div>
              ))}
            </div>
          </section>

          <ShiftCoverCard period={periodState.period} />

          <div className="super-grid-2">
            <section className="super-card">
              <header>
                <div>
                  <h2>What each country sells</h2>
                  <p className="super-dim">Jobs by service.</p>
                </div>
              </header>
              <div className="super-grid-3">
                {countries.map((c) => (
                  <div key={c.code}>
                    <h3>{c.name}</h3>
                    <BarRows
                      colour={colourOf(c.code)}
                      rows={c.services.slice(0, 6).map((s) => ({
                        label: s.service,
                        value: s.jobs,
                        note: `(${percent(s.share)})`,
                        title: `${s.service}: ${s.jobs} jobs, ${s.revenue.currency} ${num(s.revenue.amount)} (${usd(s.revenue.usd)})`,
                      }))}
                    />
                  </div>
                ))}
              </div>
            </section>

            <section className="super-card">
              <header>
                <div>
                  <h2>Cancellations</h2>
                  <p className="super-dim">Who cancelled, and the reasons given most.</p>
                </div>
              </header>
              <div className="super-grid-3">
                {countries.map((c) => (
                  <div key={c.code}>
                    <h3>
                      {c.name}: {num(c.cancellations.total)}
                    </h3>
                    <ShareBar
                      parts={c.cancellations.by.map((b) => ({ label: WHO[b.key].label, value: b.jobs, share: b.share, colour: WHO[b.key].colour }))}
                    />
                    <ul className="super-plain-list">
                      {c.cancellations.reasons.slice(0, 4).map((r) => (
                        <li key={r.reason}>
                          <span>{r.reason}</span>
                          <strong>{num(r.jobs)}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="super-card">
            <header>
              <div>
                <h2>Quality and people</h2>
                <p className="super-dim">Ratings, complaints, refunds and how the technicians' time is used.</p>
              </div>
            </header>
            <div className="super-table-wrap">
              <table className="super-table super-table--plain">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col">Rating</th>
                    <th scope="col">Low ratings (1 or 2)</th>
                    <th scope="col">Complaints per 100 jobs</th>
                    <th scope="col">Refunds</th>
                    <th scope="col">Technicians with jobs</th>
                    <th scope="col">Jobs per technician</th>
                    <th scope="col">Online hours</th>
                    <th scope="col">Online time on jobs</th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((c) => (
                    <tr key={c.code}>
                      <th scope="row">{c.name}</th>
                      <td>{c.quality.rating == null ? "–" : `${num(c.quality.rating, 2)} from ${num(c.quality.rated)}`}</td>
                      <td>{num(c.quality.low_ratings)}</td>
                      <td>{num(c.quality.complaints_per_100_jobs, 1)}</td>
                      <td>
                        <div>
                          {num(c.quality.refunds)} ({percent(c.quality.refund_rate)} of jobs)
                        </div>
                        <Money value={c.quality.refunded} />
                      </td>
                      <td>
                        {num(c.technicians.active)} of {num(c.technicians.roster)}
                      </td>
                      <td>{num(c.technicians.jobs_per_technician, 1)}</td>
                      <td>{num(c.technicians.hours_online, 1)}</td>
                      <td>{percent(c.technicians.utilisation)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <ZonesCard period={periodState.period} />

          <OdditiesCard period={periodState.period} />

          <DispatchersCard period={periodState.period} />

          <WorkforceCard period={periodState.period} />

          <LeagueCard period={periodState.period} />

          <section className="super-card">
            <header>
              <div>
                <h2>Technicians</h2>
                <p className="super-dim">Who completed the most and the fewest jobs in the period.</p>
              </div>
            </header>
            <div className="super-grid-3">
              {countries.map((c) => (
                <div key={c.code}>
                  <div className="super-map-list-head">
                    <h3>{c.name}</h3>
                    <button type="button" className="super-link" onClick={() => open(c.code, "/performance")}>
                      Open
                    </button>
                  </div>
                  {c.technicians.top.length === 0 && <p className="super-dim">No jobs in this period.</p>}
                  {c.technicians.top.length > 0 && (
                    <table className="super-table super-table--plain super-table--tight">
                      <thead>
                        <tr>
                          <th scope="col">Technician</th>
                          <th scope="col">Completed</th>
                          <th scope="col">Rating</th>
                          <th scope="col">Per online hour</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.technicians.top.map((t) => (
                          <tr key={t.id}>
                            <td>{t.name}</td>
                            <td>{num(t.completed)}</td>
                            <td>{num(t.rating, 2)}</td>
                            <td>{num(t.jobs_per_online_hour, 2)}</td>
                          </tr>
                        ))}
                        {c.technicians.bottom.length > 0 && (
                          <tr className="super-table-break">
                            <td colSpan={4}>Fewest</td>
                          </tr>
                        )}
                        {c.technicians.bottom.map((t) => (
                          <tr key={`low-${t.id}`}>
                            <td>{t.name}</td>
                            <td>{num(t.completed)}</td>
                            <td>{num(t.rating, 2)}</td>
                            <td>{num(t.jobs_per_online_hour, 2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              ))}
            </div>
          </section>

          {launch.length > 0 && (
            <ChartCard
              title="Launch tracker"
              note="Jobs per week counted from each country's first job, so a new country can be read against the others at the same age. Each job counts on the day it happened, also the ones brought over from the old system."
              table={
                <table className="super-table super-table--plain">
                  <thead>
                    <tr>
                      <th scope="col">Week</th>
                      {launch.map((c) => (
                        <th key={c.code} scope="col">
                          {c.name} (first job {c.launch.first_job})
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: Math.max(...launch.map((c) => c.launch.weeks.length)) }, (_, i) => (
                      <tr key={i}>
                        <td>Week {i + 1}</td>
                        {launch.map((c) => (
                          <td key={c.code}>{c.launch.weeks[i] ? num(c.launch.weeks[i].jobs) : ""}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            >
              <CountryLines
                countries={launch.map((c) => ({ ...c, weeks: c.launch.weeks }))}
                pointsKey="weeks"
                xKey="week"
                xLabel={(w) => `Week ${w}`}
                value={(p) => p.jobs}
              />
            </ChartCard>
          )}
        </>
      )}
    </div>
  );
}

export default SuperOperations;
