import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useListVanReceiptsQuery } from "../../store/papersApi";
import { Loaded, Ok, PageHead, Pager, PapersTabs, Pill } from "./parts.jsx";
import { KIND_LABELS, PAID_WITH, SEND_BACK_REASONS, firstName, plain, waitingText, when } from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

function MoneyUsed({ row }) {
  if (row.paid_with === "company") {
    return (
      <>
        From finance
        {row.money_request ? (
          <span className="jp-muted">{` · ${row.money_request.label}, ${plain(row.money_request.amount)} sent`}</span>
        ) : null}
      </>
    );
  }
  if (row.paid_with === "own") {
    return (
      <>
        Own money <span className="jp-muted">· to give back</span>
      </>
    );
  }
  return PAID_WITH[row.paid_with];
}

function State({ row }) {
  if (row.status === "sent_back") return <Pill tone="amber">Sent back, {SEND_BACK_REASONS[row.sent_back?.reason]?.toLowerCase() || "used before"}</Pill>;
  if (row.status === "counted") return <Ok>{row.kind === "batteries" ? "Added to the van" : row.settlement?.number ? "In the settlement" : "Counted"}</Ok>;
  if (row.same_receipts?.length) return <Pill tone="red">Same receipt twice?</Pill>;
  return <Pill tone={row.waiting_days >= 3 ? "red" : "amber"}>{waitingText(row.waiting_days)}</Pill>;
}

export default function VanReceipts() {
  const [page, setPage] = useState(1);
  const query = useListVanReceiptsQuery({ page }, { pollingInterval: 60000 });
  return (
    <div className="money-page jp-page">
      <PageHead title="Van receipts" sub="Batteries in bulk and petrol, not for one job. Check each one once." />
      <PapersTabs />
      <Loaded query={query}>
        {(data) => {
          const left = data.rows.filter((r) => r.left_over > 0 && r.money_request);
          return (
            <>
              <section className="jp-card jp-card--table">
                <div className="money-table-wrap">
                  <table className="money-table jp-table">
                    <thead>
                      <tr>
                        <th>Sent</th>
                        <th>Technician</th>
                        <th>What</th>
                        <th>Total</th>
                        <th>Money used</th>
                        <th>Status</th>
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row) => (
                        <tr key={row.id}>
                          <td data-label="Sent" className="jp-nowrap">{when(row.sent_at)}</td>
                          <td data-label="Technician" className="jp-id">{row.technician.name}</td>
                          <td data-label="What">{`${KIND_LABELS[row.kind]}${row.batteries ? `, ${row.batteries}` : ""}`}</td>
                          <td data-label="Total">{plain(row.total)}</td>
                          <td data-label="Money used"><MoneyUsed row={row} /></td>
                          <td data-label="Status"><State row={row} /></td>
                          <td className="jp-actions-cell">
                            <div className="jp-row-actions">
                              <Link
                                to={`/job-submissions/van-receipts/${row.id}`}
                                className={row.status === "waiting" ? "jp-btn" : "settlement-secondary-btn"}
                              >
                                {row.status !== "waiting" ? "Open" : row.same_receipts?.length ? "Look" : "Check"}
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {!data.rows.length ? (
                        <tr>
                          <td colSpan={7} className="money-empty">No van receipts yet.</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </section>
              <Pager page={data.page} total={data.total} limit={data.limit} onPage={setPage} />
              <section className="jp-card">
                <p>
                  <strong>Money from finance</strong> is matched with the money request, so you see what was sent and what
                  was spent.
                  {left.map((r) => ` ${r.money_request.label}: ${plain(r.left_over)} is left with ${firstName(r.technician.name)}.`)}
                </p>
              </section>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}
