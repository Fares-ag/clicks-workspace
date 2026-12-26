import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { homePlace } from "../maps.js";

const pinIcon = (color) =>
  L.divIcon({
    className: "",
    iconSize: [34, 46],
    iconAnchor: [17, 45],
    html: `<svg width="34" height="46" viewBox="-17 -45 34 46"><path d="M0 0 C-14 -16 -16 -22 -16 -28 a16 16 0 1132 0 C16 -22 14 -16 0 0z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cy="-28" r="6" fill="#fff"/></svg>`,
  });

const techIcon = L.divIcon({
  className: "",
  iconSize: [36, 36],
  iconAnchor: [18, 18],
  html: `<svg width="36" height="36" viewBox="-18 -18 36 36"><circle r="17" fill="#2563EB" opacity=".18"/><circle r="11" fill="#2563EB" stroke="#fff" stroke-width="3"/><path d="M-4 3 L0 -5 L4 3 L0 1z" fill="#fff"/></svg>`,
});

/**
 * OpenStreetMap, only when Google's map cannot be used (see MapView.jsx).
 * A map of customers (pins) and technicians (blue dots), joined by a dotted
 * line. `pins`: [{ id, lat, lng, color, label }], `techs`: [{ id, lat, lng,
 * label, to: { lat, lng } }]. With `onPick`, a click sets a pin.
 */
export default function BackupMap({ pins = [], techs = [], height = 420, onPick, onOpen, fitKey, still = false }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef("");
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    const home = homePlace();
    const m = L.map(box.current, { zoomControl: !still, attributionControl: true }).setView([home.center.lat, home.center.lng], home.zoom);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    m.on("click", (e) => pick.current && pick.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
    map.current = m;
    const fix = () => m.invalidateSize();
    window.addEventListener("resize", fix);
    return () => {
      window.removeEventListener("resize", fix);
      m.remove();
      fitted.current = ""; // a new map starts at home again
    };
  }, [still]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    layer.current.clearLayers();
    const points = [];
    for (const t of techs) {
      if (t.to) {
        L.polyline([[t.lat, t.lng], [t.to.lat, t.to.lng]], { color: "#2563EB", weight: 4, dashArray: "1 9", lineCap: "round" }).addTo(layer.current);
      }
    }
    for (const p of pins) {
      const marker = L.marker([p.lat, p.lng], { icon: pinIcon(p.color || "#981F1F"), keyboard: false }).addTo(layer.current);
      if (p.label) marker.bindTooltip(p.label, { permanent: true, direction: "top", offset: [0, -46], className: "pin-label" });
      if (onOpen && p.id) marker.on("click", () => onOpen(p.id));
      points.push([p.lat, p.lng]);
    }
    for (const t of techs) {
      const marker = L.marker([t.lat, t.lng], { icon: techIcon, keyboard: false }).addTo(layer.current);
      if (t.label) marker.bindTooltip(t.label, { permanent: true, direction: "bottom", offset: [0, 14], className: "pin-label tech" });
      points.push([t.lat, t.lng]);
    }
    // Move the view only when what is shown changes, not on every refresh,
    // so a map someone has zoomed stays where they put it.
    const key = fitKey != null ? String(fitKey) : pins.map((p) => p.id).join(",");
    if (points.length && key !== fitted.current) {
      fitted.current = key;
      if (points.length === 1) m.setView(points[0], 14);
      else m.fitBounds(points, { padding: [60, 60], maxZoom: 15 });
    }
  }, [pins, techs, fitKey, onOpen]);

  return <div ref={box} className="map" style={{ height, cursor: onPick ? "crosshair" : undefined }} />;
}
