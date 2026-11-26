import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { GoogleMap, Marker, useJsApiLoader } from "@react-google-maps/api";
import { googleMapsLoaderOptions, GOOGLE_MAPS_API_KEY } from "../../config/googleMapsLoader";
import {
  useGetSuperAlertsQuery,
  useGetSuperLiveMapQuery,
  useGetSuperOverviewQuery,
} from "../../store/superInsightsApi";
import { colourOf, local, num, percent, usd } from "./superKit";

/**
 * A screen for the wall: today in every country, big enough to read across a
 * room, refreshing by itself. No menus and nothing to click but the way out.
 */
const today = () => new Date().toISOString().slice(0, 10);

function Clock({ timezone }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  return <>{now.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", timeZone: timezone })}</>;
}

function SuperWall() {
  const day = today();
  const { data } = useGetSuperOverviewQuery({ from: day, to: day }, { pollingInterval: 30000 });
  const { data: live } = useGetSuperLiveMapQuery(undefined, { pollingInterval: 15000 });
  const { data: alerts } = useGetSuperAlertsQuery(undefined, { pollingInterval: 30000 });
  const { isLoaded } = useJsApiLoader(googleMapsLoaderOptions);
  const countries = data?.countries || [];
  const liveOf = (code) => live?.countries.find((c) => c.code === code);
  const urgent = (alerts?.alerts || []).filter((a) => a.severity !== "note").slice(0, 4);

  return (
    <div className="super-wall">
      <header className="super-wall-head">
        <div>
          <h1>Sanad RSA, today</h1>
          <p>
            {data ? `${num(data.total.jobs)} jobs, ${usd(data.total.revenue_usd)} revenue, all countries` : "Loading…"}
          </p>
        </div>
        <Link className="super-link" to="/">
          Leave the wall screen
        </Link>
      </header>

      <div className="super-wall-grid">
        {countries.map((c) => {
          const now = liveOf(c.code);
          return (
            <section key={c.code} className="super-wall-card" style={{ borderTopColor: colourOf(c.code) }}>
              <div className="super-wall-card-head">
                <h2>{c.name}</h2>
                <span>
                  <Clock timezone={c.timezone} />
                </span>
              </div>
              <div className="super-wall-big">{num(c.jobs)}</div>
              <div className="super-wall-label">jobs today, {percent(c.cancel_rate)} cancelled</div>
              <div className="super-wall-money">
                {local(c.revenue)} <span>{usd(c.revenue.usd)}</span>
              </div>
              <dl>
                <dt>Online</dt>
                <dd>{now ? num(now.counts.online + now.counts.on_job) : "–"}</dd>
                <dt>On a job</dt>
                <dd>{now ? num(now.counts.on_job) : "–"}</dd>
                <dt>SOS waiting</dt>
                <dd className={now?.counts.sos_waiting ? "is-hot" : ""}>{now ? num(now.counts.sos_waiting) : "–"}</dd>
              </dl>
              {isLoaded && GOOGLE_MAPS_API_KEY.trim() && now && (
                <GoogleMap
                  mapContainerStyle={{ width: "100%", height: 220, borderRadius: 8 }}
                  center={{ lat: now.center.lat, lng: now.center.lng }}
                  zoom={10}
                  options={{ disableDefaultUI: true, gestureHandling: "none", clickableIcons: false }}
                >
                  {now.technicians.map((t) => (
                    <Marker
                      key={t.id}
                      position={{ lat: t.lat, lng: t.lng }}
                      icon={{
                        path: "M 0,-1 A 1,1 0 1 1 0,1 A 1,1 0 1 1 0,-1 Z",
                        fillColor: t.status === "On Job" ? "#2563EB" : "#12B76A",
                        fillOpacity: 1,
                        strokeColor: "#fff",
                        strokeWeight: 2,
                        scale: 7,
                      }}
                    />
                  ))}
                  {now.sos.map((s) => (
                    <Marker
                      key={s.id}
                      position={{ lat: s.lat, lng: s.lng }}
                      icon={{
                        path: "M 0,-1.2 1.1,0.9 -1.1,0.9 Z",
                        fillColor: "#D92D20",
                        fillOpacity: 1,
                        strokeColor: "#fff",
                        strokeWeight: 2,
                        scale: 10,
                      }}
                    />
                  ))}
                </GoogleMap>
              )}
            </section>
          );
        })}
      </div>

      <footer className="super-wall-foot">
        {urgent.length === 0 ? (
          <span>Nothing needs attention.</span>
        ) : (
          urgent.map((a, i) => (
            <span key={i} className={`super-wall-alert super-wall-alert--${a.severity}`}>
              {a.country_name}: {a.title}
            </span>
          ))
        )}
      </footer>
    </div>
  );
}

export default SuperWall;
