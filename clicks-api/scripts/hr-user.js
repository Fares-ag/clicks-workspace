#!/usr/bin/env node
/**
 * Makes an HR portal login, or resets one. This is how a country's first HR
 * manager gets in; after that, managers add logins in the portal's Settings.
 *
 * Usage (from clicks-api):
 *   node scripts/hr-user.js add <email> "<name>" <manager|officer|head_office> [country code, default QA]
 *   node scripts/hr-user.js reset <email>
 *
 * `add` prints a one-time password. The person signs in with it, sets up the
 * authenticator app when asked, then changes the password in Settings.
 * `reset` gives a new one-time password and clears two-step (lost phone).
 *
 * Refuses a database that is not local unless HR_USER_ALLOW_PRODUCTION=true.
 */
const path = require("path");
const crypto = require("crypto");
const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

require("../clicks-admin-api/node_modules/dotenv").config({
  path: path.join(__dirname, "../clicks-admin-api/.env"),
});

// The same mongoose the models are built on (a second copy would never be connected).
const mongoose = require("../clicks-shared/mongoose");
const bcrypt = require("../clicks-admin-api/node_modules/bcryptjs");
const HrUser = require("../clicks-shared/models/HrUser");
const Country = require("../clicks-shared/models/Country");

const ROLES = HrUser.HR_ROLES;
const oneTimePassword = () => crypto.randomBytes(12).toString("base64url");

async function main() {
  const [action, emailArg, name, role, countryArg] = process.argv.slice(2);
  const email = String(emailArg || "").trim().toLowerCase();
  if (!["add", "reset"].includes(action) || !email) {
    throw new Error('Usage: node scripts/hr-user.js add <email> "<name>" <role> [country]  |  reset <email>');
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI missing (clicks-admin-api/.env)");
  const hostMatch = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i);
  const hosts = hostMatch ? hostMatch[1].split(",") : [];
  const isLocal = hosts.length > 0 && hosts.every((h) => /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(h.trim()));
  if (!isLocal && process.env.HR_USER_ALLOW_PRODUCTION !== "true") {
    throw new Error("Refusing a database that is not local without HR_USER_ALLOW_PRODUCTION=true");
  }

  await mongoose.connect(uri);
  const password = oneTimePassword();
  const hash = bcrypt.hashSync(password, 10);

  if (action === "add") {
    if (!name || !ROLES.includes(role)) throw new Error(`Give a name and a role: ${ROLES.join(", ")}`);
    const countryCode = String(countryArg || "QA").trim().toUpperCase();
    if (!(await Country.exists({ code: countryCode }))) throw new Error(`There is no country ${countryCode}`);
    if (await HrUser.exists({ email })) throw new Error(`An HR login for ${email} already exists (use reset)`);
    await HrUser.create({ name, email, role, countryCode, password: hash });
    console.log(`HR login made: ${email} (${role}, ${countryCode})`);
  } else {
    const user = await HrUser.findOne({ email });
    if (!user) throw new Error(`There is no HR login for ${email}`);
    user.password = hash;
    user.set("twoStep", { secret: null, pending: null, enabledAt: null, lastCounter: null });
    user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
    user.isActive = true;
    await user.save();
    console.log(`HR login reset: ${email}. Two-step is set up again at the next sign-in.`);
  }
  console.log(`One-time password: ${password}`);
  console.log("Give it to the person privately. They change it in Settings after signing in.");
}

main()
  .catch((err) => {
    console.error(err.message || err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
