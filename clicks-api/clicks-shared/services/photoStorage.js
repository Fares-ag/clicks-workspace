/**
 * Private file storage for photos (an S3-compatible bucket; Railway's in
 * production). There are no public links: only our servers hold the keys, and
 * a photo leaves through an endpoint that checks who is asking.
 *
 * Off until every PHOTO_STORAGE_* value is set. Requests are signed here
 * (AWS Signature Version 4) so neither API needs another package.
 */
const crypto = require("crypto");

const PUT_TIMEOUT_MS = 8000;
const GET_TIMEOUT_MS = 10000;

const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();

function config() {
  const env = process.env;
  const found = {
    endpoint: String(env.PHOTO_STORAGE_ENDPOINT || "").replace(/\/+$/, ""),
    bucket: env.PHOTO_STORAGE_BUCKET || "",
    accessKey: env.PHOTO_STORAGE_ACCESS_KEY_ID || "",
    secretKey: env.PHOTO_STORAGE_SECRET_ACCESS_KEY || "",
    region: env.PHOTO_STORAGE_REGION || "auto",
    // "path" puts the bucket in the path; otherwise it is part of the host.
    pathStyle: env.PHOTO_STORAGE_URL_STYLE === "path",
  };
  return found.endpoint && found.bucket && found.accessKey && found.secretKey ? found : null;
}

const isConfigured = () => Boolean(config());

function addressOf(settings, key) {
  if (!/^[A-Za-z0-9/_.-]+$/.test(key) || key.includes("..")) throw new Error("Bad storage key");
  const url = new URL(settings.endpoint);
  if (settings.pathStyle) url.pathname = `/${settings.bucket}/${key}`;
  else {
    url.host = `${settings.bucket}.${url.host}`;
    url.pathname = `/${key}`;
  }
  return url;
}

function signedHeaders(settings, method, url, body, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const bodyHash = sha256(body || "");
  const scope = `${day}/${settings.region}/s3/aws4_request`;
  const names = "host;x-amz-content-sha256;x-amz-date";
  const canonical = [
    method,
    url.pathname,
    "",
    `host:${url.host}`,
    `x-amz-content-sha256:${bodyHash}`,
    `x-amz-date:${stamp}`,
    "",
    names,
    bodyHash,
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n");
  const signingKey = [day, settings.region, "s3", "aws4_request"].reduce(hmac, `AWS4${settings.secretKey}`);
  const signature = crypto.createHmac("sha256", signingKey).update(toSign).digest("hex");
  return {
    "x-amz-content-sha256": bodyHash,
    "x-amz-date": stamp,
    Authorization: `AWS4-HMAC-SHA256 Credential=${settings.accessKey}/${scope}, SignedHeaders=${names}, Signature=${signature}`,
  };
}

async function call(method, key, { body, headers = {}, timeout } = {}) {
  const settings = config();
  if (!settings) throw new Error("Photo storage is not set up");
  const url = addressOf(settings, key);
  const res = await fetch(url, {
    method,
    body,
    headers: { ...headers, ...signedHeaders(settings, method, url, body) },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    await res.arrayBuffer().catch(() => {});
    const err = new Error(`Photo storage answered ${res.status} to ${method}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

async function put(key, buffer, mime) {
  const res = await call("PUT", key, { body: buffer, headers: { "Content-Type": mime }, timeout: PUT_TIMEOUT_MS });
  await res.arrayBuffer();
}

async function get(key) {
  const res = await call("GET", key, { timeout: GET_TIMEOUT_MS });
  return Buffer.from(await res.arrayBuffer());
}

async function remove(key) {
  const res = await call("DELETE", key, { timeout: GET_TIMEOUT_MS });
  await res.arrayBuffer();
}

module.exports = { isConfigured, put, get, remove, signedHeaders };
