import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { MAP_STYLE, googleMapsRefused, homePlace, loadGoogleMaps, whenGoogleMapsRefused } from "../maps.js";
import { t } from "../i18n.js";

// Shown only when Google's map cannot be used, so a page is never left without one.
const BackupMap = lazy(() => import("./BackupMap.jsx"));

const PIN = (color) =>
  `<svg width="34" height="46" viewBox="-17 -45 34 46"><path d="M0 0 C-14 -16 -16 -22 -16 -28 a16 16 0 1132 0 C16 -22 14 -16 0 0z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cy="-28" r="6" fill="#fff"/></svg>`;
const DOT =
  '<svg width="36" height="36" viewBox="-18 -18 36 36"><circle r="17" fill="#2563EB" opacity=".18"/><circle r="11" fill="#2563EB" stroke="#fff" stroke-width="3"/><path d="M-4 3 L0 -5 L4 3 L0 1z" fill="#fff"/></svg>';

let Marker = null;
/** A pin or a dot drawn in HTML on the map. Made after Google's script is in. */
function markerClass(maps) {
  if (Marker) return Marker;
  Marker = class extends maps.OverlayView {
    constructor(kind) {
      super();
      this.el = document.createElement("div");
      this.el.className = `mk ${kind}`;
      this.icon = document.createElement("div");
      this.icon.className = "mk-icon";
      this.label = document.createElement("div");
      this.label.className = `pin-label${kind === "tech" ? " tech" : ""}`;
      this.el.append(this.icon, this.label);
      this.el.addEventListener("click", (e) => {
        if (!this.open) return;
        e.stopPropagation();
        this.open();
      });
      maps.OverlayView.preventMapHitsFrom(this.el);
    }
    // Not called "set": Google's own class uses that name.
    place({ lat, lng, svg, label, open }) {
      this.at = new maps.LatLng(lat, lng);
      if (this.svg !== svg) this.icon.innerHTML = this.svg = svg;
      this.label.textContent = label || "";
      this.label.style.display = label ? "" : "none";
      this.open = open || null;
      this.el.style.cursor = open ? "pointer" : "";
      if (this.getProjection()) this.draw();
    }
    onAdd() {
      this.getPanes().floatPane.append(this.el);
    }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(this.at);
      if (!p) return;
      this.el.style.left = `${p.x}px`;
      this.el.style.top = `${p.y}px`;
      // A pin lower on the map stands in front of one behind it.
      this.el.style.zIndex = String(Math.round(p.y) + 100000);
    }
    onRemove() {
      this.el.remove();
    }
  };
  return Marker;
}

/**
 * A map of customers (pins) and technicians (blue dots), joined by a dotted
 * line. `pins`: [{ id, lat, lng, color, label }], `techs`: [{ id, lat, lng,
 * label, to: { lat, lng } }]. With `onPick`, a click sets a pin. `still`: a
 * picture of a map, with no buttons, for a page that is printed.
 */
export default function MapView(props) {
  const [backup, setBackup] = useState(googleMapsRefused);
  useEffect(() => whenGoogleMapsRefused(() => setBackup(true)), []);
  if (backup) {
    return (
      <Suspense fallback={<div className="map" style={{ height: props.height ?? 420 }} />}>
        <BackupMap {...props} />
      </Suspense>
    );
  }
  return <GoogleMap {...props} />;
}

function GoogleMap({ pins = [], techs = [], height = 420, onPick, onOpen, fitKey, still = false }) {
  const box = useRef(null);
  const [map, setMap] = useState(null);
  const drawn = useRef(new Map());
  const fitted = useRef("");
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    let live = true;
    let made = null;
    const items = drawn.current;
    loadGoogleMaps()
      .then((maps) => {
        if (!live) return;
        const home = homePlace();
        made = new maps.Map(box.current, {
          center: home.center,
          zoom: home.zoom,
          styles: MAP_STYLE,
          backgroundColor: "#f3f4f6",
          disableDefaultUI: true,
          zoomControl: !still,
          keyboardShortcuts: !still,
          clickableIcons: false,
          gestureHandling: still ? "none" : "greedy",
          draggableCursor: pick.current ? "crosshair" : undefined,
        });
        made.addListener("click", (e) => pick.current && pick.current({ lat: e.latLng.lat(), lng: e.latLng.lng() }));
        setMap(made);
      })
      .catch(() => {}); // MapView shows the backup map
    return () => {
      live = false;
      items.forEach((item) => item.setMap(null));
      items.clear();
      fitted.current = "";
      if (made) window.google.maps.event.clearInstanceListeners(made);
      setMap(null);
    };
  }, [still]);

  useEffect(() => {
    if (!map) return;
    const maps = window.google.maps;
    const HtmlMarker = markerClass(maps);
    const items = drawn.current;
    const keep = new Set();
    const points = [];
    const put = (key, make, change) => {
      keep.add(key);
      let item = items.get(key);
      if (!item) {
        item = make();
        items.set(key, item);
        change(item);
        item.setMap(map);
      } else change(item);
    };
    for (const tech of techs) {
      if (!tech.to) continue;
      put(
        `line:${tech.id}`,
        () =>
          new maps.Polyline({
            strokeOpacity: 0,
            clickable: false,
            icons: [
              {
                icon: { path: maps.SymbolPath.CIRCLE, scale: 2, fillColor: "#2563EB", fillOpacity: 1, strokeOpacity: 0 },
                offset: "0",
                repeat: "9px",
              },
            ],
          }),
        (line) =>
          line.setPath([
            { lat: tech.lat, lng: tech.lng },
            { lat: tech.to.lat, lng: tech.to.lng },
          ])
      );
    }
    pins.forEach((p, i) => {
      const id = p.id ?? i;
      put(
        `pin:${id}`,
        () => new HtmlMarker("pin"),
        (m) => m.place({ lat: p.lat, lng: p.lng, svg: PIN(p.color || "#981F1F"), label: p.label && t(p.label), open: onOpen && p.id ? () => onOpen(p.id) : null })
      );
      points.push({ lat: p.lat, lng: p.lng });
    });
    techs.forEach((tech, i) => {
      put(
        `tech:${tech.id ?? i}`,
        () => new HtmlMarker("tech"),
        (m) => m.place({ lat: tech.lat, lng: tech.lng, svg: DOT, label: tech.label && t(tech.label) })
      );
      points.push({ lat: tech.lat, lng: tech.lng });
    });
    for (const [key, item] of items) {
      if (keep.has(key)) continue;
      item.setMap(null);
      items.delete(key);
    }

    // Move the view only when what is shown changes, not on every refresh,
    // so a map someone has zoomed stays where they put it.
    const key = fitKey != null ? String(fitKey) : pins.map((p) => p.id).join(",");
    if (points.length && key !== fitted.current) {
      fitted.current = key;
      if (points.length === 1) {
        map.setCenter(points[0]);
        map.setZoom(14);
      } else {
        const bounds = new maps.LatLngBounds();
        points.forEach((p) => bounds.extend(p));
        // Two places close together: no closer than street level.
        map.setOptions({ maxZoom: 15 });
        maps.event.addListenerOnce(map, "idle", () => map.setOptions({ maxZoom: null }));
        // The tall maps carry the arrival card at the bottom: no pin ends up behind it.
        map.fitBounds(bounds, { top: 90, right: 60, bottom: height >= 400 ? 150 : 60, left: 60 });
      }
    }
  }, [map, pins, techs, fitKey, onOpen, height]);

  // Labels are put in the page's language here; Google writes its own words.
  return <div ref={box} className="map" dir="ltr" data-no-translate style={{ height }} />;
}
