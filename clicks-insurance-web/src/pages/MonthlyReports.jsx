import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Empty, Loading, Note } from "../components/Bits.jsx";
import { count, minutes, monthName } from "../format.js";
import { isArabic } from "../i18n.js";
import { isDealer } from "../terms.js";
import "../monthly.css";

const LOGO_MAX_BYTES = 150 * 1024;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_RECIPIENTS = 10;

export const percent = (n) => (n == null ? "—" : isArabic ? `${count(n)}٪` : `${n}%`);

/** Days of this month so far, as the market counts them. */
function daysSoFar(month) {
  const [y, m] = month.split("-").map(Number);
  const start = Date.UTC(y, m - 1, 1);
  return Math.max(1, Math.ceil((Date.now() + 3 * 3600000 - start) / 86400000));
}

/** "1 Jan" for the first day after `month`. */
function readyOn(month) {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(isArabic ? "ar-QA" : "en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(
    new Date(Date.UTC(y, m, 1))
  );
}

/** A small drawing of the report: logo, title, four tiles, the chart. */
function Thumb({ month, logo }) {
  return (
    <Link to={`/reports/monthly/${month}`} className="mr-thumb" aria-label={`Open the ${monthName(month)} report`}>
      <div className="mr-thumb-head">
        {logo ? <img src={logo} alt="" /> : <i className="mr-thumb-logo" />}
        <img src="/logo-red.png" alt="" className="mr-thumb-sanad" />
      </div>
      <i className="mr-thumb-title" />
      <div className="mr-thumb-tiles">
        <i className="on" />
        <i />
        <i />
        <i />
      </div>
      <div className="mr-thumb-bars">
        {[30, 85, 100, 55, 20, 10].map((h, i) => (
          <i key={i} style={{ height: `${h}%` }} className={i > 3 ? "grey" : ""} />
        ))}
      </div>
      <i className="mr-thumb-line" />
      <i className="mr-thumb-line short" />
    </Link>
  );
}

/** Who gets the report, when, in which language, the logo, and the contract's promise. */
function SendPanel({ data, onSaved, onLogo }) {
  const canChange = data.can_change;
  const [enabled, setEnabled] = useState(data.settings.enabled);
  const [recipients, setRecipients] = useState(data.settings.recipients);
  const [language, setLanguage] = useState(data.settings.language);
  const [team, setTeam] = useState(null);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const file = useRef(null);

  useEffect(() => {
    if (!canChange) return undefined;
    let live = true;
    api
      .team()
      .then((d) => live && setTeam(d.logins.filter((l) => l.status === "active" && l.email)))
      .catch(() => live && setTeam([]));
    return () => {
      live = false;
    };
  }, [canChange]);

  const changed = (fn) => (...args) => {
    setDone("");
    setError("");
    fn(...args);
  };
  const remove = changed((i) => setRecipients((list) => list.filter((_, k) => k !== i)));
  const addLogin = changed((id) => {
    const login = (team || []).find((l) => l.id === id);
    if (!login || recipients.some((r) => r.user_id === id || r.email === login.email)) return;
    setRecipients((list) => [...list, { user_id: login.id, name: login.name, email: login.email }]);
  });
  const addEmail = changed(() => {
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(clean)) {
      setError("Type a work email, such as name@company.com");
      return;
    }
    if (!recipients.some((r) => r.email === clean)) {
      setRecipients((list) => [...list, { user_id: null, name: name.trim(), email: clean }]);
    }
    setEmail("");
    setName("");
    setAdding(false);
  });

  const save = async () => {
    setBusy(true);
    setError("");
    setDone("");
    try {
      const res = await api.saveReportSettings({
        enabled,
        language,
        recipients: recipients.map((r) => (r.user_id ? { user_id: r.user_id } : { email: r.email, name: r.name })),
      });
      setRecipients(res.settings.recipients);
      onSaved(res.settings);
      setDone("Saved");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const pickLogo = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setError("");
    if (!LOGO_TYPES.includes(f.type)) {
      setError("The logo must be a PNG, JPEG or WebP picture (not SVG)");
      return;
    }
    if (f.size > LOGO_MAX_BYTES) {
      setError("The logo is too big: use a picture of 150 KB or less");
      return;
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("The picture could not be read. Try another one."));
      reader.readAsDataURL(f);
    }).catch((err) => {
      setError(err.message);
      return "";
    });
    if (!dataUrl) return;
    setBusy(true);
    try {
      const res = await api.saveReportLogo(dataUrl);
      onLogo(res.logo);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const dropLogo = async () => {
    setBusy(true);
    setError("");
    try {
      await api.removeReportLogo();
      onLogo("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const unpicked = (team || []).filter((l) => !recipients.some((r) => r.user_id === l.id || r.email === l.email));
  const full = recipients.length >= MAX_RECIPIENTS;

  return (
    <div className="card pad mr-send">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="ct">Send it automatically</span>
        <label className="mr-switch">
          <input type="checkbox" checked={enabled} disabled={!canChange} onChange={changed((e) => setEnabled(e.target.checked))} />
          On
        </label>
      </div>
      {!canChange ? (
        <div className="mut">{isDealer() ? "Only head office can change these." : "Only your account owner can change these."}</div>
      ) : null}

      <div className="mr-group">
        <div className="mr-label">Who gets it</div>
        <div className="chips">
          {recipients.map((r, i) => (
            <span key={r.user_id || r.email} className="mr-person" title={r.email}>
              <span data-no-translate>{r.name || r.email}</span>
              {canChange ? (
                <button type="button" className="x" aria-label={`Remove ${r.name || r.email} from the report`} onClick={() => remove(i)}>
                  ×
                </button>
              ) : null}
            </span>
          ))}
          {canChange && !full ? (
            <button type="button" className="mr-add" onClick={() => setAdding((v) => !v)}>
              Add a person
            </button>
          ) : null}
          {!recipients.length && !canChange ? <span className="mut">Nobody yet</span> : null}
        </div>
        {canChange && adding ? (
          <div className="mr-adder">
            {unpicked.length ? (
              <select className="inp" value="" onChange={(e) => addLogin(e.target.value)} aria-label="Someone from your team">
                <option value="">Someone from your team…</option>
                {unpicked.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.email})
                  </option>
                ))}
              </select>
            ) : null}
            <div className="mr-adder-row">
              <input className="inp" type="email" placeholder="Add an email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <input className="inp" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
              <button type="button" className="btn g sm" onClick={addEmail} disabled={!email.trim()}>
                Add
              </button>
            </div>
          </div>
        ) : null}
        <div className="mut">People from your team, or any work email. At most 10.</div>
      </div>

      <div className="mr-group">
        <div className="mr-label">When</div>
        <div>1st of each month, 09:00 Qatar time</div>
      </div>

      <label className="mr-group">
        <span className="mr-label">Language</span>
        <select className="inp" value={language} disabled={!canChange} onChange={changed((e) => setLanguage(e.target.value))}>
          <option value="en">English</option>
          <option value="ar">Arabic</option>
          <option value="both">English and Arabic</option>
        </select>
      </label>

      {canChange ? (
        <div className="row">
          <button type="button" className="btn" onClick={save} disabled={busy}>
            Save
          </button>
          {done ? <span className="mr-saved">{done}</span> : null}
        </div>
      ) : null}

      <div className="mr-group">
        <div className="mr-label">Your logo on the report</div>
        <div className="row" style={{ gap: 12 }}>
          <div className="mr-logo-box">{data.logo ? <img src={data.logo} alt="Your logo" /> : <span>Your logo</span>}</div>
          {canChange ? (
            <div className="row" style={{ gap: 8 }}>
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickLogo} />
              <button type="button" className="btn g sm" onClick={() => file.current?.click()} disabled={busy}>
                <Icon name="up" /> {data.logo ? "Change the logo" : "Upload PNG, JPEG or WebP"}
              </button>
              {data.logo ? (
                <button type="button" className="link" onClick={dropLogo} disabled={busy}>
                  Remove
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {canChange ? <div className="mut">PNG, JPEG or WebP, 150 KB at most.</div> : null}
      </div>

      <Note>{error}</Note>

      <div className="mr-promise">
        <div className="mr-label">Your contract's promise</div>
        <div>
          Arrive within <b>{minutes(data.promiseMinutes)}</b>, around the clock.
        </div>
        <div className="mut">Set by Sanad RSA from your signed contract. Every report measures against it.</div>
      </div>
    </div>
  );
}

/** The "Monthly report" tab of the Reports page. */
export default function MonthlyReports() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api
      .monthlyReports()
      .then((d) => live && setData(d))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, []);

  if (error && !data) return <Note>{error}</Note>;
  if (!data) return <Loading />;

  const latest = data.months.find((m) => m.ready);
  const people = data.settings.recipients.length;
  const excel = (month) => api.downloadMonthlyCases(month).catch((e) => setError(e.message));

  return (
    <div className="mr-layout">
      <div className="mr-main">
        <Note>{error}</Note>
        {latest ? (
          <div className="card pad mr-latest">
            <Thumb month={latest.month} logo={data.logo} />
            <div className="mr-latest-text">
              <div className="mr-ready">Ready to read</div>
              <div className="mr-latest-title">{`${monthName(latest.month)} report`}</div>
              <div className="mr-latest-sub">
                {isDealer()
                  ? "Two pages, with your logo: arrival times against your contract's promise, every case that ran late and why, what the problems were, and what your owners said."
                  : "Two pages, with your logo: arrival times against your contract's promise, every case that ran late and why, what the problems were, and what your policyholders said."}
              </div>
              <div className="mut">
                {data.settings.enabled
                  ? people === 1
                    ? "Sent by email on the 1st of each month to 1 person."
                    : `Sent by email on the 1st of each month to ${people} people.`
                  : "Not sent by email."}
              </div>
              <div className="row" style={{ marginTop: 4 }}>
                <Link className="btn" to={`/reports/monthly/${latest.month}`}>
                  Open the report
                </Link>
                <Link className="btn g" to={`/reports/monthly/${latest.month}?print=1`}>
                  <Icon name="print" /> Download PDF
                </Link>
                <button type="button" className="btn g" onClick={() => excel(latest.month)}>
                  <Icon name="down" /> Cases as Excel
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="card">
            <Empty title="No report yet">Your first report is ready on the 1st of next month.</Empty>
          </div>
        )}

        <div className="card" style={{ overflow: "hidden" }}>
          <div className="card-hd">
            <span className="ct">Every month</span>
          </div>
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="r">Cases</th>
                  <th className="r">Arrived on time</th>
                  <th className="r">Typical arrival</th>
                  <th className="r">Report</th>
                </tr>
              </thead>
              <tbody>
                {data.months.map((m) => (
                  <tr key={m.month}>
                    <td>
                      <b>{monthName(m.month)}</b>
                      {!m.ready ? (
                        <div className="mut">
                          {daysSoFar(m.month) === 1 ? "So far, 1 day" : `So far, ${daysSoFar(m.month)} days`}
                        </div>
                      ) : null}
                    </td>
                    <td className="r">{count(m.cases)}</td>
                    <td className="r">{percent(m.onTimePct)}</td>
                    <td className="r">{minutes(m.medianArrivalMin)}</td>
                    <td className="r">
                      {m.ready && !m.cases ? (
                        <span className="mut">No cases</span>
                      ) : m.ready ? (
                        <span className="row" style={{ justifyContent: "flex-end", gap: 14 }}>
                          <Link className="link" to={`/reports/monthly/${m.month}`}>
                            Open
                          </Link>
                          <button type="button" className="link" onClick={() => excel(m.month)}>
                            Excel
                          </button>
                        </span>
                      ) : (
                        <span className="mut">{`Comes out on ${readyOn(m.month)}`}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <SendPanel
        data={data}
        onSaved={(settings) => setData((d) => ({ ...d, settings }))}
        onLogo={(logo) => setData((d) => ({ ...d, logo }))}
      />
    </div>
  );
}
