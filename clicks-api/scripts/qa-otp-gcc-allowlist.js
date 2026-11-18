#!/usr/bin/env node
/**
 * Controlled production smoke for OTP country allowlist (GCC).
 *
 * Default (safe): reads Railway OTP_ALLOWED_PREFIXES, checks GET /api/config/public,
 * and POSTs a blocked UK number (no SMS).
 *
 * Optional live send:
 *   OTP_SMOKE_SEND=1 OTP_SMOKE_PHONE=+97430403038 node scripts/qa-otp-gcc-allowlist.js
 *
 * Env:
 *   TECH_URL         default https://clicks-tech-api-production.up.railway.app
 *   TECH_SERVICE     default clicks-tech-api (Railway CLI)
 *   APPLY_GCC_ENV=1  set OTP_ALLOWED_PREFIXES on Railway to GCC list (no deploy)
 *   OTP_SMOKE_SEND=1 require OTP_SMOKE_PHONE (+974/971/… per allowlist)
 */
const { execFileSync } = require("child_process");
const path = require("path");
const {
  GCC_OTP_ALLOWED_PREFIXES_ENV,
  GCC_OTP_COUNTRY_PREFIXES,
  parseOtpAllowedPrefixes,
} = require("../clicks-shared/utils/otpAllowlist");

const TECH_URL = (process.env.TECH_URL || "https://clicks-tech-api-production.up.railway.app").replace(
  /\/$/,
  ""
);
const TECH_SERVICE = process.env.TECH_SERVICE || "clicks-tech-api";
const API_ROOT = path.join(__dirname, "..");
const BLOCKED_PROBE = process.env.OTP_BLOCKED_PROBE || "+447700900123";

let passed = 0;
let failed = 0;

function step(name, ok, detail = "") {
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (ok) passed++;
  else failed++;
  return ok;
}

function loadRailwayVars(service) {
  const args = ["variable", "list", "--service", service, "--json"];
  const out = execFileSync("railway", args, {
    cwd: API_ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
  });
  const parsed = JSON.parse(out);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed)) {
    const map = {};
    for (const row of parsed) {
      const k = row.name || row.key;
      if (k) map[k] = row.value;
    }
    return map;
  }
  throw new Error("Unexpected railway variable list JSON shape");
}

function applyGccEnvOnRailway() {
  const value = GCC_OTP_ALLOWED_PREFIXES_ENV;
  execFileSync(
    "railway",
    ["variable", "set", `OTP_ALLOWED_PREFIXES=${value}`, "--service", TECH_SERVICE],
    { cwd: API_ROOT, stdio: "inherit", shell: true }
  );
  return value;
}

async function fetchJson(url, init) {
  const res = await fetch(url, init);
  let body = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return { res, body };
}

function prefixListsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  return a.every((p, i) => p === b[i]);
}

async function main() {
  console.log(`Tech API: ${TECH_URL}`);

  let railwayPrefixes = null;
  try {
    const vars = loadRailwayVars(TECH_SERVICE);
    railwayPrefixes = parseOtpAllowedPrefixes(vars.OTP_ALLOWED_PREFIXES);
    step(
      "Railway OTP_ALLOWED_PREFIXES readable",
      railwayPrefixes.length > 0,
      railwayPrefixes.join(",")
    );
  } catch (e) {
    step("Railway OTP_ALLOWED_PREFIXES readable", false, e.message);
  }

  if (process.env.APPLY_GCC_ENV === "1") {
    try {
      const applied = applyGccEnvOnRailway();
      railwayPrefixes = parseOtpAllowedPrefixes(applied);
      step("Applied GCC OTP_ALLOWED_PREFIXES on Railway", true, applied);
      console.log("Waiting 8s for Railway to restart...");
      await new Promise((r) => setTimeout(r, 8000));
    } catch (e) {
      step("Applied GCC OTP_ALLOWED_PREFIXES on Railway", false, e.message);
    }
  }

  const { res: healthRes } = await fetchJson(`${TECH_URL}/api/health`);
  step("GET /api/health", healthRes.ok, `status=${healthRes.status}`);

  const { res: cfgRes, body: cfg } = await fetchJson(`${TECH_URL}/api/config/public`);
  const publicPrefixes = cfg.otp_allowed_prefixes;
  step("GET /api/config/public", cfgRes.ok, `status=${cfgRes.status}`);
  if (cfgRes.ok) {
    step(
      "public otp_allowed_prefixes matches Railway parse",
      railwayPrefixes == null || prefixListsEqual(publicPrefixes, railwayPrefixes),
      JSON.stringify(publicPrefixes)
    );
    const expectGcc =
      process.env.EXPECT_GCC === "1" ||
      (railwayPrefixes &&
        prefixListsEqual(railwayPrefixes, [...GCC_OTP_COUNTRY_PREFIXES]));
    if (expectGcc) {
      step(
        "public list includes all GCC prefixes",
        GCC_OTP_COUNTRY_PREFIXES.every((p) => publicPrefixes && publicPrefixes.includes(p)),
        JSON.stringify(publicPrefixes)
      );
    }
  }

  const { res: blockedRes, body: blockedBody } = await fetchJson(`${TECH_URL}/api/customers/otp/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone_number: BLOCKED_PROBE }),
  });
  step(
    "blocked country rejected without SMS",
    blockedRes.status === 400 && blockedBody.code === "PHONE_COUNTRY_NOT_SUPPORTED",
    `status=${blockedRes.status} code=${blockedBody.code || "(none)"}`
  );

  if (process.env.OTP_SMOKE_SEND === "1") {
    const phone = String(process.env.OTP_SMOKE_PHONE || "").trim();
    const allowed =
      phone &&
      (publicPrefixes || railwayPrefixes || []).some(
        (p) => p === "+" || phone.startsWith(p)
      );
    if (!allowed) {
      step(
        "optional OTP send",
        false,
        "OTP_SMOKE_PHONE missing or not in allowlist — set e.g. OTP_SMOKE_PHONE=+974…"
      );
    } else {
      const { res: sendRes, body: sendBody } = await fetchJson(`${TECH_URL}/api/customers/otp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone_number: phone }),
      });
      step(
        "optional OTP send to allowed number",
        sendRes.status === 200,
        `status=${sendRes.status} ${sendBody.message || sendBody.error || ""}`
      );
    }
  } else {
    console.log("SKIP  optional OTP send (set OTP_SMOKE_SEND=1 OTP_SMOKE_PHONE=+974… to exercise SMS)");
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});