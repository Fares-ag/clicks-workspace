import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { GoogleMap, Marker, useJsApiLoader } from "@react-google-maps/api";
import { googleMapsLoaderOptions, GOOGLE_MAPS_API_KEY } from "../../config/googleMapsLoader";
import {
  useGetSuperAlertsQuery,
  useGetSuperLaunchQuery,
  useGetSuperLiveMapQuery,
  useGetSuperOverviewQuery,
} from "../../store/superInsightsApi";
import { colourOf, local, num, percent, usd } from "./superKit";

/**
 * A screen for the wall: today in every country, big enough to read across a
 * room, refreshing by itself. No menus and nothing to click but the way out.
 *
 * Open countries get the room: their numbers and a live map that fills the
 * card. Countries not open yet sit in a narrow column with how far along
 * they are, so the screen is never three-quarters empty.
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

// The map in night colours, so it sits in the dark screen instead of glaring.
const NIGHT_MAP = [
  { elementType: "geometry", stylers: [{ color: "#262e41" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#141a26" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#8a94a8" }] },
  { featureType: "administrative", elementType: "geometry", stylers: [{ color: "#3a4357" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#c3cad8" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#364057" }] },
  { featureType: "road", elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#47536d" }] },
  { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: "#737d92" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0b1b30" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#4a556b" }] },
];
const MAP_OPTIONS = { disableDefaultUI: true, gestureHandling: "none", clickableIcons: false, styles: NIGHT_MAP, backgroundColor: "#1d2433" };
const FILL = { width: "100%", height: "100%" };
const DOT = "M 0,-1 A 1,1 0 1 1 0,1 A 1,1 0 1 1 0,-1 Z";
const SQUARE = "M -1,-1 1,-1 1,1 -1,1 Z";
const TRIANGLE = "M 0,-1.2 1.1,0.9 -1.1,0.9 Z";
const mark = (path, colour, scale) => ({ path, fillColor: colour, fillOpacity: 1, strokeColor: "#0d1320", strokeWeight: 2, scale });

function Figure({ label, value, sub, hot = false }) {
  return (
    <div className={`wall-figure${hot ? " is-hot" : ""}`}>
      <div className="wall-figure-value">{value}</div>
      <div className="wall-figure-label">{label}</div>
      {sub && <div className="wall-figure-sub">{sub}</div>}
    </div>
  );
}

function OpenCountry({ country, live, now, mapReady }) {
  const centre = React.useMemo(
    () => (live ? { lat: live.center.lat, lng: live.center.lng } : null),
    [live?.center.lat, live?.center.lng]
  );
  const online = live ? live.counts.online + live.counts.on_job : null;
  const sos = live?.counts.sos_waiting || 0;
  return (
    <section className="wall-card" style={{ "--wall-colour": colourOf(country.code) }}>
      <header className="wall-card-head">
        <h2>{country.name}</h2>
        <span className="wall-time">{timeIn(now, country.timezone)}</span>
      </header>
      <div className="wall-main">
        <div className="wall-jobs">
          <span className="wall-jobs-number">{num(country.jobs)}</span>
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
      <div className="wall-map">
        {mapReady && centre && (
          <GoogleMap mapContainerStyle={FILL} center={centre} zoom={10} options={MAP_OPTIONS}>
            {live.technicians.map((t) => (
              <Marker
                key={t.id}
                position={{ lat: t.lat, lng: t.lng }}
                icon={t.status === "On Job" ? mark(SQUARE, "#5b9dff", 7) : mark(DOT, "#32d583", 7)}
              />
            ))}
            {live.sos.map((s) => (
              <Marker key={s.id} position={{ lat: s.lat, lng: s.lng }} icon={mark(TRIANGLE, "#ff6b5e", 11)} zIndex={1000} />
            ))}
          </GoogleMap>
        )}
        <ul className="wall-map-key">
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
      </div>
    </section>
  );
}

function ClosedCountry({ country, launch, now }) {
  const done = launch?.done ?? 0;
  const total = launch?.total ?? 1;
  return (
    <section className="wall-next" style={{ "--wall-colour": colourOf(country.code) }}>
      <header className="wall-card-head">
        <h3>{country.name}</h3>
        <span className="wall-time">{timeIn(now, country.timezone)}</span>
      </header>
      <div className="wall-next-state">Not open yet</div>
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

  return (
    <div className="wall">
      <header className="wall-head">
        <div className="wall-brand">
          <span className="wall-logo">
            <img src="/logo/sanad-rsa.png" alt="Sanad RSA" />
          </span>
          <div>
            <h1>Today{several ? ", every country" : ""}</h1>
            <p>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
          </div>
        </div>
        <div className="wall-totals">
          <Figure label="Jobs today" value={data ? num(data.total.jobs) : "–"} />
          <Figure label={several ? "Revenue, all countries" : "Revenue"} value={data ? usd(data.total.revenue_usd) : "–"} />
          <Figure label="Technicians online" value={live ? num(live.total.online + live.total.on_job) : "–"} />
          <Figure label="SOS waiting" value={live ? num(live.total.sos_waiting) : "–"} hot={(live?.total.sos_waiting || 0) > 0} />
        </div>
        <Link className="wall-leave" to="/">
          Leave
        </Link>
      </header>

      <div className={`wall-body${closed.length ? " has-side" : ""}`}>
        <div className="wall-open" style={{ "--wall-columns": Math.min(3, Math.max(1, open.length)) }}>
          {open.map((c) => (
            <OpenCountry key={c.code} country={c} live={liveOf(c.code)} now={now} mapReady={mapReady} />
          ))}
          {data && open.length === 0 && <p className="wall-empty">No country is open.</p>}
        </div>
        {closed.length > 0 && (
          <aside className="wall-side">
            <div className="wall-side-title">Opening next</div>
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
      </footer>
    </div>
  );
}

export default SuperWall;
