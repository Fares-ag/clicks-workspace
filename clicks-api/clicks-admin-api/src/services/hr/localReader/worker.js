/**
 * The local reader's own thread. Reading a scan takes a second or more of
 * steady work; done here, the server keeps answering everyone else.
 */
const { parentPort } = require("worker_threads");
const pipeline = require("./pipeline");

parentPort.on("message", async ({ id, files, expectedKind }) => {
  try {
    const result = await pipeline.read(
      files.map((file) => ({ buffer: Buffer.from(file.buffer), mimetype: file.mimetype })),
      { expectedKind }
    );
    parentPort.postMessage({ id, result });
  } catch (err) {
    parentPort.postMessage({ id, error: { message: String((err && err.message) || err), code: (err && err.code) || "" } });
  }
});
