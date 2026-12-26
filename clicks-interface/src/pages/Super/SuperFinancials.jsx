import React, { useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { useGetSuperFinancialsQuery, useGetSuperFinanceTrendQuery } from "../../store/superInsightsApi";
import { CashChaseCard } from "./SuperLists";
import { RunningCostsCard } from "./SuperPeople";
import { BudgetCard, PricesCard } from "./SuperExtras";
import { FeesTaxCard } from "./SuperWatch";
import {
  BarRows,
  Change,
  ChartCard,
  Money,
  MonthPicker,
  ShareBar,
  Tile,
  UsdStack,
  colourOf,
  local,
  monthLabel,
  num,
  percent,
  thisMonth,
  usd,
  useOpenCountry,
} from "./superKit";

/**
 * The month's money. Each country is in its own currency with US dollars
 * beside it; the group row and every total are in US dollars, at the rate
 * head office set for each country. The figures are the same sums each
 * country's finance portal shows.
 */
const METHOD_LABEL = {
  cash: "Cash",
  card: "Card",
  wallet: "Wallet",
  fawran: "Fawran",
  membership: "Package",
  waived: "Waived",
  pay_later: "Pay later",
  "not recorded": "Not recorded",
};
const METHOD_COLOUR = {
  cash: "#1baf7a",
  card: "#2a78d6",
  wallet: "#6250d6",
  fawran: "#eb6834",
  membership: "#eda100",
  waived: "#98a2b3",
  pay_later: "#e87ba4",
  "not recorded": "#d0d5dd",
};
const people = (n) => `${num(n)} ${n === 1 ? "technician" : "technicians"}`;
/** "Aug 2026" from a date. */
const monthYear = (at) =>
  at ? new Date(at).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "";
/** Finance has never closed a settlement here: the cash figure only grows. */
const noSettlements = (c) => c.cash.settlements_recorded === 0 && c.cash.technicians_holding > 0;
const shortMonth = (month) => monthLabel(month).replace(/ \d{4}$/, "").slice(0, 3) + " " + String(month).slice(2, 4);

function SuperFinancials() {
  const [month, setMonth] = useState(thisMonth());
  const { data, isLoading, isError, isFetching } = useGetSuperFinancialsQuery({ month });
  const { data: trend } = useGetSuperFinanceTrendQuery({ month, months: 6 });
  const token = useSelector((state) => state.auth.token);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const { open, error: openError } = useOpenCountry();

  const countries = data?.countries || [];
  const total = data?.total;
  const trendRows = useMemo(
    () =>
      (trend?.months || []).map((m, i) => {
        const row = { month: m };
        for (const c of trend.countries) row[c.code] = c.points[i].revenue.usd || 0;
        return row;
      }),
    [trend]
  );

  async function downloadPack() {
    setDownloading(true);
    setDownloadError("");
    try {
      const res = await fetch(`${import.meta.env.VITE_API_BASE_URL}/super/insights/board-pack.xlsx?month=${month}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("failed");
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `sanad-rsa-board-pack-${month}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError("The board pack could not be made. Try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Financials</h1>
          <p className="super-dim">
            {monthLabel(month)}. Each country in its own currency and in US dollars; totals in US dollars.
          </p>
        </div>
        <div className="super-actions">
          <MonthPicker value={month} onChange={setMonth} />
          <button type="button" className="super-button" onClick={downloadPack} disabled={downloading}>
            {downloading ? "Making it…" : "Board pack (Excel)"}
          </button>
        </div>
      </div>
      {isError && <p className="super-error">The financials could not be loaded. Try again.</p>}
      {downloadError && <p className="super-error">{downloadError}</p>}
      {openError && <p className="super-error">{openError}</p>}
      {(isLoading || isFetching) && <p className="super-dim">Loading…</p>}

      {total && (
        <>
          {!total.complete && (
            <p className="super-error">
              {total.missing_rate.length
                ? `No dollar rate is set for ${total.missing_rate.join(", ")}, so it is left out of every dollar total below. `
                : ""}
              <Link className="super-link" to="/countries">
                Set the rate on the Countries page
              </Link>
              .
            </p>
          )}
          <div className="super-tiles">
            <Tile
              tone="hero"
              label={countries.length > 1 ? "Revenue, all countries" : "Revenue"}
              value={usd(total.revenue_usd)}
              sub={<Change value={total.revenue_change} />}
            />
            <Tile label="Gross profit" value={usd(total.gross_profit_usd)} sub={`${percent(total.margin)} of revenue`} />
            <Tile label="Profit after running costs" value={usd(total.profit_usd)} sub={`${usd(total.running_costs_usd)} running costs`} />
            <Tile label="Completed jobs" value={num(total.jobs)} sub={`${usd(total.revenue_per_job_usd)} a job`} />
            <Tile
              label="Finished and unpaid"
              value={usd(total.unpaid_usd)}
              sub={
                total.not_recorded_jobs
                  ? `Plus ${num(total.not_recorded_jobs)} jobs (${usd(total.not_recorded_usd)}) with no payment recorded`
                  : "Across all countries"
              }
            />
            <Tile
              label="Cash not yet banked"
              value={usd(total.cash_with_technicians_usd + total.cash_in_boxes_usd)}
              sub={
                countries.some(noSettlements)
                  ? `${usd(total.cash_with_technicians_usd)} with technicians: no settlements recorded`
                  : `${usd(total.cash_with_technicians_usd)} with technicians`
              }
            />
          </div>

          <BudgetCard budget={data.budget} />

          <section className="super-card">
            <header>
              <div>
                <h2>Profit and loss</h2>
                <p className="super-dim">The top line of each cell is the country's own currency; underneath, US dollars.</p>
              </div>
            </header>
            <div className="super-table-wrap">
              <table className="super-table">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col">Jobs</th>
                    <th scope="col">Revenue</th>
                    <th scope="col">Job costs</th>
                    <th scope="col">Gross profit</th>
                    <th scope="col">Margin</th>
                    <th scope="col">Running costs</th>
                    <th scope="col">Profit</th>
                    <th scope="col">Refunded</th>
                    <th scope="col">Against last month</th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((c) => (
                    <tr
                      key={c.code}
                      tabIndex={0}
                      role="link"
                      aria-label={`Open ${c.name}'s finance page`}
                      onClick={() => open(c.code, "/finance")}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") open(c.code, "/finance");
                      }}
                    >
                      <th scope="row">
                        <span className="super-country">{c.name}</span>
                        <span className="super-dim">
                          {c.usd_rate ? `${num(c.usd_rate, 4)} ${c.currency} to $1` : "no dollar rate"}
                          {c.usd_rate_source === "peg" ? " (pegged)" : ""}
                        </span>
                      </th>
                      <td>{num(c.jobs)}</td>
                      <td>
                        <Money value={c.revenue} strong />
                      </td>
                      <td>
                        <Money value={c.cost} />
                      </td>
                      <td>
                        <Money value={c.gross_profit} strong />
                      </td>
                      <td>{percent(c.margin)}</td>
                      <td>
                        <Money value={c.running_costs} />
                      </td>
                      <td>
                        <Money value={c.profit} strong />
                      </td>
                      <td>
                        <Money value={c.refunded} />
                      </td>
                      <td>
                        <Change value={c.changes.revenue} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">All countries, US dollars</th>
                    <td>{num(total.jobs)}</td>
                    <td>
                      <strong>{usd(total.revenue_usd)}</strong>
                    </td>
                    <td>{usd(total.cost_usd)}</td>
                    <td>
                      <strong>{usd(total.gross_profit_usd)}</strong>
                    </td>
                    <td>{percent(total.margin)}</td>
                    <td>{usd(total.running_costs_usd)}</td>
                    <td>
                      <strong>{usd(total.profit_usd)}</strong>
                    </td>
                    <td>{usd(total.refunded_usd)}</td>
                    <td>
                      <Change value={total.revenue_change} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <div className="super-grid-2">
            <ChartCard
              title="Revenue, last six months, in US dollars"
              note={countries.length > 1 ? "Each bar is the group; the colours are the countries." : undefined}
              table={
                trend && (
                  <table className="super-table super-table--plain">
                    <thead>
                      <tr>
                        <th scope="col">Month</th>
                        {trend.countries.map((c) => (
                          <th key={c.code} scope="col">
                            {c.name}
                          </th>
                        ))}
                        <th scope="col">All countries</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trend.months.map((m, i) => (
                        <tr key={m}>
                          <td>{monthLabel(m)}</td>
                          {trend.countries.map((c) => (
                            <td key={c.code}>
                              <Money value={c.points[i].revenue} />
                            </td>
                          ))}
                          <td>{usd(trend.total[i].revenue_usd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              }
            >
              {trend ? (
                <UsdStack rows={trendRows} countries={trend.countries} xKey="month" xLabel={shortMonth} />
              ) : (
                <p className="super-dim">Loading…</p>
              )}
            </ChartCard>

            <section className="super-card">
              <header>
                <div>
                  <h2>{countries.length > 1 ? "Where the revenue comes from" : "Targets"}</h2>
                  <p className="super-dim">
                    {countries.length > 1
                      ? "Each country's share of the group's revenue this month, in US dollars."
                      : "The month so far against the target, with where it is heading."}
                  </p>
                </div>
              </header>
              {countries.length > 1 && (
                <>
                  <ShareBar
                    parts={total.share_of_revenue.map((s) => ({ label: s.name, value: s.usd || 0, share: s.share, colour: colourOf(s.code) }))}
                  />
                  <h3>Targets</h3>
                </>
              )}
              <ul className="super-targets">
                {countries.map((c) => {
                  const goal = c.target.monthly_revenue;
                  const reached = Math.min(100, c.target.revenue_reached || 0);
                  const forecast = Math.min(100, c.target.forecast_reached || 0);
                  return (
                    <li key={c.code}>
                      <div className="super-map-list-head">
                        <strong>{c.name}</strong>
                        <span className="super-dim">
                          {goal ? `${local(c.revenue)} of ${local(goal)} (${percent(c.target.revenue_reached)})` : "No target set"}
                        </span>
                      </div>
                      {goal && (
                        <>
                          <div className="super-target-bar" role="img" aria-label={`${percent(c.target.revenue_reached)} of the target reached; forecast ${percent(c.target.forecast_reached)}`}>
                            <span className="super-target-forecast" style={{ width: `${forecast}%` }} />
                            <span className="super-target-actual" style={{ width: `${reached}%`, background: colourOf(c.code) }} />
                          </div>
                          {c.target.running && (
                            <span className="super-dim">
                              Day {c.target.days_elapsed} of {c.target.days_in_month}. At this pace: {local(c.target.forecast_revenue)} (
                              {percent(c.target.forecast_reached)} of the target).
                            </span>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="super-note">
                Targets are set per country on the <Link className="super-link" to="/countries">Countries</Link> page.
              </p>
            </section>
          </div>

          <section className="super-card">
            <header>
              <div>
                <h2>What a job, a technician and an online hour bring in</h2>
              </div>
            </header>
            <div className="super-table-wrap">
              <table className="super-table super-table--plain">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col">Revenue per job</th>
                    <th scope="col">Cost per job</th>
                    <th scope="col">Gross profit per job</th>
                    <th scope="col">Technicians who worked</th>
                    <th scope="col">Revenue per technician</th>
                    <th scope="col">Online hours</th>
                    <th scope="col">Revenue per online hour</th>
                  </tr>
                </thead>
                <tbody>
                  {countries.map((c) => (
                    <tr key={c.code}>
                      <th scope="row">{c.name}</th>
                      <td>
                        <Money value={c.per_job.revenue} />
                      </td>
                      <td>
                        <Money value={c.per_job.cost} />
                      </td>
                      <td>
                        <Money value={c.per_job.gross_profit} />
                      </td>
                      <td>{num(c.per_technician.technicians)}</td>
                      <td>
                        <Money value={c.per_technician.revenue} />
                      </td>
                      <td>{num(c.per_online_hour.hours, 1)}</td>
                      <td>{c.per_online_hour.hours ? <Money value={c.per_online_hour.revenue} /> : "–"}</td>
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
                  <h2>Cash</h2>
                  <p className="super-dim">Cash between the customer's hand and the bank, as it stands now.</p>
                  {countries.some(noSettlements) && (
                    <p className="super-dim">
                      Where finance has never closed a settlement, &ldquo;with technicians&rdquo; is every cash payment since
                      the first one, not cash in hand today. It only comes down when finance closes settlements in the finance
                      portal.
                    </p>
                  )}
                </div>
              </header>
              <div className="super-table-wrap">
                <table className="super-table super-table--plain">
                  <thead>
                    <tr>
                      <th scope="col">Country</th>
                      <th scope="col">With technicians</th>
                      <th scope="col">Not settled for two weeks</th>
                      <th scope="col">In the cash box</th>
                      <th scope="col">Short this month</th>
                    </tr>
                  </thead>
                  <tbody>
                    {countries.map((c) => (
                      <tr key={c.code}>
                        <th scope="row">{c.name}</th>
                        <td>
                          <Money value={c.cash.with_technicians} />
                          <div className="super-dim">
                            {noSettlements(c)
                              ? `Cash payments since ${monthYear(c.cash.holding_since)}, no settlements recorded`
                              : people(c.cash.technicians_holding)}
                          </div>
                        </td>
                        <td>
                          {noSettlements(c) ? (
                            <span className="super-dim">No settlements recorded</span>
                          ) : (
                            <>
                              <Money value={c.cash.overdue} />
                              <div className="super-dim">{people(c.cash.overdue_technicians)}</div>
                            </>
                          )}
                        </td>
                        <td>
                          <Money value={c.cash.in_cash_box} />
                        </td>
                        <td>
                          <Money value={c.settlements.short} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="super-card">
              <header>
                <div>
                  <h2>Finished and not paid</h2>
                  <p className="super-dim">
                    Jobs with a payment method recorded, by how long ago they were finished, in US dollars. Jobs with no
                    payment recorded, and Pay Later jobs the provider settles later, are listed apart.
                  </p>
                </div>
              </header>
              <div className="super-grid-3">
                {countries.map((c) => (
                  <div key={c.code}>
                    <h3>
                      {c.name}: {num(c.unpaid.jobs)} jobs
                    </h3>
                    <Money value={c.unpaid.amount} strong />
                    <BarRows
                      colour={colourOf(c.code)}
                      format={usd}
                      rows={c.unpaid.buckets.map((b) => ({ label: b.label, value: b.amount.usd ?? 0, note: `(${num(b.jobs)})`, title: `${local(b.amount)}` }))}
                    />
                    {c.unpaid.not_recorded?.jobs > 0 && (
                      <p className="super-dim">
                        No payment recorded: {num(c.unpaid.not_recorded.jobs)} jobs, <Money value={c.unpaid.not_recorded.amount} />
                        {c.unpaid.not_recorded.not_checked > 0 && ` (finance has not checked ${num(c.unpaid.not_recorded.not_checked)})`}
                      </p>
                    )}
                    {c.unpaid.pay_later?.jobs > 0 && (
                      <p className="super-dim">
                        Pay Later, settled by the provider: {num(c.unpaid.pay_later.jobs)} jobs, <Money value={c.unpaid.pay_later.amount} />
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>

          <FeesTaxCard countries={countries} month={monthLabel(month)} />

          <PricesCard month={month} />

          <RunningCostsCard month={month} />

          <CashChaseCard />

          <div className="super-grid-2">
            <section className="super-card">
              <header>
                <div>
                  <h2>How customers paid</h2>
                  <p className="super-dim">Share of the month's completed jobs.</p>
                </div>
              </header>
              <div className="super-grid-3">
                {countries.map((c) => (
                  <div key={c.code}>
                    <h3>{c.name}</h3>
                    <ShareBar
                      parts={c.payment_methods.map((m) => ({
                        label: METHOD_LABEL[m.method] || m.method,
                        value: m.jobs,
                        share: m.share,
                        colour: METHOD_COLOUR[m.method] || "#98a2b3",
                      }))}
                    />
                  </div>
                ))}
              </div>
            </section>

            <section className="super-card">
              <header>
                <div>
                  <h2>Audit progress</h2>
                  <p className="super-dim">How many of the month's completed jobs each country's finance team has checked.</p>
                </div>
              </header>
              <BarRows
                format={percent}
                max={100}
                rows={countries.map((c) => ({
                  label: c.name,
                  value: c.audit.share ?? 0,
                  colour: colourOf(c.code),
                  note: `(${num(c.audit.audited)} of ${num(c.jobs)})`,
                }))}
              />
            </section>
          </div>
        </>
      )}
    </div>
  );
}

export default SuperFinancials;
