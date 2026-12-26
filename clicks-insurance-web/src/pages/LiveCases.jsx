import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import MapView from "../components/MapView.jsx";
import { Empty, Loading, Note, StatusPill, Tile } from "../components/Bits.jsx";
import { ago, caseLine, minutes, service } from "../format.js";
import { demoOn } from "../demo/demoMode.js";

// The demo's sample vans move in seconds, so the demo looks again more often (nothing goes to the server).
const refreshMs = () => (demoOn() ? 3000 : 10000);
const PIN = { received: "#B54708", assigned: "#667085", accepted: "#667085", on_the_way: "#981F1F", on_site: "#C2410C", on_hold: "#B54708" };

export default function LiveCases() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [readAt, setReadAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [picked, setPicked] = useState("");
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      setData(await api.liveCases());
      setReadAt(Date.now());
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(load, refreshMs());
    const tick = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load]);

  const cases = data?.cases || [];
  const pins = useMemo(
    () =>
      cases
        .filter((c) => c.point)
        .map((c) => ({
          id: c.id,
          lat: c.point.lat,
          lng: c.point.lng,
          color: PIN[c.status] || "#981F1F",
          label: c.status === "on_the_way" || c.id === picked ? c.caseNumber : "",
        })),
    [cases, picked]
  );
  const techs = useMemo(
    () =>
      cases
        .filter((c) => c.technician)
        .map((c) => ({
          id: c.id,
          lat: c.technician.lat,
          lng: c.technician.lng,
          label: c.eta_minutes != null ? minutes(c.eta_minutes) : "",
          to: c.point && c.status !== "on_site" ? c.point : null,
        })),
    [cases]
  );
  const open = useCallback((id) => navigate(`/cases/${id}`), [navigate]);

  if (!data && !error) return <Loading />;
  const s = data?.summary || {};

  return (
    <>
      <div className="hd">
        <div>
          <h1>Live cases</h1>
          <div className="sub">
            Every open case of yours, as it happens.{readAt ? ` Updated ${ago(readAt, now)}.` : ""}
          </div>
        </div>
        <Link className="btn" to="/open">
          <Icon name="plus" /> Open a case
        </Link>
      </div>
      <Note>{error}</Note>
      {error ? <div style={{ height: 16 }} /> : null}

      <div className="tiles">
        <Tile label="Open cases" value={s.open ?? 0} note={s.waiting ? `${s.waiting} waiting for a technician` : ""} />
        <Tile
          label="On the way"
          value={s.on_the_way ?? 0}
          note={s.nearest_eta_minutes != null ? `Nearest arrives in ${minutes(s.nearest_eta_minutes)}` : ""}
        />
        <Tile label="On site now" value={s.on_site ?? 0} note="" />
        <Tile
          label="Arrival time today"
          value={s.today_arrival_minutes != null ? minutes(s.today_arrival_minutes) : "—"}
          note={
            s.today_arrival_minutes != null
              ? `Half of today's ${s.today_cases} ${s.today_cases === 1 ? "case" : "cases"}, or faster`
              : s.today_cases
                ? "No arrival yet today"
                : "No case yet today"
          }
        />
      </div>

      <div className="two">
        <div className="card map-card">
          <MapView pins={pins} techs={techs} height={560} onOpen={open} />
          <div className="legend">
            <span>
              <i style={{ background: "#981F1F" }} />
              Your customer
            </span>
            <span>
              <i style={{ background: "#2563EB" }} />
              Sanad technician
            </span>
          </div>
        </div>

        <div className="card" style={{ overflow: "hidden" }}>
          <div className="card-hd" style={{ borderBottom: "1px solid var(--line)" }}>
            <span className="ct">Open cases</span>
            <span className="mut">{cases.length}</span>
          </div>
          {cases.length === 0 ? (
            <Empty title="No open case">
              When you open a case, or a covered driver calls Sanad, it appears here.
            </Empty>
          ) : (
            cases.map((c) => (
              <Link
                key={c.id}
                to={`/cases/${c.id}`}
                className={`case-row${picked === c.id ? " on" : ""}`}
                onMouseEnter={() => setPicked(c.id)}
                onMouseLeave={() => setPicked("")}
              >
                <div className="a">
                  <span>
                    <span className="id">{c.caseNumber}</span> &nbsp;<b style={{ fontWeight: 600 }}>{service(c.service)}</b>
                  </span>
                  <StatusPill c={c} />
                </div>
                <div className="b">
                  <span className="mut">Plate {c.plate}</span>
                  <span className={`mut${c.status === "on_the_way" && c.eta_minutes != null ? " way" : ""}`}>{caseLine(c, now)}</span>
                </div>
              </Link>
            ))
          )}
        </div>
      </div>
    </>
  );
}
