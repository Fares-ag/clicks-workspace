// Turns the world-atlas country outlines into SVG paths for the film's map:
// one Mercator sheet covering Egypt to the UAE, plus where the cities fall on it.
// Run with `npm run map`; the result (src/mapData.json) is kept in the folder,
// so this only needs running again if the cities or the area change.
import { readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";
import { geoMercator, geoPath, geoCentroid, geoArea } from "d3-geo";

const world = JSON.parse(
  readFileSync(new URL("../node_modules/world-atlas/countries-10m.json", import.meta.url)),
);
const all = feature(world, world.objects.countries).features;

const W = 4800;
const H = 3000;
// Corners of the sheet: west of Egypt to east of Oman, Yemen to Turkey.
const frame = {
  type: "Feature",
  geometry: {
    type: "MultiPoint",
    coordinates: [
      [21, 10],
      [63, 40],
    ],
  },
};
const projection = geoMercator().fitExtent(
  [
    [0, 0],
    [W, H],
  ],
  frame,
);
// Nothing is drawn far outside the sheet; without this a country that lies
// elsewhere on the globe can come out as one shape covering everything.
projection.clipExtent([
  [-60, -60],
  [W + 60, H + 60],
]);
const path = geoPath(projection);

const countries = [];
for (const f of all) {
  const [lon, lat] = geoCentroid(f);
  if (lon < 8 || lon > 76 || lat < -2 || lat > 50) continue;
  // One outline in the 10m set (the Maldives) is wound the wrong way round and
  // reads as "everything except these islands". Nothing real is that large.
  if (geoArea(f) > 3) continue;
  const d = path(f);
  if (!d) continue;
  // One decimal is plenty at this size and keeps the file small.
  countries.push({
    name: f.properties.name,
    d: d.replace(/(\d+\.\d)\d+/g, "$1"),
  });
}

const cities = {
  doha: [51.531, 25.2854],
  cairo: [31.47, 30.03],
  abudhabi: [54.3773, 24.4539],
  amman: [35.93, 31.95],
  riyadh: [46.7, 24.85],
};
const points = {};
for (const [k, ll] of Object.entries(cities)) {
  points[k] = projection(ll).map((n) => Math.round(n * 10) / 10);
}

writeFileSync(
  new URL("../src/mapData.json", import.meta.url),
  JSON.stringify({ W, H, countries, points }),
);
console.log(countries.length, "countries", points);
