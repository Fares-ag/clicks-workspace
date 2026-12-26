/**
 * Job papers, finance's side (docs/specs/job-papers.md): the check, what a
 * counted receipt does to the settlement and the job's cost, the office and
 * lost-paper answers, and what waits for papers (audit, settlement close).
 */
jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({ postToTechApi: jest.fn(async () => true) }));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
const h = require("../helpers/papers");
const { Job, JobPapers, MoneyRequest, PaperMoneyLine, RepairProcedure, TechnicianSettlement } = require("../../clicks-shared/models");

const { request } = h;
let apps;
let tech;
let finance;
let boss;

beforeAll(async () => {
  apps = await h.startApps();
  await TechnicianSettlement.createIndexes();
});
afterAll(() => apps.stop());
beforeEach(async () => {
  await h.freshDb();
  postToTechApi.mockClear();
  tech = await h.technician();
  boss = await h.financeAuth(apps.admin, "admin");
  finance = await h.financeAuth(apps.admin);
  await h.switchOn(apps.admin, boss);
});

const fin = (method, path, body, auth = finance) => request(apps.admin)[method](`/api/finance${path}`).set(auth).send(body);
const settlement = async () => {
  const res = await fin("post", "/settlements", { technician_id: tech.id, period_from: h.today(), period_to: h.today() });
  expect(res.status).toBe(201);
  return res.body.settlement;
};
const billLine = (job, set = {}) =>
  RepairProcedure.create({ job_id: job._id, technician_id: tech.id, name: "Battery 70Ah", description: "Battery 70Ah", quantity: 1, price: 450, cost: 0, ...set });

async function boughtJob(receiptSet = {}, jobSet = {}) {
  const job = await h.doneJob(tech, { job_reference: "4823", ...jobSet });
  const slip = await h.photo(apps.tech, tech, "receipt", receiptSet.bytes ? { bytes: receiptSet.bytes } : {});
  const { bytes, ...set } = receiptSet;
  const receipt = { client_id: h.newId(), kind: "battery", photo: slip.id, total: 280, paid_with: "customer_cash", shop: "Sample Batteries", receipt_no: "A-77", ...set };
  const sent = await h.submitJob(apps.tech, tech, job, { battery_from: "bought", bought: "yes", receipts: [receipt] });
  expect(sent.status).toBe(200);
  return { job, receipt };
}

describe("the check", () => {
  test("the check screen shows the job, its papers, the bill and where the cost would go", async () => {
    const { job, receipt } = await boughtJob();
    const line = await billLine(job);
    const list = await fin("get", "/papers/jobs?tab=to_check");
    expect(list.body.rows).toHaveLength(1);
    const one = (await fin("get", `/papers/jobs/${job._id}`)).body;
    expect(one).toMatchObject({ technician: { id: tech.id }, papers: { status: "submitted" } });
    expect(one.cost_suggestions[receipt.client_id]).toBe(`repair:${line._id}`);
    expect(one.papers.papers.job_card.photo_id).toBeTruthy();
    const pic = await fin("get", `/papers/photos/${one.papers.papers.job_card.photo_id}`);
    expect(pic.headers["content-type"]).toBe("image/jpeg");
    expect((await fin("get", "/papers/counts")).body).toMatchObject({ to_check: 1, not_submitted: 0 });
  });

  test("accepting puts the receipt in the open settlement once, and its cost on the bill line", async () => {
    const { job, receipt } = await boughtJob();
    const line = await billLine(job, { cost: 260 });
    const draft = await settlement();
    const done = await fin("post", `/papers/jobs/${job._id}/accept`, {
      receipts: [{ client_id: receipt.client_id, total: 285 }],
      tip: 20,
      old_battery: "returned",
      originals_received: true,
    });
    expect(done.status).toBe(200);
    expect(done.body.settlement.number).toBe(draft.number);
    const saved = await TechnicianSettlement.findById(draft._id).lean();
    expect(saved.entries).toHaveLength(1);
    expect(saved.entries[0]).toMatchObject({ type: "battery_restock_cash", amount: 285 });
    // The typed cost is replaced, never added to.
    expect((await RepairProcedure.findById(line._id)).cost).toBe(285);
    const doc = await JobPapers.findOne({ job_id: job._id });
    expect(doc).toMatchObject({ status: "accepted", tip: 20, battery_cost: 285, originals_received: true });

    expect((await fin("post", `/papers/jobs/${job._id}/accept`, {})).body.code).toBe("DONE");
    expect(await PaperMoneyLine.countDocuments()).toBe(1);
  });

  test("two people press accept at once: one answer, one line", async () => {
    const { job } = await boughtJob();
    await settlement();
    const both = await Promise.all([fin("post", `/papers/jobs/${job._id}/accept`, {}), fin("post", `/papers/jobs/${job._id}/accept`, {}, boss)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await PaperMoneyLine.countDocuments()).toBe(1);
    expect((await TechnicianSettlement.findOne()).entries).toHaveLength(1);
  });

  test("the technician changed something meanwhile: finance has to look again", async () => {
    const { job } = await boughtJob();
    const seen = (await fin("get", `/papers/jobs/${job._id}`)).body.papers.revision;
    const card = await h.photo(apps.tech, tech, "job_card");
    await h.save(apps.tech, tech, job._id, { papers: { job_card: { photo: card.id } } });
    expect((await fin("post", `/papers/jobs/${job._id}/accept`, { revision: seen })).body.code).toBe("CHANGED");
  });

  test("own money is given back in the settlement; money finance sent is not counted again", async () => {
    const own = await boughtJob({ paid_with: "own" });
    await fin("post", `/papers/jobs/${own.job._id}/accept`, {});
    expect(await PaperMoneyLine.findOne().lean()).toMatchObject({ own_money: true, settlement_id: null, amount: 280 });
    // It waited for a settlement and goes into the next one.
    const draft = await settlement();
    expect((await TechnicianSettlement.findById(draft._id)).entries[0].note).toMatch(/own money/);

    const company = await boughtJob({ paid_with: "company", receipt_no: "B-1", total: 90 }, { job_reference: "4824" });
    await fin("post", `/papers/jobs/${company.job._id}/accept`, {});
    expect(await PaperMoneyLine.countDocuments()).toBe(1);
  });

  test("a deleted settlement gives its paper lines to the next one", async () => {
    const { job } = await boughtJob();
    const first = await settlement();
    await fin("post", `/papers/jobs/${job._id}/accept`, {});
    expect((await fin("delete", `/settlements/${first._id}`)).status).toBe(200);
    expect((await PaperMoneyLine.findOne()).settlement_id).toBe(null);
    const second = await settlement();
    expect((await TechnicianSettlement.findById(second._id)).entries).toHaveLength(1);
    expect(String((await PaperMoneyLine.findOne()).settlement_id)).toBe(String(second._id));
  });

  test("saving the settlement keeps the paper line's link", async () => {
    const { job } = await boughtJob();
    const draft = await settlement();
    await fin("post", `/papers/jobs/${job._id}/accept`, {});
    const now = (await fin("get", `/settlements/${draft._id}`)).body.settlement;
    const saved = await fin("patch", `/settlements/${draft._id}`, { revision: now.revision, entries: now.entries, jobs: now.jobs });
    expect(saved.status).toBe(200);
    expect(saved.body.settlement.entries[0].paper_line_id).toBeTruthy();
    const panel = (await fin("get", `/papers/settlements/${draft._id}`)).body;
    expect(panel.added).toHaveLength(1);
    expect(panel.added[0]).toMatchObject({ amount: 280, job_reference: "4823" });
  });

  test("the same receipt on two jobs is stopped until finance writes why", async () => {
    const bytes = h.jpeg();
    const first = await boughtJob({ bytes });
    await fin("post", `/papers/jobs/${first.job._id}/accept`, {});
    const second = await boughtJob({ bytes, receipt_no: "", total: 280 }, { job_reference: "4824" });
    const seen = (await fin("get", `/papers/jobs/${second.job._id}`)).body.same_receipts[second.receipt.client_id];
    expect(seen[0]).toMatchObject({ reason: "same_photo", job_reference: "4823", counted: true });
    const stop = await fin("post", `/papers/jobs/${second.job._id}/accept`, {});
    expect(stop.status).toBe(409);
    expect(stop.body.code).toBe("SAME_RECEIPT");
    const ok = await fin("post", `/papers/jobs/${second.job._id}/accept`, {
      receipts: [{ client_id: second.receipt.client_id, same_receipt_note: "Two batteries on one receipt" }],
    });
    expect(ok.status).toBe(200);
  });
});

describe("at the office, or without a paper", () => {
  test("handed in at the office: both papers ticked, receipts typed in, originals received", async () => {
    const job = await h.doneJob(tech, { job_reference: "4823" });
    expect((await fin("post", `/papers/jobs/${job._id}/accept`, {})).body.code).toBe("NOT_SUBMITTED");
    expect((await fin("post", `/papers/jobs/${job._id}/office`, { handed_in: ["job_card"] })).body.code).toBe("PAPER_NEEDED");
    const ok = await fin("post", `/papers/jobs/${job._id}/office`, {
      handed_in: ["job_card", "invoice", "receipts"],
      card_number: "4823",
      card_total: 200,
      receipts: [{ kind: "battery", total: 150, paid_with: "customer_cash" }],
    });
    expect(ok.status).toBe(200);
    expect(ok.body.papers).toMatchObject({ status: "accepted", handed_in_at_office: true, originals_received: true });
    expect(await PaperMoneyLine.countDocuments()).toBe(1);
    expect((await Job.findById(job._id)).papers_status).toBe("accepted");
    // The technician's list no longer asks for it.
    const list = await request(apps.tech).get("/api/technicians/papers/jobs").set(tech.auth);
    expect(list.body.jobs).toEqual([]);
  });

  test("without a paper: which one, why and a note; a wrong tap can be taken back", async () => {
    const job = await h.doneJob(tech, { job_reference: "4823" });
    const url = `/papers/jobs/${job._id}/without`;
    expect((await fin("post", url, {})).body.code).toBe("MISSING_WHAT");
    expect((await fin("post", url, { missing: ["invoice"] })).body.code).toBe("REASON_NEEDED");
    const reason = JobPapers.WITHOUT_REASONS[0];
    expect((await fin("post", url, { missing: ["invoice"], reason })).body.code).toBe("NOTE_NEEDED");
    expect((await fin("post", url, { missing: ["invoice"], reason, note: "The customer kept both copies" })).status).toBe(200);
    const back = await fin("post", `/papers/jobs/${job._id}/reopen`, {});
    expect(back.body.papers.status).toBe("open");
    expect((await Job.findById(job._id)).papers_status).toBe("open");
  });

  test("a counted receipt cannot be taken back with one tap", async () => {
    const { job } = await boughtJob();
    await fin("post", `/papers/jobs/${job._id}/accept`, {});
    expect((await fin("post", `/papers/jobs/${job._id}/reopen`, {})).body.code).toBe("COUNTED");
  });

  test("a reminder goes at most once an hour; remind all sends one message per technician", async () => {
    const job = await h.doneJob(tech, { job_reference: "4823" });
    await h.doneJob(tech, { job_reference: "4824" });
    expect((await fin("post", `/papers/jobs/${job._id}/remind`, {})).status).toBe(200);
    expect((await fin("post", `/papers/jobs/${job._id}/remind`, {})).body.code).toBe("JUST_REMINDED");
    postToTechApi.mockClear();
    expect((await fin("post", "/papers/remind-all", {})).body).toEqual({ technicians: 1, jobs: 2 });
    expect(postToTechApi).toHaveBeenCalledTimes(1);
  });

  test("the office switch: off, papers are only accepted from the app; an operator cannot change it", async () => {
    const job = await h.doneJob(tech, { job_reference: "4830" });
    expect((await fin("put", "/papers/settings", { office: false })).status).toBe(403);
    expect((await fin("put", "/papers/settings", { office: false }, boss)).body.settings).toMatchObject({ office: false, enabled: true });
    const hand = () => fin("post", `/papers/jobs/${job._id}/office`, { handed_in: ["job_card", "invoice"], bought: "no", battery_from: "van" });
    const off = await hand();
    expect([off.status, off.body.code]).toEqual([409, "OFFICE_OFF"]);
    expect(await JobPapers.countDocuments({ status: "accepted" })).toBe(0);
    await fin("put", "/papers/settings", { office: true }, boss);
    expect((await hand()).body.code).not.toBe("OFFICE_OFF");
  });

  test("a scan added at the office is kept with the job; another job's scan is refused", async () => {
    const job = await h.doneJob(tech, { job_reference: "4831", jobType: "Tyre Change", issue: "Tyre Change" });
    const other = await h.doneJob(tech, { job_reference: "4832", jobType: "Tyre Change", issue: "Tyre Change" });
    const scan = (id, kind = "job_card") =>
      request(apps.admin).post(`/api/finance/papers/jobs/${id}/photo`).set(finance).field("kind", kind).attach("photo", h.jpeg(), { filename: "scan.jpg", contentType: "image/jpeg" });
    const mine = await scan(job._id);
    expect(mine.status).toBe(201);
    const theirs = await scan(other._id);
    const body = { handed_in: ["job_card", "invoice", "nothing_bought"], bought: "no" };
    expect((await fin("post", `/papers/jobs/${job._id}/office`, { ...body, photos: { job_card: theirs.body.photo.id } })).body.code).toBe("BAD_PHOTO");
    const ok = await fin("post", `/papers/jobs/${job._id}/office`, { ...body, photos: { job_card: mine.body.photo.id } });
    expect(ok.status).toBe(200);
    expect(ok.body.papers.papers.job_card.photo_id).toBe(mine.body.photo.id);
    expect((await fin("get", `/papers/photos/${mine.body.photo.id}`)).status).toBe(200);
  });
});

describe("one receipt for two jobs", () => {
  async function twoJobs({ line = true } = {}) {
    const bytes = h.jpeg();
    const first = await boughtJob({ bytes, total: 280 }, { job_reference: "4840" });
    const bill = line ? [await billLine(first.job)] : [];
    const second = await boughtJob({ bytes, total: 280 }, { job_reference: "4841" });
    if (line) bill.push(await billLine(second.job));
    return { first, second, bill };
  }
  const part = (two, total) => ({ receipts: [{ client_id: two.second.receipt.client_id, total, shared_with_job: String(two.first.job._id) }] });

  test("the money is counted once, and each job carries its own part of the cost", async () => {
    const open = await settlement();
    const two = await twoJobs();
    // The whole receipt has to be counted on one job first.
    expect((await fin("post", `/papers/jobs/${two.second.job._id}/accept`, part(two, 100))).body.code).toBe("BAD_SHARE");
    const note = { receipts: [{ client_id: two.first.receipt.client_id, same_receipt_note: "Counted here first" }] };
    expect((await fin("post", `/papers/jobs/${two.first.job._id}/accept`, note)).status).toBe(200);
    expect((await fin("post", `/papers/jobs/${two.second.job._id}/accept`, part(two, 280))).body.code).toBe("BAD_SHARE");
    const ok = await fin("post", `/papers/jobs/${two.second.job._id}/accept`, part(two, 100));
    expect(ok.status).toBe(200);
    expect(ok.body.warnings).toEqual([]);
    expect((await RepairProcedure.findById(two.bill[0]._id)).cost).toBe(180);
    expect((await RepairProcedure.findById(two.bill[1]._id)).cost).toBe(100);
    const entries = (await TechnicianSettlement.findById(open._id)).entries;
    expect(entries.map((e) => e.amount)).toEqual([280]);
    expect(await PaperMoneyLine.countDocuments()).toBe(1);
    const doc = await JobPapers.findOne({ job_id: two.first.job._id }).lean();
    expect(doc.receipts[0].counted.total).toBe(180);
    expect((await fin("get", `/papers/jobs/${two.first.job._id}`)).body).toHaveProperty("extra_costs", 0);
  });

  test("the first job is already audited: its cost stays, and finance is told", async () => {
    const two = await twoJobs();
    const note = { receipts: [{ client_id: two.first.receipt.client_id, same_receipt_note: "Counted here first" }] };
    await fin("post", `/papers/jobs/${two.first.job._id}/accept`, note);
    expect((await fin("post", `/jobs/${two.first.job._id}/audit`, {})).status).toBe(200);
    const ok = await fin("post", `/papers/jobs/${two.second.job._id}/accept`, part(two, 100));
    expect(ok.status).toBe(200);
    expect(ok.body.warnings.join(" ")).toMatch(/4840 is already audited/);
    expect((await RepairProcedure.findById(two.bill[0]._id)).cost).toBe(280);
  });

  test("a receipt counted as an extra cost is lowered there", async () => {
    const two = await twoJobs({ line: false });
    const note = { receipts: [{ client_id: two.first.receipt.client_id, same_receipt_note: "Counted here first", cost_on: "extra" }] };
    expect((await fin("post", `/papers/jobs/${two.first.job._id}/accept`, note)).status).toBe(200);
    expect((await fin("get", `/papers/jobs/${two.first.job._id}`)).body.extra_costs).toBe(280);
    const ok = await fin("post", `/papers/jobs/${two.second.job._id}/accept`, part(two, 100));
    expect(ok.body.warnings).toEqual([]);
    expect((await fin("get", `/papers/jobs/${two.first.job._id}`)).body.extra_costs).toBe(180);
    expect((await fin("get", `/papers/jobs/${two.second.job._id}`)).body.extra_costs).toBe(100);
  });
});

describe("what waits for the papers", () => {
  test("a job cannot be audited before its papers are checked; with the feature off nothing changes", async () => {
    const job = await h.doneJob(tech, { job_reference: "4823" });
    const audit = () => fin("post", `/jobs/${job._id}/audit`, {});
    expect((await audit()).body.code).toBe("PAPERS_MISSING");
    await h.submitJob(apps.tech, tech, job);
    expect((await audit()).body.code).toBe("PAPERS_NOT_CHECKED");
    await fin("post", `/papers/jobs/${job._id}/accept`, { van_lot_skip: true });
    const ok = await audit();
    expect(ok.body.code || "").not.toMatch(/PAPERS/);

    const other = await h.doneJob(tech, { job_reference: "4824" });
    await h.switchOn(apps.admin, boss, { enabled: false });
    const free = await fin("post", `/jobs/${other._id}/audit`, {});
    expect(free.body.code || "").not.toMatch(/PAPERS/);
  });

  test("the settlement closes only when every paper is in; unchecked ones do not stop it", async () => {
    const job = await h.doneJob(tech, { job_reference: "4823" });
    const free = await h.doneJob(tech, { job_reference: "4824", payment_method: "waived" });
    const draft = await settlement();
    const panel = (await fin("get", `/papers/settlements/${draft._id}`)).body;
    expect(panel).toMatchObject({ enabled: true, total: 1, in: 0 });
    expect(panel.not_ready.map((r) => r.job.reference)).toEqual(["4823"]);
    const close = async () => {
      const now = (await fin("get", `/settlements/${draft._id}`)).body.settlement;
      return fin("post", `/settlements/${draft._id}/close`, { revision: now.revision, collected_amount: 0 });
    };
    const stop = await close();
    expect(stop.status).toBe(409);
    expect(stop.body.code).toBe("PAPERS_MISSING");
    await h.submitJob(apps.tech, tech, job);
    expect((await fin("get", `/papers/settlements/${draft._id}`)).body).toMatchObject({ in: 1, not_ready: [] });
    expect((await close()).status).toBe(200);
    expect(free.payment_method).toBe("waived");
  });
});
