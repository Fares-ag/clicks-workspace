import React, { useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  useCloseStaleJobsMutation,
  useCreateNoteMutation,
  useCreateTaskMutation,
  useGetStaleCountQuery,
  useGetSuperAlertsQuery,
  useGetSuperBusinessQuery,
  useGetSuperCareQuery,
  useGetSuperDispatchersQuery,
  useGetSuperFinancialsQuery,
  useGetSuperHealthQuery,
  useGetSuperLaunchQuery,
  useGetSuperNotesQuery,
  useGetSuperOdditiesQuery,
  useGetSuperOverviewQuery,
  useGetSuperTasksQuery,
  useGetSuperWinBackQuery,
  useGetSuperWorkforceQuery,
  useGetSuperZonesQuery,
  useRemoveNoteMutation,
  useRemoveTaskMutation,
  useUpdateTaskMutation,
} from "../../store/superInsightsApi";
import { useGetCountriesQuery } from "../../store/countryApi";
import { Change, Money, PeriodPicker, Tile, minutes, num, percent, thisMonth, usd, useOpenCountry, usePeriod } from "./superKit";
import { countryName } from "../../utils/market";

/**
 * Head office: the lists to keep an eye on (complaints, health, odd
 * patterns, zones, people, business accounts), the things it follows up
 * (tasks, notes on the charts), one page per country, and how every number
 * is counted.
 */
const dateOf = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–";
const messageOf = (err, fallback) => err?.data?.message || fallback;
const SHOWN = 8;

/** A plain table from a list of columns: { title, cell(row) }. Long lists fold. */
function Rows({ columns, rows, empty = "Nothing here.", keyOf = (r, i) => r.id || i }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="super-dim">{empty}</p>;
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <>
      <div className="super-table-wrap">
        <table className="super-table super-table--plain super-table--tight">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.title} scope="col">
                  {c.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr key={keyOf(row, i)}>
                {columns.map((c, n) => (n === 0 ? <th key={c.title} scope="row">{c.cell(row)}</th> : <td key={c.title}>{c.cell(row)}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > SHOWN && (
        <button type="button" className="super-link" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${num(rows.length)}`}
        </button>
      )}
    </>
  );
}

/** A card that loads something per country and draws each country with `children(country)`. */
function PerCountry({ title, note, query, children, action }) {
  const { data, isLoading, isError } = query;
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>{title}</h2>
          {note && <p className="super-dim">{note}</p>}
        </div>
        {action}
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">This could not be loaded. Try again.</p>}
      {data && (
        <div className="super-lists">
          {data.countries.map((c) => (
            <div key={c.code}>
              <h3>{c.name}</h3>
              {children(c, data)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Customers page: complaints, business accounts, customers going quiet
// ---------------------------------------------------------------------------

export function CareCard({ period }) {
  const query = useGetSuperCareQuery(period);
  return (
    <PerCountry title="Complaints, low ratings and refunds" note="Each one, newest first, in the period." query={query}>
      {(c) => (
        <>
          <h4 className="super-sub">Complaints ({num(c.complaints.length)}, {num(c.complaints_open)} still open)</h4>
          <Rows
            empty="No complaints in this period."
            rows={c.complaints}
            columns={[
              { title: "When", cell: (r) => dateOf(r.at) },
              { title: "Who", cell: (r) => r.who || "–" },
              { title: "About", cell: (r) => r.about || "–" },
              { title: "What they said", cell: (r) => r.text || "–" },
              { title: "Job", cell: (r) => r.job || "–" },
              { title: "Status", cell: (r) => (r.open ? <span className="super-pill super-pill--paused">Open</span> : "Closed") },
            ]}
          />
          <h4 className="super-sub">Ratings of 1 or 2 ({num(c.low_ratings.length)})</h4>
          <Rows
            empty="No low ratings in this period."
            rows={c.low_ratings}
            columns={[
              { title: "When", cell: (r) => dateOf(r.at) },
              { title: "Customer", cell: (r) => r.customer || "–" },
              { title: "Rating", cell: (r) => `${r.rating} of 5` },
              { title: "What they said", cell: (r) => r.text || "–" },
              { title: "Service", cell: (r) => r.service || "–" },
              { title: "Technician", cell: (r) => r.technician || "–" },
            ]}
          />
          <h4 className="super-sub">
            Refunds ({num(c.refunds.length)}; {c.refunded.currency} {num(c.refunded.amount)} paid back)
          </h4>
          <Rows
            empty="No refunds in this period."
            rows={c.refunds}
            columns={[
              { title: "When", cell: (r) => dateOf(r.at) },
              { title: "Customer", cell: (r) => r.customer || "–" },
              { title: "Amount", cell: (r) => <Money value={r.amount} /> },
              { title: "Why", cell: (r) => r.reason || "–" },
              { title: "Job", cell: (r) => r.job || (r.kind === "membership" ? "A package" : "–") },
              { title: "Status", cell: (r) => r.status },
            ]}
          />
        </>
      )}
    </PerCountry>
  );
}

export function BusinessCard({ period }) {
  const query = useGetSuperBusinessQuery(period);
  return (
    <PerCountry
      title="Business accounts"
      note="What each business brought in the period, and what it owes for finished jobs, whenever they were done."
      query={query}
      action={query.data && <strong className="super-cost-total">{usd(query.data.total.owed_usd)} owed</strong>}
    >
      {(c) => (
        <Rows
          empty="No business accounts here."
          rows={c.accounts}
          columns={[
            { title: "Business", cell: (r) => <>{r.name}{!r.active && <span className="super-dim"> (switched off)</span>}</> },
            { title: "Jobs in the period", cell: (r) => num(r.jobs) },
            { title: "Revenue", cell: (r) => <Money value={r.revenue} /> },
            { title: "Owes", cell: (r) => (r.unpaid_jobs ? <Money value={r.owes} /> : "Nothing") },
            { title: "Unpaid jobs", cell: (r) => num(r.unpaid_jobs) },
            { title: "Oldest unpaid", cell: (r) => (r.oldest_unpaid_days == null ? "–" : `${num(r.oldest_unpaid_days)} days`) },
          ]}
        />
      )}
    </PerCountry>
  );
}

export function WinBackCard() {
  const query = useGetSuperWinBackQuery({});
  return (
    <PerCountry
      title="Customers going quiet"
      note="People who had two jobs or more and none in the last 60 days, the biggest spenders first. A list to call."
      query={query}
    >
      {(c) => (
        <>
          <p className="super-dim">
            {num(c.people)} {c.people === 1 ? "customer" : "customers"}, who spent {c.spent.currency} {num(c.spent.amount)} in all.
          </p>
          <Rows
            empty="Nobody has gone quiet."
            keyOf={(r) => r.phone}
            rows={c.list}
            columns={[
              { title: "Customer", cell: (r) => r.name || "–" },
              { title: "Phone", cell: (r) => r.phone },
              { title: "Jobs", cell: (r) => num(r.jobs) },
              { title: "Spent", cell: (r) => <Money value={r.spent} /> },
              { title: "Last job", cell: (r) => <>{dateOf(r.last)} <span className="super-dim">({num(r.days)} days ago)</span></> },
            ]}
          />
        </>
      )}
    </PerCountry>
  );
}

// ---------------------------------------------------------------------------
// Operations page: zones, people, dispatchers, odd patterns, closing stale jobs
// ---------------------------------------------------------------------------

export function ZonesCard({ period }) {
  const query = useGetSuperZonesQuery(period);
  return (
    <PerCountry title="Zone by zone" note="Each published zone's own jobs in the period: the cities inside a country." query={query}>
      {(c) =>
        c.zones.length === 0 ? (
          <p className="super-dim">No zone is published here, so there is nothing to split by.</p>
        ) : (
          <>
            <Rows
              rows={c.zones}
              columns={[
                { title: "Zone", cell: (r) => r.name },
                { title: "Jobs", cell: (r) => (r.unreadable ? "Shape could not be read" : num(r.jobs)) },
                { title: "Completed", cell: (r) => num(r.completed) },
                { title: "Cancelled", cell: (r) => percent(r.cancel_rate) },
                { title: "Revenue", cell: (r) => <Money value={r.revenue} /> },
                { title: "Average job", cell: (r) => <Money value={r.average_job} /> },
                { title: "To arrive", cell: (r) => minutes(r.minutes_to_arrive) },
              ]}
            />
            {c.outside_or_unplaced > 0 && (
              <p className="super-note">{num(c.outside_or_unplaced)} of {num(c.jobs)} jobs sit outside every zone or have no place recorded.</p>
            )}
          </>
        )
      }
    </PerCountry>
  );
}

export function WorkforceCard({ period }) {
  const query = useGetSuperWorkforceQuery(period);
  return (
    <PerCountry title="Technicians: hiring, skills and papers" note="Who is waiting to be approved, where skills are short against what customers asked for, and what expires within 30 days." query={query}>
      {(c) => (
        <>
          <p className="super-dim">
            {num(c.hiring.active)} working, {num(c.hiring.waiting)} waiting to be approved, {num(c.hiring.refused)} refused.
          </p>
          {c.hiring.oldest.length > 0 && (
            <>
              <h4 className="super-sub">Waiting to be approved</h4>
              <Rows rows={c.hiring.oldest} columns={[{ title: "Name", cell: (r) => r.name }, { title: "Applied", cell: (r) => dateOf(r.since) }, { title: "Waiting", cell: (r) => `${num(r.days)} days` }]} />
            </>
          )}
          <h4 className="super-sub">Skills against demand</h4>
          <Rows
            empty="No technicians and no jobs in this period."
            keyOf={(r) => r.service}
            rows={c.cover}
            columns={[
              { title: "Service", cell: (r) => <>{r.service}{r.nobody && <span className="super-pill super-pill--paused">Nobody trained</span>}</> },
              { title: "Technicians trained", cell: (r) => num(r.technicians) },
              { title: "Jobs asked for", cell: (r) => num(r.jobs) },
              { title: "Jobs per technician", cell: (r) => (r.jobs_per_technician == null ? "–" : num(r.jobs_per_technician, 1)) },
            ]}
          />
          <h4 className="super-sub">Papers expiring within 30 days ({num(c.expiring.length)})</h4>
          <Rows
            empty="Nothing expires in the next 30 days."
            keyOf={(r, i) => `${r.who}-${r.what}-${i}`}
            rows={c.expiring}
            columns={[
              { title: "Who or what", cell: (r) => r.who },
              { title: "Paper", cell: (r) => r.what },
              { title: "Expires", cell: (r) => dateOf(r.on) },
              { title: "", cell: (r) => (r.expired ? <span className="super-pill super-pill--paused">Expired {num(-r.days)} days ago</span> : `In ${num(r.days)} days`) },
            ]}
          />
        </>
      )}
    </PerCountry>
  );
}

export function DispatchersCard({ period }) {
  const query = useGetSuperDispatchersQuery(period);
  return (
    <PerCountry title="Dispatchers" note="How fast each person takes an SOS, from the request arriving to someone picking it up." query={query}>
      {(c) => (
        <>
          <p className="super-dim">
            {num(c.sos_taken)} SOS taken{c.minutes_to_take != null ? `, after ${minutes(c.minutes_to_take)} on average` : ""}.
          </p>
          <Rows
            empty="No SOS was taken in this period."
            rows={c.people}
            columns={[
              { title: "Person", cell: (r) => <>{r.name}{r.role && <span className="super-dim"> · {r.role}</span>}</> },
              { title: "SOS taken", cell: (r) => num(r.taken) },
              { title: "Time to take, average", cell: (r) => minutes(r.minutes_to_take) },
              { title: "Slowest", cell: (r) => minutes(r.slowest_minutes) },
            ]}
          />
        </>
      )}
    </PerCountry>
  );
}

const PRICE_WHY = {
  below_limit: (r) => `Below the lowest price (${r.limit.currency} ${num(r.limit.amount)})`,
  above_limit: (r) => `Above the highest price (${r.limit.currency} ${num(r.limit.amount)})`,
  far_below_usual: (r) => `Far below the usual ${r.usual.currency} ${num(r.usual.amount)}`,
  far_above_usual: (r) => `Far above the usual ${r.usual.currency} ${num(r.usual.amount)}`,
};

export function OdditiesCard({ period }) {
  const query = useGetSuperOdditiesQuery(period);
  return (
    <PerCountry
      title="Worth a second look"
      note="Jobs priced outside the limits set for the country (or, where none is set, far from what the service usually costs there), jobs finished within three minutes of starting, and technicians who cancel a lot. None of these is proof of anything; each is a reason to ask."
      query={query}
    >
      {(c) => (
        <>
          <h4 className="super-sub">
            Unusual prices ({num(c.priced_total)}){c.limits_set === 0 && <span className="super-dim"> · no price limits are set here; set them on the Countries page</span>}
          </h4>
          <Rows
            empty="No completed job stands out by price."
            rows={c.priced}
            columns={[
              { title: "When", cell: (r) => dateOf(r.at) },
              { title: "Job", cell: (r) => r.job },
              { title: "Service", cell: (r) => r.service },
              { title: "Price", cell: (r) => <Money value={r.price} /> },
              { title: "Why it is listed", cell: (r) => (PRICE_WHY[r.kind] ? PRICE_WHY[r.kind](r) : r.kind) },
              { title: "Paid by", cell: (r) => r.paid_by || "–" },
              { title: "Technician", cell: (r) => r.technician || "–" },
            ]}
          />
          <h4 className="super-sub">Finished within three minutes ({num(c.fast.length)})</h4>
          <Rows
            empty="No job was finished that fast."
            rows={c.fast}
            columns={[
              { title: "When", cell: (r) => dateOf(r.at) },
              { title: "Job", cell: (r) => r.job },
              { title: "Service", cell: (r) => r.service },
              { title: "Took", cell: (r) => `${num(r.seconds)} seconds` },
              { title: "Price", cell: (r) => <Money value={r.price} /> },
              { title: "Technician", cell: (r) => r.technician || "–" },
            ]}
          />
          <h4 className="super-sub">Technicians who cancelled one job in five or more ({num(c.cancellers.length)})</h4>
          <Rows
            empty="Nobody stands out."
            rows={c.cancellers}
            columns={[
              { title: "Technician", cell: (r) => r.name },
              { title: "Jobs given", cell: (r) => num(r.given) },
              { title: "Cancelled by them", cell: (r) => num(r.cancelled) },
              { title: "Share", cell: (r) => percent(r.share) },
            ]}
          />
        </>
      )}
    </PerCountry>
  );
}

/** "Close them" for one country's jobs left under way. Asks twice, and says what it will not touch. */
export function CloseStaleJobs({ code, name }) {
  const [days, setDays] = useState(30);
  const { data, refetch } = useGetStaleCountQuery({ code, days });
  const [closeJobs, { isLoading }] = useCloseStaleJobsMutation();
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  if (!data) return null;
  return (
    <div className="super-close-stale">
      <label>
        Untouched for
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 14, 30, 60, 90].map((d) => (
            <option key={d} value={d}>
              {d} days or more
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="super-button super-button--quiet"
        disabled={isLoading || data.to_close === 0}
        onClick={async () => {
          setError("");
          setSaid("");
          const ok = window.confirm(
            `Close ${data.to_close} jobs in ${name} that have been left under way and untouched for ${data.days} days or more?\n\nThey will be marked as cancelled by head office. Nobody is messaged. This cannot be undone in one step.`
          );
          if (!ok) return;
          try {
            const out = await closeJobs({ code, days: data.days, expect: data.to_close }).unwrap();
            setSaid(`${num(out.closed)} ${out.closed === 1 ? "job" : "jobs"} closed.`);
            refetch();
          } catch (err) {
            setError(messageOf(err, "The jobs were not closed. Try again."));
            refetch();
          }
        }}
      >
        Close {num(data.to_close)} of them
      </button>
      {data.paid_left > 0 && (
        <span className="super-dim">
          {num(data.paid_left)} more {data.paid_left === 1 ? "was" : "were"} paid for and {data.paid_left === 1 ? "is" : "are"} left for a person to decide.
        </span>
      )}
      {said && <span className="super-fine">{said}</span>}
      {error && <span className="super-error">{error}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview: notes on the days
// ---------------------------------------------------------------------------

export function ChartNotes({ period }) {
  const { data } = useGetSuperNotesQuery({ from: period.from, to: period.to });
  const [create, { isLoading }] = useCreateNoteMutation();
  const [remove] = useRemoveNoteMutation();
  const [form, setForm] = useState({ day: period.to, text: "" });
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const notes = data?.notes || [];
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Notes on these days</h2>
          <p className="super-dim">Write down what happened on a day (a price change, a holiday, an outage) so a rise or a dip is explained later.</p>
        </div>
        <button type="button" className="super-link" onClick={() => setOpen((v) => !v)}>
          {open ? "Close" : "Add a note"}
        </button>
      </header>
      {error && <p className="super-error">{error}</p>}
      {open && (
        <form
          className="super-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              await create(form).unwrap();
              setForm({ ...form, text: "" });
              setOpen(false);
            } catch (err) {
              setError(messageOf(err, "The note was not added. Try again."));
            }
          }}
        >
          <label>
            Day
            <input type="date" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} required />
          </label>
          <label className="super-form-wide">
            What happened
            <input value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} maxLength={140} placeholder="Battery price raised" required />
          </label>
          <button type="submit" className="super-button" disabled={isLoading}>
            Save
          </button>
        </form>
      )}
      {notes.length === 0 ? (
        <p className="super-dim">No notes for these days.</p>
      ) : (
        <ul className="super-notes">
          {notes.map((n) => (
            <li key={n.id}>
              <strong>{dateOf(n.day)}</strong>
              <span>
                {n.text}
                {n.by && <span className="super-dim"> · {n.by}</span>}
              </span>
              <button type="button" className="super-link" onClick={() => remove(n.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Financials: fees, tax and last year
// ---------------------------------------------------------------------------

export function FeesTaxCard({ countries, month }) {
  const lastYear = countries[0]?.year_ago?.month;
  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Last year, head-office fee and tax</h2>
          <p className="super-dim">
            {month} against {lastYear || "the same month last year"}; what each country owes head office; and the tax inside its revenue (prices are taken to include tax). Fee and tax are set on each country's card.
          </p>
        </div>
      </header>
      <div className="super-table-wrap">
        <table className="super-table super-table--plain">
          <thead>
            <tr>
              <th scope="col">Country</th>
              <th scope="col">Revenue, same month last year</th>
              <th scope="col">Against last year</th>
              <th scope="col">Head-office fee</th>
              <th scope="col">Tax inside revenue</th>
              <th scope="col">Revenue before tax</th>
            </tr>
          </thead>
          <tbody>
            {countries.map((c) => (
              <tr key={c.code}>
                <th scope="row">{c.name}</th>
                <td>{c.year_ago.jobs ? <Money value={c.year_ago.revenue} /> : <span className="super-dim">No jobs then</span>}</td>
                <td>{c.year_ago.revenue_change == null ? <span className="super-dim">–</span> : <Change value={c.year_ago.revenue_change} />}</td>
                <td>
                  {c.head_office_fee ? (
                    <>
                      <Money value={c.head_office_fee.due} />
                      <span className="super-dim super-block">{num(c.head_office_fee.percent, 2)}% of revenue</span>
                    </>
                  ) : (
                    <span className="super-dim">No fee set</span>
                  )}
                </td>
                <td>
                  {c.tax ? (
                    <>
                      <Money value={c.tax.within_revenue} />
                      <span className="super-dim super-block">
                        {c.tax.name} {num(c.tax.percent, 2)}%{c.tax.registration_number ? ` · ${c.tax.registration_number}` : ""}
                      </span>
                    </>
                  ) : (
                    <span className="super-dim">No tax set</span>
                  )}
                </td>
                <td>{c.tax ? <Money value={c.tax.revenue_before_tax} /> : <span className="super-dim">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// System health (its own page)
// ---------------------------------------------------------------------------

export function SuperHealth() {
  const { data, isLoading, isError, refetch } = useGetSuperHealthQuery(undefined, { pollingInterval: 60000 });
  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>System health</h1>
          <p className="super-dim">Whether the machinery works in each country: sign-in codes, card payments, messages, and the technician app.</p>
        </div>
        <button type="button" className="super-button super-button--quiet" onClick={() => refetch()}>
          Check now
        </button>
      </div>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">This could not be loaded. Try again.</p>}
      {data && (
        <>
          <div className="super-tiles">
            <Tile tone="hero" label="Server" value="Running" sub={`Since ${new Date(data.server.started_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`} />
            <Tile label="Messages that failed" value={num(data.server.messages_failed)} sub={data.server.messages_failed ? "See Failed Events in a country's admin" : "None"} />
            <Tile label="Messages waiting over 10 minutes" value={num(data.server.messages_waiting_long)} sub={data.server.messages_waiting_long ? "The sender may be stuck" : "None"} />
            <Tile label="Mail account" value={data.server.mail_ready ? "Set up" : "Not set up"} sub={data.server.mail_ready ? "Emails can be sent" : "No email can be sent yet"} />
          </div>
          <section className="super-card">
            <header>
              <div>
                <h2>Country by country</h2>
                <p className="super-dim">
                  Sign-in codes are counted over the last day; someone asking for a code three times or more usually means it did not arrive. Card payments are counted over the last 7 days.
                </p>
              </div>
            </header>
            <div className="super-table-wrap">
              <table className="super-table super-table--plain">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col">Sign-in codes sent</th>
                    <th scope="col">Asked three times or more</th>
                    <th scope="col">Card payments</th>
                    <th scope="col">Paid</th>
                    <th scope="col">Last job made</th>
                    <th scope="col">Technician app versions in use</th>
                  </tr>
                </thead>
                <tbody>
                  {data.countries.map((c) => (
                    <tr key={c.code}>
                      <th scope="row">
                        {c.name}
                        {!c.open && <span className="super-dim"> (not open)</span>}
                      </th>
                      <td>
                        {num(c.sign_in_codes.sends)}
                        <span className="super-dim super-block">to {num(c.sign_in_codes.phones)} phones, {c.sign_in_codes.calling_code}</span>
                      </td>
                      <td>
                        {num(c.sign_in_codes.asked_again)}
                        {c.sign_in_codes.phones > 0 && <span className="super-dim"> ({percent(c.sign_in_codes.asked_again_share)})</span>}
                        {c.sign_in_codes.asked_again_share >= 20 && c.sign_in_codes.phones >= 5 && <span className="super-pill super-pill--paused">Look at this</span>}
                      </td>
                      <td>{c.card_payments.adapter === "cash_only" ? <span className="super-dim">Cash only here</span> : `${num(c.card_payments.attempts)} tried`}</td>
                      <td>
                        {c.card_payments.attempts ? (
                          <>
                            {percent(c.card_payments.paid_share)}
                            <span className="super-dim super-block">
                              {num(c.card_payments.failed)} failed, {num(c.card_payments.abandoned)} not finished
                            </span>
                          </>
                        ) : (
                          <span className="super-dim">–</span>
                        )}
                      </td>
                      <td>
                        {c.last_job_at ? (
                          <>
                            {new Date(c.last_job_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                            {c.open && c.hours_since_last_job >= 6 && <span className="super-pill super-pill--paused">{num(c.hours_since_last_job)} hours ago</span>}
                          </>
                        ) : (
                          <span className="super-dim">None yet</span>
                        )}
                      </td>
                      <td>{c.technician_app.length ? c.technician_app.map((a) => `${a.version} (${num(a.technicians)})`).join(", ") : <span className="super-dim">Not recorded</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="super-note">
              Checked {new Date(data.at).toLocaleTimeString("en-GB")}. Whether a code actually reached a phone is not recorded, so repeat requests stand in for it. Server errors are in Sentry, not here.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tasks (its own page; alerts can be turned into one)
// ---------------------------------------------------------------------------

export function MakeTask({ alert }) {
  const [create, { isLoading }] = useCreateTaskMutation();
  const [done, setDone] = useState(false);
  if (done) return <Link className="super-link" to="/tasks">In the tasks</Link>;
  return (
    <button
      type="button"
      className="super-link"
      disabled={isLoading}
      onClick={async () => {
        try {
          await create({ title: `${alert.country_name}: ${alert.title}`, note: alert.detail || "", country: alert.country, kind: alert.kind }).unwrap();
          setDone(true);
        } catch {
          /* the Tasks page says what is wrong */
        }
      }}
    >
      Make it a task
    </button>
  );
}

export function SuperTasks() {
  const { data, isLoading, isError } = useGetSuperTasksQuery({});
  const { data: countries = [] } = useGetCountriesQuery();
  const [create, { isLoading: adding }] = useCreateTaskMutation();
  const [update] = useUpdateTaskMutation();
  const [remove] = useRemoveTaskMutation();
  const [form, setForm] = useState({ title: "", country: "", owner_name: "", due: "" });
  const [error, setError] = useState("");
  const nameOf = (code) => countryName(countries.find((c) => c.code === code)) || code;
  const tasks = data?.tasks || [];
  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Tasks</h1>
          <p className="super-dim">What head office is following up. An alert can be turned into a task on the Alerts page.</p>
        </div>
      </div>
      {data && (
        <div className="super-tiles">
          <Tile tone="hero" label="Open" value={num(data.counts.open)} sub={`${num(tasks.length - data.counts.open)} done`} />
          <Tile label="Late" value={num(data.counts.late)} sub={data.counts.late ? "Past the day they were due" : "None"} />
        </div>
      )}
      <section className="super-card">
        <h2>Add a task</h2>
        {error && <p className="super-error">{error}</p>}
        <form
          className="super-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              await create({ ...form, country: form.country || null, due: form.due || null }).unwrap();
              setForm({ ...form, title: "" });
            } catch (err) {
              setError(messageOf(err, "The task was not added. Try again."));
            }
          }}
        >
          <label className="super-form-wide">
            What needs doing
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={160} placeholder="Name a GM for Egypt" required />
          </label>
          <label>
            Country
            <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
              <option value="">All or none</option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {countryName(c)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Who
            <input value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} maxLength={120} placeholder="A name" />
          </label>
          <label>
            Due
            <input type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
          </label>
          <button type="submit" className="super-button" disabled={adding}>
            Add
          </button>
        </form>
      </section>
      <section className="super-card">
        <h2>All tasks</h2>
        {isLoading && <p className="super-dim">Loading…</p>}
        {isError && <p className="super-error">The tasks could not be loaded. Try again.</p>}
        {data && tasks.length === 0 && <p className="super-dim">No tasks yet.</p>}
        {tasks.length > 0 && (
          <div className="super-table-wrap">
            <table className="super-table super-table--plain">
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Country</th>
                  <th scope="col">Who</th>
                  <th scope="col">Due</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="super-visually-hidden">Change</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id} className={t.done ? "is-done" : ""}>
                    <th scope="row">
                      {t.title}
                      {t.note && <span className="super-dim super-block">{t.note}</span>}
                    </th>
                    <td>{t.country ? nameOf(t.country) : "–"}</td>
                    <td>{t.owner || <span className="super-dim">Nobody yet</span>}</td>
                    <td>
                      {t.due ? dateOf(t.due) : "–"}
                      {t.late && <span className="super-pill super-pill--paused">Late</span>}
                    </td>
                    <td>{t.done ? `Done${t.done_by ? ` by ${t.done_by}` : ""}, ${dateOf(t.done_at)}` : "Open"}</td>
                    <td>
                      <span className="super-people-acts">
                        <button type="button" className="super-link" onClick={() => update({ id: t.id, done: !t.done })}>
                          {t.done ? "Open it again" : "Mark done"}
                        </button>
                        <button
                          type="button"
                          className="super-link"
                          onClick={() => {
                            if (window.confirm(`Remove "${t.title}"?`)) remove(t.id);
                          }}
                        >
                          Remove
                        </button>
                      </span>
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

// ---------------------------------------------------------------------------
// One page per country, with the GM's scorecard
// ---------------------------------------------------------------------------

function ScoreLine({ label, target, actual, good, format = (v) => num(v) }) {
  const state = target == null || actual == null ? "none" : good ? "good" : "bad";
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{target == null ? <span className="super-dim">No target</span> : format(target)}</td>
      <td>{actual == null ? "–" : format(actual)}</td>
      <td>
        {state === "none" ? <span className="super-dim">–</span> : state === "good" ? <span className="super-pill super-pill--live">On target</span> : <span className="super-pill super-pill--paused">Behind</span>}
      </td>
    </tr>
  );
}

export function SuperCountryPage() {
  const { code: raw } = useParams();
  const code = String(raw || "").toUpperCase();
  const periodState = usePeriod("30");
  const month = thisMonth();
  const today = new Date().toISOString().slice(0, 10);
  const { data: overview } = useGetSuperOverviewQuery({ ...periodState.period, countries: code });
  const { data: todays } = useGetSuperOverviewQuery({ from: today, to: today, countries: code });
  const { data: money } = useGetSuperFinancialsQuery({ month, countries: code });
  const { data: launch } = useGetSuperLaunchQuery({});
  const { data: alerts } = useGetSuperAlertsQuery();
  const { data: tasks } = useGetSuperTasksQuery({ country: code });
  const { data: countries = [] } = useGetCountriesQuery();
  const { open, error } = useOpenCountry();
  const country = countries.find((c) => c.code === code);
  const o = overview?.countries?.[0];
  const t = todays?.countries?.[0];
  const f = money?.countries?.[0];
  const checklist = launch?.countries?.find((c) => c.code === code);
  const mine = (alerts?.alerts || []).filter((a) => a.country === code);
  const openTasks = (tasks?.tasks || []).filter((x) => !x.done);
  if (countries.length && !country) return <div className="super-page"><p className="super-error">There is no country with the code {code}.</p></div>;
  const name = country ? countryName(country) : code;
  const targets = country?.targets || {};
  const gm = (checklist?.steps || []).find((s) => s.key === "gm");

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>{name}</h1>
          <p className="super-dim">
            Everything about {name} in one place. {country ? `${country.currency}, ${country.timezone}.` : ""} {country && !country.active ? "Not open yet." : ""}
          </p>
        </div>
        <div className="super-actions">
          <PeriodPicker state={periodState} />
          <button type="button" className="super-button" onClick={() => open(code, "/dashboard")}>
            Open {name}'s admin
          </button>
        </div>
      </div>
      {error && <p className="super-error">{error}</p>}
      {o && (
        <div className="super-tiles">
          <Tile tone="hero" label="Revenue in the period" value={`${o.revenue.currency} ${num(o.revenue.amount)}`} sub={o.revenue.usd != null ? usd(o.revenue.usd) : "No dollar rate"} />
          <Tile label="Jobs" value={num(o.jobs)} sub={<Change value={o.changes?.jobs} />} />
          <Tile label="Completed" value={num(o.completed)} sub={percent(o.completion_rate)} />
          <Tile label="Cancelled" value={percent(o.cancel_rate)} sub={`${num(o.cancelled)} jobs`} />
          <Tile label="To arrive" value={minutes(o.minutes_to_arrive)} sub={`To assign ${minutes(o.minutes_to_assign)}`} />
          <Tile label="Needs attention" value={num(mine.length)} sub={<Link className="super-link" to="/alerts">See the alerts</Link>} />
        </div>
      )}

      <section className="super-card">
        <header>
          <div>
            <h2>Scorecard</h2>
            <p className="super-dim">
              {gm?.done ? "The Country GM's month so far and today, against the targets head office set." : "Nobody is named as running this country yet. The month so far and today, against the targets head office set."}
            </p>
          </div>
          <Link className="super-link" to="/countries">Change the targets</Link>
        </header>
        <div className="super-table-wrap">
          <table className="super-table super-table--plain">
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col">Target</th>
                <th scope="col">Actual</th>
                <th scope="col">Standing</th>
              </tr>
            </thead>
            <tbody>
              <ScoreLine
                label={`Revenue this month, ${country?.currency || ""}`}
                target={targets.monthlyRevenue ?? null}
                actual={f ? f.revenue.amount : null}
                good={f && targets.monthlyRevenue != null ? (f.target?.forecast_reached ?? f.target?.revenue_reached ?? 0) >= 100 : false}
              />
              <ScoreLine label="Completed jobs this month" target={targets.monthlyJobs ?? null} actual={f ? f.jobs : null} good={f && targets.monthlyJobs != null ? (f.target?.jobs_forecast_reached ?? (f.jobs / targets.monthlyJobs) * 100) >= 100 : false} />
              <ScoreLine label="Minutes to assign, today" target={targets.assignMinutes ?? null} actual={t ? t.minutes_to_assign : null} good={t && t.minutes_to_assign != null && targets.assignMinutes != null ? t.minutes_to_assign <= targets.assignMinutes : false} format={(v) => num(v, 1)} />
              <ScoreLine label="Minutes to arrive, today" target={targets.arriveMinutes ?? null} actual={t ? t.minutes_to_arrive : null} good={t && t.minutes_to_arrive != null && targets.arriveMinutes != null ? t.minutes_to_arrive <= targets.arriveMinutes : false} format={(v) => num(v, 1)} />
            </tbody>
          </table>
        </div>
        <p className="super-note">Month targets count as on target when the month is heading to reach them, not only once it has.</p>
      </section>

      <div className="super-grid-2">
        <section className="super-card">
          <header>
            <div>
              <h2>This month's money</h2>
            </div>
            <Link className="super-link" to="/financials">Financials</Link>
          </header>
          {f ? (
            <dl className="super-facts">
              <dt>Revenue</dt>
              <dd><Money value={f.revenue} /></dd>
              <dt>Gross profit</dt>
              <dd><Money value={f.gross_profit} /></dd>
              <dt>Running costs</dt>
              <dd><Money value={f.running_costs} /></dd>
              <dt>Profit</dt>
              <dd><Money value={f.profit} /></dd>
              <dt>Same month last year</dt>
              <dd>{f.year_ago.jobs ? <Money value={f.year_ago.revenue} /> : "No jobs then"}</dd>
              {f.head_office_fee && (
                <>
                  <dt>Head-office fee, {num(f.head_office_fee.percent, 2)}%</dt>
                  <dd><Money value={f.head_office_fee.due} /></dd>
                </>
              )}
              {f.tax && (
                <>
                  <dt>{f.tax.name} inside revenue, {num(f.tax.percent, 2)}%</dt>
                  <dd><Money value={f.tax.within_revenue} /></dd>
                </>
              )}
            </dl>
          ) : (
            <p className="super-dim">Loading…</p>
          )}
        </section>
        <section className="super-card">
          <header>
            <div>
              <h2>Getting ready and following up</h2>
            </div>
            <Link className="super-link" to="/tasks">Tasks</Link>
          </header>
          {checklist && (
            <p>
              <strong>{checklist.done === checklist.total ? "Everything is in place." : `${checklist.done} of ${checklist.total} steps done.`}</strong>
              {checklist.next ? ` Next: ${checklist.next.charAt(0).toLowerCase()}${checklist.next.slice(1)}.` : ""}
            </p>
          )}
          <h4 className="super-sub">Alerts ({num(mine.length)})</h4>
          {mine.length === 0 ? <p className="super-dim">Nothing needs attention.</p> : <ul className="super-plain-list">{mine.map((a, i) => <li key={`${a.kind}-${i}`}>{a.title}{a.detail ? <span className="super-dim"> · {a.detail}</span> : null}</li>)}</ul>}
          <h4 className="super-sub">Open tasks ({num(openTasks.length)})</h4>
          {openTasks.length === 0 ? <p className="super-dim">None.</p> : <ul className="super-plain-list">{openTasks.map((x) => <li key={x.id}>{x.title}{x.owner ? <span className="super-dim"> · {x.owner}</span> : null}{x.late ? <span className="super-pill super-pill--paused">Late</span> : null}</li>)}</ul>}
        </section>
      </div>

      <ZonesCard period={{ ...periodState.period, countries: code }} />
      <OdditiesCard period={{ ...periodState.period, countries: code }} />
      <WorkforceCard period={{ ...periodState.period, countries: code }} />
      <DispatchersCard period={{ ...periodState.period, countries: code }} />
      <CareCard period={{ ...periodState.period, countries: code }} />
      <BusinessCard period={{ ...periodState.period, countries: code }} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// How every number is counted
// ---------------------------------------------------------------------------

const COUNTED = [
  ["Money", [
    ["Revenue", "The price of jobs that were completed. On the Overview and Operations pages a job counts in the period it was made in. On Financials it is the finance portal's own sum for the country's calendar month, so the two can differ slightly at the edges of a month."],
    ["US dollars", "The country's amount divided by its dollar rate. Monthly figures use the rate that was in force in that month; anything shown as it stands now uses today's rate. A country with no rate has no dollar figure and is left out of dollar totals, and the page says so."],
    ["Gross profit", "Revenue less the costs written on the jobs themselves (parts and the like)."],
    ["Running costs", "What technicians spent in the field, from their closed settlements, plus the rent, salaries and other costs head office wrote for the month."],
    ["Profit", "Gross profit less running costs."],
    ["Tax inside revenue", "Prices are taken to include tax. With a rate of 14%, the tax is revenue less revenue divided by 1.14."],
    ["Head-office fee", "The country's revenue for the month times the percent set on its card."],
    ["Finished and unpaid", "Completed jobs with a price that are still marked unpaid and have a payment method recorded, whenever they were finished. Jobs with no payment method recorded are shown apart (the system cannot tell if they were paid; finance checks them), and so are Pay Later jobs, which the provider settles later."],
    ["Cash with technicians", "The cash balance each technician holds now, from the finance portal. It comes down when finance closes a settlement; where none has ever been closed, it is every cash payment since the first one. A technician is late two weeks after their last settlement, or, if they never settled, two weeks after their oldest cash job."],
  ]],
  ["Jobs and speed", [
    ["Jobs", "Jobs made in the period, by the country's own clock, whatever happened to them afterwards."],
    ["Completed", "Of those, the ones marked completed."],
    ["Cancelled", "Of those, the share marked cancelled."],
    ["To assign", "From the job being made to a technician being assigned, averaged over the jobs that have both times. A job made with its technician already chosen waited 0 minutes and counts as 0. Anything over 6 hours is a booking for later and is left out. The same rule on every page; today's alerts use the middle job's time, so one very late job does not set them off."],
    ["To arrive", "From the technician being assigned to arriving. Anything over 6 hours is a booking for later and is left out. The same rule on every page."],
    ["Jobs left under way", "Jobs marked assigned, accepted, on the way, arrived, in progress or on hold that nobody has changed for over a day."],
    ["Jobs under way (live map)", "Every job in one of those states now, however old. Old ones stay until they are closed."],
  ]],
  ["People", [
    ["Technicians online", "Technicians whose status is Online or On Job now."],
    ["Technician league", "Jobs made in the period that were given to the technician; ranked by how many they completed."],
    ["Dispatcher time to take", "From an SOS arriving to a person picking it up."],
    ["Can sign in", "Admin and finance accounts that are switched on."],
  ]],
  ["Customers", [
    ["Customers", "Phone numbers on the country's jobs: most customers book by phone with the office and never sign up in the app. New means their first job falls in the period. App sign-ups are counted apart."],
    ["Leads and became jobs", "Leads created in the period, and those marked converted."],
    ["Marketing cost", "What was written under Marketing in Running costs for the months the period touches."],
    ["Customers going quiet", "Phone numbers with two completed jobs or more and none in the last 60 days."],
  ]],
  ["Changes", [
    ["Against the period before", "The same number of days immediately before the chosen period."],
    ["Against last month / last year", "The country's own calendar month before, or the same month a year earlier."],
  ]],
];

export function SuperHelp() {
  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>How it is counted</h1>
          <p className="super-dim">What each number on head office means, in plain words.</p>
        </div>
      </div>
      {COUNTED.map(([group, items]) => (
        <section key={group} className="super-card">
          <h2>{group}</h2>
          <dl className="super-counted">
            {items.map(([term, meaning]) => (
              <React.Fragment key={term}>
                <dt>{term}</dt>
                <dd>{meaning}</dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

export default SuperHealth;
