import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { useGetSuperOverviewQuery, useGetSuperAlertsQuery } from "../../store/superInsightsApi";
import {
  Change,
  ChartCard,
  CountryLines,
  Money,
  PeriodPicker,
  Tile,
  UsdStack,
  dayLabel,
  minutes,
  num,
  percent,
  usd,
  useOpenCountry,
  usePeriod,
} from "./superKit";

/**
 * Head office's first page: every country at a glance. The top row is the
 * group, in US dollars; each country below is in its own currency with
 * dollars beside it. Changes are against the same number of days before.
 */
import { ChartNotes } from "./SuperWatch";

function SuperOverview({ wall = false }) {
  const periodState = usePeriod(wall ? "today" : "30");
  const { period } = periodState;
  const { data, isLoading, isError, isFetching, refetch } = useGetSuperOverviewQuery(period, {
    pollingInterval: wall ? 30000 : 120000,
  });
  const { data: alerts } = useGetSuperAlertsQuery(undefined, { pollingInterval: 60000 });
  const { open, opening, error: openError } = useOpenCountry();

  const countries = data?.countries || [];
  const total = data?.total;
  const stack = useMemo(
    () =>
      (total?.daily || []).map((d, i) => {
        const row = { day: d.day };
        for (const c of countries) row[c.code] = c.series[i]?.revenue_usd || 0;
        return row;
      }),
    [total, countries]
  );

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Overview</h1>
          <p className="super-dim">
            All countries together in US dollars; each country in its own currency with dollars beside it.
          </p>
        </div>
        <div className="super-actions">
          <PeriodPicker state={periodState} />
          <button type="button" className="super-button super-button--quiet" onClick={refetch} disabled={isFetching}>
            {isFetching ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {isError && <p className="super-error">The overview could not be loaded. Try again.</p>}
      {openError && <p className="super-error">{openError}</p>}
      {isLoading && <p className="super-dim">Loading…</p>}

      {total && (
        <>
          <div className="super-tiles">
            <Tile
              tone="hero"
              label={countries.length > 1 ? "Revenue, all countries" : "Revenue"}
              value={usd(total.revenue_usd)}
              sub={<Change value={total.changes.revenue_usd} />}
            >
              {!total.revenue_usd_complete && (
                <div className="super-tile-warn">A country with no dollar rate is left out.</div>
              )}
            </Tile>
            <Tile label="Jobs" value={num(total.jobs)} sub={<Change value={total.changes.jobs} />} />
            <Tile label="Completed" value={num(total.completed)} sub={<Change value={total.changes.completed} />} />
            <Tile label="Cancelled" value={percent(total.cancel_rate)} sub={`${num(total.cancelled)} jobs`} />
            <Tile label="New customers" value={num(total.new_customers)} sub={`${num(total.customers)} in all`} />
            <Tile
              label="Needs attention"
              value={num(alerts?.counts?.total ?? 0)}
              sub={
                alerts?.counts?.urgent ? (
                  <Link className="super-link" to="/alerts">
                    {alerts.counts.urgent} urgent
                  </Link>
                ) : (
                  <Link className="super-link" to="/alerts">
                    See the list
                  </Link>
                )
              }
            />
          </div>

          <div className="super-grid-2">
            <ChartCard
              title="Revenue per day, in US dollars"
              note={countries.length > 1 ? "Each bar is the group; the colours are the countries." : undefined}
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
                      <th scope="col">All countries</th>
                    </tr>
                  </thead>
                  <tbody>
                    {total.daily.map((d, i) => (
                      <tr key={d.day}>
                        <td>{dayLabel(d.day)}</td>
                        {countries.map((c) => (
                          <td key={c.code}>{usd(c.series[i]?.revenue_usd)}</td>
                        ))}
                        <td>{usd(d.revenue_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            >
              <UsdStack rows={stack} countries={countries} xKey="day" xLabel={dayLabel} />
            </ChartCard>
            <ChartCard
              title="Jobs per day"
              note="Each country by its own clock."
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
                    {total.daily.map((d, i) => (
                      <tr key={d.day}>
                        <td>{dayLabel(d.day)}</td>
                        {countries.map((c) => (
                          <td key={c.code}>{num(c.series[i]?.jobs)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            >
              <CountryLines countries={countries} value={(p) => p.jobs} />
            </ChartCard>
          </div>

          <section className="super-card">
            <header>
              <div>
                <h2>Country by country</h2>
                <p className="super-dim">Choose a country to open its own admin.</p>
              </div>
              <Link className="super-link" to="/today">
                Today's table
              </Link>
            </header>
            <div className="super-table-wrap">
              <table className="super-table">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col">Revenue</th>
                    <th scope="col">Jobs</th>
                    <th scope="col">Completed</th>
                    <th scope="col">Cancelled</th>
                    <th scope="col">Average job</th>
                    <th scope="col">To assign</th>
                    <th scope="col">To arrive</th>
                    <th scope="col">Rating</th>
                    <th scope="col">New customers</th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((c) => (
                    <tr
                      key={c.code}
                      tabIndex={0}
                      role="link"
                      aria-label={`Open ${c.name}`}
                      aria-disabled={opening}
                      onClick={() => open(c.code)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") open(c.code);
                      }}
                    >
                      <th scope="row">
                        <span className="super-country">{c.name}</span>
                        <span className={`super-pill super-pill--${c.active ? "live" : "paused"}`}>
                          {c.active ? "Open" : "Closed"}
                        </span>
                      </th>
                      <td>
                        <Money value={c.revenue} strong />
                        <Change value={c.changes.revenue} />
                      </td>
                      <td>
                        <div>{num(c.jobs)}</div>
                        <Change value={c.changes.jobs} />
                      </td>
                      <td>
                        <div>{num(c.completed)}</div>
                        <span className="super-dim">{percent(c.completion_rate)}</span>
                      </td>
                      <td>
                        <div>{percent(c.cancel_rate)}</div>
                        <Change value={c.changes.cancel_rate} goodWhenUp={false} suffix=" pts" />
                      </td>
                      <td>
                        <Money value={c.average_job} />
                      </td>
                      <td>{minutes(c.minutes_to_assign)}</td>
                      <td>{minutes(c.minutes_to_arrive)}</td>
                      <td>{c.rating == null ? "–" : `${num(c.rating, 2)} (${num(c.rated)})`}</td>
                      <td>{num(c.customers.new)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">All countries</th>
                    <td>
                      <strong>{usd(total.revenue_usd)}</strong>
                    </td>
                    <td>{num(total.jobs)}</td>
                    <td>{num(total.completed)}</td>
                    <td>{percent(total.cancel_rate)}</td>
                    <td>{total.completed ? usd(total.revenue_usd / total.completed) : "–"}</td>
                    <td colSpan={3} />
                    <td>{num(total.new_customers)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="super-note">
              Changes are against the {data.period.days} {data.period.days === 1 ? "day" : "days"} before. The total is
              in US dollars at each country's rate (set on the Countries page).
            </p>
          </section>

          <ChartNotes period={period} />
        </>
      )}
    </div>
  );
}

export default SuperOverview;
