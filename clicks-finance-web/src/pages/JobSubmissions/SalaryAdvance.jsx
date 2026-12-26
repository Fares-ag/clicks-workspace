import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import SalaryAdvanceForm from "../../components/SalaryAdvanceForm.jsx";
import {
  useDecideSalaryAdvanceMutation,
  useGetSalaryAdvanceFormQuery,
  useGetSalaryAdvanceQuery,
} from "../../store/papersApi";
import { cur } from "../../utils/market";
import { SendMoneyDialog, whoDecided } from "./SalaryAdvances.jsx";
import { Banner, Check, Cross, Field, Loaded, Notice, Ok, PageHead, Pill, Tick } from "./parts.jsx";
import { PAY_METHODS, amountFrom, dayText, errorText, monthText, plain, shiftMonth, when, withCurrency } from "./papersUi";
import "../../styles/letter.css";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

const LIST = "/job-submissions/salary-advances";
const back = (
  <Link to={LIST} className="jp-back">
    ← Salary advances
  </Link>
);

/** The A4 form shrunk to the width of its card. */
function FormPreview({ id }) {
  const { data, isError } = useGetSalaryAdvanceFormQuery(id);
  const frame = useRef(null);
  const [size, setSize] = useState({ scale: 0.5, height: 500 });
  useLayoutEffect(() => {
    if (!data || !frame.current) return undefined;
    const fit = () => {
      const sheet = frame.current?.querySelector(".doc-sheet");
      if (!sheet) return;
      const scale = frame.current.clientWidth / sheet.offsetWidth;
      setSize({ scale, height: sheet.offsetHeight * scale });
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(frame.current);
    return () => watch.disconnect();
  }, [data]);
  if (isError) return <p>There is no form for this request.</p>;
  if (!data) return <p>Loading the form…</p>;
  return (
    <div ref={frame} className="jp-form-frame" style={{ height: size.height }}>
      <div className="doc-page jp-form-scaled" style={{ transform: `scale(${size.scale})` }}>
        <SalaryAdvanceForm letter={data.form} />
      </div>
    </div>
  );
}

/** "QAR 340 in January and QAR 160 in February." */
function planText(amount, month, most) {
  if (!amount || !month) return "";
  const each = most ? Math.min(most, amount) : amount;
  const months = Math.ceil(Math.round((amount / each) * 1000) / 1000);
  if (months === 1) return `${withCurrency(amount)} in ${monthText(month, { year: false })}.`;
  const last = Math.round((amount - each * (months - 1)) * 100) / 100;
  if (months === 2) {
    return `${withCurrency(each)} in ${monthText(month, { year: false })} and ${withCurrency(last)} in ${monthText(shiftMonth(month, 1), { year: false })}.`;
  }
  return `${withCurrency(each)} a month from ${monthText(month)}, and ${withCurrency(last)} in ${monthText(shiftMonth(month, months - 1))}.`;
}

function Rules({ terms }) {
  return (
    <section className="jp-card">
      <div className="jp-card-head">
        <h2>The rules</h2>
      </div>
      <ul className="jp-rules">
        {terms.map((term) => (
          <li key={term.key} className={term.ok ? "yes" : "no"}>
            {term.ok ? <Tick /> : <Cross />}
            <span>{term.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SignedForm({ id }) {
  return (
    <section className="jp-card">
      <div className="jp-card-head">
        <h2>Signed form</h2>
        <Link to={`${LIST}/${id}/form`} className="money-link">
          Open
        </Link>
      </div>
      <FormPreview id={id} />
    </section>
  );
}

function Decide({ data, amountText, setAmountText }) {
  const { advance } = data;
  const navigate = useNavigate();
  const [month, setMonth] = useState(data.first_month);
  const [most, setMost] = useState(data.monthly_limit ? String(Math.min(data.monthly_limit, advance.amount)) : "");
  const [note, setNote] = useState("");
  const [exception, setException] = useState(false);
  const [error, setError] = useState("");
  const [decide, { isLoading }] = useDecideSalaryAdvanceMutation();
  const amount = amountFrom(amountText);
  const perMonth = amountFrom(most);
  const failed = data.terms.filter((t) => !t.ok);
  const hard = failed.filter((t) => t.key !== "one_at_a_time");
  const overlap = failed.some((t) => t.key === "one_at_a_time");
  const canApprove =
    amount !== null && amount <= advance.amount && !hard.length && (!overlap || (exception && note.trim())) && (most.trim() === "" || perMonth !== null);
  const send = async (action) => {
    setError("");
    if (action === "refuse" && note.trim().length < 3) {
      setError("Write why, so the technician knows.");
      return;
    }
    try {
      await decide({
        id: advance.id,
        action,
        note: note.trim(),
        ...(action === "approve" ? { amount, first_month: month, per_month: perMonth || 0, ...(exception ? { exception: true } : {}) } : {}),
      }).unwrap();
      navigate(LIST);
    } catch (err) {
      setError(errorText(err));
    }
  };
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(data.first_month, i));
  return (
    <>
      <PageHead
        title={`Salary advance, ${advance.name}`}
        sub={[advance.ref_no, `${advance.source === "app" ? "Asked in the app on" : "Recorded by HR on"} ${when(advance.asked_at)}`, advance.source === "app" ? "Signed" : ""].filter(Boolean).join(" · ")}
        back={back}
      >
        <button type="button" className="settlement-secondary-btn" disabled={isLoading} onClick={() => send("refuse")}>
          Say no
        </button>
        <button type="button" className="jp-btn" disabled={!canApprove || isLoading} onClick={() => send("approve")}>
          {isLoading ? "Saving…" : `Approve ${withCurrency(amount || 0)}`}
        </button>
      </PageHead>
      <Banner tone="blue">
        <strong>HR has this request too.</strong> Whoever answers first decides, and it closes for the other.
      </Banner>
      {error ? <Notice notice={{ error: true, text: error }} onClose={() => setError("")} /> : null}
      <div className="jp-check-page">
        <div className="jp-column">
          <Rules terms={data.terms} />
          <section className="jp-card">
            <div className="jp-card-head">
              <h2>Paying it back</h2>
              {amount !== null && amount < advance.amount ? <Pill tone="amber">Asked for {plain(advance.amount)}</Pill> : null}
            </div>
            <div className="jp-grid jp-grid--3">
              <Field label={`Amount approved (${cur()})`}>
                <input inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
              </Field>
              <Field label="First month it comes off pay">
                <select value={month} onChange={(e) => setMonth(e.target.value)}>
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {monthText(m)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`Most each month (${cur()})`}>
                <input inputMode="decimal" value={most} onChange={(e) => setMost(e.target.value)} />
              </Field>
            </div>
            <p className="jp-hint">
              {amount > advance.amount
                ? `Not more than the ${withCurrency(advance.amount)} that was asked for.`
                : `${planText(amount, month, perMonth && data.monthly_limit ? Math.min(perMonth, data.monthly_limit) : perMonth || data.monthly_limit)} Payroll takes it off by itself.`}
            </p>
          </section>
          <section className="jp-card jp-stack">
            {overlap && !hard.length ? (
              <Check checked={exception} onChange={setException} label="Approve it as an exception" hint="Another advance is still being paid back. The note says why." />
            ) : null}
            <Field label={overlap && exception ? "Note (needed for an exception)" : "Note (needed only when you say no)"} hint="The technician sees this note when you say no or approve less.">
              <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </section>
        </div>
        <SignedForm id={advance.id} />
      </div>
    </>
  );
}

function Answered({ data }) {
  const { advance } = data;
  const [sending, setSending] = useState(false);
  const yes = advance.status === "approved";
  return (
    <>
      <PageHead title={`Salary advance, ${advance.name}`} sub={`${advance.ref_no} · Asked on ${when(advance.asked_at)}`} back={back}>
        {yes && !advance.paid ? (
          <button type="button" className="jp-btn" onClick={() => setSending(true)}>
            Send the money
          </button>
        ) : null}
      </PageHead>
      <div className="jp-check-page">
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>The answer</h2>
            {yes ? <Ok>Yes</Ok> : <Pill tone="red">No</Pill>}
          </div>
          <dl className="jp-lines">
            <div>
              <dt>Asked for</dt>
              <dd>{plain(advance.amount)}</dd>
            </div>
            {yes ? (
              <div>
                <dt>Approved</dt>
                <dd>{plain(advance.approved_amount)}</dd>
              </div>
            ) : null}
            <div>
              <dt>By</dt>
              <dd>{`${whoDecided(advance)}, ${when(advance.decided_at)}`}</dd>
            </div>
            {advance.note ? (
              <div>
                <dt>Note</dt>
                <dd>{advance.note}</dd>
              </div>
            ) : null}
            {yes && advance.first_month ? (
              <div>
                <dt>Comes off pay from</dt>
                <dd>{monthText(advance.first_month)}</dd>
              </div>
            ) : null}
            {advance.paid ? (
              <div>
                <dt>Money sent</dt>
                <dd>{[dayText(advance.paid.day), PAY_METHODS[advance.paid.method], advance.paid.reference, `by ${advance.paid.by}`].filter(Boolean).join(", ")}</dd>
              </div>
            ) : null}
            {advance.remaining !== null && yes ? (
              <div>
                <dt>Still to pay back</dt>
                <dd>{plain(advance.remaining)}</dd>
              </div>
            ) : null}
          </dl>
        </section>
        <SignedForm id={advance.id} />
      </div>
      {sending ? <SendMoneyDialog row={advance} onClose={() => setSending(false)} onDone={() => setSending(false)} /> : null}
    </>
  );
}

export default function SalaryAdvance() {
  const { id } = useParams();
  const [amountText, setAmountText] = useState("");
  const [asked, setAsked] = useState(null);
  // The rules are checked again for the amount being typed.
  useEffect(() => {
    const amount = amountFrom(amountText);
    if (amount === null) return undefined;
    const timer = window.setTimeout(() => setAsked(amount), 400);
    return () => window.clearTimeout(timer);
  }, [amountText]);
  const query = useGetSalaryAdvanceQuery({ id, amount: asked });
  const first = query.data?.advance?.amount;
  useEffect(() => {
    if (first && amountText === "") setAmountText(String(first));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first]);
  return (
    <div className="money-page jp-page">
      <Loaded query={query}>
        {(data) =>
          data.advance.status === "requested" ? (
            <Decide data={data} amountText={amountText} setAmountText={setAmountText} />
          ) : (
            <Answered data={data} />
          )
        }
      </Loaded>
    </div>
  );
}

/** The whole form, to read or print. */
export function SalaryAdvanceFormPage() {
  const { id } = useParams();
  const query = useGetSalaryAdvanceFormQuery(id);
  const navigate = useNavigate();
  return (
    <Loaded query={query}>
      {(data) => (
        <div className="doc-page">
          <div className="doc-toolbar">
            <button type="button" className="settlement-secondary-btn" onClick={() => navigate(`${LIST}/${id}`)}>
              Back
            </button>
            <span className="doc-toolbar-note">Reference {data.form.ref_no}</span>
            <button type="button" className="jp-btn" onClick={() => window.print()}>
              Print or save as PDF
            </button>
          </div>
          <SalaryAdvanceForm letter={data.form} />
        </div>
      )}
    </Loaded>
  );
}
