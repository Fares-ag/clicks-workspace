/**
 * The land under the wall's galaxy, so the stars read as a map of the country.
 *
 * The coast is Natural Earth's 1:10m country outline (public domain), thinned
 * to about 300 m. It is drawn as a faint body of land with a soft glowing
 * shore, and the main towns are named. Big towns show from the whole country;
 * the nearer ones show once the view comes close to the city.
 *
 * The wall does not clear its canvas each frame (it fades it, for the trails),
 * so the land's glow is given as the strength it settles at, worked back to the
 * per-frame amount; the names are painted near full strength each frame to stay sharp.
 */

// [lng, lat] rings, outer coast only.
const COAST = {
  QA: [[[50.8091,24.7467],[50.8271,24.7483],[50.8523,24.7703],[50.8595,24.7956],[50.8523,24.8902],[50.7983,24.9881],[50.7983,25.0033],[50.8091,25.032],[50.8091,25.0692],[50.7767,25.0911],[50.7587,25.1857],[50.7659,25.2043],[50.7587,25.2482],[50.7659,25.3444],[50.7515,25.4204],[50.7623,25.4626],[50.7623,25.4829],[50.7515,25.4947],[50.7767,25.5268],[50.7983,25.5302],[50.8091,25.5166],[50.8127,25.4981],[50.8199,25.4913],[50.8199,25.4711],[50.8487,25.4677],[50.8271,25.5251],[50.8271,25.5538],[50.8343,25.5791],[50.8199,25.596],[50.7839,25.6045],[50.7947,25.618],[50.8235,25.6213],[50.8379,25.6281],[50.8451,25.65],[50.8523,25.6534],[50.8775,25.6315],[50.8667,25.5876],[50.8667,25.5673],[50.8811,25.5352],[50.8883,25.5302],[50.8991,25.5318],[50.9099,25.5977],[50.9207,25.6078],[50.9351,25.5977],[50.9495,25.5977],[50.9783,25.6467],[50.9243,25.6315],[50.9027,25.6399],[50.8883,25.6669],[50.8883,25.6804],[50.8955,25.7328],[50.9099,25.7446],[50.9027,25.7547],[50.9027,25.7902],[50.9171,25.7868],[50.9243,25.8054],[50.9315,25.8105],[50.9459,25.7986],[50.9495,25.775],[50.9639,25.7834],[50.9747,25.797],[50.9711,25.8307],[50.9639,25.824],[50.9495,25.8375],[50.9495,25.8594],[50.9783,25.9168],[50.9855,25.981],[51.0035,25.9675],[51.0287,26.0266],[51.0467,26.0536],[51.1331,26.0823],[51.1691,26.1245],[51.1763,26.1397],[51.1943,26.133],[51.2159,26.1397],[51.2519,26.16],[51.3311,26.1212],[51.3455,26.1043],[51.3491,26.0857],[51.3455,26.0384],[51.3563,26.03],[51.3779,26.0232],[51.3887,25.9675],[51.4031,25.954],[51.4931,25.9523],[51.5111,25.9455],[51.5471,25.9253],[51.5687,25.8983],[51.5759,25.8814],[51.5939,25.7581],[51.5903,25.7463],[51.5831,25.7412],[51.5759,25.7446],[51.5723,25.7598],[51.5651,25.7632],[51.5543,25.7581],[51.5435,25.7379],[51.5543,25.721],[51.5651,25.721],[51.5723,25.7345],[51.5903,25.7125],[51.5759,25.6889],[51.5579,25.6821],[51.5543,25.7075],[51.5039,25.6872],[51.5363,25.6737],[51.5471,25.6636],[51.5543,25.6534],[51.5507,25.6315],[51.5039,25.6112],[51.4931,25.618],[51.4931,25.5487],[51.4715,25.5217],[51.5183,25.4407],[51.5111,25.3309],[51.5183,25.2971],[51.5903,25.2836],[51.6083,25.2549],[51.6155,25.2195],[51.6155,25.1367],[51.6047,25.0337],[51.6119,25.0219],[51.6011,25.0135],[51.5867,24.9527],[51.5399,24.8986],[51.5291,24.875],[51.5039,24.8649],[51.4751,24.7652],[51.4679,24.7483],[51.4571,24.7399],[51.4499,24.7213],[51.4427,24.6791],[51.4319,24.6639],[51.3815,24.6352],[51.3779,24.6116],[51.3491,24.5846],[51.3419,24.5694],[51.3275,24.5846],[51.3419,24.6149],[51.3455,24.6352],[51.3383,24.6453],[51.3203,24.6487],[51.2843,24.6453],[51.2843,24.6622],[51.2771,24.6622],[51.2663,24.6555],[51.2195,24.6437],[51.2123,24.6335],[51.2159,24.6251],[51.1475,24.5761],[51.0971,24.5609],[51.0395,24.5592],[50.9783,24.5677],[50.9279,24.5879],[50.8811,24.6369],[50.8091,24.7467]]],
};

// Town names: `near` towns show only once the view is close to the city.
const TOWNS = {
  QA: [
    { name: "Doha", lat: 25.2854, lng: 51.531, big: true },
    { name: "Al Wakrah", lat: 25.1659, lng: 51.6038 },
    { name: "Al Khor", lat: 25.6839, lng: 51.5058 },
    { name: "Mesaieed", lat: 24.9909, lng: 51.5493 },
    { name: "Dukhan", lat: 25.4295, lng: 50.785 },
    { name: "Al Ruwais", lat: 26.1386, lng: 51.2149 },
    { name: "Ras Laffan", lat: 25.92, lng: 51.53 },
    { name: "Lusail", lat: 25.42, lng: 51.49, near: true },
    { name: "Al Rayyan", lat: 25.2919, lng: 51.4244, near: true },
    { name: "Umm Salal", lat: 25.4152, lng: 51.4065, near: true },
    { name: "Al Shahaniya", lat: 25.371, lng: 51.204, near: true },
  ],
};

// The sea's name, out on the water.
const SEAS = {
  QA: [{ name: "ARABIAN GULF", lat: 25.95, lng: 51.95 }],
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const kept = new Map();

/** The country's coast and towns in the wall's km plane, worked out once per country. */
function landOf(code, toKm) {
  if (kept.has(code)) return kept.get(code);
  const rings = (COAST[code] || []).map((ring) => ring.map(([lng, lat]) => toKm(lat, lng)));
  const towns = (TOWNS[code] || []).map((t) => ({ ...t, at: toKm(t.lat, t.lng) }));
  const seas = (SEAS[code] || []).map((s) => ({ ...s, at: toKm(s.lat, s.lng) }));
  const land = rings.length ? { rings, towns, seas } : null;
  kept.set(code, land);
  return land;
}

/** Whether a country has land to draw. */
export function hasLand(code) {
  return !!COAST[code];
}

// How close the view is to the city: 0 for the whole country, 1 from about 11 px per km.
const closeOf = (scale) => clamp((scale - 7) / 4, 0, 1);

/**
 * Draws the coast and the body of land, under the stars. `fade` is how much of
 * the last frame the wall wipes away each frame (1 when it redraws from clear,
 * as with reduced motion). `scale` is pixels per km; `show` 0..1 fades it in and out.
 */
export function drawLand(ctx, { code, toKm, sx, sy, scale, fade, show }) {
  const land = landOf(code, toKm);
  if (!land || show <= 0.01) return;
  // For "lighter", a colour added each frame settles at alpha / fade.
  const glowAlpha = (target) => clamp(target * fade, 0, 1);
  // Close to the city the public coast (older than the reclaimed islands) is drawn
  // softer, so jobs on The Pearl or in West Bay do not look as if they were at sea.
  const shore = 1 - 0.6 * closeOf(scale);

  const before = ctx.globalCompositeOperation;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const ring of land.rings) {
    ring.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
    ctx.closePath();
  }

  // The body of land: a faint warm violet, so the country stands out from the sea.
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = "#2a1a45";
  ctx.globalAlpha = glowAlpha(0.55 * show);
  ctx.fill();

  // The shore: a wide soft glow under a fine bright line.
  ctx.strokeStyle = "#b9a6ff";
  ctx.lineWidth = clamp(scale * 1.6, 5, 14);
  ctx.globalAlpha = glowAlpha(0.07 * show * shore);
  ctx.stroke();
  ctx.strokeStyle = "#ddd4ff";
  ctx.lineWidth = 1.3;
  ctx.globalAlpha = glowAlpha(0.42 * show * shore);
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = before;
}

/**
 * Names the towns and the sea, over the stars. Painted near full strength each
 * frame (dimness comes from the colour), so a name stays sharp while the view
 * drifts instead of smearing into the trails. Names are kept off the clocks at
 * the top and the figures at the bottom.
 */
export function drawPlaceNames(ctx, { code, toKm, sx, sy, scale, show, width, height }) {
  const land = landOf(code, toKm);
  if (!land || show <= 0.01) return;
  const close = closeOf(scale);
  const top = 118;
  const bottom = height - 160;

  const before = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = "source-over";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const t of land.towns) {
    const seen = (t.near ? close : 1) * show;
    if (seen <= 0.02) continue;
    const x = sx(t.at[0]);
    const y = sy(t.at[1]);
    if (x < 20 || x > width - 160 || y < top || y > bottom) continue;
    const ink = t.big ? "#f1edff" : "#c9c1ef";
    ctx.globalAlpha = 0.9 * seen;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(x, y, t.big ? 2.6 : 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `${t.big ? 600 : 500} ${t.big ? 16 : 13}px Inter, "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "left";
    // A dark rim first, so the name reads over a crowd of stars.
    ctx.strokeStyle = "rgba(9, 5, 19, 0.85)";
    ctx.lineWidth = 4;
    ctx.strokeText(t.name, x + 9, y);
    ctx.fillText(t.name, x + 9, y);
  }
  for (const s of land.seas) {
    const x = sx(s.at[0]);
    const y = sy(s.at[1]);
    const seen = show * (1 - close);
    if (seen <= 0.02 || x < 80 || x > width - 260 || y < top || y > bottom) continue;
    ctx.font = `500 12px Inter, "Segoe UI", system-ui, sans-serif`;
    if ("letterSpacing" in ctx) ctx.letterSpacing = "5px";
    ctx.textAlign = "center";
    ctx.fillStyle = "#8f86c9";
    ctx.globalAlpha = 0.8 * seen;
    ctx.fillText(s.name, x, y);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = before;
}
