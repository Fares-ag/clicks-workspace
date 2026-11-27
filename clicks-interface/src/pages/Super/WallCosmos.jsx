import React, { useEffect, useRef } from "react";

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
 * Nothing is invented: the places come from the same job map the Map page
 * shows, and the lights from the same live positions.
 */
const KM_PER_LAT = 110.57;
const KM_PER_LNG = 111.32;
const JOURNEY = 140; // seconds for one slow journey in to the city and back out
const NIGHT = "9, 5, 19";
// Up to this many jobs, every job is its own star (see starsOf on the wall).
export const STAR_LIMIT = 20000;
// How many stars the room was first tuned with; more are drawn fainter to match.
const STAR_LOOK = 9000;
const VEIN_PLACES = 150;
const DUST = 1700;
const TAU = Math.PI * 2;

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

/** Turns one country's job map into stars, an outline and a tree of veins. */
function drawingOf(place) {
  const random = seeded(hashOf(place.code));
  const lat0 = place.center.lat;
  const lng0 = place.center.lng;
  const kmPerLng = Math.cos((lat0 * Math.PI) / 180) * KM_PER_LNG;
  const toKm = (lat, lng) => [(lng - lng0) * kmPerLng, -(lat - lat0) * KM_PER_LAT];
  const points = (place.points || []).filter((p) => p.jobs > 0);
  const total = points.reduce((sum, p) => sum + p.jobs, 0) || 1;
  const usual = total / Math.max(1, points.length);

  // One star for each job, while the screen can carry that many; past it, each
  // star stands for the same share of jobs (the caption on the wall says which).
  const oneEach = total <= STAR_LIMIT;
  // More stars, each a little fainter, so the room keeps the same glow.
  const glow = clamp(Math.sqrt(STAR_LOOK / Math.min(total, STAR_LIMIT)), 0.6, 1);
  const stars = [];
  for (const p of points) {
    const [x, y] = toKm(p.lat, p.lng);
    const count = oneEach ? p.jobs : Math.max(1, Math.round((p.jobs * STAR_LIMIT) / total));
    const dense = clamp(p.jobs / (usual * 6), 0, 1);
    for (let i = 0; i < count; i += 1) {
      const pick = random();
      stars.push({
        x: x + bell(random) * 0.6,
        y: y + bell(random) * 0.6,
        light: (0.3 + random() * 0.7) * glow,
        size: 0.7 + random() * 1.2 + dense * 0.5,
        phase: random() * TAU,
        speed: 0.5 + random() * 1.8,
        tone: pick < 0.1 + dense * 0.22 ? 1 : pick > 0.95 ? 2 : 0,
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

  return { code: place.code, toKm, stars, outline, whole, core, veins, deepest, sparks };
}

const along = (v, t) => {
  const u = 1 - t;
  return [u * u * v.a[0] + 2 * u * t * v.mid[0] + t * t * v.b[0], u * u * v.a[1] + 2 * u * t * v.mid[1] + t * t * v.b[1]];
};

function WallCosmos({ places, onShow }) {
  const canvasRef = useRef(null);
  const latest = useRef({ places, onShow });
  latest.current = { places, onShow };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d", { alpha: false });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const random = seeded(99);
    const drawings = new Map();
    let width = 0;
    let height = 0;
    let frame = 0;
    let shown = null;
    const started = performance.now();

    const far = Array.from({ length: 420 }, () => ({ x: random(), y: random(), size: 0.5 + random() * 1.1, light: 0.15 + random() * 0.5, phase: random() * TAU, speed: 0.3 + random() }));
    const dust = Array.from({ length: DUST }, () => ({ x: 0, y: 0, life: 0, warm: random() < 0.16 }));
    const settle = (d, cx, cy) => {
      const close = random() < 0.55;
      d.x = close ? cx + bell(random) * width * 0.2 : random() * width;
      d.y = close ? cy + bell(random) * height * 0.24 : random() * height;
      d.life = 120 + random() * 360;
    };

    const size = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = `rgb(${NIGHT})`;
      ctx.fillRect(0, 0, width, height);
      for (const d of dust) settle(d, width / 2, height / 2);
    };
    size();
    window.addEventListener("resize", size);

    const drawingFor = (place) => {
      const key = `${place.code}:${place.points?.length || 0}:${place.zone ? 1 : 0}`;
      const kept = drawings.get(place.code);
      if (kept && kept.key === key) return kept.drawing;
      const drawing = drawingOf(place);
      drawings.set(place.code, { key, drawing });
      return drawing;
    };

    const draw = (now) => {
      const seconds = (now - started) / 1000;
      const list = latest.current.places || [];
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(${NIGHT}, ${still ? 1 : 0.17})`;
      ctx.fillRect(0, 0, width, height);

      // The far sky, always there.
      ctx.fillStyle = "#cfd6ff";
      for (const s of far) {
        ctx.globalAlpha = s.light * (0.55 + 0.45 * Math.sin(seconds * s.speed + s.phase)) * 0.5;
        ctx.fillRect(s.x * width, s.y * height, s.size, s.size);
      }

      if (list.length) {
        const turn = Math.floor(seconds / JOURNEY);
        const place = list[turn % list.length];
        if (shown !== place.code) {
          shown = place.code;
          latest.current.onShow?.(place.code);
        }
        const d = drawingFor(place);
        const inJourney = still ? JOURNEY * 0.5 : seconds % JOURNEY;
        // More of the journey is spent near the city than far from it.
        const closeness = Math.pow(0.5 - 0.5 * Math.cos((inJourney / JOURNEY) * TAU), 0.55);
        const eased = closeness * closeness * (3 - 2 * closeness);
        const fit = (box, room) => (height * room) / Math.max(box.y2 - box.y1, ((box.x2 - box.x1) * height) / width, 16);
        const scale = Math.exp(mix(Math.log(fit(d.whole, 0.8)), Math.log(fit(d.core, 0.7)), eased));
        const lookX = mix((d.whole.x1 + d.whole.x2) / 2, (d.core.x1 + d.core.x2) / 2, eased);
        const lookY = mix((d.whole.y1 + d.whole.y2) / 2, (d.core.y1 + d.core.y2) / 2, eased);
        const sx = (x) => width / 2 + (x - lookX) * scale;
        const sy = (y) => height * 0.47 + (y - lookY) * scale;
        // Everything fades in at the start of a journey and out at its end, so the loop has no seam.
        const breath = still ? 1 : clamp(inJourney / 5, 0, 1) * clamp((JOURNEY - inJourney) / 5, 0, 1);

        ctx.globalCompositeOperation = "lighter";

        // The country's edge, as a line of faint light.
        if (d.outline.length > 2) {
          ctx.globalAlpha = 0.1 * breath;
          ctx.strokeStyle = "#b7a3ff";
          ctx.lineWidth = 1.2;
          ctx.setLineDash([2, 7]);
          ctx.beginPath();
          d.outline.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
          ctx.closePath();
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Every job a star.
        const grow = 0.75 + eased * 0.85;
        // Far away the stars crowd together, so each one is dimmer.
        const dim = 0.1 + eased * 0.26;
        let tone = -1;
        for (const s of d.stars) {
          const x = sx(s.x);
          const y = sy(s.y);
          if (x < -4 || y < -4 || x > width + 4 || y > height + 4) continue;
          if (s.tone !== tone) {
            tone = s.tone;
            ctx.fillStyle = tone === 1 ? "#ffe6c4" : tone === 2 ? "#ff8f7c" : "#dfe6ff";
          }
          ctx.globalAlpha = s.light * (0.5 + 0.5 * Math.sin(seconds * s.speed + s.phase)) * dim * breath;
          const side = s.size * grow;
          if (side < 1.5) ctx.fillRect(x, y, side, side);
          else {
            ctx.beginPath();
            ctx.arc(x, y, side * 0.56, 0, TAU);
            ctx.fill();
          }
        }

        // The veins, growing out from the busiest place.
        const reach = still ? d.deepest + 1 : clamp(inJourney / 16, 0, 1) * (d.deepest + 1);
        const pulse = 0.82 + 0.18 * Math.sin(seconds * 0.8);
        ctx.lineCap = "round";
        for (const pass of [0, 1]) {
          ctx.strokeStyle = pass === 0 ? "#ff2f3d" : "#ff8a70";
          for (const v of d.veins) {
            const open = clamp(reach - v.depth, 0, 1);
            if (open <= 0) continue;
            const end = along(v, open);
            const bend = open < 1 ? [mix(v.a[0], v.mid[0], open), mix(v.a[1], v.mid[1], open)] : v.mid;
            ctx.globalAlpha = (pass === 0 ? 0.05 : 0.2) * breath * pulse;
            ctx.lineWidth = Math.max(0.6, v.width * (0.6 + eased * 0.9)) * (pass === 0 ? 5 : 1);
            ctx.beginPath();
            ctx.moveTo(sx(v.a[0]), sy(v.a[1]));
            ctx.quadraticCurveTo(sx(bend[0]), sy(bend[1]), sx(end[0]), sy(end[1]));
            ctx.stroke();
          }
        }

        // Sparks run out along the veins.
        if (!still && reach > d.deepest) {
          ctx.fillStyle = "#ffd2c4";
          for (const spark of d.sparks) {
            let left = ((seconds - spark.start) * spark.pace) % (spark.length + 14);
            if (left < 0 || left > spark.length) continue;
            for (const i of spark.way) {
              const v = d.veins[i];
              if (left <= v.length) {
                const [x, y] = along(v, left / v.length);
                ctx.globalAlpha = 0.85 * breath;
                ctx.beginPath();
                ctx.arc(sx(x), sy(y), 1.7, 0, TAU);
                ctx.fill();
                break;
              }
              left -= v.length;
            }
          }
        }

        // Technicians online now, and SOS waiting.
        // A technician whose phone has not been heard from for five minutes is drawn faint, where it was last.
        const lights = (place.technicians || []).map((t) => ({ at: d.toKm(t.lat, t.lng), job: t.status === "On Job", quiet: t.stale })).map((t) => ({ x: sx(t.at[0]), y: sy(t.at[1]), job: t.job, quiet: t.quiet }));
        const calls = (place.sos || []).map((s) => d.toKm(s.lat, s.lng)).map(([x, y]) => ({ x: sx(x), y: sy(y) }));

        // Dust in the current: it turns about the heart of the city and curls round each technician.
        const heartX = sx((d.core.x1 + d.core.x2) / 2);
        const heartY = sy((d.core.y1 + d.core.y2) / 2);
        if (!still) {
          for (const warm of [false, true]) {
            ctx.globalAlpha = (warm ? 0.36 : 0.27) * breath;
            ctx.strokeStyle = warm ? "#ff7d6a" : "#c9d6ff";
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (const p of dust) {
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
                  const pull = 46 / (Math.sqrt(lr) + 22);
                  vx += (-ly / Math.sqrt(lr)) * pull;
                  vy += (lx / Math.sqrt(lr)) * pull;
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

        for (const l of lights) {
          if (l.x < -60 || l.y < -60 || l.x > width + 60 || l.y > height + 60) continue;
          const glow = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, 34);
          glow.addColorStop(0, l.job ? "rgba(120, 170, 255, 0.5)" : "rgba(120, 255, 196, 0.5)");
          glow.addColorStop(1, "rgba(0, 0, 0, 0)");
          const faint = l.quiet ? 0.3 : 1;
          ctx.globalAlpha = (0.55 + 0.25 * Math.sin(seconds * 1.6 + l.x)) * breath * faint;
          ctx.fillStyle = glow;
          ctx.fillRect(l.x - 34, l.y - 34, 68, 68);
          ctx.globalAlpha = breath * (l.quiet ? 0.45 : 1);
          ctx.fillStyle = l.job ? "#cfe0ff" : "#d6ffec";
          ctx.beginPath();
          ctx.arc(l.x, l.y, 3.2, 0, TAU);
          ctx.fill();
        }
        for (const c of calls) {
          for (const ring of [0, 0.5]) {
            const t = (seconds * 0.6 + ring) % 1;
            ctx.globalAlpha = (1 - t) * 0.9 * breath;
            ctx.strokeStyle = "#ff4d4d";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(c.x, c.y, 6 + t * 44, 0, TAU);
            ctx.stroke();
          }
          ctx.globalAlpha = breath;
          ctx.fillStyle = "#ff6b6b";
          ctx.beginPath();
          ctx.arc(c.x, c.y, 4.5, 0, TAU);
          ctx.fill();
        }
      }

      if (!still) frame = requestAnimationFrame(draw);
    };

    if (still) {
      // No motion wanted: one finished picture, drawn again when the figures change.
      const timer = setInterval(() => draw(performance.now()), 15000);
      draw(performance.now());
      return () => {
        clearInterval(timer);
        window.removeEventListener("resize", size);
      };
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", size);
    };
  }, []);

  return <canvas ref={canvasRef} className="wall-cosmos" aria-hidden="true" />;
}

export default WallCosmos;
