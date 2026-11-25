#!/usr/bin/env node
/**
 * Per-market unique indexes. REPORT ONLY unless --apply is given, and --apply
 * is for a person to run, on a backup first, as its own step.
 *
 * Some values are unique across the whole database today and should become
 * unique inside one market, so that two markets can each hold the same value:
 *
 *   vehicles.plateNumber           -> (countryCode, plateNumber)
 *   vehicleinsurances.plateNumber  -> (countryCode, plateNumber)
 *   subscriptionplans.code         -> (countryCode, code)   Egypt may also sell "plus"
 *
 * Deliberately NOT changed:
 *   customers.phone_number   stays unique everywhere. A customer is one
 *                            account in every market; never split by country.
 *   jobs.job_reference       is not unique today (plain index), so there is
 *                            nothing to migrate.
 *   jobs.legacy_id           the old Qatar system's ids; an import guard only.
 *
 *   node scripts/migrate-country-unique-indexes.js            # report only
 *   node scripts/migrate-country-unique-indexes.js --apply    # change the indexes
 *
 * It refuses to change anything while ANY of the collections above still has
 * a row without countryCode: a unique index on (countryCode, value) treats
 * "no country" as its own bucket, so rows would slip past the rule. Give
 * every row its market first (scripts/backfill-country-qa.js for the
 * collections it covers; vehicles and insurance records need the field added
 * to their models before this can run for them).
 *
 * With --apply, per collection: the new index is built first, the old one is
 * dropped only after it exists. Safe to run twice.
 *
 * IMPORTANT for whoever applies it: the models still declare the old rule
 * (`unique: true` on plateNumber / code). Replace those declarations with the
 * compound index in the same release, or a later sync-indexes run will put
 * the old index back.
 */
const MISSING_COUNTRY = { $or: [{ countryCode: { $exists: false } }, { countryCode: null }] };

const TARGETS = [
  { collection: "vehicles", field: "plateNumber" },
  { collection: "vehicleinsurances", field: "plateNumber" },
  { collection: "subscriptionplans", field: "code" },
];

const newIndexName = (field) => `country_${field}_unique`;

/** The single-field unique index on `field`, if the collection has one. */
function findOldIndex(indexes, field) {
  return (
    indexes.find(
      (i) => i.unique === true && Object.keys(i.key).length === 1 && i.key[field] === 1
    ) || null
  );
}

function findNewIndex(indexes, field) {
  return (
    indexes.find(
      (i) =>
        i.unique === true &&
        Object.keys(i.key).length === 2 &&
        i.key.countryCode === 1 &&
        i.key[field] === 1
    ) || null
  );
}

/**
 * @param {import("mongodb").Db} db
 * @param {{ apply?: boolean, log?: (line: string) => void }} [options]
 * @returns {Promise<{ applied: boolean, refused: boolean, collections: object[] }>}
 */
async function migrateCountryUniqueIndexes(db, { apply = false, log = () => {} } = {}) {
  const collections = [];
  for (const target of TARGETS) {
    const col = db.collection(target.collection);
    const indexes = await col.indexes().catch(() => []);
    const total = await col.estimatedDocumentCount().catch(() => 0);
    const withoutCountry = total ? await col.countDocuments(MISSING_COUNTRY) : 0;
    // The same value twice inside one market would stop the new index.
    const clashes = total
      ? await col
          .aggregate([
            { $group: { _id: { c: "$countryCode", v: `$${target.field}` }, n: { $sum: 1 } } },
            { $match: { n: { $gt: 1 } } },
            { $limit: 5 },
          ])
          .toArray()
      : [];
    const oldIndex = findOldIndex(indexes, target.field);
    const newIndex = findNewIndex(indexes, target.field);
    collections.push({
      ...target,
      total,
      withoutCountry,
      clashes: clashes.length,
      oldIndex: oldIndex ? oldIndex.name : null,
      newIndex: newIndex ? newIndex.name : null,
      action: "none",
    });
    log(
      `${target.collection}.${target.field}: rows ${total}, without a country ${withoutCountry}, ` +
        `clashes inside a market ${clashes.length}, old index ${oldIndex ? oldIndex.name : "absent"}, ` +
        `new index ${newIndex ? newIndex.name : "absent"}`
    );
  }

  const blocked = collections.filter((c) => c.withoutCountry > 0 || c.clashes > 0);
  if (!apply) {
    log(
      blocked.length
        ? `Report only. --apply would be refused: ${blocked.map((c) => c.collection).join(", ")} ` +
            "still have rows without a country (or clashing values)."
        : "Report only. Run again with --apply to change the indexes."
    );
    return { applied: false, refused: blocked.length > 0, collections };
  }
  if (blocked.length) {
    log(
      `REFUSED, nothing changed: ${blocked
        .map((c) => `${c.collection} (${c.withoutCountry} without a country, ${c.clashes} clashes)`)
        .join("; ")}.`
    );
    return { applied: false, refused: true, collections };
  }

  for (const c of collections) {
    const col = db.collection(c.collection);
    if (!c.newIndex) {
      await col.createIndex(
        { countryCode: 1, [c.field]: 1 },
        { unique: true, name: newIndexName(c.field) }
      );
      c.newIndex = newIndexName(c.field);
      c.action = "created";
    }
    if (c.oldIndex) {
      await col.dropIndex(c.oldIndex);
      c.action = c.action === "created" ? "created, old dropped" : "old dropped";
      c.oldIndex = null;
    }
    log(`${c.collection}.${c.field}: ${c.action}`);
  }
  return { applied: true, refused: false, collections };
}

async function main() {
  require("dotenv").config();
  const mongoose = require("../clicks-shared/mongoose");
  const apply = process.argv.includes("--apply");
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  try {
    const result = await migrateCountryUniqueIndexes(mongoose.connection.db, {
      apply,
      log: (line) => console.log(line),
    });
    if (result.refused && apply) process.exitCode = 2;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("failed:", String(err.message).replace(/mongodb(\+srv)?:\/\/\S+/g, "[address hidden]"));
    process.exit(1);
  });
}

module.exports = { migrateCountryUniqueIndexes, TARGETS, newIndexName };
