import React, { useEffect, useMemo, useState } from "react";
import { GoogleMap, Polygon, useJsApiLoader } from "@react-google-maps/api";
import { googleMapsLoaderOptions } from "../../config/googleMapsLoader";
import { countryName } from "../../utils/market";
import {
  useGetCountriesQuery,
  useGetZonesQuery,
  useSaveZoneDraftMutation,
  usePublishZoneMutation,
  useRestoreZoneVersionMutation,
  useUnpublishZoneMutation,
} from "../../store/countryApi";

/**
 * Where a country takes requests. Head office draws a zone, saves it as a
 * draft, and publishes it. Customers and the server only ever use what is
 * published; a draft changes nothing until then.
 *
 * One country at a time. Click the map to add a corner, drag a corner to move
 * it. The shape closes by itself.
 */
const MAP_STYLE = { width: "100%", height: "520px" };
const DRAFT_STYLE = {
  fillColor: "#981f1f",
  fillOpacity: 0.18,
  strokeColor: "#981f1f",
  strokeWeight: 2,
};
const PUBLISHED_STYLE = {
  fillColor: "#101828",
  fillOpacity: 0.06,
  strokeColor: "#101828",
  strokeOpacity: 0.6,
  strokeWeight: 1.5,
  clickable: false,
};

/** GeoJSON ring ([lng, lat], closed) to map points, and back. */
function ringToPath(shape) {
  const ring = shape?.type === "Polygon" ? shape.coordinates?.[0] : shape?.coordinates?.[0]?.[0];
  if (!Array.isArray(ring)) return [];
  const open = ring.length > 1 && String(ring[0]) === String(ring[ring.length - 1]) ? ring.slice(0, -1) : ring;
  return open.map(([lng, lat]) => ({ lat, lng }));
}

function pathToShape(path) {
  if (path.length < 3) return null;
  const ring = path.map((p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))]);
  ring.push(ring[0]);
  return { type: "Polygon", coordinates: [ring] };
}

function messageOf(err, fallback) {
  return err?.data?.message || fallback;
}

function when(value) {
  return value ? new Date(value).toLocaleString() : "";
}

function ZoneEditor({ country, zone, mapsLoaded, onDone }) {
  const [saveDraft, { isLoading: saving }] = useSaveZoneDraftMutation();
  const [publish, { isLoading: publishing }] = usePublishZoneMutation();
  const [restore, { isLoading: restoring }] = useRestoreZoneVersionMutation();
  const [unpublish, { isLoading: unpublishing }] = useUnpublishZoneMutation();
  const [name, setName] = useState(zone.name || "");
  const [path, setPath] = useState(() => ringToPath(zone.draft || zone.published));
  const [polygon, setPolygon] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const busy = saving || publishing || restoring || unpublishing;
  const publishedPath = useMemo(() => ringToPath(zone.published), [zone.published]);
  const center = path[0] || publishedPath[0] || country.mapCenter;

  // Corners dragged on the map are read back from the map's own shape.
  function readFromMap() {
    if (!polygon) return path;
    return polygon
      .getPath()
      .getArray()
      .map((p) => ({ lat: p.lat(), lng: p.lng() }));
  }

  async function run(action, done) {
    setError("");
    setNote("");
    try {
      await action();
      setNote(done);
    } catch (err) {
      setError(messageOf(err, "That did not work. Try again."));
    }
  }

  const save = () =>
    run(async () => {
      const current = readFromMap();
      const draft = pathToShape(current);
      if (!draft) throw { data: { message: "A zone needs at least three corners." } };
      if (!name.trim()) throw { data: { message: "Give the zone a name." } };
      await saveDraft({ code: country.code, zoneId: zone.id, name: name.trim(), draft }).unwrap();
      setPath(current);
    }, "Draft saved. Customers still see the published zone until you publish this one.");

  const doPublish = () => {
    const question = `Publish "${name}" for ${countryName(country)}? Customers whose pin is inside it will be in this country's coverage, and pins outside every published zone will be refused.`;
    if (!window.confirm(question)) return;
    return run(async () => {
      await publish({ code: country.code, zoneId: zone.id }).unwrap();
    }, "Published.");
  };

  return (
    <section className="super-card">
      <header className="super-zone-head">
        <label>
          Zone name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New Cairo" />
        </label>
        <div className="super-actions">
          <button type="button" className="super-link" onClick={() => setPath([])} disabled={busy}>
            Clear the drawing
          </button>
          <button type="button" className="super-button super-button--quiet" onClick={save} disabled={busy}>
            Save draft
          </button>
          <button type="button" className="super-button" onClick={doPublish} disabled={busy || !zone.draft}>
            Publish
          </button>
          <button type="button" className="super-link" onClick={onDone}>
            Done
          </button>
        </div>
      </header>
      {error && <p className="super-error">{error}</p>}
      {note && <p className="super-ok">{note}</p>}
      <p className="super-note">
        Red is the draft you are drawing. Grey is what is published now
        {zone.publishedAt ? ` (since ${when(zone.publishedAt)})` : " (nothing yet)"}. Save the draft before
        publishing.
      </p>
      {mapsLoaded ? (
        <GoogleMap
          mapContainerStyle={MAP_STYLE}
          center={center}
          zoom={10}
          options={{ streetViewControl: false, mapTypeControl: false, fullscreenControl: false }}
          onClick={(e) => setPath([...readFromMap(), { lat: e.latLng.lat(), lng: e.latLng.lng() }])}
        >
          {publishedPath.length >= 3 && <Polygon path={publishedPath} options={PUBLISHED_STYLE} />}
          {path.length > 0 && (
            <Polygon
              path={path}
              editable
              draggable={false}
              options={DRAFT_STYLE}
              onLoad={setPolygon}
              onUnmount={() => setPolygon(null)}
            />
          )}
        </GoogleMap>
      ) : (
        <p className="super-dim">Loading the map…</p>
      )}

      {zone.published && (
        <p>
          <button
            type="button"
            className="super-link"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Take "${zone.name}" out of use? Pins inside it will no longer be covered by this zone.`)) return;
              run(() => unpublish({ code: country.code, zoneId: zone.id }).unwrap(), "Taken out of use.");
            }}
          >
            Take this zone out of use
          </button>
        </p>
      )}

      {zone.versions?.length > 0 && (
        <>
          <h3>Earlier published versions</h3>
          <ul className="super-list">
            {zone.versions.map((v) => (
              <li key={v.version}>
                <span>
                  Version {v.version}, published {when(v.publishedAt)}
                  {v.publishedByName ? ` by ${v.publishedByName}` : ""}
                </span>
                <button
                  type="button"
                  className="super-link"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`Publish version ${v.version} again? It replaces what is published now.`)) return;
                    run(
                      () => restore({ code: country.code, zoneId: zone.id, version: v.version }).unwrap(),
                      `Version ${v.version} is published again.`
                    );
                  }}
                >
                  Publish this one again
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function SuperZones() {
  const { data: countries = [] } = useGetCountriesQuery();
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState(null);
  const { isLoaded: mapsLoaded } = useJsApiLoader(googleMapsLoaderOptions);
  const country = countries.find((c) => c.code === code) || null;
  const { data, isFetching, isError } = useGetZonesQuery(code, { skip: !code });
  const zones = data?.zones || [];

  useEffect(() => {
    if (!code && countries.length) setCode(countries[0].code);
  }, [code, countries]);

  const editingZone = editing ? zones.find((z) => z.id === editing.id) || editing : null;

  function newZone() {
    const id = `${code.toLowerCase()}-zone-${Date.now().toString(36)}`;
    setEditing({ id, name: "", draft: null, published: null, versions: [] });
  }

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Zones</h1>
          <p className="super-dim">
            Where each country takes requests. Only published zones count; a country with none published
            keeps the areas from App Settings.
          </p>
        </div>
        <label className="super-select">
          Country
          <select
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setEditing(null);
            }}
          >
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {countryName(c)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isError && <p className="super-error">The zones could not be loaded. Try again.</p>}

      {country && !editingZone && (
        <section className="super-card">
          <header className="super-zone-head">
            <h2>{countryName(country)}</h2>
            <button type="button" className="super-button" onClick={newZone}>
              Draw a new zone
            </button>
          </header>
          {isFetching && <p className="super-dim">Loading…</p>}
          {!isFetching && zones.length === 0 && (
            <p className="super-dim">
              No zones drawn yet. This country is covered by the areas in App Settings until one is published.
            </p>
          )}
          <ul className="super-list">
            {zones.map((z) => (
              <li key={z.id}>
                <span>
                  <strong>{z.name}</strong>{" "}
                  <span className={`super-pill super-pill--${z.published ? "live" : "launching"}`}>
                    {z.published ? "Published" : "Draft only"}
                  </span>
                  {z.hasUnpublishedChanges && <span className="super-dim"> · draft differs from published</span>}
                </span>
                <button type="button" className="super-link" onClick={() => setEditing(z)}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {country && editingZone && (
        <ZoneEditor
          key={`${editingZone.id}-${editingZone.publishedAt || ""}-${editingZone.updatedAt || ""}`}
          country={country}
          zone={editingZone}
          mapsLoaded={mapsLoaded}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  );
}

export default SuperZones;
