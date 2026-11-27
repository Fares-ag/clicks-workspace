import React, { useMemo } from "react";

/**
 * The room behind the wall screen: a travel-poster view of the city at the
 * hour it really is there, with the business moving in it.
 *
 *  - The sky, and the sun or moon on its arc, follow the country's own clock.
 *  - Every truck on the road is a technician online now: a green lamp for
 *    free, a blue beacon and a car on the bed for one on a job.
 *  - Every lit window in the skyline is a job completed today.
 *  - Every car stopped at the roadside with a red triangle is an SOS waiting.
 *
 * Nothing here is decoration pretending to be data: the counts are the same
 * ones the panels show, and the caption on the screen says what each means.
 */
const HORIZON = 690;

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Which light the sky wears, from the hour of the day (0 to 24). */
export function phaseOf(hour) {
  if (hour >= 5 && hour < 6.5) return "dawn";
  if (hour >= 6.5 && hour < 15.5) return "day";
  if (hour >= 15.5 && hour < 17) return "golden";
  if (hour >= 17 && hour < 18) return "dusk";
  return "night";
}

/** Where the sun (by day) or the moon (by night) stands on its arc. */
function orbAt(hour) {
  const byDay = hour >= 5.5 && hour < 17.5;
  const along = byDay ? (hour - 5.5) / 12 : ((hour - 17.5 + 24) % 24) / 12;
  return { byDay, x: 470 + along * 980, y: HORIZON - 30 - Math.sin(Math.PI * along) * 300 };
}

function buildCity() {
  const random = seeded(27112026);
  const buildings = [];
  const windows = [];
  const add = (x, width, height, top) => {
    buildings.push({ x, width, height, top });
    const columns = Math.floor((width - 8) / 9);
    const rows = Math.floor((height - 14) / 12);
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < columns; c += 1) windows.push({ x: x + 5 + c * 9, y: HORIZON - height + 9 + r * 12, order: random() });
  };
  // Low town either side, the towers in the middle.
  let x = 150;
  while (x < 600) {
    const width = 30 + random() * 46;
    add(x, width, 18 + random() * 34, "flat");
    x += width + 3 + random() * 14;
  }
  x = 610;
  while (x < 1330) {
    const width = 28 + random() * 34;
    const middle = 1 - Math.min(1, Math.abs(x - 970) / 380);
    const height = 54 + middle * 150 + random() * 70;
    const kind = random();
    add(x, width, height, kind < 0.18 ? "spire" : kind < 0.32 ? "dome" : kind < 0.46 ? "slope" : "flat");
    x += width + 2 + random() * 8;
  }
  while (x < 1780) {
    const width = 30 + random() * 46;
    add(x, width, 18 + random() * 36, "flat");
    x += width + 3 + random() * 14;
  }
  windows.sort((a, b) => a.order - b.order);
  return { buildings, windows };
}

const CITY = buildCity();

const STARS = (() => {
  const random = seeded(77);
  return Array.from({ length: 54 }, () => ({ x: 40 + random() * 1840, y: 150 + random() * 420, r: 0.8 + random() * 1.5, wait: random() * 6 }));
})();

const MOTES = (() => {
  const random = seeded(5);
  return Array.from({ length: 18 }, () => ({ x: 470 + random() * 1060, y: 720 + random() * 300, r: 1.6 + random() * 1.8, wait: random() * 9, time: 7 + random() * 7 }));
})();

function duneLine(base, swell, waves, shift) {
  const points = [];
  for (let x = -40; x <= 1960; x += 40) points.push(`${x},${(base - swell * (0.5 + 0.5 * Math.sin((x / 1920) * Math.PI * 2 * waves + shift))).toFixed(1)}`);
  return `M-40,1080 L${points.join(" L")} L1960,1080 Z`;
}

function roofOf({ x, width, height, top }) {
  const y = HORIZON - height;
  if (top === "spire") return <path d={`M${x + width / 2 - 2},${y} L${x + width / 2},${y - 46} L${x + width / 2 + 2},${y} Z`} />;
  if (top === "dome") return <ellipse cx={x + width / 2} cy={y} rx={width / 2} ry={12} />;
  if (top === "slope") return <path d={`M${x},${y} L${x + width},${y - 20} L${x + width},${y} Z`} />;
  return null;
}

function Truck({ onJob }) {
  return (
    <g>
      <polygon className="wall-truck-beam" points="118,20 250,2 250,40 118,32" />
      {onJob && (
        <g className="wall-truck-load">
          <path d="M8,24 L13,15 Q15,11 21,11 L43,11 Q49,11 53,15 L61,19 Q66,20 66,24 Z" />
          <circle cx="21" cy="24" r="5" />
          <circle cx="53" cy="24" r="5" />
        </g>
      )}
      <rect className="wall-truck-body" x="0" y="24" width="80" height="10" rx="2" />
      <path className="wall-truck-body" d="M78,34 L78,10 Q78,6 82,6 L100,6 Q104,6 106,10 L114,22 L118,24 Q120,25 120,28 L120,34 Z" />
      <path className="wall-truck-glass" d="M85,10 L99,10 L107,22 L85,22 Z" />
      <rect className="wall-truck-stripe" x="0" y="29" width="120" height="2.6" />
      <rect className={`wall-truck-lamp${onJob ? " is-job" : ""}`} x="87" y="1" width="10" height="5" rx="2" />
      {[22, 98].map((cx) => (
        <g key={cx}>
          <circle className="wall-truck-tyre" cx={cx} cy="36" r="9" />
          <circle className="wall-truck-hub" cx={cx} cy="36" r="3.6" />
        </g>
      ))}
    </g>
  );
}

function Palm({ x, y, height, lean }) {
  const top = { x: x + lean, y: y - height };
  const frond = (dx, dy, key) => (
    <path key={key} d={`M${top.x},${top.y} Q${top.x + dx * 0.5},${top.y - 34 + dy * 0.2} ${top.x + dx},${top.y + dy}`} />
  );
  return (
    <g className="wall-palm" style={{ transformOrigin: `${x}px ${y}px` }}>
      <path className="wall-palm-trunk" d={`M${x - 7},${y} Q${x + lean * 0.3},${y - height * 0.55} ${top.x - 3},${top.y} L${top.x + 4},${top.y} Q${x + lean * 0.3 + 12},${y - height * 0.5} ${x + 9},${y} Z`} />
      <g className="wall-palm-fronds">
        {[[-120, 44], [-96, -8], [-54, -44], [54, -46], [100, -10], [124, 42], [-70, 78], [72, 80]].map(([dx, dy], i) => frond(dx, dy, i))}
      </g>
    </g>
  );
}

const ROADSIDE = [660, 1210, 930, 1420, 540];

function WallScene({ hour, free = 0, onJob = 0, sos = 0, completed = 0 }) {
  const phase = phaseOf(hour);
  const orb = orbAt(hour);
  const lit = useMemo(() => CITY.windows.slice(0, Math.min(completed, CITY.windows.length)), [completed]);
  // On-job trucks first, so they are still shown if there are more than fit.
  const trucks = useMemo(() => {
    const all = [...Array(onJob).fill(true), ...Array(free).fill(false)].slice(0, 14);
    return all.map((job, i) => {
      const time = 46 + ((i * 17) % 34);
      return { job, far: i % 2 === 1, time, wait: -((i * 13.7 + 5) % time) };
    });
  }, [free, onJob]);

  return (
    <div className="wall-scene" data-phase={phase} aria-hidden="true">
      <svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMax slice">
        <defs>
          <radialGradient id="wall-orb-glow">
            <stop offset="0" stopColor="var(--scene-orb)" stopOpacity="0.75" />
            <stop offset="0.45" stopColor="var(--scene-orb)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--scene-orb)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="wall-beam" x1="0" x2="1">
            <stop offset="0" stopColor="#ffe9a8" stopOpacity="0.85" />
            <stop offset="1" stopColor="#ffe9a8" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="wall-haze" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--scene-low)" stopOpacity="0" />
            <stop offset="1" stopColor="var(--scene-low)" stopOpacity="0.9" />
          </linearGradient>
          <filter id="wall-soft" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>

        <g className="wall-stars">
          {STARS.map((s, i) => (
            <circle key={i} cx={s.x} cy={s.y} r={s.r} style={{ animationDelay: `${s.wait}s` }} />
          ))}
        </g>

        <g className="wall-orb" style={{ transform: `translate(${orb.x}px, ${orb.y}px)` }}>
          <circle className="wall-orb-glow" r="210" fill="url(#wall-orb-glow)" />
          <circle className="wall-orb-disc" r={orb.byDay ? 46 : 36} />
        </g>

        <g className="wall-clouds" filter="url(#wall-soft)">
          {[[210, 250, 1, 210, -30], [330, 180, 0.7, 290, -150], [270, 330, 0.85, 250, -95], [400, 150, 0.55, 340, -230]].map(([y, w, o, time, wait], i) => (
            <g key={i} className="wall-cloud" style={{ animationDuration: `${time}s`, animationDelay: `${wait}s`, opacity: o }}>
              <ellipse cx="0" cy={y} rx={w} ry="26" />
              <ellipse cx={w * 0.35} cy={y - 20} rx={w * 0.5} ry="24" />
              <ellipse cx={-w * 0.4} cy={y - 10} rx={w * 0.4} ry="18" />
            </g>
          ))}
        </g>

        <g className="wall-city">
          {CITY.buildings.map((b, i) => (
            <g key={i}>
              <rect x={b.x} y={HORIZON - b.height} width={b.width} height={b.height + 4} />
              {roofOf(b)}
            </g>
          ))}
        </g>
        <g className="wall-windows">
          {lit.map((w, i) => (
            <rect key={`${w.x}-${w.y}`} className={i % 5 === 0 ? "is-flicker" : undefined} x={w.x} y={w.y} width="5" height="7" style={{ animationDelay: `${(i % 11) * 0.7}s` }} />
          ))}
        </g>
        <rect x="0" y={HORIZON - 120} width="1920" height="124" fill="url(#wall-haze)" />

        <path className="wall-dune wall-dune--far" d={duneLine(HORIZON + 8, 26, 2, 0.6)} />
        <path className="wall-dune wall-dune--mid" d={duneLine(HORIZON + 78, 34, 3, 2.2)} />

        <rect className="wall-road" x="-40" y="848" width="2000" height="84" />
        <line className="wall-road-edge" x1="-40" y1="851" x2="1960" y2="851" />
        <line className="wall-road-edge" x1="-40" y1="929" x2="1960" y2="929" />
        <line className="wall-road-line" x1="-40" y1="890" x2="1960" y2="890" />

        {ROADSIDE.slice(0, Math.min(sos, ROADSIDE.length)).map((x, i) => (
          <g key={x} className="wall-stranded" transform={`translate(${x} 820)`} style={{ "--wait": `${i * 0.3}s` }}>
            <path className="wall-stranded-car" d="M0,26 L6,14 Q8,10 14,10 L44,10 Q50,10 54,14 L64,20 Q70,21 70,26 Z" />
            <circle className="wall-truck-tyre" cx="16" cy="27" r="6" />
            <circle className="wall-truck-tyre" cx="54" cy="27" r="6" />
            <circle className="wall-stranded-blink" cx="68" cy="22" r="3" />
            <circle className="wall-stranded-flare" cx="96" cy="14" r="16" />
            <path className="wall-stranded-sign" d="M96,-2 L112,26 L80,26 Z" />
          </g>
        ))}

        {trucks.filter((t) => t.far).map((t, i) => (
          <g key={`far-${i}`} className="wall-truck is-far" style={{ animationDuration: `${t.time}s`, animationDelay: `${t.wait}s` }}>
            <g transform="translate(0 843) scale(-0.92 0.92)">
              <Truck onJob={t.job} />
            </g>
          </g>
        ))}
        {trucks.filter((t) => !t.far).map((t, i) => (
          <g key={`near-${i}`} className="wall-truck" style={{ animationDuration: `${t.time}s`, animationDelay: `${t.wait}s` }}>
            <g transform="translate(0 876) scale(1.16)">
              <Truck onJob={t.job} />
            </g>
          </g>
        ))}

        <path className="wall-dune wall-dune--near" d={duneLine(1010, 46, 2, 4.1)} />
        <Palm x={520} y={1040} height={330} lean={26} />
        <Palm x={1500} y={1050} height={290} lean={-22} />
        <Palm x={1436} y={1060} height={210} lean={-10} />

        <g className="wall-motes">
          {MOTES.map((m, i) => (
            <circle key={i} cx={m.x} cy={m.y} r={m.r} style={{ animationDelay: `${m.wait}s`, animationDuration: `${m.time}s` }} />
          ))}
        </g>
      </svg>
    </div>
  );
}

export default WallScene;
