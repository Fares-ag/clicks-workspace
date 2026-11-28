/**
 * The colour of the wall's sky, from where the sun really is over the country
 * right now: deep night, a violet dusk, a warm glow low on the side the sun
 * sets or rises, and a dark blue by day. The galaxy always stays dark enough
 * to read; the sky only tints it.
 */
const RAD = Math.PI / 180;

/** The sun's height above the horizon and its bearing from north, in degrees. */
export function sunAt(date, lat, lng) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = (date.getTime() - start) / 86400000;
  const hoursUtc = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const declination = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10)) * RAD;
  const b = ((2 * Math.PI) / 364) * (dayOfYear - 81);
  const equationMinutes = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const solarHours = hoursUtc + lng / 15 + equationMinutes / 60;
  const hourAngle = (solarHours - 12) * 15 * RAD;
  const phi = lat * RAD;
  const height = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle));
  const bearing = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi)) / RAD + 180;
  return { height: height / RAD, bearing: ((bearing % 360) + 360) % 360 };
}

// Sky colour by the sun's height: night, deep twilight, dusk, the low sun, day.
const STOPS = [
  [-90, [9, 5, 19]],
  [-18, [9, 5, 19]],
  [-10, [14, 8, 32]],
  [-4, [26, 10, 34]],
  [2, [34, 14, 30]],
  [12, [12, 16, 40]],
  [90, [10, 18, 44]],
];

const mix = (a, b, t) => a + (b - a) * t;

/** What the wall paints its sky with, for a moment and a place. */
export function skyAt(date, lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { night: "9, 5, 19", glow: 0, side: 0.5, height: -90, words: "" };
  const { height, bearing } = sunAt(date, lat, lng);
  let i = 0;
  while (i < STOPS.length - 2 && height > STOPS[i + 1][0]) i += 1;
  const [h1, c1] = STOPS[i];
  const [h2, c2] = STOPS[i + 1];
  const t = Math.min(1, Math.max(0, (height - h1) / (h2 - h1)));
  const night = c1.map((v, k) => Math.round(mix(v, c2[k], t))).join(", ");
  // A warm glow along the bottom while the sun is near the horizon, on its own side
  // (east is to the right, as on a map).
  const glow = Math.max(0, 1 - Math.abs(height + 2) / 9);
  const side = 0.5 + 0.45 * Math.sin(bearing * RAD);
  const words =
    height > 6 ? "daylight" : height > -1 ? (bearing < 180 ? "sunrise" : "sunset") : height > -12 ? (bearing < 180 ? "first light" : "dusk") : "night";
  return { night, glow, side, height, words };
}
