#!/usr/bin/env node
/**
 * One-off, for a database that has rows from before markets existed.
 *
 * Every customer, technician, job, SOS, booking, lead, package, plan,
 * business, partner, payment, receipt, refund, notification, ticket, fleet
 * vehicle, insurance record, onboarding record, audit entry and technician
 * activity entry now carries the market it belongs to (`countryCode`). Rows
 * written before that have no value. The server already reads them as
 * Qatar's, so nothing breaks while they stay as they are; this script writes
 * "QA" onto them so later steps (the per-market unique indexes) can rely on
 * the field being there.
 *
 *   node scripts/backfill-country-qa.js            # report only
 *   node scripts/backfill-country-qa.js --apply    # write countryCode: "QA"
 *
 * It only ever sets countryCode where it is missing or null. It does not
 * touch any other field (not updatedAt, not payment provider ids), does not
 * create or drop an index, and is safe to run twice. Run it against a backup
 * first.
 */
const COUNTRY = "QA";
const MISSING = { $or: [{ countryCode: { $exists: false } }, { countryCode: null }] };

/** The collections that carry a market (plan section 1.2). */
function targetCollections() {
  const models = require("../clicks-shared/models");
  return [
    "Customer",
    "Technician",
    "Admin",
    "Job",
    "SOSRequest",
    "ServiceRequest",
    "Lead",
    "CustomerSubscription",
    "SubscriptionPlan",
    "Business",
    "Partner",
    "PaymentAttempt",
    "Receipt",
    "Refund",
    "Notification",
    "SupportTicket",
    "ContactUs",
    "Vehicle",
    "VehicleInsurance",
    "CustomerOnboarding",
    "AdminAuditLog",
    "TechnicianActivityLog",
    "TechnicianEarnings",
    "TechnicianEarningEntry",
    "TechnicianSettlement",
    "FinanceUser",
    "FinanceCashMovement",
    "FinanceAuditLog",
    "Vendor",
    "VendorPurchase",
    "FreeInspection",
    "AccountDeletionRequest",
  ].map((name) => ({ name, collection: models[name].collection.name }));
}

/**
 * @param {import("mongodb").Db} db
 * @param {{ apply?: boolean, log?: (line: string) => void }} [options]
 * @returns {Promise<Array<{ name: string, collection: string, total: number, missing: number, updated: number }>>}
 */
async function backfillCountryQa(db, { apply = false, log = () => {} } = {}) {
  const report = [];
  for (const { name, collection } of targetCollections()) {
    const col = db.collection(collection);
    const total = await col.estimatedDocumentCount();
    const missing = await col.countDocuments(MISSING);
    let updated = 0;
    if (apply && missing > 0) {
      // The driver, not mongoose: nothing but countryCode changes.
      const res = await col.updateMany(MISSING, { $set: { countryCode: COUNTRY } });
      updated = res.modifiedCount;
    }
    report.push({ name, collection, total, missing, updated });
    log(
      `${name.padEnd(22)} rows ${String(total).padStart(8)}   without a country ${String(missing).padStart(8)}` +
        (apply ? `   written ${String(updated).padStart(8)}` : "")
    );
  }
  return report;
}

async function main() {
  require("dotenv").config();
  const mongoose = require("../clicks-shared/mongoose");
  const apply = process.argv.includes("--apply");
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  try {
    const report = await backfillCountryQa(mongoose.connection.db, {
      apply,
      log: (line) => console.log(line),
    });
    const missing = report.reduce((n, r) => n + r.missing, 0);
    const updated = report.reduce((n, r) => n + r.updated, 0);
    if (apply) {
      console.log(`Done: countryCode "${COUNTRY}" written on ${updated} row(s).`);
    } else {
      console.log(
        `Report only: ${missing} row(s) have no country. Run again with --apply to write "${COUNTRY}" on them.`
      );
    }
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

module.exports = { backfillCountryQa, targetCollections, MISSING };
