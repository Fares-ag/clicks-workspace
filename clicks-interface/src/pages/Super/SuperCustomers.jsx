import React from "react";
import { useGetSuperCustomersQuery } from "../../store/superInsightsApi";
import { useGetCountriesQuery } from "../../store/countryApi";
import { countryName } from "../../utils/market";
import {
  BarRows,
  ChartCard,
  CountryLines,
  Money,
  PeriodPicker,
  Tile,
  colourOf,
  dayLabel,
  num,
  percent,
  usd,
  useOpenCountry,
  usePeriod,
} from "./superKit";

/**
 * Customers and growth, country by country. A customer is a phone number on
 * the country's jobs (most book by phone, with no app account); "new" means
 * their first job there falls in the period, and "active" is anyone who
 * booked in it. App sign-ups are counted apart.
 */
import { MarketingCard } from "./SuperExtras";
import { BusinessCard, CareCard, WinBackCard } from "./SuperWatch";

function SuperCustomers() {
  const periodState = usePeriod("30");
  const { data, isLoading, isError, isFetching } = useGetSuperCustomersQuery(periodState.period);
  const { data: all = [] } = useGetCountriesQuery();
  const { open, error: openError } = useOpenCountry();
  const countries = data?.countries || [];
  const total = data?.total;
  const abroad = data?.in_more_than_one_country;
  const nameOf = (code) => countryName(all.find((c) => c.code === code)) || code;

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Customers</h1>
          <p className="super-dim">Sign-ups, who came back, packages and leads.</p>
        </div>
        <PeriodPicker state={periodState} />
      </div>
      {isError && <p className="super-error">Customers could not be loaded. Try again.</p>}
      {openError && <p className="super-error">{openError}</p>}
      {(isLoading || isFetching) && <p className="super-dim">Loading…</p>}

      {total && (
        <>
          <div className="super-tiles">
            <Tile tone="hero" label="Customers" value={num(total.customers)} sub={`${num(total.new)} new in the period`} />
            <Tile label="Active in the period" value={num(total.active)} sub="Had a job made" />
            <Tile label="Packages in force" value={num(total.packages_active)} sub={`${usd(total.packages_revenue_usd)} sold in the period`} />
            <Tile label="Leads" value={num(total.leads)} sub="In the period" />
            <Tile
              label="Use Sanad in more than one country"
              value={num(abroad?.customers ?? 0)}
              sub="Customers with jobs in two or more"
            />
          </div>

          <ChartCard
            title="New customers per day"
            note="A customer is a phone number. Counted on the day of their first job in that country."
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
                  {countries[0].new_per_day.map((d, i) => (
                    <tr key={d.day}>
                      <td>{dayLabel(d.day)}</td>
                      {countries.map((c) => (
                        <td key={c.code}>{num(c.new_per_day[i]?.new_customers)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          >
            <CountryLines countries={countries} pointsKey="new_per_day" value={(p) => p.new_customers} />
          </ChartCard>

          <section className="super-card">
            <header>
              <div>
                <h2>Customers, country by country</h2>
              </div>
            </header>
            <div className="super-table-wrap">
              <table className="super-table super-table--plain">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col">Customers</th>
                    <th scope="col">New</th>
                    <th scope="col">App sign-ups (booked a job)</th>
                    <th scope="col">Active</th>
                    <th scope="col">Came back (2 jobs or more)</th>
                    <th scope="col" />
                  </tr>
                </thead>
                <tbody>
                  {countries.map((c) => (
                    <tr key={c.code}>
                      <th scope="row">{c.name}</th>
                      <td>{num(c.customers.total)}</td>
                      <td>{num(c.customers.new)}</td>
                      <td>
                        {num(c.customers.app_signups ?? 0)} ({num(c.customers.new_who_booked)} booked)
                      </td>
                      <td>{num(c.customers.active)}</td>
                      <td>
                        {num(c.customers.repeat_customers)} of {num(c.customers.served_ever)} ({percent(c.customers.repeat_rate)})
                      </td>
                      <td>
                        <button type="button" className="super-link" onClick={() => open(c.code, "/customers")}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="super-grid-2">
            <section className="super-card">
              <header>
                <div>
                  <h2>Packages</h2>
                  <p className="super-dim">A country that does not sell packages shows none.</p>
                </div>
              </header>
              <div className="super-table-wrap">
                <table className="super-table super-table--plain">
                  <thead>
                    <tr>
                      <th scope="col">Country</th>
                      <th scope="col">In force</th>
                      <th scope="col">Customers with one</th>
                      <th scope="col">Sold</th>
                      <th scope="col">Revenue</th>
                      <th scope="col">Ended</th>
                      <th scope="col">Services used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {countries.map((c) => (
                      <tr key={c.code}>
                        <th scope="row">{c.name}</th>
                        <td>{num(c.packages.active)}</td>
                        <td>
                          {num(c.packages.holders)} ({percent(c.packages.attach_rate)})
                        </td>
                        <td>{num(c.packages.sold)}</td>
                        <td>
                          <Money value={c.packages.revenue} />
                        </td>
                        <td>{num(c.packages.ended)}</td>
                        <td>{num(c.packages.services_used)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="super-card">
              <header>
                <div>
                  <h2>Leads</h2>
                  <p className="super-dim">How many came in, and how many became jobs.</p>
                </div>
              </header>
              <div className="super-table-wrap">
                <table className="super-table super-table--plain">
                  <thead>
                    <tr>
                      <th scope="col">Country</th>
                      <th scope="col">Leads</th>
                      <th scope="col">Per day</th>
                      <th scope="col">Became jobs</th>
                      <th scope="col">Lost</th>
                      <th scope="col">Still open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {countries.map((c) => (
                      <tr key={c.code}>
                        <th scope="row">{c.name}</th>
                        <td>{num(c.leads.total)}</td>
                        <td>{num(c.leads.per_day, 1)}</td>
                        <td>
                          {num(c.leads.converted)} ({percent(c.leads.conversion)})
                        </td>
                        <td>{num(c.leads.lost)}</td>
                        <td>{num(c.leads.open)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className="super-card">
            <header>
              <div>
                <h2>Where leads come from</h2>
              </div>
            </header>
            <div className="super-grid-3">
              {countries.map((c) => (
                <div key={c.code}>
                  <h3>{c.name}</h3>
                  <BarRows
                    colour={colourOf(c.code)}
                    rows={c.leads.sources.map((s) => ({
                      label: s.source,
                      value: s.leads,
                      note: `(${percent(s.conversion)} became jobs)`,
                    }))}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="super-card">
            <header>
              <div>
                <h2>Customers in more than one country</h2>
                <p className="super-dim">One account works everywhere. These people have had jobs in two or more countries.</p>
              </div>
            </header>
            {abroad?.pairs?.length ? (
              <BarRows
                rows={abroad.pairs.map((p) => ({
                  label: p.countries.map(nameOf).join(" and "),
                  value: p.customers,
                }))}
              />
            ) : (
              <p className="super-dim">Nobody yet.</p>
            )}
          </section>

          <MarketingCard period={periodState.period} />

          <CareCard period={periodState.period} />

          <BusinessCard period={periodState.period} />

          <WinBackCard />
        </>
      )}
    </div>
  );
}

export default SuperCustomers;
