/**
 * The document reader that runs on this server: free, open-source software
 * (Tesseract with its trained English and Arabic data, pdf.js, ZXing) and
 * the layout rules in this folder. No scan, and nothing read from one,
 * leaves the server, and there is nothing to pay for.
 *
 * Scans are read one at a time on a thread of their own. The thread starts
 * with the first scan and is shut after a quiet spell, so the reader holds
 * memory only while HR is filing documents.
 */
const fs = require("fs");
const path = require("path");
const { Worker } = require("worker_threads");

const DATA = path.join(__dirname, "..", "..", "..", "..", "ocr-data");
const PACKAGES = ["tesseract.js", "@napi-rs/canvas", "pdfjs-dist/legacy/build/pdf.mjs", "zxing-wasm/reader", "mrz"];
const TIMEOUT_MS = Number(process.env.HR_LOCAL_READER_TIMEOUT_MS) || 90 * 1000;
const IDLE_MS = 5 * 60 * 1000;

let worker = null;
let idle = null;
let queue = Promise.resolve();
let next = 1;
const waiting = new Map();
let ready = null;

/** True when the packages and the trained data this reader needs are installed on this server. */
function available() {
  if (ready === null) {
    try {
      for (const name of PACKAGES) require.resolve(name);
      ready = ["eng", "ara"].every((lang) => fs.existsSync(path.join(DATA, `${lang}.traineddata.gz`)));
    } catch {
      ready = false;
    }
  }
  return ready;
}

function stop() {
  clearTimeout(idle);
  idle = null;
  const old = worker;
  worker = null;
  if (old) old.terminate().catch(() => {});
}

function fail(err) {
  for (const { reject } of waiting.values()) reject(err);
  waiting.clear();
  stop();
}

function start() {
  worker = new Worker(path.join(__dirname, "worker.js"));
  worker.unref();
  worker.on("message", ({ id, result, error }) => {
    const job = waiting.get(id);
    if (!job) return;
    waiting.delete(id);
    if (error) job.reject(Object.assign(new Error(error.message), { code: error.code }));
    else job.resolve(result);
  });
  worker.on("error", (err) => fail(err));
  worker.on("exit", () => {
    if (worker) fail(new Error("The document reader stopped"));
  });
}

function readNow(files, expectedKind) {
  return new Promise((resolve, reject) => {
    clearTimeout(idle);
    if (!worker) start();
    const id = next++;
    const timer = setTimeout(() => {
      waiting.delete(id);
      // A reading that takes this long has hung: the thread is dropped, and a fresh one reads the next scan.
      stop();
      reject(Object.assign(new Error("The reading took too long"), { code: "READER_TIMEOUT" }));
    }, TIMEOUT_MS);
    const done = (settle) => (value) => {
      clearTimeout(timer);
      idle = setTimeout(stop, IDLE_MS);
      if (idle.unref) idle.unref();
      settle(value);
    };
    waiting.set(id, { resolve: done(resolve), reject: done(reject) });
    worker.postMessage({ id, files: files.map((file) => ({ buffer: Uint8Array.from(file.buffer), mimetype: file.mimetype })), expectedKind });
  });
}

/**
 * Reads one document on this server.
 * @param {{ files: Array<{ buffer: Buffer, mimetype: string }>, expectedKind?: string }} input
 * @returns the reading, in the shape documentReader's tidy() takes
 */
function read({ files, expectedKind = "" }) {
  const job = queue.then(() => readNow(files, expectedKind));
  queue = job.catch(() => {});
  return job;
}

module.exports = { read, available, stop };
