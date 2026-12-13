/**
 * The open-source machinery under the local document reader. All of it runs
 * in this process, on this server; no scan and no text leaves it.
 *
 *  - Tesseract (tesseract.js, Apache 2.0) reads the words, with its trained
 *    English and Arabic data kept in clicks-admin-api/ocr-data.
 *  - A canvas (@napi-rs/canvas, MIT) enlarges and crops the picture.
 *  - pdf.js (Apache 2.0) reads a PDF's own text, or draws a scanned page.
 *  - ZXing (zxing-wasm, MIT) reads barcodes.
 */
const path = require("path");
const { pathToFileURL } = require("url");

const DATA = path.join(__dirname, "..", "..", "..", "..", "ocr-data");
/** The width a page is read at. Small pictures are enlarged to it: letters 25 px high or more read far better. */
const PAGE_WIDTH = 2200;
const MAX_PIXELS = 12 * 1000 * 1000;

/**
 * How Tesseract looks for text on a page: "11" is its sparse-text mode, which
 * finds each piece of text wherever it is. Cards and visas are labels and
 * values scattered over a background, not paragraphs, and this mode reads
 * them far more steadily than the modes that expect columns of prose.
 */
const PAGE_MODE = process.env.HR_READER_PAGE_MODE || "11";

const CHARSETS = {
  digits: "0123456789/-.",
  latin: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz '-.",
  alnum: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-",
  mrz: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<",
};

const workers = new Map();

async function worker(langs) {
  if (!workers.has(langs)) {
    const { createWorker } = require("tesseract.js");
    workers.set(
      langs,
      createWorker(langs.split("+"), 1, { langPath: DATA, gzip: true, cacheMethod: "none" }).catch((err) => {
        workers.delete(langs);
        throw err;
      })
    );
  }
  return workers.get(langs);
}

/** Every word on a page with where it is, read in English and Arabic together. */
async function pageWords(png, mode = PAGE_MODE) {
  const w = await worker("eng+ara");
  await w.setParameters({ tessedit_pageseg_mode: mode });
  const { data } = await w.recognize(png, {}, { text: false, blocks: true });
  const words = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const word of line.words || []) {
          const text = String(word.text || "").replace(/[‎‏‪-‮]/g, "").trim();
          if (text) words.push({ text, x0: word.bbox.x0, y0: word.bbox.y0, x1: word.bbox.x1, y1: word.bbox.y1, conf: word.confidence });
        }
      }
    }
  }
  return words;
}

/**
 * One value read again on its own: a cut-out of the picture with only the
 * characters that value can hold ("digits", "latin", "alnum", "mrz"), or in
 * Arabic alone ("arabic"), which reads Arabic better than the mixed pass.
 * `mode` is how Tesseract takes the cut-out: "7" one line, "13" one line
 * read whole, "6" a block.
 */
async function lineText(png, charset, { block = false, mode = "" } = {}) {
  const arabic = charset === "arabic";
  const w = await worker(arabic ? "ara" : "eng");
  await w.setParameters({
    tessedit_pageseg_mode: mode || (block ? "6" : "7"),
    tessedit_char_whitelist: arabic ? "" : CHARSETS[charset] || "",
    // Kept for Latin and digits, where it stops columns running together; off for Arabic, whose words it glues.
    preserve_interword_spaces: arabic ? "0" : "1",
  });
  const { data } = await w.recognize(png, {}, { text: true });
  return String(data.text || "").replace(/[\u200E\u200F\u202A-\u202E]/g, "").trim();
}

async function close() {
  const open = [...workers.values()];
  workers.clear();
  await Promise.all(open.map((w) => w.then((x) => x.terminate()).catch(() => {})));
}

// ------------------------------------------------------------- pictures --

function grey(canvas) {
  const ctx = canvas.getContext("2d");
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    px[i] = v;
    px[i + 1] = v;
    px[i + 2] = v;
    px[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** A picture drawn at reading size, in grey. `source` is anything a canvas can draw. */
function atReadingSize(source, width, height) {
  const { createCanvas } = require("@napi-rs/canvas");
  let scale = Math.min(4, Math.max(0.25, PAGE_WIDTH / width));
  if (width * scale * height * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (width * height));
  const canvas = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return grey(canvas);
}

async function pictureCanvas(buffer) {
  const { loadImage } = require("@napi-rs/canvas");
  const image = await loadImage(buffer);
  return atReadingSize(image, image.width, image.height);
}

/** A page turned by `degrees` about its middle, on white: a photo taken at a slant set level. */
function straighten(canvas, degrees) {
  const { createCanvas } = require("@napi-rs/canvas");
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

/** A page turned by quarter turns clockwise (1, 2 or 3): a photo taken sideways or upside down set upright. */
function turned(canvas, quarters) {
  const { createCanvas } = require("@napi-rs/canvas");
  const swap = quarters % 2 === 1;
  const out = createCanvas(swap ? canvas.height : canvas.width, swap ? canvas.width : canvas.height);
  const ctx = out.getContext("2d");
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((quarters * Math.PI) / 2);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  // A sideways page is wider than tall once upright or the other way round: bring it back to reading size.
  return swap ? atReadingSize(out, out.width, out.height) : out;
}

/** A cut-out of a page, with a margin, enlarged so its letters are tall enough to read alone. */
function cutOut(canvas, box, { tall = 96 } = {}) {
  const { createCanvas } = require("@napi-rs/canvas");
  const h = box.y1 - box.y0;
  const pad = Math.round(h * 0.35) + 4;
  const x = Math.max(0, Math.round(box.x0 - pad));
  const y = Math.max(0, Math.round(box.y0 - pad));
  const w = Math.min(canvas.width - x, Math.round(box.x1 - box.x0 + pad * 2));
  const hh = Math.min(canvas.height - y, Math.round(h + pad * 2));
  if (w < 16 || hh < 8) return null;
  const scale = Math.min(3, Math.max(1, tall / Math.max(1, h)));
  const out = createCanvas(Math.round(w * scale), Math.round(hh * scale));
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, x, y, w, hh, 0, 0, out.width, out.height);
  return out.toBuffer("image/png");
}

/** Every barcode on a page: [{ format, text }]. */
async function barcodes(canvas) {
  const { readBarcodes } = require("zxing-wasm/reader");
  const image = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  const found = await readBarcodes(image, { tryHarder: true, tryRotate: false, tryDownscale: true, maxNumberOfSymbols: 6 });
  return found.filter((code) => code.text).map((code) => ({ format: String(code.format), text: String(code.text).trim() }));
}

// ------------------------------------------------------------------ PDF --

/**
 * Some PDFs place Arabic one letter at a time. Letters that touch on one
 * line are put back into words, read from the right.
 */
function joinArabicLetters(words) {
  const single = (w) => /^[\u0621-\u064A]$/.test(w.text);
  const out = words.filter((w) => !single(w));
  const letters = words.filter(single).sort((a, b) => a.y0 - b.y0 || b.x0 - a.x0);
  let run = [];
  const close = () => {
    if (run.length) {
      out.push({ text: run.map((w) => w.text).join(""), x0: Math.min(...run.map((w) => w.x0)), y0: Math.min(...run.map((w) => w.y0)), x1: Math.max(...run.map((w) => w.x1)), y1: Math.max(...run.map((w) => w.y1)), conf: 100 });
    }
    run = [];
  };
  for (const letter of letters) {
    const last = run[run.length - 1];
    const h = letter.y1 - letter.y0;
    if (last && (Math.abs(last.y0 - letter.y0) > h * 0.5 || last.x0 - letter.x1 > h * 0.35)) close();
    run.push(letter);
  }
  close();
  return out;
}

/**
 * The first pages of a PDF. A PDF made by a computer carries its own text,
 * which is exact and needs no reading: { words }. A scanned PDF is a picture
 * in a wrapper: { canvas }, to be read like any picture.
 */
async function pdfPages(buffer, limit = 2) {
  // pdf.js ships as an ES module: found the way every other package here is, then imported by its place on disk.
  const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  const pages = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, limit); n += 1) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const words = [];
      for (const item of content.items) {
        const text = String(item.str || "").normalize("NFKC");
        if (!text.trim()) continue;
        const x = item.transform[4];
        const height = Math.abs(item.transform[3]) || item.height || 10;
        const top = view.height - item.transform[5] - height;
        // One item can hold several words: each gets its share of the item's width.
        const pieces = text.split(/(\s+)/);
        const per = (item.width || text.length * height * 0.5) / Math.max(1, text.length);
        let at = 0;
        for (const piece of pieces) {
          if (piece.trim()) {
            words.push({ text: piece, x0: x + at * per, y0: top, x1: x + (at + piece.length) * per, y1: top + height, conf: 100 });
          }
          at += piece.length;
        }
      }
      if (words.reduce((sum, w) => sum + w.text.length, 0) >= 40) {
        pages.push({ words: joinArabicLetters(words), width: view.width, height: view.height, exact: true });
      } else {
        const { createCanvas } = require("@napi-rs/canvas");
        const scale = PAGE_WIDTH / view.width;
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        pages.push({ canvas: grey(canvas), exact: false });
      }
    }
  } finally {
    await task.destroy().catch(() => {});
  }
  return pages;
}

module.exports = { pageWords, lineText, close, pictureCanvas, straighten, turned, cutOut, barcodes, pdfPages, DATA };
