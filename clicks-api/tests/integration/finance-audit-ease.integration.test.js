const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCompletedJob, seedFinanceUser, seedTechnician } = require("../helpers/seed");
const Job = require("../../clicks-shared/models/Job");
const { Vendor, VendorPurchase, RepairProcedure } = require("../../clicks-shared/models");
const TechnicianEarnings = require("../../clicks-shared/models/TechnicianEarnings");
const { seedAdmin } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");

let adminApp;
let auth;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  const financeUser = await seedFinanceUser("secure-finance-pass");
  const res = await request(adminApp)
    .post("/api/finance/auth/login")
    .send({ email: financeUser.email, password: "secure-finance-pass" });
  expect(res.status).toBe(200);
  auth = { Authorization: `Bearer ${res.body.accessToken}` };
});

const get = (path) => request(adminApp).get(path).set(auth);
const post = (path, body) => request(adminApp).post(path).set(auth).send(body);
const patch = (path, body) => request(adminApp).patch(path).set(auth).send(body);

async function paidCashJob(price, completedAt, technician) {
  const job = await seedCompletedJob({ price, technician });
  job.payment_method = "cash";
  job.payment_status = "paid";
  job.paid_amount = price;
  if (completedAt) job.completed_at = completedAt;
  await job.save();
  return job;
}

describe("Finance job audit: saving", () => {
  // The job form's empty starter row (quantity 1, cost 0, nothing typed) used
  // to fail every save and audit of a job that had no vendor purchase.
  const starterRow = {
    description: "",
    vendor_id: null,
    sku: "",
    quantity: 1,
    unit_cost: 0,
    receipt_ref: "",
    notes: "",
  };

  test("an untouched purchase row is ignored on save and on audit", async () => {
    const job = await seedCompletedJob({ price: 300 });

    const save = await patch(`/api/finance/jobs/${job._id}/finance`, {
      purchases: [starterRow],
      notes: "checked",
    });
    expect(save.status).toBe(200);

    const audit = await post(`/api/finance/jobs/${job._id}/audit`, { purchases: [starterRow] });
    expect(audit.status).toBe(200);
    expect(audit.body.job.finance_status).toBe("audited");
    expect(await VendorPurchase.countDocuments({ job_id: job._id })).toBe(0);
  });

  test("a half-filled purchase row is still rejected", async () => {
    const job = await seedCompletedJob({ price: 300 });
    const res = await patch(`/api/finance/jobs/${job._id}/finance`, {
      purchases: [{ ...starterRow, description: "Battery 70Ah", unit_cost: 240 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/vendor/i);
  });

  test("a complete purchase row is saved", async () => {
    const job = await seedCompletedJob({ price: 300 });
    const vendor = await Vendor.create({ name: "Al Batteries" });
    const res = await patch(`/api/finance/jobs/${job._id}/finance`, {
      purchases: [
        starterRow,
        { ...starterRow, description: "Battery 70Ah", vendor_id: String(vendor._id), unit_cost: 240 },
      ],
    });
    expect(res.status).toBe(200);
    const saved = await VendorPurchase.find({ job_id: job._id, is_void: false }).lean();
    expect(saved).toHaveLength(1);
    expect(saved[0].total_cost).toBe(240);
  });

  test("finance can correct the charged price to match a paper receipt", async () => {
    const job = await paidCashJob(585);
    const save = await patch(`/api/finance/jobs/${job._id}/finance`, { price: 520 });
    expect(save.status).toBe(200);
    expect(save.body.finance.revenue).toBe(520);

    const fresh = await Job.findById(job._id).lean();
    expect(fresh.price).toBe(520);
    expect(fresh.paid_amount).toBe(585);

    const detail = await get(`/api/finance/jobs/${job._id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.attention).toEqual(["amount_mismatch"]);
    expect(detail.body.finance.revenue).toBe(520);

    const history = await get(`/api/finance/jobs/${job._id}/history`);
    expect(history.status).toBe(200);
    expect(history.body.history[0]).toMatchObject({
      action: "update",
      price_before: 585,
      price_after: 520,
      job_price_before: 585,
      job_price_after: 520,
    });
  });

  test("finance can correct a repair line's charged price", async () => {
    const job = await paidCashJob(100);
    const line = await RepairProcedure.create({
      job_id: job._id,
      technician_id: job.assignedTechnician,
      name: "Battery",
      description: "Battery replacement",
      price: 350,
      cost: 200,
    });

    const save = await patch(`/api/finance/jobs/${job._id}/finance`, {
      price: 100,
      repairCosts: [{ id: String(line._id), cost: 200, price: 280 }],
    });
    expect(save.status).toBe(200);
    expect(save.body.finance.revenue).toBe(380);

    const updated = await RepairProcedure.findById(line._id).lean();
    expect(updated.price).toBe(280);
    expect(updated.cost).toBe(200);

    const history = await get(`/api/finance/jobs/${job._id}/history`);
    expect(history.body.history[0]).toMatchObject({
      action: "update",
      price_before: 450,
      price_after: 380,
    });
    expect(history.body.history[0].repair_price_changes).toEqual([
      expect.objectContaining({ name: "Battery", from: 350, to: 280 }),
    ]);
  });

  test("an audited job cannot have its price changed until it is re-audited", async () => {
    const job = await paidCashJob(300);
    const audit = await post(`/api/finance/jobs/${job._id}/audit`, {});
    expect(audit.status).toBe(200);

    const blocked = await patch(`/api/finance/jobs/${job._id}/finance`, { price: 250 });
    expect(blocked.status).toBe(409);

    const reaudit = await post(`/api/finance/jobs/${job._id}/reaudit`, {
      reason: "Paper receipt shows a different amount",
      price: 250,
    });
    expect(reaudit.status).toBe(200);
    expect(reaudit.body.job.finance_revenue).toBe(250);

    const fresh = await Job.findById(job._id).lean();
    expect(fresh.price).toBe(250);
    expect(fresh.finance_revenue).toBe(250);

    const list = await get("/api/finance/jobs?limit=50");
    const listed = list.body.jobs.find((row) => String(row._id) === String(job._id));
    expect(listed.finance_reaudit_count).toBe(1);
    expect(listed.finance_audited_by).toMatchObject({ name: "Finance Tester" });
    expect(listed.finance_last_reaudited_by).toMatchObject({ name: "Finance Tester" });

    const onlyAudited = await paidCashJob(180);
    await post(`/api/finance/jobs/${onlyAudited._id}/audit`, {});
    const reaudited = await get("/api/finance/jobs?reaudited=true");
    expect(reaudited.status).toBe(200);
    expect(reaudited.body.jobs.map((row) => String(row._id))).toEqual([String(job._id)]);
    expect(reaudited.body.total).toBe(1);

    const detail = await get(`/api/finance/jobs/${job._id}`);
    expect(detail.body.finance.auditedBy).toMatchObject({ name: "Finance Tester" });
    expect(detail.body.finance.lastReauditedBy).toMatchObject({ name: "Finance Tester" });

    const history = await get(`/api/finance/jobs/${job._id}/history`);
    const reauditEntry = history.body.history.find((row) => row.action === "reaudit");
    expect(reauditEntry).toMatchObject({
      price_before: 300,
      price_after: 250,
      job_price_before: 300,
      job_price_after: 250,
      reason: "Paper receipt shows a different amount",
    });
  });

  test("finance can correct cash recorded as card", async () => {
    const job = await paidCashJob(300);
    const save = await patch(`/api/finance/jobs/${job._id}/finance`, {
      payment_method: "card",
    });
    expect(save.status).toBe(200);

    const fresh = await Job.findById(job._id).lean();
    expect(fresh.payment_method).toBe("card");
    expect(fresh.payment_status).toBe("paid");

    const history = await get(`/api/finance/jobs/${job._id}/history`);
    expect(history.body.history[0]).toMatchObject({
      action: "update",
      payment_method_before: "cash",
      payment_method_after: "card",
    });
  });

  test("Pay Later unmarks a cash job as unpaid and can be filtered", async () => {
    const job = await paidCashJob(220);
    const save = await patch(`/api/finance/jobs/${job._id}/finance`, {
      payment_method: "pay_later",
    });
    expect(save.status).toBe(200);

    const fresh = await Job.findById(job._id).lean();
    expect(fresh.payment_method).toBe("pay_later");
    expect(fresh.payment_status).toBe("unpaid");
    expect(fresh.paid_amount).toBe(220);

    const detail = await get(`/api/finance/jobs/${job._id}`);
    expect(detail.body.attention).toEqual(["pay_later"]);

    const listed = await get("/api/finance/jobs?payment_method=pay_later");
    expect(listed.body.jobs.map((row) => String(row._id))).toEqual([String(job._id)]);
  });

  test("an audited job cannot have its payment method changed until it is re-audited", async () => {
    const job = await paidCashJob(300);
    await post(`/api/finance/jobs/${job._id}/audit`, {});
    const blocked = await patch(`/api/finance/jobs/${job._id}/finance`, {
      payment_method: "card",
    });
    expect(blocked.status).toBe(409);

    const reaudit = await post(`/api/finance/jobs/${job._id}/reaudit`, {
      reason: "Technician recorded cash; the terminal was card",
      payment_method: "card",
    });
    expect(reaudit.status).toBe(200);
    const fresh = await Job.findById(job._id).lean();
    expect(fresh.payment_method).toBe("card");
    expect(fresh.payment_status).toBe("paid");

    const history = await get(`/api/finance/jobs/${job._id}/history`);
    const entry = history.body.history.find((row) => row.action === "reaudit");
    expect(entry).toMatchObject({
      payment_method_before: "cash",
      payment_method_after: "card",
    });
  });

  test("an invalid payment method is rejected", async () => {
    const job = await paidCashJob(300);
    const res = await patch(`/api/finance/jobs/${job._id}/finance`, {
      payment_method: "bitcoin",
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid payment method/i);
    const fresh = await Job.findById(job._id).lean();
    expect(fresh.payment_method).toBe("cash");
  });

  test("a refunded job cannot be marked Pay Later", async () => {
    const job = await paidCashJob(300);
    await Job.updateOne(
      { _id: job._id },
      { $set: { payment_status: "refunded", refunded_amount: 300 } }
    );
    const res = await patch(`/api/finance/jobs/${job._id}/finance`, {
      payment_method: "pay_later",
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/pay later/i);
  });

  test("finance can flag and clear a paperwork issue", async () => {
    const job = await paidCashJob(300);
    const flag = await post(`/api/finance/jobs/${job._id}/issues`, {
      type: "missing_manual_invoice",
      note: "No paper receipt in the file",
    });
    expect(flag.status).toBe(200);
    expect(flag.body.openIssues).toHaveLength(1);
    expect(flag.body.openIssues[0].type).toBe("missing_manual_invoice");

    const detail = await get(`/api/finance/jobs/${job._id}`);
    expect(detail.body.attention).toContain("missing_manual_invoice");

    const attention = await get("/api/finance/jobs?attention=true&limit=50");
    expect(attention.body.jobs.map((row) => String(row._id))).toContain(String(job._id));

    const dup = await post(`/api/finance/jobs/${job._id}/issues`, {
      type: "missing_manual_invoice",
    });
    expect(dup.status).toBe(400);

    const issueId = flag.body.openIssues[0]._id;
    const cleared = await post(`/api/finance/jobs/${job._id}/issues/${issueId}/clear`, {
      note: "Receipt scanned",
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.openIssues).toHaveLength(0);

    const after = await get(`/api/finance/jobs/${job._id}`);
    expect(after.body.attention).not.toContain("missing_manual_invoice");

    const history = await get(`/api/finance/jobs/${job._id}/history`);
    expect(history.body.history.some((row) => row.action === "flag_issue")).toBe(true);
    expect(history.body.history.some((row) => row.action === "clear_issue")).toBe(true);
  });

  test("a negative price is rejected", async () => {
    const job = await paidCashJob(300);
    const res = await patch(`/api/finance/jobs/${job._id}/finance`, { price: -10 });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid price/i);
    const fresh = await Job.findById(job._id).lean();
    expect(fresh.price).toBe(300);
  });
});

describe("Finance jobs list: money, warnings, totals", () => {
  test("each row carries revenue, cost, net profit and its warnings", async () => {
    const clean = await paidCashJob(300);
    const unpaid = await seedCompletedJob({ price: 200 });
    await Job.updateOne({ _id: unpaid._id }, { $set: { payment_status: "unpaid" } });
    const vendor = await Vendor.create({ name: "Parts Co" });
    await patch(`/api/finance/jobs/${clean._id}/finance`, {
      purchases: [{ description: "Tyre", vendor_id: String(vendor._id), quantity: 1, unit_cost: 120 }],
      extraCosts: [{ label: "Fuel", amount: 30 }],
    });

    const res = await get("/api/finance/jobs?limit=50");
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.jobs.map((row) => [String(row._id), row]));

    expect(byId[String(clean._id)].finance_money).toEqual({
      revenue: 300,
      cost: 150,
      net: 150,
      gross: 300,
      refunded: 0,
      waived: 0,
    });
    expect(byId[String(clean._id)].attention).toEqual([]);
    expect(byId[String(unpaid._id)].finance_money).toMatchObject({ revenue: 200, cost: 0, net: 200 });
    expect(byId[String(unpaid._id)].attention).toEqual(["no_payment_method", "unpaid"]);
  });

  test("flags a paid amount that differs from the price, a refund, and a price changed after audit", async () => {
    const short = await paidCashJob(300);
    await Job.updateOne({ _id: short._id }, { $set: { paid_amount: 250 } });

    const refunded = await paidCashJob(400);
    await Job.updateOne({ _id: refunded._id }, { $set: { refunded_amount: 100 } });

    const audited = await paidCashJob(500);
    const audit = await post(`/api/finance/jobs/${audited._id}/audit`, {});
    expect(audit.status).toBe(200);
    // Someone edits the price in the admin panel after finance signed it off.
    await Job.updateOne({ _id: audited._id }, { $set: { price: 650, paid_amount: 650 } });

    const waived = await seedCompletedJob({ price: 150 });
    await Job.updateOne(
      { _id: waived._id },
      { $set: { payment_method: "waived", payment_status: "paid", paid_amount: 0 } }
    );

    const res = await get("/api/finance/jobs?limit=50");
    const flags = Object.fromEntries(res.body.jobs.map((row) => [String(row._id), row.attention]));
    expect(flags[String(short._id)]).toEqual(["amount_mismatch"]);
    expect(flags[String(refunded._id)]).toEqual(["refunded"]);
    expect(flags[String(audited._id)]).toEqual(["price_changed"]);
    // Nothing was meant to be collected, so paying 0 is not a mismatch.
    expect(flags[String(waived._id)]).toEqual([]);

    // The audited row keeps showing the signed-off figure, not the edited one.
    const auditedRow = res.body.jobs.find((row) => String(row._id) === String(audited._id));
    expect(auditedRow.finance_money.revenue).toBe(500);

    const detail = await get(`/api/finance/jobs/${audited._id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.attention).toEqual(["price_changed"]);
  });

  test("summary adds up everything the filters match and the attention filter narrows to flagged jobs", async () => {
    const tech = await seedTechnician();
    await paidCashJob(300, new Date("2026-09-30T08:00:00+03:00"), tech);
    await paidCashJob(200, new Date("2026-09-30T10:00:00+03:00"), tech);
    const flagged = await seedCompletedJob({ price: 100, technician: tech });
    await Job.updateOne(
      { _id: flagged._id },
      { $set: { completed_at: new Date("2026-09-30T12:00:00+03:00"), payment_status: "unpaid" } }
    );
    // Outside the date window.
    await paidCashJob(999, new Date("2026-10-02T08:00:00+03:00"), tech);

    const window = "from=2026-09-30&to=2026-09-30";
    const summary = await get(`/api/finance/jobs/summary?${window}`);
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({
      count: 3,
      truncated: false,
      revenue: 600,
      cost: 0,
      net: 600,
      audited: 0,
      pending: 3,
      attention: 1,
      flags: { no_payment_method: 1, unpaid: 1 },
    });

    const attention = await get(`/api/finance/jobs?${window}&attention=true`);
    expect(attention.body.total).toBe(1);
    expect(String(attention.body.jobs[0]._id)).toBe(String(flagged._id));

    const attentionSummary = await get(`/api/finance/jobs/summary?${window}&attention=true`);
    expect(attentionSummary.body).toMatchObject({ count: 1, revenue: 100, attention: 1 });
  });

  test("previous / next follow the filtered order and next-pending skips audited jobs", async () => {
    const tech = await seedTechnician();
    const oldest = await paidCashJob(100, new Date("2026-09-30T08:00:00+03:00"), tech);
    const middle = await paidCashJob(200, new Date("2026-09-30T10:00:00+03:00"), tech);
    const newest = await paidCashJob(300, new Date("2026-09-30T12:00:00+03:00"), tech);
    expect((await post(`/api/finance/jobs/${middle._id}/audit`, {})).status).toBe(200);

    // The list is newest first.
    const fromNewest = await get(`/api/finance/jobs/${newest._id}/neighbours`);
    expect(fromNewest.status).toBe(200);
    expect(fromNewest.body).toMatchObject({ position: 1, total: 3, previous_id: null, pending_left: 1 });
    expect(String(fromNewest.body.next_id)).toBe(String(middle._id));
    expect(String(fromNewest.body.next_pending_id)).toBe(String(oldest._id));

    const fromOldest = await get(`/api/finance/jobs/${oldest._id}/neighbours`);
    expect(fromOldest.body.next_id).toBeNull();
    expect(String(fromOldest.body.previous_id)).toBe(String(middle._id));
    // Wraps round to the top so the auditor is taken to what is still open.
    expect(String(fromOldest.body.next_pending_id)).toBe(String(newest._id));

    const filtered = await get(`/api/finance/jobs/${newest._id}/neighbours?finance_status=audited`);
    expect(filtered.body.position).toBeNull();
    expect(filtered.body.total).toBe(1);
  });

  // 19 Dec 2026: the newest 10,000 Qatar jobs passed the 32 MB the database
  // may use to sort whole job records, and production will not sort on disk,
  // so the totals, previous / next, "needs attention" and the export failed
  // for the whole list. The same squeeze, made with a tiny sort allowance.
  test("the whole list still adds up when the jobs are too big for the database to sort", async () => {
    const admin = Job.db.db.admin();
    const before = await admin.command({
      getParameter: 1,
      internalQueryMaxBlockingSortMemoryUsageBytes: 1,
      allowDiskUseByDefault: 1,
    });
    const tech = await seedTechnician();
    const oldest = await paidCashJob(100, new Date("2026-09-30T08:00:00+03:00"), tech);
    const middle = await paidCashJob(200, new Date("2026-09-30T10:00:00+03:00"), tech);
    const newest = await paidCashJob(300, new Date("2026-09-30T12:00:00+03:00"), tech);
    // As heavy as production's records, which carry signatures and history.
    await Job.collection.updateMany({}, { $set: { heavy_test_padding: "x".repeat(200 * 1024) } });
    await admin.command({
      setParameter: 1,
      internalQueryMaxBlockingSortMemoryUsageBytes: 256 * 1024,
      allowDiskUseByDefault: false,
    });
    try {
      // What the finance pages used to ask for now fails, as it did on production.
      await expect(
        Job.find({}).select("price").sort({ completed_at: -1, createdAt: -1 }).limit(10000).lean()
      ).rejects.toThrow(/memory limit/i);

      const summary = await get("/api/finance/jobs/summary");
      expect(summary.status).toBe(200);
      expect(summary.body).toMatchObject({ count: 3, truncated: false, revenue: 600, pending: 3 });

      const attention = await get("/api/finance/jobs/summary?attention=true");
      expect(attention.status).toBe(200);

      const neighbours = await get(`/api/finance/jobs/${middle._id}/neighbours`);
      expect(neighbours.status).toBe(200);
      expect(neighbours.body).toMatchObject({ position: 2, total: 3 });
      expect(String(neighbours.body.previous_id)).toBe(String(newest._id));
      expect(String(neighbours.body.next_id)).toBe(String(oldest._id));

      const csv = await get("/api/finance/jobs/export.csv");
      expect(csv.status).toBe(200);
      const rows = csv.text.trim().split("\r\n").slice(1);
      expect(rows).toHaveLength(3);
      // Still newest first.
      expect(rows[0]).toContain(",300.00,");
      expect(rows[2]).toContain(",100.00,");
    } finally {
      await admin.command({
        setParameter: 1,
        internalQueryMaxBlockingSortMemoryUsageBytes:
          before.internalQueryMaxBlockingSortMemoryUsageBytes,
        allowDiskUseByDefault: before.allowDiskUseByDefault,
      });
    }
  });
});

describe("Technician settlements: less typing", () => {
  const day = "2026-09-30";

  async function newSettlement(technician, extra = {}) {
    const res = await post("/api/finance/settlements", {
      technician_id: technician._id,
      period_from: day,
      period_to: day,
      ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.settlement;
  }

  async function closeSettlement(settlement, body, collected) {
    const res = await post(`/api/finance/settlements/${settlement._id}/close`, {
      revision: settlement.revision,
      ...body,
      collected_amount: collected,
    });
    expect(res.status).toBe(200);
    return res.body.settlement;
  }

  test("a gap on the last settlement is offered to the next one and counted once added", async () => {
    const technician = await seedTechnician();
    const first = await newSettlement(technician);
    expect(first.carry_forward).toBeNull();

    // 1,000 to collect, 900 handed over: 100 short.
    const closed = await closeSettlement(
      first,
      { jobs: [{ label: "Cash jobs", payment_method: "cash", amount: 1000 }], entries: [] },
      900
    );
    expect(closed.totals.gap).toBe(-100);
    // A closed settlement no longer offers anything.
    expect(closed.carry_forward).toBeNull();

    const second = await newSettlement(technician, { period_from: "2026-10-01", period_to: "2026-10-01" });
    expect(second.carry_forward).toMatchObject({
      number: first.number,
      gap: -100,
      type: "previous_shortfall",
      amount: 100,
    });
    // Offered, not applied: nothing changes until the accountant adds it.
    expect(second.totals.cash_to_collect).toBe(0);

    const saved = await patch(`/api/finance/settlements/${second._id}`, {
      revision: second.revision,
      jobs: [{ label: "Cash jobs", payment_method: "cash", amount: 500 }],
      entries: [{ type: "previous_shortfall", amount: 100, note: `From settlement #${first.number}` }],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.settlement.totals).toMatchObject({
      previous_shortfall: 100,
      owed_total: 600,
      cash_to_collect: 600,
    });

    // Handing in too much last time is a credit this time.
    const third = await patch(`/api/finance/settlements/${second._id}`, {
      revision: saved.body.settlement.revision,
      jobs: [{ label: "Cash jobs", payment_method: "cash", amount: 500 }],
      entries: [{ type: "previous_overpaid", amount: 40 }],
    });
    expect(third.body.settlement.totals).toMatchObject({
      previous_overpaid: 40,
      cash_to_collect: 460,
    });
  });

  test("a balanced last settlement offers nothing", async () => {
    const technician = await seedTechnician();
    const first = await newSettlement(technician);
    await closeSettlement(
      first,
      { jobs: [{ label: "Cash jobs", payment_method: "cash", amount: 750 }], entries: [] },
      750
    );
    const second = await newSettlement(technician, { period_from: "2026-10-01", period_to: "2026-10-01" });
    expect(second.carry_forward).toBeNull();
  });

  test("the job picker brings the battery cost the technician recorded", async () => {
    const technician = await seedTechnician();
    const withBattery = await paidCashJob(100, new Date("2026-09-30T09:00:00+03:00"), technician);
    await RepairProcedure.create([
      {
        job_id: withBattery._id,
        technician_id: technician._id,
        name: "Battery 70Ah",
        description: "Battery replacement",
        price: 350,
        cost: 240,
      },
      {
        job_id: withBattery._id,
        technician_id: technician._id,
        name: "Terminal clean",
        description: "Cleaned the terminals",
        price: 30,
        cost: 5,
      },
    ]);
    const plain = await paidCashJob(200, new Date("2026-09-30T11:00:00+03:00"), technician);

    const settlement = await newSettlement(technician);
    const res = await get(`/api/finance/settlements/${settlement._id}/job-candidates`);
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.jobs.map((job) => [String(job.job_id), job]));
    // Only the battery line: other parts are not van battery stock.
    expect(byId[String(withBattery._id)]).toMatchObject({ amount: 480, battery_cost: 240 });
    expect(byId[String(plain._id)]).toMatchObject({ amount: 200, battery_cost: 0 });
  });
});

describe("Technician cash summary", () => {
  async function fawranJob(price, completedAt, technician) {
    const job = await paidCashJob(price, completedAt, technician);
    await Job.updateOne({ _id: job._id }, { $set: { payment_method: "fawran" } });
    return job;
  }

  test("shows the cash still to settle, the last settlement's result and the total received", async () => {
    const technician = await seedTechnician();
    const other = await seedTechnician({ firstName: "Other", email: "other-tech@test.local", phone: "+97455500001" });

    // 29 Sep: settled, 100 short.
    const settledJob = await paidCashJob(1000, new Date("2026-09-29T09:00:00+03:00"), technician);
    const created = await post("/api/finance/settlements", {
      technician_id: technician._id,
      period_from: "2026-09-29",
      period_to: "2026-09-29",
    });
    expect(created.status).toBe(201);
    const closed = await post(`/api/finance/settlements/${created.body.settlement._id}/close`, {
      revision: created.body.settlement.revision,
      jobs: [{ job_id: settledJob._id, label: "A", payment_method: "cash", amount: 1000 }],
      entries: [],
      collected_amount: 900,
    });
    expect(closed.status).toBe(200);

    // 30 Sep: not settled yet.
    await paidCashJob(300, new Date("2026-09-30T09:00:00+03:00"), technician);
    await paidCashJob(200, new Date("2026-09-30T11:00:00+03:00"), technician);
    await fawranJob(450, new Date("2026-09-30T13:00:00+03:00"), technician);
    // Someone else's cash is not this technician's.
    await paidCashJob(999, new Date("2026-09-30T10:00:00+03:00"), other);

    const res = await get(
      `/api/finance/settlements/technician-summary?technician_id=${technician._id}&from=2026-09-29&to=2026-09-30`
    );
    expect(res.status).toBe(200);
    expect(res.body.window).toEqual({ from: "2026-09-29", to: "2026-09-30", basis: "custom" });
    expect(res.body.unsettled).toMatchObject({
      job_count: 3,
      total: 950,
      cash: { count: 2, amount: 500 },
      fawran: { count: 1, amount: 450 },
      card: { count: 0, amount: 0 },
    });
    // The job already in the closed settlement is not counted again.
    expect(res.body.already_settled).toBe(1);
    expect(res.body.last_closed).toMatchObject({
      number: 1,
      cash_to_collect: 1000,
      collected: 900,
      gap: -100,
    });
    expect(res.body.received_total).toBe(900);
    expect(res.body.closed_count).toBe(1);
    expect(res.body.open_draft).toBeNull();

    // With no dates it starts the day after the last settlement ended.
    const byDefault = await get(
      `/api/finance/settlements/technician-summary?technician_id=${technician._id}`
    );
    expect(byDefault.body.window.from).toBe("2026-09-30");
    expect(byDefault.body.window.basis).toBe("since_last");
    expect(byDefault.body.unsettled.cash).toEqual({ count: 2, amount: 500 });

    // An open settlement holding the jobs: nothing is left unsettled, and it is pointed out.
    const draft = await post("/api/finance/settlements", {
      technician_id: technician._id,
      period_from: "2026-09-30",
      period_to: "2026-09-30",
    });
    const candidates = await get(`/api/finance/settlements/${draft.body.settlement._id}/job-candidates`);
    const saved = await patch(`/api/finance/settlements/${draft.body.settlement._id}`, {
      revision: draft.body.settlement.revision,
      jobs: candidates.body.jobs.map((job) => ({
        job_id: job.job_id,
        label: job.label,
        payment_method: job.payment_method,
        amount: job.amount,
      })),
      entries: [],
    });
    expect(saved.status).toBe(200);
    const withDraft = await get(
      `/api/finance/settlements/technician-summary?technician_id=${technician._id}&from=2026-09-30&to=2026-09-30`
    );
    expect(withDraft.body.unsettled.job_count).toBe(0);
    expect(withDraft.body.open_draft).toMatchObject({ number: 2, job_count: 3, cash_to_collect: 500 });
  });

  test("needs a technician and sane dates", async () => {
    const technician = await seedTechnician();
    expect((await get("/api/finance/settlements/technician-summary")).status).toBe(400);
    const badDates = await get(
      `/api/finance/settlements/technician-summary?technician_id=${technician._id}&from=2026-10-02&to=2026-10-01`
    );
    expect(badDates.status).toBe(400);
    // No settlement yet: the last 30 days.
    const fresh = await get(`/api/finance/settlements/technician-summary?technician_id=${technician._id}`);
    expect(fresh.status).toBe(200);
    expect(fresh.body.window.basis).toBe("last_30_days");
    expect(fresh.body.last_closed).toBeNull();
    expect(fresh.body.received_total).toBe(0);
  });
});

describe("Profit is what stayed with the company", () => {
  test("refunds and waived amounts come off revenue and net profit, before and after audit", async () => {
    const vendor = await Vendor.create({ name: "Parts Co" });

    // 400 charged, a part bought for 120, then 100 refunded.
    const refunded = await paidCashJob(400);
    const saved = await patch(`/api/finance/jobs/${refunded._id}/finance`, {
      purchases: [{ description: "Part", vendor_id: String(vendor._id), quantity: 1, unit_cost: 120 }],
    });
    expect(saved.status).toBe(200);
    await Job.updateOne(
      { _id: refunded._id },
      { $set: { refunded_amount: 100, payment_status: "partially_refunded" } }
    );

    // 300 priced, nothing collected by decision, 50 of costs.
    const waived = await seedCompletedJob({ price: 300 });
    await Job.updateOne(
      { _id: waived._id },
      { $set: { payment_method: "waived", payment_status: "paid", paid_amount: 0 } }
    );
    expect(
      (await patch(`/api/finance/jobs/${waived._id}/finance`, { extraCosts: [{ label: "Fuel", amount: 50 }] }))
        .status
    ).toBe(200);

    // Audited at 500 with no costs, refunded 200 afterwards.
    const lateRefund = await paidCashJob(500);
    expect((await post(`/api/finance/jobs/${lateRefund._id}/audit`, {})).status).toBe(200);
    await Job.updateOne({ _id: lateRefund._id }, { $set: { refunded_amount: 200 } });

    const list = await get("/api/finance/jobs?limit=50");
    const money = Object.fromEntries(list.body.jobs.map((row) => [String(row._id), row.finance_money]));
    expect(money[String(refunded._id)]).toEqual({
      revenue: 300, cost: 120, net: 180, gross: 400, refunded: 100, waived: 0,
    });
    expect(money[String(waived._id)]).toEqual({
      revenue: 0, cost: 50, net: -50, gross: 300, refunded: 0, waived: 300,
    });
    // The signed-off snapshot is untouched; the refund is taken off on top of it.
    expect(money[String(lateRefund._id)]).toEqual({
      revenue: 300, cost: 0, net: 300, gross: 500, refunded: 200, waived: 0,
    });
    const snapshot = await Job.findById(lateRefund._id).lean();
    expect(snapshot.finance_revenue).toBe(500);
    expect(snapshot.finance_net_profit).toBe(500);

    const summary = await get("/api/finance/jobs/summary");
    expect(summary.body).toMatchObject({
      count: 3,
      revenue: 600,
      cost: 170,
      net: 430,
      refunded: 300,
      waived: 300,
    });

    const detail = await get(`/api/finance/jobs/${refunded._id}`);
    expect(detail.body.finance.revenue).toBe(400);
    expect(detail.body.finance.adjustments).toEqual({ refunded: 100, waived: 0, total: 100 });

    // The dashboard counts audited jobs only: 500 audited, 200 refunded.
    const dashboard = await get("/api/finance/dashboard");
    expect(dashboard.body).toMatchObject({
      totalRevenue: 300,
      totalNetProfit: 300,
      totalRefunded: 200,
      totalWaived: 0,
    });

    const csv = await get("/api/finance/jobs/export.csv");
    expect(csv.status).toBe(200);
    const [header, ...rows] = csv.text.trim().split("\r\n");
    // Source and Sub Source (5 Dec 2026) come after, so these keep their place.
    expect(
      header.endsWith("Vendors,Refunded,Waived,Gross Profit After Refunds,Source,Sub Source")
    ).toBe(true);
    // The columns people already read still show the price before the refund.
    const refundedRow = rows.find((row) => row.includes(",400.00,120.00,280.00,"));
    expect(refundedRow).toBeDefined();
    expect(refundedRow).toMatch(/,Parts Co,100\.00,0\.00,180\.00,Test Source-\d+,$/);
  });

  test("the vendor filter finds jobs by a purchase as well as by an other-cost row", async () => {
    const vendor = await Vendor.create({ name: "Doha Batteries" });
    const other = await Vendor.create({ name: "Another" });

    const byPurchase = await paidCashJob(300);
    await patch(`/api/finance/jobs/${byPurchase._id}/finance`, {
      purchases: [{ description: "Battery", vendor_id: String(vendor._id), quantity: 1, unit_cost: 240 }],
    });
    const byOtherCost = await paidCashJob(200);
    await patch(`/api/finance/jobs/${byOtherCost._id}/finance`, {
      extraCosts: [{ label: "Delivery", amount: 20, vendor_id: String(vendor._id), receipt_ref: "INV-77" }],
    });
    const unrelated = await paidCashJob(100);
    await patch(`/api/finance/jobs/${unrelated._id}/finance`, {
      purchases: [{ description: "Tyre", vendor_id: String(other._id), quantity: 1, unit_cost: 90 }],
    });

    const res = await get(`/api/finance/jobs?vendor_id=${vendor._id}&limit=50`);
    expect(res.status).toBe(200);
    const found = res.body.jobs.map((row) => String(row._id)).sort();
    expect(found).toEqual([String(byPurchase._id), String(byOtherCost._id)].sort());

    const summary = await get(`/api/finance/jobs/summary?vendor_id=${vendor._id}`);
    expect(summary.body).toMatchObject({ count: 2, revenue: 500, cost: 260 });

    // A cost with no purchase record keeps its receipt number.
    const detail = await get(`/api/finance/jobs/${byOtherCost._id}`);
    expect(detail.body.finance.extraCosts[0]).toMatchObject({
      label: "Delivery",
      amount: 20,
      receipt_ref: "INV-77",
    });
  });
});

describe("Closing a settlement takes the cash received off the technician's balance", () => {
  const day = "2026-09-30";
  const balanceOf = async (technician) =>
    (await TechnicianEarnings.findOne({ technician_id: technician._id }).lean())?.cash_balance;

  async function draftFor(technician, extra = {}) {
    const res = await post("/api/finance/settlements", {
      technician_id: technician._id,
      period_from: day,
      period_to: day,
      ...extra,
    });
    expect(res.status).toBe(201);
    return res.body.settlement;
  }

  const closeWith = (settlement, collected) =>
    post(`/api/finance/settlements/${settlement._id}/close`, {
      revision: settlement.revision,
      jobs: [{ label: "Cash jobs", payment_method: "cash", amount: 1000 }],
      entries: [],
      collected_amount: collected,
    });

  afterEach(() => {
    delete process.env.FINANCE_SETTLEMENT_BALANCE_LINK;
  });

  test("the amount received comes off, and reopening puts it back", async () => {
    const technician = await seedTechnician();
    await TechnicianEarnings.create({ technician_id: technician._id, cash_balance: 1000 });

    const closed = await closeWith(await draftFor(technician), 900);
    expect(closed.status).toBe(200);
    expect(closed.body.settlement.balance_debit).toBe(900);
    expect(closed.body.warning).toBeUndefined();
    expect(await balanceOf(technician)).toBe(100);

    // Reopening needs a finance admin.
    const admin = await seedFinanceUser("admin-pass-123", { role: "admin" });
    const login = await request(adminApp)
      .post("/api/finance/auth/login")
      .send({ email: admin.email, password: "admin-pass-123" });
    const reopened = await request(adminApp)
      .post(`/api/finance/settlements/${closed.body.settlement._id}/reopen`)
      .set({ Authorization: `Bearer ${login.body.accessToken}` })
      .send({ reason: "Counted the cash again" });
    expect(reopened.status).toBe(200);
    expect(reopened.body.settlement.balance_debit).toBe(0);
    expect(await balanceOf(technician)).toBe(1000);

    // Closed again with a different count: only the new amount comes off.
    const reclosed = await closeWith(reopened.body.settlement, 950);
    expect(reclosed.status).toBe(200);
    expect(reclosed.body.settlement.balance_debit).toBe(950);
    expect(await balanceOf(technician)).toBe(50);
  });

  test("the balance never goes below zero, and paying the technician does not change it", async () => {
    const technician = await seedTechnician();
    await TechnicianEarnings.create({ technician_id: technician._id, cash_balance: 300 });

    // 900 handed in, but the system only thought 300 was held.
    const over = await closeWith(await draftFor(technician), 900);
    expect(over.body.settlement.balance_debit).toBe(300);
    expect(await balanceOf(technician)).toBe(0);

    await TechnicianEarnings.updateOne({ technician_id: technician._id }, { $set: { cash_balance: 400 } });
    // A negative amount means the company paid the technician: nothing was received.
    const paidOut = await closeWith(
      await draftFor(technician, { period_from: "2026-10-01", period_to: "2026-10-01" }),
      -50
    );
    expect(paidOut.status).toBe(200);
    expect(paidOut.body.settlement.balance_debit).toBe(0);
    expect(await balanceOf(technician)).toBe(400);
  });

  test("a technician with no balance record can still be settled", async () => {
    const technician = await seedTechnician();
    const closed = await closeWith(await draftFor(technician), 500);
    expect(closed.status).toBe(200);
    expect(closed.body.settlement.balance_debit).toBe(0);
    expect(await balanceOf(technician)).toBeUndefined();
  });

  test("the admin panel's own settle-balance is closed while the link is on, and works when it is off", async () => {
    const technician = await seedTechnician();
    await TechnicianEarnings.create({ technician_id: technician._id, cash_balance: 500 });
    await seedAdmin();
    const admin = bearer(adminToken("Super Admin"));

    const blocked = await request(adminApp)
      .post(`/api/technicians/${technician._id}/settle-balance`)
      .set(admin)
      .send({ amount: 200 });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("SETTLE_IN_FINANCE_PORTAL");
    expect(await balanceOf(technician)).toBe(500);

    // Switched off: everything behaves as it did before.
    process.env.FINANCE_SETTLEMENT_BALANCE_LINK = "off";
    const allowed = await request(adminApp)
      .post(`/api/technicians/${technician._id}/settle-balance`)
      .set(admin)
      .send({ amount: 200 });
    expect(allowed.status).toBe(200);
    expect(await balanceOf(technician)).toBe(300);

    const closed = await closeWith(await draftFor(technician), 100);
    expect(closed.status).toBe(200);
    expect(closed.body.settlement.balance_debit).toBe(0);
    expect(await balanceOf(technician)).toBe(300);
  });
});

describe("Discounts on costs", () => {
  test("a discount comes off the cost it was given on, with or without a vendor", async () => {
    const job = await paidCashJob(1000);
    const vendor = await Vendor.create({ name: "Doha Batteries" });

    const saved = await patch(`/api/finance/jobs/${job._id}/finance`, {
      // 2 × 100 with 30 off = 170.
      purchases: [
        { description: "Batteries", vendor_id: String(vendor._id), quantity: 2, unit_cost: 100, discount: 30 },
      ],
      // 80 with 5 off, already taken off the amount.
      extraCosts: [{ label: "Garage invoice", amount: 75, discount: 5, receipt_ref: "G-1" }],
    });
    expect(saved.status).toBe(200);

    const detail = await get(`/api/finance/jobs/${job._id}`);
    expect(detail.body.finance.purchases[0]).toMatchObject({
      quantity: 2,
      unit_cost: 100,
      discount: 30,
      total_cost: 170,
    });
    expect(detail.body.finance.extraCosts[0]).toMatchObject({ amount: 75, discount: 5 });
    expect(detail.body.finance.costTotal).toBe(245);
    expect(detail.body.finance.netProfit).toBe(755);

    const tooMuch = await patch(`/api/finance/jobs/${job._id}/finance`, {
      purchases: [
        { description: "Batteries", vendor_id: String(vendor._id), quantity: 1, unit_cost: 100, discount: 150 },
      ],
    });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.message).toMatch(/discount/i);
  });
});

describe("Cash box and monthly report", () => {
  const closeSettlement = async (technician, day, amount, collected, entries = []) => {
    const created = await post("/api/finance/settlements", {
      technician_id: technician._id,
      period_from: day,
      period_to: day,
    });
    expect(created.status).toBe(201);
    const closed = await post(`/api/finance/settlements/${created.body.settlement._id}/close`, {
      revision: created.body.settlement.revision,
      jobs: [{ label: "Cash jobs", payment_method: "cash", amount }],
      entries,
      collected_amount: collected,
    });
    expect(closed.status).toBe(200);
    return closed.body.settlement;
  };

  test("cash in hand is what was collected, less deposits, plus adjustments", async () => {
    const technician = await seedTechnician();
    const empty = await get("/api/finance/cashbox");
    expect(empty.status).toBe(200);
    expect(empty.body.totals).toMatchObject({ received: 0, deposited: 0, adjustments: 0, in_hand: 0 });

    await closeSettlement(technician, "2026-09-29", 1000, 900);
    await closeSettlement(technician, "2026-09-30", 600, 600);

    const today = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const opening = await post("/api/finance/cashbox/movements", {
      type: "adjustment",
      amount: 250,
      date: today,
      note: "Cash already in the box",
    });
    expect(opening.status).toBe(201);
    const deposit = await post("/api/finance/cashbox/movements", {
      type: "deposit",
      amount: 1000,
      date: today,
      reference: "SLIP-771",
    });
    expect(deposit.status).toBe(201);
    expect(deposit.body.totals).toMatchObject({
      received: 1500,
      deposited: 1000,
      adjustments: 250,
      in_hand: 750,
    });

    const box = await get("/api/finance/cashbox");
    expect(box.body.movements).toHaveLength(4);
    const kinds = box.body.movements.map((row) => row.kind).sort();
    expect(kinds).toEqual(["adjustment", "deposit", "received", "received"]);
    // A deposit takes cash out of the box.
    expect(box.body.movements.find((row) => row.kind === "deposit").amount).toBe(-1000);

    // Bad input is refused.
    expect((await post("/api/finance/cashbox/movements", { type: "deposit", amount: -5, date: today })).status).toBe(400);
    expect((await post("/api/finance/cashbox/movements", { type: "deposit", amount: 5, date: "2999-01-01" })).status).toBe(400);
    expect((await post("/api/finance/cashbox/movements", { type: "adjustment", amount: 5, date: today })).status).toBe(400);

    // Removing an entry strikes it out and puts the cash back in the total.
    const removed = await request(adminApp)
      .delete(`/api/finance/cashbox/movements/${deposit.body.movement._id}`)
      .set(auth);
    expect(removed.status).toBe(200);
    expect(removed.body.totals.in_hand).toBe(1750);
    const after = await get("/api/finance/cashbox");
    expect(after.body.movements.find((row) => row.kind === "deposit").is_void).toBe(true);
  });

  test("the monthly report adds the month up the same way the jobs list does", async () => {
    const khodor = await seedTechnician({ firstName: "Khodor", lastName: "Saleh" });
    const rawad = await seedTechnician({
      firstName: "Rawad", lastName: "Nasser", email: "rawad@test.local", phone: "+97455500002",
    });
    const vendor = await Vendor.create({ name: "Doha Batteries" });

    const a = await paidCashJob(400, new Date("2026-09-10T10:00:00+03:00"), khodor);
    await patch(`/api/finance/jobs/${a._id}/finance`, {
      purchases: [
        { description: "Battery", vendor_id: String(vendor._id), quantity: 1, unit_cost: 250, discount: 10 },
      ],
    });
    const b = await paidCashJob(300, new Date("2026-09-20T10:00:00+03:00"), khodor);
    await Job.updateOne({ _id: b._id }, { $set: { payment_method: "fawran", refunded_amount: 50 } });
    await paidCashJob(200, new Date("2026-09-30T23:30:00+03:00"), rawad);
    // Other months stay out of it.
    await paidCashJob(999, new Date("2026-10-01T00:30:00+03:00"), rawad);
    await paidCashJob(888, new Date("2026-08-31T23:30:00+03:00"), rawad);

    const cancelled = await seedCompletedJob({ price: 100, technician: rawad });
    await Job.updateOne(
      { _id: cancelled._id },
      { $set: { job_status: "cancelled", cancelled_at: new Date("2026-09-15T10:00:00+03:00"), cancel_fee_due: true } }
    );

    const res = await get("/api/finance/reports/monthly?month=2026-09");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ month: "2026-09", from: "2026-09-01", to: "2026-09-30" });
    expect(res.body.jobs).toMatchObject({
      completed: 3,
      truncated: false,
      revenue: 850,
      cost: 240,
      gross_profit: 610,
      refunded: 50,
      waived: 0,
    });
    expect(res.body.by_method).toEqual([
      { method: "cash", jobs: 2, revenue: 600 },
      { method: "fawran", jobs: 1, revenue: 250 },
    ]);
    expect(res.body.by_technician).toEqual([
      expect.objectContaining({ name: "Khodor Saleh", jobs: 2, revenue: 650, cost: 240, gross_profit: 410 }),
      expect.objectContaining({ name: "Rawad Nasser", jobs: 1, revenue: 200, cost: 0, gross_profit: 200 }),
    ]);
    expect(res.body.by_vendor).toEqual([
      expect.objectContaining({ name: "Doha Batteries", spend: 240, discount: 10, lines: 1 }),
    ]);
    expect(res.body.cancelled).toEqual({ count: 1, fee_due: 1 });

    // The same month through the jobs list gives the same money.
    const summary = await get("/api/finance/jobs/summary?from=2026-09-01&to=2026-09-30");
    expect(summary.body).toMatchObject({ count: 3, revenue: 850, cost: 240, net: 610 });

    expect((await get("/api/finance/reports/monthly?month=2026-13")).status).toBe(400);
  });

  test("petrol and work expenses from settlements closed this month come off as running costs", async () => {
    const technician = await seedTechnician();
    const month = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 7);
    await paidCashJob(1000, new Date(), technician);
    await closeSettlement(technician, `${month}-01`, 1000, 800, [
      { type: "petrol", amount: 90 },
      { type: "work_expense_cash", amount: 60 },
    ]);

    const res = await get(`/api/finance/reports/monthly?month=${month}`);
    expect(res.status).toBe(200);
    expect(res.body.settlements).toMatchObject({
      closed: 1,
      cash_to_collect: 850,
      received: 800,
      short: 50,
      over: 0,
      petrol: 90,
      work_expenses: 60,
    });
    expect(res.body.running_costs).toBe(150);
    expect(res.body.jobs.gross_profit).toBe(1000);
    expect(res.body.profit_after_running_costs).toBe(850);
    expect(res.body.cash).toMatchObject({ received: 800, deposited: 0, in_hand: 800 });
  });

  test("a cancelled job can be opened to look at, but not audited", async () => {
    const job = await seedCompletedJob({ price: 100 });
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "cancelled", cancelled_at: new Date() } });

    const view = await get(`/api/finance/jobs/${job._id}`);
    expect(view.status).toBe(200);
    expect(view.body.job.job_status).toBe("cancelled");

    expect((await post(`/api/finance/jobs/${job._id}/audit`, {})).status).toBe(400);
    expect((await patch(`/api/finance/jobs/${job._id}/finance`, { notes: "x" })).status).toBe(400);
  });
});

