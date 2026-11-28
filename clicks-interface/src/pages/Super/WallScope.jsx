import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { useGetSuperHeatMapQuery, useSetWallAimMutation } from "../../store/superInsightsApi";
import { num } from "./superKit";

/**
 * The telescope: a head-office phone points the wall screen.
 *
 * The phone shows the country's jobs of the last year as dots and a circle.
 * Drag the circle (or tilt the phone) and the wall flies there and shows how
 * many of the year's jobs are inside it. Counts only: no names, no addresses.
 *
 * It is opened from the QR code on the wall, which carries this page's address
 * and nothing else. The phone must be signed in to head office; the server
 * refuses anyone else. The wall lets go 30 seconds after the phone stops.
 */
const KM_PER_LAT = 110.57;
const KM_PER_LNG = 111.32;
const SEND_EVERY_MS = 300;
const KEEP_ALIVE_MS = 10000;
const dayOf = (date) => date.toISOString().slice(0, 10);

function WallScope() {
  const today = useMemo(() => new Date(), []);
  const { data: heat } = useGetSuperHeatMapQuery({ from: dayOf(new Date(today.getTime() - 365 * 86400000)), to: dayOf(today) });
  const [setAim] = useSetWallAimMutation();
  const places = useMemo(() => (heat?.countries || []).filter((c) => c.jobs > 0).sort((a, b) => b.jobs - a.jobs), [heat]);
  const [code, setCode] = useState(null);
  const place = places.find((p) => p.code === code) || places[0] || null;
  const canvasRef = useRef(null);
  const [at, setAt] = useState(null); // [x, y] in km from the country's middle
  const [km, setKm] = useState(5);
  const [tilt, setTilt] = useState(false);
  const [sent, setSent] = useState(null);
  const [problem, setProblem] = useState("");
  const view = useRef(null);
  const lastSent = useRef(0);
  const pending = useRef(null);

  // The country in km about its middle, fitted to the phone's width.
  const shape = useMemo(() => {
    if (!place) return null;
    const lat0 = place.center.lat;
    const lng0 = place.center.lng;
    const kmPerLng = Math.cos((lat0 * Math.PI) / 180) * KM_PER_LNG;
    const toKm = (lat, lng) => [(lng - lng0) * kmPerLng, -(lat - lat0) * KM_PER_LAT];
    const toPlace = (x, y) => ({ lat: lat0 - y / KM_PER_LAT, lng: lng0 + x / kmPerLng });
    const points = (place.points || []).map((p) => ({ at: toKm(p.lat, p.lng), jobs: p.jobs }));
    const xs = points.map((p) => p.at[0]);
    const ys = points.map((p) => p.at[1]);
    const box = points.length ? { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) } : { x1: -30, x2: 30, y1: -30, y2: 30 };
    const busiest = [...points].sort((a, b) => b.jobs - a.jobs)[0];
    return { toKm, toPlace, points, box, start: busiest ? busiest.at : [0, 0] };
  }, [place]);

  useEffect(() => {
    if (shape) setAt(shape.start);
  }, [shape]);

  // How many of the year's jobs are inside the circle.
  const inside = useMemo(() => {
    if (!shape || !at) return 0;
    return shape.points.reduce((n, p) => n + (Math.hypot(p.at[0] - at[0], p.at[1] - at[1]) <= km ? p.jobs : 0), 0);
  }, [shape, at, km]);

  // Tell the wall, not more than a few times a second, and again now and then so it does not let go.
  const send = (force = false) => {
    if (!shape || !at || !place) return;
    const body = { country: place.code, ...shape.toPlace(at[0], at[1]), km };
    pending.current = body;
    const wait = SEND_EVERY_MS - (Date.now() - lastSent.current);
    if (!force && wait > 0) return;
    lastSent.current = Date.now();
    pending.current = null;
    setAim(body)
      .unwrap()
      .then(() => {
        setSent(new Date());
        setProblem("");
      })
      .catch(() => setProblem("The wall could not be reached. Is this phone signed in to head office?"));
  };
  useEffect(() => {
    send();
    const flush = setInterval(() => pending.current && send(true), SEND_EVERY_MS);
    return () => clearInterval(flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, km, place?.code]);
  useEffect(() => {
    const alive = setInterval(() => send(true), KEEP_ALIVE_MS);
    return () => clearInterval(alive);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, km, place?.code]);
  // Leaving the page lets the wall go back to its own journey: on the way out
  // of the app, and when the tab is closed or the phone locks (a request that
  // outlives the page). Failing that, the wall lets go by itself after 30 seconds.
  const token = useSelector((state) => state.auth.token);
  useEffect(() => {
    const goodbye = () => {
      try {
        fetch(`${import.meta.env.VITE_API_BASE_URL}/super/wall/aim`, {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ off: true }),
        }).catch(() => {});
      } catch (e) {
        /* the wall lets go by itself */
      }
    };
    window.addEventListener("pagehide", goodbye);
    return () => {
      window.removeEventListener("pagehide", goodbye);
      setAim({ off: true });
    };
  }, [setAim, token]);

  // Drawing: the dots, and the circle.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !shape || !at) return;
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const { box } = shape;
    const scale = Math.min((width - 24) / Math.max(1, box.x2 - box.x1), (height - 24) / Math.max(1, box.y2 - box.y1));
    const cx = (box.x1 + box.x2) / 2;
    const cy = (box.y1 + box.y2) / 2;
    const sx = (x) => width / 2 + (x - cx) * scale;
    const sy = (y) => height / 2 + (y - cy) * scale;
    view.current = { scale, toKm: (px, py) => [(px - width / 2) / scale + cx, (py - height / 2) / scale + cy] };
    ctx.clearRect(0, 0, width, height);
    const most = Math.max(1, ...shape.points.map((p) => p.jobs));
    for (const p of shape.points) {
      ctx.globalAlpha = 0.25 + 0.6 * Math.sqrt(p.jobs / most);
      ctx.fillStyle = "#3b2f7a";
      ctx.fillRect(sx(p.at[0]) - 1, sy(p.at[1]) - 1, 2, 2);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#d6202f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx(at[0]), sy(at[1]), Math.max(6, km * scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(214, 32, 47, 0.1)";
    ctx.fill();
  }, [shape, at, km]);

  const moveTo = (event) => {
    if (!view.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    setAt(view.current.toKm(event.clientX - rect.left, event.clientY - rect.top));
  };

  // Tilt: the phone held like a telescope, tipping it moves the circle.
  useEffect(() => {
    if (!tilt) return undefined;
    let last = null;
    const onTurn = (e) => {
      if (e.beta == null || e.gamma == null) return;
      const now = performance.now();
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const speed = Math.max(2, km) * 1.2;
      const dx = (Math.max(-30, Math.min(30, e.gamma)) / 30) * speed * dt;
      const dy = (Math.max(-30, Math.min(30, e.beta - 40)) / 30) * speed * dt;
      if (Math.abs(dx) + Math.abs(dy) > 0.001) setAt((was) => (was ? [was[0] + dx, was[1] + dy] : was));
    };
    window.addEventListener("deviceorientation", onTurn);
    return () => window.removeEventListener("deviceorientation", onTurn);
  }, [tilt, km]);

  const useTilt = async () => {
    if (tilt) {
      setTilt(false);
      return;
    }
    try {
      const Ask = window.DeviceOrientationEvent;
      if (Ask && typeof Ask.requestPermission === "function") {
        const answer = await Ask.requestPermission();
        if (answer !== "granted") {
          setProblem("The phone did not allow its tilt to be used. Drag the circle instead.");
          return;
        }
      }
      setTilt(true);
    } catch (e) {
      setProblem("This phone cannot use its tilt here. Drag the circle instead.");
    }
  };

  const letGo = () => {
    setAim({ off: true });
    setSent(null);
  };

  return (
    <div className="wall-scope">
      <header>
        <div>
          <h1>Point the wall</h1>
          <p>Drag the circle; the wall screen flies there and counts the year's jobs inside it.</p>
        </div>
        <Link to="/wall">Wall</Link>
      </header>
      {places.length > 1 && (
        <div className="wall-scope-places">
          {places.map((p) => (
            <button key={p.code} type="button" className={p.code === place?.code ? "is-on" : ""} onClick={() => setCode(p.code)}>
              {p.name}
            </button>
          ))}
        </div>
      )}
      <canvas
        ref={canvasRef}
        className="wall-scope-map"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e);
        }}
        onPointerMove={(e) => e.buttons && moveTo(e)}
        aria-label="The country's jobs of the last year. Drag to move the circle."
        role="img"
      />
      <div className="wall-scope-count">
        <strong>{num(inside)}</strong> jobs in the last year within {km < 10 ? km.toFixed(1) : Math.round(km)} km
      </div>
      <label className="wall-scope-width">
        <span>How wide</span>
        <input type="range" min="0.5" max="40" step="0.5" value={km} onChange={(e) => setKm(Number(e.target.value))} />
      </label>
      <div className="wall-scope-buttons">
        <button type="button" onClick={useTilt} aria-pressed={tilt}>
          {tilt ? "Stop using tilt" : "Aim by tilting the phone"}
        </button>
        <button type="button" className="is-quiet" onClick={letGo}>
          Let the wall go
        </button>
      </div>
      <p className="wall-scope-note" role="status">
        {problem || (sent ? `The wall is following this phone (last told ${sent.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}).` : "Not pointing the wall.")}
      </p>
    </div>
  );
}

export default WallScope;
