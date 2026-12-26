// Saved cards (owner's go-ahead, 20 Nov 2026). A customer who ticks "Save
// Card" on SkipCash's page can pay with that card next time: SkipCash gives a
// token, we keep the token with the brand and last four digits, and a later
// payment opened with it lands on the bank's one-time-code step. We never hold
// a card number. Off unless SKIPCASH_SAVED_CARDS=true.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  seedAdmin,
  seedCustomer,
  seedCustomerJob,
  seedCustomerVehicle,
  seedSource,
  seedTechnician,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { customerToken, adminToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash, sendWebhook } = require("../helpers/skipcash");
const {
  Job,
  SOSRequest,
  PaymentAttempt,
  SavedCard,
  SubscriptionPlan,
  CustomerSubscription,
} = require("../../clicks-shared/models");
const savedCards = require("../../clicks-shared/services/savedCards");
const inspectionFee = require("../../clicks-shared/services/inspectionFee");
const { seedMembershipPlans } = require("../../clicks-shared/services/membershipPlans");

const DISPATCHER = "507f1f77bcf86cd799439021";

let techApp;
let adminApp;
let sc;

beforeAll(async () => {
  configureSkipcashEnv();
  process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
  await connectTestDb();
  await SOSRequest.init();
  await SavedCard.init();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  delete process.env.SKIPCASH_SAVED_CARDS;
  delete process.env.SOS_INSPECTION_FEE_QAR;
  savedCards.setFetchImpl(null);
  inspectionFee.setAssignmentNotifier(null);
  await disconnectTestDb();
});

beforeEach(async () => {
  process.env.SKIPCASH_SAVED_CARDS = "true";
  delete process.env.SOS_INSPECTION_FEE_QAR;
  await clearCollections();
  sc = fakeSkipcash();
  techApp.set("skipcashFetch", sc.fetch);
  savedCards.setFetchImpl(sc.fetch);
  inspectionFee.setAssignmentNotifier(async () => {});
});

const as = (customer) => bearer(customerToken(customer._id));

const jobSession = (customer, job, body = {}) =>
  request(techApp).post(`/api/jobs/${job._id}/skipcash/session`).set(as(customer)).send(body);

const jobWebhook = (job, session, extra = {}) =>
  sendWebhook(techApp, {
    PaymentId: session.payment_id,
    Amount: session.amount,
    StatusId: 2,
    TransactionId: `tx-${session.payment_id}`.slice(0, 40),
    Custom1: String(job._id),
    VisaId: "visa",
    ...extra,
  });

const listCards = async (customer) => {
  await savedCards.backgroundIdle();
  return request(techApp).get("/api/payment-cards").set(as(customer));
};

/** A customer pays a job on SkipCash's page and ticks "Save Card". */
async function payAndSave(customer, { tokenId = "tok-visa-1111", card = {}, price = 150 } = {}) {
  const job = await seedCustomerJob({ customer, jobStatus: "completed", price });
  const session = (await jobSession(customer, job)).body;
  sc.saveCardOn(session.payment_id, { tokenId, ...card });
  sc.setStatus(session.payment_id, 2);
  expect((await jobWebhook(job, session)).status).toBe(200);
  await savedCards.backgroundIdle();
  return { job, session };
}

describe("Keeping a card", () => {
  test("a payment with Save Card ticked leaves the card on the customer's list", async () => {
    const customer = await seedCustomer();
    await payAndSave(customer);

    const res = await listCards(customer);
    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(true);
    expect(res.body.cards).toHaveLength(1);
    expect(res.body.cards[0]).toMatchObject({
      brand: "visa",
      last4: "1111",
      expiry: "03/2031",
      expired: false,
    });
  });

  test("the token never leaves the server", async () => {
    const customer = await seedCustomer();
    await payAndSave(customer, { tokenId: "tok-secret-value" });
    const res = await listCards(customer);
    expect(JSON.stringify(res.body)).not.toContain("tok-secret-value");
    const row = await SavedCard.findOne({ customer_id: customer._id });
    expect(row.token_id).toBe("tok-secret-value");
    expect(JSON.stringify(row)).not.toContain("tok-secret-value");
  });

  test("a payment without Save Card keeps nothing", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    const session = (await jobSession(customer, job)).body;
    sc.setStatus(session.payment_id, 2);
    await jobWebhook(job, session);
    expect((await listCards(customer)).body.cards).toEqual([]);
    expect(await SavedCard.countDocuments()).toBe(0);
  });

  test("a token in the webhook alone is not trusted: SkipCash is asked", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    const session = (await jobSession(customer, job)).body;
    sc.setStatus(session.payment_id, 2);
    // The webhook claims a token SkipCash's own record does not have.
    await jobWebhook(job, session, { TokenId: "tok-forged", CardNubmer: "400000******0002" });
    await savedCards.backgroundIdle();
    expect(await SavedCard.countDocuments()).toBe(0);
  });

  test("the same card saved again is one row, with the newest token", async () => {
    const customer = await seedCustomer();
    await payAndSave(customer, { tokenId: "tok-old" });
    await payAndSave(customer, { tokenId: "tok-new" });
    const rows = await SavedCard.find({ customer_id: customer._id, removed_at: null });
    expect(rows).toHaveLength(1);
    expect(rows[0].token_id).toBe("tok-new");
  });

  test("two different cards are two rows; the list is capped at five", async () => {
    const customer = await seedCustomer();
    for (let i = 0; i < 7; i += 1) {
      await payAndSave(customer, {
        tokenId: `tok-${i}`,
        card: { cardNumber: `51000000****100${i}`, cardType: 2 },
      });
    }
    const cards = (await listCards(customer)).body.cards;
    expect(cards).toHaveLength(savedCards.MAX_CARDS);
    expect(cards.every((c) => c.brand === "mastercard")).toBe(true);
    // The two oldest went.
    expect(cards.map((c) => c.last4).sort()).toEqual(["1002", "1003", "1004", "1005", "1006"]);
  });

  test("a payment made with Apple Pay or Google Pay keeps no card", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    const session = (await jobSession(customer, job)).body;
    const payment = sc.saveCardOn(session.payment_id, { tokenId: "tok-wallet" });
    payment.cardType = "Apple Pay";
    sc.setStatus(session.payment_id, 2);
    await jobWebhook(job, session);
    await savedCards.backgroundIdle();
    expect(await SavedCard.countDocuments()).toBe(0);
  });

  test("the card is kept even when SkipCash cannot describe it", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    const session = (await jobSession(customer, job)).body;
    sc.saveCardOn(session.payment_id, { tokenId: "tok-nodetails", cardType: 2 });
    sc.tokens.delete("tok-nodetails"); // the details lookup comes back empty
    sc.setStatus(session.payment_id, 2);
    await jobWebhook(job, session);
    const cards = (await listCards(customer)).body.cards;
    // Labelled from the payment's own masked number and scheme.
    expect(cards[0]).toMatchObject({ brand: "mastercard", last4: "1111", expiry: "" });
  });

  test("SkipCash being down when the payment lands does not disturb the payment", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    const session = (await jobSession(customer, job)).body;
    sc.saveCardOn(session.payment_id, { tokenId: "tok-down" });
    sc.setStatus(session.payment_id, 2);
    sc.failLookups(true);
    const hook = await jobWebhook(job, session);
    expect(hook.status).toBe(200);
    expect((await Job.findById(job._id)).payment_status).toBe("paid");
    await savedCards.backgroundIdle();
    expect(await SavedCard.countDocuments()).toBe(0);
  });

  test("the job is paid at once, while SkipCash is still being asked about the card", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    const session = (await jobSession(customer, job)).body;
    sc.saveCardOn(session.payment_id, { tokenId: "tok-late" });
    sc.setStatus(session.payment_id, 2);
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    savedCards.setFetchImpl(async (...args) => {
      await gate;
      return sc.fetch(...args);
    });
    try {
      expect((await jobWebhook(job, session)).status).toBe(200);
      expect((await Job.findById(job._id)).payment_status).toBe("paid");
      expect(await SavedCard.countDocuments()).toBe(0);
    } finally {
      release();
      await savedCards.backgroundIdle();
      savedCards.setFetchImpl(sc.fetch);
    }
    expect(await SavedCard.countDocuments()).toBe(1);
  });

  test("a slow SkipCash does not hold up the payment", async () => {
    const customer = await seedCustomer();
    const attempt = await PaymentAttempt.create({
      kind: "job",
      customer_id: customer._id,
      provider_payment_id: "pay-slow",
      amount: 10,
      status: "paid",
    });
    const never = () => new Promise(() => {});
    const started = Date.now();
    const kept = await savedCards.captureFromPaidAttempt(attempt, { fetchImpl: never, timeoutMs: 50 });
    expect(kept).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test("switched off: nothing is asked of SkipCash and nothing is kept", async () => {
    delete process.env.SKIPCASH_SAVED_CARDS;
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    const session = (await jobSession(customer, job)).body;
    sc.saveCardOn(session.payment_id, { tokenId: "tok-off" });
    sc.setStatus(session.payment_id, 2);
    const getsBefore = sc.calls.get;
    await jobWebhook(job, session);
    expect(sc.calls.get).toBe(getsBefore);
    expect(sc.calls.cardDetails).toBe(0);
    expect(await SavedCard.countDocuments()).toBe(0);
    const res = await listCards(customer);
    expect(res.body).toEqual({ enabled: false, cards: [] });
  });

  test("the app is told whether saved cards are on", async () => {
    const on = await request(techApp).get("/api/config/public");
    expect(on.body.flags.saved_cards).toBe(true);
    delete process.env.SKIPCASH_SAVED_CARDS;
    const off = await request(techApp).get("/api/config/public");
    expect(off.body.flags.saved_cards).toBe(false);
  });
});

describe("Paying with a saved card", () => {
  async function customerWithCard(tokenId = "tok-visa-1111") {
    const customer = await seedCustomer();
    await payAndSave(customer, { tokenId });
    const [card] = (await listCards(customer)).body.cards;
    return { customer, card };
  }

  test("a job: the payment is opened with the card's token", async () => {
    const { customer, card } = await customerWithCard();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 220 });
    const res = await jobSession(customer, job, { card_id: card.id });
    expect(res.status).toBe(200);
    expect(res.body.pay_url).toBeTruthy();
    expect(sc.payments.get(res.body.payment_id).paidWithToken).toBe("tok-visa-1111");
    const attempt = await PaymentAttempt.findOne({ provider_payment_id: res.body.payment_id });
    expect(String(attempt.saved_card_id)).toBe(card.id);

    // The bank's code is entered on SkipCash's page; then it is paid as usual.
    sc.setStatus(res.body.payment_id, 2);
    expect((await jobWebhook(job, res.body)).status).toBe(200);
    expect((await Job.findById(job._id)).payment_status).toBe("paid");
    const row = await SavedCard.findById(card.id);
    expect(row.last_used_at).toBeTruthy();
    expect(await SavedCard.countDocuments({ customer_id: customer._id })).toBe(1);
  });

  test("a double tap with the same card gets the same link", async () => {
    const { customer, card } = await customerWithCard();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 220 });
    const first = await jobSession(customer, job, { card_id: card.id });
    const second = await jobSession(customer, job, { card_id: card.id });
    expect(second.body.payment_id).toBe(first.body.payment_id);
    expect(second.body.reused).toBe(true);
  });

  test("changing the way to pay opens a new link and retires the old one", async () => {
    const { customer, card } = await customerWithCard();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 220 });
    const page = await jobSession(customer, job); // SkipCash's ordinary page
    const withCard = await jobSession(customer, job, { card_id: card.id });
    expect(withCard.status).toBe(200);
    expect(withCard.body.payment_id).not.toBe(page.body.payment_id);
    const old = await PaymentAttempt.findOne({ provider_payment_id: page.body.payment_id });
    expect(old.status).toBe("cancelled");
    // And back again.
    const again = await jobSession(customer, job);
    expect(again.body.payment_id).not.toBe(withCard.body.payment_id);
    expect(sc.payments.get(again.body.payment_id).paidWithToken).toBe("");
  });

  test("not while the first link is being paid: no second link", async () => {
    const { customer, card } = await customerWithCard();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 220 });
    const page = await jobSession(customer, job);
    sc.setStatus(page.body.payment_id, 12); // the customer pressed Pay on it
    const createsBefore = sc.calls.create;
    const res = await jobSession(customer, job, { card_id: card.id });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("CHECKOUT_IN_PROGRESS");
    expect(sc.calls.create).toBe(createsBefore);
    const old = await PaymentAttempt.findOne({ provider_payment_id: page.body.payment_id });
    expect(old.status).toBe("pending");
  });

  test("someone else's card is refused", async () => {
    const { card } = await customerWithCard();
    const other = await seedCustomer();
    const job = await seedCustomerJob({ customer: other, jobStatus: "completed", price: 90 });
    const createsBefore = sc.calls.create;
    const res = await jobSession(other, job, { card_id: card.id });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("SAVED_CARD_NOT_FOUND");
    expect(sc.calls.create).toBe(createsBefore);
  });

  test("an expired card is refused before SkipCash is asked", async () => {
    const { customer, card } = await customerWithCard();
    await SavedCard.updateOne({ _id: card.id }, { $set: { expiry: "01/2020" } });
    expect((await listCards(customer)).body.cards[0].expired).toBe(true);
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 90 });
    const res = await jobSession(customer, job, { card_id: card.id });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SAVED_CARD_EXPIRED");
  });

  test("a card SkipCash no longer accepts is taken off the list", async () => {
    const { customer, card } = await customerWithCard("tok-gone");
    sc.forgetToken("tok-gone");
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 90 });
    const res = await jobSession(customer, job, { card_id: card.id });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SAVED_CARD_REJECTED");
    expect((await listCards(customer)).body.cards).toEqual([]);
    // The ordinary page still works for the same job.
    const page = await jobSession(customer, job);
    expect(page.status).toBe(200);
    expect(page.body.pay_url).toBeTruthy();
  });

  test("with saved cards switched off a card cannot be used", async () => {
    const { customer, card } = await customerWithCard();
    delete process.env.SKIPCASH_SAVED_CARDS;
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 90 });
    const res = await jobSession(customer, job, { card_id: card.id });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SAVED_CARD_UNAVAILABLE");
  });

  test("the SOS inspection fee can be paid with a saved card", async () => {
    process.env.SOS_INSPECTION_FEE_QAR = "100";
    const { customer, card } = await customerWithCard();
    await seedAdmin({ _id: DISPATCHER, role: "Job Dispatcher" });
    const source = await seedSource();
    const technician = await seedTechnician();
    const sos = await SOSRequest.create({
      customer_id: customer._id,
      location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
      status: "in_call",
      claimed_by: DISPATCHER,
      claimed_at: new Date(),
    });
    const made = await request(adminApp)
      .post("/api/jobs")
      .set(bearer(adminToken("Job Dispatcher", DISPATCHER)))
      .send({
        customer_id: String(customer._id),
        clientName: "Stranded Customer",
        clientMobileNumber: customer.phone_number,
        issue: "Car will not start",
        location: "Typed by dispatch",
        dateTime: new Date().toISOString(),
        jobType: "Jump Start",
        source: String(source._id),
        sos_request_id: String(sos._id),
        assignedTechnician: String(technician._id),
      });
    const jobId = made.body.job._id;
    expect((await Job.findById(jobId)).inspection_fee.status).toBe("due");

    const res = await request(techApp)
      .post(`/api/jobs/${jobId}/inspection-fee/session`)
      .set(as(customer))
      .send({ card_id: card.id });
    expect(res.status).toBe(200);
    expect(sc.payments.get(res.body.payment_id).paidWithToken).toBe("tok-visa-1111");

    sc.setStatus(res.body.payment_id, 2);
    const hook = await sendWebhook(techApp, {
      PaymentId: res.body.payment_id,
      Amount: res.body.amount,
      StatusId: 2,
      Custom1: String(jobId),
      Custom2: "inspection_fee",
      VisaId: "visa",
    });
    expect(hook.status).toBe(200);
    const job = await Job.findById(jobId);
    expect(job.inspection_fee.status).toBe("paid");
    expect(String(job.assignedTechnician)).toBe(String(technician._id));
  });

  test("a package can be bought with a saved card", async () => {
    const { customer, card } = await customerWithCard();
    await seedMembershipPlans(SubscriptionPlan);
    const vehicle = await seedCustomerVehicle(customer);
    const plan = await SubscriptionPlan.findOne({ code: "plus" });
    const checkout = (body = {}) =>
      request(techApp)
        .post("/api/membership/checkout")
        .set(as(customer))
        .send({
          plan_id: String(plan._id),
          interval: "month",
          customer_vehicle_id: String(vehicle._id),
          ...body,
        });

    const res = await checkout({ card_id: card.id });
    expect(res.status).toBe(200);
    expect(sc.payments.get(res.body.payment_id).paidWithToken).toBe("tok-visa-1111");
    // The same choice again: the same link.
    const again = await checkout({ card_id: card.id });
    expect(again.body.payment_id).toBe(res.body.payment_id);
    // The ordinary page instead: its own link.
    const page = await checkout();
    expect(page.body.payment_id).not.toBe(res.body.payment_id);

    sc.setStatus(res.body.payment_id, 2);
    const hook = await sendWebhook(techApp, {
      PaymentId: res.body.payment_id,
      Amount: res.body.amount,
      StatusId: 2,
      Custom1: res.body.subscription_id,
      Custom2: "membership",
      VisaId: "visa",
    });
    expect(hook.status).toBe(200);
    expect((await CustomerSubscription.findById(res.body.subscription_id)).status).toBe("active");
  });
});

describe("Removing a card", () => {
  test("the customer removes a card; it can no longer be used", async () => {
    const customer = await seedCustomer();
    await payAndSave(customer);
    const [card] = (await listCards(customer)).body.cards;

    const res = await request(techApp).delete(`/api/payment-cards/${card.id}`).set(as(customer));
    expect(res.status).toBe(200);
    expect(res.body.cards).toEqual([]);

    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 90 });
    const pay = await jobSession(customer, job, { card_id: card.id });
    expect(pay.status).toBe(404);
  });

  test("nobody can remove another customer's card", async () => {
    const owner = await seedCustomer();
    await payAndSave(owner);
    const [card] = (await listCards(owner)).body.cards;
    const stranger = await seedCustomer();
    const res = await request(techApp).delete(`/api/payment-cards/${card.id}`).set(as(stranger));
    expect(res.status).toBe(404);
    expect((await listCards(owner)).body.cards).toHaveLength(1);
  });

  test("a removed card saved again comes back", async () => {
    const customer = await seedCustomer();
    await payAndSave(customer, { tokenId: "tok-back" });
    const [card] = (await listCards(customer)).body.cards;
    await request(techApp).delete(`/api/payment-cards/${card.id}`).set(as(customer));
    await payAndSave(customer, { tokenId: "tok-back" });
    const cards = (await listCards(customer)).body.cards;
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe(card.id);
  });

  test("deleting the account deletes the cards", async () => {
    const customer = await seedCustomer();
    await payAndSave(customer);
    expect(await SavedCard.countDocuments({ customer_id: customer._id })).toBe(1);
    const res = await request(techApp)
      .post("/api/customers/delete")
      .set(as(customer))
      .send({ reason: "no longer needed" });
    expect(res.status).toBe(200);
    expect(await SavedCard.countDocuments({ customer_id: customer._id })).toBe(0);
  });

  test("the list needs a signed-in customer", async () => {
    expect((await request(techApp).get("/api/payment-cards")).status).toBe(401);
  });
});

describe("Reading what SkipCash sends", () => {
  test("brand, last four digits and expiry in the shapes SkipCash uses", () => {
    expect(savedCards.brandFrom(1)).toBe("visa");
    expect(savedCards.brandFrom(2)).toBe("mastercard");
    expect(savedCards.brandFrom("", null, "MASTERCARD")).toBe("mastercard");
    expect(savedCards.brandFrom("Credit Card")).toBe("");
    expect(savedCards.last4From("411111******1111")).toBe("1111");
    expect(savedCards.last4From("1111")).toBe("1111");
    expect(savedCards.last4From(null)).toBe("");
    expect(savedCards.expiryFrom("03/2026")).toBe("03/2026");
    expect(savedCards.expiryFrom("3/26")).toBe("03/2026");
    expect(savedCards.expiryFrom("2026-03")).toBe("03/2026");
    expect(savedCards.expiryFrom("soon")).toBe("");
  });

  test("a card is good through the last day of its month", () => {
    expect(savedCards.isExpired("03/2026", new Date("2026-03-31T20:00:00Z"))).toBe(false);
    expect(savedCards.isExpired("03/2026", new Date("2026-04-01T00:00:00Z"))).toBe(true);
    expect(savedCards.isExpired("", new Date())).toBe(false);
  });

  test("an unpaid payment, as the sandbox returns it, has no card", () => {
    // The real answer to GET /api/v1/payments/{id} on a new payment.
    const seen = savedCards.cardFromPayment({
      tokenId: "",
      cardType: "Credit Card",
      cardNumber: null,
      scheme: "",
    });
    expect(seen).toEqual({ tokenId: "", wallet: "", brand: "", last4: "" });
    expect(savedCards.cardFromPayment({ tokenId: "NA" }).tokenId).toBe("");
    expect(savedCards.cardFromPayment({ cardType: "Google Pay" }).wallet).toBe("google_pay");
  });
});
