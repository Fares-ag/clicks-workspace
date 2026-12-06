import React, { useEffect, useRef } from "react";
import { drawLand, drawPlaceNames, hasLand } from "./WallLand";

/**
 * The room behind the wall screen: the country drawn in light, on a canvas.
 *
 *  - Every star is a job from the last year, placed where it happened, so the
 *    city shows itself as a galaxy: bright where the work is, sparse along the
 *    roads out of town.
 *  - The red veins join the busiest places to each other, thickest where the
 *    most work flows. They grow out from the busiest point of all.
 *  - Each bright light is a technician online now (mint when free, blue on a
 *    job), and the streams of dust curl around them. A red ring is an SOS
 *    waiting.
 *  - The view drifts slowly from the whole country into the city and back.
 *
 * Over that, the live layers (each from real figures, see SuperWall):
 *  - a comet from a technician to the job they are driving to, and a flare
 *    when they arrive or finish;
 *  - a black hole where a customer is waiting with no technician, growing
 *    with the wait and bending the stars around it;
 *  - the galaxy's heartbeat, as fast as today's jobs come in;
 *  - a violet mist where jobs usually come in next hour (an estimate);
 *  - each technician's road of the last half hour, as a fading aurora;
 *  - the sky's colour from where the sun really is.
 * And the moments: the year told again in a minute, the stars gathering into a
 * planet for each kind of work, a supernova at a milestone, a leap between
 * countries, and a phone pointing the view (the telescope).
 *
 * Nothing is invented: the places come from the same job map the Map page
 * shows, and the lights from the same live positions.
 */
const KM_PER_LAT = 110.57;
const KM_PER_LNG = 111.32;
export const JOURNEY = 140; // seconds for one slow journey in to the city and back out
// Up to this many jobs, every job is its own star (see starsOf on the wall).
export const STAR_LIMIT = 20000;
// How many stars the room was first tuned with; more are drawn fainter to match.
const STAR_LOOK = 9000;
const VEIN_PLACES = 150;
const DUST = 900;
const TAU = Math.PI * 2;

/**
 * How finely the room is drawn. The wall starts at the top and, when a screen
 * cannot keep up (a TV, an older laptop, a phone), steps down by itself: no
 * extra sharpness, less dust, part of the stars, then fewer frames. It steps back
 * up when there is room again. `ratio` is canvas pixels per screen pixel (at most
 * the screen's own). It never goes below 1: a canvas smaller than the screen is
 * stretched to fit, and the stars and town names turn blurry on a plain screen.
 */
const QUALITY = [
  { ratio: 1.5, dust: 1, stars: 1, fps: 60 },
  { ratio: 1, dust: 1, stars: 1, fps: 60 },
  { ratio: 1, dust: 0.5, stars: 0.6, fps: 60 },
  { ratio: 1, dust: 0.25, stars: 0.4, fps: 30 },
];

/**
 * Stars painted in a few strokes instead of one each: every star goes into a
 * tray for its colour and its strength (rounded to one of 24 steps, each about
 * a quarter brighter than the last), and each tray is filled as one shape.
 * Thousands of small paints become a few dozen, which is most of the wall's cost.
 */
const STEPS = 24;
const FAINTEST = 0.004;
const STEP_RATIO = Math.log(1 / FAINTEST) / (STEPS - 1);
function starBatch() {
  const trays = new Map();
  const trayOf = (colour) => {
    let t = trays.get(colour);
    if (!t) {
      t = Array.from({ length: STEPS }, () => ({ n: 0, xs: new Float32Array(4096), ys: new Float32Array(4096), ss: new Float32Array(4096) }));
      trays.set(colour, t);
    }
    return t;
  };
  return {
    add(colour, alpha, x, y, side) {
      if (alpha < FAINTEST * 0.5) return;
      const step = clamp(Math.round(Math.log(alpha / FAINTEST) / STEP_RATIO), 0, STEPS - 1);
      const b = trayOf(colour)[step];
      if (b.n === b.xs.length) {
        const grow = (a) => {
          const next = new Float32Array(a.length * 2);
          next.set(a);
          return next;
        };
        b.xs = grow(b.xs);
        b.ys = grow(b.ys);
        b.ss = grow(b.ss);
      }
      b.xs[b.n] = x;
      b.ys[b.n] = y;
      b.ss[b.n] = side;
      b.n += 1;
    },
    paint(ctx) {
      for (const [colour, steps] of trays) {
        ctx.fillStyle = colour;
        for (let k = 0; k < STEPS; k += 1) {
          const b = steps[k];
          if (!b.n) continue;
          ctx.globalAlpha = Math.min(1, FAINTEST * Math.exp(k * STEP_RATIO));
          ctx.beginPath();
          for (let i = 0; i < b.n; i += 1) {
            const side = b.ss[i];
            if (side < 1.5) ctx.rect(b.xs[i], b.ys[i], side, side);
            else {
              const r = side * 0.56;
              ctx.moveTo(b.xs[i] + r, b.ys[i]);
              ctx.arc(b.xs[i], b.ys[i], r, 0, TAU);
            }
          }
          ctx.fill();
          b.n = 0;
        }
      }
    },
  };
}

/** A soft round glow in one colour, drawn once and then stamped. */
function glowSprite(rgb, strength, px = 64) {
  const c = document.createElement("canvas");
  c.width = px;
  c.height = px;
  const m = c.getContext("2d");
  const g = m.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  g.addColorStop(0, `rgba(${rgb}, ${strength})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  m.fillStyle = g;
  m.fillRect(0, 0, px, px);
  return c;
}

/**
 * The wall tells one thing at a time (a chapter, chosen by SuperWall), and
 * lets the rest go quiet behind it, so the room can be read at a glance:
 *  - now:  who is out, who is on the way, who is waiting;
 *  - year: every job of the last year, and the red lines between the busiest places;
 *  - next: where jobs usually come in next hour (an estimate).
 * With no chapter (a moment playing, or a phone pointing) everything shows.
 * How strongly each layer shows in each chapter, 0 to 1.
 */
const FOCUS = {
  now: { stars: 0.4, veins: 0.18, mist: 0, live: 1 },
  year: { stars: 1, veins: 1, mist: 0, live: 0.35 },
  next: { stars: 0.3, veins: 0.12, mist: 1, live: 0.35 },
  all: { stars: 1, veins: 0.8, mist: 0.3, live: 1 },
};

/** The colours of the four kinds of work, when the stars gather by kind. */
export const KIND_COLOURS = { rescue: "#ff6a5c", repair: "#ffc46b", wash: "#6fd3ff", inspection: "#c59bff" };
export const KIND_NAMES = { rescue: "Rescue", repair: "Repair", wash: "Wash", inspection: "Inspection" };
const KIND_ORDER = ["rescue", "repair", "wash", "inspection"];

/** How long each moment lasts, in seconds. */
export const MOMENT_SECONDS = { replay: 62, kinds: 46, supernova: 13, leap: 4 };

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const hashOf = (text) => [...String(text)].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7);
const bell = (random) => random() + random() + random() + random() - 2;
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
const fmt = (n) => Math.round(n).toLocaleString("en");

/** Shuffles a list in place with a seeded random, so the same data draws the same sky. */
function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** A cell's counts by key, as one key per job, in a seeded order. */
function spreadOf(counts, order, random) {
  const out = [];
  for (const key of order) for (let i = 0; i < (counts?.[key] || 0); i += 1) out.push(key);
  return shuffle(out, random);
}

/**
 * Turns one country's job map into stars, an outline and a tree of veins.
 * With the wall's own layer (`feed`), each star also knows its month and its
 * kind of work, for the year told again and the planets of work.
 */
function drawingOf(place) {
  const random = seeded(hashOf(place.code));
  const lat0 = place.center.lat;
  const lng0 = place.center.lng;
  const kmPerLng = Math.cos((lat0 * Math.PI) / 180) * KM_PER_LNG;
  const toKm = (lat, lng) => [(lng - lng0) * kmPerLng, -(lat - lat0) * KM_PER_LAT];
  const feed = place.feed?.cells?.length ? place.feed : null;
  const points = feed
    ? feed.cells.map((c) => ({ lat: c.lat, lng: c.lng, jobs: c.jobs, months: c.months, kinds: c.kinds }))
    : (place.points || []).filter((p) => p.jobs > 0);
  const monthList = feed ? feed.months : [];
  const monthIndex = new Map(monthList.map((m, i) => [m, i]));
  const total = points.reduce((sum, p) => sum + p.jobs, 0) || 1;
  const usual = total / Math.max(1, points.length);

  // One star for each job, while the screen can carry that many; past it, each
  // star stands for the same share of jobs (the caption on the wall says which).
  const oneEach = total <= STAR_LIMIT;
  // More stars, each a little fainter, so the room keeps the same glow.
  const glow = clamp(Math.sqrt(STAR_LOOK / Math.min(total, STAR_LIMIT)), 0.6, 1);
  const stars = [];
  const kindCount = { rescue: 0, repair: 0, wash: 0, inspection: 0 };
  for (const p of points) {
    const [x, y] = toKm(p.lat, p.lng);
    const count = oneEach ? p.jobs : Math.max(1, Math.round((p.jobs * STAR_LIMIT) / total));
    const dense = clamp(p.jobs / (usual * 6), 0, 1);
    const months = feed ? spreadOf(p.months, monthList, random) : [];
    const kinds = feed ? spreadOf(p.kinds, KIND_ORDER, random) : [];
    for (let i = 0; i < count; i += 1) {
      const pick = random();
      const at = oneEach ? i : Math.floor((i * p.jobs) / count);
      const kind = feed ? kinds[at] || "rescue" : null;
      if (kind) kindCount[kind] += 1;
      stars.push({
        x: x + bell(random) * 0.6,
        y: y + bell(random) * 0.6,
        light: (0.3 + random() * 0.7) * glow,
        size: 0.7 + random() * 1.2 + dense * 0.5,
        phase: random() * TAU,
        speed: 0.5 + random() * 1.8,
        tone: pick < 0.1 + dense * 0.22 ? 1 : pick > 0.95 ? 2 : 0,
        // Where jobs crowd, each star is drawn softer, so the busiest part keeps its stars and does not burn white.
        crowd: dense,
        month: feed ? monthIndex.get(months[at]) ?? 0 : -1,
        kind,
        orbit: Math.sqrt(random()),
        turn: random() * TAU,
      });
    }
  }
  stars.sort((a, b) => a.tone - b.tone);

  const ring = place.zone?.type === "Polygon" ? place.zone.coordinates?.[0] || [] : [];
  const outline = ring.map(([lng, lat]) => toKm(lat, lng));

  // Where to look from: the whole country, and the part where most work is.
  const boxOf = (list) => {
    const xs = list.map((p) => p[0]);
    const ys = list.map((p) => p[1]);
    return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
  };
  const spread = points.map((p) => ({ at: toKm(p.lat, p.lng), jobs: p.jobs }));
  const edgeAt = (axis, share) => {
    const sorted = [...spread].sort((a, b) => a.at[axis] - b.at[axis]);
    let seen = 0;
    for (const s of sorted) {
      seen += s.jobs;
      if (seen >= total * share) return s.at[axis];
    }
    return sorted.length ? sorted[sorted.length - 1].at[axis] : 0;
  };
  const whole = outline.length > 2 ? boxOf(outline) : spread.length ? boxOf(spread.map((s) => s.at)) : { x1: -40, x2: 40, y1: -40, y2: 40 };
  const core = spread.length ? { x1: edgeAt(0, 0.04), x2: edgeAt(0, 0.96), y1: edgeAt(1, 0.04), y2: edgeAt(1, 0.96) } : whole;

  // The veins: the shortest web that joins the busiest places, grown from the busiest.
  // Each place is nudged off the counting grid, so the veins run like roots and not like a street plan.
  const nodes = [...spread]
    .sort((a, b) => b.jobs - a.jobs)
    .slice(0, VEIN_PLACES)
    .map((n) => ({ jobs: n.jobs, at: [n.at[0] + bell(random) * 0.42, n.at[1] + bell(random) * 0.42] }));
  const veins = [];
  let deepest = 0;
  if (nodes.length > 1) {
    const parent = new Array(nodes.length).fill(-1);
    const near = new Array(nodes.length).fill(Infinity);
    const joined = new Array(nodes.length).fill(false);
    const order = [];
    near[0] = 0;
    for (let step = 0; step < nodes.length; step += 1) {
      let next = -1;
      for (let i = 0; i < nodes.length; i += 1) if (!joined[i] && (next < 0 || near[i] < near[next])) next = i;
      joined[next] = true;
      order.push(next);
      for (let i = 0; i < nodes.length; i += 1) {
        if (joined[i]) continue;
        const d = Math.hypot(nodes[i].at[0] - nodes[next].at[0], nodes[i].at[1] - nodes[next].at[1]);
        if (d < near[i]) {
          near[i] = d;
          parent[i] = next;
        }
      }
    }
    const depth = new Array(nodes.length).fill(0);
    const flow = nodes.map((n) => n.jobs);
    for (const i of order) if (parent[i] >= 0) depth[i] = depth[parent[i]] + 1;
    for (let k = order.length - 1; k > 0; k -= 1) flow[parent[order[k]]] += flow[order[k]];
    const into = new Array(nodes.length).fill(-1);
    for (const i of order) {
      if (parent[i] < 0) continue;
      const a = nodes[parent[i]].at;
      const b = nodes[i].at;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.001;
      const bend = (random() - 0.5) * 0.9 * length;
      const mid = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / length) * bend, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / length) * bend];
      into[i] = veins.length;
      veins.push({ a, b, mid, length, depth: depth[i], width: 0.5 + 3.4 * Math.sqrt(flow[i] / total), up: into[parent[i]] });
      deepest = Math.max(deepest, depth[i]);
    }
  }
  const tips = veins.map((v, i) => i).filter((i) => !veins.some((v) => v.up === i));
  const sparks = Array.from({ length: Math.min(26, tips.length) }, () => {
    const way = [];
    for (let i = tips[Math.floor(random() * tips.length)]; i >= 0; i = veins[i].up) way.unshift(i);
    return { way, length: way.reduce((sum, i) => sum + veins[i].length, 0), start: random() * 40, pace: 2.2 + random() * 2.6 };
  });

  return { code: place.code, toKm, stars, outline, whole, core, veins, deepest, sparks, months: monthList, kindCount, byKind: !!feed };
}

const along = (v, t) => {
  const u = 1 - t;
  return [u * u * v.a[0] + 2 * u * t * v.mid[0] + t * t * v.b[0], u * u * v.a[1] + 2 * u * t * v.mid[1] + t * t * v.b[1]];
};

/** A point on a curve from a to b that bows out to one side, t from 0 to 1. */
const arcAt = (a, b, t, bow = 0.18) => {
  const mx = (a.x + b.x) / 2 - (b.y - a.y) * bow;
  const my = (a.y + b.y) / 2 + (b.x - a.x) * bow;
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * mx + t * t * b.x, y: u * u * a.y + 2 * u * t * my + t * t * b.y };
};

/** A heartbeat: two beats close together, then rest. f runs 0..1 over one beat. */
const heartbeat = (f) => Math.exp(-(((f - 0.06) / 0.035) ** 2)) + 0.6 * Math.exp(-(((f - 0.22) / 0.04) ** 2));

/** A small far galaxy for a country not open yet, as a list of points about its middle. */
function spiralOf(code) {
  const random = seeded(hashOf(`far-${code}`));
  return Array.from({ length: 260 }, () => {
    const arm = random() < 0.5 ? 0 : Math.PI;
    const r = Math.pow(random(), 0.7);
    return { a: arm + r * 4.2 + bell(random) * 0.35, r, light: 0.3 + random() * 0.7 };
  });
}

function WallCosmos({ places, onShow, moment = null, sky = null, aim = null, pulse = null, neighbours = [], chapter = null }) {
  const canvasRef = useRef(null);
  const latest = useRef({ places, onShow, moment, sky, aim, pulse, neighbours, chapter });
  latest.current = { places, onShow, moment, sky, aim, pulse, neighbours, chapter };
  // With no motion wanted the room is drawn only now and then; a new chapter draws it at once.
  const redraw = useRef(null);
  useEffect(() => {
    redraw.current?.();
  }, [chapter]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d", { alpha: false });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const random = seeded(99);
    const drawings = new Map();
    const spirals = new Map();
    let width = 0;
    let height = 0;
    let frame = 0;
    let shown = null;
    let leapAt = -Infinity;
    // The camera, eased toward where each frame wants to look, so a moment or
    // a phone taking over the view glides there.
    const cam = { scale: 0, x: 0, y: 0, code: null };
    // How strongly each layer shows now, eased toward the chapter's wish.
    const focus = { ...FOCUS.all };
    const started = performance.now();

    // The mist's soft blob, drawn once and then stamped: far cheaper than a new gradient each frame.
    const mistBlob = document.createElement("canvas");
    mistBlob.width = 64;
    mistBlob.height = 64;
    {
      const m = mistBlob.getContext("2d");
      const g = m.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, "rgba(170, 140, 255, 0.8)");
      g.addColorStop(0.45, "rgba(150, 120, 255, 0.36)");
      g.addColorStop(1, "rgba(150, 120, 255, 0)");
      m.fillStyle = g;
      m.fillRect(0, 0, 64, 64);
    }
    const heartBlob = document.createElement("canvas");
    heartBlob.width = 128;
    heartBlob.height = 128;
    {
      const m = heartBlob.getContext("2d");
      const g = m.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "rgba(255, 90, 90, 0.06)");
      g.addColorStop(1, "rgba(255, 90, 90, 0)");
      m.fillStyle = g;
      m.fillRect(0, 0, 128, 128);
    }

    const techGlow = { job: glowSprite("110, 160, 255", 0.4), free: glowSprite("90, 240, 180", 0.4) };
    const batch = starBatch();
    // Start one step down on a small or modest machine; the frame clock below decides from there.
    const modest = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
    let level = modest ? 1 : 0;

    const far = Array.from({ length: 420 }, () => ({ x: random(), y: random(), size: 0.5 + random() * 1.1, light: 0.15 + random() * 0.5, phase: random() * TAU, speed: 0.3 + random() }));
    const dust = Array.from({ length: DUST }, () => ({ x: 0, y: 0, life: 0, warm: random() < 0.16 }));
    const settle = (d, cx, cy) => {
      const close = random() < 0.55;
      d.x = close ? cx + bell(random) * width * 0.2 : random() * width;
      d.y = close ? cy + bell(random) * height * 0.24 : random() * height;
      d.life = 120 + random() * 360;
    };

    const size = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, QUALITY[level].ratio);
      canvas.dataset.quality = String(level);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = `rgb(${latest.current.sky?.night || "9, 5, 19"})`;
      ctx.fillRect(0, 0, width, height);
      for (const d of dust) settle(d, width / 2, height / 2);
    };
    size();
    window.addEventListener("resize", size);

    const drawingFor = (place) => {
      const key = `${place.code}:${place.points?.length || 0}:${place.zone ? 1 : 0}:${place.feed?.cells?.length || 0}:${place.feed?.months?.join(",") || ""}`;
      const kept = drawings.get(place.code);
      if (kept && kept.key === key) return kept.drawing;
      const drawing = drawingOf(place);
      drawings.set(place.code, { key, drawing });
      return drawing;
    };

    const text = (words, x, y, { size: px = 15, weight = 600, alpha = 1, color = "#eef0ff", align = "center" } = {}) => {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.font = `${weight} ${px}px Inter, "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      ctx.fillText(words, x, y);
      ctx.globalCompositeOperation = "lighter";
    };

    const draw = (now) => {
      const seconds = (now - started) / 1000;
      const wall = Date.now();
      const { places: list = [], moment: m, sky, aim: pointing, pulse: beat, neighbours: others = [], chapter } = latest.current;
      const wish = FOCUS[chapter] || FOCUS.all;
      for (const key of Object.keys(focus)) focus[key] = still ? wish[key] : mix(focus[key], wish[key], 0.035);
      const night = sky?.night || "9, 5, 19";
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(${night}, ${still ? 1 : 0.17})`;
      ctx.fillRect(0, 0, width, height);

      // What moment is playing, and how far into it.
      const momentAt = m && !still ? (wall - m.began) / 1000 : -1;
      const playing = (kind) => m?.kind === kind && momentAt >= 0 && momentAt < MOMENT_SECONDS[kind];

      // The far sky, always there. In a leap it streams past.
      const leapT = playing("leap") ? momentAt / MOMENT_SECONDS.leap : (now - leapAt) / 1000 / MOMENT_SECONDS.leap;
      const leaping = leapT >= 0 && leapT < 1;
      const rush = leaping ? Math.sin(leapT * Math.PI) : 0;
      ctx.fillStyle = "#cfd6ff";
      ctx.strokeStyle = "#cfd6ff";
      for (const s of far) {
        const a = s.light * (0.55 + 0.45 * Math.sin(seconds * s.speed + s.phase)) * 0.5;
        if (rush > 0.05) {
          const dx = s.x * width - width / 2;
          const dy = s.y * height - height / 2;
          ctx.globalAlpha = Math.min(1, a * (1 + rush * 2));
          ctx.lineWidth = s.size;
          ctx.beginPath();
          ctx.moveTo(s.x * width, s.y * height);
          ctx.lineTo(s.x * width + dx * rush * 0.6, s.y * height + dy * rush * 0.6);
          ctx.stroke();
        } else batch.add("#cfd6ff", a, s.x * width, s.y * height, Math.min(s.size, 1.4));
      }
      batch.paint(ctx);

      if (list.length) {
        const turn = Math.floor(seconds / JOURNEY);
        const place = list[turn % list.length];
        if (shown !== place.code) {
          if (shown !== null && list.length > 1) leapAt = now;
          shown = place.code;
          latest.current.onShow?.(place.code);
        }
        const d = drawingFor(place);
        const inJourney = still ? JOURNEY * 0.5 : seconds % JOURNEY;
        // More of the journey is spent near the city than far from it.
        const closeness = Math.pow(0.5 - 0.5 * Math.cos((inJourney / JOURNEY) * TAU), 0.55);
        let eased = closeness * closeness * (3 - 2 * closeness);

        // The moments hold the view still while they play.
        const replay = playing("replay") && d.months.length > 1 ? momentAt / MOMENT_SECONDS.replay : -1;
        const gather = playing("kinds") && d.byKind ? momentAt : -1;
        const nova = playing("supernova") ? momentAt : -1;
        const held = replay >= 0 ? smooth(replay * 8) * smooth((1 - replay) * 8) : gather >= 0 ? smooth(gather / 4) * smooth((MOMENT_SECONDS.kinds - gather) / 4) : 0;
        eased = mix(eased, replay >= 0 ? 0.42 : 0.55, held);

        const fit = (box, room) => (height * room) / Math.max(box.y2 - box.y1, ((box.x2 - box.x1) * height) / width, 16);
        let wantScale = Math.exp(mix(Math.log(fit(d.whole, 0.8)), Math.log(fit(d.core, 0.7)), eased));
        let wantX = mix((d.whole.x1 + d.whole.x2) / 2, (d.core.x1 + d.core.x2) / 2, eased);
        let wantY = mix((d.whole.y1 + d.whole.y2) / 2, (d.core.y1 + d.core.y2) / 2, eased);

        // A phone pointing the view: look where it says, as wide as it says.
        const looking = pointing && pointing.fresh && (!pointing.country || pointing.country === place.code) ? pointing : null;
        let aimKm = null;
        if (looking) {
          aimKm = d.toKm(looking.lat, looking.lng);
          wantX = aimKm[0];
          wantY = aimKm[1];
          wantScale = (height * 0.36) / Math.max(0.5, looking.km);
          const span = Math.log(fit(d.core, 0.7) / fit(d.whole, 0.8));
          eased = Math.abs(span) < 0.01 ? 1 : clamp(Math.log(wantScale / fit(d.whole, 0.8)) / span, 0, 1);
        }
        if (cam.code !== place.code || still || cam.scale === 0) {
          Object.assign(cam, { scale: wantScale, x: wantX, y: wantY, code: place.code });
        } else {
          const k = looking ? 0.06 : 0.04;
          cam.scale = Math.exp(mix(Math.log(cam.scale), Math.log(wantScale), k));
          cam.x = mix(cam.x, wantX, k);
          cam.y = mix(cam.y, wantY, k);
        }
        const scale = cam.scale;
        const sx = (x) => width / 2 + (x - cam.x) * scale;
        const sy = (y) => height * 0.47 + (y - cam.y) * scale;
        // Everything fades in at the start of a journey and out at its end, so the loop has no seam.
        const breath = still || looking ? 1 : clamp(inJourney / 5, 0, 1) * clamp((JOURNEY - inJourney) / 5, 0, 1);

        // The heartbeat: as fast as today's jobs come in.
        const beatSeconds = beat?.seconds || 0;
        const thump = beatSeconds && !still ? heartbeat((seconds % beatSeconds) / beatSeconds) : 0;
        const heartX = sx((d.core.x1 + d.core.x2) / 2);
        const heartY = sy((d.core.y1 + d.core.y2) / 2);

        ctx.globalCompositeOperation = "lighter";

        // Countries not open yet, far off at the edge, in their true direction.
        const farAway = clamp(1 - eased * 3, 0, 1) * breath * (1 - held);
        if (farAway > 0.02 && others.length) {
          for (const o of others) {
            if (!o.center || !Number.isFinite(o.center.lat)) continue;
            const [ox, oy] = d.toKm(o.center.lat, o.center.lng);
            const angle = Math.atan2(oy - cam.y, ox - cam.x);
            // In its true direction, but kept clear of the key on the left and the figures below.
            const gx = clamp(width / 2 + Math.cos(angle) * width * 0.41, 470, width - 180);
            const gy = clamp(height * 0.47 + Math.sin(angle) * height * 0.36, 170, height - 290);
            if (!spirals.has(o.code)) spirals.set(o.code, spiralOf(o.code));
            const spin = seconds * 0.05;
            ctx.fillStyle = "#c9c2ff";
            for (const p of spirals.get(o.code)) {
              ctx.globalAlpha = p.light * 0.35 * farAway;
              ctx.fillRect(gx + Math.cos(p.a + spin) * p.r * 34, gy + Math.sin(p.a + spin) * p.r * 15, 1.2, 1.2);
            }
            text(o.name, gx, gy + 30, { size: 14, alpha: 0.7 * farAway });
            text("opening soon", gx, gy + 48, { size: 12, weight: 500, alpha: 0.45 * farAway, color: "#b9b3e6" });
          }
        }

        // The land itself: coast and a faint body of land, so the galaxy is plainly the country.
        drawLand(ctx, { code: place.code, toKm: d.toKm, sx, sy, scale, fade: still ? 1 : 0.17, show: breath, width, height });
        ctx.globalCompositeOperation = "lighter";

        // The service area's edge, as a line of faint light (fainter where the real coast is drawn).
        if (d.outline.length > 2) {
          ctx.globalAlpha = (hasLand(place.code) ? 0.04 : 0.1) * breath;
          ctx.strokeStyle = "#b7a3ff";
          ctx.lineWidth = 1.2;
          ctx.setLineDash([2, 7]);
          ctx.beginPath();
          d.outline.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
          ctx.closePath();
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Next hour's mist: where jobs usually come in (an estimate, said on the wall).
        const mist = place.forecast || [];
        if (mist.length && replay < 0 && focus.mist > 0.01) {
          const most = mist[0].perHour || 1;
          // "Lighten" keeps the brighter of what is there and the haze, so where patches
          // overlap they do not add up into a white blaze; each place keeps its own patch.
          ctx.globalCompositeOperation = "lighten";
          for (const c of mist) {
            const [kx, ky] = d.toKm(c.lat, c.lng);
            const x = sx(kx);
            const y = sy(ky);
            if (x < -80 || y < -80 || x > width + 80 || y > height + 80) continue;
            // Sized on the ground (about a kilometre, more for the likelier places), so it scales with the view.
            const r = clamp(scale * (0.7 + 1.5 * Math.sqrt(c.perHour / most)), 13, 72);
            const sway = 0.8 + 0.2 * Math.sin(seconds * 0.35 + kx);
            ctx.globalAlpha = breath * (1 - held * 0.95) * sway * focus.mist;
            ctx.drawImage(mistBlob, x - r, y - r, r * 2, r * 2);
          }
          ctx.globalCompositeOperation = "lighter";
        }

        // Where customers are waiting with no technician: black holes, on screen.
        const holes = (place.holes || []).map((h) => {
          const [kx, ky] = d.toKm(h.lat, h.lng);
          return { x: sx(kx), y: sy(ky), r: 12 + 30 * clamp(h.minutes / 40, 0, 1), minutes: h.minutes };
        });

        // The four planets of work, about the middle of the screen.
        const planets = {};
        if (gather >= 0) {
          const mid = Math.min(width, height);
          const most = Math.max(...KIND_ORDER.map((k) => d.kindCount[k] || 0), 1);
          KIND_ORDER.forEach((k, i) => {
            const a = (i / 4) * TAU - Math.PI * 0.75 + gather * 0.02;
            planets[k] = {
              x: width / 2 + Math.cos(a) * width * 0.25,
              y: height * 0.47 + Math.sin(a) * mid * 0.22,
              r: mid * (0.03 + 0.1 * Math.sqrt((d.kindCount[k] || 0) / most)),
            };
          });
        }
        const pull = gather >= 0 ? smooth((gather - 1) / 7) * smooth((MOMENT_SECONDS.kinds - 2 - gather) / 7) : 0;

        // The year again: up to which month the stars are lit.
        const lit = replay >= 0 ? clamp((replay - 0.06) / 0.84, 0, 1) * d.months.length : Infinity;

        // A supernova's shock ring, in screen pixels from the heart.
        const shock = nova >= 0 ? nova * Math.max(width, height) * 0.16 : -1;

        // Every job a star.
        const grow = 0.75 + eased * 0.85;
        // Far away the stars crowd together, so each one is dimmer.
        // During a moment the stars are the story, so they keep their full light.
        const starsShown = mix(focus.stars, 1, held);
        const dim = (0.1 + eased * 0.22) * (1 + thump * 0.2) * starsShown;
        // On a slow screen only part of the stars are drawn, each a little brighter, so the glow stays.
        const share = QUALITY[level].stars;
        const lift = 1 / share;
        let idx = -1;
        for (const s of d.stars) {
          idx += 1;
          if (share < 1 && (idx * 0.6180339887) % 1 >= share) continue;
          let x = sx(s.x);
          let y = sy(s.y);
          let light = s.light * (0.5 + 0.5 * Math.sin(seconds * s.speed + s.phase)) * dim * breath * (1 - 0.7 * s.crowd * eased);
          if (lit !== Infinity) {
            if (s.month >= lit) continue;
            // The month just reached flashes as it comes in.
            light *= 1 + 2.5 * clamp(1 - (lit - s.month), 0, 1);
          }
          if (pull > 0 && s.kind && planets[s.kind]) {
            const p = planets[s.kind];
            const a = s.turn + seconds * (0.25 + 0.5 * (1 - s.orbit));
            const tx = p.x + Math.cos(a) * p.r * s.orbit * 1.4;
            const ty = p.y + Math.sin(a) * p.r * s.orbit * 0.62;
            x = mix(x, tx, pull);
            y = mix(y, ty, pull);
          }
          for (const h of holes) {
            const dx = x - h.x;
            const dy = y - h.y;
            const r = Math.hypot(dx, dy);
            if (r > h.r * 4) continue;
            if (r < h.r * 0.9) {
              light = 0;
              break;
            }
            // The stars round a black hole are bent about it and pushed to its edge.
            const twist = (0.9 * h.r) / r;
            const push = (h.r * h.r * 0.5) / r;
            const c = Math.cos(twist);
            const sn = Math.sin(twist);
            const ux = dx / r;
            const uy = dy / r;
            x = h.x + (dx * c - dy * sn) + ux * push;
            y = h.y + (dx * sn + dy * c) + uy * push;
          }
          if (shock > 0) {
            const dx = x - heartX;
            const dy = y - heartY;
            const r = Math.hypot(dx, dy) || 1;
            const wave = Math.exp(-(((r - shock) / 40) ** 2));
            x += (dx / r) * wave * 18;
            y += (dy / r) * wave * 18;
            light *= 1 + wave * 3;
          }
          if (light <= 0.002 || x < -4 || y < -4 || x > width + 4 || y > height + 4) continue;
          const want = pull > 0.02 && s.kind ? KIND_COLOURS[s.kind] : s.tone === 1 ? "#ffe6c4" : s.tone === 2 ? "#ff8f7c" : "#dfe6ff";
          const alpha = Math.min(1, (pull > 0.02 ? light * (1 + pull * 1.6) : light) * lift);
          batch.add(want, alpha, x, y, s.size * grow);
        }
        batch.paint(ctx);

        // The planets' names and counts.
        if (pull > 0.3) {
          for (const k of KIND_ORDER) {
            const p = planets[k];
            if (!d.kindCount[k]) continue;
            text(KIND_NAMES[k], p.x, p.y + p.r * 0.75 + 26, { size: 20, alpha: (pull - 0.3) * 1.4, color: KIND_COLOURS[k] });
            text(`${fmt(d.kindCount[k])} jobs`, p.x, p.y + p.r * 0.75 + 48, { size: 14, weight: 500, alpha: (pull - 0.3) * 1.1 });
          }
        }

        // The veins, growing out from the busiest place. They rest while a moment plays.
        const veinsShown = breath * (1 - held) * (1 + thump * 0.5) * focus.veins;
        const reach = still ? d.deepest + 1 : clamp(inJourney / 16, 0, 1) * (d.deepest + 1);
        const throb = 0.82 + 0.18 * Math.sin(seconds * 0.8);
        ctx.lineCap = "round";
        if (veinsShown > 0.01) {
          for (const pass of [0, 1]) {
            ctx.strokeStyle = pass === 0 ? "#ff2f3d" : "#ff8a70";
            for (const v of d.veins) {
              const open = clamp(reach - v.depth, 0, 1);
              if (open <= 0) continue;
              const end = along(v, open);
              const bend = open < 1 ? [mix(v.a[0], v.mid[0], open), mix(v.a[1], v.mid[1], open)] : v.mid;
              ctx.globalAlpha = (pass === 0 ? 0.05 : 0.2) * veinsShown * throb;
              ctx.lineWidth = Math.max(0.6, v.width * (0.6 + eased * 0.9)) * (pass === 0 ? 5 : 1);
              ctx.beginPath();
              ctx.moveTo(sx(v.a[0]), sy(v.a[1]));
              ctx.quadraticCurveTo(sx(bend[0]), sy(bend[1]), sx(end[0]), sy(end[1]));
              ctx.stroke();
            }
          }
        }

        // Sparks run out along the veins.
        if (!still && reach > d.deepest && veinsShown > 0.05) {
          ctx.fillStyle = "#ffd2c4";
          for (const spark of d.sparks) {
            let left = ((seconds - spark.start) * spark.pace) % (spark.length + 14);
            if (left < 0 || left > spark.length) continue;
            for (const i of spark.way) {
              const v = d.veins[i];
              if (left <= v.length) {
                const [x, y] = along(v, left / v.length);
                ctx.globalAlpha = 0.85 * veinsShown;
                ctx.beginPath();
                ctx.arc(sx(x), sy(y), 1.7, 0, TAU);
                ctx.fill();
                break;
              }
              left -= v.length;
            }
          }
        }

        // The heart of the city glows with each beat.
        if (thump > 0.02) {
          const r = Math.min(width, height) * 0.32;
          ctx.globalAlpha = breath * (1 - held) * Math.min(1, thump);
          ctx.drawImage(heartBlob, heartX - r, heartY - r, r * 2, r * 2);
        }

        // Technicians online now, and SOS waiting.
        // A technician whose phone has not been heard from for five minutes is drawn faint, where it was last.
        const lights = (place.technicians || []).map((t) => ({ id: t.id, at: d.toKm(t.lat, t.lng), job: t.status === "On Job", quiet: t.stale })).map((t) => ({ id: t.id, x: sx(t.at[0]), y: sy(t.at[1]), job: t.job, quiet: t.quiet }));
        const calls = (place.sos || []).map((s) => d.toKm(s.lat, s.lng)).map(([x, y]) => ({ x: sx(x), y: sy(y) }));
        const live = breath * (1 - held * 0.85) * focus.live;

        // Each technician's road of the last half hour: a fading aurora, no names.
        for (const trail of place.trails || []) {
          const pts = trail.points.map((p) => {
            const [kx, ky] = d.toKm(p.lat, p.lng);
            return { x: sx(kx), y: sy(ky), age: p.age };
          });
          if (pts.length < 2) continue;
          for (const pass of [0, 1]) {
            ctx.strokeStyle = trail.job ? (pass ? "#a8c6ff" : "#4f7dff") : pass ? "#b6ffe0" : "#2fe0a0";
            ctx.lineWidth = pass ? 1.3 : 6;
            for (let i = 1; i < pts.length; i += 1) {
              const a = pts[i - 1];
              const b = pts[i];
              ctx.globalAlpha = (pass ? 0.4 : 0.06) * clamp(1 - b.age, 0, 1) * live;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
        }

        // Dust in the current: it turns about the heart of the city and curls round each technician.
        if (!still) {
          const specks = Math.round(DUST * QUALITY[level].dust);
          for (const warm of [false, true]) {
            ctx.globalAlpha = (warm ? 0.22 : 0.16) * breath * mix(0.5, 1, focus.live);
            ctx.strokeStyle = warm ? "#ff7d6a" : "#c9d6ff";
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let n = 0; n < specks; n += 1) {
              const p = dust[n];
              if (p.warm !== warm) continue;
              const dx = p.x - heartX;
              const dy = p.y - heartY;
              const r = Math.hypot(dx, dy) + 40;
              const turnBy = 150 / (r + 160);
              const a = (Math.sin(p.x * 0.0031 + seconds * 0.07) + Math.cos(p.y * 0.0043 - seconds * 0.05) + Math.sin((p.x + p.y) * 0.0017 + seconds * 0.03)) * 1.5;
              let vx = (-dy / r) * turnBy * 1.9 + Math.cos(a) * 0.55 - (dx / r) * 0.06;
              let vy = (dx / r) * turnBy * 1.9 + Math.sin(a) * 0.55 - (dy / r) * 0.06;
              for (const l of lights) {
                const lx = p.x - l.x;
                const ly = p.y - l.y;
                const lr = lx * lx + ly * ly;
                if (lr < 28000 && lr > 16) {
                  const pullBy = 46 / (Math.sqrt(lr) + 22);
                  vx += (-ly / Math.sqrt(lr)) * pullBy;
                  vy += (lx / Math.sqrt(lr)) * pullBy;
                }
              }
              // Dust falls into a black hole.
              for (const h of holes) {
                const hx = h.x - p.x;
                const hy = h.y - p.y;
                const hr = Math.hypot(hx, hy);
                if (hr < h.r * 6) {
                  vx += (hx / hr) * 0.9 + (-hy / hr) * 1.6;
                  vy += (hy / hr) * 0.9 + (hx / hr) * 1.6;
                  if (hr < h.r * 0.8) p.life = 0;
                }
              }
              const nx = p.x + vx;
              const ny = p.y + vy;
              ctx.moveTo(p.x, p.y);
              ctx.lineTo(nx, ny);
              p.x = nx;
              p.y = ny;
              p.life -= 1;
              if (p.life <= 0 || nx < -20 || ny < -20 || nx > width + 20 || ny > height + 20) settle(p, heartX, heartY);
            }
            ctx.stroke();
          }
        }

        // The black holes themselves: a dark middle, a bright ring turning about it.
        for (const h of holes) {
          ctx.globalCompositeOperation = "source-over";
          const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.r * 1.7);
          g.addColorStop(0, `rgba(0, 0, 0, ${0.96 * live})`);
          g.addColorStop(0.55, `rgba(0, 0, 0, ${0.9 * live})`);
          g.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.fillRect(h.x - h.r * 2, h.y - h.r * 2, h.r * 4, h.r * 4);
          ctx.globalCompositeOperation = "lighter";
          // The thin bright edge where light circles the hole.
          ctx.globalAlpha = 0.85 * live;
          ctx.strokeStyle = "#ffe2c4";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(h.x, h.y, h.r * 0.95, 0, TAU);
          ctx.stroke();
          ctx.globalAlpha = 0.25 * live;
          ctx.lineWidth = 5;
          ctx.strokeStyle = "#ff8a5c";
          ctx.beginPath();
          ctx.arc(h.x, h.y, h.r * 1.05, 0, TAU);
          ctx.stroke();
          // A flat disc of glowing matter turning about it, dashed so it is seen to turn.
          const spin = seconds * (0.5 + h.minutes / 60);
          ctx.setLineDash([h.r * 0.5, h.r * 0.25]);
          ctx.lineDashOffset = -spin * h.r;
          ctx.globalAlpha = 0.32 * live;
          ctx.strokeStyle = "#ffb27a";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(h.x, h.y, h.r * 2.1, h.r * 0.34, -0.28, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.lineDashOffset = 0;
          if (h.minutes >= 1) text(`waiting ${Math.round(h.minutes)} min`, h.x, h.y + h.r + 16, { size: 12, weight: 600, alpha: 0.75 * live, color: "#ffc9a6" });
        }

        // Comets: from a technician to the job they are on their way to.
        for (const c of place.comets || []) {
          const [ax, ay] = d.toKm(c.from.lat, c.from.lng);
          const [bx, by] = d.toKm(c.to.lat, c.to.lng);
          const a = { x: sx(ax), y: sy(ay) };
          const b = { x: sx(bx), y: sy(by) };
          const length = Math.hypot(b.x - a.x, b.y - a.y);
          if (length < 3) continue;
          ctx.globalAlpha = 0.14 * live;
          ctx.strokeStyle = "#8fb4ff";
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 6]);
          ctx.beginPath();
          for (let i = 0; i <= 24; i += 1) {
            const p = arcAt(a, b, i / 24);
            if (i) ctx.lineTo(p.x, p.y);
            else ctx.moveTo(p.x, p.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          // Light running along the way, with a tail.
          const pace = 2.6;
          for (let k = 0; k < 4; k += 1) {
            const t = ((seconds / pace + k / 4 + c.seed) % 1 + 1) % 1;
            const head = arcAt(a, b, t);
            const tail = arcAt(a, b, Math.max(0, t - 0.08));
            const g = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
            g.addColorStop(0, "rgba(140, 180, 255, 0)");
            g.addColorStop(1, "rgba(220, 235, 255, 0.95)");
            ctx.globalAlpha = live * Math.sin(t * Math.PI);
            ctx.strokeStyle = g;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(tail.x, tail.y);
            ctx.lineTo(head.x, head.y);
            ctx.stroke();
          }
          // Where they are going: a star that waits for them.
          const wait = 0.6 + 0.4 * Math.sin(seconds * 3 + c.seed * 9);
          ctx.globalAlpha = live;
          ctx.strokeStyle = "#cfe0ff";
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(b.x, b.y, 6 + wait * 3, 0, TAU);
          ctx.stroke();
        }

        // A flare where a technician has just arrived or finished; it settles into a steady star.
        for (const f of place.flares || []) {
          const age = (wall - f.at) / 1000;
          if (age < 0 || age > 90) continue;
          const [kx, ky] = d.toKm(f.lat, f.lng);
          const x = sx(kx);
          const y = sy(ky);
          const burst = clamp(1 - age / 6, 0, 1);
          const r = 8 + (1 - burst) * 50;
          if (burst > 0) {
            const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6);
            g.addColorStop(0, `rgba(255, 236, 190, ${0.7 * burst})`);
            g.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.globalAlpha = live;
            ctx.fillStyle = g;
            ctx.fillRect(x - r * 1.6, y - r * 1.6, r * 3.2, r * 3.2);
            ctx.strokeStyle = f.done ? "#ffe39a" : "#9fffd6";
            ctx.lineWidth = 2;
            ctx.globalAlpha = burst * live;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, TAU);
            ctx.stroke();
          }
          ctx.globalAlpha = live * clamp(1 - age / 90, 0, 1) * 0.9;
          ctx.fillStyle = f.done ? "#ffe9b8" : "#c9ffe9";
          ctx.beginPath();
          ctx.arc(x, y, 2.6, 0, TAU);
          ctx.fill();
        }

        for (const l of lights) {
          if (l.x < -60 || l.y < -60 || l.x > width + 60 || l.y > height + 60) continue;
          // A small glow and a clear dot in the technician's colour, so a crowd of them at a base stays a set of dots and not one white blaze.
          const faint = l.quiet ? 0.3 : 1;
          ctx.globalAlpha = (0.55 + 0.25 * Math.sin(seconds * 1.6 + l.x)) * live * faint;
          ctx.drawImage(l.job ? techGlow.job : techGlow.free, l.x - 22, l.y - 22, 44, 44);
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = live * (l.quiet ? 0.45 : 1);
          ctx.fillStyle = l.job ? "#8fb8ff" : "#7dffc4";
          ctx.beginPath();
          ctx.arc(l.x, l.y, 4.2, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = "rgba(9, 5, 19, 0.9)";
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.globalCompositeOperation = "lighter";
        }
        for (const c of calls) {
          for (const ring of [0, 0.5]) {
            const t = (seconds * 0.6 + ring) % 1;
            ctx.globalAlpha = (1 - t) * 0.9 * live;
            ctx.strokeStyle = "#ff4d4d";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(c.x, c.y, 6 + t * 44, 0, TAU);
            ctx.stroke();
          }
          ctx.globalAlpha = live;
          ctx.fillStyle = "#ff6b6b";
          ctx.beginPath();
          ctx.arc(c.x, c.y, 4.5, 0, TAU);
          ctx.fill();
          text("SOS", c.x, c.y - 20, { size: 13, weight: 700, alpha: 0.9 * live, color: "#ff8a8a" });
        }

        // The towns' names, over the stars so they stay readable.
        drawPlaceNames(ctx, { code: place.code, toKm: d.toKm, sx, sy, scale, show: breath, width, height });
        ctx.globalCompositeOperation = "lighter";

        // In the next-hour chapter, the likeliest place is named as such (an estimate, as the key says).
        if (mist.length && focus.mist > 0.5 && replay < 0) {
          const [kx, ky] = d.toKm(mist[0].lat, mist[0].lng);
          const x = sx(kx);
          const y = sy(ky);
          if (x > 40 && y > 40 && x < width - 40 && y < height - 40) {
            const a = (focus.mist - 0.5) * 2 * breath * (1 - held);
            const ring = 22;
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = a * 0.9;
            ctx.strokeStyle = "#efe8ff";
            ctx.lineWidth = 1.4;
            ctx.setLineDash([3, 4]);
            ctx.beginPath();
            ctx.arc(x, y, ring, 0, TAU);
            ctx.stroke();
            ctx.setLineDash([]);
            // The words stand out in the dark, away from the busy middle, joined by a short line.
            let ux = x - heartX;
            let uy = y - heartY;
            const far = Math.hypot(ux, uy);
            if (far < 1) {
              ux = 0.8;
              uy = -0.6;
            } else {
              ux /= far;
              uy /= far;
            }
            const side = ux >= 0 ? 1 : -1;
            // Kept clear of the key on the left and the figures along the bottom.
            const lx = clamp(x + ux * (ring + 70) + side * 20, 440, width - 300);
            const ly = clamp(y + uy * (ring + 70), 150, height - 240);
            ctx.beginPath();
            ctx.moveTo(x + ux * ring, y + uy * ring);
            ctx.lineTo(lx - side * 8, ly);
            ctx.stroke();
            text("likeliest next hour", lx, ly, { size: 15, weight: 600, alpha: a, color: "#f1ecff", align: side > 0 ? "left" : "right" });
            ctx.globalCompositeOperation = "lighter";
          }
        }

        // The supernova: a flash at the heart, rays, and the ring of light going out.
        if (nova >= 0) {
          const flash = Math.exp(-nova * 1.1);
          const r = Math.max(width, height);
          const g = ctx.createRadialGradient(heartX, heartY, 0, heartX, heartY, r * 0.5);
          g.addColorStop(0, `rgba(255, 244, 220, ${0.9 * flash})`);
          g.addColorStop(0.25, `rgba(255, 120, 110, ${0.35 * flash})`);
          g.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, width, height);
          const fade = clamp(1 - nova / MOMENT_SECONDS.supernova, 0, 1);
          ctx.strokeStyle = "#ffd6c8";
          for (let i = 0; i < 36; i += 1) {
            const a = (i / 36) * TAU + nova * 0.05;
            const inner = shock * 0.4;
            const outer = shock * (0.9 + 0.25 * Math.sin(i * 7.3));
            ctx.globalAlpha = 0.25 * fade;
            ctx.lineWidth = 1 + (i % 3);
            ctx.beginPath();
            ctx.moveTo(heartX + Math.cos(a) * inner, heartY + Math.sin(a) * inner);
            ctx.lineTo(heartX + Math.cos(a) * outer, heartY + Math.sin(a) * outer);
            ctx.stroke();
          }
          for (const k of [0, 0.06]) {
            ctx.globalAlpha = 0.6 * fade;
            ctx.strokeStyle = k ? "#ff6a5c" : "#fff1dc";
            ctx.lineWidth = k ? 6 : 2.5;
            ctx.beginPath();
            ctx.arc(heartX, heartY, Math.max(1, shock * (1 - k)), 0, TAU);
            ctx.stroke();
          }
        }

        // The telescope's circle, and how many of the year's jobs are inside it.
        if (looking && aimKm) {
          const x = sx(aimKm[0]);
          const y = sy(aimKm[1]);
          const r = looking.km * scale;
          ctx.globalAlpha = 0.75;
          ctx.strokeStyle = "#e9e6ff";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.stroke();
          for (let i = 0; i < 4; i += 1) {
            const a = (i / 4) * TAU;
            ctx.beginPath();
            ctx.moveTo(x + Math.cos(a) * (r - 10), y + Math.sin(a) * (r - 10));
            ctx.lineTo(x + Math.cos(a) * (r + 10), y + Math.sin(a) * (r + 10));
            ctx.stroke();
          }
          if (cam.countFor !== `${aimKm[0].toFixed(2)},${aimKm[1].toFixed(2)},${looking.km}`) {
            cam.countFor = `${aimKm[0].toFixed(2)},${aimKm[1].toFixed(2)},${looking.km}`;
            let inside = 0;
            for (const s of d.stars) if (Math.hypot(s.x - aimKm[0], s.y - aimKm[1]) <= looking.km) inside += 1;
            cam.inside = inside;
          }
          const words = `${fmt(cam.inside || 0)} ${d.stars.length < STAR_LIMIT ? "jobs" : "stars"} in the last year within ${looking.km < 10 ? looking.km.toFixed(1) : Math.round(looking.km)} km`;
          text(words, x, y + r + 26, { size: 17, alpha: 0.95 });
          text("Pointed from a phone", x, y + r + 48, { size: 13, weight: 500, alpha: 0.6 });
        }
      }
    };

    // The wall is left on for days: a fault in one frame is reported once and the
    // next frame is still asked for, so the room never freezes.
    let told = false;
    // The frame clock: every few seconds it looks at how evenly frames came, and
    // steps the quality down when the screen falls behind, or tries a step up
    // after a while when it has kept up. `quickest` is the screen's own pace
    // (60, 120 or 50 a second), learnt from the shortest gaps seen.
    const clock = { last: 0, drawn: 0, sum: 0, count: 0, gaps: [], since: performance.now(), quickest: Infinity, upAt: performance.now() + 60000, wait: 60000, triedUpAt: 0 };
    const setLevel = (next, now) => {
      if (next === level) return;
      const up = next < level;
      level = next;
      size();
      Object.assign(clock, { sum: 0, count: 0, gaps: [], since: now });
      if (up) clock.triedUpAt = now;
    };
    const judge = (now) => {
      if (now - clock.since < 2500 || clock.count < 20) return;
      const mean = clock.sum / clock.count;
      if (clock.gaps.length >= 20) {
        // The screen's pace: the quicker end of the gaps (not the single quickest, which can be a hiccup).
        clock.gaps.sort((a, b) => a - b);
        // Sixty a second is smooth enough: a faster screen is not asked to keep its own pace.
        clock.quickest = Math.min(clock.quickest, Math.max(1000 / 60, clock.gaps[Math.floor(clock.gaps.length * 0.1)]));
      }
      if (!Number.isFinite(clock.quickest)) clock.quickest = 1000 / 60;
      const pace = QUALITY[level].fps < 60 ? Math.max(clock.quickest, 1000 / QUALITY[level].fps) : clock.quickest;
      const behind = mean > pace * 1.35 + 2;
      if (behind && level < QUALITY.length - 1) {
        // A step up that did not hold: wait twice as long before trying again (up to 15 minutes).
        if (clock.triedUpAt && now - clock.triedUpAt < 12000) clock.wait = Math.min(clock.wait * 2, 900000);
        clock.triedUpAt = 0;
        clock.upAt = now + clock.wait;
        setLevel(level + 1, now);
        return;
      }
      if (!behind && level > 0 && now >= clock.upAt) {
        clock.upAt = now + clock.wait;
        setLevel(level - 1, now);
        return;
      }
      Object.assign(clock, { sum: 0, count: 0, gaps: [], since: now });
    };
    const loop = (now) => {
      frame = requestAnimationFrame(loop);
      const gap = now - clock.last;
      clock.last = now;
      // A frame rate cap on the lowest step: skip frames that come too soon.
      const cap = QUALITY[level].fps;
      if (cap < 60 && now - clock.drawn < 1000 / cap - 4) return;
      const drawnGap = now - clock.drawn;
      clock.drawn = now;
      // Counted for the speed check; a plain property, so the page's styles are not touched each frame.
      canvas.wallFrames = (canvas.wallFrames || 0) + 1;
      // Gaps from a hidden tab or a pause are not the screen's pace.
      if (!document.hidden && drawnGap > 0 && drawnGap < 250) {
        if (cap >= 60 && gap > 0 && gap < 250) clock.gaps.push(gap);
        clock.sum += drawnGap;
        clock.count += 1;
      }
      try {
        draw(now);
      } catch (e) {
        if (!told) console.error("Wall drawing:", e);
        told = true;
      }
      judge(now);
    };

    if (still) {
      // No motion wanted: one finished picture, drawn again when the figures or the chapter change.
      const timer = setInterval(() => draw(performance.now()), 15000);
      redraw.current = () => draw(performance.now());
      draw(performance.now());
      return () => {
        clearInterval(timer);
        redraw.current = null;
        window.removeEventListener("resize", size);
      };
    }
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", size);
    };
  }, []);

  return <canvas ref={canvasRef} className="wall-cosmos" aria-hidden="true" />;
}

export default WallCosmos;
