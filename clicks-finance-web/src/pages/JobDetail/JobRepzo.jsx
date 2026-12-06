import React from "react";
import { Link } from "react-router-dom";
import { useGetJobRepzoItemsQuery } from "../../store/repzoApi";
import { KIND_LABELS, money, repzoDocument, standing } from "../Repzo/repzoUi";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "../Repzo/Repzo.css";

/**
 * Where this job stands in Repzo's books: its invoice, and any refund or
 * inspection fee. Shown only where the books are kept in Repzo and something
 * of this job has been queued for it.
 */
function JobRepzo({ jobId }) {
  const { data } = useGetJobRepzoItemsQuery(jobId, { skip: !jobId });
  if (!data?.available || !data.items?.length) return null;

  return (
    <section className="job-detail-card">
      <h2>Repzo</h2>
      {data.items.map((item) => {
        const state = standing(item);
        const document = repzoDocument(item);
        return (
          <div key={item.id} className="rz-job-row">
            <span className={`mr-pill rz-pill--${state.tone}`}>{state.text}</span>
            <div>
              <div className="mr-strong">
                {KIND_LABELS[item.kind]}
                {document ? ` · ${document}` : ""}
                {item.amount != null ? ` · ${money(item.amount, item.currency)}` : ""}
              </div>
              {item.last_error ? <div className="mr-reason">{item.last_error}</div> : null}
              {item.note ? <div className="mr-reason">{item.note}</div> : null}
              {item.changed_after_sent ? (
                <div className="mr-reason">
                  Audited again with another total after it was sent. Repzo still has the first one.
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
      <p className="job-detail-card-note">
        Sent to Repzo by itself after the audit.{" "}
        <Link to="/repzo" className="money-link">
          Open the Repzo page
        </Link>
      </p>
    </section>
  );
}

export default JobRepzo;
