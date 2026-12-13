/**
 * One document, from its files to its reading.
 *
 * Each file becomes one or two pages. A page is read once in English and
 * Arabic together; its words are grouped into rows; the layout rules pick
 * the values out and read each again on its own (see layouts.js).
 */
const engine = require("./engine");
const layouts = require("./layouts");

const PICTURES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** The words of a page as rows: words on one line, left to right. */
function rowsOf(page) {
  const words = [...page.words].sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1));
  const rows = [];
  for (const word of words) {
    const cy = (word.y0 + word.y1) / 2;
    const h = word.y1 - word.y0;
    let home = null;
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 6; i -= 1) {
      const row = rows[i];
      if (Math.abs(row.cy - cy) <= Math.min(Math.max(row.h, h) * 0.45, Math.min(row.h, h) * 0.9)) {
        home = row;
        break;
      }
    }
    if (!home) {
      home = { words: [], cy, h, page };
      rows.push(home);
    }
    home.words.push(word);
    home.cy = home.words.reduce((sum, w) => sum + (w.y0 + w.y1) / 2, 0) / home.words.length;
    const heights = home.words.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
    home.h = heights[Math.floor(heights.length / 2)];
  }
  for (const row of rows) {
    row.words.sort((a, b) => a.x0 - b.x0);
    row.text = row.words.map((w) => w.text).join(" ");
    row.x0 = Math.min(...row.words.map((w) => w.x0));
    row.x1 = Math.max(...row.words.map((w) => w.x1));
    row.y0 = Math.min(...row.words.map((w) => w.y0));
    row.y1 = Math.max(...row.words.map((w) => w.y1));
  }
  return rows.sort((a, b) => a.cy - b.cy);
}

/**
 * How far a scanned page slants, in degrees (clockwise positive), from pairs
 * of neighbouring words on one line. 0 when there are too few pairs to tell.
 */
function slantOf(words) {
  const angles = [];
  const byLeft = [...words].filter((w) => w.conf >= 60 && w.x1 - w.x0 > 8).sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < byLeft.length; i += 1) {
    const a = byLeft[i];
    const h = a.y1 - a.y0;
    for (let j = i + 1; j < byLeft.length; j += 1) {
      const b = byLeft[j];
      const gap = b.x0 - a.x1;
      if (gap > h * 4) break;
      const hb = b.y1 - b.y0;
      if (gap < 0 || Math.max(h, hb) > Math.min(h, hb) * 1.5) continue;
      const dx = (b.x0 + b.x1) / 2 - (a.x0 + a.x1) / 2;
      // Feet of the words, which sit on the line whatever letters they hold.
      const dy = b.y1 - a.y1;
      if (dx < h * 2 || Math.abs(dy) > h * 0.7) continue;
      angles.push((Math.atan2(dy, dx) * 180) / Math.PI);
      break;
    }
  }
  if (angles.length < 8) return 0;
  angles.sort((x, y) => x - y);
  return angles[Math.floor(angles.length / 2)];
}

/** How much of a page was read as real words: the count of words of three letters or more read with confidence. */
function wordsRead(words) {
  return words.filter((w) => w.conf >= 75 && w.text.replace(/[^\p{L}\p{N}]/gu, "").length >= 3).length;
}

const ARABIC_WORD = /[ء-غف-يٮ-ۓۺ-ۿ]/;

/** The words read from a picture that hold Arabic and do not lie over a word the PDF gave. */
function arabicWordsBeside(read, own) {
  const over = (a, b) => {
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return w > 0 && h > 0 && w * h > (a.x1 - a.x0) * (a.y1 - a.y0) * 0.3;
  };
  return read.filter((w) => ARABIC_WORD.test(w.text) && !own.some((o) => over(w, o)));
}

async function pagesOf(file) {
  if (file.mimetype === "application/pdf") return engine.pdfPages(file.buffer, 2);
  if (!PICTURES.has(file.mimetype)) {
    const err = new Error("Only a picture or a PDF can be read");
    err.code = "UNSUPPORTED_FILE_TYPE";
    throw err;
  }
  return [{ canvas: await engine.pictureCanvas(file.buffer), exact: false }];
}

/**
 * @param {Array<{ buffer: Buffer, mimetype: string }>} files  the front and, when there is one, the back
 * @param {{ expectedKind?: string }} options  the kind the officer picked
 * @returns the reading, in the shape documentReader's tidy() takes
 */
async function load(files, { expectedKind = "", quarters = 0 } = {}) {
  const pages = [];
  const textPdfs = [];
  for (const file of files.slice(0, 2)) {
    const found = await pagesOf(file);
    pages.push(...found);
    if (found.some((page) => page.exact)) textPdfs.push(file.buffer);
  }
  // Asked to read the scans another way up: each scanned page is turned first.
  if (quarters) {
    for (const page of pages) {
      if (page.canvas && !page.exact && !page.arabicFromPicture) page.canvas = engine.turned(page.canvas, quarters);
    }
  }

  const codes = [];
  for (const page of pages) {
    if (!page.canvas) continue;
    if (page.arabicFromPicture) {
      // A PDF whose own Arabic came out broken: its other words are its own, its Arabic words are read from its picture.
      const read = await engine.pageWords(page.canvas.toBuffer("image/png"));
      page.words = [...page.words, ...arabicWordsBeside(read, page.words)];
      try {
        codes.push(...(await engine.barcodes(page.canvas)).map((code) => code.text));
      } catch {
        // A page with no barcode that can be read is an ordinary page.
      }
      continue;
    }
    page.words = await engine.pageWords(page.canvas.toBuffer("image/png"));
    // A photo taken sideways or upside down reads as almost nothing: each other way up is tried, and the best kept.
    if (!quarters && wordsRead(page.words) < 8) {
      let best = wordsRead(page.words);
      for (const quarters of [1, 3, 2]) {
        const canvas = engine.turned(page.canvas, quarters);
        const words = await engine.pageWords(canvas.toBuffer("image/png"));
        if (wordsRead(words) >= Math.max(8, best * 2)) {
          best = wordsRead(words);
          page.canvas = canvas;
          page.words = words;
          break;
        }
      }
    }
    // Each barcode of a page once, however many times the page is looked at.
    const onPage = new Set();
    const lookForCodes = async (canvas) => {
      try {
        for (const code of await engine.barcodes(canvas)) {
          if (!onPage.has(code.text)) codes.push(code.text);
          onPage.add(code.text);
        }
      } catch {
        // A page with no barcode that can be read is an ordinary page.
      }
    };
    // A photo taken at a slant is set level and read again: rows of a slanted page run into each other.
    const slant = slantOf(page.words);
    if (Math.abs(slant) >= 0.7 && Math.abs(slant) <= 15) {
      // Its barcodes are read as they are first: turning a small picture blurs the thinnest bars.
      await lookForCodes(page.canvas);
      const level = engine.straighten(page.canvas, -slant);
      const words = await engine.pageWords(level.toBuffer("image/png"));
      if (words.length >= page.words.length * 0.8) {
        page.canvas = level;
        page.words = words;
      }
    }
    await lookForCodes(page.canvas);
  }

  const rows = pages.flatMap((page) => rowsOf(page));
  /**
   * The foot of each scanned page read as a block holding only the characters
   * of a passport's machine-readable lines: the lines of text found there,
   * read two ways. The page pass, looking for words, makes little of these lines.
   */
  let machine = null;
  const machineLines = () => (machine = machine || readMachineLines());
  const readMachineLines = async () => {
    const found = [];
    for (const page of pages) {
      if (!page.canvas) continue;
      const { width, height } = page.canvas;
      for (const mode of ["6", "4"]) {
        const png = engine.cutOut(page.canvas, { x0: 0, x1: width, y0: Math.round(height * 0.55), y1: height }, { tall: 1 });
        const text = png ? await engine.lineText(png, "mrz", { mode }) : "";
        found.push(text.split(/\n+/).map((line) => line.replace(/\s+/g, "")).filter(Boolean));
      }
    }
    return found;
  };
  /**
   * The barcodes of a PDF that carries its own text: its pages are drawn
   * and looked at only when a layout asks (a contract's number is in one).
   */
  let drawn = null;
  const moreCodes = async () => {
    if (!drawn) {
      drawn = [];
      for (const buffer of textPdfs) {
        try {
          drawn.push(...(await engine.pdfCodes(buffer, 2)).map((code) => code.text));
        } catch {
          // A page that cannot be drawn has no barcode to read.
        }
      }
    }
    return drawn;
  };
  return {
    machineLines,
    moreCodes,
    rows,
    codes,
    expectedKind,
    flat: rows.map((row) => row.text).join("\n"),
    allExact: pages.length > 0 && pages.every((page) => page.exact),
    // A row is exact when its page is the PDF's own text; given words, when each of them is (a page whose Arabic was read from its picture keeps its other words).
    exact: (row, words = null) => row.page.exact || Boolean(words && words.length && words.every((w) => w.fromText)),
    reread: async (row, box, charset, options = {}) => {
      if (!row.page.canvas) return "";
      const png = engine.cutOut(row.page.canvas, { ...box, x0: Math.max(0, box.x0), x1: Math.min(row.page.canvas.width, box.x1) }, options);
      return png ? engine.lineText(png, charset, options) : "";
    },
  };
}

/**
 * Reads a document. A scan that comes to nothing the way it was sent (no kind
 * of document and no number) may be a photo taken sideways or upside down:
 * it is read again each other way up, and the first reading that finds a
 * document is kept.
 */
async function read(files, options = {}) {
  const first = await readOnce(files, options);
  const nothing = (out) => out.kind === "unknown" && !out.number;
  if (!nothing(first) || !first.scanned) return first;
  for (const quarters of [1, 3, 2]) {
    const again = await readOnce(files, { ...options, quarters });
    if (!nothing(again)) return again;
  }
  return first;
}

async function readOnce(files, options = {}) {
  const doc = await load(files, options);
  const letters = doc.rows.reduce((sum, row) => sum + row.text.replace(/\s/g, "").length, 0);
  if (letters < 25) return { readable: false, kind: "unknown", scanned: !doc.allExact, unsure: [], remark: "" };
  const out = await layouts.read(doc);
  // Dates that cannot be: a birth in the future, an expiry on or before the birth or long past, an issue after the expiry.
  const today = new Date().toISOString().slice(0, 10);
  const longAgo = `${Number(today.slice(0, 4)) - 15}${today.slice(4)}`;
  const drop = (key) => {
    out[key] = "";
    out.unsure.delete(key);
  };
  if (out.date_of_birth && out.date_of_birth > today) drop("date_of_birth");
  if (out.expires && (out.expires < longAgo || (out.date_of_birth && out.expires <= out.date_of_birth))) drop("expires");
  if (out.issued && out.date_of_birth && out.issued <= out.date_of_birth) drop("issued");
  if (out.issued && out.expires && out.issued > out.expires) {
    drop("issued");
    drop("expires");
  }
  const found = ["number", "holder_name", "holder_name_arabic", "date_of_birth", "issued", "expires", "last_entry_date"].some((key) => out[key]);
  return {
    readable: found || out.kind !== "unknown",
    scanned: !doc.allExact,
    kind: out.kind,
    number: out.number,
    holder_name: out.holder_name,
    holder_name_arabic: out.holder_name_arabic,
    nationality: out.nationality,
    date_of_birth: out.date_of_birth,
    issued: out.issued,
    expires: out.expires,
    last_entry_date: out.last_entry_date,
    duration_of_stay: out.duration_of_stay,
    vehicle_classes: out.vehicle_classes,
    issuing_country: out.issuing_country,
    occupation: out.occupation,
    occupation_arabic: out.occupation_arabic,
    sponsor: out.sponsor,
    sponsor_arabic: out.sponsor_arabic,
    passport_number: out.passport_number || "",
    passport_expires: out.passport_expires || "",
    // An employment contract's own details (start, term, probation, pay), and an end date worked out from its term.
    contract: out.contract || null,
    expires_from_term: Boolean(out.expires_from_term && out.expires),
    unsure: [...out.unsure],
    remark: out.notes.join(" "),
  };
}

module.exports = { read, load, rowsOf, close: engine.close };
