import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Circle, GoogleMap, Marker, Polygon, useJsApiLoader } from "@react-google-maps/api";
import { googleMapsLoaderOptions, GOOGLE_MAPS_API_KEY } from "../../config/googleMapsLoader";
import JobHeatmapCanvasLayer from "../HeatMap/JobHeatmapCanvasLayer";
import { heatLegendGradient } from "../HeatMap/heatScale";
import { useGetSuperHeatMapQuery, useGetSuperLiveMapQuery } from "../../store/superInsightsApi";
import { MAP_HEAT_RAMP as HEAT_RAMP, PeriodPicker, colourOf, minutes, num, usePeriod, useOpenCountry } from "./superKit";

/**
 * The countries on a map: who is on the road right now, where the work is,
 * where it is lost, how fast it is answered, and what the zones miss.
 *
 * "One map" puts every country on the same map and the same colour scale.
 * "Side by side" gives each country its own map; each is then scaled to its
 * own busiest place, which the page says.
 */
const LAYERS = [
  { key: "live", label: "Live now", help: "Technicians, waiting SOS and jobs under way, refreshed every 15 seconds." },
  { key: "demand", label: "Demand", help: "Where jobs were made. Hotter means more jobs." },
  { key: "lost", label: "Lost jobs", help: "Where jobs were cancelled." },
  { key: "response", label: "Time to assign", help: "Average minutes from a job being made to a technician being assigned, by area." },
  { key: "arrival", label: "Time to arrive", help: "Average minutes from assigned to arrived, by area." },
  { key: "coverage", label: "Coverage", help: "The published zones, and the requests refused outside them." },
  { key: "supply", label: "Supply and demand", help: "Where jobs were made, with the technicians who are online and free right now." },
];

const SERVICES = [
  "Towing",
  "Jump Start",
  "Flat Tire",
  "Tire Change",
  "Battery Replacement",
  "Fuel Delivery",
  "Lock Out",
  "Car Wash",
  "Inspection",
  "Mechanical",
];

// Marker shapes: the shape says what it is, the colour only backs it up.
const SHAPES = {
  circle: "M 0,-1 A 1,1 0 1 1 0,1 A 1,1 0 1 1 0,-1 Z",
  square: "M -1,-1 1,-1 1,1 -1,1 Z",
  triangle: "M 0,-1.2 1.1,0.9 -1.1,0.9 Z",
  diamond: "M 0,-1.2 1.2,0 0,1.2 -1.2,0 Z",
  cross: "M -1,-0.4 -0.4,-1 0,-0.6 0.4,-1 1,-0.4 0.6,0 1,0.4 0.4,1 0,0.6 -0.4,1 -1,0.4 -0.6,0 Z",
};
const MARKS = {
  online: { shape: "circle", colour: "#12B76A", label: "Technician, online and free" },
  on_job: { shape: "square", colour: "#2563EB", label: "Technician, on a job" },
  stale: { shape: "circle", colour: "#98A2B3", label: "Technician, position is old" },
  sos: { shape: "triangle", colour: "#D92D20", label: "SOS waiting" },
  job: { shape: "diamond", colour: "#FB6514", label: "Job under way" },
  refused: { shape: "cross", colour: "#101828", label: "Request refused outside the zone" },
};

// Technicians are drawn as the same van the admin's Live Map and the
// technician app use, with the same signs: a little smaller with a red dot on
// a job, faded with "!" when the phone has not been heard from.
const VAN = "/icons/map_icon.png";
const VAN_SIZE = 120;
const VAN_ON_JOB_SIZE = 110;
// Icons are compared by identity by the map library: made once per size.
const vanIcons = new Map();
function vanIcon(size) {
  let made = vanIcons.get(size);
  if (!made) {
    made = {
      url: VAN,
      scaledSize: new window.google.maps.Size(size, size),
      anchor: new window.google.maps.Point(size / 2, size / 2),
    };
    vanIcons.set(size, made);
  }
  return made;
}
const VAN_LABEL_ON_JOB = { text: "●", color: "#F04438", fontSize: "14px", fontWeight: "700" };
const VAN_LABEL_QUIET = { text: "!", color: "#ffffff", fontSize: "11px", fontWeight: "700" };
function vanMarker(t) {
  const onJob = t.status === "On Job";
  return {
    icon: vanIcon(onJob ? VAN_ON_JOB_SIZE : VAN_SIZE),
    label: t.stale ? VAN_LABEL_QUIET : onJob ? VAN_LABEL_ON_JOB : undefined,
    opacity: t.stale ? 0.45 : 1,
  };
}

function VanKey({ kind, children }) {
  return (
    <li>
      <span className={`super-van-key super-van-key--${kind}`} aria-hidden="true">
        <img src={VAN} alt="" />
        {kind === "on_job" && <i>●</i>}
        {kind === "stale" && <i>!</i>}
      </span>
      {children}
    </li>
  );
}

function icon(kind, scale = 7) {
  const mark = MARKS[kind];
  return {
    path: SHAPES[mark.shape],
    fillColor: mark.colour,
    fillOpacity: 1,
    strokeColor: "#ffffff",
    strokeWeight: 2,
    scale,
  };
}

// Past this many, jobs under way hide the technicians: they are then drawn
// small, and left off until asked for.
const MANY_JOBS = 80;
const SHOW_ALL = { technicians: true, sos: true, jobs: true };

// Fixed objects: the map library moves the map back whenever it is handed a
// new centre, and an object written in the markup is new on every draw.
const START = { lat: 25.2854, lng: 51.531 };
const MAP_OPTIONS = { streetViewControl: false, mapTypeControl: false, fullscreenControl: true, clickableIcons: false };

function ringsOf(shape) {
  if (!shape) return [];
  const polygons = shape.type === "MultiPolygon" ? shape.coordinates : [shape.coordinates];
  return polygons.map((rings) => (rings[0] || []).map(([lng, lat]) => ({ lat, lng })));
}

// Minutes, from quick to slow: one hue, light to dark.
const speedSteps = (cells) => {
  const values = cells.map((c) => c.minutes).filter((v) => Number.isFinite(v));
  const top = Math.max(1, ...values);
  return { top, colour: (v) => HEAT_RAMP[Math.min(HEAT_RAMP.length - 1, 2 + Math.floor((v / top) * (HEAT_RAMP.length - 3) + 0.0001))] };
};

function Legend({ layer, speedTop }) {
  if (layer === "live") {
    return (
      <ul className="super-key">
        <VanKey kind="online">{MARKS.online.label}</VanKey>
        <VanKey kind="on_job">{MARKS.on_job.label}</VanKey>
        <VanKey kind="stale">{MARKS.stale.label}</VanKey>
        {["sos", "job"].map((k) => (
          <li key={k}>
            <svg width="16" height="16" viewBox="-1.5 -1.5 3 3" aria-hidden="true">
              <path d={SHAPES[MARKS[k].shape]} fill={MARKS[k].colour} />
            </svg>
            {MARKS[k].label}
          </li>
        ))}
      </ul>
    );
  }
  if (layer === "response" || layer === "arrival") {
    return (
      <div className="super-map-scale">
        <span>Quick</span>
        <span className="super-map-scale-bar" style={{ background: `linear-gradient(90deg, ${HEAT_RAMP.slice(2).join(", ")})` }} />
        <span>Slow ({minutes(speedTop)})</span>
        <span className="super-dim">Bigger circles had more jobs.</span>
      </div>
    );
  }
  return (
    <div className="super-map-scale">
      <span>Few jobs</span>
      <span className="super-map-scale-bar" style={{ background: heatLegendGradient() }} />
      <span>Most jobs</span>
      {layer === "coverage" && (
        <ul className="super-key">
          <li>
            <span className="super-key-box" aria-hidden="true" /> Published zone
          </li>
          <li>
            <svg width="16" height="16" viewBox="-1.5 -1.5 3 3" aria-hidden="true">
              <path d={SHAPES.cross} fill={MARKS.refused.colour} />
            </svg>
            {MARKS.refused.label}
          </li>
        </ul>
      )}
      {layer === "supply" && (
        <ul className="super-key">
          <VanKey kind="online">{MARKS.online.label}</VanKey>
        </ul>
      )}
    </div>
  );
}

/** One map showing the given countries' data for a layer. */
function LayerMap({ layer, live, heat, height, focus, show = SHOW_ALL }) {
  const mapRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(5);
  const countries = layer === "live" ? live : heat;
  // From far away single markers pile up on one another: a country is then
  // one bubble with its number of technicians online.
  const far = layer === "live" && zoom < 8;

  const fit = useCallback(() => {
    const map = mapRef.current;
    if (!map || !window.google?.maps || !countries.length) return;
    const chosen = focus ? countries.filter((c) => c.code === focus) : countries;
    const bounds = new window.google.maps.LatLngBounds();
    let any = false;
    for (const c of chosen) {
      for (const zone of c.zones || []) {
        for (const ring of ringsOf(zone.shape)) {
          for (const p of ring) {
            bounds.extend(p);
            any = true;
          }
        }
      }
      if (Number.isFinite(c.center?.lat) && Number.isFinite(c.center?.lng)) {
        // A box around the centre, so a country with no zone still has a size.
        bounds.extend({ lat: c.center.lat - 0.18, lng: c.center.lng - 0.22 });
        bounds.extend({ lat: c.center.lat + 0.18, lng: c.center.lng + 0.22 });
        any = true;
      }
    }
    if (any) map.fitBounds(bounds, 32);
  }, [countries, focus]);

  const signature = `${focus || "all"}|${countries.map((c) => c.code).join(",")}`;
  useEffect(() => {
    if (ready) fit();
    // Only when the countries shown change, not on every refresh of the data.
  }, [ready, signature]);

  const heatPoints = useMemo(() => {
    if (!["demand", "lost", "coverage", "supply"].includes(layer)) return [];
    return heat.flatMap((c) => c.points.map((p) => ({ lat: p.lat, lng: p.lng, weight: p.jobs })));
  }, [heat, layer]);
  const grid = heat[0]?.grid || 0.01;
  const speedCells = useMemo(
    () => (layer === "response" || layer === "arrival" ? heat.flatMap((c) => c.points) : []),
    [heat, layer]
  );
  const speed = useMemo(() => speedSteps(speedCells), [speedCells]);
  const topJobs = Math.max(1, ...speedCells.map((c) => c.jobs));

  return (
    <GoogleMap
      mapContainerStyle={{ width: "100%", height }}
      center={START}
      zoom={5}
      onLoad={(map) => {
        mapRef.current = map;
        setReady(true);
      }}
      onUnmount={() => {
        mapRef.current = null;
      }}
      onZoomChanged={() => {
        const next = mapRef.current?.getZoom();
        if (Number.isFinite(next)) setZoom(next);
      }}
      options={MAP_OPTIONS}
    >
      {countries.flatMap((c) =>
        (c.zones || []).flatMap((zone) =>
          ringsOf(zone.shape).map((path, i) => (
            <Polygon
              key={`${c.code}-${zone.id}-${i}`}
              paths={path}
              options={{
                strokeColor: "#0e3b50",
                strokeWeight: 2,
                strokeOpacity: 0.9,
                fillColor: "#0e3b50",
                fillOpacity: layer === "coverage" ? 0.08 : 0,
                clickable: false,
              }}
            />
          ))
        )
      )}

      {heatPoints.length > 0 && <JobHeatmapCanvasLayer heatPoints={heatPoints} dotPoints={[]} gridSize={grid} />}

      {speedCells.map((cell) => (
        <Circle
          key={`${cell.lat}-${cell.lng}`}
          center={{ lat: cell.lat, lng: cell.lng }}
          radius={grid * 111000 * (0.35 + 0.45 * Math.sqrt(cell.jobs / topJobs))}
          options={{
            fillColor: speed.colour(cell.minutes),
            fillOpacity: 0.78,
            strokeColor: "#ffffff",
            strokeWeight: 2,
            clickable: true,
          }}
          onClick={() => {}}
        />
      ))}

      {layer === "coverage" &&
        heat.flatMap((c) =>
          c.refused_pins.map((p, i) => (
            <Marker key={`${c.code}-refused-${i}`} position={p} icon={icon("refused", 5)} title={`${MARKS.refused.label} (${p.kind === "sos" ? "SOS" : "booking"})`} />
          ))
        )}

      {layer === "supply" &&
        heat.flatMap((c) =>
          c.idle_technicians.map((p, i) => (
            <Marker key={`${c.code}-idle-${i}`} position={p} icon={vanIcon(VAN_SIZE)} title={MARKS.online.label} />
          ))
        )}

      {far &&
        live.flatMap((c) => {
          const online = c.counts.online + c.counts.on_job;
          const centre = { lat: c.center.lat, lng: c.center.lng };
          const text = `${c.name}: ${online} online (${c.counts.on_job} on a job), ${c.counts.sos_waiting} SOS waiting, ${c.counts.jobs_under_way} jobs under way`;
          return [
            <Marker
              key={`bubble-${c.code}`}
              position={centre}
              title={text}
              label={{ text: String(online), color: "#ffffff", fontWeight: "700", fontSize: "14px" }}
              icon={{
                path: SHAPES.circle,
                fillColor: colourOf(c.code),
                fillOpacity: 1,
                strokeColor: "#ffffff",
                strokeWeight: 3,
                scale: 18,
                labelOrigin: new window.google.maps.Point(0, 0),
              }}
              onClick={() => {
                mapRef.current?.panTo(centre);
                mapRef.current?.setZoom(10);
              }}
            />,
            c.counts.sos_waiting > 0 ? (
              <Marker
                key={`bubble-sos-${c.code}`}
                position={centre}
                title={`${c.name}: ${c.counts.sos_waiting} SOS waiting`}
                zIndex={1000}
                label={{ text: String(c.counts.sos_waiting), color: "#ffffff", fontWeight: "700", fontSize: "11px" }}
                icon={{
                  path: SHAPES.triangle,
                  fillColor: MARKS.sos.colour,
                  fillOpacity: 1,
                  strokeColor: "#ffffff",
                  strokeWeight: 2,
                  scale: 11,
                  anchor: new window.google.maps.Point(-2.2, 2.2),
                  labelOrigin: new window.google.maps.Point(0, 0.15),
                }}
              />
            ) : null,
          ];
        })}

      {layer === "live" &&
        !far &&
        live.flatMap((c) => [
          ...(show.jobs ? c.jobs : []).map((j) => (
            <Marker
              key={`job-${j.id}`}
              position={{ lat: j.lat, lng: j.lng }}
              icon={c.jobs.length > MANY_JOBS ? { ...icon("job", 4), strokeWeight: 1 } : icon("job", 6)}
              title={`${c.name}: ${j.service || "Job"}, ${j.status.replace(/_/g, " ")}`}
            />
          )),
          ...(show.technicians ? c.technicians : []).map((t) => (
            <Marker
              key={`tech-${t.id}`}
              position={{ lat: t.lat, lng: t.lng }}
              {...vanMarker(t)}
              title={`${c.name}: ${t.name}, ${t.status}${t.stale ? " (position is old)" : ""}`}
            />
          )),
          ...(show.sos ? c.sos : []).map((s) => (
            <Marker
              key={`sos-${s.id}`}
              position={{ lat: s.lat, lng: s.lng }}
              icon={icon("sos", 9)}
              zIndex={1000}
              title={`${c.name}: SOS waiting ${s.waiting_minutes} min`}
            />
          )),
        ])}
    </GoogleMap>
  );
}

function SuperMap() {
  const { isLoaded } = useJsApiLoader(googleMapsLoaderOptions);
  const [layer, setLayer] = useState("live");
  const [view, setView] = useState("one");
  const [focus, setFocus] = useState(null);
  const [service, setService] = useState("");
  const [hours, setHours] = useState("");
  const periodState = usePeriod("30");
  const { open, error: openError } = useOpenCountry();

  const isLive = layer === "live";
  const serverLayer = layer === "coverage" || layer === "supply" ? "demand" : layer;
  const [hourFrom, hourTo] = hours ? hours.split("-") : ["", ""];
  const liveQuery = useGetSuperLiveMapQuery(undefined, { skip: !isLive, pollingInterval: 15000 });
  // Playing: one day at a time through the chosen period.
  const [playDay, setPlayDay] = useState(null);
  const playDays = useMemo(() => {
    const days = [];
    const end = new Date(`${periodState.period.to}T00:00:00Z`);
    for (let d = new Date(`${periodState.period.from}T00:00:00Z`); d <= end && days.length < 92; d = new Date(d.getTime() + 86400000)) {
      days.push(d.toISOString().slice(0, 10));
    }
    return days;
  }, [periodState.period.from, periodState.period.to]);
  const playing = playDay !== null && !isLive;
  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => {
      const next = playDays[playDays.indexOf(playDay) + 1];
      setPlayDay(next || null);
    }, 1400);
    return () => clearTimeout(timer);
  }, [playing, playDay, playDays]);
  const heatPeriod = playing ? { from: playDay, to: playDay } : periodState.period;
  const heatQuery = useGetSuperHeatMapQuery(
    { ...heatPeriod, layer: serverLayer, service, hourFrom, hourTo },
    { skip: isLive }
  );
  const live = liveQuery.data?.countries || [];
  const heat = heatQuery.data?.countries || [];
  const countries = isLive ? live : heat;
  // With one country there is nothing to choose between.
  const single = countries.length === 1;
  const shownFocus = focus || (single ? countries[0].code : null);
  const jobsUnderWay = liveQuery.data?.total?.jobs_under_way || 0;
  const [chosen, setChosen] = useState({ technicians: true, sos: true, jobs: null });
  const show = { ...chosen, jobs: chosen.jobs ?? jobsUnderWay <= MANY_JOBS };
  const flip = (key) => setChosen((c) => ({ ...c, [key]: !(key === "jobs" ? show.jobs : c[key]) }));
  const info = LAYERS.find((l) => l.key === layer);
  const speedTop = Math.max(0, ...heat.flatMap((c) => c.points.map((p) => p.minutes || 0)));
  const failed = isLive ? liveQuery.isError : heatQuery.isError;
  const loading = isLive ? liveQuery.isLoading : heatQuery.isFetching;

  const mapsMissing = !GOOGLE_MAPS_API_KEY.trim();

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Map</h1>
          <p className="super-dim">{info.help}</p>
        </div>
        <div className="super-actions">
          {!single && (
            <div className="super-period" role="group" aria-label="View">
              <button type="button" className={`super-chip${view === "one" ? " is-on" : ""}`} aria-pressed={view === "one"} onClick={() => setView("one")}>
                One map
              </button>
              <button type="button" className={`super-chip${view === "side" ? " is-on" : ""}`} aria-pressed={view === "side"} onClick={() => setView("side")}>
                Side by side
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="super-tabs" role="tablist" aria-label="What the map shows">
        {LAYERS.map((l) => (
          <button key={l.key} type="button" role="tab" aria-selected={layer === l.key} className={layer === l.key ? "is-on" : ""} onClick={() => setLayer(l.key)}>
            {l.label}
          </button>
        ))}
      </div>

      {!isLive && (
        <div className="super-filters">
          <PeriodPicker state={periodState} />
          <div className="super-period-date">
            <span>Day by day</span>
            <button
              type="button"
              className={`super-chip${playing ? " is-on" : ""}`}
              aria-pressed={playing}
              disabled={playDays.length < 2}
              onClick={() => setPlayDay(playing ? null : playDays[0])}
            >
              {playing
                ? `Stop · ${new Date(`${playDay}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}`
                : "Play the days"}
            </button>
          </div>
          <label className="super-period-date">
            <span>Service</span>
            <select value={service} onChange={(e) => setService(e.target.value)}>
              <option value="">All services</option>
              {SERVICES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="super-period-date">
            <span>Time of day</span>
            <select value={hours} onChange={(e) => setHours(e.target.value)}>
              <option value="">All day</option>
              <option value="6-11">Morning, 6 to 12</option>
              <option value="12-17">Afternoon, 12 to 6</option>
              <option value="18-23">Evening, 6 to midnight</option>
              <option value="0-5">Night, midnight to 6</option>
            </select>
          </label>
        </div>
      )}

      {failed && <p className="super-error">The map could not be loaded. Try again.</p>}
      {openError && <p className="super-error">{openError}</p>}
      {mapsMissing && <p className="super-error">The map needs the Google Maps key (VITE_GOOGLE_MAPS_API_KEY).</p>}

      <div className="super-map-wrap">
        <section className="super-card super-map-card">
          <div className="super-map-head">
            {!single && (
              <div className="super-period" role="group" aria-label="Country">
                <button type="button" className={`super-chip${!focus ? " is-on" : ""}`} aria-pressed={!focus} onClick={() => setFocus(null)}>
                  All countries
                </button>
                {countries.map((c) => (
                  <button key={c.code} type="button" className={`super-chip${focus === c.code ? " is-on" : ""}`} aria-pressed={focus === c.code} onClick={() => setFocus(c.code)}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}
            {isLive && (
              <div className="super-period" role="group" aria-label="Show on the map">
                {[
                  ["technicians", "Technicians"],
                  ["sos", "SOS waiting"],
                  ["jobs", `Jobs under way (${num(jobsUnderWay)})`],
                ].map(([key, label]) => (
                  <button key={key} type="button" className={`super-chip super-chip--check${show[key] ? " is-on" : ""}`} aria-pressed={show[key]} onClick={() => flip(key)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            <Legend layer={layer} speedTop={speedTop} />
          </div>
          {isLive && chosen.jobs === null && !show.jobs && (
            <p className="super-note">
              {num(jobsUnderWay)} jobs are marked as under way. They are left off so the technicians can be seen; press
              "Jobs under way" to show them.
            </p>
          )}
          {isLive && !shownFocus && view === "one" && (
            <p className="super-note">
              From this far out each country is one bubble with its technicians online; a red triangle counts SOS
              waiting. Choose a country, or zoom in, to see each technician.
            </p>
          )}
          {loading && <p className="super-dim">Loading…</p>}
          {isLoaded && !mapsMissing && view === "one" && (
            <LayerMap layer={layer} live={live} heat={heat} height={620} focus={shownFocus} show={show} />
          )}
          {isLoaded && !mapsMissing && view === "side" && (
            <>
              <div className="super-map-grid">
                {countries.map((c) => (
                  <div key={c.code}>
                    <h3>{c.name}</h3>
                    <LayerMap
                      layer={layer}
                      live={live.filter((x) => x.code === c.code)}
                      heat={heat.filter((x) => x.code === c.code)}
                      height={420}
                      focus={c.code}
                      show={show}
                    />
                  </div>
                ))}
              </div>
              {!isLive && (
                <p className="super-note">
                  Side by side, each map is coloured against that country's own busiest place. To compare the
                  countries on one scale, use "One map".
                </p>
              )}
            </>
          )}
        </section>

        <aside className="super-card super-map-side">
          <h2>{isLive ? "Right now" : info.label}</h2>
          {isLive && liveQuery.data && (
            <p className="super-dim">
              {num(liveQuery.data.total.online)} online, {num(liveQuery.data.total.on_job)} on a job,{" "}
              {num(liveQuery.data.total.sos_waiting)} SOS waiting, {num(liveQuery.data.total.jobs_under_way)} jobs under
              way.
            </p>
          )}
          <ul className="super-map-list">
            {countries.map((c) => (
              <li key={c.code}>
                <div className="super-map-list-head">
                  <strong>{c.name}</strong>
                  <button type="button" className="super-link" onClick={() => open(c.code, isLive ? "/live-map" : "/heat-map")}>
                    Open
                  </button>
                </div>
                {isLive ? (
                  <dl>
                    <dt>Online and free</dt>
                    <dd>{num(c.counts.online)}</dd>
                    <dt>On a job</dt>
                    <dd>{num(c.counts.on_job)}</dd>
                    <dt>SOS waiting</dt>
                    <dd>{num(c.counts.sos_waiting)}</dd>
                    <dt>Jobs under way</dt>
                    <dd>{num(c.counts.jobs_under_way)}</dd>
                    {c.counts.without_position > 0 && (
                      <>
                        <dt>No position yet</dt>
                        <dd>{num(c.counts.without_position)}</dd>
                      </>
                    )}
                  </dl>
                ) : (
                  <dl>
                    <dt>{layer === "lost" ? "Cancelled jobs" : "Jobs"}</dt>
                    <dd>{num(c.jobs)}</dd>
                    {layer === "coverage" && (
                      <>
                        <dt>Zones published</dt>
                        <dd>{num(c.zones.length)}</dd>
                        <dt>Refused outside</dt>
                        <dd>{num(c.refused_pins.length)}</dd>
                      </>
                    )}
                    {layer === "supply" && (
                      <>
                        <dt>Free technicians now</dt>
                        <dd>{num(c.idle_technicians.length)}</dd>
                      </>
                    )}
                    {(layer === "response" || layer === "arrival") && c.slowest[0] && (
                      <>
                        <dt>Slowest area</dt>
                        <dd>{minutes(c.slowest[0].minutes)}</dd>
                      </>
                    )}
                    {c.busiest[0] && layer !== "response" && layer !== "arrival" && (
                      <>
                        <dt>Busiest square</dt>
                        <dd>{num(c.busiest[0].jobs)} jobs</dd>
                      </>
                    )}
                  </dl>
                )}
              </li>
            ))}
          </ul>
          {isLive && liveQuery.data && (
            <p className="super-note">As of {new Date(liveQuery.data.at).toLocaleTimeString()}.</p>
          )}
        </aside>
      </div>
    </div>
  );
}

export default SuperMap;
