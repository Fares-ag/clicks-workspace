import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Loading, Note } from "../components/Bits.jsx";
import { count, coverDay, minutes, monthName } from "../format.js";
import { locale } from "../i18n.js";
import { isDealer } from "../terms.js";
import { percent } from "./MonthlyReports.jsx";
import "../monthly.css";

const LATE_SHOWN = 18;
const AREAS_SHOWN = 6;

/** "Thu 6 Nov" in the market's time. */
function weekDay(d, timezone) {
  return new Intl.DateTimeFormat(locale, { timeZone: timezone || "Asia/Qatar", weekday: "short", day: "numeric", month: "short" }).format(
    new Date(d)
  );
}

/** "1 Dec 2026, 09:00" as Qatar's clocks read it. */
function qatarStamp(d) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Qatar",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(d));
}

const hourText = (h) => `${String(h).padStart(2, "0")}:00–${String((h + 1) % 24).padStart(2, "0")}:00`;

/** Where the promise falls on the five groups, as a share of the chart's width. */
function promiseAt(promise) {
  const edges = [0, 15, 30, 45, 60];
  if (promise >= 60) return Math.min(5, 4 + (promise - 60) / 60) / 5;
  for (let i = 0; i < 4; i += 1) {
    if (promise <= edges[i + 1]) return (i + (promise - edges[i]) / 15) / 5;
  }
  return 4 / 5;
}

/** Bars of how long people waited, with the contract's promise as a dashed line. */
function WaitChart({ buckets, promise }) {
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const at = promiseAt(promise);
  return (
    <div className="mr-chart">
      <div className="mr-bars" role="img" aria-label={`How long people waited, against the promise of ${promise} min`}>
        {buckets.map((b) => {
          const within = b.from < promise;
          return (
            <div key={b.label} className="mr-bar">
              <b>{count(b.count)}</b>
              <i className={within ? "" : "grey"} style={{ height: `${Math.max(b.count ? 3 : 0, (b.count / max) * 100)}%` }} />
            </div>
          );
        })}
        <div className="mr-promise-line" style={{ insetInlineStart: `${at * 100}%` }}>
          <span>{`Promise, ${minutes(promise)}`}</span>
        </div>
      </div>
      <div className="mr-bar-labels">
        {buckets.map((b) => (
          <span key={b.label}>{b.label}</span>
        ))}
      </div>
    </div>
  );
}

function casesNote(cases, previous) {
  if (cases === previous) return "Same as the month before";
  return cases > previous ? `${cases - previous} more than the month before` : `${previous - cases} fewer than the month before`;
}

export default function MonthlyReport() {
  const { month } = useParams();
  const location = useLocation();
  const [r, setR] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setR(null);
    api
      .monthlyReport(month)
      .then((d) => live && setR(d))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [month]);

  // "Download PDF" from the Reports page opens the report and the print dialog at once.
  const wantsPrint = new URLSearchParams(location.search).get("print") === "1";
  useEffect(() => {
    if (!r || !wantsPrint) return undefined;
    const timer = setTimeout(() => window.print(), 400);
    return () => clearTimeout(timer);
  }, [r, wantsPrint]);

  useEffect(() => {
    const before = document.title;
    if (r) document.title = `${r.insurer.name}: roadside report, ${monthName(r.month)}`;
    return () => {
      document.title = before;
    };
  }, [r]);

  const crumb = (
    <div className="crumb" style={{ margin: 0 }}>
      <Link to="/reports?tab=monthly">Reports</Link> &nbsp;/&nbsp; <Link to="/reports?tab=monthly">Monthly report</Link>
      {r ? <> &nbsp;/&nbsp; {monthName(r.month)}</> : null}
    </div>
  );

  if (error && !r) {
    return (
      <>
        {crumb}
        <Note>{error}</Note>
      </>
    );
  }
  if (!r) return <Loading />;

  const dealer = isDealer();
  const shownLate = r.lateCases.slice(0, LATE_SHOWN);
  const moreLate = r.lateCases.length - shownLate.length;
  const shownAreas = r.areas.slice(0, AREAS_SHOWN);
  const otherAreas = r.areas.slice(AREAS_SHOWN).reduce((n, a) => n + a.cases, 0);
  const areaMax = Math.max(1, ...r.areas.map((a) => a.cases));
  const totalCases = r.problems.reduce((n, p) => n + p.cases, 0);
  const totalFixed = r.problems.reduce((n, p) => n + (p.fixedOnSpot || 0), 0);
  const generated = new Date(r.generatedAt);

  return (
    <>
      <div className="report-bar no-print">
        {crumb}
        <div className="row">
          <button type="button" className="btn g" onClick={() => api.downloadMonthlyCases(r.month).catch((e) => setError(e.message))}>
            <Icon name="down" /> Cases as Excel
          </button>
          <div className="mr-pdf">
            <button type="button" className="btn" onClick={() => window.print()}>
              <Icon name="print" /> Download PDF
            </button>
            <span className="mut">Choose Save as PDF</span>
          </div>
        </div>
      </div>
      {!r.ready ? (
        <div className="no-print" style={{ marginBottom: 16 }}>
          <Note kind="warn">This month is not over yet, so these are the figures so far.</Note>
        </div>
      ) : null}
      {error ? (
        <div className="no-print" style={{ marginBottom: 16 }}>
          <Note>{error}</Note>
        </div>
      ) : null}

      <article className="mr-sheet">
        <header className="mr-head">
          <div className="mr-head-logo">
            {r.insurer.logo ? <img src={r.insurer.logo} alt={r.insurer.name} /> : <b data-no-translate>{r.insurer.name}</b>}
          </div>
          <div className="mr-by">
            <span>Roadside assistance by</span>
            <img src="/logo-red.png" alt="Sanad RSA" onError={(e) => (e.currentTarget.style.display = "none")} />
          </div>
        </header>

        <div className="mr-title">
          <div>
            <div className="mr-kicker">Monthly report</div>
            <h1>{`Roadside assistance, ${monthName(r.month)}`}</h1>
            <div className="mr-sub">
              <span data-no-translate>{r.insurer.name}</span> · <span className="ltr-num">{`${coverDay(r.period.from)} – ${coverDay(r.period.to)}`}</span>
              {!r.ready ? <> · <span>So far</span></> : null}
            </div>
          </div>
          <div className="mr-promise-box">
            <span>Promise in the contract</span>
            <b>{`Arrive within ${minutes(r.promiseMinutes)}`}</b>
          </div>
        </div>

        <div className="mr-tiles three">
          <div className="mr-tile on">
            <div className="l">Arrived on time</div>
            <div className="v">{percent(r.onTime.pct)}</div>
            <div className="n">{r.onTime.total ? `${r.onTime.count} of ${r.onTime.total} arrivals` : "No arrival measured"}</div>
          </div>
          <div className="mr-tile">
            <div className="l">Cases</div>
            <div className="v">{count(r.cases)}</div>
            <div className="n">{casesNote(r.cases, r.previousCases)}</div>
          </div>
          <div className="mr-tile">
            <div className="l">Typical arrival</div>
            <div className="v">{minutes(r.arrival.median)}</div>
            <div className="n">{r.arrival.median != null ? "Half arrived faster" : "No arrival measured"}</div>
          </div>
        </div>
        {r.cancelled ? (
          <div className="mr-note">
            {r.cancelled === 1 ? "1 cancelled case is left out of these figures." : `${r.cancelled} cancelled cases are left out of these figures.`}
          </div>
        ) : null}

        <section className="mr-section">
          <h2>{dealer ? "How long owners waited" : "How long policyholders waited"}</h2>
          <div className="mr-wait">
            <WaitChart buckets={r.arrival.buckets} promise={r.promiseMinutes} />
            <div className="mr-aside">
              <b>Arrival time is measured</b>
              <span>
                {dealer
                  ? "from the moment your team or the owner asked for help, to the moment the technician's GPS reached the car."
                  : "from the moment your team or the policyholder asked for help, to the moment the technician's GPS reached the car."}
              </span>
              {r.arrival.p90 != null ? <span>{`9 in 10 arrived within ${minutes(r.arrival.p90)}.`}</span> : null}
            </div>
          </div>
        </section>

        <div className="mr-split">
          <section className="mr-section grow">
            <h2>What the problem was</h2>
            {r.problems.length ? (
              <table className="mr-table">
                <thead>
                  <tr>
                    <th>Problem</th>
                    <th className="r">Cases</th>
                    <th className="r">Fixed on the spot</th>
                  </tr>
                </thead>
                <tbody>
                  {r.problems.map((p) => (
                    <tr key={p.service}>
                      <td>{p.label}</td>
                      <td className="r">{count(p.cases)}</td>
                      <td className="r">{p.fixedOnSpot == null ? "–" : count(p.fixedOnSpot)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="r">{count(totalCases)}</td>
                    <td className="r">{count(totalFixed)}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <div className="mut">No case this month.</div>
            )}
            <div className="mr-foot-note">Fixed on the spot: the work was finished where the car was, with no tow.</div>
          </section>
          <section className="mr-section mr-where">
            <h2>Where</h2>
            {shownAreas.map((a) => (
              <div key={a.area} className="mr-area">
                <div>
                  <span data-no-translate={a.area === "Not recorded" ? undefined : ""}>{a.area}</span>
                  <b>{count(a.cases)}</b>
                </div>
                <i style={{ width: `${Math.max(3, (a.cases / areaMax) * 100)}%` }} />
              </div>
            ))}
            {otherAreas ? (
              <div className="mr-area">
                <div>
                  <span>Other areas</span>
                  <b>{count(otherAreas)}</b>
                </div>
              </div>
            ) : null}
            {!r.areas.length ? <div className="mut">No case this month.</div> : null}
            {r.busiestHours.length ? (
              <div className="mr-hours">
                <span>Busiest hours</span>{" "}
                <b className="ltr-num">{r.busiestHours.map((h) => hourText(h.hour)).join(", ")}</b>
              </div>
            ) : null}
          </section>
        </div>

        <section className="mr-section mr-late">
          <h2>
            {r.lateCases.length === 0
              ? "Cases that ran late"
              : r.lateCases.length === 1
                ? "The case that ran late, and why"
                : `The ${r.lateCases.length} cases that ran late, and why`}
          </h2>
          {r.lateCases.length ? (
            <table className="mr-table">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Day</th>
                  <th>Area</th>
                  <th className="r">Arrived after</th>
                  <th className="mr-reason">Reason Sanad gave</th>
                </tr>
              </thead>
              <tbody>
                {shownLate.map((c) => (
                  <tr key={c.caseNumber + c.date}>
                    <td className="id" data-no-translate>
                      {c.caseNumber}
                    </td>
                    <td>{weekDay(c.date, r.timezone)}</td>
                    <td data-no-translate={c.area === "Not recorded" ? undefined : ""}>{c.area}</td>
                    <td className="r">{minutes(c.arrivedAfterMin)}</td>
                    <td className="mr-reason" data-no-translate={c.reason === "No reason recorded" ? undefined : ""}>
                      {c.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="mut">No case ran late this month.</div>
          )}
          {moreLate > 0 ? <div className="mr-foot-note">{`And ${moreLate} more: see the cases as Excel.`}</div> : null}
        </section>

        <footer className="mr-footer">
          <span>{`Made by Sanad RSA on ${qatarStamp(generated)}, Qatar time.`}</span>
          <span data-no-translate>{r.insurer.name}</span>
        </footer>
      </article>
    </>
  );
}
