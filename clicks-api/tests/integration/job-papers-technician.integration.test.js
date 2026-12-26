/**
 * Job papers, the technician's side (docs/specs/job-papers.md): which jobs
 * ask for papers, photos and saves that can be repeated, the card slip,
 * submitting, sent back and sent again, and the numbers finance asks about.
 */
jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({ postToTechApi: jest.fn(async () => true) }));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
const h = require("../helpers/papers");
const { Job, JobPapers, PaperPhoto, Notification, Technician } = require("../../clicks-shared/models");

const { request } = h;
let apps;
let tech;
let finance;
let boss;

beforeAll(async () => {
  apps = await h.startApps();
});
afterAll(() => apps.stop());
beforeEach(async () => {
  await h.freshDb();
  postToTechApi.mockClear();
  tech = await h.technician();
  boss = await h.financeAuth(apps.admin, "admin");
  finance = await h.financeAuth(apps.admin);
});

const get = (path, who = tech) => request(apps.tech).get(`/api/technicians${path}`).set(who.auth);
const fin = (method, path, body) => request(apps.admin)[method](`/api/finance/papers${path}`).set(finance).send(body);
const refs = (res) => res.body.jobs.map((row) => row.job.reference).sort();

describe("switching it on", () => {
  test("off until a finance admin starts it; then only jobs completed since the first day", async () => {
    await h.doneJob(tech, { job_reference: "4821" });
    await h.doneJob(tech, { job_reference: "4700", completed_at: new Date(Date.now() - 5 * 86400000) });
    expect((await get("/papers/summary")).body).toMatchObject({ enabled: false, salary_advance: false, to_submit: 0 });
    expect((await get("/papers/jobs")).body).toMatchObject({ enabled: false, jobs: [] });

    expect((await request(apps.admin).put("/api/finance/papers/settings").set(finance).send({ enabled: true, start_day: h.today() })).status).toBe(403);
    expect((await request(apps.admin).put("/api/finance/papers/settings").set(boss).send({ enabled: true, start_day: "2026-02-31" })).body.code).toBe("BAD_DATE");
    await h.switchOn(apps.admin, boss, { start_day: h.dayFrom(-2) });

    expect((await get("/papers/summary")).body).toMatchObject({ enabled: true, to_submit: 1, sent_back: 0 });
    expect(refs(await get("/papers/jobs"))).toEqual(["4821"]);
  });

  test("a country that is not on the list cannot start it", async () => {
    process.env.JOB_PAPERS_COUNTRIES = "EG";
    try {
      const res = await request(apps.admin).put("/api/finance/papers/settings").set(boss).send({ enabled: true, start_day: h.today() });
      expect(res.body.code).toBe("NOT_HERE");
      expect((await get("/papers/summary")).body.enabled).toBe(false);
    } finally {
      delete process.env.JOB_PAPERS_COUNTRIES;
    }
  });
});

describe("which jobs ask for papers", () => {
  test("every paid job does, online ones too; free, package, insured, cancelled and other people's do not", async () => {
    await h.switchOn(apps.admin, boss);
    const other = await h.technician();
    await h.doneJob(tech, { job_reference: "101" });
    await h.doneJob(tech, { job_reference: "102", payment_method: "link", paid_attempt_id: "64b000000000000000000001", sos_request_id: "64b000000000000000000002" });
    await h.doneJob(tech, { job_reference: "103", payment_method: "membership" });
    await h.doneJob(tech, { job_reference: "104", payment_method: "waived" });
    await h.doneJob(tech, { job_reference: "105", job_status: "cancelled" });
    await h.doneJob(other, { job_reference: "106" });
    await Job.collection.updateOne({ _id: (await h.doneJob(tech, { job_reference: "107" }))._id }, { $set: { insurer: { covered: true } } });
    expect(refs(await get("/papers/jobs"))).toEqual(["101", "102"]);
    const free = await Job.findOne({ job_reference: "104" });
    const res = await get(`/papers/jobs/${free._id}`);
    expect(res.body).toMatchObject({ enabled: true, needed: false });
    expect((await h.save(apps.tech, tech, free._id, {})).body.code).toBe("NOT_NEEDED");
    const theirs = await Job.findOne({ job_reference: "106" });
    expect((await get(`/papers/jobs/${theirs._id}`)).status).toBe(404);
  });

  test("a tow partner's driver is not asked", async () => {
    await h.switchOn(apps.admin, boss);
    await h.doneJob(tech, { job_reference: "101" });
    await Technician.updateOne({ _id: tech.id }, { $set: { partner_vendor_id: "64b000000000000000000009" } });
    expect((await get("/papers/summary")).body.enabled).toBe(false);
    expect((await fin("get", "/jobs")).body.total).toBe(0);
  });

  test("the question fits the job, and a card machine job asks for the slip while an online one does not", async () => {
    await h.switchOn(apps.admin, boss);
    const battery = await h.doneJob(tech);
    const fuel = await h.doneJob(tech, { jobType: "Fuel Delivery", issue: "Fuel Delivery", payment_method: "card" });
    const wash = await h.doneJob(tech, { jobType: "Car Wash", issue: "Car Wash", payment_method: "card", paid_attempt_id: "64b000000000000000000001" });
    const jump = await h.doneJob(tech, { jobType: "Battery Jump Start", issue: "Battery Jump Start", payment_method: "fawran" });
    const view = async (job) => (await get(`/papers/jobs/${job._id}`)).body.job;
    expect(await view(battery)).toMatchObject({ question: "battery", needs_card_slip: false });
    expect(await view(fuel)).toMatchObject({ question: "fuel", needs_card_slip: true });
    expect(await view(wash)).toMatchObject({ question: "other", needs_card_slip: false });
    expect(await view(jump)).toMatchObject({ question: "other", ask_fawran_shot: true });
  });
});

describe("photos and saving", () => {
  let job;
  beforeEach(async () => {
    await h.switchOn(apps.admin, boss);
    job = await h.doneJob(tech, { job_reference: "4823" });
  });

  test("a photo sent twice is one photo; a file that is not a picture, or too large, is refused", async () => {
    const first = await h.photo(apps.tech, tech, "job_card", { jobId: job._id });
    expect(first.res.status).toBe(201);
    expect((await h.photo(apps.tech, tech, "job_card", { id: first.id })).res.status).toBe(201);
    expect(await PaperPhoto.countDocuments()).toBe(1);
    const fake = await h.photo(apps.tech, tech, "job_card", { bytes: Buffer.from("<html>not a photo at all</html>") });
    expect(fake.res.body.code).toBe("NOT_A_PHOTO");
    const big = await h.photo(apps.tech, tech, "job_card", { bytes: Buffer.concat([h.jpeg(), Buffer.alloc(800 * 1024)]) });
    expect(big.res.status).toBe(413);
    const back = await request(apps.tech).get(`/api/technicians/papers/photos/${first.id}`).set(tech.auth);
    expect(back.status).toBe(200);
    expect(back.headers["content-type"]).toBe("image/jpeg");
    const other = await h.technician();
    expect((await get(`/papers/photos/${first.id}`, other)).status).toBe(404);
  });

  test("a save that names a photo the server never got says which one", async () => {
    const res = await h.save(apps.tech, tech, job._id, { papers: { job_card: { photo: "neverarrived1" } } });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "PHOTO_NOT_HERE", photos: ["neverarrived1"] });
  });

  test("submit: photo, photo, one tap. The next job comes back, and the same submit again changes nothing", async () => {
    const next = await h.doneJob(tech, { job_reference: "4824", jobType: "Fuel Delivery", issue: "Fuel Delivery" });
    const card = await h.photo(apps.tech, tech, "job_card");
    const started = await h.save(apps.tech, tech, job._id, { papers: { job_card: { photo: card.id, read_number: "4823" } } });
    expect(started.body.papers).toMatchObject({ status: "open", still_due: ["invoice", "question"] });
    const early = await h.save(apps.tech, tech, job._id, { submit: true });
    expect(early.body).toMatchObject({ code: "NOT_COMPLETE", still_due: ["invoice", "question"] });

    const invoice = await h.photo(apps.tech, tech, "invoice");
    const body = { papers: { job_card: { photo: card.id }, invoice: { photo: invoice.id } }, battery_from: "van", submit: true };
    const sent = await h.save(apps.tech, tech, job._id, body);
    expect(sent.status).toBe(200);
    expect(sent.body.papers.status).toBe("submitted");
    expect(sent.body.next).toEqual({ id: String(next._id), reference: "4824", service: "Fuel Delivery" });
    expect(sent.body.counts).toEqual({ to_submit: 1, sent_back: 0, originals_to_hand_over: 1 });
    expect((await h.save(apps.tech, tech, job._id, body)).status).toBe(200);
    expect(await JobPapers.countDocuments()).toBe(1);
    expect((await Job.findById(job._id)).papers_status).toBe("submitted");
    const doc = await JobPapers.findOne({ job_id: job._id });
    expect(doc.history.filter((x) => x.action === "submitted")).toHaveLength(1);
    expect(doc.papers.job_card.read_number).toBe("4823");
  });

  test("two saves at the same moment make one record", async () => {
    const card = await h.photo(apps.tech, tech, "job_card");
    const all = await Promise.all([1, 2, 3].map(() => h.save(apps.tech, tech, job._id, { papers: { job_card: { photo: card.id } } })));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await JobPapers.countDocuments()).toBe(1);
  });

  test("card machine: the slip is a third photo, or said to be lost", async () => {
    await Job.updateOne({ _id: job._id }, { $set: { payment_method: "card" } });
    expect((await h.submitJob(apps.tech, tech, job)).body.still_due).toEqual(["card_slip"]);
    const lost = await h.submitJob(apps.tech, tech, job, { papers: { card_slip: { missing: true } } });
    expect(lost.status).toBe(200);
    expect(lost.body.papers.papers.card_slip).toMatchObject({ missing: true, photo: null });
  });

  test("bought: the receipt needs its photo and total, or the words no receipt", async () => {
    const bad = await h.submitJob(apps.tech, tech, job, { battery_from: "bought", receipts: [] });
    expect(bad.body.still_due).toEqual(["receipt"]);
    const slip = await h.photo(apps.tech, tech, "receipt");
    const base = { client_id: h.newId(), kind: "battery", photo: slip.id, total: 280, total_source: "read", paid_with: "customer_cash", shop: "Sample Batteries", receipt_no: "A-77" };
    expect((await h.submitJob(apps.tech, tech, job, { battery_from: "bought", receipts: [{ ...base, total: 0 }] })).body.code).toBe("BAD_TOTAL");
    expect((await h.submitJob(apps.tech, tech, job, { battery_from: "bought", receipts: [{ ...base, photo: "" }] })).body.code).toBe("PHOTO_NEEDED");
    const ok = await h.submitJob(apps.tech, tech, job, { battery_from: "bought", receipts: [base] });
    expect(ok.body.papers.receipts).toHaveLength(1);
    expect(ok.body.papers.receipts[0]).toMatchObject({ total: 280, total_source: "read", paid_with: "customer_cash", shop: "Sample Batteries" });
    // Changing the answer to "from the van" drops the receipt.
    expect((await h.save(apps.tech, tech, job._id, { battery_from: "van" })).body.papers.receipts).toEqual([]);
  });

  test("the wrong number was typed at completion: the card's number replaces it, unless it is on another job", async () => {
    await h.doneJob(tech, { job_reference: "4830" });
    const taken = await h.save(apps.tech, tech, job._id, { job_id: "4830" });
    expect(taken.body.code).toBe("JOB_ID_TAKEN");
    const ok = await h.save(apps.tech, tech, job._id, { job_id: "4825" });
    expect(ok.body.job.reference).toBe("4825");
    expect((await Job.findById(job._id)).job_reference).toBe("4825");
    expect((await JobPapers.findOne({ job_id: job._id })).history[0]).toMatchObject({ action: "job_id_corrected", by: "technician" });
  });
});

describe("sent back", () => {
  test("only the bad photo is asked again; the old one does not pass; then it waits for finance again", async () => {
    await h.switchOn(apps.admin, boss);
    const job = await h.doneJob(tech, { job_reference: "4823" });
    await h.submitJob(apps.tech, tech, job);
    expect((await fin("post", `/jobs/${job._id}/send-back`, { papers: [{ key: "invoice" }] })).body.code).toBe("REASON_NEEDED");
    const back = await fin("post", `/jobs/${job._id}/send-back`, { papers: [{ key: "invoice", reason: "not_clear", note: "The total cannot be read" }] });
    expect(back.status).toBe(200);
    expect(postToTechApi).toHaveBeenCalledWith("/api/technicians/internal/notice", expect.objectContaining({ technician_id: tech.id, event: "jobPapersUpdated", title_ar: expect.stringMatching(/[؀-ۿ]/) }));
    expect(await Notification.countDocuments({ technician_id: tech.id })).toBe(1);

    expect((await get("/papers/summary")).body).toMatchObject({ to_submit: 0, sent_back: 1 });
    const seen = (await get("/papers/jobs?tab=sent_back")).body.jobs[0].papers;
    expect(seen.papers.invoice.sent_back).toMatchObject({ reason: "not_clear", note: "The total cannot be read" });
    expect(seen.papers.job_card.sent_back).toBe(null);
    expect(seen.still_due).toEqual(["invoice"]);

    expect((await h.save(apps.tech, tech, job._id, { papers: { invoice: { photo: seen.papers.invoice.photo } }, submit: true })).body.code).toBe("TAKE_AGAIN");
    const again = await h.photo(apps.tech, tech, "invoice");
    const sent = await h.save(apps.tech, tech, job._id, { papers: { invoice: { photo: again.id } }, submit: true });
    expect(sent.body.papers.status).toBe("submitted");
    expect((await JobPapers.findOne({ job_id: job._id })).history.map((x) => x.action)).toEqual(["submitted", "sent_back", "submitted_again"]);
    await fin("post", `/jobs/${job._id}/accept`, { van_lot_skip: true });
    expect((await h.save(apps.tech, tech, job._id, { battery_from: "van" })).body.code).toBe("CHECKED");
  });
});

describe("job card numbers that never came in", () => {
  test("finance sees the gap, asks, the technician answers with one tap, finance closes it", async () => {
    await h.switchOn(apps.admin, boss);
    await h.doneJob(tech, { job_reference: "4823" });
    await h.doneJob(tech, { job_reference: "4826" });
    await h.doneJob(tech, { job_reference: "9100" });
    const other = await h.technician();
    await h.doneJob(other, { job_reference: "4825" });

    const gaps = await fin("get", "/skipped");
    expect(gaps.body.rows.map((r) => r.number)).toEqual([4824]);
    expect((await get("/papers/questions")).body.questions).toEqual([]);
    expect((await fin("post", "/skipped/4824/ask", { technician_id: tech.id })).status).toBe(200);
    expect((await fin("post", "/skipped/4824/ask", { technician_id: tech.id })).body.code).toBe("JUST_REMINDED");
    expect((await get("/papers/summary")).body.questions).toBe(1);

    const answer = (body) => request(apps.tech).post("/api/technicians/papers/questions/4824").set(tech.auth).send(body);
    expect((await answer({ answer: "eaten" })).body.code).toBe("BAD_ANSWER");
    const { SkippedJobNumber } = require("../../clicks-shared/models");
    const reason = SkippedJobNumber.SKIPPED_NUMBER_ANSWERS[0];
    expect((await answer({ answer: reason, note: "Tore while writing" })).body.questions).toEqual([]);
    expect((await fin("get", "/skipped")).body.rows[0]).toMatchObject({ number: 4824, answer: reason, answered_by_technician: true, closed: false });
    expect((await fin("post", "/skipped/4824/close", { technician_id: tech.id, answer: reason })).status).toBe(200);
    expect((await fin("get", "/skipped")).body.open).toBe(0);
  });
});

describe("the message endpoint between the two servers", () => {
  test("needs the internal key", async () => {
    const res = await request(apps.tech).post("/api/technicians/internal/notice").send({ technician_id: tech.id, event: "jobPapersUpdated", title: "x" });
    expect([401, 403]).toContain(res.status);
  });

  test("the app's language is remembered for its messages", async () => {
    await request(apps.tech).get("/api/technicians/papers/summary").set(tech.auth).set("x-app-language", "ar");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect((await Technician.findById(tech.id)).app_language).toBe("ar");
  });
});
