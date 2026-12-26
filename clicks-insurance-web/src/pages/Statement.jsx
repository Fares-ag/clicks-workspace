import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Empty, Loading, Note } from "../components/Bits.jsx";
import { coverDay, dayKey, minutes, money, monthName, service, when } from "../format.js";
import { t, isDealer } from "../terms.js";
import { DealerStatementCars, DealerStatementMoves } from "../components/DealerParts.jsx";

const casesWord = (n) => (n === 1 ? "case" : "cases");

export default function Statement() {
  const [month, setMonth] = useState(dayKey().slice(0, 7));
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);

  useEffect(() => {
    if (!month) return undefined;
    let live = true;
    setAll(false);
    api
      .statement(month)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError("");
      })
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [month]);

  const s = data;
  const shown = s ? (all ? s.cases : s.cases.slice(0, 15)) : [];
  return (
    <>
      <div className="hd">
        <div>
          <h1>Statement</h1>
          <div className="sub">
            {isDealer()
              ? "Every car enrolled in the month at its plan's price, and covered cases outside a plan, priced by your contract."
              : "Every covered case completed in the month, priced by your contract."}
          </div>
        </div>
        <div className="row no-print">
          <input
            className="inp"
            type="month"
            value={month}
            max={dayKey().slice(0, 7)}
            onChange={(e) => setMonth(e.target.value)}
            style={{ width: 190 }}
            aria-label="Month"
          />
          <button type="button" className="btn g" onClick={() => api.downloadStatement(month).catch((e) => setError(e.message))}>
            <Icon name="down" /> Export to Excel
          </button>
          <button type="button" className="btn g" onClick={() => window.print()}>
            <Icon name="print" /> Print
          </button>
        </div>
      </div>
      <Note>{error}</Note>
      {error ? <div style={{ height: 16 }} /> : null}

      {!s ? (
        <Loading />
      ) : (
        <>
          <div className="two" style={{ gridTemplateColumns: "minmax(0,1fr) 340px" }}>
            <div className="card" style={{ overflow: "hidden" }}>
              <div className="card-hd ct">Summary for {monthName(s.month)}</div>
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Number</th>
                    <th>Rate</th>
                    <th className="r">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {s.lines.map((l) => (
                    <tr key={l.key}>
                      <td>{l.item}</td>
                      <td>{l.number}</td>
                      <td>{money(l.rate)}</td>
                      <td className="r" style={{ fontWeight: 600 }}>
                        {money(l.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card pad">
              <div className="mut">
                Total for {coverDay(s.first_day)} to {coverDay(s.open ? dayKey() : s.last_day)}
              </div>
              <div style={{ fontSize: 32, fontWeight: 600, margin: "4px 0 2px" }}>{money(s.total)}</div>
              <div className="mut">
                {s.covered_cases} covered {casesWord(s.covered_cases)} · {s.open ? "month still open" : "month closed"}
              </div>
              <div className="rule" style={{ margin: "14px 0" }} />
              <div className="kv">
                <span>Not covered</span>
                <b>
                  {s.not_covered} {casesWord(s.not_covered)}, paid by the driver
                </b>
                <span>Cancelled</span>
                <b>
                  {s.cancelled} {casesWord(s.cancelled)}, not charged
                </b>
                {s.plan_cases != null ? (
                  <>
                    <span>Inside a plan</span>
                    <b>
                      {s.plan_cases} {casesWord(s.plan_cases)}, in the plan's price
                    </b>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {/* A dealership: one line per car enrolled in the month. */}
          {isDealer() ? <DealerStatementCars s={s} /> : null}
          {isDealer() ? <DealerStatementMoves s={s} /> : null}

          <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
            <div className="card-hd">
              <span className="ct">Cases in this statement</span>
              <span className="mut">
                {s.cases.length > shown.length ? (
                  <>
                    Showing {shown.length} of {s.cases.length} ·{" "}
                    <button type="button" className="link no-print" onClick={() => setAll(true)}>
                      Show all
                    </button>
                  </>
                ) : (
                  `${s.cases.length} ${casesWord(s.cases.length)}`
                )}
              </span>
            </div>
            {s.cases.length === 0 ? (
              <Empty title="No covered case completed in this month" />
            ) : (
              <div className="scroll-x">
                <table>
                  <thead>
                    <tr>
                      <th>Case</th>
                      <th>Completed</th>
                      <th>Plate</th>
                      <th>{t("policy")}</th>
                      <th>{t("yourClaim")}</th>
                      <th>Service</th>
                      <th>Arrival</th>
                      <th className="r">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <Link className="id" to={`/cases/${c.id}`}>
                            {c.caseNumber}
                          </Link>
                        </td>
                        <td>{when(c.completed_at)}</td>
                        <td className="plate">{c.plate}</td>
                        <td>{c.policyNumber || "—"}</td>
                        <td>{c.claimNumber || "—"}</td>
                        <td>{service(c.service)}</td>
                        <td>{minutes(c.arrival_minutes)}</td>
                        <td className="r">{money(c.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
