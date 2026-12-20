import { useEffect, useState } from "react";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Empty, Loading, Note, Pager, Pill } from "../components/Bits.jsx";
import { service, when } from "../format.js";

// Workshop visits our technicians advised for the dealership's cars. After-sales
// calls the owner and records how it went. The technician is never named here.

const TABS = [
  ["all", "All"],
  ["new", "New"],
  ["called", "Called"],
  ["booked", "Booked"],
  ["not_needed", "Not needed"],
];

const STATUS_BUTTONS = [
  ["new", "New"],
  ["called", "Called"],
  ["booked", "Booked"],
  ["not_needed", "Not needed"],
];

const PILL = { new: "wait", called: "way", booked: "done", not_needed: "acc" };

function VisitRow({ v, canChange, onSaved, onError }) {
  const [note, setNote] = useState(v.status_note || "");
  const [busy, setBusy] = useState("");

  useEffect(() => setNote(v.status_note || ""), [v.status_note]);

  const save = (status) => {
    setBusy(status);
    api
      .setVisitAdvised(v.id, { status, note: note.trim() })
      .then((d) => onSaved(d.visit))
      .catch((err) => onError(err.message))
      .finally(() => setBusy(""));
  };

  return (
    <tr>
      <td>
        <b>{v.car || "—"}</b>
        <br />
        <small className="plate">{v.plate || "—"}</small>
      </td>
      <td>
        {v.owner.name || "—"}
        <br />
        <small>{v.owner.phone}</small>
      </td>
      <td style={{ maxWidth: 320 }}>
        {v.advised.note}
        <br />
        <small className="mut">
          {service(v.service)} · {v.caseNumber}
        </small>
      </td>
      <td>{when(v.advised.at)}</td>
      <td>
        <Pill kind={PILL[v.status] || "acc"}>{v.status_text}</Pill>
        {v.status_at ? (
          <>
            <br />
            <small className="mut">
              {when(v.status_at)}
              {v.status_by_name ? ` · ${v.status_by_name}` : ""}
            </small>
          </>
        ) : null}
      </td>
      <td style={{ minWidth: 300 }}>
        {canChange ? (
          <>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {STATUS_BUTTONS.map(([key, text]) => (
                <button
                  type="button"
                  key={key}
                  className={`chip${v.status === key ? " on" : ""}`}
                  disabled={!!busy}
                  onClick={() => save(key)}
                >
                  {busy === key ? "Saving…" : text}
                </button>
              ))}
            </div>
            <input
              className="inp"
              style={{ marginTop: 6, width: "100%" }}
              value={note}
              maxLength={500}
              placeholder="Note, such as the day booked"
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save(v.status)}
              onBlur={() => note.trim() !== (v.status_note || "") && save(v.status)}
              aria-label="Note"
            />
          </>
        ) : (
          <span className="mut">{v.status_note || "—"}</span>
        )}
      </td>
    </tr>
  );
}

export default function VisitsAdvised({ session }) {
  const [status, setStatus] = useState("new");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const rights = session?.rights || [];
  const canChange = !Array.isArray(rights) || !rights.length || rights.includes("visits.manage");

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
      .visitsAdvised({ status, q, page, limit: 25 })
      .then((d) => live && (setData(d), setError("")))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [status, q, page]);

  const saved = (visit) => {
    setError("");
    setData((d) => {
      if (!d) return d;
      const before = d.visits.find((x) => x.id === visit.id);
      const summary = { ...d.summary };
      if (before && before.status !== visit.status) {
        summary[before.status] = Math.max(0, (summary[before.status] || 0) - 1);
        summary[visit.status] = (summary[visit.status] || 0) + 1;
      }
      return { ...d, summary, visits: d.visits.map((x) => (x.id === visit.id ? visit : x)) };
    });
  };

  const s = data?.summary;
  return (
    <>
      <div className="hd">
        <div>
          <h1>Visits advised</h1>
          <div className="sub">Cars our technicians advised to visit your workshop. Call the owner and record how it went.</div>
        </div>
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="card-hd">
          <div className="tabs">
            {TABS.map(([key, text]) => (
              <button
                type="button"
                key={key}
                className={`chip${status === key ? " on" : ""}`}
                onClick={() => {
                  setStatus(key);
                  setPage(1);
                }}
              >
                {text}
                {s && key !== "all" ? ` (${s[key] || 0})` : ""}
              </button>
            ))}
          </div>
          <div className="search" style={{ width: 280 }}>
            <Icon name="search" />
            <input className="inp" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search owner, plate, car or case" />
          </div>
        </div>
        <Note>{error}</Note>
        {!data ? (
          <Loading />
        ) : data.visits.length === 0 ? (
          <Empty title="No visit advised">
            {q || status !== "all" ? "Nothing matches what you chose." : "When a technician advises a workshop visit, it is listed here."}
          </Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Car</th>
                  <th>Owner</th>
                  <th>What the technician advised</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Follow-up</th>
                </tr>
              </thead>
              <tbody>
                {data.visits.map((v) => (
                  <VisitRow key={v.id} v={v} canChange={canChange} onSaved={saved} onError={setError} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data ? <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} noun="visits" /> : null}
      </div>
    </>
  );
}
