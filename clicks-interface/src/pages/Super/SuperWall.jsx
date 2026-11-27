import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetSuperAlertsQuery,
  useGetSuperHeatMapQuery,
  useGetSuperLaunchQuery,
  useGetSuperLiveMapQuery,
  useGetSuperOverviewQuery,
} from "../../store/superInsightsApi";
import { local, num, percent, usd } from "./superKit";
import WallCosmos from "./WallCosmos";
import { createWallSound } from "./WallSound";

/**
 * A screen to leave on the wall: today in every country, over a room of light.
 * No menus and nothing to click but the way out.
 *
 * Behind everything the country is drawn as a galaxy (WallCosmos): every star
 * a job from the last year where it happened, red veins joining the busiest
 * places, a bright light for each technician online now. It is the one screen
 * in head office that is dark, by the owner's wish for a piece to keep on
 * display; the colour of the veins is the Sanad red, lit.
 *
 * The figures over it are few and large, and they are the same ones the other
 * head-office pages show: jobs today, revenue, completed, cancelled,
 * technicians online, SOS waiting, each country's own clock, and what needs
 * attention, one line at a time.
 *
 * It has its own slow music (WallSound), made by the page as it plays, and a
 * bell for each new job. A browser lets a page sound only after a click or a
 * key, so opened cold it waits for one. The button by "Leave" turns it off.
 */
const dayOf = (date) => date.toISOString().slice(0, 10);

function useNow(everyMs = 20000) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** A number that climbs to its new value instead of jumping. */
function useClimb(target) {
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (target == null) return undefined;
    let frame = 0;
    const from = shown ?? 0;
    const began = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - began) / 1400);
      setShown(Math.round(from + (target - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return shown;
}

const timeIn = (now, timezone) => now.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", timeZone: timezone });

function clockIn(now, timezone) {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: timezone }).formatToParts(now);
  const of = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  return { hour: of("hour") % 24, minute: of("minute"), second: of("second") };
}

const TICKS = Array.from({ length: 12 }, (_, i) => i);

/** A clock in the country's own time, drawn in light. The second hand sweeps by itself. */
function Clock({ now, timezone }) {
  const { hour, minute, second } = clockIn(now, timezone);
  const [startedAt] = useState(() => {
    const d = new Date();
    return d.getSeconds() + d.getMilliseconds() / 1000;
  });
  return (
    <svg className="wall-clock" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="wall-clock-face" cx="50" cy="50" r="46" />
      {TICKS.map((i) => (
        <line key={i} className="wall-clock-tick" x1="50" y1="9" x2="50" y2={i % 3 === 0 ? 17 : 13} transform={`rotate(${i * 30} 50 50)`} />
      ))}
      <line className="wall-clock-hour" x1="50" y1="52" x2="50" y2="29" transform={`rotate(${(hour % 12) * 30 + minute * 0.5} 50 50)`} />
      <line className="wall-clock-minute" x1="50" y1="53" x2="50" y2="16" transform={`rotate(${minute * 6 + second * 0.1} 50 50)`} />
      <g className="wall-clock-second" style={{ animationDelay: `-${startedAt}s` }}>
        <line x1="50" y1="60" x2="50" y2="12" />
        <circle cx="50" cy="50" r="2.4" />
      </g>
    </svg>
  );
}

function CountryClock({ country, launch, now, showing }) {
  const done = launch?.done ?? 0;
  const total = launch?.total ?? 1;
  return (
    <div className={`wall-place${country.active ? " is-open" : ""}${showing ? " is-showing" : ""}`}>
      <Clock now={now} timezone={country.timezone} />
      <div className="wall-place-text">
        <div className="wall-place-name">{country.name}</div>
        <div className="wall-place-time">{timeIn(now, country.timezone)}</div>
        {!country.active && (
          <>
            <div className="wall-place-bar" role="img" aria-label={`${done} of ${total} steps done`}>
              <span style={{ width: `${(done / total) * 100}%` }} />
            </div>
            <div className="wall-place-note">Not open yet{launch ? ` · ${done} of ${total} steps` : ""}</div>
          </>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, sub, hot = false }) {
  return (
    <div className={`wall-stat${hot ? " is-hot" : ""}`}>
      <div className="wall-stat-value">{value}</div>
      <div className="wall-stat-label">{label}</div>
      {sub && <div className="wall-stat-sub">{sub}</div>}
    </div>
  );
}

function SuperWall() {
  const now = useNow();
  const day = dayOf(now);
  const yearAgo = useMemo(() => dayOf(new Date(Date.parse(day) - 365 * 86400000)), [day]);
  const { data } = useGetSuperOverviewQuery({ from: day, to: day }, { pollingInterval: 30000 });
  const { data: live } = useGetSuperLiveMapQuery(undefined, { pollingInterval: 15000 });
  const { data: alerts } = useGetSuperAlertsQuery(undefined, { pollingInterval: 30000 });
  const { data: launch } = useGetSuperLaunchQuery({}, { pollingInterval: 120000 });
  // Where the jobs of the last year happened: the stars. It changes slowly, so it is asked for rarely.
  const { data: heat } = useGetSuperHeatMapQuery({ from: yearAgo, to: day }, { pollingInterval: 1800000 });
  const [showing, setShowing] = useState(null);
  const [line, setLine] = useState(0);
  // Sound is wanted unless it was turned off here before; whether it is heard is the browser's say.
  const [wanted, setWanted] = useState(() => {
    try {
      return window.localStorage.getItem("wall-sound") !== "off";
    } catch (e) {
      return true;
    }
  });
  const [heard, setHeard] = useState(false);
  // True once the browser has plainly held the music back and is waiting for a click.
  const [held, setHeld] = useState(false);
  const sound = useRef(null);
  const lastJobs = useRef(null);

  useEffect(() => {
    if (!wanted) return undefined;
    const made = createWallSound({ onChange: setHeard });
    if (!made) return undefined;
    sound.current = made;
    const begin = () => made.start();
    begin();
    // Every way a person can touch the page: any one of them lets the music start.
    const touches = ["pointerdown", "pointerup", "mousedown", "click", "touchend", "keydown"];
    touches.forEach((name) => window.addEventListener(name, begin));
    const waited = setTimeout(() => setHeld(true), 1500);
    return () => {
      touches.forEach((name) => window.removeEventListener(name, begin));
      clearTimeout(waited);
      made.close();
      sound.current = null;
      setHeard(false);
      setHeld(false);
    };
  }, [wanted]);

  const turnSound = () => {
    const next = !wanted;
    try {
      window.localStorage.setItem("wall-sound", next ? "on" : "off");
    } catch (e) {
      /* the choice just is not remembered */
    }
    setWanted(next);
  };

  const countries = data?.countries || [];
  // Busiest open country first; the ones not open yet follow.
  const open = countries.filter((c) => c.active).sort((a, b) => b.jobs - a.jobs);
  const closed = countries.filter((c) => !c.active);
  const several = countries.length > 1;
  const one = open.length === 1 ? open[0] : null;
  const launchOf = (code) => launch?.countries?.find((c) => c.code === code);
  const pressing = (alerts?.alerts || []).filter((a) => a.severity !== "note").slice(0, 6);
  const sos = live?.total.sos_waiting || 0;
  const jobs = useClimb(data ? data.total.jobs : null);

  // A bell for each new job, after the first count is in.
  const jobsNow = data ? data.total.jobs : null;
  useEffect(() => {
    if (jobsNow == null) return;
    if (lastJobs.current != null && jobsNow > lastJobs.current) sound.current?.bell();
    lastJobs.current = jobsNow;
  }, [jobsNow]);

  const openCodes = open.map((c) => c.code).join(",");
  const places = useMemo(
    () =>
      openCodes
        .split(",")
        .filter(Boolean)
        .map((code) => {
          const drawn = heat?.countries.find((c) => c.code === code);
          const here = live?.countries.find((c) => c.code === code);
          return drawn ? { code, center: drawn.center, points: drawn.points, zone: drawn.zones?.[0]?.shape, technicians: here?.technicians || [], sos: here?.sos || [] } : null;
        })
        .filter(Boolean),
    [openCodes, heat, live]
  );

  // What needs attention, one line at a time.
  useEffect(() => {
    if (pressing.length < 2) return undefined;
    const timer = setInterval(() => setLine((n) => n + 1), 9000);
    return () => clearInterval(timer);
  }, [pressing.length]);
  const alert = pressing.length ? pressing[line % pressing.length] : null;

  return (
    <div className="wall">
      <WallCosmos places={places} onShow={setShowing} />
      <div className="wall-haze" aria-hidden="true" />

      <header className="wall-top">
        <div className="wall-brand">
          <img src="/logo/sanad-rsa.png" alt="Sanad RSA" />
          <div>
            <h1>Today{several ? ", every country" : ""}</h1>
            <p>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
          </div>
        </div>
        <div className="wall-places">
          {[...open, ...closed].map((c) => (
            <CountryClock key={c.code} country={c} launch={launchOf(c.code)} now={now} showing={open.length > 1 && showing === c.code} />
          ))}
        </div>
        <div className="wall-buttons">
          <button type="button" className={`wall-leave wall-sound${heard ? " is-on" : ""}`} onClick={turnSound} aria-pressed={wanted}>
            <span className="wall-sound-bars" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {!wanted ? "Sound off" : heard ? "Sound on" : "Click anywhere for sound"}
          </button>
          <Link className="wall-leave" to="/">
            Leave
          </Link>
        </div>
      </header>

      <div className="wall-floor">
        <div className="wall-hero">
          <div className="wall-hero-number">{jobs == null ? "–" : num(jobs)}</div>
          <div className="wall-hero-words">
            <div className="wall-hero-label">jobs today{open.length > 1 ? ", all countries" : one ? ` in ${one.name}` : ""}</div>
            {data && (
              <div className="wall-hero-money">
                {one ? local(one.revenue) : usd(data.total.revenue_usd)}
                {one && one.revenue.usd != null && <span>{usd(one.revenue.usd)}</span>}
              </div>
            )}
          </div>
        </div>
        <div className="wall-stats">
          <Stat label="Completed" value={data ? num(data.total.completed) : "–"} />
          <Stat label="Cancelled" value={data && data.total.jobs ? percent(data.total.cancel_rate) : "–"} />
          <Stat label="Technicians online" value={live ? num(live.total.online + live.total.on_job) : "–"} sub={live ? `${num(live.total.on_job)} on a job` : null} />
          <Stat label="SOS waiting" value={live ? num(sos) : "–"} hot={sos > 0} />
        </div>
      </div>

      {open.length > 1 && (
        <div className="wall-each">
          {open.map((c) => (
            <div key={c.code} className={`wall-each-row${showing === c.code ? " is-showing" : ""}`}>
              <strong>{c.name}</strong>
              <span>{num(c.jobs)} jobs</span>
              <span>{local(c.revenue)}</span>
            </div>
          ))}
        </div>
      )}

      {wanted && held && !heard && (
        <div className="wall-wake" role="status">
          <span className="wall-wake-ring" aria-hidden="true" />
          Click anywhere to start the music
        </div>
      )}

      <footer className="wall-foot">
        {alert ? (
          <div key={`${line}-${alert.title}`} className={`wall-line wall-line--${alert.severity}`}>
            <i />
            <strong>{alert.country_name}</strong> {alert.title}
            {pressing.length > 1 && (
              <em>
                {(line % pressing.length) + 1} of {pressing.length}
              </em>
            )}
          </div>
        ) : (
          <div className="wall-line wall-line--calm">Nothing needs attention.</div>
        )}
        <div className="wall-caption">
          Every star is a job from the last year, where it happened · the red veins join the busiest places ·
          <i className="wall-key wall-key--free" /> technician free <i className="wall-key wall-key--job" /> on a job <i className="wall-key wall-key--sos" /> SOS waiting{heard ? " · a bell rings for each new job" : ""}
        </div>
      </footer>
    </div>
  );
}

export default SuperWall;
