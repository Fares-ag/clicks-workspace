// Scene 6: where next. One map, one camera: Doha (live), New Cairo, Abu Dhabi,
// then back out. The outlines come from scripts/gen-map.mjs (src/mapData.json)
// and are painted in Sanad RSA colours: red for the live market, amber for the
// two launches, white for what comes after them (the academy in Jordan,
// North Riyadh).
import React from "react";
import M from "./mapData.json";
import { asset } from "./assets.js";
import { LOGO } from "./parts.jsx";
import { rise, pop, show, hide } from "./motion.js";

// Camera positions on the map sheet: centre and width. Height follows 16:9.
const WIDE = { cx: 2480, cy: 1470, w: 3050 };
const DOHA = { cx: 3230, cy: 1560, w: 820 };
const EGYPT = { cx: 1560, cy: 1270, w: 1560 };
const UAE = { cx: 3440, cy: 1640, w: 980 };

const viewBox = (v) => {
  const h = (v.w * 9) / 16;
  return `${v.cx - v.w / 2} ${v.cy - h / 2} ${v.w} ${h}`;
};

const country = (name) => M.countries.find((c) => c.name === name).d;

function arc(a, b, lift) {
  const [x1, y1] = M.points[a];
  const [x2, y2] = M.points[b];
  return `M${x1} ${y1} Q${(x1 + x2) / 2} ${(y1 + y2) / 2 - lift} ${x2} ${y2}`;
}

/** A label pinned to a city; dx/dy keep it clear of the pin and the coast. */
function Place({ city, dx, dy, name, className = "", title, line }) {
  return (
    <div className={`place ${className} ${name}`} data-city={city} data-dx={dx} data-dy={dy}>
      <b>{title}</b>
      <span>
        <i />
        {line}
      </span>
    </div>
  );
}

function MapScene() {
  return (
    <>
      <div className="map">
        <svg viewBox={viewBox(WIDE)} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          {M.countries.map((c) => (
            <path key={c.name} d={c.d} />
          ))}
          <path className="faint jo hid" d={country("Jordan")} />
          <path className="faint sa hid" d={country("Saudi Arabia")} />
          <path className="next eg hid" d={country("Egypt")} />
          <path className="next ae hid" d={country("United Arab Emirates")} />
          <path className="qa" d={country("Qatar")} />
          <path className="route r1 hid" d={arc("doha", "cairo", 420)} />
          <path className="route r2 hid" d={arc("doha", "abudhabi", 110)} />
        </svg>
      </div>
      <div className="shade" />
      <div className="shade deep hid" />

      <div className="pin soon p-amman" data-city="amman" />
      <div className="pin small p-riyadh" data-city="riyadh" />
      <div className="pin launch p-cairo" data-city="cairo" />
      <div className="pin launch p-ad" data-city="abudhabi" />
      <div className="pin live p-doha" data-city="doha" />

      <Place city="doha" dx={44} dy={-52} name="l-doha" title="Doha" line="Qatar · Live" />
      <Place city="cairo" dx={-390} dy={-52} name="l-cairo" className="launch" title="New Cairo" line="Egypt · November 2026" />
      <Place city="abudhabi" dx={44} dy={-52} name="l-ad" className="launch" title="Abu Dhabi" line="UAE · December 2026" />
      <Place city="doha" dx={34} dy={-112} name="m-doha-a" className="mini" title="Doha" line="Live" />
      <Place city="doha" dx={-66} dy={-122} name="m-doha-b" className="mini" title="Doha" line="Live" />
      <Place city="cairo" dx={-84} dy={-96} name="m-cairo" className="launch mini" title="New Cairo" line="November 2026" />
      <Place city="abudhabi" dx={30} dy={8} name="m-ad" className="launch mini" title="Abu Dhabi" line="December 2026" />
      <Place city="amman" dx={30} dy={-34} name="m-academy" className="soon mini" title="Sanad Academy" line="Jordan · Soon" />
      <Place city="riyadh" dx={-262} dy={-34} name="m-riyadh" className="plan mini" title="North Riyadh" line="Saudi Arabia · Planned" />

      <div className="mapcap c1">
        Live in Doha.<small>Qatar, since July 2025.</small>
      </div>
      <div className="mapcap c2">Egypt, November 2026.</div>
      <div className="mapcap c3">UAE, December 2026.</div>

      <div className="end">
        <img src={asset(LOGO)} alt="Sanad RSA" />
        <b>Seed round opens February.</b>
        <span>info@sanad-rsa.com &nbsp;·&nbsp; sanad-rsa.com &nbsp;·&nbsp; +974 3162 2541</span>
      </div>
    </>
  );
}

export const mapBeat = {
  id: "where",
  scene: 6,
  dur: 22,
  play: 15.5,
  cls: "map-beat",
  // Stops for the arrow keys inside this one continuous scene.
  marks: [
    { id: "where-doha", at: 0 },
    { id: "where-egypt", at: 5 },
    { id: "where-uae", at: 10 },
    { id: "where-end", at: 15 },
  ],
  render: () => <MapScene />,
  build: (tl, q) => {
    const svg = q("svg")[0];
    const pinned = q("[data-city]");
    const view = { ...WIDE };

    // Moves the camera, and keeps every pin and label on its city.
    const apply = () => {
      const vh = (view.w * 9) / 16;
      const vx = view.cx - view.w / 2;
      const vy = view.cy - vh / 2;
      svg.setAttribute("viewBox", `${vx} ${vy} ${view.w} ${vh}`);
      for (const el of pinned) {
        const [px, py] = M.points[el.dataset.city];
        el.style.left = ((px - vx) / view.w) * 1920 + Number(el.dataset.dx || 0) + "px";
        el.style.top = ((py - vy) / vh) * 1080 + Number(el.dataset.dy || 0) + "px";
      }
    };
    apply();
    const fly = (to, at, duration) =>
      tl.to(view, { ...to, duration, ease: "power2.inOut", onUpdate: apply }, at);

    // Doha: live.
    fly(DOHA, 0.3, 2.4);
    pop(tl, q(".p-doha"), 2.3);
    rise(tl, q(".l-doha"), 2.6, { y: 14 });
    rise(tl, q(".c1"), 2.7);
    hide(tl, [...q(".c1"), ...q(".l-doha")], 4.6);

    // Egypt: New Cairo, November 2026.
    fly(EGYPT, 5.0, 2.4);
    show(tl, q(".r1"), 5.6, { duration: 1.2 });
    show(tl, q(".eg"), 6.2, { duration: 0.9 });
    pop(tl, q(".p-cairo"), 7.1);
    rise(tl, q(".l-cairo"), 7.4, { y: 14 });
    rise(tl, q(".c2"), 7.5);
    hide(tl, [...q(".c2"), ...q(".l-cairo")], 9.6);

    // UAE: Abu Dhabi, December 2026.
    fly(UAE, 10.0, 2.4);
    show(tl, q(".r2"), 10.8, { duration: 1.0 });
    show(tl, q(".ae"), 11.3, { duration: 0.9 });
    pop(tl, q(".p-ad"), 12.1);
    rise(tl, [...q(".l-ad"), ...q(".m-doha-a")], 12.4, { y: 14 });
    rise(tl, q(".c3"), 12.5);
    hide(tl, [...q(".c3"), ...q(".l-ad"), ...q(".m-doha-a")], 14.6);

    // Pull back: the footprint, then the one calendar line.
    fly(WIDE, 15.0, 2.6);
    show(tl, [...q(".jo"), ...q(".sa")], 16.2, { duration: 1.0 });
    pop(tl, [...q(".p-amman"), ...q(".p-riyadh")], 16.8);
    show(tl, q(".shade.deep"), 16.4, { duration: 1.2 });
    rise(tl, [...q(".m-cairo"), ...q(".m-doha-b"), ...q(".m-ad")], 17.3, { y: 12, stagger: 0.15 });
    // Then what follows them: the academy in Jordan, and North Riyadh.
    rise(tl, [...q(".m-academy"), ...q(".m-riyadh")], 18.0, { y: 12, stagger: 0.4 });
    rise(tl, q(".end img"), 19.0, { y: 20 });
    rise(tl, q(".end b"), 19.5, { y: 20 });
    rise(tl, q(".end span"), 20.0, { y: 14 });
  },
};
