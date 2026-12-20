import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { Empty, Loading, Note, Pill, Tile } from "../components/Bits.jsx";
import { count, minutes, phone, service, when } from "../format.js";

// After-sales: the dealership's cars being towed to its service centres, and
// the buttons that follow each one through the workshop. An After-sales login
// with a service centre sees only the cars going there.

const STAGE_PILL = { on_the_way: "way", delivered: "wait", received: "site", ready: "done", returned: "acc" };
const NEXT = {
  on_the_way: { step: "received", text: "Received" },
  delivered: { step: "received", text: "Received" },
  received: { step: "ready", text: "Ready" },
  ready: { step: "returned", text: "Returned" },
};

export default function Incoming() {
  const [show, setShow] = useState("active");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState("");

  const load = useCallback(() => {
    return api
      .incoming({ show })
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, [show]);

  useEffect(() => {
    setData(null);
    load();
    // The trucks move: read again every half minute.
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const mark = async (row, step) => {
    setWorking(`${row.id}:${step}`);
    try {
      await api.markIncoming(row.id, step);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking("");
    }
  };

  const s = data?.summary;
  return (
    <>
      <div className="hd">
        <div>
          <h1>Incoming</h1>
          <div className="sub">Cars towed to your service centres. Mark each one when it arrives, when it is ready and when it goes back.</div>
        </div>
        <div className="row">
          <select className="inp" style={{ width: 220 }} value={show} onChange={(e) => setShow(e.target.value)} aria-label="Which cars">
            <option value="active">Coming in and in the workshop</option>
            <option value="returned">Returned in the last 30 days</option>
          </select>
        </div>
      </div>

      {show === "active" ? (
        <div className="tiles">
          <Tile label="On the way" value={s ? count(s.on_the_way) : "—"} note="" />
          <Tile label="Delivered, not received" value={s ? count(s.delivered) : "—"} note="" />
          <Tile label="In the workshop" value={s ? count(s.in_workshop) : "—"} note="" />
          <Tile label="Ready for the owner" value={s ? count(s.ready) : "—"} note="" />
        </div>
      ) : null}

      <div className="card" style={{ overflow: "hidden" }}>
        <Note>{error}</Note>
        {!data ? (
          <Loading />
        ) : data.incoming.length === 0 ? (
          <Empty title={show === "active" ? "No car coming in" : "No car returned yet"}>
            {show === "active" ? "A tow of one of your cars to a service centre shows here." : "Cars given back in the last 30 days show here."}
          </Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Car and owner</th>
                  <th>Service centre</th>
                  <th>Where it is</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.incoming.map((r) => {
                  const next = NEXT[r.stage.key];
                  return (
                    <tr key={r.id}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <Link className="id" to={`/cases/${r.id}`}>
                          {r.caseNumber}
                        </Link>
                        <br />
                        <small>
                          {service(r.service)} · {when(r.requested_at)}
                        </small>
                      </td>
                      <td>
                        <span className="plate">{r.plate || "No plate yet"}</span> {r.car}
                        <br />
                        <small>
                          {r.driver?.name}
                          {r.driver?.phone ? ` · ${phone(r.driver.phone)}` : ""}
                        </small>
                      </td>
                      <td>{r.centre?.name || "—"}</td>
                      <td>
                        <Pill kind={STAGE_PILL[r.stage.key] || "acc"}>{r.stage.text}</Pill>
                        <br />
                        <small>
                          {r.stage.key === "on_the_way" && r.eta_minutes != null
                            ? `At the centre in about ${minutes(r.eta_minutes)}`
                            : r.returned_at
                              ? `Returned ${when(r.returned_at)}`
                              : r.ready_at
                                ? `Ready ${when(r.ready_at)}`
                                : r.received_at
                                  ? `Received ${when(r.received_at)}`
                                  : r.completed_at
                                    ? `Delivered ${when(r.completed_at)}`
                                    : ""}
                        </small>
                      </td>
                      <td className="r" style={{ whiteSpace: "nowrap" }}>
                        {next ? (
                          <button
                            type="button"
                            className="btn sm"
                            disabled={Boolean(working)}
                            onClick={() => mark(r, next.step)}
                          >
                            {working === `${r.id}:${next.step}` ? "Saving…" : next.text}
                          </button>
                        ) : null}
                        {r.stage.key === "received" ? (
                          <button
                            type="button"
                            className="btn g sm"
                            style={{ marginLeft: 8 }}
                            disabled={Boolean(working)}
                            onClick={() => mark(r, "returned")}
                          >
                            Returned
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
