import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useListSalaryAdvancesQuery, usePaySalaryAdvanceMutation } from "../../store/papersApi";
import { cur } from "../../utils/market";
import { qatarToday } from "../Jobs/jobFilters";
import { Choices, Dialog, Field, Loaded, Notice, Ok, PageHead, Pager, PapersTabs, Pill, TheySee, Tiles } from "./parts.jsx";
import { PAY_METHODS, dayText, errorText, plain, when, withCurrency } from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

const HOW = { fawran: "by Fawran", bank_transfer: "by bank transfer", cash: "in cash" };
export const whoDecided = (row) =>
  [row.decided_by, row.decided_in === "finance" ? "finance" : row.decided_in === "hr" ? "HR" : ""].filter(Boolean).join(", ");
const noYear = (day) => dayText(day).replace(/ \d{4}$/, "");

export function SendMoneyDialog({ row, onClose, onDone }) {
  const [method, setMethod] = useState("fawran");
  const [day, setDay] = useState(qatarToday());
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [pay, { isLoading }] = usePaySalaryAdvanceMutation();
  const submit = async () => {
    setError("");
    try {
      await pay({ id: row.id, method, date: day, reference: reference.trim() }).unwrap();
      onDone();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog
      title="Send the money"
      sub={`${row.ref_no} · ${row.name} · Approved by ${whoDecided(row)}, ${when(row.decided_at).split(",")[0]}`}
      busy={isLoading}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Mark as sent"
      submitDisabled={!day || day > qatarToday()}
      error={error}
    >
      <div className="jp-big-amount">
        {cur()} {plain(row.approved_amount)}
      </div>
      <p className="jp-label">How do you send it?</p>
      <Choices
        row
        name="method"
        value={method}
        onChange={setMethod}
        options={Object.entries(PAY_METHODS).map(([value, label]) => ({ value, label }))}
      />
      <div className="jp-grid jp-grid--2">
        <Field label="Sent on">
          <input type="date" value={day} max={qatarToday()} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label="Reference">
          <input value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <TheySee>{`We sent you ${withCurrency(row.approved_amount)} ${HOW[method]} on ${noYear(day)}.`}</TheySee>
      <p className="jp-hint" style={{ marginTop: 0 }}>Your name is saved with it. HR sees the same record.</p>
    </Dialog>
  );
}

function AnswerCell({ row }) {
  if (row.status === "requested") return <Pill tone="amber">Waiting</Pill>;
  if (row.status === "approved") {
    return (
      <>
        <Ok>{row.approved_amount !== row.amount ? `Yes, ${plain(row.approved_amount)}` : "Yes"}</Ok>
        <div className="mr-sub">{whoDecided(row)}</div>
      </>
    );
  }
  return (
    <>
      <Pill tone="red">{row.status === "refused" ? "No" : "Cancelled"}</Pill>
      <div className="mr-sub">{whoDecided(row)}</div>
    </>
  );
}

function MoneyCell({ row }) {
  if (row.status === "requested") return <span className="jp-muted">Not yet</span>;
  if (row.status !== "approved") return <span className="jp-muted">None</span>;
  if (!row.paid) return <Pill tone="amber">To send</Pill>;
  return (
    <>
      <Ok>Sent {noYear(row.paid.day)}</Ok>
      <div className="mr-sub">
        {[PAY_METHODS[row.paid.method], row.paid.reference].filter(Boolean).join(" ")}
        {row.remaining > 0 ? ` · ${plain(row.remaining)} left` : row.remaining === 0 ? " · paid back" : ""}
      </div>
    </>
  );
}

export default function SalaryAdvances() {
  const [page, setPage] = useState(1);
  const query = useListSalaryAdvancesQuery({ page }, { pollingInterval: 60000 });
  const [sending, setSending] = useState(null);
  const [notice, setNotice] = useState(null);
  return (
    <div className="money-page jp-page">
      <PageHead title="Salary advances" sub="Technicians ask in the app. HR or finance answers, whoever is first." />
      <PapersTabs />
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Loaded query={query}>
        {(data) => (
          <>
            <Tiles
              items={[
                { label: "Waiting for an answer", value: data.summary.waiting, tone: data.summary.waiting ? "red" : "" },
                { label: "Approved, money to send", value: data.summary.to_send, tone: data.summary.to_send ? "amber" : "" },
                { label: "Being paid back", value: plain(data.summary.being_paid_back) },
              ]}
            />
            <section className="jp-card jp-card--table">
              <div className="money-table-wrap">
                <table className="money-table jp-table">
                  <thead>
                    <tr>
                      <th>Request</th>
                      <th>Technician</th>
                      <th>Asked</th>
                      <th>Amount</th>
                      <th>Answer</th>
                      <th>Money</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <tr key={row.id}>
                        <td className="jp-id">{row.ref_no}</td>
                        <td data-label="Technician">{row.name}</td>
                        <td data-label="Asked" className="jp-nowrap">{when(row.asked_at)}</td>
                        <td data-label="Amount">{plain(row.amount)}</td>
                        <td data-label="Answer"><AnswerCell row={row} /></td>
                        <td data-label="Money"><MoneyCell row={row} /></td>
                        <td className="jp-actions-cell">
                          <div className="jp-row-actions">
                            {row.status === "approved" && !row.paid ? (
                              <button type="button" className="jp-btn" onClick={() => setSending(row)}>
                                Send the money
                              </button>
                            ) : null}
                            {data.can_decide ? (
                              <Link
                                to={`/job-submissions/salary-advances/${row.id}`}
                                className={row.status === "requested" ? "jp-btn" : "settlement-secondary-btn"}
                              >
                                Open
                              </Link>
                            ) : row.status === "requested" ? (
                              <span className="jp-muted">An admin answers</span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!data.rows.length ? (
                      <tr>
                        <td colSpan={7} className="money-empty">Nobody has asked for an advance yet.</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
            <Pager page={data.page} total={data.total} limit={data.limit} onPage={setPage} />
          </>
        )}
      </Loaded>
      {sending ? (
        <SendMoneyDialog
          row={sending}
          onClose={() => setSending(null)}
          onDone={() => {
            setNotice({ text: `Saved. ${sending.name} was told that the money is sent.` });
            setSending(null);
          }}
        />
      ) : null}
    </div>
  );
}
