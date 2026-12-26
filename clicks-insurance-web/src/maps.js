// Google Maps for the portal: the same map service and key as the admin site.
// The script is loaded once, in the page's language, the first time a map is shown.
import { lang } from "./i18n.js";
import { marketZone } from "./format.js";
import { reportError } from "./sentry.js";

const KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";
const WAIT_MS = 12000;

// Where a map opens until there is something to show, by the insurer's own
// time zone: the same centres as clicks-shared/services/countryRegistry.js.
const PLACES = {
  "Asia/Qatar": { center: { lat: 25.2854, lng: 51.531 }, zoom: 11, region: "QA" },
  "Asia/Dubai": { center: { lat: 24.45, lng: 54.38 }, zoom: 10, region: "AE" },
  "Africa/Cairo": { center: { lat: 30.03, lng: 31.47 }, zoom: 10, region: "EG" },
};
export const homePlace = () => PLACES[marketZone()] || PLACES["Asia/Qatar"];

let loading = null;
let refused = !KEY;
const listeners = new Set();

/** True when Google's map cannot be used here: no key, refused, or it did not load. */
export const googleMapsRefused = () => refused;

/** Calls `fn` if Google's map stops being usable. Returns the way to stop listening. */
export function whenGoogleMapsRefused(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function refuse(reason) {
  if (refused) return;
  refused = true;
  reportError(new Error(`Google Maps not available: ${reason}`));
  listeners.forEach((fn) => fn());
}

export function loadGoogleMaps() {
  if (refused) return Promise.reject(new Error("Google Maps is not available"));
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("took too long")), WAIT_MS);
      window.gm_authFailure = () => refuse("the key was refused");
      window.__sanadMapsReady = () => {
        clearTimeout(timer);
        resolve();
      };
      const params = new URLSearchParams({
        key: KEY,
        v: "quarterly",
        loading: "async",
        callback: "__sanadMapsReady",
        language: lang,
        region: homePlace().region,
        // Google is told the site only, never the page: a driver's link holds its token in the address.
        auth_referrer_policy: "origin",
      });
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
      script.async = true;
      script.onerror = () => {
        clearTimeout(timer);
        reject(new Error("the script did not load"));
      };
      document.head.append(script);
    })
      .then(() => Promise.all([window.google.maps.importLibrary("core"), window.google.maps.importLibrary("maps")]))
      .then(() => window.google.maps)
      .catch((err) => {
        refuse(err.message);
        throw err;
      });
  }
  return loading;
}

/** A quiet light grey map, so the pins are what stands out. */
export const MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#f3f4f6" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#7b8494" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f9fafb" }, { weight: 3 }] },
  { featureType: "administrative.country", elementType: "geometry.stroke", stylers: [{ color: "#c3c9d3" }] },
  { featureType: "administrative.land_parcel", stylers: [{ visibility: "off" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#475467" }] },
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ visibility: "on" }, { color: "#e8eee6" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "geometry.fill", stylers: [{ color: "#ffffff" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#e4e7ec" }] },
  { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: "#d9dee6" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#c9d0da" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#d3dfe8" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#8c9bab" }] },
];
