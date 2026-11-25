/**
 * Small geometry for operating zones: is a pin inside a drawn shape?
 *
 * Shapes are GeoJSON Polygon or MultiPolygon, coordinates as [lng, lat], the
 * way a map drawing tool saves them. Zones are city-sized, so flat geometry
 * on the lng/lat numbers is accurate enough; nothing here crosses the
 * antimeridian or a pole.
 */

function isPosition(p) {
  return Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

/** The polygons of a shape, each a list of rings (outer first, then holes). */
function polygonsOf(shape) {
  if (!shape || typeof shape !== "object") return [];
  if (shape.type === "Feature") return polygonsOf(shape.geometry);
  if (shape.type === "Polygon") return [shape.coordinates];
  if (shape.type === "MultiPolygon") return shape.coordinates;
  return [];
}

/**
 * Why a shape cannot be used, or null when it can. A ring needs four or more
 * positions, closed (first equals last), every one a real coordinate.
 */
function shapeProblem(shape) {
  const polygons = polygonsOf(shape);
  if (!polygons.length) return "A zone must be a GeoJSON Polygon or MultiPolygon";
  for (const rings of polygons) {
    if (!Array.isArray(rings) || !rings.length) return "A polygon needs at least one ring";
    for (const ring of rings) {
      if (!Array.isArray(ring) || ring.length < 4) return "A ring needs at least four points";
      if (!ring.every(isPosition)) return "Every point must be [longitude, latitude]";
      for (const [lng, lat] of ring) {
        if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
          return "Longitude is -180..180 and latitude -90..90";
        }
      }
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) return "A ring must end where it starts";
    }
  }
  return null;
}

/** Ray casting: is the point inside this one ring? Points on an edge count as inside. */
function inRing(ring, lng, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    // On the segment itself.
    const cross = (lat - yi) * (xj - xi) - (lng - xi) * (yj - yi);
    if (
      Math.abs(cross) < 1e-12 &&
      lng >= Math.min(xi, xj) - 1e-12 &&
      lng <= Math.max(xi, xj) + 1e-12 &&
      lat >= Math.min(yi, yj) - 1e-12 &&
      lat <= Math.max(yi, yj) + 1e-12
    ) {
      return true;
    }
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Is the pin inside the shape (inside an outer ring and in none of its holes)? */
function shapeContains(shape, lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  for (const rings of polygonsOf(shape)) {
    if (!rings.length || !inRing(rings[0], longitude, latitude)) continue;
    const inHole = rings.slice(1).some((hole) => inRing(hole, longitude, latitude));
    if (!inHole) return true;
  }
  return false;
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    sum += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(sum) / 2;
}

/** The shape's size in square degrees: only for telling a smaller zone from a larger one. */
function shapeArea(shape) {
  let total = 0;
  for (const rings of polygonsOf(shape)) {
    if (!rings.length) continue;
    total += ringArea(rings[0]);
    for (const hole of rings.slice(1)) total -= ringArea(hole);
  }
  return Math.max(0, total);
}

/** The rectangle around the shape: { minLat, maxLat, minLng, maxLng }, or null. */
function shapeBounds(shape) {
  let bounds = null;
  for (const rings of polygonsOf(shape)) {
    for (const [lng, lat] of rings[0] || []) {
      if (!bounds) bounds = { minLat: lat, maxLat: lat, minLng: lng, maxLng: lng };
      bounds.minLat = Math.min(bounds.minLat, lat);
      bounds.maxLat = Math.max(bounds.maxLat, lat);
      bounds.minLng = Math.min(bounds.minLng, lng);
      bounds.maxLng = Math.max(bounds.maxLng, lng);
    }
  }
  return bounds;
}

/** A rectangle as a GeoJSON Polygon. */
function rectangleShape({ minLat, maxLat, minLng, maxLng }) {
  return {
    type: "Polygon",
    coordinates: [
      [
        [minLng, minLat],
        [maxLng, minLat],
        [maxLng, maxLat],
        [minLng, maxLat],
        [minLng, minLat],
      ],
    ],
  };
}

module.exports = {
  shapeProblem,
  shapeContains,
  shapeArea,
  shapeBounds,
  rectangleShape,
};
