// Sends the local test server the signed "paid" message SkipCash sends when a
// card link is paid (the phone's browsers needed a first-run sign-in, so the
// sandbox page could not be paid on the phone). Secret read from the main
// folder's tech .env, never printed. Local server only.
//   node paid_webhook.js <clicks-api dir> <paymentId> <saleId> <amount>
const path = require("path");
const fs = require("fs");
const [api, paymentId, saleId, amount] = process.argv.slice(2);
const env = fs.readFileSync("C:/Users/TS/Downloads/clicks-workspace/clicks-api/clicks-customer-tech-api/.env", "utf8");
const secret = (env.match(/^SKIPCASH_WEBHOOK_SECRET=(.*)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, "");
const envName = (env.match(/^SKIPCASH_ENV=(.*)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, "");
if (envName !== "sandbox") throw new Error("refusing: not the sandbox");
const { signWebhookPayload } = require(path.join(api, "clicks-shared/utils/skipcash"));
const payload = {
  PaymentId: paymentId,
  Amount: Number(amount).toFixed(2),
  StatusId: 2,
  TransactionId: `phone-test-${Date.now()}`,
  Custom1: saleId,
  Custom2: "membership",
  VisaId: "phone-test",
};
fetch("http://127.0.0.1:5098/api/webhooks/skipcash", {
  method: "POST",
  headers: { "content-type": "application/json", authorization: signWebhookPayload(payload, secret) },
  body: JSON.stringify(payload),
}).then(async (r) => console.log(r.status, (await r.text()).slice(0, 300)));
