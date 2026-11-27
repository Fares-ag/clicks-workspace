import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { GoogleMap, OverlayView, OverlayViewF, useJsApiLoader } from "@react-google-maps/api";
import { googleMapsLoaderOptions, GOOGLE_MAPS_API_KEY } from "../../config/googleMapsLoader";
import {
  useGetSuperAlertsQuery,
  useGetSuperLaunchQuery,
  useGetSuperLiveMapQuery,
  useGetSuperOverviewQuery,
} from "../../store/superInsightsApi";
import { colourOf, local, num, percent, usd } from "./superKit";
import WallScene from "./WallScene";

/**
 * A screen for the wall: today in every country, big enough to read across a
 * room, refreshing by itself. No menus and nothing to click but the way out.
 *
 * It is the admin's own light look and the Sanad red, made into a room. Behind
 * everything is the city at the hour it really is there (WallScene): the sky
 * follows the country's clock, every truck on the road is a technician online,
 * every lit window a job completed today. The figures sit on paper-white glass
 * over it. The day's counts turn over like a station board, each country keeps
 * its own wall clock with a sweeping second hand, and the live map sits in a
 * frame at the side. With several countries open, each gets a card with its
 * own map. Countries not open yet wait at the side.
 *
 * Every figure is the same one the other head-office pages show, and the
 * picture is drawn from those same figures.
 */
const today = () => new Date().toISOString().slice(0, 10);

function useNow(everyMs = 20000) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

const timeIn = (now, timezone) => now.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", timeZone: timezone });

function clockIn(now, timezone) {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: timezone }).formatToParts(now);
  const of = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  return { hour: of("hour") % 24, minute: of("minute"), second: of("second") };
}

const TICKS = Array.from({ length: 12 }, (_, i) => i);

/** A wall clock in the country's own time. The second hand sweeps by itself. */
function Clock({ now, timezone }) {
  const { hour, minute, second } = clockIn(now, timezone);
  // Where the second hand stands when the clock is hung; from then on it runs.
  const [startedAt] = useState(() => {
    const d = new Date();
    return d.getSeconds() + d.getMilliseconds() / 1000;
  });
  return (
    <span className="wall-clock">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="wall-clock-face" cx="50" cy="50" r="46" />
        {TICKS.map((i) => (
          <line key={i} className={`wall-clock-tick${i % 3 === 0 ? " is-quarter" : ""}`} x1="50" y1="9" x2="50" y2={i % 3 === 0 ? 17 : 14} transform={`rotate(${i * 30} 50 50)`} />
        ))}
        <line className="wall-clock-hour" x1="50" y1="53" x2="50" y2="28" transform={`rotate(${(hour % 12) * 30 + minute * 0.5} 50 50)`} />
        <line className="wall-clock-minute" x1="50" y1="54" x2="50" y2="15" transform={`rotate(${minute * 6 + second * 0.1} 50 50)`} />
        <g className="wall-clock-second" style={{ animationDelay: `-${startedAt}s` }}>
          <line x1="50" y1="61" x2="50" y2="12" />
          <circle cx="50" cy="50" r="2.8" />
        </g>
      </svg>
      <span className="wall-clock-time">{timeIn(now, timezone)}</span>
    </span>
  );
}

/**
 * A number on flaps, like a station board. A flap turns over only when its
 * own digit changes; signs and commas sit between the flaps.
 */
function Flip({ value }) {
  const text = String(value);
  const chars = [...text];
  return (
    <span className="wall-flip" role="img" aria-label={text}>
      {chars.map((ch, i) => {
        const place = chars.length - i;
        return /\d/.test(ch) ? (
          <span key={`${place}-${ch}`} className="wall-flap" style={{ "--place": place }} aria-hidden="true">
            {ch}
          </span>
        ) : (
          <span key={`${place}-mark`} className="wall-flip-mark" aria-hidden="true">
            {ch}
          </span>
        );
      })}
    </span>
  );
}

function Figure({ label, value, sub, hot = false, lead = false, flip = false }) {
  return (
    <div className={`wall-figure${hot ? " is-hot" : ""}${lead ? " is-lead" : ""}`}>
      <div className="wall-figure-value">{flip && value !== "–" ? <Flip value={value} /> : value}</div>
      <div className="wall-figure-label">{label}</div>
      {sub && <div className="wall-figure-sub">{sub}</div>}
    </div>
  );
}

// The same map the admin's own Live Map shows, in its own colours.
const MAP_OPTIONS = { disableDefaultUI: true, gestureHandling: "none", clickableIcons: false };
const FILL = { width: "100%", height: "100%" };
const CENTRED = (width, height) => ({ x: -(width / 2), y: -(height / 2) });

function Pin({ position, kind, order }) {
  return (
    <OverlayViewF position={position} mapPaneName={OverlayView.OVERLAY_LAYER} getPixelPositionOffset={CENTRED}>
      <span className={`wall-pin wall-pin--${kind}`} style={{ "--wait": `${(order % 9) * 0.4}s` }}>
        <i />
      </span>
    </OverlayViewF>
  );
}

function LiveMap({ live, mapReady }) {
  const centre = useMemo(
    () => (live ? { lat: live.center.lat, lng: live.center.lng } : null),
    [live?.center.lat, live?.center.lng]
  );
  if (!mapReady || !centre) return null;
  return (
    <GoogleMap mapContainerStyle={FILL} center={centre} zoom={10} options={MAP_OPTIONS}>
      {live.technicians.map((t, i) => (
        <Pin key={t.id} position={{ lat: t.lat, lng: t.lng }} kind={t.status === "On Job" ? "job" : "free"} order={i} />
      ))}
      {live.sos.map((s, i) => (
        <Pin key={s.id} position={{ lat: s.lat, lng: s.lng }} kind="sos" order={i} />
      ))}
    </GoogleMap>
  );
}

function MapKey({ inline = false }) {
  return (
    <ul className={`wall-map-key${inline ? " is-inline" : ""}`}>
      <li>
        <i className="wall-key-dot" /> Free
      </li>
      <li>
        <i className="wall-key-square" /> On a job
      </li>
      <li>
        <i className="wall-key-triangle" /> SOS waiting
      </li>
    </ul>
  );
}

function OpenCountry({ country, live, now, mapReady, solo }) {
  const online = live ? live.counts.online + live.counts.on_job : null;
  const sos = live?.counts.sos_waiting || 0;
  return (
    <section className="wall-card" style={{ "--wall-colour": colourOf(country.code) }}>
      <header className="wall-card-head">
        <h2>{country.name}</h2>
        <Clock now={now} timezone={country.timezone} />
      </header>
      <div className="wall-main">
        <div className="wall-jobs">
          <span className="wall-jobs-number">
            <Flip value={num(country.jobs)} />
          </span>
          <span className="wall-jobs-label">jobs today</span>
        </div>
        <div className="wall-revenue">
          <span className="wall-revenue-main">{local(country.revenue)}</span>
          <span className="wall-revenue-usd">{usd(country.revenue.usd)}</span>
        </div>
      </div>
      <div className="wall-figures">
        <Figure label="Completed" value={num(country.completed)} />
        <Figure label="Cancelled" value={country.jobs ? percent(country.cancel_rate) : "–"} />
        <Figure label="Technicians online" value={online === null ? "–" : num(online)} sub={live ? `${num(live.counts.on_job)} on a job` : null} />
        <Figure label="SOS waiting" value={live ? num(sos) : "–"} hot={sos > 0} />
      </div>
      {!solo && (
        <div className="wall-map">
          <LiveMap live={live} mapReady={mapReady} />
          <MapKey />
        </div>
      )}
    </section>
  );
}

function ClosedCountry({ country, launch, now }) {
  const done = launch?.done ?? 0;
  const total = launch?.total ?? 1;
  return (
    <section className="wall-next" style={{ "--wall-colour": colourOf(country.code) }}>
      <header className="wall-card-head">
        <div>
          <h3>{country.name}</h3>
          <div className="wall-next-state">Not open yet</div>
        </div>
        <Clock now={now} timezone={country.timezone} />
      </header>
      {launch && (
        <>
          <div className="wall-next-bar" role="img" aria-label={`${done} of ${total} steps done`}>
            <span style={{ width: `${(done / total) * 100}%` }} />
          </div>
          <div className="wall-next-steps">
            {done} of {total} steps done{launch.next ? `. Next: ${launch.next.charAt(0).toLowerCase()}${launch.next.slice(1)}.` : "."}
          </div>
        </>
      )}
    </section>
  );
}

function SuperWall() {
  const day = today();
  const { data } = useGetSuperOverviewQuery({ from: day, to: day }, { pollingInterval: 30000 });
  const { data: live } = useGetSuperLiveMapQuery(undefined, { pollingInterval: 15000 });
  const { data: alerts } = useGetSuperAlertsQuery(undefined, { pollingInterval: 30000 });
  const { data: launch } = useGetSuperLaunchQuery({}, { pollingInterval: 120000 });
  const { isLoaded } = useJsApiLoader(googleMapsLoaderOptions);
  const now = useNow();
  const countries = data?.countries || [];
  // Busiest open country first; the ones not open yet wait at the side.
  const open = countries.filter((c) => c.active).sort((a, b) => b.jobs - a.jobs);
  const closed = countries.filter((c) => !c.active);
  const liveOf = (code) => live?.countries.find((c) => c.code === code);
  const launchOf = (code) => launch?.countries?.find((c) => c.code === code);
  const pressing = (alerts?.alerts || []).filter((a) => a.severity !== "note").slice(0, 4);
  const mapReady = isLoaded && Boolean(GOOGLE_MAPS_API_KEY.trim());
  const several = countries.length > 1;
  // One open country: its figures stand at the left and its map hangs at the side.
  const solo = open.length === 1;
  // The sky wears the hour of the busiest open country.
  const lead = open[0] || countries[0];
  const clock = lead ? clockIn(now, lead.timezone) : { hour: now.getHours(), minute: now.getMinutes() };

  return (
    <div className={`wall${solo ? " is-solo" : ""}`}>
      <WallScene
        hour={clock.hour + clock.minute / 60}
        free={live?.total.online || 0}
        onJob={live?.total.on_job || 0}
        sos={live?.total.sos_waiting || 0}
        completed={data?.total.completed || 0}
      />

      <header className="wall-head">
        <div className="wall-brand">
          <span className="wall-logo">
            <img src="/logo/sanad-rsa.png" alt="Sanad RSA" />
          </span>
          <span className="wall-leaf" aria-hidden="true">
            <span className="wall-leaf-month">{now.toLocaleDateString("en-GB", { month: "short" })}</span>
            <span className="wall-leaf-day">{now.getDate()}</span>
          </span>
          <div>
            <h1>Today{several ? ", every country" : ""}</h1>
            <p>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
          </div>
        </div>
        <div className="wall-totals">
          <Figure flip lead label="Jobs today" value={data ? num(data.total.jobs) : "–"} />
          <Figure flip label={several ? "Revenue, all countries" : "Revenue"} value={data ? usd(data.total.revenue_usd) : "–"} />
          <Figure flip label="Technicians online" value={live ? num(live.total.online + live.total.on_job) : "–"} />
          <Figure flip label="SOS waiting" value={live ? num(live.total.sos_waiting) : "–"} hot={(live?.total.sos_waiting || 0) > 0} />
        </div>
        <Link className="wall-leave" to="/">
          Leave
        </Link>
      </header>

      <div className={`wall-body${closed.length || solo ? " has-side" : ""}`}>
        <div className="wall-open" style={{ "--wall-columns": Math.min(3, Math.max(1, open.length)) }}>
          {open.map((c) => (
            <OpenCountry key={c.code} country={c} live={liveOf(c.code)} now={now} mapReady={mapReady} solo={solo} />
          ))}
          {data && open.length === 0 && <p className="wall-empty">No country is open.</p>}
        </div>
        {(closed.length > 0 || solo) && (
          <aside className="wall-side">
            {solo && mapReady && (
              <section className="wall-mapcard" style={{ "--wall-colour": colourOf(open[0].code) }}>
                <div className="wall-map">
                  <LiveMap live={liveOf(open[0].code)} mapReady={mapReady} />
                </div>
                <MapKey inline />
              </section>
            )}
            {closed.length > 0 && <div className="wall-side-title">Opening next</div>}
            {closed.map((c) => (
              <ClosedCountry key={c.code} country={c} launch={launchOf(c.code)} now={now} />
            ))}
          </aside>
        )}
      </div>

      <footer className="wall-foot">
        {pressing.length === 0 ? (
          <span className="wall-calm">Nothing needs attention.</span>
        ) : (
          pressing.map((a, i) => (
            <span key={i} className={`wall-alert wall-alert--${a.severity}`}>
              <strong>{a.country_name}</strong> {a.title}
            </span>
          ))
        )}
        <span className="wall-caption">
          <b>Each truck</b> is a technician online · <b>each lit window</b> a job completed today · the sky is {lead ? lead.name : "local"} time
        </span>
      </footer>
    </div>
  );
}

export default SuperWall;
