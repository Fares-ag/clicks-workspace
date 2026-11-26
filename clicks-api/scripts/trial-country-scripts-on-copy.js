// Trial run of the two country scripts on a COPY of the real data.
//
//   node scripts/trial-country-scripts-on-copy.js          (MONGODB_URI in the environment)
//   railway run --service clicks-tech-api node scripts/trial-country-scripts-on-copy.js
//
// For a person to run, before scripts/backfill-country-qa.js and
// scripts/migrate-country-unique-indexes.js are ever run for real.
//
// What it does, in this order:
//   1. Reads from the real database, and only reads: for each collection the
//      scripts touch, the _id, the countryCode and (for the three collections
//      with a unique rule) the one unique value. Nothing else leaves it.
//   2. Puts those rows in a throw-away database in this PC's memory, with the
//      same indexes on the three collections.
//   3. Closes the connection to the real database.
//   4. Runs both scripts, report first and then for real, on the copy.
// Prints counts only. Nothing is written to the real database or to disk.
require("dns").setServers(["8.8.8.8", "1.1.1.1"]);
const path = require("path");
const API = path.resolve(__dirname, "..");
const mongoose = require(path.join(API, "clicks-shared", "mongoose"));
const { MongoMemoryServer } = require(path.join(API, "node_modules", "mongodb-memory-server"));
const { MongoClient } = require(path.join(API, "node_modules", "mongodb"));

const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
if (!uri) {
  console.error("MONGODB_URI is not set");
  process.exit(1);
}
const safe = (e) => String(e && e.message ? e.message : e).replace(/mongodb(\+srv)?:\/\/\S+/g, "[address hidden]");

(async () => {
  process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || "7.0.14";
  // The scripts' own lists, so the trial covers exactly what they would touch.
  const backfill = require(path.join(API, "scripts", "backfill-country-qa.js"));
  const indexes = require(path.join(API, "scripts", "migrate-country-unique-indexes.js"));
  const collections = backfill.targetCollections().map((t) => t.collection);
  const uniqueField = Object.fromEntries(indexes.TARGETS.map((t) => [t.collection, t.field]));

  // --- 1. read ---------------------------------------------------------------
  const real = new MongoClient(uri, { serverSelectionTimeoutMS: 20000, readPreference: "secondaryPreferred" });
  await real.connect();
  const realDb = real.db();
  const memory = await MongoMemoryServer.create();
  const local = new MongoClient(memory.getUri());
  await local.connect();
  const copy = local.db("trial");

  console.log("Copying (ids, country codes and the unique values only):");
  let totalRows = 0;
  for (const name of collections) {
    const field = uniqueField[name];
    const projection = { _id: 1, countryCode: 1, ...(field ? { [field]: 1 } : {}) };
    const cursor = realDb.collection(name).find({}, { projection }).batchSize(2000);
    let batch = [];
    let rows = 0;
    for await (const doc of cursor) {
      batch.push(doc);
      if (batch.length === 2000) {
        await copy.collection(name).insertMany(batch, { ordered: false });
        rows += batch.length;
        batch = [];
      }
    }
    if (batch.length) {
      await copy.collection(name).insertMany(batch, { ordered: false });
      rows += batch.length;
    }
    totalRows += rows;
    if (field) {
      // The same rules as the real collection, so the index script meets what
      // it would meet there.
      const specs = await realDb.collection(name).indexes().catch(() => []);
      for (const spec of specs) {
        if (spec.name === "_id_") continue;
        const keys = Object.keys(spec.key);
        if (!keys.every((k) => k === field || k === "countryCode")) continue;
        const { key, name: indexName, v, ns, background, ...options } = spec;
        await copy.collection(name).createIndex(key, { name: indexName, ...options });
      }
    }
    console.log(`  ${name.padEnd(26)} ${String(rows).padStart(8)} rows`);
  }
  // --- 3. the real database is closed before anything is changed --------------
  await real.close();
  console.log(`Copied ${totalRows} rows. The connection to the real database is now closed.\n`);

  // --- 4. the scripts, on the copy --------------------------------------------
  const log = (line) => console.log("  " + line);
  console.log("BACKFILL, report only:");
  const before = await backfill.backfillCountryQa(copy, { apply: false, log });
  console.log("\nBACKFILL, for real (on the copy):");
  const applied = await backfill.backfillCountryQa(copy, { apply: true, log });
  const again = await backfill.backfillCountryQa(copy, { apply: false });
  const sum = (rows, k) => rows.reduce((n, r) => n + r[k], 0);
  console.log(
    `\n  before: ${sum(before, "missing")} rows without a country; written: ${sum(applied, "updated")}; ` +
      `after: ${sum(again, "missing")} without a country.`
  );
  // Nothing but countryCode may differ: every row is still there.
  const kept = await Promise.all(collections.map((c) => copy.collection(c).countDocuments({})));
  console.log(`  rows after: ${kept.reduce((a, b) => a + b, 0)} (copied ${totalRows}).`);
  const second = await backfill.backfillCountryQa(copy, { apply: true });
  console.log(`  run a second time: ${sum(second, "updated")} rows written (expected 0).`);

  console.log("\nUNIQUE RULES, report only:");
  const report = await indexes.migrateCountryUniqueIndexes(copy, { apply: false, log });
  console.log("\nUNIQUE RULES, for real (on the copy):");
  const done = await indexes.migrateCountryUniqueIndexes(copy, { apply: true, log });
  console.log(`  applied: ${done.applied}, refused: ${done.refused}`);
  const final = await indexes.migrateCountryUniqueIndexes(copy, { apply: false, log });
  const twice = await indexes.migrateCountryUniqueIndexes(copy, { apply: true });
  console.log(`  run a second time: applied ${twice.applied}, actions ${JSON.stringify(twice.collections.map((c) => c.action))}`);
  void report;
  void final;

  await local.close();
  await memory.stop();
  await mongoose.disconnect().catch(() => {});
  console.log("\nDone. The copy is gone; the real database was only read.");
})().catch((e) => {
  console.error("trial failed:", safe(e));
  process.exit(1);
});
