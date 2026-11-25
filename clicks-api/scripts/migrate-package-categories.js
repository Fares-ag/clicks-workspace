#!/usr/bin/env node
/**
 * One-off, for a database that already has plans or memberships from before
 * packages had categories.
 *
 * Before: one live membership per car (unique index
 * "active_membership_per_vehicle"). Now: one live package per CATEGORY per
 * car (index "active_package_per_vehicle_category"). Until the old index is
 * dropped it still refuses a second package on a car, whatever its category.
 *
 * What it does:
 *   1. gives every plan and membership without a category the value "general";
 *   2. drops the old index;
 *   3. creates the new one.
 *
 *   node scripts/migrate-package-categories.js            # report only
 *   node scripts/migrate-package-categories.js --apply    # make the changes
 *
 * Safe to run twice. Run it after deploying the code that knows categories:
 * older code keeps working with the old index in place.
 */
require("dotenv").config();
const mongoose = require("mongoose");

const APPLY = process.argv.includes("--apply");
const OLD_INDEX = "active_membership_per_vehicle";
const NEW_INDEX = "active_package_per_vehicle_category";
const MISSING = { $or: [{ category: { $exists: false } }, { category: null }, { category: "" }] };

(async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  const plans = db.collection("subscriptionplans");
  const subs = db.collection("customersubscriptions");

  const plansToFill = await plans.countDocuments(MISSING);
  const subsToFill = await subs.countDocuments(MISSING);
  const indexes = await subs.indexes().catch(() => []);
  const hasOld = indexes.some((i) => i.name === OLD_INDEX);
  const hasNew = indexes.some((i) => i.name === NEW_INDEX);
  console.log(`plans without a category:        ${plansToFill}`);
  console.log(`memberships without a category:  ${subsToFill}`);
  console.log(`old index present: ${hasOld} | new index present: ${hasNew}`);

  // The new index must be creatable: no car may hold two live packages of
  // one category. (It cannot under the old index, but check, do not assume.)
  const clashes = await subs
    .aggregate([
      { $match: { status: "active" } },
      { $group: { _id: { v: "$customer_vehicle_id", c: { $ifNull: ["$category", "general"] } }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
    ])
    .toArray();
  if (clashes.length) {
    console.log(`STOP: ${clashes.length} car(s) hold two live packages of one category. Nothing changed.`);
    await mongoose.disconnect();
    process.exit(2);
  }

  if (!APPLY) {
    console.log("Report only. Run again with --apply to make the changes.");
    await mongoose.disconnect();
    return;
  }

  if (plansToFill) await plans.updateMany(MISSING, { $set: { category: "general" } });
  if (subsToFill) await subs.updateMany(MISSING, { $set: { category: "general" } });
  if (hasOld) await subs.dropIndex(OLD_INDEX);
  if (!hasNew) {
    await subs.createIndex(
      { customer_vehicle_id: 1, category: 1 },
      { unique: true, name: NEW_INDEX, partialFilterExpression: { status: "active" } }
    );
  }
  console.log("Done: categories filled, old index dropped, new index in place.");
  await mongoose.disconnect();
})().catch((err) => {
  console.error("failed:", String(err.message).replace(/mongodb(\+srv)?:\/\/\S+/g, "[address hidden]"));
  process.exit(1);
});
