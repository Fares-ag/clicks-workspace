import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import MonthlyReports from "./MonthlyReports.jsx";
import WonBack from "./WonBack.jsx";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Empty, Loading, Note, Tile } from "../components/Bits.jsx";
import { dayKey, minutes, service } from "../format.js";
import { DealerReport } from "../components/DealerParts.jsx";
import { isDealer } from "../terms.js";

/** Arrival time each day as bars, with the promised time as a dashed line. */
function DayChart({ days, target }) {
  const W = 680;
  const H = 210;
  const top = 26;
  const base = H - 30;
  const left = 34;
  const labelW = String(target).length * 7 + 62;
  const max = Math.max(target, ...days.map((d) => d.arrival_minutes || 0)) * 1.12 || 60;
  const y = (v) => base - (v / max) * (base - top);
  const slot = (W - left - labelW - 14) / Math.max(days.length, 7);
  const bw = Math.min(30, slot * 0.68);
  const every = Math.ceil(days.length / 16);
  const casesWord = (n) => (n === 1 ? "case" : "cases");
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Arrival time each day, in minutes">
      <line x1={left - 6} x2={W - 6} y1={base} y2={base} stroke="#E4E7EC" />
      <line x1={left - 6} x2={W - 6} y1={y(target)} y2={y(target)} stroke="#12B76A" strokeDasharray="5 5" strokeWidth="1.5" />
      {days.map((d, i) => {
        const x = left + labelW + 4 + i * slot + (slot - bw) / 2;
        const v = d.arrival_minutes;
        return (
          <g key={d.day}>
            {v != null ? (
              <>
                <rect x={x} y={y(v)} width={bw} height={Math.max(2, base - y(v))} rx="4" fill={v > target ? "#D2403A" : "#981F1F"}>
                  <title>{`${d.day}: ${v} min, ${d.cases} ${casesWord(d.cases)}`}</title>
                </rect>
                {days.length <= 20 ? (
                  <text x={x + bw / 2} y={y(v) - 6} fontSize="11" fill="#252525" fontWeight="600" textAnchor="middle">
                    {v}
                  </text>
                ) : null}
              </>
            ) : (
              <circle cx={x + bw / 2} cy={base - 4} r="2.5" fill="#D0D5DD">
                <title>{`${d.day}: ${d.cases} ${casesWord(d.cases)}, no arrival`}</title>
              </circle>
            )}
            {i % every === 0 ? (
              <text x={x + bw / 2} y={base + 18} fontSize="11" fill="#667085" textAnchor="middle">
                {Number(d.day.slice(8))}
              </text>
            ) : null}
          </g>
        );
      })}
      <g>
        <rect x={left - 6} y={y(target) - 9} width={String(target).length * 7 + 62} height="18" rx="9" fill="#ECFDF3" stroke="#ABEFC6" />
        <text x={left + 2} y={y(target) + 4} fontSize="11" fill="#067647" fontWeight="600">
          {target} min target
        </text>
      </g>
    </svg>
  );
}

/** The two tabs: the overview of any days, and the monthly report (pages/MonthlyReports.jsx). */
function ReportTabs({ tab, onTab }) {
  return (
    <div className="mr-tabs no-print" role="tablist">
      {[
        ["overview", "Overview"],
        ["monthly", "Monthly report"],
        // Dealerships: the repair work the tows brought in.
        ...(isDealer() ? [["won-back", "Won back"]] : []),
      ].map(([key, label]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => onTab(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab = asked === "monthly" ? "monthly" : asked === "won-back" && isDealer() ? "won-back" : "overview";
  const onTab = (key) => setParams(key === "overview" ? {} : { tab: key }, { replace: true });
  if (tab === "overview") return <Overview tabs={<ReportTabs tab={tab} onTab={onTab} />} />;
  if (tab === "won-back") {
    return (
      <>
        <div className="hd">
          <div>
            <h1>Reports</h1>
            <div className="sub">The repair work the tows brought to your service centres: repair orders, their value, and owners won back.</div>
          </div>
        </div>
        <ReportTabs tab={tab} onTab={onTab} />
        <WonBack />
      </>
    );
  }
  return (
    <>
      <div className="hd">
        <div>
          <h1>Reports</h1>
          <div className="sub">
            {isDealer()
              ? "How Sanad RSA kept its promise to your owners, month by month."
              : "How Sanad RSA kept its promise to your policyholders, month by month."}
          </div>
        </div>
      </div>
      <ReportTabs tab={tab} onTab={onTab} />
      <MonthlyReports />
    </>
  );
}

function Overview({ tabs }) {
  const today = dayKey();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!from || !to) return undefined;
    let live = true;
    api
      .reports({ from, to })
      .then((d) => {
        if (!live) return;
        setData(d);
        setError("");
      })
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [from, to]);

  const r = data;
  return (
    <>
      <div className="hd">
        <div>
          <h1>Reports</h1>
          <div className="sub">How quickly your customers were reached, measured from the call to the technician's arrival.</div>
        </div>
        <div className="row no-print">
          <input className="inp" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} style={{ width: 150 }} aria-label="From day" />
          <span className="mut">to</span>
          <input className="inp" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} style={{ width: 150 }} aria-label="To day" />
          <button type="button" className="btn g" onClick={() => api.downloadReport({ from, to }).catch((e) => setError(e.message))}>
            <Icon name="down" /> Export to Excel
          </button>
        </div>
      </div>
      {tabs}
      <Note>{error}</Note>
      {error ? <div style={{ height: 16 }} /> : null}

      {!r ? (
        <Loading />
      ) : (
        <>
          <div className="tiles three">
            <Tile label="Cases" value={r.cases} note={r.cancelled ? `${r.cancelled} more cancelled` : ""} />
            <Tile
              label="Arrival time"
              value={minutes(r.arrival_minutes)}
              note={r.arrived ? "Half of all cases, or faster" : "No arrival in these days"}
            />
            <Tile
              label={`Within the ${r.target_minutes} min target`}
              value={r.within_target_percent != null ? `${r.within_target_percent}%` : "—"}
              note={r.arrived ? `${r.within_target} of ${r.arrived} arrivals` : ""}
            />
          </div>

          {r.cases === 0 ? (
            <div className="card">
              <Empty title="No case in these days">Choose other days, or open a case.</Empty>
            </div>
          ) : (
            <div className="two">
              <div className="card pad">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="ct">Arrival time each day</span>
                  <span className="mut">Minutes: half of the day's cases, or faster</span>
                </div>
                <div style={{ marginTop: 10 }}>
                  <DayChart days={r.days} target={r.target_minutes} />
                </div>
                <div className="facts3">
                  <div>
                    <div className="mut">Time to accept</div>
                    <b>{minutes(r.accept_minutes)}</b>
                  </div>
                  <div>
                    <div className="mut">Nine in ten arrive within</div>
                    <b>{minutes(r.arrival_p90_minutes)}</b>
                  </div>
                  <div>
                    <div className="mut">Slowest case</div>
                    <b>{r.slowest ? minutes(r.slowest.arrival_minutes) : "—"}</b>{" "}
                    {r.slowest ? (
                      <Link className="id" style={{ fontSize: 13 }} to={`/cases/${r.slowest.id}`}>
                        {r.slowest.caseNumber}
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="card" style={{ overflow: "hidden" }}>
                <div className="card-hd ct">By service</div>
                <table>
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th>Cases</th>
                      <th>Arrival time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.services.map((s) => (
                      <tr key={s.service}>
                        <td>{service(s.service)}</td>
                        <td>{s.cases}</td>
                        <td>
                          <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                            <div className="bar" style={{ width: 90 }}>
                              <i style={{ width: `${Math.min(100, Math.round(((s.arrival_minutes || 0) / r.target_minutes) * 100))}%` }} />
                            </div>
                            {minutes(s.arrival_minutes)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {/* A dealership: by showroom, brand, model, year, and cover ending soon. */}
          {isDealer() && r.dealer ? <DealerReport d={r.dealer} /> : null}
        </>
      )}
    </>
  );
}
