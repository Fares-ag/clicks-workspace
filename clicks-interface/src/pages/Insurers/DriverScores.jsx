import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useGetDriverScoresQuery } from "../../store/insurersApi";
import { jobTypeLabel } from "../../constants/jobTypes";
import { marketTimeZone } from "../../utils/marketTime";
import "./DriverScores.css";

/** "2026-Q4" as "October to December 2026". */
export function quarterName(key) {
  const [, year, q] = String(key || "").match(/^(\d{4})-Q([1-4])$/) || [];
  if (!year) return "";
  const names = ["January to March", "April to June", "July to September", "October to December"];
  return `${names[Number(q) - 1]} ${year}`;
}

export const TAG_NAMES = {
  quick: "Came quickly",
  polite: "Polite",
  clear: "Explained clearly",
  careful: "Took care of the car",
};

const dayText = (value) =>
  new Date(value).toLocaleDateString("en-GB", { timeZone: marketTimeZone(), day: "numeric", month: "short" });

/**
 * On an insurer's or dealership's page: what the drivers said this quarter.
 * Sanad only. The account never sees this; it gets the quarterly report.
 */
export default function DriverScores({ insurerId }) {
  const [quarter, setQuarter] = useState("");
  const [onlyUnhappy, setOnlyUnhappy] = useState(false);
  const { currentData: data, error } = useGetDriverScoresQuery({ insurerId, quarter });
  const r = data?.report;
  const answers = (data?.answers || []).filter((a) => !onlyUnhappy || a.unhappy);
  const unhappy = (data?.answers || []).filter((a) => a.unhappy).length;

  return (
    <section className="ins-card ins-card--flush ds-card" aria-labelledby="ds-title">
      <div className="ins-card-head">
        <div>
          <h2 className="ins-card-title" id="ds-title">
            Driver scores
          </h2>
          <div className="ins-card-sub">Only Sanad sees these. Give them the quarterly report, which has totals only.</div>
        </div>
        {data && (
          <div className="ds-actions">
            <select aria-label="Quarter" value={data.quarter} onChange={(e) => setQuarter(e.target.value)}>
              {data.quarters.map((q) => (
                <option key={q} value={q}>
                  {quarterName(q)}
                </option>
              ))}
            </select>
            <Link className="ins-outline-btn" to={`/insurers/${insurerId}/driver-scores/${data.quarter}`}>
              Open the quarterly report
            </Link>
          </div>
        )}
      </div>

      {error && <p className="ins-error ds-pad">{error?.data?.message || "The scores could not be loaded. Please try again."}</p>}
      {!data && !error && <p className="ds-pad ins-card-sub">Loading…</p>}

      {data && (
        <>
          <div className="ds-facts">
            <div>
              <span>Average</span>
              <b>{r.average != null ? `${r.average} of 10` : "—"}</b>
            </div>
            <div>
              <span>Answered</span>
              <b>
                {r.answered} of {r.asked}
              </b>
            </div>
            <div>
              <span>Unhappy, 0 to 6</span>
              <b className={unhappy ? "ds-bad" : ""}>{unhappy}</b>
            </div>
          </div>
          {!r.enough && r.answered > 0 && (
            <p className="ds-pad ins-hint">The average shows from {r.minAnswers} answers.</p>
          )}
          {data.answers.length === 0 ? (
            <p className="ds-pad ins-card-sub">No driver has given a score for this quarter.</p>
          ) : (
            <>
              <label className="ds-pad ds-only">
                <input type="checkbox" checked={onlyUnhappy} onChange={(e) => setOnlyUnhappy(e.target.checked)} /> Unhappy drivers only
              </label>
              <div className="ins-table-scroll">
                <table className="ins-table">
                  <thead>
                    <tr>
                      <th>Score</th>
                      <th>Case</th>
                      <th>What they said</th>
                      <th>Technician</th>
                      <th>Day</th>
                    </tr>
                  </thead>
                  <tbody>
                    {answers.map((a) => (
                      <tr key={a.job_id}>
                        <td>
                          <span className={`ds-score${a.unhappy ? " is-bad" : ""}`}>{a.score}</span>
                        </td>
                        <td>
                          <Link to={`/jobs/${a.job_id}`}>{a.caseNumber || "Open the job"}</Link>
                          <div className="ins-hint">{[a.plate, a.service && jobTypeLabel(a.service)].filter(Boolean).join(" · ")}</div>
                        </td>
                        <td>
                          {a.comment || (a.tags.length ? "" : "—")}
                          {a.tags.length > 0 && <div className="ins-hint">{a.tags.map((t) => TAG_NAMES[t] || t).join(", ")}</div>}
                        </td>
                        <td>{a.technician || "—"}</td>
                        <td>{dayText(a.at)}</td>
                      </tr>
                    ))}
                    {answers.length === 0 && (
                      <tr>
                        <td colSpan={5}>No unhappy driver this quarter.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
