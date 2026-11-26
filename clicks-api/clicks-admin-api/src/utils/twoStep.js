/**
 * Two-step sign-in with an authenticator app (Google Authenticator, Microsoft
 * Authenticator, 1Password and the like): the standard six-digit code that
 * changes every 30 seconds (RFC 6238, SHA-1, as those apps expect).
 *
 * Written on Node's own crypto, so nothing is added to the server's packages.
 * The key is kept encrypted in the database with a key derived from the
 * server's JWT secret: a copy of the database alone does not give the codes.
 */
const crypto = require("crypto");

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;

function toBase32(buffer) {
  let bits = "";
  for (const byte of buffer) bits += byte.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i < bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}

function fromBase32(text) {
  let bits = "";
  for (const char of String(text).toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    bits += ALPHABET.indexOf(char).toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** A new key, as the 32 letters an authenticator app takes. */
const newKey = () => toBase32(crypto.randomBytes(20));

const counterAt = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SECONDS);

function codeFor(key, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", fromBase32(key)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(number).padStart(DIGITS, "0");
}

/**
 * The time step a code belongs to, or null when it is not right. A phone's
 * clock may be a little off, so the step before and the step after count.
 * `after` is the last step already used: a code cannot be used twice.
 */
function matchingCounter(key, code, { now = Date.now(), after = null } = {}) {
  const typed = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(typed) || !key) return null;
  const current = counterAt(now);
  for (const counter of [current, current - 1, current + 1]) {
    if (after !== null && counter <= after) continue;
    const expected = Buffer.from(codeFor(key, counter));
    if (crypto.timingSafeEqual(expected, Buffer.from(typed))) return counter;
  }
  return null;
}

/** What the app scans: who the code is for and the key. */
function setupLink(key, email) {
  const label = encodeURIComponent(`Sanad RSA:${email}`);
  return `otpauth://totp/${label}?secret=${key}&issuer=${encodeURIComponent("Sanad RSA")}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

const sealingKey = () =>
  crypto.createHash("sha256").update(`${process.env.JWT_SECRET || "dev-only"}:two-step`).digest();

/** Encrypts a key for the database. */
function seal(key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", sealingKey(), iv);
  const body = Buffer.concat([cipher.update(String(key), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64")).join(".");
}

/** The key back from the database, or null when it cannot be read. */
function open(sealed) {
  try {
    const [iv, tag, body] = String(sealed || "").split(".").map((part) => Buffer.from(part, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", sealingKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

module.exports = { newKey, codeFor, counterAt, matchingCounter, setupLink, seal, open };
