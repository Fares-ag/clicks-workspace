import React, { useState } from "react";
import { useAskSkippedCardMutation, useCloseSkippedCardMutation, useListSkippedCardsQuery } from "../../store/papersApi";
import { Banner, Choices, Dialog, Field, Loaded, Notice, Ok, PageHead, PapersTabs, Pill } from "./parts.jsx";
import { SKIPPED_ANSWERS, errorText, firstName, plural, shortDay } from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

function AnswerDialog({ row, onClose, onDone }) {
  const [answer, setAnswer] = useState(row.answer || "");
  const [note, setNote] = useState(row.note || "");
  const [error, setError] = useState("");
  const [close, { isLoading }] = useCloseSkippedCardMutation();
  const submit = async () => {
    setError("");
    try {
      await close({ number: row.number, technicianId: row.technician_id, answer, note: note.trim() }).unwrap();
      onDone();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog
      title={`What happened to ${row.number}?`}
      sub={`${row.technician.name} · between ${row.before.number} and ${row.after.number}`}
      busy={isLoading}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Save and close"
      submitDisabled={!answer}
      error={error}
    >
      <Choices
        name="answer"
        value={answer}
        onChange={setAnswer}
        options={Object.entries(SKIPPED_ANSWERS).map(([value, label]) => ({ value, label }))}
      />
      <Field label="Note (optional)">
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Dialog>
  );
}

function Status({ row }) {
  if (row.closed) return <Ok>{SKIPPED_ANSWERS[row.answer]}</Ok>;
  if (row.answer) return <Pill tone="blue">{firstName(row.technician.name)} says: {SKIPPED_ANSWERS[row.answer].toLowerCase()}</Pill>;
  if (row.asked_at) return <Pill tone="amber">Asked {shortDay(row.asked_at)}</Pill>;
  return <Pill tone="amber">Not explained</Pill>;
}

export default function SkippedCards() {
  const query = useListSkippedCardsQuery();
  const [ask, { isLoading: asking }] = useAskSkippedCardMutation();
  const [answering, setAnswering] = useState(null);
  const [notice, setNotice] = useState(null);
  const send = async (row) => {
    try {
      await ask({ number: row.number, technicianId: row.technician_id }).unwrap();
      setNotice({ text: `${row.technician.name} was asked about job card ${row.number}.` });
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    }
  };
  return (
    <div className="money-page jp-page">
      <PageHead title="Skipped job cards" sub="Numbers in a technician’s book that never came in." />
      <PapersTabs />
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Loaded query={query}>
        {(data) => (
          <>
            {data.open ? (
              <Banner>
                <strong>{plural(data.open, "number")} {data.open === 1 ? "needs" : "need"} an answer.</strong> A number shows
                here when a later one from the same book is already used.
              </Banner>
            ) : null}
            <section className="jp-card jp-card--table">
              <div className="money-table-wrap">
                <table className="money-table jp-table">
                  <thead>
                    <tr>
                      <th>Number</th>
                      <th>Technician</th>
                      <th>Before it</th>
                      <th>After it</th>
                      <th>Status</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <tr key={`${row.technician_id}-${row.number}`}>
                        <td className="jp-id">{row.number}</td>
                        <td data-label="Technician">{row.technician.name}</td>
                        <td data-label="Before it">
                          {row.before.number} <span className="jp-muted">· {shortDay(row.before.at)}</span>
                        </td>
                        <td data-label="After it">
                          {row.after.number} <span className="jp-muted">· {shortDay(row.after.at)}</span>
                        </td>
                        <td data-label="Status">
                          <Status row={row} />
                          {row.note ? <div className="mr-sub">{row.note}</div> : null}
                        </td>
                        <td className="jp-actions-cell">
                          {row.closed ? (
                            <div className="jp-row-actions jp-muted">Closed {shortDay(row.closed_at)}</div>
                          ) : (
                            <div className="jp-row-actions">
                              {row.answer ? null : (
                                <button type="button" className="settlement-secondary-btn" disabled={asking} onClick={() => send(row)}>
                                  Ask {firstName(row.technician.name)}
                                </button>
                              )}
                              <button type="button" className="jp-btn" onClick={() => setAnswering(row)}>
                                {row.answer ? "Confirm" : "Add the answer"}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!data.rows.length ? (
                      <tr>
                        <td colSpan={6} className="money-empty">No number is missing.</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </Loaded>
      {answering ? (
        <AnswerDialog
          row={answering}
          onClose={() => setAnswering(null)}
          onDone={() => {
            setNotice({ text: `Job card ${answering.number} is closed.` });
            setAnswering(null);
          }}
        />
      ) : null}
    </div>
  );
}
