const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const GOOGLE_MAPS_BASE = "https://maps.googleapis.com/maps/api";
const GOOGLE_MAPS_TIMEOUT_MS = 5000;

function getMapsKey() {
  return (process.env.GOOGLE_MAPS_API_KEY || "").trim();
}

async function proxyGoogleMaps(path, query) {
  const key = getMapsKey();
  if (!key) {
    const err = new Error("Maps API not configured on server");
    err.status = 503;
    throw err;
  }

  const params = new URLSearchParams({ ...query, key });
  const url = `${GOOGLE_MAPS_BASE}${path}?${params.toString()}`;
  try {
    // Without a limit a Google call that hung held the request (and the
    // technician's map) open until the client gave up. The limit covers the
    // body as well as the headers.
    const res = await fetch(url, { signal: AbortSignal.timeout(GOOGLE_MAPS_TIMEOUT_MS) });
    if (!res.ok) {
      const err = new Error(`Google Maps API returned ${res.status}`);
      err.status = 502;
      throw err;
    }
    return await res.json();
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      const timeout = new Error("Google Maps did not answer in time");
      timeout.status = 504;
      throw timeout;
    }
    throw err;
  }
}

exports.getDirections = async (req, res) => {
  try {
    const { origin, destination, mode = "driving" } = req.query;
    if (!origin || !destination) {
      return res.status(400).json({ error: "origin and destination are required" });
    }
    const data = await proxyGoogleMaps("/directions/json", {
      origin: String(origin),
      destination: String(destination),
      mode: String(mode),
    });
    res.json(data);
  } catch (err) {
    if ((err.status || 500) >= 500) captureHandledError(err, req);
    res.status(err.status || 500).json({
      error: err.message || "Directions request failed",
    });
  }
};

exports.geocode = async (req, res) => {
  try {
    const { address, latlng } = req.query;
    if (!address && !latlng) {
      return res.status(400).json({ error: "address or latlng is required" });
    }
    // Results lean to the caller's market: a technician's is on their token
    // (Egypt's look up Egyptian places, 18 Dec 2026), else Qatar.
    const region = req.query.region || String(req.country?.code || "QA").toLowerCase();
    const query = { region: String(region) };
    if (latlng) query.latlng = String(latlng);
    else query.address = String(address);
    const data = await proxyGoogleMaps("/geocode/json", query);
    res.json(data);
  } catch (err) {
    if ((err.status || 500) >= 500) captureHandledError(err, req);
    res.status(err.status || 500).json({
      error: err.message || "Geocode request failed",
    });
  }
};
