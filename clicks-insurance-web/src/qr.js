// A small QR code maker for the car stickers (pages/Stickers.jsx): text in
// bytes, error correction level M (a sticker still reads with a scratch),
// versions 1 to 6, which is up to 106 characters. ISO/IEC 18004.

// Per version: blocks, data bytes in each block, error correction bytes in each block, alignment pattern.
const VERSIONS = [
  null,
  { blocks: 1, data: 16, ec: 10, align: 0 },
  { blocks: 1, data: 28, ec: 16, align: 18 },
  { blocks: 1, data: 44, ec: 26, align: 22 },
  { blocks: 2, data: 32, ec: 18, align: 26 },
  { blocks: 2, data: 43, ec: 24, align: 30 },
  { blocks: 4, data: 27, ec: 16, align: 34 },
];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** The error correction bytes of one block. */
function correction(data, count) {
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((g, k) => {
      next[k] ^= g;
      next[k + 1] ^= mul(g, EXP[i]);
    });
    gen = next;
  }
  const rest = [...data, ...new Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    if (lead) gen.forEach((g, k) => (rest[i + k] ^= mul(g, lead)));
  }
  return rest.slice(data.length);
}

/** The text as the code's bytes: length, text, padding and corrections, interleaved. */
function codewords(bytes, { blocks, data, ec }) {
  const total = blocks * data;
  const bits = [];
  const put = (value, size) => {
    for (let i = size - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(4, 4); // bytes
  put(bytes.length, 8);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((v, b) => (v << 1) | b, 0));
  for (let pad = 0xec; words.length < total; pad ^= 0xec ^ 0x11) words.push(pad);
  const parts = Array.from({ length: blocks }, (_, i) => words.slice(i * data, (i + 1) * data));
  const fixes = parts.map((p) => correction(p, ec));
  const out = [];
  for (let i = 0; i < data; i++) parts.forEach((p) => out.push(p[i]));
  for (let i = 0; i < ec; i++) fixes.forEach((p) => out.push(p[i]));
  return out;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** How hard a drawing is to read: the mask with the lowest is used. */
function penalty(m) {
  const n = m.length;
  let score = 0;
  const line = (get) => {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const text = Array.from({ length: n }, (_, i) => get(i)).join("");
    for (const shape of ["10111010000", "00001011101"]) {
      for (let at = text.indexOf(shape); at >= 0; at = text.indexOf(shape, at + 1)) score += 40;
    }
  };
  let dark = 0;
  for (let r = 0; r < n; r++) {
    line((i) => m[r][i]);
    line((i) => m[i][r]);
    for (let c = 0; c < n; c++) {
      dark += m[r][c];
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
  }
  return score + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** The code as rows of 0 (light) and 1 (dark), without the quiet border around it. */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  const version = VERSIONS.findIndex((v) => v && bytes.length <= v.blocks * v.data - 2);
  if (version < 0) throw new Error("Too long for a QR code");
  const spec = VERSIONS[version];
  const n = 17 + version * 4;
  const m = Array.from({ length: n }, () => new Array(n).fill(0));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    m[r][c] = dark ? 1 : 0;
    fixed[r][c] = true;
  };
  // The three corner squares with their light border.
  for (const [top, left] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++)
      for (let c = -1; c <= 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        set(top + r, left + c, ring !== 2 && ring <= 3);
      }
  }
  for (let i = 8; i < n - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  if (spec.align) {
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(spec.align + r, spec.align + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }
  const format = (mask) => {
    const value = mask; // level M is 00
    let rest = value << 10;
    for (let i = 14; i >= 10; i--) if ((rest >> i) & 1) rest ^= 0x537 << (i - 10);
    const bits = ((value << 10) | rest) ^ 0x5412;
    const bit = (i) => (bits >> i) & 1;
    for (let i = 0; i < 15; i++) {
      // Beside the top left square...
      if (i < 6) set(i, 8, bit(i));
      else if (i < 8) set(i + 1, 8, bit(i));
      else if (i === 8) set(8, 7, bit(i));
      else set(8, 14 - i, bit(i));
      // ...and again beside the other two.
      if (i < 8) set(8, n - 1 - i, bit(i));
      else set(n - 15 + i, 8, bit(i));
    }
    set(n - 8, 8, 1);
  };
  format(0);

  const words = codewords(bytes, spec);
  let at = 0;
  const free = [];
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i;
      for (const c of [right, right - 1]) {
        if (fixed[r][c]) continue;
        m[r][c] = at < words.length * 8 ? (words[at >> 3] >> (7 - (at & 7))) & 1 : 0;
        at++;
        free.push([r, c]);
      }
    }
  }
  let best = null;
  MASKS.forEach((mask, k) => {
    free.forEach(([r, c]) => mask(r, c) && (m[r][c] ^= 1));
    format(k);
    const score = penalty(m);
    if (!best || score < best.score) best = { score, rows: m.map((row) => [...row]) };
    free.forEach(([r, c]) => mask(r, c) && (m[r][c] ^= 1));
  });
  return best.rows;
}

/** The dark squares as one SVG path, one unit each. */
export function qrPath(text) {
  const rows = qrMatrix(text);
  let path = "";
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (!row[c]) continue;
      let end = c;
      while (row[end + 1]) end++;
      path += `M${c} ${r}h${end - c + 1}v1h-${end - c + 1}z`;
      c = end;
    }
  });
  return { size: rows.length, path };
}
