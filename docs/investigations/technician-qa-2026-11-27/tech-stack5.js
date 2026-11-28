// Local QA stack for the full technician-app run: the real tech API (sockets
// on) on :5098 with in-memory Mongo. Nothing here touches production.
//   approved   +97455550001 / Sanad@2026   (Khalid Hassan, online)
//   pending    +97455550002 / Sanad@2026
//   rejected   +97455550003 / Sanad@2026
// Control server on :5094:
//   /state                       jobs + activity rows + technician status
//   /assign?price=150[&far=1]    office assigns a job (real socket + push path)
//   /newjob?price=0&status=..    a job with no alert (shows at the next refresh)
//   /cancel?job=ID               office cancels the job
//   /reassign?job=ID             office gives the job to another technician
//   /hold?job=ID&do=approve|reject
//   /history?n=12                n jobs run through the real steps to Completed
//   /net?delay=MS&fail=0|1       slow down or fail every API answer
// node tech-stack3.js <clicks-api dir>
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

const { connectTestDb } = require(path.join(API, "tests/helpers/db"));
const seed = require(path.join(API, "tests/helpers/seed"));
const LAT = 25.2854;
const LNG = 51.531;
const BASE = "http://127.0.0.1:5098";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const net = { delay: 0, fail: false };

(async () => {
  await connectTestDb();
  const bcrypt = require(path.join(API, "clicks-admin-api/node_modules/bcryptjs"));
  const models = require(path.join(API, "clicks-shared/models"));
  const { Job, TechnicianActivityLog, Technician } = models;
  const hold = require(path.join(API, "clicks-shared/services/jobHold"));
  const password = await bcrypt.hash("Sanad@2026", 10);
  const technician = await seed.seedTechnician({
    firstName: "Khalid", lastName: "Hassan", phone: "+97455550001", email: "khalid@test.local", password,
    currentStatus: "Online", expertise: ["Flat Tire", "Battery Replacement", "Jump Start"],
  });
  await seed.seedTechnician({ firstName: "Pending", lastName: "Tech", phone: "+97455550002", email: "pending@test.local", password, applicationStatus: "Pending", currentStatus: "Offline" });
  await seed.seedTechnician({ firstName: "Rejected", lastName: "Tech", phone: "+97455550003", email: "rejected@test.local", password, applicationStatus: "Rejected", rejectionReason: "Driving licence photo is not readable", currentStatus: "Offline" });
  const other = await seed.seedTechnician({ firstName: "Other", lastName: "Tech", phone: "+97455550004", email: "other@test.local", password, currentStatus: "Online" });
  const source = await seed.seedSource("QA");
  const TYPES = ["Battery Replacement", "Flat Tire", "Jump Start", "Tire Change", "Lock Out"];
  let n = 0;
  const makeJob = async ({ price = 0, status = "assigned", lat = LAT, lng = LNG, address = "" } = {}) => {
    n += 1;
    return Job.create({
      clientName: n % 2 ? "Ahmed Mohamed" : "Sara Al-Kuwari",
      clientMobileNumber: "+97450000001",
      issue: `${TYPES[n % TYPES.length]} needed (QA ${n})`,
      location: address || `${lat},${lng}`,
      locationCoordinates: { type: "Point", coordinates: [lng, lat] },
      dateTime: new Date(), jobType: TYPES[n % TYPES.length],
      assignedTechnician: technician._id, assigned_at: new Date(),
      price, source: source._id, job_status: status, payment_status: "unpaid",
      vehicleMake: "Toyota", vehicleModel: "Land Cruiser", vehicleYear: 2022, licensePlate: "123456",
    });
  };

  const { createTechAppWithSocket } = require(path.join(API, "clicks-customer-tech-api/src/createApp"));
  const { server, app } = await createTechAppWithSocket();
  // Slow or failing network, switched from the control server.
  const listeners = server.listeners("request");
  server.removeAllListeners("request");
  server.on("request", (req, res) => {
    if (net.fail && !req.url.startsWith("/socket.io")) {
      res.statusCode = 503;
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ error: "Service unavailable" }));
    }
    const go = () => listeners.forEach((l) => l.call(server, req, res));
    if (net.delay > 0 && !req.url.startsWith("/socket.io")) setTimeout(go, net.delay);
    else go();
  });
  await new Promise((r) => server.listen(5098, "0.0.0.0", r));
  console.log("TECH_API_READY http://localhost:5098");

  let token = null;
  const api = async (method, url, body) => {
    if (!token) {
      const r = await fetch(`${BASE}/api/technicians/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "+97455550001", password: "Sanad@2026" }) });
      const b = await r.json();
      token = b.token || b.accessToken;
    }
    const r = await fetch(`${BASE}${url}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return r.status;
  };

  require("http")
    .createServer(async (req, res) => {
      const u = new URL(req.url, "http://x");
      const q = (k, d) => u.searchParams.get(k) ?? d;
      const json = (o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
      try {
        if (u.pathname === "/state") {
          const jobs = await Job.find({}).sort({ createdAt: 1 }).lean();
          const rows = await TechnicianActivityLog.find({ technician_id: technician._id, category: { $in: ["job", "auth", "session"] } }).sort({ at: -1 }).limit(Number(q("rows", 12))).lean();
          const tech = await Technician.findById(technician._id).select("currentStatus fcm_token currentLocation").lean();
          const hhmmss = (d) => (d ? new Date(d).toISOString().slice(11, 19) : "");
          const place = (p) => (p && p.latitude != null ? `${Number(p.latitude).toFixed(5)},${Number(p.longitude).toFixed(5)} ${p.area || ""}`.trim() : "");
          const open = jobs.filter((j) => !(j.job_status === "completed" && j.payment_status === "paid") && j.job_status !== "cancelled");
          return json({
            technician: { status: tech.currentStatus, push_token: tech.fcm_token ? "yes" : "no" },
            totals: { jobs: jobs.length, completed_paid: jobs.length - open.length - jobs.filter((j) => j.job_status === "cancelled").length },
            open_jobs: open.map((j) => ({ id: String(j._id), issue: j.issue, to: String(j.assignedTechnician) === String(technician._id) ? "Khalid" : "other", status: j.job_status, price: j.price, payment: `${j.payment_status}${j.payment_method ? "/" + j.payment_method : ""}`, signature: j.customerSignedAt ? "yes" : "no", hold: j.hold_request?.status || "", before_hold: j.status_before_hold || "", en_route_at: hhmmss(j.en_route_at), arrived_at: hhmmss(j.arrived_at), started: place(j.started_location), completed: place(j.completed_location) })),
            done_jobs: jobs.filter((j) => !open.includes(j)).slice(-Number(q("done", 3))).map((j) => ({ id: String(j._id), status: j.job_status, price: j.price, payment: `${j.payment_status}${j.payment_method ? "/" + j.payment_method : ""}`, ref: j.job_reference || "", started: place(j.started_location), completed: place(j.completed_location) })),
            position: tech.currentLocation?.coordinates || null,
            activity: rows.reverse().map((r) => `${new Date(r.at).toISOString().slice(11, 19)} ${r.event} [${r.outcome}] ${r.status_code || ""} ${r.metadata?.reason || ""}`),
            net,
          });
        }
        if (u.pathname === "/assign" || u.pathname === "/newjob") {
          const far = q("far") === "1";
          let lat = far ? LAT + 0.02 : LAT, lng = LNG;
          if (q("here") === "1") {
            // At the phone's own last reported position, a few metres away.
            const t = await Technician.findById(technician._id).select("currentLocation").lean();
            const c = t?.currentLocation?.coordinates;
            if (c && c.length === 2 && (c[0] || c[1])) { lng = c[0] + 0.0003; lat = c[1] + 0.0002; }
          }
          if (q("lat") && q("lng")) { lat = Number(q("lat")); lng = Number(q("lng")); }
          const j = await makeJob({ price: Number(q("price", 0)), status: q("status", "assigned"), lat, lng, address: q("address", "") });
          let alerted = null;
          if (u.pathname === "/assign") alerted = await app.get("notifyAssignedTechnician")(String(j._id));
          return json({ id: String(j._id), status: j.job_status, price: j.price, alerted });
        }
        if (u.pathname === "/cancel") {
          const j = await Job.findById(q("job"));
          j.job_status = "cancelled"; j.cancelled_at = new Date(); j.cancelled_by = "admin"; j.cancellation_reason = "Customer no longer needs help";
          await j.save();
          await app.get("notifyTechnicianJobEvent")(String(j.assignedTechnician), "jobCancelled", { job_id: String(j._id), status: "cancelled", cancelled_by: "admin" });
          return json({ ok: true });
        }
        if (u.pathname === "/reassign") {
          const j = await Job.findById(q("job"));
          const prev = String(j.assignedTechnician);
          j.assignedTechnician = other._id; j.job_status = "assigned"; j.assigned_at = new Date();
          await j.save();
          const sent = await app.get("notifyJobReassigned")(String(j._id), prev, { reason: "Closer technician available" });
          return json({ ok: true, sent });
        }
        if (u.pathname === "/hold") {
          const j = await Job.findById(q("job"));
          if (q("do") === "approve") await hold.approveHoldRequest(j, {});
          else await hold.rejectHoldRequest(j, { note: "Please finish this job first" });
          await fetch(`${BASE}/api/sos/notify-job-updated`, { method: "POST", headers: { "content-type": "application/json", "x-internal-secret": process.env.INTERNAL_API_SECRET }, body: JSON.stringify({ job_id: String(j._id), technician_id: String(j.assignedTechnician), reason: q("do") === "approve" ? "hold_approved" : "hold_rejected" }) });
          const f = await Job.findById(j._id).lean();
          return json({ status: f.job_status, hold: f.hold_request?.status });
        }
        if (u.pathname === "/history") {
          const count = Number(q("n", 12));
          const out = [];
          for (let i = 0; i < count; i += 1) {
            const j = await makeJob({ price: 100 + 50 * (i % 6), status: "assigned" });
            const id = String(j._id);
            const steps = [
              await api("POST", `/api/technicians/jobs/${id}/accept`, {}),
              await api("PATCH", `/api/jobs/${id}/status`, { job_status: "en_route" }),
              await api("POST", `/api/jobs/${id}/arrive`, {}),
              await api("POST", `/api/jobs/${id}/start`, { latitude: LAT, longitude: LNG }),
              await api("POST", `/api/jobs/${id}/payment`, { payment_method: ["cash", "fawran", "card", "wallet"][i % 4] }),
            ];
            const fd = new FormData();
            fd.append("signature", new Blob([PNG], { type: "image/png" }), "signature.png");
            const s = await fetch(`${BASE}/api/jobs/${id}/signature`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: fd });
            steps.push(s.status, await api("POST", `/api/jobs/${id}/complete`, { job_reference: String(4000 + i), completion_notes: "done" }));
            // Spread the history over the past weeks.
            const when = new Date(Date.now() - i * 2.3 * 24 * 3600 * 1000);
            await Job.updateOne({ _id: j._id }, { $set: { completed_at: when, paid_at: when, createdAt: when, dateTime: when } }, { timestamps: false });
            if (models.Receipt) await models.Receipt.updateMany({ job_id: j._id }, { $set: { issued_at: when } });
            out.push(steps.join(","));
          }
          return json({ made: count, steps: [...new Set(out)] });
        }
        if (u.pathname === "/price") {
          await Job.updateOne({ _id: q("job") }, { $set: { price: Number(q("price", 0)) } });
          await app.get("notifyTechnicianJobEvent")(String(technician._id), "jobUpdated", { job_id: q("job") });
          return json({ ok: true });
        }
        if (u.pathname === "/job") {
          const j = await Job.findById(q("job")).lean();
          return json(j);
        }
        if (u.pathname === "/stale") {
          // Old open jobs like production's (accepted/assigned 1-3 months ago).
          const count = Number(q("n", 150));
          for (let i = 0; i < count; i += 1) {
            const j = await makeJob({ price: 0, status: i % 3 ? "accepted" : "assigned" });
            const when = new Date(Date.now() - (30 + (i % 60)) * 24 * 3600 * 1000);
            await Job.updateOne({ _id: j._id }, { $set: { createdAt: when, updatedAt: when, dateTime: when, assigned_at: when, accepted_at: i % 3 ? when : null } }, { timestamps: false });
          }
          return json({ made: count });
        }
        if (u.pathname === "/net") {
          net.delay = Number(q("delay", 0));
          net.fail = q("fail", "0") === "1";
          return json(net);
        }
        res.statusCode = 404; res.end("no");
      } catch (e) {
        res.statusCode = 500; json({ error: e.message });
      }
    })
    .listen(5094, () => console.log("CONTROL_READY http://localhost:5094"));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
