#!/usr/bin/env node
/**
 * The head-office morning digest: yesterday in each country, in a few lines,
 * with the group in US dollars and what needs attention.
 *
 *   node scripts/send-head-office-digest.js --print     # show it, send nothing
 *   node scripts/send-head-office-digest.js             # email it
 *
 * Nothing runs this by itself. To have it every morning, schedule the second
 * command (a Railway cron, for example). It only reads the database.
 *
 * To send it needs:
 *   HEAD_OFFICE_DIGEST_TO                   who gets it, separated by commas
 *   AZURE_COMMUNICATION_CONNECTION_STRING   the same mail account the admin uses
 *   AZURE_EMAIL_FROM
 * Without them it prints the digest and says what is missing.
 */
const path = require("path");

async function main() {
  require("dotenv").config();
  const printOnly = process.argv.includes("--print");
  const mongoose = require("../clicks-shared/mongoose");
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  try {
    const { digest } = require("../clicks-admin-api/src/services/superFinance");
    const mail = await digest();
    console.log(mail.text);

    const to = String(process.env.HEAD_OFFICE_DIGEST_TO || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const connection = process.env.AZURE_COMMUNICATION_CONNECTION_STRING;
    const from = process.env.AZURE_EMAIL_FROM;
    if (printOnly) return;
    const missing = [
      !to.length && "HEAD_OFFICE_DIGEST_TO",
      !connection && "AZURE_COMMUNICATION_CONNECTION_STRING",
      !from && "AZURE_EMAIL_FROM",
    ].filter(Boolean);
    if (missing.length) {
      console.log(`\nNot sent. Missing: ${missing.join(", ")}.`);
      process.exitCode = 2;
      return;
    }
    const { EmailClient } = require(path.join(
      __dirname,
      "..",
      "clicks-admin-api",
      "node_modules",
      "@azure",
      "communication-email"
    ));
    const client = new EmailClient(connection);
    const poller = await client.beginSend({
      senderAddress: from,
      content: { subject: mail.subject, plainText: mail.text, html: mail.html },
      recipients: { to: to.map((address) => ({ address })) },
    });
    await poller.pollUntilDone();
    console.log(`\nSent to ${to.length} ${to.length === 1 ? "person" : "people"}.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("failed:", String(err.message).replace(/mongodb(\+srv)?:\/\/\S+/g, "[address hidden]"));
  process.exit(1);
});
