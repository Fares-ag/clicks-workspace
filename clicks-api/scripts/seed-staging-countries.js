#!/usr/bin/env node
/**
 * For a developer's machine or a staging server: makes the Egypt and Abu
 * Dhabi markets so a cash booking can be tried end to end.
 *
 * Both are made CLOSED, cash only, with no packages and no card payment, and
 * with one city-sized zone each (New Cairo; Abu Dhabi city). A market that
 * already exists is left exactly as it is.
 *
 *   node scripts/seed-staging-countries.js              # make them, closed
 *   node scripts/seed-staging-countries.js --open EG    # and open Egypt
 *   node scripts/seed-staging-countries.js --open EG,AE
 *
 * It refuses to run when NODE_ENV is "production". A market is opened on
 * production by head office, on purpose, never by a script.
 */
async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("This script is for local and staging use. It will not run with NODE_ENV=production.");
  }
  require("dotenv").config();
  if (process.env.NODE_ENV === "production") {
    throw new Error("The .env file sets NODE_ENV=production. It will not run there.");
  }
  const mongoose = require("../clicks-shared/mongoose");
  const Country = require("../clicks-shared/models/Country");
  const registry = require("../clicks-shared/services/countryRegistry");

  const openArg = process.argv.indexOf("--open");
  const toOpen =
    openArg === -1
      ? []
      : String(process.argv[openArg + 1] || "")
          .split(",")
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean);
  const known = registry.stagingMarkets().map((m) => m.code);
  const unknown = toOpen.filter((c) => !known.includes(c));
  if (unknown.length) throw new Error(`--open only takes: ${known.join(", ")}`);

  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  try {
    await registry.seedQatarCountry();
    for (const row of await registry.seedStagingMarkets()) {
      console.log(`${row.code}: ${row.created ? "made (closed)" : "already there, left as it is"}`);
    }
    if (toOpen.length) {
      await Country.updateMany({ code: { $in: toOpen } }, { $set: { active: true } });
      registry.clearCountryCache();
      console.log(`opened: ${toOpen.join(", ")}`);
    }
    const all = await Country.find({}).sort({ code: 1 }).lean();
    for (const c of all) {
      console.log(
        `${c.code}  ${c.active ? "open  " : "closed"}  ${c.brandName}  ${c.currency}  ${c.paymentAdapter}  zones: ${(c.zones || []).length}`
      );
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("failed:", String(err.message).replace(/mongodb(\+srv)?:\/\/\S+/g, "[address hidden]"));
  process.exit(1);
});
