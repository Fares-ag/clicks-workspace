import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useGetSettlementPapersQuery } from "../../store/papersApi";
import { WithoutPapersDialog } from "./dialogs.jsx";
import { Banner, Pill } from "./parts.jsx";
import { papersText, plain, plural, when } from "./papersUi";
import "./JobSubmissions.css";

/** How many jobs still have no papers: Close waits for them. */
export const usePapersMissing = (id, open) => {
  const { data } = useGetSettlementPapersQuery(id, { skip: !open });
  return data?.enabled ? data.not_ready.length : 0;
};

function rowState(row) {
  if (row.papers.status === "sent_back") return ["red", `Sent back. ${papersText(row)}`];
  const words = papersText(row);
  return ["amber", words === "None yet" ? "Not submitted" : words];
}

/** On the settlement: the jobs whose papers are not in, and what the papers added. */
export default function SettlementPapers({ id, technician }) {
  const { data } = useGetSettlementPapersQuery(id);
  const [without, setWithout] = useState(null);
  if (!data?.enabled || (!data.total && !data.added.length && !data.van_receipts_waiting)) return null;
  const waiting = data.not_ready.length;
  return (
    <div className="jp-page jp-column settlement-papers">
      {waiting ? (
        <Banner>
          <strong>
            {plural(waiting, "job")} {waiting === 1 ? "is" : "are"} not ready, so this settlement can’t be closed yet
          </strong>
          <br />
          The technician sends them in the app, or gives you the papers now.
        </Banner>
      ) : null}
      <section className="jp-card jp-card--table">
        <div className="jp-card-head">
          <h2>Papers for this settlement</h2>
          <span className="jp-muted">
            {data.in} of {plural(data.total, "job")} {data.in === 1 ? "is" : "are"} in
          </span>
        </div>
        {waiting ? (
          <div className="money-table-wrap">
            <table className="money-table jp-table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Service</th>
                  <th>Completed</th>
                  <th>Papers</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.not_ready.map((row) => {
                  const [tone, words] = rowState(row);
                  return (
                    <tr key={row.job.id}>
                      <td className="jp-id">{row.job.reference}</td>
                      <td data-label="Service">{row.job.service}</td>
                      <td data-label="Completed">{when(row.job.completed_at)}</td>
                      <td data-label="Papers">
                        <Pill tone={tone}>{words}</Pill>
                      </td>
                      <td className="jp-actions-cell">
                        <div className="jp-row-actions">
                          <Link to={`/job-submissions/${row.job.id}`} className="settlement-secondary-btn">
                            Handed in
                          </Link>
                          <button type="button" className="settlement-secondary-btn" onClick={() => setWithout(row)}>
                            Accept without papers
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {data.to_check.length || data.van_receipts_waiting ? (
          <p className="jp-papers-note">
            {data.to_check.length ? (
              <>
                {plural(data.to_check.length, "job")} {data.to_check.length === 1 ? "is" : "are"} in but not checked:{" "}
                {data.to_check.map((row, i) => (
                  <React.Fragment key={row.job.id}>
                    {i ? ", " : ""}
                    <Link to={`/job-submissions/${row.job.id}`} className="money-link">
                      {row.job.reference}
                    </Link>
                  </React.Fragment>
                ))}
                . Tips and receipts are added when you check them.{" "}
              </>
            ) : null}
            {data.van_receipts_waiting ? (
              <Link to="/job-submissions/van-receipts" className="money-link">
                {plural(data.van_receipts_waiting, "van receipt")} to check
              </Link>
            ) : null}
          </p>
        ) : null}
      </section>
      {data.added.length || data.tips.jobs ? (
        <section className="jp-card">
          <h2>Added from the papers</h2>
          <dl className="jp-lines">
            {data.added.map((line) => (
              <div key={line.id}>
                <dt>
                  <strong>{line.own_money ? `Own money, to give back to ${technician}` : "Paid from customers’ cash"}</strong>
                  {` · ${line.note}`}
                </dt>
                <dd>{plain(line.amount)}</dd>
              </div>
            ))}
            {data.tips.jobs ? (
              <div>
                <dt>
                  <strong>Tips on the job cards</strong> · {plural(data.tips.jobs, "job")}
                </dt>
                <dd>{plain(data.tips.amount)}</dd>
              </div>
            ) : null}
          </dl>
        </section>
      ) : null}
      {waiting ? (
        <section className="jp-card">
          <p>
            <strong>Accept without papers</strong> is for a lost or missing paper. It asks for a reason, and the reason stays
            on the job.
          </p>
        </section>
      ) : null}
      {without ? (
        <WithoutPapersDialog row={without} technician={technician} onClose={() => setWithout(null)} onDone={() => setWithout(null)} />
      ) : null}
    </div>
  );
}
