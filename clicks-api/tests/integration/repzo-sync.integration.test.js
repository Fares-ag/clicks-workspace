/**
 * Sales to Repzo's books (clicks-shared/services/repzoSync.js): an audited
 * job becomes an invoice and a payment, a refund a credit note, a package or
 * an inspection fee paid by card an invoice. Repzo itself is an in-memory
 * stand-in (tests/helpers/fakeRepzo.js).
 */
const request = require("supertest");
const mongoose = require("mongoose");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedArrivedJob, seedFinanceUser, seedSource, seedTechnician } = require("../helpers/seed");
const { createFakeRepzo } = require("../helpers/fakeRepzo");
const {
  Job,
  Refund,
  PaymentAttempt,
  RepairProcedure,
  RepzoSyncItem,
  Business,
} = require("../../clicks-shared/models");
const { setRepzoTransport } = require("../../clicks-shared/services/repzoClient");
const {
  buildJobInvoice,
  pickReturnLines,
  runRepzoSweep,
  resetRepzoSyncCache,
  getSyncConfig,
} = require("../../clicks-shared/services/repzoSync");

let adminApp;
let fake;
const ENV_KEYS = ["REPZO_SYNC", "REPZO_API_KEY", "REPZO_SYNC_FROM", "REPZO_COUNTRY"];
const savedEnv = {};

beforeAll(async () => {
  await connectTestDb();
  await RepzoSyncItem.createIndexes();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
});

afterAll(async () => {
  setRepzoTransport(null);
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  process.env.REPZO_SYNC = "on";
  process.env.REPZO_API_KEY = "test-key";
  process.env.REPZO_SYNC_FROM = "2020-01-01";
  delete process.env.REPZO_COUNTRY;
  fake = createFakeRepzo();
  setRepzoTransport(fake.transport);
  resetRepzoSyncCache();
});

async function financeAuth() {
  const password = "repzo-sync-pass";
  const user = await seedFinanceUser(password);
  const res = await request(adminApp).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

/** A completed, audited job, the way finance's audit leaves it. */
async function auditedJob({ price = 250, set = {}, repairs = [], technician } = {}) {
  const tech = technician || (await seedTechnician());
  const job = await seedArrivedJob({ technician: tech, source: await seedSource(), price });
  for (const repair of repairs) {
    await RepairProcedure.create({
      job_id: job._id,
      technician_id: tech._id,
      description: "Test repair",
      ...repair,
    });
  }
  const repairsTotal = repairs.reduce((sum, r) => sum + r.price * (r.quantity || 1), 0);
  const now = new Date();
  await Job.updateOne(
    { _id: job._id },
    {
      $set: {
        job_status: "completed",
        completed_at: now,
        job_reference: "SAN-4821",
        payment_status: "paid",
        payment_method: "cash",
        paid_amount: price + repairsTotal,
        paid_at: now,
        finance_status: "audited",
        finance_revenue: price + repairsTotal,
        finance_audited_at: now,
        ...set,
      },
    }
  );
  return Job.findById(job._id).lean();
}

async function itemFor(kind, refId) {
  return RepzoSyncItem.findOne({ kind, ref_id: refId }).lean();
}

describe("the invoice a job makes", () => {
  const job = (extra) => ({ price: 250, jobType: "Towing", finance_revenue: 250, ...extra });

  test("service line plus each repair, at full prices", () => {
    const built = buildJobInvoice(job({ finance_revenue: 325.5 }), [
      { name: "Wiper blade", quantity: 2, price: 37.75 },
    ]);
    expect(built.lines).toEqual([
      { kind: "service", name: "Towing", quantity: 1, unitPrice: 250 },
      { kind: "part", name: "Wiper blade", quantity: 2, unitPrice: 37.75 },
    ]);
    expect(built.discount).toBe(0);
    expect(built.total).toBe(325.5);
  });

  test("a job covered by a package charges only the repairs", () => {
    const built = buildJobInvoice(job({ membership: { cover: "included" }, finance_revenue: 40 }), [
      { name: "Fuse", quantity: 1, price: 40 },
    ]);
    expect(built.lines).toEqual([{ kind: "part", name: "Fuse", quantity: 1, unitPrice: 40 }]);
    expect(built.total).toBe(40);
  });

  test("a package discount comes off as one fixed amount", () => {
    const built = buildJobInvoice(
      job({ membership: { cover: "discounted", discountPercent: 20 }, finance_revenue: 200 }),
      []
    );
    expect(built.discount).toBe(50);
    expect(built.total).toBe(200);
  });

  test("what was waived is not invoiced", () => {
    const built = buildJobInvoice(job({ payment_method: "waived", paid_amount: 100 }), []);
    expect(built.waived).toBe(150);
    expect(built.total).toBe(100);
  });

  test("a price changed after the audit is refused", () => {
    expect(() => buildJobInvoice(job({ price: 300 }), [])).toThrow(/Audit it again/);
  });
});

describe("which lines a refund takes back", () => {
  const invoice = {
    total: "263.0000",
    items: [
      { id: "a", quantity: "1.0000", lineTotal: "202.0000" },
      { id: "b", quantity: "2.0000", lineTotal: "61.0000" },
    ],
  };
  test("the whole invoice", () => expect(pickReturnLines(invoice, 263, false)).toEqual({}));
  test("an even share of one line", () =>
    expect(pickReturnLines(invoice, 50.5, false)).toEqual({ items: [{ invoiceItemId: "a", quantity: 0.25 }] }));
  test("one of two units", () =>
    expect(pickReturnLines(invoice, 30.5, false)).toEqual({ items: [{ invoiceItemId: "b", quantity: 1 }] }));
  test("an amount no line divides into", () => expect(pickReturnLines(invoice, 37, false)).toBeNull());
});

describe("sending to Repzo", () => {
  test("an audited cash job: one invoice with its lines, paid into the technician's cash", async () => {
    const job = await auditedJob({ repairs: [{ name: "Wiper blade", quantity: 2, price: 37.75 }] });
    const out = await runRepzoSweep();
    expect(out).toMatchObject({ ran: true, queued: 1, sent: 1, failed: 0 });

    const [invoice] = fake.invoices();
    expect(fake.invoices()).toHaveLength(1);
    expect(Number(invoice.total)).toBe(325.5);
    expect(invoice.customProperties.sanad_ref).toBe(`job:${job._id}`);
    expect(invoice.notes).toContain("Sanad job SAN-4821");
    expect(invoice.items.map((it) => it.productName)).toEqual(["Flat Tire", "Wiper blade"]);
    expect(invoice.status).toBe("paid");
    const [payment] = fake.paymentsFor(invoice.id);
    expect(payment.paymentMethodName).toBe("Cash - Test");
    expect(Number(payment.amount)).toBe(325.5);
    // People who pay on the spot share one customer.
    expect(fake.state.contacts).toHaveLength(1);
    expect(fake.state.contacts[0].customProperties.sanad_ref).toBe("walk-in");

    const item = await itemFor("job", job._id);
    expect(item).toMatchObject({ status: "sent", label: "SAN-4821", amount: 325.5, payment_open: false });
    expect(item.repzo.invoice_number).toBe("INV-1");

    // A second pass makes nothing new.
    const writes = fake.writes().length;
    const again = await runRepzoSweep();
    expect(again).toMatchObject({ queued: 0, sent: 0 });
    expect(fake.writes()).toHaveLength(writes);
  });

  test("Repzo failing halfway: the retry makes no second invoice and takes the payment once", async () => {
    const job = await auditedJob();
    let broke = false;
    fake.state.intercept = (call) => {
      if (!broke && call.method === "POST" && /\/payments$/.test(call.path)) {
        broke = true;
        return { status: 503, body: { error: { code: "unavailable", message: "Try later" } } };
      }
      return undefined;
    };
    const first = await runRepzoSweep();
    expect(first).toMatchObject({ sent: 0, retry: 1 });
    let item = await itemFor("job", job._id);
    expect(item.status).toBe("pending");
    expect(item.repzo.invoice_number).toBe("INV-1");

    const second = await runRepzoSweep({ now: new Date(Date.now() + 10 * 60 * 1000) });
    expect(second).toMatchObject({ sent: 1 });
    expect(fake.invoices()).toHaveLength(1);
    expect(fake.paymentsFor(fake.invoices()[0].id)).toHaveLength(1);
    item = await itemFor("job", job._id);
    expect(item.status).toBe("sent");
  });

  test("a payment method Repzo does not have fails in plain words, and Retry sends it once it is added", async () => {
    const technician = await seedTechnician({ firstName: "Khodor", lastName: "Aziz" });
    const job = await auditedJob({ technician });
    await runRepzoSweep();
    const failed = await itemFor("job", job._id);
    expect(failed.status).toBe("failed");
    expect(failed.last_error).toMatch(/no payment method called "Cash - Khodor Aziz"/);
    // The invoice is there; only the payment is missing.
    expect(fake.invoices()).toHaveLength(1);
    expect(fake.paymentsFor(fake.invoices()[0].id)).toHaveLength(0);

    const auth = await financeAuth();
    const list = await request(adminApp).get("/api/finance/repzo/items?status=failed").set(auth);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);

    fake.addMethod("Cash - Khodor");
    const retry = await request(adminApp).post(`/api/finance/repzo/items/${failed._id}/retry`).set(auth);
    expect(retry.status).toBe(200);
    expect(retry.body.item.status).toBe("sent");
    expect(fake.invoices()).toHaveLength(1);
    expect(fake.paymentsFor(fake.invoices()[0].id)[0].paymentMethodName).toBe("Cash - Khodor");
  });

  test("a business paying later gets its own customer and an open invoice, paid when the job is", async () => {
    const business = await Business.create({ name: "Gulf Fleet Co" }).catch(() => null);
    const businessId = business?._id || new mongoose.Types.ObjectId();
    const job = await auditedJob({
      set: {
        business_id: businessId,
        businessName: "Gulf Fleet Co",
        payment_status: "unpaid",
        payment_method: "pay_later",
        paid_amount: 0,
        paid_at: null,
      },
    });
    await runRepzoSweep();
    let item = await itemFor("job", job._id);
    expect(item).toMatchObject({ status: "sent", payment_open: true });
    expect(item.note).toMatch(/Pay later/);
    const [invoice] = fake.invoices();
    expect(invoice.status).toBe("open");
    const contact = fake.state.contacts.find((c) => c.id === invoice.contactId);
    expect(contact.customProperties.sanad_ref).toBe(`business:${businessId}`);
    expect(contact.firstName).toBe("Gulf Fleet Co");

    await Job.updateOne(
      { _id: job._id },
      { $set: { payment_status: "paid", payment_method: "fawran", paid_amount: 250, paid_at: new Date(), payment_reference: "FT123" } }
    );
    const out = await runRepzoSweep();
    expect(out).toMatchObject({ requeued: 1, sent: 1 });
    item = await itemFor("job", job._id);
    expect(item).toMatchObject({ status: "sent", payment_open: false });
    expect(fake.invoices()).toHaveLength(1);
    const [payment] = fake.paymentsFor(invoice.id);
    expect(payment.paymentMethodName).toBe("Fawran");
    expect(payment.referenceNumber).toContain("FT123");
  });

  test("card through SkipCash goes to the payment link, card on the machine to the card machine", async () => {
    const link = await auditedJob({
      set: { payment_method: "card", skipcash: { payment_id: "sc-pay-1", transaction_id: "SC-TX-1" } },
    });
    const machine = await auditedJob({ set: { payment_method: "card", job_reference: "SAN-4822" } });
    await runRepzoSweep();
    const byRef = (id) => fake.invoices().find((inv) => inv.customProperties.sanad_ref === `job:${id}`);
    const linkPayment = fake.paymentsFor(byRef(link._id).id)[0];
    expect(linkPayment.paymentMethodName).toBe("Payment link");
    expect(linkPayment.referenceNumber).toBe("SC-TX-1");
    expect(fake.paymentsFor(byRef(machine._id).id)[0].paymentMethodName).toBe("Card machine");
  });

  test("a job with nothing to charge is skipped, not failed", async () => {
    const job = await auditedJob({
      price: 150,
      set: { membership: { cover: "included" }, finance_revenue: 0, paid_amount: 0, payment_method: "membership" },
    });
    await runRepzoSweep();
    const item = await itemFor("job", job._id);
    expect(item.status).toBe("skipped");
    expect(fake.invoices()).toHaveLength(0);
  });

  test("not queued: before the start day, not audited, another market, or the sync off", async () => {
    await auditedJob({ set: { completed_at: new Date("2019-06-01T10:00:00Z") } });
    await auditedJob({ set: { finance_status: "pending" } });
    await auditedJob({ set: { countryCode: "SA" } });
    const out = await runRepzoSweep();
    expect(out).toMatchObject({ ran: true, queued: 0 });
    expect(await RepzoSyncItem.countDocuments({})).toBe(0);

    process.env.REPZO_SYNC = "off";
    await auditedJob();
    const off = await runRepzoSweep();
    expect(off.ran).toBe(false);
    expect(getSyncConfig().missing).toContain("REPZO_SYNC is not on");
    expect(fake.state.calls).toHaveLength(0);
  });

  test("a full refund: a credit note for the invoice and the money back through the payment link", async () => {
    const job = await auditedJob({
      set: { payment_method: "card", skipcash: { payment_id: "sc-pay-2", transaction_id: "SC-TX-2" } },
    });
    const refund = await Refund.create({
      kind: "job",
      job_id: job._id,
      amount: 250,
      reason: "Customer was charged twice",
      method: "provider",
      status: "succeeded",
      completed_at: new Date(),
      provider_refund_id: "SC-RF-1",
    });
    const out = await runRepzoSweep();
    expect(out).toMatchObject({ queued: 2, sent: 2 });
    const [note] = fake.creditNotes();
    expect(Number(note.total)).toBe(250);
    expect(note.originalInvoiceId).toBe(fake.invoices()[0].id);
    expect(note.returnReason).toContain(`[refund:${refund._id}]`);
    const [back] = fake.paymentsFor(note.id);
    expect(back).toMatchObject({ paymentMethodName: "Payment link", referenceNumber: "SC-RF-1" });
    const item = await itemFor("refund", refund._id);
    expect(item).toMatchObject({ status: "sent", label: "Refund · SAN-4821", amount: 250 });
    expect(item.repzo.credit_note_number).toBe("CN-000001");

    await runRepzoSweep();
    expect(fake.creditNotes()).toHaveLength(1);
  });

  test("a part refund Repzo cannot express is left for finance, who marks it handled", async () => {
    const job = await auditedJob();
    const refund = await Refund.create({
      kind: "job",
      job_id: job._id,
      amount: 37,
      reason: "Goodwill",
      method: "manual",
      status: "succeeded",
      completed_at: new Date(),
    });
    await runRepzoSweep();
    const failed = await itemFor("refund", refund._id);
    expect(failed.status).toBe("failed");
    expect(failed.last_error).toMatch(/not an even share/);
    expect(fake.creditNotes()).toHaveLength(0);

    const auth = await financeAuth();
    const noNote = await request(adminApp).post(`/api/finance/repzo/items/${failed._id}/handled`).set(auth).send({});
    expect(noNote.status).toBe(400);
    const handled = await request(adminApp)
      .post(`/api/finance/repzo/items/${failed._id}/handled`)
      .set(auth)
      .send({ note: "Credit note CN-000009 made in Repzo" });
    expect(handled.status).toBe(200);
    expect(handled.body.item).toMatchObject({ status: "skipped", handled_by: "Finance Tester" });
    await runRepzoSweep({ now: new Date(Date.now() + 24 * 60 * 60 * 1000) });
    expect(fake.creditNotes()).toHaveLength(0);
  });

  test("a part refund that is an even share, given back by hand: credit note made, payment left to finance", async () => {
    const job = await auditedJob();
    const refund = await Refund.create({
      kind: "job",
      job_id: job._id,
      amount: 50,
      reason: "Late arrival",
      method: "manual",
      status: "succeeded",
      completed_at: new Date(),
    });
    await runRepzoSweep();
    const item = await itemFor("refund", refund._id);
    expect(item).toMatchObject({ status: "sent", payment_open: true });
    expect(item.note).toMatch(/given back by hand/);
    const [note] = fake.creditNotes();
    expect(Number(note.total)).toBe(50);
    expect(fake.paymentsFor(note.id)).toHaveLength(0);
  });

  test("a refund of a job not audited yet is not even queued: nothing of the job shows until the audit", async () => {
    const job = await auditedJob({ set: { finance_status: "pending", finance_revenue: null } });
    const refund = await Refund.create({
      kind: "job",
      job_id: job._id,
      amount: 250,
      reason: "Cancelled after payment",
      method: "manual",
      status: "succeeded",
      completed_at: new Date(),
    });
    const before = await runRepzoSweep();
    expect(before.queued).toBe(0);
    expect(await RepzoSyncItem.countDocuments({ job_id: job._id })).toBe(0);
    expect(fake.writes()).toHaveLength(0);

    // The finance job page shows no Repzo box for it either.
    const finance = await financeAuth();
    const panel = await request(adminApp).get(`/api/finance/repzo/jobs/${job._id}`).set(finance);
    expect(panel.status).toBe(200);
    expect(panel.body.items).toEqual([]);

    await Job.updateOne({ _id: job._id }, { $set: { finance_status: "audited", finance_revenue: 250 } });
    await runRepzoSweep({ now: new Date(Date.now() + 60 * 60 * 1000) });
    expect((await itemFor("job", job._id)).status).toBe("sent");
    expect((await itemFor("refund", refund._id)).status).toBe("sent");
    expect(fake.creditNotes()).toHaveLength(1);
  });

  test("a package and an inspection fee paid by card each become a paid invoice; a duplicate payment does not", async () => {
    const feeJob = await auditedJob({ set: { finance_status: "pending", job_reference: "SAN-5000" } });
    const paidAt = new Date();
    const pack = await PaymentAttempt.create({
      kind: "membership",
      provider_payment_id: "sc-pack-1",
      transaction_id: "SC-TX-PACK",
      amount: 499,
      status: "paid",
      outcome: "applied",
      paid_at: paidAt,
    });
    const fee = await PaymentAttempt.create({
      kind: "inspection_fee",
      fee_job_id: feeJob._id,
      provider_payment_id: "sc-fee-1",
      amount: 100,
      status: "paid",
      outcome: "applied",
      paid_at: paidAt,
    });
    await PaymentAttempt.create({
      kind: "membership",
      provider_payment_id: "sc-pack-dup",
      amount: 499,
      status: "refunded",
      outcome: "duplicate_capture",
      paid_at: paidAt,
    });
    // The fee's job is not audited yet: only the package goes.
    const first = await runRepzoSweep();
    expect(first).toMatchObject({ queued: 1, sent: 1 });
    expect(await itemFor("inspection_fee", fee._id)).toBeNull();
    expect(fake.invoices()).toHaveLength(1);

    // Once finance audits the job, its fee goes (and the job's own invoice).
    await Job.updateOne({ _id: feeJob._id }, { $set: { finance_status: "audited" } });
    const out = await runRepzoSweep();
    expect(out).toMatchObject({ queued: 2, sent: 2 });
    const invoices = fake.invoices().filter((inv) => !String(inv.customProperties.sanad_ref).startsWith("job:"));
    expect(invoices).toHaveLength(2);
    const packInvoice = invoices.find((inv) => inv.customProperties.sanad_ref === `package:${pack._id}`);
    const feeInvoice = invoices.find((inv) => inv.customProperties.sanad_ref === `fee:${fee._id}`);
    expect(Number(packInvoice.total)).toBe(499);
    expect(packInvoice.status).toBe("paid");
    expect(fake.paymentsFor(packInvoice.id)[0]).toMatchObject({
      paymentMethodName: "Payment link",
      referenceNumber: "SC-TX-PACK",
    });
    expect(Number(feeInvoice.total)).toBe(100);
    expect(feeInvoice.notes).toContain("SAN-5000");
    expect((await itemFor("inspection_fee", fee._id)).label).toBe("Inspection fee · SAN-5000");

    // A refund of the fee goes against the fee's invoice, not the job's.
    const refund = await Refund.create({
      kind: "job",
      job_id: feeJob._id,
      attempt_id: fee._id,
      amount: 100,
      reason: "No technician could come",
      method: "provider",
      status: "succeeded",
      completed_at: new Date(),
      provider_refund_id: "SC-RF-FEE",
    });
    await runRepzoSweep();
    expect((await itemFor("refund", refund._id)).status).toBe("sent");
    expect(fake.creditNotes()[0].originalInvoiceId).toBe(feeInvoice.id);
  });

  test("an inspection fee kept on a cancelled job is sent, since that job can never be audited", async () => {
    const job = await auditedJob({
      set: { job_status: "cancelled", finance_status: "pending", finance_revenue: null, job_reference: "SAN-5001" },
    });
    const fee = await PaymentAttempt.create({
      kind: "inspection_fee",
      fee_job_id: job._id,
      provider_payment_id: "sc-fee-cancelled",
      amount: 100,
      status: "paid",
      outcome: "applied",
      paid_at: new Date(),
    });
    const out = await runRepzoSweep();
    expect(out).toMatchObject({ queued: 1, sent: 1 });
    expect((await itemFor("inspection_fee", fee._id)).status).toBe("sent");
    expect(await itemFor("job", job._id)).toBeNull();
  });

  test("a fee queued after the audit waits again if the audit is reopened before it is sent", async () => {
    const job = await auditedJob({ set: { job_reference: "SAN-5002" } });
    const fee = await PaymentAttempt.create({
      kind: "inspection_fee",
      fee_job_id: job._id,
      provider_payment_id: "sc-fee-reopened",
      amount: 100,
      status: "paid",
      outcome: "applied",
      paid_at: new Date(),
    });
    // Queued while audited, then finance reopens the audit before the send.
    await RepzoSyncItem.create({
      kind: "inspection_fee",
      ref_id: fee._id,
      job_id: job._id,
      countryCode: "QA",
      label: "Inspection fee",
      amount: 100,
      currency: "QAR",
      doc_date: new Date(),
      status: "pending",
      next_attempt_at: new Date(),
    });
    await Job.updateOne({ _id: job._id }, { $set: { finance_status: "pending" } });
    await runRepzoSweep();
    const item = await itemFor("inspection_fee", fee._id);
    expect(item.status).toBe("waiting");
    expect(item.last_error).toMatch(/Nothing of a job goes to Repzo before its audit/);
    expect(fake.invoices()).toHaveLength(0);
  });

  test("a job audited again with another total after sending is flagged for finance", async () => {
    const job = await auditedJob();
    await runRepzoSweep();
    await Job.updateOne({ _id: job._id }, { $set: { price: 300, finance_revenue: 300, finance_audited_at: new Date() } });
    const out = await runRepzoSweep();
    expect(out.flagged).toBe(1);
    expect((await itemFor("job", job._id)).changed_after_sent).toBe(true);
    // Nothing is changed in Repzo by itself.
    expect(fake.invoices()).toHaveLength(1);
    expect(Number(fake.invoices()[0].total)).toBe(250);

    const auth = await financeAuth();
    const status = await request(adminApp).get("/api/finance/repzo/status").set(auth);
    expect(status.body).toMatchObject({ available: true, ready: true, from: "2020-01-01" });
    expect(status.body.counts).toMatchObject({ sent: 1, changed: 1, failed: 0 });
    const forJob = await request(adminApp).get(`/api/finance/repzo/jobs/${job._id}`).set(auth);
    expect(forJob.body.items).toHaveLength(1);
    expect(forJob.body.items[0]).toMatchObject({ invoice_number: "INV-1", changed_after_sent: true });
    const cleared = await request(adminApp)
      .post(`/api/finance/repzo/items/${forJob.body.items[0].id}/clear-changed`)
      .set(auth);
    expect(cleared.body.item).toMatchObject({ changed_after_sent: false, amount: 300 });
  });

  test("the set-up check says what Repzo is missing", async () => {
    fake = createFakeRepzo({ methods: ["Fawran", "Cash - Khodor"] });
    setRepzoTransport(fake.transport);
    const auth = await financeAuth();
    const res = await request(adminApp).post("/api/finance/repzo/check").set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      available: true,
      reachable: true,
      missing_methods: ["Payment link", "Card machine"],
      cash_methods: ["Cash - Khodor"],
      fields: { invoice: false, contact: false },
    });
    // Reads only: nothing was made in Repzo.
    expect(fake.writes()).toHaveLength(0);
  });

  test("the Repzo routes need a finance sign-in", async () => {
    const res = await request(adminApp).get("/api/finance/repzo/status");
    expect(res.status).toBe(401);
  });
});
