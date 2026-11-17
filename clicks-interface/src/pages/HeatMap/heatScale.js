/**
 * The heat map's colours and scale: what colour a level of activity gets,
 * how far a group of jobs spreads on screen at each zoom, and what counts as
 * "the busiest" in the loaded data. No imports, so it runs under node:test.
 */

/**
 * The heat colours, from a few jobs to the most: [position 0..1, r, g, b, opacity].
 * The low end is see-through so the map stays readable under light activity.
 * The layer and the legend both read this list, so they cannot disagree.
 */
export const HEAT_RAMP = [
  [0.0, 60, 90, 220, 0.0],
  [0.08, 60, 100, 230, 0.27],
  [0.25, 40, 160, 250, 0.55],
  [0.45, 50, 205, 160, 0.67],
  [0.64, 248, 222, 62, 0.78],
  [0.82, 250, 140, 40, 0.87],
  [1.0, 222, 38, 38, 0.93],
];

/** The ramp as a CSS gradient, for the legend bar. */
export function heatLegendGradient(ramp = HEAT_RAMP) {
  const stops = ramp
    .filter(([t]) => t > 0)
    .map(([t, r, g, b]) => `rgb(${r}, ${g}, ${b}) ${Math.round(t * 100)}%`);
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

/** The ramp as 256 RGBA pixels, colour already multiplied by opacity. */
export function heatRampPixels(ramp = HEAT_RAMP) {
  const out = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let a = ramp[0];
    let b = ramp[ramp.length - 1];
    for (let s = 0; s < ramp.length - 1; s++) {
      if (t >= ramp[s][0] && t <= ramp[s + 1][0]) {
        a = ramp[s];
        b = ramp[s + 1];
        break;
      }
    }
    const f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
    const alpha = a[4] + (b[4] - a[4]) * f;
    for (let c = 0; c < 3; c++) {
      out[i * 4 + c] = Math.round((a[c + 1] + (b[c + 1] - a[c + 1]) * f) * alpha);
    }
    out[i * 4 + 3] = Math.round(alpha * 255);
  }
  return out;
}

const TILE = 256;

/** Web-Mercator pixel position of a point at a zoom level. */
export function worldPixel(lat, lng, zoom) {
  const scale = TILE * 2 ** zoom;
  const clamped = Math.max(-85.05, Math.min(85.05, lat));
  const y = (1 - Math.asinh(Math.tan((clamped * Math.PI) / 180)) / Math.PI) / 2;
  return { x: ((lng + 180) / 360) * scale, y: y * scale };
}

export const HEAT_RADIUS_MIN_PX = 30;
export const HEAT_RADIUS_MAX_PX = 110;

/**
 * How far one group of jobs spreads on screen, in pixels.
 *
 * The server groups jobs into squares of `gridDeg` degrees, coarser when
 * zoomed out. The spread must reach past a square's neighbours or the heat
 * breaks into separate dots, so it grows with the square's size on screen:
 * that is what keeps the layer continuous while zooming in on data that was
 * loaded for a wider view.
 */
export function heatKernelRadiusPx(gridDeg, zoom) {
  const cellPx = (Number(gridDeg) || 0.004) * ((TILE * 2 ** zoom) / 360);
  return Math.max(HEAT_RADIUS_MIN_PX, Math.min(HEAT_RADIUS_MAX_PX, cellPx * 2.6));
}

/** Same bell shape the layer draws: 1 at the centre, about 0.01 at the edge. */
export const HEAT_FALLOFF = 4.5;

/**
 * The strongest heat anywhere in the loaded points, for the given zoom and
 * spread. Dividing by it puts the busiest spot at the top of the scale at
 * every zoom level, whatever the number of jobs.
 *
 * It samples the same bell-shaped spread the layer draws, on a grid a third
 * of the radius wide, over all loaded points (not only those on screen), so
 * the colours stay put while the map is dragged. Sampling on a grid can read
 * up to about a tenth low; the layer clamps at the top colour, so the only
 * effect is a slightly wider red core.
 */
export function estimateHeatPeak(points, zoom, radiusPx) {
  if (!points?.length) return 1;
  const cell = radiusPx / 3;
  const k = HEAT_FALLOFF / (radiusPx * radiusPx);
  const r2 = radiusPx * radiusPx;
  const grid = new Map();
  let peak = 0;
  for (const p of points) {
    const w = Math.max(Number(p.weight) || 1, 0);
    const { x, y } = worldPixel(p.lat, p.lng, zoom);
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const gx = cx + dx;
        const gy = cy + dy;
        const ddx = (gx + 0.5) * cell - x;
        const ddy = (gy + 0.5) * cell - y;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 > r2) continue;
        const key = gx * 8388608 + gy;
        const v = (grid.get(key) || 0) + w * Math.exp(-k * d2);
        grid.set(key, v);
        if (v > peak) peak = v;
      }
    }
  }
  return peak > 0 ? peak : 1;
}

/** Jobs behind the heat that is loaded (the view plus a small margin). */
export function jobsInView(points) {
  let n = 0;
  for (const p of points || []) n += Math.max(Number(p.weight) || 1, 0);
  return Math.round(n);
}

/** Single job dots are noise from far away: they show from street level in. */
export const DOTS_MIN_ZOOM = 15;

/** What to call a busy area: its name when the server found one. */
export function hotspotLabel(spot, index) {
  const name = String(spot?.name || "").trim();
  return name || `Area ${index + 1}`;
}
