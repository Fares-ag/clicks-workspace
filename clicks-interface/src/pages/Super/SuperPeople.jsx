import React, { useState } from "react";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";
import { QRCode } from "antd";
import {
  useRepeatCostsMutation,
  useAskNewPasswordMutation,
  useAskSetUpAccountsMutation,
  useConfirmTwoStepMutation,
  useGetTwoStepQuery,
  useResetTwoStepMutation,
  useStartTwoStepMutation,
  useTurnOffTwoStepMutation,
  useAddSuperCostMutation,
  useGetSuperPeopleQuery,
  useCreateSuperPersonMutation,
  useSetPersonAccessMutation,
  useSetPersonActiveMutation,
  useSetPersonPasswordMutation,
  useGetPersonDevicesQuery,
  useRemovePersonDeviceMutation,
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

/** Two-step sign-in for the person looking at the page. */
function TwoStepCard() {
  const { data } = useGetTwoStepQuery();
  const [start, { isLoading: starting }] = useStartTwoStepMutation();
  const [confirm, { isLoading: confirming }] = useConfirmTwoStepMutation();
  const [turnOff, { isLoading: stopping }] = useTurnOffTwoStepMutation();
  const [setup, setSetup] = useState(null);
  const [stoppingNow, setStoppingNow] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  if (!data) return null;
  const say = (err, fallback) => setError(err?.data?.message || fallback);

  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Your sign-in: two steps</h2>
          <p className="super-dim">
            {data.enabled
              ? "On. Signing in asks for your password and then a six-digit code from your authenticator app."
              : "Off. Turn it on and signing in will ask for a six-digit code from an app on your phone, after your password. A stolen password alone then opens nothing."}
          </p>
        </div>
        {!data.enabled && !setup && (
          <button
            type="button"
            className="super-button"
            disabled={starting}
            onClick={async () => {
              setError("");
              setDone("");
              try {
                setSetup(await start().unwrap());
              } catch (err) {
                say(err, "It could not be started. Try again.");
              }
            }}
          >
            Turn on
          </button>
        )}
        {data.enabled && !stoppingNow && (
          <button type="button" className="super-button super-button--quiet" onClick={() => setStoppingNow(true)}>
            Turn off
          </button>
        )}
      </header>
      {error && <p className="super-error">{error}</p>}
      {done && <p className="super-fine">{done}</p>}
      {setup && !data.enabled && (
        <div className="super-two-step">
          <QRCode value={setup.link} size={176} bordered={false} />
          <form
            className="super-two-step-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              try {
                await confirm(code.trim()).unwrap();
                setSetup(null);
                setCode("");
                setDone("Two-step sign-in is on. Keep the app: you will need it every time you sign in.");
              } catch (err) {
                say(err, "That code is not right. Try the newest one.");
              }
            }}
          >
            <ol>
              <li>Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, or the like).</li>
              <li>
                Scan this picture, or type this key into the app: <code>{setup.key.replace(/(.{4})/g, "$1 ").trim()}</code>
              </li>
              <li>Type the six-digit code the app now shows.</li>
            </ol>
            <label>
              Six-digit code
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={7} placeholder="123456" required />
            </label>
            <div className="super-actions">
              <button type="submit" className="super-button" disabled={confirming}>
                Confirm and turn on
              </button>
              <button type="button" className="super-link" onClick={() => setSetup(null)}>
                Cancel
              </button>
            </div>
            <p className="super-note">
              If you lose the phone, another Super Admin can turn this off for you on this page. With only one Super
              Admin there is nobody to do that, so add a second one first.
            </p>
          </form>
        </div>
      )}
      {data.enabled && stoppingNow && (
        <form
          className="super-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              await turnOff(code.trim()).unwrap();
              setStoppingNow(false);
              setCode("");
              setDone("Two-step sign-in is off.");
            } catch (err) {
              say(err, "That code is not right. Try the newest one.");
            }
          }}
        >
          <label>
            Six-digit code from your app
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={7} placeholder="123456" required />
          </label>
          <button type="submit" className="super-button" disabled={stopping}>
            Turn off
          </button>
          <button type="button" className="super-link" onClick={() => setStoppingNow(false)}>
            Cancel
          </button>
        </form>
      )}
    </section>
  );
}

// Each person has one login per portal; a login may work in several
// countries, with a role in each. The first country is its home.
const PORTALS = [
  ["admin", "Admin site"],
  ["finance", "Finance"],
  ["hr", "HR"],
];
const PORTAL_WORDS = Object.fromEntries(PORTALS);
const ROLES = {
  admin: ["Admin", "Country GM", "Job Dispatcher", "Coordinator", "Call Center Agent", "Mobile Support Specialist"].map((r) => [r, r]),
  finance: [
    ["admin", "Finance admin"],
    ["operator", "Finance operator"],
  ],
  hr: [
    ["manager", "HR manager"],
    ["officer", "HR officer"],
  ],
};
// The role a newly ticked country starts with: the lighter one.
const FIRST_ROLE = { admin: "Job Dispatcher", finance: "operator", hr: "officer" };
// Above countries: these reach every country and have no list. Finance has none.
const GLOBAL = {
  admin: { role: "Super Admin", label: "Super Admin", note: "sees every country from head office and can go into any of them." },
  hr: { role: "head_office", label: "HR head office", note: "reads every country's HR and signs payroll off." },
};
const MIN_PASSWORD = 10;
const NO_ACCESS = { global: false, countries: [] };

const roleWord = (kind, role) =>
  ROLES[kind]?.find(([value]) => value === role)?.[1] || (GLOBAL[kind]?.role === role ? GLOBAL[kind].label : role || "–");
const placeName = (countries, code) => countries.find((c) => c.code === code)?.name?.en || code;
const messageOf = (err, fallback) => err?.data?.message || fallback;
const signedInAt = (value) =>
  value ? new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "Not since 26 Nov";

/**
 * Which countries a login works in, and its role in each. Goes inside a
 * `super-form`. Countries are ticked as chips; the first ticked is home
 * (where they start when they sign in), and can be changed.
 * `value` = { global, countries: [{code, role}], same }.
 */
function CountryPicker({ kind, value, onChange, countries }) {
  const roles = ROLES[kind];
  const global = GLOBAL[kind];
  const ticked = value.countries;
  const same = Boolean(value.same) && ticked.length > 1;
  const nameOf = (code) => placeName(countries, code);
  const set = (next) => onChange({ ...value, ...next });
  const toggle = (code) => {
    if (ticked.some((t) => t.code === code)) set({ countries: ticked.filter((t) => t.code !== code) });
    else set({ countries: [...ticked, { code, role: same ? ticked[0].role : FIRST_ROLE[kind] }] });
  };
  const setRole = (code, role) => set({ countries: ticked.map((t) => (same || t.code === code ? { ...t, role } : t)) });
  const setHome = (code) =>
    set({ countries: [ticked.find((t) => t.code === code), ...ticked.filter((t) => t.code !== code)] });
  const roleSelect = (label, entry) => (
    <label key={`role-${entry.code}`}>
      {label}
      <select value={entry.role} onChange={(e) => setRole(entry.code, e.target.value)}>
        {roles.map(([role, word]) => (
          <option key={role} value={role}>
            {word}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      {global && (
        <div className="super-form-wide">
          <span className="super-form-legend">Head office</span>
          <div className="super-period" role="group" aria-label="Head office">
            <button
              type="button"
              className={`super-chip super-chip--check${value.global ? " is-on" : ""}`}
              aria-pressed={value.global}
              onClick={() => set({ global: !value.global })}
            >
              Head office (all countries)
            </button>
          </div>
          <p className="super-note">
            {value.global
              ? `${global.label}: ${global.note}`
              : "Off: this login works only in the countries ticked below."}
          </p>
        </div>
      )}
      {!value.global && (
        <>
          <div className="super-form-wide">
            <span className="super-form-legend">Countries</span>
            <div className="super-period" role="group" aria-label="Countries">
              {countries.map((c) => {
                const on = ticked.some((t) => t.code === c.code);
                return (
                  <button
                    key={c.code}
                    type="button"
                    className={`super-chip super-chip--check${on ? " is-on" : ""}`}
                    aria-pressed={on}
                    onClick={() => toggle(c.code)}
                  >
                    {c.name?.en || c.code}
                    {c.active ? "" : " (closed)"}
                  </button>
                );
              })}
              {ticked.length > 1 && (
                <button
                  type="button"
                  className={`super-chip super-chip--check${same ? " is-on" : ""}`}
                  aria-pressed={same}
                  onClick={() =>
                    set(
                      same
                        ? { same: false }
                        : { same: true, countries: ticked.map((t) => ({ ...t, role: ticked[0].role })) }
                    )
                  }
                >
                  Same role for all ticked countries
                </button>
              )}
            </div>
          </div>
          {same
            ? roleSelect("Role in every ticked country", ticked[0])
            : ticked.map((t) => roleSelect(`Role in ${nameOf(t.code)}`, t))}
          {ticked.length > 1 && (
            <label>
              Home country
              <select value={ticked[0].code} onChange={(e) => setHome(e.target.value)}>
                {ticked.map((t) => (
                  <option key={t.code} value={t.code}>
                    {nameOf(t.code)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="super-form-summary super-dim">
            {ticked.length
              ? `${ticked.map((t) => `${nameOf(t.code)} · ${roleWord(kind, t.role)}`).join(", ")}.${
                  ticked.length > 1 ? ` They start in ${nameOf(ticked[0].code)} when they sign in.` : ""
                }`
              : "Tick at least one country."}
          </p>
        </>
      )}
    </>
  );
}

/** The body the server wants for a list of countries, or an error to show. */
function accessBody(kind, value) {
  const global = Boolean(GLOBAL[kind]) && value.global;
  if (!global && !value.countries.length) return { error: "Tick at least one country." };
  return { body: { global, countries: global ? [] : value.countries } };
}

const EMPTY_PERSON = { kind: "admin", firstName: "", lastName: "", name: "", email: "", phone: "", password: "" };
const ADDED_WORDS = {
  admin: (name) => `${name} is added. At their first sign-in to the admin site they choose their own password.`,
  finance: (name) => `${name} is added and can sign in to the finance portal with that password.`,
  hr: (name) => `${name} is added. At their first sign-in to the HR portal they set up two-step sign-in.`,
};

function AddPersonCard({ countries }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_PERSON);
  const [access, setAccess] = useState(NO_ACCESS);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [create, { isLoading }] = useCreateSuperPersonMutation();
  const field = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });

  async function submit(e) {
    e.preventDefault();
    setError("");
    setDone("");
    const chosen = accessBody(form.kind, access);
    if (chosen.error) return setError(chosen.error);
    const who =
      form.kind === "admin"
        ? { firstName: form.firstName.trim(), lastName: form.lastName.trim(), phone: form.phone.trim() }
        : { name: form.name.trim(), ...(form.kind === "finance" ? { phone: form.phone.trim() } : {}) };
    try {
      const out = await create({ kind: form.kind, email: form.email.trim(), password: form.password, ...who, ...chosen.body }).unwrap();
      setDone(ADDED_WORDS[form.kind](out.person.name));
      setForm({ ...EMPTY_PERSON, kind: form.kind });
      setAccess(NO_ACCESS);
      setOpen(false);
    } catch (err) {
      setError(messageOf(err, "The login was not added. Check the details and try again."));
    }
  }

  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Add a person</h2>
          <p className="super-dim">
            A login for the admin site, the finance portal or the HR portal. One login can work in several countries,
            with a different role in each.
          </p>
        </div>
        {!open && (
          <button
            type="button"
            className="super-button"
            onClick={() => {
              setOpen(true);
              setDone("");
            }}
          >
            Add person
          </button>
        )}
      </header>
      {done && <p className="super-ok">{done}</p>}
      {open && (
        <form className="super-form" onSubmit={submit}>
          <label>
            Signs in to
            <select
              value={form.kind}
              onChange={(e) => {
                setForm({ ...form, kind: e.target.value });
                // Each portal has its own roles: the countries are chosen again.
                setAccess(NO_ACCESS);
              }}
            >
              {PORTALS.map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {form.kind === "admin" ? (
            <>
              <label>
                First name
                <input {...field("firstName")} maxLength={80} required />
              </label>
              <label>
                Last name
                <input {...field("lastName")} maxLength={80} required />
              </label>
            </>
          ) : (
            <label>
              Name
              <input {...field("name")} maxLength={120} required />
            </label>
          )}
          <label>
            Email
            <input type="email" {...field("email")} autoComplete="off" required />
          </label>
          {form.kind !== "hr" && (
            <label>
              Phone{form.kind === "finance" ? " (optional)" : ""}
              <input type="tel" {...field("phone")} maxLength={40} required={form.kind === "admin"} />
            </label>
          )}
          <label>
            First password
            <input type="password" {...field("password")} minLength={MIN_PASSWORD} maxLength={200} autoComplete="new-password" required />
          </label>
          <p className="super-form-summary super-dim">
            At least {MIN_PASSWORD} characters. Give it to them yourself; nothing is sent by email.
          </p>
          <CountryPicker kind={form.kind} value={access} onChange={setAccess} countries={countries} />
          {error && <p className="super-error super-form-wide">{error}</p>}
          <div className="super-actions super-form-wide">
            <button type="submit" className="super-button" disabled={isLoading}>
              Add person
            </button>
            <button
              type="button"
              className="super-link"
              onClick={() => {
                setOpen(false);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Change the countries and roles of one login. */
function AccessEditor({ person, countries, onClose }) {
  const [value, setValue] = useState({ global: person.global, countries: person.countries });
  const [save, { isLoading }] = useSetPersonAccessMutation();
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setError("");
    const chosen = accessBody(person.kind, value);
    if (chosen.error) return setError(chosen.error);
    if (person.kind === "admin" && chosen.body.global !== person.global) {
      const question = chosen.body.global
        ? `Make ${person.name} a Super Admin? They will see every country. They are signed out and sign in again with the new access.`
        : `Take head office access away from ${person.name}? They are signed out and sign in again to the countries you ticked.`;
      if (!window.confirm(question)) return;
    }
    try {
      await save({ kind: person.kind, id: person.id, ...chosen.body }).unwrap();
      onClose(`${person.name}: countries and roles saved.`);
    } catch (err) {
      setError(messageOf(err, "The countries were not saved. Try again."));
    }
  }

  return (
    <form className="super-form" onSubmit={submit}>
      <CountryPicker kind={person.kind} value={value} onChange={setValue} countries={countries} />
      {error && <p className="super-error super-form-wide">{error}</p>}
      <div className="super-actions super-form-wide">
        <button type="submit" className="super-button" disabled={isLoading}>
          Save countries and roles
        </button>
        <button type="button" className="super-link" onClick={() => onClose("")}>
          Cancel
        </button>
      </div>
      <p className="super-note super-form-wide">
        A country taken away stops working for them at their next step; a new role applies the same way.
      </p>
    </form>
  );
}

/** Set a new password for one login. Every earlier sign-in ends. */
function PasswordEditor({ person, onClose }) {
  const [password, setPassword] = useState("");
  const [save, { isLoading }] = useSetPersonPasswordMutation();
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setError("");
    try {
      await save({ kind: person.kind, id: person.id, password }).unwrap();
      onClose(
        `New password set for ${person.name}. They are signed out everywhere${
          person.kind === "admin" ? " and choose their own password at the next sign-in" : ""
        }. Give them the new password yourself.`
      );
    } catch (err) {
      setError(messageOf(err, "The password was not set. Try again."));
    }
  }

  return (
    <form className="super-form" onSubmit={submit}>
      <label>
        New password for {person.name}
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={MIN_PASSWORD}
          maxLength={200}
          autoComplete="new-password"
          required
        />
      </label>
      {error && <p className="super-error super-form-wide">{error}</p>}
      <div className="super-actions">
        <button type="submit" className="super-button" disabled={isLoading}>
          Set password
        </button>
        <button type="button" className="super-link" onClick={() => onClose("")}>
          Cancel
        </button>
      </div>
      <p className="super-note super-form-wide">
        At least {MIN_PASSWORD} characters. Every sign-in made with the old password ends at once.
      </p>
    </form>
  );
}

/** The phones a head office person has the head office app on. */
function PhonesPanel({ person, onClose }) {
  const { data, isLoading, isError } = useGetPersonDevicesQuery(person.id);
  const [remove] = useRemovePersonDeviceMutation();
  const [error, setError] = useState("");
  const devices = data?.devices || [];
  return (
    <div>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The phones could not be loaded. Try again.</p>}
      {error && <p className="super-error">{error}</p>}
      {data && devices.length === 0 && <p className="super-dim">{person.name} has no phone with the head office app.</p>}
      {devices.length > 0 && (
        <ul className="super-plain-list">
          {devices.map((d) => (
            <li key={d.id}>
              <span>
                {d.model || (d.platform === "ios" ? "iPhone" : "Android phone")}
                <span className="super-dim">
                  {" "}
                  · {d.platform === "ios" ? "iOS" : "Android"}
                  {d.app_version ? ` · app ${d.app_version}` : ""} · last seen {dateOf(d.last_seen_at)}
                </span>
              </span>
              <button
                type="button"
                className="super-link"
                onClick={async () => {
                  if (!window.confirm(`Take this phone off ${person.name}'s account? It gets no more head office alerts.`)) return;
                  setError("");
                  try {
                    await remove({ id: person.id, deviceId: d.id }).unwrap();
                  } catch (err) {
                    setError(messageOf(err, "The phone was not taken off. Try again."));
                  }
                }}
              >
                Take off
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="super-actions">
        <button type="button" className="super-link" onClick={() => onClose("")}>
          Close
        </button>
      </p>
    </div>
  );
}

/** Everyone of all three kinds, with filters, and what head office can do about each. */
function PeopleCard({ data, me }) {
  const [portal, setPortal] = useState("");
  const [where, setWhere] = useState("");
  const [text, setText] = useState("");
  const [open, setOpen] = useState(null);
  const [said, setSaid] = useState("");
  const [refused, setRefused] = useState("");
  const [askNewPassword] = useAskNewPasswordMutation();
  const [resetTwoStep] = useResetTwoStepMutation();
  const [setActive] = useSetPersonActiveMutation();
  const { countries } = data;

  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = data.people.filter((p) => {
    if (portal && p.kind !== portal) return false;
    if (where === "hq" && !p.global) return false;
    if (where && where !== "hq" && !p.countries.some((c) => c.code === where)) return false;
    const seen = `${p.name} ${p.email} ${p.phone}`.toLowerCase();
    return words.every((w) => seen.includes(w));
  });
  const keyOf = (p) => `${p.kind}-${p.id}`;
  const close = (message) => {
    setOpen(null);
    if (message) setSaid(message);
  };
  const act = async (fn, fallback) => {
    setRefused("");
    setSaid("");
    try {
      await fn();
    } catch (err) {
      setRefused(messageOf(err, fallback));
    }
  };

  return (
    <section className="super-card">
      <header>
        <div>
          <h2>Everyone</h2>
          <p className="super-dim">
            Every login, with the countries it works in and its role in each. Head office logins reach every country.
          </p>
        </div>
      </header>
      <div className="super-form" role="search">
        <label>
          Portal
          <select value={portal} onChange={(e) => setPortal(e.target.value)}>
            <option value="">Every portal</option>
            {PORTALS.map(([kind, label]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Country
          <select value={where} onChange={(e) => setWhere(e.target.value)}>
            <option value="">Every country</option>
            <option value="hq">Head office (all countries)</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name?.en || c.code}
              </option>
            ))}
          </select>
        </label>
        <label>
          Search
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, email or phone" />
        </label>
      </div>
      <p className="super-dim">
        {shown.length === data.people.length ? `${num(shown.length)} logins.` : `${num(shown.length)} of ${num(data.people.length)} logins.`}
      </p>
      {said && <p className="super-ok">{said}</p>}
      {refused && <p className="super-error">{refused}</p>}
      {shown.length === 0 ? (
        <p className="super-dim">Nobody matches.</p>
      ) : (
        <div className="super-table-wrap">
          <table className="super-table super-table--plain">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Signs in to</th>
                <th scope="col">Countries and roles</th>
                <th scope="col">Signs in with</th>
                <th scope="col">Last signed in</th>
                <th scope="col">
                  <span className="super-visually-hidden">What you can do</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const self = p.kind === "admin" && p.id === me;
                const panel = open?.key === keyOf(p) ? open.what : null;
                const toggle = (what) => {
                  setSaid("");
                  setRefused("");
                  setOpen(panel === what ? null : { key: keyOf(p), what });
                };
                return (
                  <React.Fragment key={keyOf(p)}>
                    <tr>
                      <th scope="row">
                        <span className="super-people-acts">
                          {p.name || "–"}
                          {!p.active && <span className="super-pill super-pill--paused">Switched off</span>}
                          {p.seed_account && p.active && <span className="super-pill super-pill--launching">Set-up account</span>}
                          {p.two_step && <span className="super-pill super-pill--live">Two steps</span>}
                          {p.new_password_asked && <span className="super-pill super-pill--launching">New password asked</span>}
                        </span>
                      </th>
                      <td>{PORTAL_WORDS[p.kind]}</td>
                      <td>
                        <span className="super-people-acts">
                          {p.global ? (
                            <span className="super-pill super-pill--live">Head office · {roleWord(p.kind, p.role)}</span>
                          ) : (
                            p.countries.map((c, i) => (
                              <span
                                key={c.code}
                                className="super-pill super-pill--paused"
                                title={i === 0 && p.countries.length > 1 ? "Home country" : undefined}
                              >
                                {placeName(countries, c.code)} · {roleWord(p.kind, c.role)}
                              </span>
                            ))
                          )}
                        </span>
                      </td>
                      <td>
                        {p.email}
                        {p.phone && <span className="super-block super-dim">{p.phone}</span>}
                      </td>
                      <td>{signedInAt(p.last_sign_in)}</td>
                      <td>
                        <span className="super-people-acts">
                          {!self && (
                            <button type="button" className="super-link" onClick={() => toggle("access")}>
                              Countries and roles
                            </button>
                          )}
                          {!self && (
                            <button type="button" className="super-link" onClick={() => toggle("password")}>
                              New password
                            </button>
                          )}
                          {!self && (
                            <button
                              type="button"
                              className="super-link"
                              onClick={() => {
                                if (
                                  p.active &&
                                  !window.confirm(
                                    `Switch ${p.name}'s ${PORTAL_WORDS[p.kind]} login off? They are signed out at once and cannot sign in until it is switched on again.`
                                  )
                                )
                                  return;
                                act(async () => {
                                  await setActive({ kind: p.kind, id: p.id, active: !p.active }).unwrap();
                                  setSaid(`${p.name} is switched ${p.active ? "off" : "on"}.`);
                                }, "That could not be changed.");
                              }}
                            >
                              {p.active ? "Switch off" : "Switch on"}
                            </button>
                          )}
                          {p.kind === "admin" && p.active && (
                            <button
                              type="button"
                              className="super-link"
                              onClick={() =>
                                act(() => askNewPassword({ id: p.id, on: !p.new_password_asked }).unwrap(), "That could not be saved.")
                              }
                            >
                              {p.new_password_asked ? "Take the request back" : "Ask for a new password"}
                            </button>
                          )}
                          {p.kind === "admin" && p.two_step && !self && (
                            <button
                              type="button"
                              className="super-link"
                              onClick={() => {
                                if (window.confirm(`Turn two-step sign-in off for ${p.name}? Do this only when they have lost their phone.`)) {
                                  act(() => resetTwoStep(p.id).unwrap(), "That could not be saved.");
                                }
                              }}
                            >
                              Turn two steps off
                            </button>
                          )}
                          {p.kind === "admin" && p.global && (
                            <button type="button" className="super-link" onClick={() => toggle("phones")}>
                              Phones
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                    {panel && (
                      <tr>
                        <td colSpan={6}>
                          {panel === "access" && <AccessEditor person={p} countries={countries} onClose={close} />}
                          {panel === "password" && <PasswordEditor person={p} onClose={close} />}
                          {panel === "phones" && <PhonesPanel person={p} onClose={close} />}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function SuperAccess() {
  const { data, isLoading, isError } = useGetSuperPeopleQuery();
  const me = useSelector((state) => state.auth.user?.id || state.auth.user?._id || null);
  const [askSetUpAccounts, { isLoading: askingAll }] = useAskSetUpAccountsMutation();
  const [askedAll, setAskedAll] = useState("");
  const people = data?.people || [];
  const on = people.filter((p) => p.active);
  const seeds = on.filter((p) => p.seed_account);
  const adminSeeds = seeds.filter((p) => p.kind === "admin");
  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>People</h1>
          <p className="super-dim">
            Everyone who can sign in to head office, a country's admin site, its finance portal or its HR portal, and the
            countries each one works in.
          </p>
        </div>
      </div>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The list could not be loaded. Try again.</p>}
      {data && (
        <>
          <div className="super-tiles">
            <Tile tone="hero" label="Can sign in" value={num(on.length)} sub={`${num(people.length)} logins in all`} />
            <Tile label="Head office" value={num(on.filter((p) => p.global).length)} sub="Super Admins and HR head office" />
            <Tile
              label="In two countries or more"
              value={num(on.filter((p) => p.countries.length > 1).length)}
              sub="One login, a role in each"
            />
            <Tile label="Set-up accounts still on" value={num(seeds.length)} sub={seeds.length ? "Change their passwords" : "None"} />
          </div>
          {seeds.length > 0 && (
            <p className="super-error" role="note">
              {num(seeds.length)} {seeds.length === 1 ? "login was" : "logins were"} made by the set-up scripts and
              {seeds.length === 1 ? " is" : " are"} still switched on. Their passwords are written in the code, so give each a
              new password or switch it off.{" "}
              {adminSeeds.length > 0 && (
                <button
                  type="button"
                  className="super-link"
                  disabled={askingAll}
                  onClick={async () => {
                    if (!window.confirm("Ask every set-up admin-site login to choose a new password at its next sign-in? This includes your own if it is one of them.")) return;
                    try {
                      const out = await askSetUpAccounts().unwrap();
                      setAskedAll(`${num(out.asked)} ${out.asked === 1 ? "login is" : "logins are"} now asked for a new password at the next sign-in.`);
                    } catch {
                      setAskedAll("That could not be saved. Try again.");
                    }
                  }}
                >
                  Ask the admin-site ones for a new password
                </button>
              )}
            </p>
          )}
          {askedAll && <p className="super-fine">{askedAll}</p>}
          <TwoStepCard />
          <AddPersonCard countries={data.countries} />
          <PeopleCard data={data} me={me} />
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
  const [repeatCosts, { isLoading: repeating }] = useRepeatCostsMutation();
  const [repeated, setRepeated] = useState("");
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
          <p className="super-cost-repeat">
            <button
              type="button"
              className="super-link"
              disabled={repeating}
              onClick={async () => {
                setError("");
                setRepeated("");
                try {
                  const out = await repeatCosts({ month }).unwrap();
                  setRepeated(
                    out.copied
                      ? `${num(out.copied)} ${out.copied === 1 ? "cost" : "costs"} copied from ${out.from}. Countries that already had costs this month were left as they are.`
                      : `Nothing was copied: either ${out.from} has no costs, or this month already has some.`
                  );
                } catch (err) {
                  setError(err?.data?.message || "The costs were not copied. Try again.");
                }
              }}
            >
              Repeat last month's costs
            </button>
            {repeated && <span className="super-dim"> {repeated}</span>}
          </p>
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
