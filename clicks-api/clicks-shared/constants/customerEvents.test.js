const test = require("node:test");
const assert = require("node:assert/strict");
const { customerCopyForEvent } = require("./customerEvents");

test("money messages name the job's own currency (18 Dec 2026)", () => {
  const egypt = customerCopyForEvent("paymentConfirmed", { amount: 300, currency: "EGP" });
  assert.equal(egypt.body, "Payment of EGP 300.00 confirmed. Thank you!");
  assert.match(egypt.body_ar, /300\.00 ج\.م/);
  assert.doesNotMatch(`${egypt.body} ${egypt.body_ar}`, /QAR|ر\.ق/);

  // Nothing sent: riyals, exactly as before countries.
  const qatar = customerCopyForEvent("paymentConfirmed", { amount: 150 });
  assert.equal(qatar.body, "Payment of QAR 150.00 confirmed. Thank you!");
  assert.match(qatar.body_ar, /150\.00 ر\.ق/);

  const refund = customerCopyForEvent("refundProcessed", { amount: 50, currency: "EGP" });
  assert.match(refund.body, /^We refunded EGP 50\.00\./);

  const fee = customerCopyForEvent("inspectionFeeDue", { amount: 100, currency: "QAR" });
  assert.match(fee.body, /^Pay the QAR 100\.00 inspection fee/);
});

test("the messages say Sanad RSA, not Clicks", () => {
  const events = ["jobCompleted", "sosInCall", "supportTicketReply", "noSuchEvent"];
  for (const event of events) {
    const copy = customerCopyForEvent(event, {});
    const text = Object.values(copy).join(" ");
    assert.doesNotMatch(text, /Clicks|كليكس/, event);
  }
  assert.match(customerCopyForEvent("jobCompleted").body, /Sanad RSA/);
  assert.equal(customerCopyForEvent("noSuchEvent").title, "Sanad RSA");
});
