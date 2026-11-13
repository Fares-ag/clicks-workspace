#!/usr/bin/env node
/**
 * Copies the published privacy policy into the app as an offline fallback.
 *
 * The app normally loads the policy from the API. When that fails (no
 * signal), it shows this bundled copy instead of an error, so the policy is
 * always readable from inside the app.
 *
 * Run after every change to clicks-interface/public/privacy-policy.html:
 *   node scripts/sync-privacy-policy.js
 */
const fs = require("fs");
const path = require("path");

const source = path.join(__dirname, "..", "..", "clicks-interface", "public", "privacy-policy.html");
const target = path.join(__dirname, "..", "assets", "legal", "privacy_policy.html");

const html = fs.readFileSync(source, "utf8").replace(/\r\n/g, "\n");
const match = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
if (!match) {
  console.error("No <main> element found in " + source);
  process.exit(1);
}
const body = match[1]
  .split("\n")
  .map((line) => line.replace(/\s+$/, ""))
  .join("\n")
  .trim();
if (body.length < 2000) {
  console.error("Policy body is suspiciously short (" + body.length + " chars); not writing.");
  process.exit(1);
}

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, body + "\n");
console.log("Wrote " + path.relative(process.cwd(), target) + " (" + body.length + " chars)");
