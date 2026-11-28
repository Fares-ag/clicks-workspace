import React, { useState } from "react";
import {
  useCreateAnnouncementMutation,
  useEndAnnouncementMutation,
  useGetSuperAnnouncementsQuery,
  useGetSuperMarketingQuery,
  useGetSuperPricesQuery,
  useGetSuperSettingsQuery,
  useSendDigestNowMutation,
  useSetBudgetMutation,
  useSetDigestMutation,
} from "../../store/superInsightsApi";
import { useGetCountriesQuery } from "../../store/countryApi";
import { Money, colourOf, num, percent, usd } from "./superKit";
import { countryName } from "../../utils/market";

/**
 * Head office, the rest: the group budget, prices side by side, marketing,
 * announcements to the countries, and the daily summary by email.
 */
const dateOf = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–";
const messageOf = (err, fallback) => err?.data?.message || fallback;

// ---------------------------------------------------------------------------
// Group budget (Financials page)
// ---------------------------------------------------------------------------

function BudgetLine({ label, line, format }) {
  if (!line) return null;
  const reached = Math.min(100, line.reached || 0);
  const forecast = Math.min(100, line.forecast_reached || 0);
  return (
    <li>
      <div className="super-map-list-head">
        <strong>{label}</strong>
        <span className="super-dim">
          {format(line.actual)} of {format(line.target)} ({percent(line.reached)})
        </span>
      </div>
      <div className="super-target-bar" role="img" aria-label={`${label}: ${percent(line.reached)} of the budget`}>
        <span className="super-target-forecast" style={{ width: `${forecast}%` }} />
        <span className="super-target-actual" style={{ width: `${reached}%`, background: "var(--brand, #981f1f)" }} />
      </div>
      {line.forecast !== line.actual && (
        <span className="super-dim">
          Heading for {format(line.forecast)} by the end of the month ({percent(line.forecast_reached)}).
        </span>
      )}
    </li>
  );
}

export function BudgetCard({ budget }) {
  const { data } = useGetSuperSettingsQuery();
  const [setBudget, { isLoading }] = useSetBudgetMutation();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const saved = data?.budget || {};
  const values = form || {
    monthlyRevenueUsd: saved.monthlyRevenueUsd ?? "",
    monthlyProfitUsd: saved.monthlyProfitUsd ?? "",
    monthlyJobs: saved.monthlyJobs ?? "",
  };
  const set = (key) => (e) => setForm({ ...values, [key]: e.target.value });
  const hasBudget = Boolean(budget);

  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Group budget</h2>
          <p className="super-dim">
            {hasBudget
              ? "The month against what the group is expected to do, in US dollars."
              : "No budget is set. Set what the group should do each month, in US dollars, to see progress here."}
          </p>
        </div>
        <button type="button" className="super-link" onClick={() => setEditing((v) => !v)}>
          {editing ? "Close" : hasBudget ? "Change the budget" : "Set a budget"}
        </button>
      </header>
      {error && <p className="super-error">{error}</p>}
      {editing && (
        <form
          className="super-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              await setBudget(values).unwrap();
              setEditing(false);
              setForm(null);
            } catch (err) {
              setError(messageOf(err, "The budget was not saved. Try again."));
            }
          }}
        >
          <label>
            Revenue a month, US dollars
            <input type="number" min="0" step="any" value={values.monthlyRevenueUsd} onChange={set("monthlyRevenueUsd")} placeholder="No budget" />
          </label>
          <label>
            Profit a month, US dollars
            <input type="number" step="any" value={values.monthlyProfitUsd} onChange={set("monthlyProfitUsd")} placeholder="No budget" />
          </label>
          <label>
            Jobs a month
            <input type="number" min="0" step="1" value={values.monthlyJobs} onChange={set("monthlyJobs")} placeholder="No budget" />
          </label>
          <button type="submit" className="super-button" disabled={isLoading}>
            Save
          </button>
        </form>
      )}
      {hasBudget && (
        <ul className="super-targets">
          <BudgetLine label="Revenue" line={budget.revenue} format={usd} />
          <BudgetLine label="Profit after running costs" line={budget.profit} format={usd} />
          <BudgetLine label="Completed jobs" line={budget.jobs} format={(n) => num(n)} />
        </ul>
      )}
      {hasBudget && !budget.complete && <p className="super-note">A country with no dollar rate is left out of the actual figures.</p>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Prices side by side (Financials page)
// ---------------------------------------------------------------------------

export function PricesCard({ month }) {
  const [y, m] = month.split("-").map(Number);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const { data, isLoading, isError } = useGetSuperPricesQuery({ from: `${month}-01`, to });
  const countries = data?.countries || [];
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Prices side by side</h2>
          <p className="super-dim">
            What customers actually paid for each service this month, on average, in each country. No price list is
            stored: dispatch sets the price on each job, so these are the prices in use.
          </p>
        </div>
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The prices could not be loaded. Try again.</p>}
      {data && data.services.length === 0 && <p className="super-dim">No paid, completed job in this month.</p>}
      {data && data.services.length > 0 && (
        <div className="super-table-wrap">
          <table className="super-table super-table--plain">
            <thead>
              <tr>
                <th scope="col">Service</th>
                {countries.map((c) => (
                  <th key={c.code} scope="col">
                    <span className="super-key-dot" style={{ background: colourOf(c.code) }} aria-hidden="true" /> {c.name}
                  </th>
                ))}
                {countries.length > 1 && <th scope="col">Gap between countries</th>}
              </tr>
            </thead>
            <tbody>
              {data.services.map((s) => (
                <tr key={s.service}>
                  <th scope="row">
                    {s.service}
                    <span className="super-dim"> · {num(s.jobs)} {s.jobs === 1 ? "job" : "jobs"}</span>
                  </th>
                  {countries.map((c) => {
                    const cell = s.cells[c.code];
                    return (
                      <td key={c.code}>
                        {cell ? (
                          <>
                            <Money value={cell.average} />
                            <span className="super-dim super-block">
                              {num(cell.jobs)} {cell.jobs === 1 ? "job" : "jobs"}
                              {cell.low.amount !== cell.high.amount ? `, ${num(cell.low.amount)} to ${num(cell.high.amount)}` : ""}
                            </span>
                          </>
                        ) : (
                          <span className="super-dim">Not sold</span>
                        )}
                      </td>
                    );
                  })}
                  {countries.length > 1 && <td>{s.spread_usd == null ? <span className="super-dim">–</span> : usd(s.spread_usd)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Marketing (Customers page)
// ---------------------------------------------------------------------------

export function MarketingCard({ period }) {
  const { data, isLoading, isError } = useGetSuperMarketingQuery(period);
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Marketing</h2>
          <p className="super-dim">
            What each lead source brought in the period: leads, how many became jobs, and the revenue of those jobs.
            Marketing cost is what was written under "Marketing" in Running costs for the months of the period.
          </p>
        </div>
        {data && (
          <strong className="super-cost-total">
            {num(data.total.leads)} leads · {percent(data.total.conversion)} became jobs
          </strong>
        )}
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">Marketing could not be loaded. Try again.</p>}
      {data && (
        <div className="super-lists">
          {data.countries.map((c) => (
            <div key={c.code}>
              <h3>{c.name}</h3>
              {c.leads === 0 ? (
                <p className="super-dim">No leads in this period.</p>
              ) : (
                <>
                  <p className="super-dim">
                    {num(c.leads)} leads, {num(c.converted)} became jobs ({percent(c.conversion)}), bringing{" "}
                    {c.revenue.currency} {num(c.revenue.amount)}
                    {c.revenue.usd != null ? ` (${usd(c.revenue.usd)})` : ""}.{" "}
                    {c.spend.amount > 0
                      ? `Marketing cost ${c.spend.currency} ${num(c.spend.amount)}: ${c.cost_per_lead.currency} ${num(c.cost_per_lead.amount, 2)} a lead${c.cost_per_job ? `, ${c.cost_per_job.currency} ${num(c.cost_per_job.amount, 2)} a job won` : ""}, and ${num(c.back_per_unit_spent, 2)} back for each 1 spent.`
                      : "No marketing cost is written for these months, so cost per lead cannot be shown."}
                  </p>
                  <div className="super-table-wrap">
                    <table className="super-table super-table--plain super-table--tight">
                      <thead>
                        <tr>
                          <th scope="col">Source</th>
                          <th scope="col">Leads</th>
                          <th scope="col">Became jobs</th>
                          <th scope="col">Lost</th>
                          <th scope="col">Revenue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.sources.map((s) => (
                          <tr key={s.source}>
                            <th scope="row">{s.source}</th>
                            <td>{num(s.leads)}</td>
                            <td>
                              {num(s.converted)} <span className="super-dim">({percent(s.conversion)})</span>
                            </td>
                            <td>{num(s.lost)}</td>
                            <td>
                              <Money value={s.revenue} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Daily summary by email (Alerts page)
// ---------------------------------------------------------------------------

export function DigestCard() {
  const { data } = useGetSuperSettingsQuery();
  const [setDigest, { isLoading }] = useSetDigestMutation();
  const [sendNow, { isLoading: sending }] = useSendDigestNowMutation();
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  if (!data) return null;
  const digest = data.digest;
  const values = form || { enabled: digest.enabled, to: digest.to.join(", "), hour: digest.hour };

  async function save(next) {
    setError("");
    setDone("");
    try {
      await setDigest(next).unwrap();
      setForm(null);
      setDone(next.enabled ? "Saved. The summary will be sent every day." : "Saved. The summary is off.");
    } catch (err) {
      setError(messageOf(err, "It was not saved. Try again."));
    }
  }

  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Daily summary by email</h2>
          <p className="super-dim">
            Yesterday in every country in a few lines, with the group in US dollars and what needs attention.{" "}
            {digest.enabled ? `On: sent every day at ${String(digest.hour).padStart(2, "0")}:00, Qatar time.` : "Off."}
            {digest.last_sent_at ? ` Last sent ${new Date(digest.last_sent_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.` : ""}
          </p>
        </div>
      </header>
      {!digest.mail_ready && (
        <p className="super-error" role="note">
          The server has no mail account set up yet, so nothing can be sent. Your choices here are kept and it starts
          as soon as the mail account is added on the server.
        </p>
      )}
      {digest.last_error && <p className="super-error">The last try failed: {digest.last_error}</p>}
      {error && <p className="super-error">{error}</p>}
      {done && <p className="super-fine">{done}</p>}
      <form
        className="super-form"
        onSubmit={(e) => {
          e.preventDefault();
          save({ ...values, enabled: true });
        }}
      >
        <label className="super-form-wide">
          Send it to (email addresses, separated by commas)
          <input value={values.to} onChange={(e) => setForm({ ...values, to: e.target.value })} placeholder="you@example.com" />
        </label>
        <label>
          At this hour, Qatar time
          <select value={values.hour} onChange={(e) => setForm({ ...values, hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="super-button" disabled={isLoading}>
          {digest.enabled ? "Save" : "Turn on"}
        </button>
        {digest.enabled && (
          <button type="button" className="super-button super-button--quiet" disabled={isLoading} onClick={() => save({ ...values, enabled: false })}>
            Turn off
          </button>
        )}
        {digest.to.length > 0 && (
          <button
            type="button"
            className="super-link"
            disabled={sending}
            onClick={async () => {
              setError("");
              setDone("");
              try {
                const out = await sendNow().unwrap();
                setDone(`Sent to ${num(out.sent)} ${out.sent === 1 ? "address" : "addresses"}.`);
              } catch (err) {
                setError(messageOf(err, "It was not sent. Try again."));
              }
            }}
          >
            Send one now
          </button>
        )}
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Announcements (its own page)
// ---------------------------------------------------------------------------

function SuperAnnouncements() {
  const { data, isLoading, isError } = useGetSuperAnnouncementsQuery();
  const { data: countries = [] } = useGetCountriesQuery();
  const [create, { isLoading: sending }] = useCreateAnnouncementMutation();
  const [end] = useEndAnnouncementMutation();
  const [form, setForm] = useState({ title: "", body: "", tone: "info", countries: [], days: "7" });
  const [error, setError] = useState("");
  const nameOf = (code) => countryName(countries.find((c) => c.code === code)) || code;
  const toggle = (code) =>
    setForm({ ...form, countries: form.countries.includes(code) ? form.countries.filter((c) => c !== code) : [...form.countries, code] });

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Announcements</h1>
          <p className="super-dim">
            A message from head office to the staff of some or all countries. It shows at the top of their admin until
            it ends or you take it down.
          </p>
        </div>
      </div>

      <section className="super-card">
        <h2>Write an announcement</h2>
        {error && <p className="super-error">{error}</p>}
        <form
          className="super-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              await create({ ...form, days: form.days === "" ? null : Number(form.days) }).unwrap();
              setForm({ ...form, title: "", body: "" });
            } catch (err) {
              setError(messageOf(err, "It was not sent. Try again."));
            }
          }}
        >
          <label className="super-form-wide">
            Title
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} placeholder="New receipt layout from Monday" required />
          </label>
          <label className="super-form-wide">
            More, if needed
            <input value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} maxLength={1000} placeholder="One or two sentences" />
          </label>
          <div className="super-form-wide">
            <span className="super-form-legend">Who sees it</span>
            <div className="super-period" role="group" aria-label="Countries">
              <button type="button" className={`super-chip${form.countries.length === 0 ? " is-on" : ""}`} aria-pressed={form.countries.length === 0} onClick={() => setForm({ ...form, countries: [] })}>
                Every country
              </button>
              {countries.map((c) => (
                <button key={c.code} type="button" className={`super-chip${form.countries.includes(c.code) ? " is-on" : ""}`} aria-pressed={form.countries.includes(c.code)} onClick={() => toggle(c.code)}>
                  {countryName(c)}
                </button>
              ))}
            </div>
          </div>
          <label>
            How it looks
            <select value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })}>
              <option value="info">For information</option>
              <option value="important">Important</option>
            </select>
          </label>
          <label>
            Show it for
            <select value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })}>
              <option value="1">1 day</option>
              <option value="3">3 days</option>
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="">Until I take it down</option>
            </select>
          </label>
          <button type="submit" className="super-button" disabled={sending}>
            Send
          </button>
        </form>
      </section>

      <section className="super-card">
        <h2>Sent</h2>
        {isLoading && <p className="super-dim">Loading…</p>}
        {isError && <p className="super-error">The list could not be loaded. Try again.</p>}
        {data && data.announcements.length === 0 && <p className="super-dim">Nothing has been sent yet.</p>}
        {data && data.announcements.length > 0 && (
          <div className="super-table-wrap">
            <table className="super-table super-table--plain">
              <thead>
                <tr>
                  <th scope="col">Announcement</th>
                  <th scope="col">Who sees it</th>
                  <th scope="col">Sent</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="super-visually-hidden">Take down</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.announcements.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">
                      {a.title}
                      {a.tone === "important" && <span className="super-pill super-pill--launching">Important</span>}
                      {a.body && <span className="super-dim super-block">{a.body}</span>}
                    </th>
                    <td>{a.countries.length ? a.countries.map(nameOf).join(", ") : "Every country"}</td>
                    <td>
                      {dateOf(a.at)}
                      {a.by && <span className="super-dim"> by {a.by}</span>}
                    </td>
                    <td>{a.active ? (a.ends_at ? `Showing until ${dateOf(a.ends_at)}` : "Showing") : "Ended"}</td>
                    <td>
                      {a.active && (
                        <button
                          type="button"
                          className="super-link"
                          onClick={() => {
                            if (window.confirm(`Take down "${a.title}"?`)) end(a.id);
                          }}
                        >
                          Take down
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default SuperAnnouncements;
