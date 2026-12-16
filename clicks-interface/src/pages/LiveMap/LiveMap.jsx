import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  GoogleMap,
  useJsApiLoader,
  Marker,
  InfoWindow,
} from "@react-google-maps/api";
import { useGetLiveMapTechniciansQuery } from "../../store/technicianApi";
import { usePageVisible } from "../../hooks/usePageVisible";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAdminSocket } from "../../context/AdminSocketContext.jsx";
import {
  REST_POLL_MS,
  REST_RESYNC_MS,
  countVisibleStaleTechnicians,
  formatLastSeen,
  formatPresenceLabel,
  isSocketOnlyPreserved,
  isTechGpsStale,
  isTechPresenceStale,
  mergeLiveMapSnapshot,
} from "./liveMapUtils.js";
import {
  GOOGLE_MAPS_API_KEY,
  googleMapsLoaderOptions,
} from "../../config/googleMapsLoader";
import { marketMapCenter } from "../../utils/market";
import "./LiveMap.css";
import TechnicianAvatar from "../../components/TechnicianAvatar.jsx";

const SOCKET_DOWN_POLL_MS = 10000;
/** Floor between on-demand REST re-reads, so a burst of triggers costs one request. */
const RESYNC_MIN_GAP_MS = 5000;

// Same van marker as technician app (`assets/images/map_icon.png`).
const CAR_ICON = {
  url: "/icons/map_icon.png",
  scaledSize: { width: 120, height: 120 },
  anchor: { x: 60, y: 60 },
};

/**
 * A technician is only mappable with two real, finite coordinates.
 *
 * The old guard was `lat === 0 && lng === 0`, which let a null or string
 * coordinate through into google.maps and blanked the whole admin app (there is
 * no error boundary), and treated a half-zero fix as valid — dropping a marker
 * thousands of km out to sea. 0,0 itself is the documented "no fix" sentinel.
 */
function hasUsableLocation(tech) {
  const lat = tech?.location?.latitude;
  const lng = tech?.location?.longitude;
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

// Marker icons are identity-compared by @react-google-maps/api. Allocating a
// fresh Size/Point per render made every marker's props change on every socket
// event and every 10s tick, forcing a setIcon on all N markers each time.
const markerIconCache = new Map();
function getMarkerIcon(tech) {
  const size = tech.currentStatus === "On Job" ? 110 : CAR_ICON.scaledSize.width;
  let icon = markerIconCache.get(size);
  if (!icon) {
    icon = {
      url: CAR_ICON.url,
      scaledSize: new window.google.maps.Size(size, size),
      anchor: new window.google.maps.Point(size / 2, size / 2),
    };
    markerIconCache.set(size, icon);
  }
  return icon;
}

/**
 * State patch for a technician location socket payload.
 *
 * _socketPresenceAt is stamped from ARRIVAL, not from the payload's own
 * timestamp: it drives the socket-only preservation window, and a payload
 * reporting an old measurement would otherwise be born already expired.
 */
function buildLocationPatch(data) {
  const _locationUpdatedAt = data.updatedAt || new Date().toISOString();
  return {
    location: { latitude: data.latitude, longitude: data.longitude },
    _locationUpdatedAt,
    lastLocationAt: data.lastLocationAt || _locationUpdatedAt,
    lastHeartbeatAt: data.lastHeartbeatAt || new Date().toISOString(),
    locationStale: data.locationStale === true,
    presenceStale: data.presenceStale === true,
    _socketPresenceAt: new Date().toISOString(),
  };
}

function getMarkerLabel(tech) {
  if (isTechPresenceStale(tech)) {
    return { text: "!", color: "#ffffff", fontSize: "11px", fontWeight: "700" };
  }
  if (tech.currentStatus === "On Job") {
    return { text: "●", color: "#F04438", fontSize: "14px", fontWeight: "700" };
  }
  return undefined;
}

const TechMapMarker = React.memo(function TechMapMarker({ tech, onSelect }) {
  const disconnected = isTechPresenceStale(tech);
  const gpsStale = isTechGpsStale(tech);
  const onJob = tech.currentStatus === "On Job";
  return (
    <Marker
      position={{ lat: tech.location.latitude, lng: tech.location.longitude }}
      opacity={disconnected ? 0.45 : 1}
      icon={getMarkerIcon(tech)}
      label={getMarkerLabel(tech)}
      onClick={() => onSelect(String(tech._id))}
      title={`${tech.firstName} ${tech.lastName}${onJob ? " (On Job)" : ""}${disconnected ? " (disconnected)" : gpsStale ? " (connected, GPS parked)" : ""}`}
    />
  );
});

// The map opens on the country being worked in (utils/market.js), not on
// Doha for everyone: an Egypt admin used to land on Qatar.
const MAP_ZOOM = 11;

const mapContainerStyle = { width: "100%", height: "100%" };

const mapOptions = {
  disableDefaultUI: false,
  zoomControl: true,
  mapTypeControl: false,
  streetViewControl: false,
  fullscreenControl: true,
  styles: [
    {
      featureType: "landscape",
      elementType: "geometry.fill",
      stylers: [{ color: "#e0e0e0" }],
    },
    {
      featureType: "poi.attraction",
      stylers: [{ visibility: "off" }],
    },
    {
      featureType: "poi.business",
      stylers: [{ visibility: "off" }],
    },
    {
      featureType: "poi.sports_complex",
      stylers: [{ visibility: "off" }],
    },
    {
      featureType: "road",
      elementType: "geometry.fill",
      stylers: [{ color: "#ffffff" }],
    },
    {
      featureType: "road",
      elementType: "geometry.stroke",
      stylers: [{ color: "#808080" }],
    },
    {
      featureType: "road",
      elementType: "labels.text",
      stylers: [{ visibility: "on" }],
    },
    {
      featureType: "road.highway",
      elementType: "geometry.fill",
      stylers: [{ color: "#ff9800" }],
    },
    {
      featureType: "road.highway",
      elementType: "geometry.stroke",
      stylers: [{ color: "#e65100" }],
    },
    {
      featureType: "transit",
      stylers: [{ visibility: "off" }],
    },
  ],
};

function LiveMap() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const focusTechId = searchParams.get("tech");
  const mapRef = useRef(null);
  const focusedTechRef = useRef(null);
  const panelRef = useRef(null);
  const contextMenuRef = useRef(null);
  /** Ids in the most recent successful REST snapshot (drives ghost pruning). */
  const apiIdsRef = useRef(new Set());
  const sawRestRef = useRef(false);
  const { socket, connected: socketConnected } = useAdminSocket() || {};
  const pageVisible = usePageVisible();
  const [socketDownSince, setSocketDownSince] = useState(null);

  // ==================== STATE ====================
  // Read once: a new centre object would pull the map back on every draw.
  const [mapCenter] = useState(marketMapCenter);
  const [technicians, setTechnicians] = useState([]);
  const [selectedTechId, setSelectedTechId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState(null); // null | "technician" | "vehicle"
  const [selectedTechFilter, setSelectedTechFilter] = useState(null);
  const [selectedVehicleFilter, setSelectedVehicleFilter] = useState(null);
  const [contextMenuTechId, setContextMenuTechId] = useState(null);
  const [mapReady, setMapReady] = useState(false);
  // Re-render every 10s so "last seen" ages in the UI.
  const [lastSeenTick, setLastSeenTick] = useState(0);

  useEffect(() => {
    if (socketConnected) {
      setSocketDownSince(null);
    } else if (socketDownSince === null) {
      setSocketDownSince(Date.now());
    }
  }, [socketConnected, socketDownSince]);

  const restPollFallback =
    !socketConnected &&
    socketDownSince != null &&
    Date.now() - socketDownSince >= SOCKET_DOWN_POLL_MS;

  // The socket is the real-time feed; REST keeps it honest. It is re-read on
  // every mount, every REST_RESYNC_MS while the socket is up, and every
  // REST_POLL_MS once the socket has been down 10s+. It used to be read once,
  // on mount, so anything the socket missed stayed wrong until a page reload.
  const {
    data: liveMapData,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useGetLiveMapTechniciansQuery(undefined, {
    pollingInterval: !pageVisible ? 0 : restPollFallback ? REST_POLL_MS : REST_RESYNC_MS,
    refetchOnMountOrArgChange: true,
  });

  const refetchRef = useRef(refetch);
  useEffect(() => {
    refetchRef.current = refetch;
  }, [refetch]);

  /** Re-read REST now (reconnect, tab shown again, event for an unknown technician). */
  const lastResyncAtRef = useRef(0);
  const requestResync = useCallback(() => {
    const now = Date.now();
    if (now - lastResyncAtRef.current < RESYNC_MIN_GAP_MS) return;
    lastResyncAtRef.current = now;
    refetchRef.current?.();
  }, []);

  /** id -> ms when we were told a technician went Offline (see mergeLiveMapSnapshot). */
  const recentlyOfflineRef = useRef(new Map());
  /** Ids currently in state, readable from socket handlers without a re-subscribe. */
  const knownIdsRef = useRef(new Set());

  // ==================== GOOGLE MAPS LOADER ====================
  const mapsKeyMissing = !GOOGLE_MAPS_API_KEY.trim();
  const { isLoaded: mapsLoaded } = useJsApiLoader(googleMapsLoaderOptions);

  // ==================== INITIALIZE FROM API ====================
  useEffect(() => {
    if (!liveMapData?.technicians) return;
    setTechnicians((prev) => {
      const { technicians: next, apiIds } = mergeLiveMapSnapshot(
        liveMapData.technicians,
        prev,
        recentlyOfflineRef.current
      );
      apiIdsRef.current = apiIds;
      sawRestRef.current = true;
      return next;
    });
  }, [liveMapData]);

  useEffect(() => {
    knownIdsRef.current = new Set(technicians.map((t) => String(t._id)));
  }, [technicians]);

  useEffect(() => {
    const id = setInterval(() => {
      setLastSeenTick((n) => n + 1);
      // Prune expired socket-only entries here as well. The REST merge effect
      // is skipped entirely whenever RTK Query hands back the same `data`
      // reference — an idle fleet, or a REST outage — and it used to be the
      // only place pruning ran, so a ghost could outlive its window forever.
      if (!sawRestRef.current) return;
      // A hidden tab does not apply socket patches (they wait for the next
      // frame), so presence stamps stop advancing while this timer keeps
      // firing. Pruning then would drop technicians who are in fact live.
      if (document.visibilityState !== "visible") return;
      setTechnicians((prev) => {
        const next = prev.filter(
          (t) =>
            apiIdsRef.current.has(String(t._id)) ||
            isSocketOnlyPreserved(t, apiIdsRef.current)
        );
        return next.length === prev.length ? prev : next;
      });
    }, 10000);
    return () => clearInterval(id);
  }, []);

  const pendingLocationPatchesRef = useRef(new Map());
  const locationFlushRafRef = useRef(0);

  const flushLocationPatches = useCallback(() => {
    locationFlushRafRef.current = 0;
    const pending = pendingLocationPatchesRef.current;
    if (pending.size === 0) return;
    pendingLocationPatchesRef.current = new Map();
    // A location for a technician we do not have means our list is behind
    // (they came Online while an event was missed). The patch alone carries no
    // name or status, so it cannot add them — but it must not be dropped in
    // silence either, which is how a live technician stayed off the map until
    // a reload. Ask REST for the full row.
    for (const id of pending.keys()) {
      if (!knownIdsRef.current.has(id)) {
        requestResync();
        break;
      }
    }
    setTechnicians((prev) => {
      const indexById = new Map(prev.map((t, i) => [String(t._id), i]));
      let next = prev;
      for (const [id, patch] of pending) {
        const idx = indexById.get(id);
        if (idx === undefined) continue;
        if (next === prev) next = [...prev];
        next[idx] = { ...next[idx], ...patch };
      }
      return next;
    });
  }, [requestResync]);

  // Coming back to the tab: apply what queued up while hidden and re-read REST,
  // since polling was paused the whole time.
  const wasVisibleRef = useRef(pageVisible);
  useEffect(() => {
    if (pageVisible && !wasVisibleRef.current) {
      flushLocationPatches();
      requestResync();
    }
    wasVisibleRef.current = pageVisible;
  }, [pageVisible, flushLocationPatches, requestResync]);

  const queueLocationPatch = useCallback(
    (data) => {
      if (!data?.technician_id) return;
      pendingLocationPatchesRef.current.set(
        String(data.technician_id),
        buildLocationPatch(data)
      );
      if (!locationFlushRafRef.current) {
        locationFlushRafRef.current = requestAnimationFrame(flushLocationPatches);
      }
    },
    [flushLocationPatches]
  );

  const handleSelectTech = useCallback((id) => {
    setSelectedTechId(id);
  }, []);

  useEffect(() => {
    if (!focusTechId) return;
    const id = String(focusTechId);
    setSelectedTechId(id);
    setSelectedTechFilter(id);
  }, [focusTechId]);

  // ==================== SHARED SOCKET (AdminLayout) ====================
  useEffect(() => {
    if (!socket) return undefined;

    // The location feed goes only to connections that asked for it, and the
    // server forgets that on every reconnect: a reconnected socket is a new
    // connection in no room. Joining once per mount left the map connected but
    // deaf after any deploy, network blip or laptop sleep — header "Connected",
    // every technician ageing to "disconnected" — until the page was reloaded.
    // Join on every connect, and re-read REST for whatever was missed meanwhile.
    const onConnect = () => {
      socket.emit("joinLiveMap");
      requestResync();
    };
    socket.on("connect", onConnect);
    // Covers the socket that is already up; if it is still connecting, the
    // client buffers this and onConnect repeats it (joining twice is harmless).
    socket.emit("joinLiveMap");

    const onLocationBatch = (payload) => {
      const updates = payload?.updates;
      if (!Array.isArray(updates)) return;
      for (const data of updates) {
        queueLocationPatch(data);
      }
    };

    const onLocationUpdate = (data) => {
      queueLocationPatch(data);
    };

    const onLocationStale = (data) => {
      if (!data) return;
      const id = String(data.technician_id);
      const lastLocationAt = data.lastLocationAt || null;
      setTechnicians((prev) => {
        // Same rule as location updates: never invent a technician from an
        // event carrying no profile. This one used to fabricate a locationless
        // row hardcoded to "On Job" that no marker ever drew, but the side
        // panel listed and the stale badge counted.
        if (!prev.some((t) => String(t._id) === id)) return prev;
        return prev.map((t) =>
          String(t._id) === id
            ? {
                ...t,
                locationStale: true,
                presenceStale: true,
                lastLocationAt: lastLocationAt || t.lastLocationAt,
              }
            : t
        );
      });
    };

    const onTechnicianOnline = (data) => {
      const id = String(data.technician_id);
      const status = data.currentStatus || "Online";
      // Ignore Offline presence events here — handled by technicianOffline
      if (!["Online", "On Job"].includes(status)) return;
      // Arrival time, like location patches. This used the payload's GPS time,
      // which for a technician starting a shift is hours old — they were added
      // already past the socket-only grace window and pruned seconds later.
      const presenceAt = new Date().toISOString();
      recentlyOfflineRef.current.delete(id);
      setTechnicians((prev) => {
        const exists = prev.find((t) => String(t._id) === id);
        if (exists) {
          return prev.map((t) =>
            String(t._id) === id
              ? {
                  ...t,
                  ...data,
                  _id: id,
                  currentStatus: status,
                  lastLocationAt: data.lastLocationAt || t.lastLocationAt,
                  locationStale: data.locationStale ?? t.locationStale,
                  _socketPresenceAt: presenceAt,
                }
              : t
          );
        }
        return [
          ...prev,
          {
            ...data,
            _id: id,
            currentStatus: status,
            lastLocationAt: data.lastLocationAt || null,
            locationStale: data.locationStale === true,
            _socketPresenceAt: presenceAt,
          },
        ];
      });
    };

    const onTechnicianOffline = (data) => {
      const id = String(data.technician_id);
      // Remember it, so a REST snapshot already on its way cannot put them back.
      recentlyOfflineRef.current.set(id, Date.now());
      setTechnicians((prev) => prev.filter((t) => String(t._id) !== id));
      setSelectedTechId((prev) => (prev === id ? null : prev));
    };

    socket.on("technicianLocationBatch", onLocationBatch);
    socket.on("technicianLocationUpdate", onLocationUpdate);
    socket.on("technicianLocationStale", onLocationStale);
    socket.on("technicianOnline", onTechnicianOnline);
    socket.on("technicianOffline", onTechnicianOffline);

    return () => {
      socket.off("connect", onConnect);
      // Stop receiving the fleet feed on every other admin page.
      socket.emit("leaveLiveMap");
      socket.off("technicianLocationBatch", onLocationBatch);
      socket.off("technicianLocationUpdate", onLocationUpdate);
      socket.off("technicianLocationStale", onLocationStale);
      socket.off("technicianOnline", onTechnicianOnline);
      socket.off("technicianOffline", onTechnicianOffline);
      if (locationFlushRafRef.current) {
        cancelAnimationFrame(locationFlushRafRef.current);
        locationFlushRafRef.current = 0;
      }
    };
  }, [socket, queueLocationPatch, requestResync]);

  // ==================== CLOSE PANEL ON OUTSIDE CLICK ====================
  useEffect(() => {
    const handleClick = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        // Check if click was on one of the filter tab buttons
        const isTabClick = e.target.closest(".live-map-filter-tab");
        if (!isTabClick) setActiveTab(null);
      }
      // Close context menu on outside click
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target)) {
        setContextMenuTechId(null);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // ==================== DERIVED DATA ====================
  // Live Map shows Online / On Job only — never Offline.
  const visibleTechnicians = useMemo(
    () => technicians.filter((t) => ["Online", "On Job"].includes(t.currentStatus)),
    [technicians]
  );

  const vehiclesList = useMemo(() => {
    const vehicles = [];
    const seen = new Set();
    visibleTechnicians.forEach((t) => {
      if (t.vehicle && t.vehicle._id && !seen.has(t.vehicle._id)) {
        seen.add(t.vehicle._id);
        vehicles.push({
          ...t.vehicle,
          technicianId: t._id,
          technicianName: `${t.firstName} ${t.lastName}`,
        });
      }
    });
    return vehicles;
  }, [visibleTechnicians]);

  // Search applies to the panels too. It used to filter only the markers, so
  // typing emptied the map while the side list showed the whole fleet.
  const searchedTechnicians = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visibleTechnicians;
    return visibleTechnicians.filter(
      (t) =>
        `${t.firstName || ""} ${t.lastName || ""}`.toLowerCase().includes(q) ||
        (t.phone && String(t.phone).toLowerCase().includes(q))
    );
  }, [visibleTechnicians, searchQuery]);

  const filteredTechnicians = useMemo(() => {
    let result = searchedTechnicians;
    if (selectedTechFilter) result = result.filter((t) => t._id === selectedTechFilter);
    if (selectedVehicleFilter)
      result = result.filter((t) => t.vehicle && t.vehicle._id === selectedVehicleFilter);
    return result;
  }, [searchedTechnicians, selectedTechFilter, selectedVehicleFilter]);

  // lastSeenTick is a real dependency: countVisibleStaleTechnicians reads the
  // clock internally, so without it the badge froze at whatever it was when
  // `technicians` last changed while the markers kept fading independently.
  const staleCount = useMemo(
    () => countVisibleStaleTechnicians(technicians),
    [technicians, lastSeenTick]
  );

  // A filter pinned to a technician who has since gone Offline (or a vehicle
  // whose technician has) left the map blank with no affordance explaining why
  // and no way to un-toggle it.
  // Only once the list has really loaded: opened from a job's link
  // (/live-map?tech=…) the filter was dropped before the first answer came,
  // and every other technician showed too (dispatcher QA, 28 Nov).
  useEffect(() => {
    if (!liveMapData || isLoading || isFetching) return;
    if (
      selectedTechFilter &&
      !visibleTechnicians.some((t) => t._id === selectedTechFilter)
    ) {
      setSelectedTechFilter(null);
    }
  }, [visibleTechnicians, selectedTechFilter, liveMapData, isLoading, isFetching]);

  useEffect(() => {
    if (
      selectedVehicleFilter &&
      !vehiclesList.some((v) => v._id === selectedVehicleFilter)
    ) {
      setSelectedVehicleFilter(null);
    }
  }, [vehiclesList, selectedVehicleFilter]);

  // Derive the popup's technician from live state — holding the object captured
  // at click time froze its position and its "last seen" timestamp.
  // Derived from the FILTERED list: an InfoWindow used to stay open — or
  // spontaneously reopen — over a technician no marker was drawing.
  const selectedTech = useMemo(
    () =>
      selectedTechId
        ? filteredTechnicians.find((t) => String(t._id) === selectedTechId) ?? null
        : null,
    [filteredTechnicians, selectedTechId]
  );

  // ==================== MAP HELPERS ====================
  const onMapLoad = useCallback((map) => {
    mapRef.current = map;
    setMapReady(true);
  }, []);

  const centerOnTechnician = useCallback((tech) => {
    // Without the guard, clicking a technician who has never reported a fix
    // panned the map to 0,0 in the Gulf of Guinea at zoom 15.
    if (!mapRef.current || !hasUsableLocation(tech)) return;
    mapRef.current.panTo({
      lat: tech.location.latitude,
      lng: tech.location.longitude,
    });
    mapRef.current.setZoom(15);
  }, []);

  useEffect(() => {
    if (!focusTechId || !mapReady) return;
    if (focusedTechRef.current === String(focusTechId)) return;
    const tech = technicians.find((t) => String(t._id) === String(focusTechId));
    if (!tech || !hasUsableLocation(tech)) return;
    centerOnTechnician(tech);
    focusedTechRef.current = String(focusTechId);
  }, [focusTechId, technicians, centerOnTechnician, mapReady]);

  const getInitials = (f, l) => `${(f || "")[0] || ""}${(l || "")[0] || ""}`.toUpperCase();

  const getStatusClass = (status) => (status === "On Job" ? "on-job" : "online");

  const showInitialLoading = (isLoading || isFetching) && technicians.length === 0 && !isError;

  // ==================== TAB TOGGLE ====================
  const toggleTab = (tab) => {
    if (activeTab === tab) {
      setActiveTab(null);
    } else {
      setActiveTab(tab);
    }
  };

  // ==================== RENDER ====================
  if (mapsKeyMissing) {
    return (
      <div className="live-map-page">
        <div className="live-map-loading">
          Google Maps API key is missing. Set{" "}
          <code>VITE_GOOGLE_MAPS_API_KEY</code> in{" "}
          <code>clicks-interface/.env</code> (or{" "}
          <code>.env.staging</code>) and restart the Vite dev server.
        </div>
      </div>
    );
  }

  if (!mapsLoaded) {
    return (
      <div className="live-map-page">
        <div className="live-map-loading">Loading Google Maps...</div>
      </div>
    );
  }

  return (
    <div className="live-map-page">
      {/* ===== HEADER ===== */}
      <div className="live-map-header">
        <h1 className="live-map-title">Live Map</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span
            className={`live-map-socket-badge ${socketConnected ? "connected" : "disconnected"}`}
            title={
              socketConnected
                ? "Socket connected — receiving real-time events (check last-seen for GPS freshness)"
                : "Connecting to real-time updates…"
            }
          >
            <span className="live-map-socket-dot" />
            {socketConnected ? "Connected" : "Connecting…"}
          </span>
          {staleCount > 0 && (
            <span className="live-map-stale-count" title="Technicians whose app is not checking in">
              {staleCount} disconnected
            </span>
          )}
          <div className="live-map-breadcrumb">
            <Link to="/dashboard">Dashboard</Link>
            <span className="live-map-breadcrumb-sep">&gt;</span>
            <span className="live-map-breadcrumb-current">Live Map</span>
          </div>
        </div>
      </div>

      {!socketConnected && restPollFallback && (
        <div className="live-map-error-banner">
          <span>
            Real-time updates unavailable. Positions refresh every{" "}
            {Math.round(REST_POLL_MS / 1000)}s until the socket reconnects.
          </span>
        </div>
      )}

      {isError && (
        <div className="live-map-error-banner">
          <span>Could not load technicians. Real-time updates may still work.</span>
          <button type="button" className="live-map-error-retry" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      )}

      {/* ===== FILTER BAR ===== */}
      <div className="live-map-filterbar">
        <div className="live-map-filter-tabs">
          <div
            className={`live-map-filter-tab${activeTab === "technician" ? " active" : ""}`}
            role="button"
            tabIndex={0}
            aria-pressed={activeTab === "technician"}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              toggleTab("technician");
              setSelectedVehicleFilter(null);
            }}
            onClick={() => {
              toggleTab("technician");
              setSelectedVehicleFilter(null);
            }}
          >
            <img src="/icons/technician.svg" alt="" className="live-map-filter-tab-icon" />
            Technician
          </div>
          <div
            className={`live-map-filter-tab${activeTab === "vehicle" ? " active" : ""}`}
            role="button"
            tabIndex={0}
            aria-pressed={activeTab === "vehicle"}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              toggleTab("vehicle");
              setSelectedTechFilter(null);
            }}
            onClick={() => {
              toggleTab("vehicle");
              setSelectedTechFilter(null);
            }}
          >
            <img src="/icons/vehicle.svg" alt="" className="live-map-filter-tab-icon" />
            Vehicle
          </div>
        </div>

        <div className="live-map-search">
          <img src="/icons/Search.svg" alt="" className="live-map-search-icon" />
          <input
            type="text"
            placeholder="Search..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* ===== MAP + OVERLAID PANEL ===== */}
      <div className="live-map-container">
        {showInitialLoading && (
          <div className="live-map-loading-overlay">Loading technicians…</div>
        )}
        <GoogleMap
          mapContainerStyle={mapContainerStyle}
          center={mapCenter}
          zoom={MAP_ZOOM}
          options={mapOptions}
          onLoad={onMapLoad}
          onClick={() => setSelectedTechId(null)}
        >
          {/* TODO(fleet-scale): wrap markers in MarkerClustererF when concurrent fleet
              routinely exceeds ~50 (see @react-google-maps/api MarkerClustererF). */}
          {filteredTechnicians.map((tech) => {
            if (!hasUsableLocation(tech)) return null;
            return (
              <TechMapMarker
                key={tech._id}
                tech={tech}
                onSelect={handleSelectTech}
              />
            );
          })}

          {/* ===== MINIMAL TOOLTIP POPUP (Figma) ===== */}
          {selectedTech && hasUsableLocation(selectedTech) && (
            <InfoWindow
              position={{ lat: selectedTech.location.latitude, lng: selectedTech.location.longitude }}
              onCloseClick={() => setSelectedTechId(null)}
              options={{ pixelOffset: new window.google.maps.Size(0, -26), maxWidth: 260 }}
            >
              <div className="tech-popup">
                <p className="tech-popup-name">
                  {selectedTech.firstName} {selectedTech.lastName}
                </p>
                <p className={`tech-popup-status ${selectedTech.currentStatus === "On Job" ? "on-job" : "online"}`}>
                  {selectedTech.currentStatus}
                  {isTechPresenceStale(selectedTech) ? (
                    <span className="tech-popup-stale"> · Disconnected</span>
                  ) : isTechGpsStale(selectedTech) ? (
                    <span className="tech-popup-parked"> · Connected</span>
                  ) : (
                    <span className="tech-popup-fresh"> · Live</span>
                  )}
                </p>
                <p className="tech-popup-lastseen">
                  {formatPresenceLabel(selectedTech)}
                </p>
                <p className="tech-popup-vehicle">
                  {selectedTech.vehicle
                    ? `${selectedTech.vehicle.make} ${selectedTech.vehicle.model} - ${selectedTech.vehicle.plateNumber}`
                    : "No vehicle assigned"}
                </p>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>

        {/* ===== DROPDOWN PANELS (overlaid on map) ===== */}
        {activeTab === "technician" && (
          <div className="live-map-dropdown-panel tech-panel" ref={panelRef}>
            <div className="live-map-dropdown-panel-header">Name</div>
            <div className="live-map-dropdown-panel-list">
              {searchedTechnicians.length === 0 && (
                <div style={{ padding: 24, textAlign: "center", color: "#667085", fontSize: 13 }}>
                  {visibleTechnicians.length === 0
                    ? "No technicians online"
                    : "No technicians match your search"}
                </div>
              )}
              {searchedTechnicians.map((t) => (
                <div
                  key={t._id}
                  className={`lm-tech-item${selectedTechFilter === t._id ? " selected" : ""}`}
                  onClick={() => {
                    setSelectedTechFilter(selectedTechFilter === t._id ? null : t._id);
                    centerOnTechnician(t);
                  }}
                >
                  <div className="lm-tech-avatar-wrap">
                    <TechnicianAvatar
                      technician={t}
                      alt=""
                      className="lm-tech-avatar"
                      fallback={<div className="lm-tech-avatar-initials">{getInitials(t.firstName, t.lastName)}</div>}
                    />
                    <span className={`lm-tech-status-dot ${getStatusClass(t.currentStatus)}`} />
                  </div>
                  <div className="lm-tech-info">
                    <div className="lm-tech-name">
                      {t.firstName} {t.lastName}
                      {isTechPresenceStale(t) ? (
                        <span className="lm-tech-stale-label"> · disconnected</span>
                      ) : isTechGpsStale(t) ? (
                        <span className="lm-tech-parked-label"> · GPS {formatLastSeen(t)}</span>
                      ) : null}
                    </div>
                    <div className="lm-tech-phone">
                      {t.phone}
                      {!isTechPresenceStale(t) && !isTechGpsStale(t) ? (
                        <span className="lm-tech-fresh-label"> · {formatLastSeen(t)}</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="lm-tech-menu-wrap" ref={contextMenuTechId === t._id ? contextMenuRef : null}>
                    <button
                      className="lm-tech-menu-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setContextMenuTechId(contextMenuTechId === t._id ? null : t._id);
                      }}
                    >
                      <img src="/icons/Menu-2-alt.svg" alt="menu" />
                    </button>
                    {contextMenuTechId === t._id && (
                      <div className="lm-tech-context-menu">
                        <div
                          className="lm-tech-context-menu-item"
                          onClick={(e) => {
                            e.stopPropagation();
                            setContextMenuTechId(null);
                            navigate(`/technicians/${t._id}`);
                          }}
                        >
                          View Technician Profile
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "vehicle" && (
          <div className="live-map-dropdown-panel vehicle-panel" ref={panelRef}>
            <div className="live-map-dropdown-panel-header">Vehicle details</div>
            <div className="live-map-dropdown-panel-list">
              {vehiclesList.length === 0 && (
                <div style={{ padding: 24, textAlign: "center", color: "#667085", fontSize: 13 }}>
                  No vehicles assigned
                </div>
              )}
              {vehiclesList.map((v) => (
                <div
                  key={v._id}
                  className={`lm-vehicle-item${selectedVehicleFilter === v._id ? " selected" : ""}`}
                  onClick={() => {
                    setSelectedVehicleFilter(selectedVehicleFilter === v._id ? null : v._id);
                    // Find and center on the technician with this vehicle
                    const tech = technicians.find((t) => t.vehicle && t.vehicle._id === v._id);
                    if (tech) centerOnTechnician(tech);
                  }}
                >
                  <div className="lm-vehicle-title">
                    {v.make} {v.model}<span>{v.plateNumber}</span>
                  </div>
                  <div className="lm-vehicle-tech">{v.technicianName}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===== EMPTY STATE (removed — map speaks for itself) ===== */}
      </div>
    </div>
  );
}

export default LiveMap;
