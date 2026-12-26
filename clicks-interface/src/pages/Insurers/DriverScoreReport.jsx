import React, { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { useGetDriverScoresQuery } from "../../store/insurersApi";
import { TAG_NAMES, quarterName } from "./DriverScores.jsx";
import "./Insurers.css";
import "./DriverScores.css";

const monthName = (key) =>
  new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
const dayName = (key) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function change(r) {
  if (r.previous.average == null) return "No earlier quarter to compare";
  const by = Math.round((r.average - r.previous.average) * 10) / 10;
  if (by === 0) return "Same as the quarter before";
  return `${by > 0 ? "Up" : "Down"} ${Math.abs(by)} on the quarter before`;
}

/**
 * The quarterly driver-satisfaction report: one A4 page of totals that Sanad
 * saves as a PDF and gives to the insurer or dealership. It reads only
 * `report`, never the single answers beside it.
 */
export default function DriverScoreReport() {
  const { id, quarter } = useParams();
  const { currentData: data, error } = useGetDriverScoresQuery({ insurerId: id, quarter });
  const r = data?.report;

  useEffect(() => {
    if (!r) return undefined;
    const was = document.title;
    document.title = `${r.insurer.name}: driver satisfaction, ${quarterName(r.quarter)}`;
    return () => {
      document.title = was;
    };
  }, [r]);

  if (!r) {
    return <p className={error ? "ins-error" : "ins-card-sub"}>{error ? error?.data?.message || "The report could not be loaded." : "Loading…"}</p>;
  }
  const owners = r.insurer.kind === "dealer" ? "car owners" : "policyholders";
  const groups = r.enough
    ? [
        ["Happy", "9 or 10", r.happy, "good"],
        ["Satisfied", "7 or 8", r.neutral, "ok"],
        ["Unhappy", "0 to 6", r.unhappy, "bad"],
      ]
    : [];

  return (
    <div className="dsr">
      <div className="dsr-bar">
        <Link to={`/${r.insurer.kind === "dealer" ? "dealerships" : "insurers"}/${id}`}>Back to {r.insurer.name}</Link>
        <button type="button" className="biz-add-btn" onClick={() => window.print()} disabled={!r.enough}>
          Save as PDF
        </button>
      </div>
      {!r.ready && (
        <p className="dsr-warn">
          This quarter is still collecting answers. Drivers have 7 days after a job, so wait until a week after {dayName(r.period.to)}.
        </p>
      )}
      {!r.enough && (
        <p className="dsr-warn">
          Only {r.answered} {r.answered === 1 ? "driver has" : "drivers have"} answered. Totals show from {r.minAnswers} answers, so that no
          one can tell who said what.
        </p>
      )}

      <article className="dsr-sheet">
        <header className="dsr-head">
          {r.insurer.logo ? <img src={r.insurer.logo} alt={r.insurer.name} /> : <b>{r.insurer.name}</b>}
          <span>
            Roadside assistance by <img src="/logo/sanad-rsa.png" alt="Sanad RSA" />
          </span>
        </header>
        <div>
          <div className="dsr-kicker">Quarterly report</div>
          <h1>Driver satisfaction, {quarterName(r.quarter)}</h1>
          <p>
            {r.insurer.name} · {dayName(r.period.from)} to {dayName(r.period.to)}
          </p>
        </div>

        {r.enough && (
          <>
            <div className="dsr-tiles">
              <div className="on">
                <span>Average score</span>
                <b>{r.average} of 10</b>
                <small>{change(r)}</small>
              </div>
              <div>
                <span>Would recommend</span>
                <b>{r.recommend > 0 ? `+${r.recommend}` : r.recommend}</b>
                <small>Net promoter score, from -100 to +100</small>
              </div>
              <div>
                <span>Answers</span>
                <b>{r.answered}</b>
                <small>Of {r.asked} {owners} asked</small>
              </div>
            </div>

            <section>
              <h2>How {owners} felt</h2>
              {groups.map(([name, range, g, tone]) => (
                <div className="dsr-row" key={name}>
                  <span>
                    {name} <small>{range}</small>
                  </span>
                  <i>
                    <em className={tone} style={{ width: `${g.pct}%` }} />
                  </i>
                  <b>{g.pct}%</b>
                </div>
              ))}
            </section>

            <div className="dsr-split">
              <section>
                <h2>Month by month</h2>
                <table>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Answers</th>
                      <th>Average</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.months.map((m) => (
                      <tr key={m.month}>
                        <td>{monthName(m.month)}</td>
                        <td>{m.answered}</td>
                        <td>{m.average != null ? m.average : m.answered ? "Too few" : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section>
                <h2>What they praised</h2>
                {r.praised.length ? (
                  <table>
                    <thead>
                      <tr>
                        <th>Praise</th>
                        <th>Drivers</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.praised.map((p) => (
                        <tr key={p.tag}>
                          <td>{TAG_NAMES[p.tag] || p.tag}</td>
                          <td>{p.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p>No one chose a reason.</p>
                )}
              </section>
            </div>
          </>
        )}

        <footer>
          After each job the driver is asked to score the help from 0 to 10. This report shows totals only. Single answers stay with Sanad RSA.
        </footer>
      </article>
    </div>
  );
}
