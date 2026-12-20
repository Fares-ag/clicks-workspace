import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Empty, Loading, Note, Pager, Pill, StatusPill } from "../components/Bits.jsx";
import { minutes, service, when } from "../format.js";
import { t } from "../terms.js";

const TABS = [
  ["all", "All"],
  ["open", "Open"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
];

export default function Cases() {
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  // Search a moment after the typing stops.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(typed.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [typed]);

  useEffect(() => {
    let live = true;
    api
      .cases({ status, q, from, to, page, limit: 25 })
      .then((d) => live && (setData(d), setError("")))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [status, q, from, to, page]);

  const pick = (fn) => (value) => {
    fn(value);
    setPage(1);
  };

  return (
    <>
      <div className="hd">
        <div>
          <h1>All cases</h1>
          <div className="sub">Every case of yours: the ones you opened, and the ones your covered drivers called in.</div>
        </div>
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="card-hd">
          <div className="tabs">
            {TABS.map(([key, text]) => (
              <button type="button" key={key} className={`chip${status === key ? " on" : ""}`} onClick={() => pick(setStatus)(key)}>
                {text}
              </button>
            ))}
          </div>
          <div className="row">
            <input className="inp" type="date" value={from} onChange={(e) => pick(setFrom)(e.target.value)} style={{ width: 150 }} aria-label="From day" />
            <span className="mut">to</span>
            <input className="inp" type="date" value={to} onChange={(e) => pick(setTo)(e.target.value)} style={{ width: 150 }} aria-label="To day" />
            <div className="search" style={{ width: 280 }}>
              <Icon name="search" />
              <input className="inp" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("casesSearch")} />
            </div>
          </div>
        </div>
        <Note>{error}</Note>
        {!data ? (
          <Loading />
        ) : data.cases.length === 0 ? (
          <Empty title="No case found">{q || from || to || status !== "all" ? "Nothing matches what you chose." : "Your cases will be listed here."}</Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Asked for</th>
                  <th>Plate</th>
                  <th>Service</th>
                  <th>Driver</th>
                  <th>{t("yourClaim")}</th>
                  <th>Status</th>
                  <th>Arrival</th>
                  <th>Cover</th>
                </tr>
              </thead>
              <tbody>
                {data.cases.map((c) => (
                  <tr key={c.id} className="click" onClick={() => navigate(`/cases/${c.id}`)}>
                    <td className="id">{c.caseNumber}</td>
                    <td>{when(c.requested_at)}</td>
                    <td className="plate">{c.plate}</td>
                    <td>{service(c.service)}</td>
                    <td>
                      {c.driver.name}
                      <br />
                      <small>{c.driver.phone}</small>
                    </td>
                    <td>{c.claimNumber || "—"}</td>
                    <td>
                      <StatusPill c={c} />
                    </td>
                    <td>{c.arrival_minutes != null ? minutes(c.arrival_minutes) : "—"}</td>
                    <td>{c.covered ? <Pill kind="done">Covered</Pill> : <Pill kind="no">Not covered</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data ? <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} noun="cases" /> : null}
      </div>
    </>
  );
}
