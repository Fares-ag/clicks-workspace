// Where a towed car is going, on the case page: the garage or service centre,
// who chose it (a rule, the nearest, dispatch, the insurer, the driver), and
// every move with its reason. Staff who may open cases can move the car to
// another place, with a reason, until the garage has received it.
import { useEffect, useState } from "react";
import { api, savedSignIn } from "../api.js";
import { Dialog, Field, Note } from "./Bits.jsx";
import { when } from "../format.js";
import { isDealer } from "../terms.js";

const CHOSEN_BY = {
  rule: "picked by your tow rule",
  nearest: "the nearest",
  office: "chosen by Sanad's dispatch",
  insurer: "chosen by your team",
  driver: "chosen by the driver",
};
const MOVED_BY = { office: "Sanad's dispatch", insurer: "your team", driver: "the driver" };

function MoveDialog({ caseId, current, onClose, onMoved }) {
  const [places, setPlaces] = useState(null);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .caseDestinations(caseId)
      .then((d) => setPlaces(d.places.filter((p) => p.id !== current.id)))
      .catch((e) => setError(e.message));
  }, [caseId, current.id]);

  const move = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await api.moveCase(caseId, { branch_id: to, reason: reason.trim() });
      onMoved(res.destination);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const placeWord = isDealer() ? "service centre" : "garage";
  return (
    <Dialog
      title="Send the car somewhere else"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn g" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" disabled={busy || !to || reason.trim().length < 3} onClick={move}>
            {busy ? "Moving…" : "Move the car"}
          </button>
        </>
      }
    >
      <Note>{error}</Note>
      <div className="mut" style={{ marginBottom: 12 }}>
        The car is going to <b>{current.name}</b>. The technician and Sanad's dispatch are told of the change.
      </div>
      <Field label={`New ${placeWord}`}>
        <select className="inp" value={to} onChange={(e) => setTo(e.target.value)} disabled={!places}>
          <option value="">{places ? (places.length ? "Choose…" : `No other ${placeWord} is in use`) : "Loading…"}</option>
          {(places || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.distance_km != null ? ` · ${p.distance_km} km` : ""}
              {p.kind_text ? ` · ${p.kind_text}` : ""}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Why" style={{ marginTop: 10 }}>
        <input className="inp" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. The owner asked for the agency" />
      </Field>
    </Dialog>
  );
}

export default function DestinationCard({ c, onChanged }) {
  const [moving, setMoving] = useState(false);
  const d = c?.destination;
  if (!d) return null;
  const may = (savedSignIn()?.rights || []).includes("cases.open");
  const canMove = may && !d.received_at && !["cancelled", "completed"].includes(c.status);
  return (
    <div className="card pad" style={{ marginTop: 16 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
        <span className="ct">Where the car goes</span>
        {canMove ? (
          <button type="button" className="btn g sm no-print" onClick={() => setMoving(true)}>
            Send it somewhere else
          </button>
        ) : null}
      </div>
      <div className="kv">
        <span>{isDealer() ? "Service centre" : "Garage"}</span>
        <b>
          {d.name}
          {d.kind_text ? <small className="mut"> · {d.kind_text}</small> : null}
        </b>
        {d.address ? (
          <>
            <span>Address</span>
            <b>{d.address}</b>
          </>
        ) : null}
        <span>Chosen</span>
        <b>
          {d.rule ? `By your rule “${d.rule.name}”` : CHOSEN_BY[d.chosen_by] ? CHOSEN_BY[d.chosen_by].replace(/^./, (ch) => ch.toUpperCase()) : "—"}
          {d.distance_km != null ? <small className="mut"> · {d.distance_km} km from the car</small> : null}
        </b>
        {d.received_at ? (
          <>
            <span>Received</span>
            <b>{when(d.received_at)}</b>
          </>
        ) : null}
      </div>
      {d.changes?.length ? (
        <div style={{ marginTop: 12 }}>
          <small className="mut">Moved</small>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {d.changes.map((ch, i) => (
              <li key={i} style={{ marginBottom: 4 }}>
                {ch.from ? `From ${ch.from} to ${ch.to}` : `To ${ch.to}`} by {MOVED_BY[ch.by] || ch.by}
                {ch.reason ? `: ${ch.reason}` : ""}
                {ch.at ? <small className="mut"> · {when(ch.at)}</small> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {moving ? (
        <MoveDialog
          caseId={c.id}
          current={d}
          onClose={() => setMoving(false)}
          onMoved={() => {
            setMoving(false);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}
