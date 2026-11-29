import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetCountryTodayQuery,
  useGetSuperAlertsQuery,
  useGetSuperHeatMapQuery,
  useGetSuperLaunchQuery,
  useGetSuperLiveMapQuery,
  useGetSuperOverviewQuery,
  useGetSuperWallLiveQuery,
  useGetSuperWallQuery,
  useGetWallAimQuery,
} from "../../store/superInsightsApi";
import { local, num, percent, usd } from "./superKit";
import WallCosmos, { KIND_NAMES, MOMENT_SECONDS, STAR_LIMIT } from "./WallCosmos";
import { createWallSound } from "./WallSound";
import { skyAt } from "./wallSky";
import { qrOf } from "./wallQr";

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
 * The figures over it are few and large. "Today" is the day by the country's
 * own clock. Jobs today and cancelled are the jobs made today (as head office's
 * Overview counts them); completed today and money taken today are each
 * country's own dashboard counts, so a job made yesterday and finished this
 * morning counts, and the wall shows what the country's admins see.
 * Technicians online and SOS waiting are live; a technician whose phone has
 * gone quiet for five minutes is still counted, as the dashboard does, and said.
 *
 * Live layers, each from the server's own figures (the wall's feed,
 * /super/insights/wall): a comet for each technician driving to a job, a flare
 * when they arrive or finish, a black hole where a customer has waited two
 * minutes or more with no technician, the galaxy beating as fast as today's
 * jobs come in, a violet mist where jobs usually come in next hour (an
 * estimate from the last eight weeks, and said so), each technician's road of
 * the last half hour, and the sky's colour from the real sun.
 *
 * Moments: on the hour the year is told again in a minute; at half past, the
 * stars gather into a planet for each kind of work; a milestone sets off a
 * supernova; with several countries open the view leaps between them; and a
 * head-office phone can point the view (the telescope, /wall/scope).
 * `?moment=replay|kinds|supernova|leap` plays one straight away, to show it.
 *
 * It has its own slow music (WallSound), made by the page as it plays, and a
 * bell for each new job. A browser lets a page sound only after a click or a
 * key, so opened cold it waits for one. The button by "Leave" turns it off.
 *
 * Never on this screen: a customer's name, phone number or address, or a
 * technician's name. Visitors can read it.
 */
/** The calendar day an instant falls on in a time zone, as "YYYY-MM-DD". */
const dayIn = (date, timezone) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch (e) {
    return "UTC";
  }
};
const shiftDay = (day, by) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
};

// A milestone every this many jobs, and every this many customers.
const JOB_STEP = 1000;
const CUSTOMER_STEP = 500;
// A customer waiting this long with no technician is a black hole.
const HOLE_MINUTES = 2;
// Five-star words crossing the sky: off by the owner's choice (28 Nov 2026), as
// a name a customer writes inside a review cannot be taken out reliably.
const SHOW_REVIEWS = false;
// How much of a technician's road the aurora keeps.
const TRAIL_MS = 30 * 60000;
// The usual pace is the average of these many days before today.
const USUAL_DAYS = 28;
// The forecast looks at the same hour on these many days before today.
const FORECAST_DAYS = 56;
// How many of the likeliest places the haze is drawn on.
const MIST_PLACES = 12;
// The wall tells one thing at a time, this many seconds each: right now, the last year, next hour.
const CHAPTER_SECONDS = 24;
const MOVING = ["assigned", "accepted", "en_route"];
const THERE = ["arrived", "in_progress", "on_hold"];

/** Dollars per unit of a country's money, from any of its figures that carry both. */
function rateOf(country) {
  for (const m of [country?.revenue, country?.previous?.revenue, country?.average_job]) {
    if (m && m.amount > 0 && m.usd > 0) return m.amount / m.usd;
  }
  return null;
}

const hashOf = (text) => [...String(text)].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7) / 4294967296;
const metresBetween = (a, b) => {
  const dLat = (b.lat - a.lat) * 110570;
  const dLng = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
};
const monthName = (ym) => {
  const [y, m] = String(ym).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
};

/**
 * Asks one country for its own dashboard counts for today and hands them up.
 * A component of its own so the wall can ask every open country in turn.
 */
function TodayOf({ code, onData }) {
  const { data } = useGetCountryTodayQuery(code, { pollingInterval: 30000 });
  useEffect(() => {
    if (data) onData(code, data);
  }, [code, data, onData]);
  return null;
}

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

/**
 * What the room is showing now, in words, with a key beside it: a title, one
 * line with the real figures, and what each mark on the screen means. Only the
 * marks of this chapter are listed, so the key is short and sits next to them.
 */
function Chapter({ chapter, turn, order }) {
  if (!chapter) return null;
  return (
    <section key={turn} className="wall-chapter" aria-live="polite">
      <div className="wall-chapter-steps" aria-hidden="true">
        {order.map((name) => (
          <i key={name} className={name === chapter.name ? "is-on" : ""} />
        ))}
      </div>
      <div className="wall-chapter-kicker">{chapter.kicker}</div>
      <div className="wall-chapter-title">{chapter.title}</div>
      {chapter.line && <div className="wall-chapter-line">{chapter.line}</div>}
      <ul className="wall-chapter-keys">
        {chapter.keys.map((k) => (
          <li key={k.words}>
            <i className={`wall-key wall-key--${k.mark}`} aria-hidden="true" />
            <span>{k.words}</span>
            {k.count != null && <b>{k.count}</b>}
          </li>
        ))}
      </ul>
      {chapter.note && <div className="wall-chapter-note">{chapter.note}</div>}
      <div className="wall-chapter-time" aria-hidden="true">
        <span style={{ animationDuration: `${CHAPTER_SECONDS}s` }} />
      </div>
    </section>
  );
}

/** The QR code that opens the telescope on a head-office phone. The address only: never a sign-in. */
function ScopeCode({ address }) {
  const grid = useMemo(() => {
    try {
      return qrOf(address);
    } catch (e) {
      return null;
    }
  }, [address]);
  if (!grid) return null;
  const n = grid.length;
  const quiet = 2;
  return (
    <div className="wall-scope-code">
      <svg viewBox={`0 0 ${n + quiet * 2} ${n + quiet * 2}`} role="img" aria-label="QR code for the telescope page" shapeRendering="crispEdges">
        <rect width={n + quiet * 2} height={n + quiet * 2} fill="#f3f1ff" />
        {grid.flatMap((row, y) => row.map((dark, x) => (dark ? <rect key={`${x}-${y}`} x={x + quiet} y={y + quiet} width="1" height="1" fill="#14102a" /> : null)))}
      </svg>
      <div>
        <strong>Point the wall</strong>
        <span>Scan with a head-office phone</span>
      </div>
    </div>
  );
}

/** A five-star review crossing the sky now and then. The customer's words only, cleaned on the server. */
function ShootingStar({ review }) {
  if (!review) return null;
  return (
    <div key={review.key} className="wall-shooting" style={{ "--wall-shoot-top": `${review.top}%` }}>
      <span className="wall-shooting-tail" aria-hidden="true" />
      <span className="wall-shooting-stars" aria-hidden="true">
        ★★★★★
      </span>
      <q>{review.words}</q>
    </div>
  );
}

function SuperWall() {
  const now = useNow();
  // "Today" is the day by the clock of the busiest open country (Qatar now),
  // not by the computer's own clock or by UTC, which in Qatar is still
  // yesterday until 3 in the morning.
  const [zone, setZone] = useState(browserZone);
  const day = dayIn(now, zone);
  const yearAgo = useMemo(() => shiftDay(day, -365), [day]);
  const { data } = useGetSuperOverviewQuery({ from: day, to: day }, { pollingInterval: 30000 });
  // The usual pace: the days before today, averaged.
  const { data: usualData } = useGetSuperOverviewQuery({ from: shiftDay(day, -USUAL_DAYS), to: shiftDay(day, -1) }, { pollingInterval: 3600000 });
  // Jobs finished today and money taken today: each open country's own dashboard.
  const [today, setToday] = useState({});
  const keepToday = useCallback((code, figures) => setToday((was) => (was[code] === figures ? was : { ...was, [code]: figures })), []);
  const { data: live } = useGetSuperLiveMapQuery(undefined, { pollingInterval: 15000 });
  const { data: alerts } = useGetSuperAlertsQuery(undefined, { pollingInterval: 30000 });
  const { data: launch } = useGetSuperLaunchQuery({}, { pollingInterval: 120000 });
  // Where the jobs of the last year happened: the stars. It changes slowly, so it is asked for rarely.
  const { data: heat } = useGetSuperHeatMapQuery({ from: yearAgo, to: day }, { pollingInterval: 1800000 });
  // The wall's own layers: the same year by month and kind (rarely), and what is on the road now (often).
  const { data: year } = useGetSuperWallQuery({ from: yearAgo, to: day }, { pollingInterval: 1800000 });
  const { data: road, isError: noRoad } = useGetSuperWallLiveQuery({ from: day, to: day }, { pollingInterval: 15000 });
  // Next hour by the country's clock, and where jobs usually come in then.
  const nextHour = (clockIn(now, zone).hour + 1) % 24;
  const { data: forecastData } = useGetSuperHeatMapQuery(
    { from: shiftDay(day, -FORECAST_DAYS), to: shiftDay(day, -1), hourFrom: nextHour, hourTo: nextHour },
    { pollingInterval: 1800000 }
  );
  // Where a head-office phone is pointing the wall, if one is. Asked for often only while one is.
  const [aimFast, setAimFast] = useState(false);
  const { data: aimData, isError: noAim } = useGetWallAimQuery(undefined, { pollingInterval: aimFast ? 1000 : 5000 });
  const aim = aimData?.aim?.fresh ? aimData.aim : null;
  useEffect(() => setAimFast(!!aim), [aim]);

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

  const leadZone = (open[0] || countries[0])?.timezone;
  useEffect(() => {
    if (leadZone && leadZone !== zone) setZone(leadZone);
  }, [leadZone, zone]);

  // Finished today and money taken today, as each country's dashboard counts them:
  // a job made yesterday and finished this morning is today's.
  const todayOf = (c) => today[c.code];
  const haveToday = open.length > 0 && open.every(todayOf);
  const completedToday = haveToday ? open.reduce((n, c) => n + (Number(todayOf(c).jobs?.completedToday) || 0), 0) : null;
  const takenOf = (c) => (todayOf(c) ? { amount: Number(todayOf(c).earnings?.today) || 0, currency: todayOf(c).earnings?.currency || c.currency } : null);
  const usdOf = (c) => {
    const taken = takenOf(c);
    if (!taken) return null;
    if (!taken.amount) return 0;
    const rate = rateOf(c);
    return rate ? Math.round((taken.amount / rate) * 100) / 100 : null;
  };
  const takenUsd = haveToday && open.every((c) => usdOf(c) != null) ? open.reduce((n, c) => n + usdOf(c), 0) : null;

  // Technicians whose phones have gone quiet are still counted (the dashboard counts them), and said.
  const quiet = (live?.countries || []).reduce((n, c) => n + (c.technicians || []).filter((t) => t.stale).length, 0);

  // What the stars are: one per job while there are few enough, else a share each.
  const drawn = (heat?.countries || []).filter((c) => open.some((o) => o.code === c.code)).reduce((n, c) => n + (c.jobs || 0), 0);
  const starWords =
    drawn <= STAR_LIMIT
      ? `Every star is one of the ${num(drawn)} jobs of the last year, where it happened`
      : `Every star is about ${num(drawn / STAR_LIMIT, 1)} jobs of the last year, where they happened`;

  // A bell for each new job, after the first count is in.
  const jobsNow = data ? data.total.jobs : null;
  useEffect(() => {
    if (jobsNow == null) return;
    if (lastJobs.current != null && jobsNow > lastJobs.current) sound.current?.bell();
    lastJobs.current = jobsNow;
  }, [jobsNow]);

  // ── Technicians' roads: kept here from each live reading, the last half hour only, no names.
  const roads = useRef(new Map());
  const [roadsAt, setRoadsAt] = useState(0);
  useEffect(() => {
    if (!live) return;
    const at = Date.now();
    for (const c of live.countries || []) {
      for (const t of c.technicians || []) {
        if (t.stale || !Number.isFinite(t.lat)) continue;
        const key = `${c.code}:${t.id}`;
        const was = roads.current.get(key) || { code: c.code, points: [] };
        const last = was.points[was.points.length - 1];
        // A jump of more than 3 km in one reading is a bad fix, not a road.
        if (!last || (metresBetween(last, t) > 25 && metresBetween(last, t) < 3000)) was.points.push({ lat: t.lat, lng: t.lng, t: at });
        else if (last && metresBetween(last, t) >= 3000) was.points = [{ lat: t.lat, lng: t.lng, t: at }];
        was.job = t.status === "On Job";
        was.seen = at;
        roads.current.set(key, was);
      }
    }
    for (const [key, r] of roads.current) {
      r.points = r.points.filter((p) => at - p.t < TRAIL_MS);
      if (!r.points.length || at - r.seen > TRAIL_MS) roads.current.delete(key);
    }
    setRoadsAt(at);
  }, [live]);

  // ── Flares: a job seen moving that is now at the customer, or finished.
  const lastStatus = useRef(new Map());
  const [flares, setFlares] = useState([]);
  useEffect(() => {
    if (!road) return;
    const at = Date.now();
    const fresh = [];
    const seen = new Map();
    for (const c of road.countries || []) {
      for (const j of c.live || []) {
        const before = lastStatus.current.get(j.id);
        seen.set(j.id, j.status);
        if (!before || before === j.status) continue;
        if (j.status === "completed") fresh.push({ code: c.code, lat: j.lat, lng: j.lng, at, done: true });
        else if (THERE.includes(j.status) && MOVING.includes(before)) fresh.push({ code: c.code, lat: j.lat, lng: j.lng, at, done: false });
      }
    }
    lastStatus.current = seen;
    setFlares((was) => [...was.filter((f) => at - f.at < 90000), ...fresh]);
  }, [road]);

  // ── The heartbeat: today's jobs an hour, against the usual.
  const hoursToday = (() => {
    const { hour, minute } = clockIn(now, zone);
    return Math.max(1, hour + minute / 60);
  })();
  const paceToday = data ? data.total.jobs / hoursToday : null;
  const paceUsual = usualData?.total?.jobs ? usualData.total.jobs / (USUAL_DAYS * 24) : null;
  const pulse = useMemo(() => {
    if (paceToday == null || !paceUsual) return null;
    const ratio = Math.max(0.15, paceToday / paceUsual);
    return { seconds: Math.min(9, Math.max(1.1, 4.5 / ratio)), ratio };
  }, [paceToday, paceUsual]);

  // ── Milestones: a supernova when the jobs ever, the customers ever, or today's jobs pass a mark.
  const [moment, setMoment] = useState(null);
  const [second, setSecond] = useState(() => Date.now());
  const lastEver = useRef(null);
  const sumEver = (key) => (road?.countries || []).filter((c) => open.some((o) => o.code === c.code)).reduce((n, c) => n + (c.ever?.[key] || 0), 0);
  const everJobs = road ? sumEver("jobs") : null;
  const everCustomers = road ? sumEver("customers") : null;
  const recordOf = (code) => road?.countries?.find((c) => c.code === code)?.ever?.record_day || null;
  useEffect(() => {
    if (everJobs == null || !data) return;
    const was = lastEver.current;
    const todayBy = Object.fromEntries(open.map((c) => [c.code, c.jobs]));
    lastEver.current = { jobs: everJobs, customers: everCustomers, today: todayBy };
    if (!was) return;
    let title = null;
    const passed = (before, after, step) => Math.floor(after / step) > Math.floor(before / step);
    if (passed(was.jobs, everJobs, JOB_STEP)) title = { big: `${num(Math.floor(everJobs / JOB_STEP) * JOB_STEP)} jobs`, small: "since Sanad began" };
    else if (passed(was.customers, everCustomers, CUSTOMER_STEP)) title = { big: `${num(Math.floor(everCustomers / CUSTOMER_STEP) * CUSTOMER_STEP)} customers`, small: "and counting" };
    else {
      for (const c of open) {
        const record = recordOf(c.code);
        const before = was.today?.[c.code];
        if (record && before != null && before <= record.jobs && c.jobs > record.jobs) {
          title = { big: "Busiest day ever", small: `${num(c.jobs)} jobs today in ${c.name}, past ${num(record.jobs)}` };
          break;
        }
      }
    }
    if (title) {
      setMoment({ kind: "supernova", began: Date.now(), title });
      sound.current?.swell();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everJobs, everCustomers, data]);

  // ── The moments that come round by the clock: the year on the hour, the kinds of work at half past.
  const demo = useMemo(() => {
    try {
      const wanted = new URLSearchParams(window.location.search).get("moment");
      return MOMENT_SECONDS[wanted] ? wanted : null;
    } catch (e) {
      return null;
    }
  }, []);
  const hasYear = (year?.countries || []).some((c) => (c.months || []).length > 1);
  const firedAt = useRef(null);
  useEffect(() => {
    const tick = () => {
      const at = Date.now();
      setMoment((was) => {
        // A moment playing (or about to) is left to finish.
        if (was && at - was.began < MOMENT_SECONDS[was.kind] * 1000) return was;
        if (demo) {
          // Shown on request: the same moment again and again, a few seconds apart.
          if (was && at - was.began < (MOMENT_SECONDS[demo] + 8) * 1000) return was;
          // A sample: the last thousand-mark the jobs have passed, said to be a sample.
          const title = demo === "supernova" ? { sample: true, small: "a sample milestone, to show the moment" } : null;
          return { kind: demo, began: at + 1500, title };
        }
        if (!hasYear) return was;
        const { hour, minute } = clockIn(new Date(at), zone);
        const key = `${dayIn(new Date(at), zone)} ${hour}:${minute}`;
        if ((minute === 0 || minute === 30) && firedAt.current !== key) {
          firedAt.current = key;
          return { kind: minute === 0 ? "replay" : "kinds", began: at };
        }
        return was;
      });
    };
    const beat = () => {
      tick();
      // Read the clock again each second, so a moment's words come and go on time.
      setSecond(Date.now());
    };
    beat();
    const timer = setInterval(beat, 1000);
    return () => clearInterval(timer);
  }, [demo, zone, hasYear]);
  const momentOn = !!moment && second - moment.began < MOMENT_SECONDS[moment.kind] * 1000 && second >= moment.began;

  // The year again: which month is coming in, and how many jobs so far. Follows the canvas's own timing.
  const shownYear = useMemo(() => (year?.countries || []).find((c) => c.code === (showing || open[0]?.code)) || null, [year, showing, open]);
  const [replayLine, setReplayLine] = useState(null);
  useEffect(() => {
    if (!momentOn || moment.kind !== "replay" || !shownYear?.months?.length) {
      setReplayLine(null);
      return undefined;
    }
    const months = shownYear.months;
    const perMonth = months.map((m) => shownYear.cells.reduce((n, c) => n + (c.months?.[m] || 0), 0));
    const timer = setInterval(() => {
      const t = (Date.now() - moment.began) / 1000 / MOMENT_SECONDS.replay;
      const lit = Math.max(0, Math.min(1, (t - 0.06) / 0.84)) * months.length;
      const index = Math.min(months.length - 1, Math.floor(lit));
      const sofar = perMonth.slice(0, Math.ceil(lit)).reduce((n, v) => n + v, 0);
      setReplayLine({ month: monthName(months[index]), jobs: sofar });
    }, 200);
    return () => clearInterval(timer);
  }, [momentOn, moment, shownYear]);

  // ── Five-star words crossing the sky, one now and then, never during a moment.
  const reviews = useMemo(
    () => (SHOW_REVIEWS ? (road?.countries || []).filter((c) => open.some((o) => o.code === c.code)).flatMap((c) => c.reviews || []) : []),
    [road, open]
  );
  const [shooting, setShooting] = useState(null);
  const reviewTurn = useRef(0);
  useEffect(() => {
    if (!reviews.length) return undefined;
    const timer = setInterval(() => {
      if (momentOn || aim) return;
      const r = reviews[reviewTurn.current % reviews.length];
      reviewTurn.current += 1;
      setShooting({ ...r, key: `${reviewTurn.current}`, top: 16 + ((reviewTurn.current * 23) % 30) });
    }, 45000);
    return () => clearInterval(timer);
  }, [reviews, momentOn, aim]);

  // ── The music darkens while a customer waits with no technician.
  const longestWait = useMemo(() => {
    let most = 0;
    for (const c of live?.countries || []) for (const s of c.sos || []) most = Math.max(most, s.waiting_minutes || 0);
    for (const c of road?.countries || []) for (const j of c.live || []) if (j.status === "pending" && !j.technician) most = Math.max(most, j.made_minutes_ago || 0);
    return most;
  }, [live, road]);
  useEffect(() => {
    sound.current?.tension(longestWait >= HOLE_MINUTES ? Math.min(1, longestWait / 40) : 0);
  }, [longestWait, heard]);

  const openCodes = open.map((c) => c.code).join(",");
  const places = useMemo(
    () =>
      openCodes
        .split(",")
        .filter(Boolean)
        .map((code) => {
          const drawn = heat?.countries.find((c) => c.code === code);
          const here = live?.countries.find((c) => c.code === code);
          const feed = year?.countries?.find((c) => c.code === code) || null;
          const now = road?.countries?.find((c) => c.code === code) || null;
          const mist = forecastData?.countries?.find((c) => c.code === code);
          if (!drawn) return null;
          const sosList = (here?.sos || []).filter((s) => Number.isFinite(s.lat));
          const lights = new Map((here?.technicians || []).map((t) => [t.id, t]));
          const holes = [
            ...sosList.filter((s) => (s.waiting_minutes || 0) >= HOLE_MINUTES).map((s) => ({ lat: s.lat, lng: s.lng, minutes: s.waiting_minutes })),
            ...(now?.live || [])
              .filter((j) => j.status === "pending" && !j.technician && j.made_minutes_ago >= HOLE_MINUTES)
              // An SOS and the job made from it are the same customer: one hole.
              .filter((j) => !sosList.some((s) => metresBetween(s, j) < 300))
              .map((j) => ({ lat: j.lat, lng: j.lng, minutes: j.made_minutes_ago })),
          ];
          const comets = (now?.live || [])
            .filter((j) => MOVING.includes(j.status) && j.technician && lights.has(j.technician) && !lights.get(j.technician).stale)
            .map((j) => ({ from: lights.get(j.technician), to: { lat: j.lat, lng: j.lng }, seed: hashOf(j.id) }));
          const trails = [...roads.current.values()]
            .filter((r) => r.code === code && r.points.length > 1)
            .map((r) => ({ job: r.job, points: r.points.map((p) => ({ lat: p.lat, lng: p.lng, age: (Date.now() - p.t) / TRAIL_MS })) }));
          const forecast = (mist?.points || [])
            // Only the likeliest places, so the haze points somewhere instead of covering the city.
            .slice(0, MIST_PLACES)
            .map((p) => ({ lat: p.lat, lng: p.lng, perHour: p.jobs / FORECAST_DAYS }));
          return {
            code,
            center: drawn.center,
            points: drawn.points,
            zone: drawn.zones?.[0]?.shape,
            technicians: here?.technicians || [],
            sos: here?.sos || [],
            feed,
            holes,
            comets,
            trails,
            forecast,
            flares: flares.filter((f) => f.code === code),
          };
        })
        .filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openCodes, heat, live, year, road, forecastData, flares, roadsAt]
  );

  // The sky over the country being shown, from where the sun is now.
  const skyPlace = (heat?.countries || []).find((c) => c.code === (showing || open[0]?.code));
  const sky = useMemo(() => skyAt(now, skyPlace?.center?.lat, skyPlace?.center?.lng), [now, skyPlace]);
  const neighbours = useMemo(
    () => closed.map((c) => ({ code: c.code, name: c.name, center: (heat?.countries || []).find((h) => h.code === c.code)?.center })).filter((c) => c.center),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [closed.map((c) => c.code).join(","), heat]
  );

  // What the mist says: next hour's usual jobs, as an estimate.
  const forecastShown = (forecastData?.countries || []).filter((c) => open.some((o) => o.code === c.code));
  const expected = forecastShown.length ? forecastShown.reduce((n, c) => n + (c.jobs || 0), 0) / FORECAST_DAYS : null;
  const hourWords = `${String(nextHour).padStart(2, "0")}:00–${String((nextHour + 1) % 24).padStart(2, "0")}:00`;

  const comets = places.reduce((n, p) => n + p.comets.length, 0);
  const holes = places.reduce((n, p) => n + p.holes.length, 0);
  const shownName = open.find((c) => c.code === (showing || open[0]?.code))?.name;

  // ── One thing at a time: which chapter is being told, by the clock, so every wall screen agrees.
  // A moment or a phone pointing the view takes the room, and the chapters wait.
  const order = expected != null ? ["now", "year", "next"] : ["now", "year"];
  const turn = Math.floor(second / 1000 / CHAPTER_SECONDS);
  const chapterName = momentOn || aim ? null : order[turn % order.length];
  const drawnHere = (heat?.countries || []).find((c) => c.code === (showing || open[0]?.code))?.jobs ?? null;
  const free = live ? live.total.online : null;
  const onJob = live ? live.total.on_job : null;
  const chapter =
    chapterName === "now"
      ? {
          name: "now",
          kicker: `Right now${one ? ` in ${one.name}` : ", every country"}`,
          title: live ? `${num(free + onJob)} technician${free + onJob === 1 ? "" : "s"} out` : "Technicians out",
          line: live ? `${num(onJob)} on a job · ${num(free)} free` : null,
          keys: [
            { mark: "free", words: "Free, ready for a job", count: free == null ? null : num(free) },
            { mark: "job", words: "On a job", count: onJob == null ? null : num(onJob) },
            ...(!noRoad && road ? [{ mark: "comet", words: "Driving to a customer", count: num(comets) }] : []),
            { mark: "sos", words: "SOS waiting", count: live ? num(sos) : null },
            ...(!noRoad && road ? [{ mark: "hole", words: `Customer waiting ${HOLE_MINUTES}+ min, no technician`, count: num(holes) }] : []),
            { mark: "trail", words: "Where a technician drove, last half hour" },
          ],
          note: quiet ? `Faint dot: phone not heard from in 5 min (${num(quiet)})` : null,
        }
      : chapterName === "year"
        ? {
            name: "year",
            kicker: `The last year${shownName ? ` in ${shownName}` : ""}`,
            title: drawnHere != null ? `${num(drawnHere)} jobs` : "Every job",
            line: (drawnHere || 0) <= STAR_LIMIT ? "Each dot is one job, where it happened" : `Each dot is about ${num(drawnHere / STAR_LIMIT, 1)} jobs, where they happened`,
            keys: [
              { mark: "star", words: "A job" },
              { mark: "vein", words: "Joins the busiest places" },
            ],
            note: "Brighter and thicker where there is more work",
          }
        : chapterName === "next"
          ? {
              name: "next",
              kicker: `Next hour · ${hourWords}`,
              title: expected < 0.5 ? "Usually quiet" : expected < 1.5 ? "About one job" : `About ${num(Math.round(expected))} jobs`,
              line: expected < 0.5 ? "If a job comes, most likely where the haze is" : "Most likely where the haze is",
              keys: [{ mark: "mist", words: `The ${MIST_PLACES} places with the most jobs at this hour` }],
              note: `An estimate, from the same hour over the last ${FORECAST_DAYS / 7} weeks`,
            }
          : null;

  // What needs attention, one line at a time.
  useEffect(() => {
    if (pressing.length < 2) return undefined;
    const timer = setInterval(() => setLine((n) => n + 1), 9000);
    return () => clearInterval(timer);
  }, [pressing.length]);
  const alert = pressing.length ? pressing[line % pressing.length] : null;

  const scopeAddress = `${window.location.origin}/wall/scope`;
  const kindsOf = shownYear?.kinds || null;

  return (
    <div className={`wall${momentOn ? ` is-moment is-moment--${moment.kind}` : ""}${aim ? " is-aimed" : ""}`}>
      <WallCosmos places={places} onShow={setShowing} moment={momentOn ? moment : null} sky={sky} aim={aim} pulse={pulse} neighbours={neighbours} chapter={chapterName} />
      <div className="wall-haze" aria-hidden="true" />
      {/* The low sun: a warm glow along the bottom, on the side it is on (east to the right). */}
      {sky.glow > 0.02 && <div className="wall-sun" aria-hidden="true" style={{ "--wall-sun-side": `${Math.round(sky.side * 100)}%`, opacity: Math.min(1, sky.glow) }} />}
      {open.map((c) => (
        <TodayOf key={c.code} code={c.code} onData={keepToday} />
      ))}

      <header className="wall-top">
        <div className="wall-brand">
          <div className="wall-mark" role="img" aria-label="Sanad RSA Universe">
            <img src="/logo/sanad-rsa.png" alt="" />
            <span>Universe</span>
          </div>
          <div className="wall-today">
            <h1>Today{several ? ", every country" : ""}</h1>
            <p>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: zone })}</p>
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

      {momentOn && moment.kind === "replay" && (
        <div className="wall-moment" role="status">
          <div className="wall-moment-kicker">The year in a minute{shownName ? `, ${shownName}` : ""}</div>
          <div className="wall-moment-big">{replayLine?.month || " "}</div>
          <div className="wall-moment-small">{replayLine ? `${num(replayLine.jobs)} jobs so far` : ""}</div>
        </div>
      )}
      {momentOn && moment.kind === "kinds" && (
        <div className="wall-moment" role="status">
          <div className="wall-moment-kicker">Every kind of work, the last year{shownName ? ` in ${shownName}` : ""}</div>
          {kindsOf && (
            <div className="wall-sr-only">
              {Object.keys(KIND_NAMES)
                .filter((k) => kindsOf[k])
                .map((k) => `${KIND_NAMES[k]} ${num(kindsOf[k])}`)
                .join(", ")}
            </div>
          )}
        </div>
      )}
      {momentOn && moment.kind === "supernova" && moment.title && (
        <div className="wall-moment wall-moment--nova" role="status">
          <div className="wall-moment-big">{moment.title.sample ? `${num(Math.floor((everJobs || 0) / JOB_STEP) * JOB_STEP)} jobs` : moment.title.big}</div>
          <div className="wall-moment-small">{moment.title.small}</div>
        </div>
      )}

      <Chapter chapter={chapter} turn={turn} order={order} />

      <ShootingStar review={shooting} />

      <div className="wall-floor">
        <div className="wall-hero">
          <div className="wall-hero-number">{jobs == null ? "–" : num(jobs)}</div>
          <div className="wall-hero-words">
            <div className="wall-hero-label">jobs today{open.length > 1 ? ", all countries" : one ? ` in ${one.name}` : ""}</div>
            {haveToday && (
              <div className="wall-hero-money">
                {one ? local(takenOf(one)) : usd(takenUsd)}
                {one && usdOf(one) != null && <span>{usd(usdOf(one))}</span>}
                <em>taken today</em>
              </div>
            )}
            {pulse && paceToday != null && (
              <div className="wall-hero-pulse">
                <i aria-hidden="true" style={{ animationDuration: `${pulse.seconds}s` }} />
                {num(paceToday, 1)} jobs an hour today · usual {num(paceUsual, 1)}
              </div>
            )}
          </div>
        </div>
        <div className="wall-stats">
          <Stat label="Completed today" value={completedToday == null ? "–" : num(completedToday)} />
          <Stat label="Cancelled" value={data && data.total.jobs ? percent(data.total.cancel_rate) : "–"} sub={data && data.total.jobs ? `${num(data.total.cancelled)} of today's ${num(data.total.jobs)}` : null} />
          <Stat
            label="Technicians online"
            value={live ? num(live.total.online + live.total.on_job) : "–"}
            sub={live ? `${num(live.total.on_job)} on a job${quiet ? ` · ${num(quiet)} not heard from in 5 min` : ""}` : null}
          />
          <Stat label="SOS waiting" value={live ? num(sos) : "–"} hot={sos > 0} />
        </div>
      </div>

      {open.length > 1 && (
        <div className="wall-each">
          {open.map((c) => (
            <div key={c.code} className={`wall-each-row${showing === c.code ? " is-showing" : ""}`}>
              <strong>{c.name}</strong>
              <span>{num(c.jobs)} jobs</span>
              <span>{local(takenOf(c))}</span>
            </div>
          ))}
        </div>
      )}

      {!noAim && aimData !== undefined && !aim && <ScopeCode address={scopeAddress} />}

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
        {/* The key for each picture sits beside it (the chapter); here only what is always true. */}
        <div className="wall-caption">
          {chapterName ? "" : `${heat ? starWords : "Every star is a job of the last year, where it happened"} · `}
          The sky follows the sun{shownName ? ` over ${shownName}` : ""}{sky.words ? ` (${sky.words})` : ""}
          {pulse ? " · the galaxy beats with today's pace" : ""}
          {heard ? " · a bell rings for each new job" : ""}
        </div>
      </footer>
    </div>
  );
}

export default SuperWall;
