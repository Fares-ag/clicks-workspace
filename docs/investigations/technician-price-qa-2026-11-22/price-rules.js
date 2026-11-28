// Server rules for "change the price, then complete", run against the real
// tech API on in-memory Mongo (:5099). Local only.
// node price-rules.js <clicks-api dir>
const path = require("path");
const API = process.argv[2];
process.env.NODE_ENV = "development";
process.env.JWT_SECRET = "local-verify-secret";
process.env.JWT_REFRESH_SECRET = "local-verify-refresh";
process.env.INTERNAL_API_SECRET = "local-verify-internal";
process.env.SMS_PROVIDER = "console";
process.env.REQUIRE_STRICT_ENV = "false";
delete process.env.REDIS_URL;
process.env.NODE_PATH = path.join(API, "clicks-customer-tech-api/node_modules");
require("module").Module._initPaths();
const quiet = console.log;
console.log = () => {};
console.error = () => {};
console.warn = () => {};

const { connectTestDb, disconnectTestDb } = require(path.join(API, "tests/helpers/db"));
const seed = require(path.join(API, "tests/helpers/seed"));
const BASE = "http://127.0.0.1:5099";
const LAT = 25.2854;
const LNG = 51.531;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const out = [];
const row = (what, expected, got, ok) => out.push({ what, expected, got, ok });

(async () => {
  await connectTestDb();
  const { Job, Receipt } = require(path.join(API, "clicks-shared/models"));
  const tech = await seed.seedTechnician({ phone: "+97455550002" });
  const other = await seed.seedTechnician({ phone: "+97455550003", email: "other@test.local" });
  const source = await seed.seedSource("QA");
  const { createTechAppWithSocket } = require(path.join(API, "clicks-customer-tech-api/src/createApp"));
  const { server } = await createTechAppWithSocket();
  await new Promise((r) => server.listen(5099, r));

  const login = async (phone) => {
    const r = await fetch(`${BASE}/api/technicians/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, password: "password123" }) });
    const b = await r.json();
    return b.token || b.accessToken || b.access_token;
  };
  const token = await login("+97455550002");
  const otherToken = await login("+97455550003");
  const call = async (method, url, body, tk = token) => {
    const r = await fetch(`${BASE}${url}`, { method, headers: { authorization: `Bearer ${tk}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    let b = null;
    try { b = await r.json(); } catch (_) {}
    return { s: r.status, b };
  };
  const sign = async (id) => {
    const fd = new FormData();
    fd.append("signature", new Blob([PNG], { type: "image/png" }), "signature.png");
    const r = await fetch(`${BASE}/api/jobs/${id}/signature`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: fd });
    return r.status;
  };
  const mk = (status, price = 100, extra = {}) =>
    Job.create({
      clientName: "Ahmed Mohamed", clientMobileNumber: "+97450000001", issue: "Battery", location: `${LAT},${LNG}`,
      locationCoordinates: { type: "Point", coordinates: [LNG, LAT] }, dateTime: new Date(), jobType: "Battery Replacement",
      assignedTechnician: tech._id, price, source: source._id, job_status: status, payment_status: "unpaid", ...extra,
    });
  const price = (id, p, tk) => call("PATCH", `/api/jobs/${id}/details`, { price: p }, tk);
  const msg = (r) => `${r.s}${r.b?.error ? " " + r.b.error : ""}`;

  // 1. Which stage allows a price change
  for (const st of ["assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"]) {
    const j = await mk(st, 100);
    const r = await price(j._id, 150);
    const after = (await Job.findById(j._id).lean()).price;
    const should = ["arrived", "in_progress"].includes(st);
    row(`price change while "${st}"`, should ? "saved" : "refused", `${msg(r)} -> price ${after}`, should ? r.s === 200 && after === 150 : r.s === 400 && after === 100);
  }

  // 2. What can be sent as a price
  const cases = [
    [150, 150], ["150", 150], [149.5, 149.5], [0, 0], [-1, "refused"], ["abc", "refused"], ["١٥٠", "refused"],
    ["150,5", "refused"], [100001, "refused"], ["", "refused"], [" ", "refused"], [null, "ignored"], [true, "refused"], [1e-7, "refused?"],
  ];
  for (const [val, want] of cases) {
    const j = await mk("arrived", 100);
    const r = await price(j._id, val);
    const after = (await Job.findById(j._id).lean()).price;
    const got = `${msg(r)} -> price ${after}`;
    const ok = want === "refused" ? r.s >= 400 && after === 100 : want === "ignored" ? after === 100 : want === "refused?" ? true : r.s === 200 && after === want;
    row(`price sent as ${JSON.stringify(val)}`, String(want), got, ok);
  }

  // 3. Another technician cannot change it
  {
    const j = await mk("arrived", 100);
    const r = await price(j._id, 5, otherToken);
    row("another technician changes the price", "refused", msg(r), r.s === 403);
  }

  // 4. Full path: arrived -> price -> start -> price -> pay -> price refused -> sign -> complete
  {
    const j = await mk("assigned", 0);
    const id = j._id;
    const a = await call("POST", `/api/technicians/jobs/${id}/accept`, {});
    const e = await call("PATCH", `/api/jobs/${id}/status`, { job_status: "en_route" });
    const ar = await call("POST", `/api/jobs/${id}/arrive`, {});
    row("accept, en route, arrive", "200 200 200", `${a.s} ${e.s} ${ar.s}`, a.s === 200 && e.s === 200 && ar.s === 200);
    const p1 = await price(id, 250);
    row("price 0 -> 250 at Arrived", "saved", msg(p1), p1.s === 200);
    const far = await call("POST", `/api/jobs/${id}/start`, { latitude: LAT + 0.01, longitude: LNG });
    row("Start Job 1.1 km away", "refused", msg(far), far.s === 400);
    const st = await call("POST", `/api/jobs/${id}/start`, { latitude: LAT, longitude: LNG });
    row("Start Job on site", "200", msg(st), st.s === 200);
    const p2 = await price(id, 300);
    row("price 250 -> 300 while In progress", "saved", msg(p2), p2.s === 200);
    const early = await call("POST", `/api/jobs/${id}/complete`, { job_reference: "1234" });
    row("Complete before payment", "refused", msg(early), early.s === 400);
    const tot = await call("GET", `/api/jobs/${id}/total`);
    row("amount shown on Collect Payment", "300", String(tot.b?.total), tot.b?.total === 300);
    const pay = await call("POST", `/api/jobs/${id}/payment`, { payment_method: "cash" });
    const rc = await Receipt.findOne({ job_id: id }).lean();
    const rcAmount = rc ? rc.total ?? rc.amount ?? rc.total_amount : null;
    row("collect cash", "200, receipt for 300", `${msg(pay)}, receipt ${rcAmount}`, pay.s === 200 && Number(rcAmount) === 300);
    const p3 = await price(id, 500);
    row("price change after payment", "refused", msg(p3), p3.s === 400);
    const noSig = await call("POST", `/api/jobs/${id}/complete`, { job_reference: "1234" });
    row("Complete with no signature", "refused", msg(noSig), noSig.s === 400);
    const sg = await sign(id);
    row("save signature", "200", String(sg), sg === 200);
    const noRef = await call("POST", `/api/jobs/${id}/complete`, { job_reference: "" });
    row("Complete with no Job ID", "refused", msg(noRef), noRef.s === 400);
    const done = await call("POST", `/api/jobs/${id}/complete`, { job_reference: "1234", completion_notes: "ok" });
    const fin = await Job.findById(id).lean();
    row("Complete", "200, completed at 300", `${msg(done)} ${fin.job_status} ${fin.price}`, done.s === 200 && fin.job_status === "completed" && fin.price === 300);
    const again = await call("POST", `/api/jobs/${id}/complete`, { job_reference: "1234" });
    row("Complete tapped twice", "no error", msg(again), again.s === 200);
  }

  // 5. A job left at price 0: can it be finished with nothing collected?
  {
    const j = await mk("in_progress", 0, { started_at: new Date() });
    await sign(j._id);
    const done = await call("POST", `/api/jobs/${j._id}/complete`, { job_reference: "77" });
    const fin = await Job.findById(j._id).lean();
    row("price 0, no payment step, Complete", "(what happens)", `${msg(done)} -> ${fin.job_status}, ${fin.payment_status}`, true);
    const j2 = await mk("in_progress", 0, { started_at: new Date() });
    const pay = await call("POST", `/api/jobs/${j2._id}/payment`, { payment_method: "fawran" });
    const fin2 = await Job.findById(j2._id).lean();
    row("price 0, tap Collect Payment > Fawran", "(what happens)", `${msg(pay)} -> ${fin2.payment_status}/${fin2.payment_method}`, true);
  }

  // 6. Editing client details after the signature
  {
    const j = await mk("in_progress", 100, { started_at: new Date() });
    await sign(j._id);
    const same = await call("PATCH", `/api/jobs/${j._id}/details`, { clientName: "Ahmed Mohamed", clientMobileNumber: "+97450000001", issue: "Battery" });
    row("re-save client details unchanged, after signing", "signature kept", `signatureCleared=${same.b?.signatureCleared}`, same.b?.signatureCleared === false);
    await sign(j._id);
    const pr = await price(j._id, 120);
    row("price change after signing", "signature kept", `signatureCleared=${pr.b?.signatureCleared}`, pr.b?.signatureCleared === false);
    const blank = await call("PATCH", `/api/jobs/${j._id}/details`, { clientName: "Ahmed", clientMobileNumber: "", issue: "Battery" });
    row("client phone cleared in the edit sheet", "clear message", msg(blank), blank.s === 400);
  }

  // 7. Price save and payment at the same moment
  {
    let mismatch = 0;
    const N = 12;
    for (let i = 0; i < N; i += 1) {
      const j = await mk("in_progress", 100, { started_at: new Date() });
      const [p, pay] = await Promise.all([price(j._id, 200), call("POST", `/api/jobs/${j._id}/payment`, { payment_method: "cash" })]);
      const fin = await Job.findById(j._id).lean();
      const rc = await Receipt.findOne({ job_id: j._id }).lean();
      const rcAmount = rc ? Number(rc.total ?? rc.amount ?? rc.total_amount) : null;
      if (pay.s === 200 && rcAmount !== fin.price) mismatch += 1;
      if (i === 0) row("price save and Collect Payment sent together (first try)", "receipt = job price", `price save ${p.s}, payment ${pay.s}, job price ${fin.price}, receipt ${rcAmount}, ${fin.payment_status}`, rcAmount === fin.price);
    }
    row(`same, ${N} tries`, "0 mismatches", `${mismatch} receipts differ from the job price`, mismatch === 0);
  }

  // 8. Own job made in the app: session payload keeps what the app needs to skip the GPS gate?
  {
    const j = await mk("arrived", 100, { created_by_technician: tech._id });
    const s = await call("GET", "/api/jobs/technician/session");
    const mine = (s.b?.active_jobs || []).find((x) => String(x._id) === String(j._id));
    row("session carries created_by_technician for a job the technician made", "present", mine ? String(mine.created_by_technician ?? "missing") : "job not in session", Boolean(mine?.created_by_technician));
    row("session carries vinNumber", "present", mine && "vinNumber" in mine ? "present" : "missing", Boolean(mine && "vinNumber" in mine));
    row("active jobs returned in the session", "all", `${(s.b?.active_jobs || []).length}`, true);
  }

  quiet(`\n${"result".padEnd(6)} ${"check".padEnd(62)} ${"expected".padEnd(24)} got`);
  for (const r of out) quiet(`${(r.ok ? "ok" : "FAIL").padEnd(6)} ${r.what.padEnd(62)} ${String(r.expected).padEnd(24)} ${r.got}`);
  quiet(`\n${out.filter((r) => !r.ok).length} of ${out.length} checks did not match`);
  server.close();
  await disconnectTestDb();
  process.exit(0);
})().catch((e) => {
  quiet("script failed:", e.stack || e.message);
  process.exit(1);
});
