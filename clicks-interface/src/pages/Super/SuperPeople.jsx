import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  useAddSuperCostMutation,
  useGetSuperAccessQuery,
  useGetSuperCostsQuery,
  useGetSuperSearchQuery,
  useRemoveSuperCostMutation,
} from "../../store/superInsightsApi";
import { Money, Tile, num, usd, useOpenCountry } from "./superKit";

/**
 * Head office: search in every country, who can sign in where, and the
 * running costs head office keeps per country.
 */
const dateOf = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–";
const STATUS_WORDS = {
  pending: "Waiting",
  assigned: "Assigned",
  accepted: "Accepted",
  en_route: "On the way",
  arrived: "Arrived",
  in_progress: "In progress",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
};

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export function SuperSearch() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") || "").trim();
  const [text, setText] = useState(q);
  const { data, isFetching, isError } = useGetSuperSearchQuery({ q }, { skip: q.length < 3 });
  const { open, error } = useOpenCountry();
  const nameOf = (code) => {
    try {
      return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
    } catch {
      return code;
    }
  };

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Search</h1>
          <p className="super-dim">A customer, a technician or a job in any country, by name, phone number or job number.</p>
        </div>
      </div>
      <form
        className="super-search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setParams(text.trim() ? { q: text.trim() } : {});
        }}
      >
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Name, phone number or job number"
          aria-label="Search every country"
          autoFocus
        />
        <button type="submit" className="super-button">
          Search
        </button>
      </form>
      {q.length > 0 && q.length < 3 && <p className="super-dim">Type at least 3 letters or digits.</p>}
      {isFetching && <p className="super-dim">Searching…</p>}
      {isError && <p className="super-error">The search failed. Try again.</p>}
      {error && <p className="super-error">{error}</p>}
      {data && !data.too_short && !isFetching && (
        <>
          {data.found === 0 && (
            <section className="super-card">
              <p className="super-dim">
                Nothing matches "{data.q}" in any country. Try fewer words, or the last digits of the phone number.
              </p>
            </section>
          )}
          {data.customers.length > 0 && (
            <section className="super-card">
              <header>
                <div>
                  <h2>Customers</h2>
                  <p className="super-dim">A customer is one account in every country; this is where they signed up.</p>
                </div>
              </header>
              <div className="super-table-wrap">
                <table className="super-table super-table--plain">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Phone</th>
                      <th scope="col">Signed up in</th>
                      <th scope="col">Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.customers.map((c) => (
                      <tr key={c.id}>
                        <th scope="row">{c.name || "–"}</th>
                        <td>{c.phone}</td>
                        <td>{nameOf(c.country)}</td>
                        <td>{dateOf(c.joined)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {data.countries.map((c) => (
            <section key={c.code} className="super-card">
              <header>
                <div>
                  <h2>{c.name}</h2>
                </div>
                <button type="button" className="super-link" onClick={() => open(c.code, "/jobs")}>
                  Open {c.name}
                </button>
              </header>
              {c.jobs.length > 0 && (
                <div className="super-table-wrap">
                  <table className="super-table super-table--plain">
                    <thead>
                      <tr>
                        <th scope="col">Job</th>
                        <th scope="col">Customer</th>
                        <th scope="col">Phone</th>
                        <th scope="col">Service</th>
                        <th scope="col">Status</th>
                        <th scope="col">Made</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.jobs.map((j) => (
                        <tr key={j.id}>
                          <th scope="row">{j.reference}</th>
                          <td>{j.customer || "–"}</td>
                          <td>{j.phone || "–"}</td>
                          <td>{j.service || "–"}</td>
                          <td>{STATUS_WORDS[j.status] || j.status}</td>
                          <td>{dateOf(j.made)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {c.technicians.length > 0 && (
                <div className="super-table-wrap">
                  <table className="super-table super-table--plain">
                    <thead>
                      <tr>
                        <th scope="col">Technician</th>
                        <th scope="col">Phone</th>
                        <th scope="col">Now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.technicians.map((t) => (
                        <tr key={t.id}>
                          <th scope="row">{t.name}</th>
                          <td>{t.phone || "–"}</td>
                          <td>{t.active ? t.status || "–" : "No longer active"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Who can sign in where
// ---------------------------------------------------------------------------

function PeopleTable({ people }) {
  if (!people.length) return <p className="super-dim">Nobody yet.</p>;
  return (
    <div className="super-table-wrap">
      <table className="super-table super-table--plain">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Role</th>
            <th scope="col">Signs in with</th>
            <th scope="col">Added</th>
            <th scope="col">Last signed in</th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={`${p.kind}-${p.id}`}>
              <th scope="row">
                {p.name || "–"}
                {!p.active && <span className="super-pill super-pill--paused">Switched off</span>}
              </th>
              <td>{p.role}</td>
              <td>
                {p.email}
                {p.seed_account && p.active && <span className="super-pill super-pill--launching">Set-up account</span>}
              </td>
              <td>{dateOf(p.added)}</td>
              <td>{p.last_sign_in ? new Date(p.last_sign_in).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "Not since 26 Nov"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SuperAccess() {
  const { data, isLoading, isError } = useGetSuperAccessQuery();
  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>People</h1>
          <p className="super-dim">Everyone who can sign in to head office, a country's admin or its finance portal.</p>
        </div>
      </div>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The list could not be loaded. Try again.</p>}
      {data && (
        <>
          <div className="super-tiles">
            <Tile tone="hero" label="Can sign in" value={num(data.counts.active)} sub={`${num(data.counts.people)} accounts in all`} />
            <Tile label="Head office" value={num(data.head_office.filter((p) => p.active).length)} sub="See every country" />
            <Tile
              label="Set-up accounts still on"
              value={num(data.counts.seed_accounts)}
              sub={data.counts.seed_accounts ? "Change their passwords" : "None"}
            />
          </div>
          {data.counts.seed_accounts > 0 && (
            <p className="super-error" role="note">
              {num(data.counts.seed_accounts)} {data.counts.seed_accounts === 1 ? "account was" : "accounts were"} made by the set-up scripts and
              {data.counts.seed_accounts === 1 ? " is" : " are"} still switched on. Their passwords are written in the code, so give each a
              new password or switch it off.
            </p>
          )}
          <section className="super-card">
            <header>
              <div>
                <h2>Head office</h2>
                <p className="super-dim">Super Admins. They see every country and can go into any of them.</p>
              </div>
            </header>
            <PeopleTable people={data.head_office} />
          </section>
          {data.countries.map((c) => (
            <section key={c.code} className="super-card">
              <header>
                <div>
                  <h2>{c.name}</h2>
                  <p className="super-dim">
                    {num(c.active)} can sign in. They see {c.name} only.
                  </p>
                </div>
              </header>
              <PeopleTable people={c.people} />
            </section>
          ))}
          <p className="super-note">Sign-ins are written down from 26 Nov 2026; an earlier one is not known.</p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Running costs (a card on the Financials page)
// ---------------------------------------------------------------------------

const CATEGORY_WORDS = {
  rent: "Rent",
  salaries: "Salaries",
  fuel: "Fuel",
  vehicles: "Vehicles",
  marketing: "Marketing",
  software: "Software",
  other: "Other",
};

export function RunningCostsCard({ month }) {
  const { data, isLoading, isError } = useGetSuperCostsQuery({ month });
  const [addCost, { isLoading: adding }] = useAddSuperCostMutation();
  const [removeCost] = useRemoveSuperCostMutation();
  const [form, setForm] = useState({ code: "", category: "rent", amount: "", note: "" });
  const [error, setError] = useState("");
  const countries = data?.countries || [];
  const code = form.code || countries[0]?.code || "";
  const currency = countries.find((c) => c.code === code)?.currency || "";

  async function submit(e) {
    e.preventDefault();
    setError("");
    try {
      await addCost({ code, month, category: form.category, amount: Number(form.amount), note: form.note }).unwrap();
      setForm({ ...form, amount: "", note: "" });
    } catch (err) {
      setError(err?.data?.message || "The cost was not added. Try again.");
    }
  }

  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Running costs</h2>
          <p className="super-dim">
            Rent, salaries and the like for this month, written here by head office. They come off gross profit above,
            together with what technicians spent in the field.
          </p>
        </div>
        {data && <strong className="super-cost-total">{data.total.complete ? usd(data.total.usd) : `${usd(data.total.usd)} + a country with no dollar rate`}</strong>}
      </header>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The costs could not be loaded. Try again.</p>}
      {error && <p className="super-error">{error}</p>}
      {data && (
        <>
          <form className="super-form super-cost-form" onSubmit={submit}>
            <label>
              Country
              <select value={code} onChange={(e) => setForm({ ...form, code: e.target.value })}>
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              What for
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {data.categories.map((k) => (
                  <option key={k} value={k}>
                    {CATEGORY_WORDS[k] || k}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Amount{currency ? `, ${currency}` : ""}
              <input type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
            </label>
            <label>
              Note
              <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={200} placeholder="Optional" />
            </label>
            <button type="submit" className="super-button" disabled={adding || !code}>
              Add cost
            </button>
          </form>
          {countries.every((c) => c.rows.length === 0) ? (
            <p className="super-dim">No running costs written for this month yet.</p>
          ) : (
            <div className="super-table-wrap">
              <table className="super-table super-table--plain">
                <thead>
                  <tr>
                    <th scope="col">Country</th>
                    <th scope="col">What for</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Note</th>
                    <th scope="col">Added</th>
                    <th scope="col">
                      <span className="super-visually-hidden">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {countries.flatMap((c) =>
                    c.rows.map((r) => (
                      <tr key={r.id}>
                        <th scope="row">{c.name}</th>
                        <td>{CATEGORY_WORDS[r.category] || r.category}</td>
                        <td>
                          <Money value={r.amount} />
                        </td>
                        <td>{r.note || "–"}</td>
                        <td>
                          {dateOf(r.added)}
                          {r.added_by && <span className="super-dim"> by {r.added_by}</span>}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="super-link"
                            onClick={() => {
                              if (window.confirm(`Remove this ${(CATEGORY_WORDS[r.category] || r.category).toLowerCase()} cost from ${c.name}?`)) {
                                removeCost(r.id);
                              }
                            }}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default SuperSearch;
