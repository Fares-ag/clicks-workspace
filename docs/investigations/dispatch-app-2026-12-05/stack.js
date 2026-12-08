// Dispatcher QA stack (2026-11-28). The MAIN folder's two APIs on one in-memory database,
// sample Qatar data, simulated technician and customer apps over real sockets, and a control
// server to drive them. No push keys, no payment keys, no production anything.
//   node stack.js            (from anywhere)
// Ports: tech API + sockets :5198, admin API :5199, control :5194.
// Staff (password Sanad@2026): admin@local.test (Super Admin), dispatch@local.test (Job Dispatcher
// Yousef Karim), dispatch2@local.test (Job Dispatcher Mariam Saleh), agent@local.test (Call Center Agent).
const path = require("path");
const fs = require("fs");
const API = "C:/Users/TS/Downloads/clicks-workspace/clicks-api";
require(path.join(API, "tests/setupEnv.js"));
process.env.NODE_ENV = "development";
process.env.CORS_ORIGINS = "";
process.env.JOB_START_MAX_METERS = "100000";
process.env.SMS_PROVIDER = "console";
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
delete process.env.FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON;
for (const k of Object.keys(process.env)) if (k.startsWith("SKIPCASH_")) delete process.env[k];
if (process.env.FEE) process.env.SOS_INSPECTION_FEE_QAR = process.env.FEE;
process.env.CUSTOMER_TECH_API_URL = "http://127.0.0.1:5198";
process.env.TECH_API_URL = "http://127.0.0.1:5198";

const { connectTestDb } = require(path.join(API, "tests/helpers/db"));
const { adminToken, technicianToken, customerToken } = require(path.join(API, "tests/helpers/tokens"));
const bcrypt = require(path.join(API, "clicks-admin-api/node_modules/bcryptjs"));
const { io: ioClient } = require(path.join(API, "node_modules/socket.io-client"));

const PLACES = {
  sadd: [25.2858, 51.5007, "Al Sadd"], westbay: [25.3223, 51.5311, "West Bay"], waab: [25.2614, 51.463, "Al Waab"],
  pearl: [25.3702, 51.551, "The Pearl"], lusail: [25.42, 51.49, "Lusail"], wakrah: [25.1659, 51.6038, "Al Wakrah"],
  airport: [25.2611, 51.6138, "Old Airport"], duhail: [25.3426, 51.4672, "Duhail"],
};
const log = [];
const note = (who, event, payload) => {
  const row = { t: new Date().toISOString(), who, event, p: JSON.stringify(payload ?? null).slice(0, 400) };
  log.push(row);
  if (log.length > 5000) log.shift();
};

(async () => {
  await connectTestDb();
  const models = require(path.join(API, "clicks-shared/models"));
  const { Admin, Customer, Technician, CustomerVehicle, VehicleMake, VehicleModel, VehicleType, Job, Source } = models;
  await models.SOSRequest.init();
  const pw = await bcrypt.hash("Sanad@2026", 10);

  const STAFF = {
    super: { _id: "507f1f77bcf86cd799439011", firstName: "Clicks", lastName: "Admin", role: "Super Admin", email: "admin@local.test", phone: "+97466600001" },
    disp1: { _id: "507f1f77bcf86cd799439021", firstName: "Yousef", lastName: "Karim", role: "Job Dispatcher", email: "dispatch@local.test", phone: "+97466600004" },
    disp2: { _id: "507f1f77bcf86cd799439022", firstName: "Mariam", lastName: "Saleh", role: "Job Dispatcher", email: "dispatch2@local.test", phone: "+97466600005" },
    agent: { _id: "507f1f77bcf86cd799439023", firstName: "Hassan", lastName: "Omar", role: "Call Center Agent", email: "agent@local.test", phone: "+97466600006" },
  };
  for (const s of Object.values(STAFF)) await Admin.create({ ...s, password: pw, isActive: true });

  const makes = {};
  for (const [mk, mods] of Object.entries({ Toyota: ["Land Cruiser", "Camry", "Hilux"], Nissan: ["Patrol", "Sunny"], Kia: ["Sportage"], Lexus: ["LX 600"], "Mercedes-Benz": ["G-Class"] })) {
    const m = await VehicleMake.create({ makeName: mk, isActive: true });
    makes[mk] = { id: m._id, models: {} };
    for (const n of mods) makes[mk].models[n] = (await VehicleModel.create({ modelName: n, makeId: m._id, isActive: true }))._id;
  }
  const suv = await VehicleType.create({ typeName: "SUV", isActive: true });
  await VehicleType.create({ typeName: "Sedan", isActive: true });

  const sources = {};
  for (const [n, subs] of Object.entries({ "Customer App": [], "Phone Call": ["Hotline", "Callback"], WhatsApp: [], "Google Ads": ["Search"] })) {
    sources[n] = await Source.create({ mainSourceName: n, isActive: true, subSources: subs.map((s) => ({ name: s, isActive: true })) }).catch(async () => Source.create({ mainSourceName: n, isActive: true, subSources: [] }));
  }

  const CUST = {};
  const custSpec = [
    ["c1", "+97455560001", "Ahmed", "Mohamed", "Toyota", "Land Cruiser", 2022, "White", "123456"],
    ["c2", "+97455560002", "Fatima", "Al-Kuwari", "Nissan", "Patrol", 2021, "Black", "234567"],
    ["c3", "+97455560003", "John", "Smith", "Kia", "Sportage", 2019, "Silver", "345678"],
    ["c4", "+97455560004", "Noor", "Haddad", "Lexus", "LX 600", 2023, "Grey", "456789"],
    ["c5", "+97455560005", "Hamad", "Al-Marri", "Toyota", "Hilux", 2018, "Red", "567890"],
  ];
  for (const [k, phone, fn, ln, mk, md, yr, col, plate] of custSpec) {
    const c = await Customer.create({ phone_number: phone, first_name: fn, last_name: ln, email: `${fn.toLowerCase()}@example.com`, password: pw, status: "Active", claimed_at: new Date() });
    const v = await CustomerVehicle.create({ customer_id: c._id, vehicle_make: makes[mk].id, vehicle_type: suv._id, vehicle_model: makes[mk].models[md], year: yr, vehicle_color: col, plate_number: plate });
    CUST[k] = { id: String(c._id), vehicle: String(v._id), name: `${fn} ${ln}`, phone };
  }
  await CustomerVehicle.create({ customer_id: CUST.c5.id, vehicle_make: makes["Mercedes-Benz"].id, vehicle_type: suv._id, vehicle_model: makes["Mercedes-Benz"].models["G-Class"], year: 2024, vehicle_color: "Black", plate_number: "678901" });

  const allowed = Technician.schema.path("expertise")?.caster?.enumValues || [];
  const skills = (arr) => (allowed.length ? arr.filter((w) => allowed.includes(w)) : arr);
  const ALL = ["Flat Tire", "Battery Replacement", "Jump Start", "Towing", "Inspection", "Mechanical", "Car Wash", "Lock Out", "Fuel Delivery", "Tire Change", "Electrical", "No Start"];
  const TECH = {};
  const techSpec = [
    ["t1", "Khalid", "Hassan", "+97455550001", "Online", "Approved", true, ALL, "sadd"],
    ["t2", "Omar", "Saeed", "+97455550002", "Online", "Approved", true, ["Towing", "Jump Start"], "westbay"],
    ["t3", "Rami", "Nasser", "+97455550003", "Offline", "Approved", true, ALL, "waab"],
    ["t4", "Faisal", "Ali", "+97455550004", "Online", "Approved", true, ALL, "lusail"],
    ["t5", "Samir", "Haddad", "+97455550005", "Offline", "Pending", true, ["Car Wash"], "pearl"],
    ["t6", "Waleed", "Kamal", "+97455550006", "Offline", "Approved", false, ALL, "wakrah"],
  ];
  for (const [k, fn, ln, phone, st, app, active, sk, place] of techSpec) {
    const [lat, lng] = PLACES[place];
    const t = await Technician.create({ firstName: fn, lastName: ln, email: `${fn.toLowerCase()}@tech.local`, phone, password: pw, applicationStatus: app, isActive: active, currentStatus: st,
      expertise: skills(sk), currentLocation: { type: "Point", coordinates: [lng, lat] }, lastLocationAt: new Date() });
    TECH[k] = { id: String(t._id), name: `${fn} ${ln}`, place };
  }
  console.log("skills t1:", (await Technician.findById(TECH.t1.id)).expertise.join(", "));

  // Old history for lists and the dashboard: completed and cancelled jobs over the past 10 days.
  const types = ["Flat Tire", "Battery Replacement", "Jump Start", "Towing", "Car Wash", "Lock Out"];
  for (let i = 0; i < 24; i++) {
    const c = CUST[`c${(i % 5) + 1}`];
    const t = TECH[["t1", "t2", "t3", "t4"][i % 4]];
    const [lat, lng, area] = Object.values(PLACES)[i % 8];
    const when = new Date(Date.now() - (i % 10) * 86400000 - (i * 37 % 600) * 60000);
    const cancelled = i % 7 === 3;
    await Job.create({
      customer_id: c.id, clientName: c.name, clientMobileNumber: c.phone, issue: types[i % 6], location: `${lat},${lng}`, location_label: area,
      locationCoordinates: { type: "Point", coordinates: [lng, lat] }, dateTime: when, jobType: types[i % 6], assignedTechnician: t.id,
      price: cancelled ? undefined : 100 + (i % 5) * 50, source: sources[i % 2 ? "Phone Call" : "Customer App"]._id,
      job_status: cancelled ? "cancelled" : "completed", payment_status: cancelled ? "unpaid" : i % 6 === 5 ? "unpaid" : "paid",
      payment_method: cancelled ? undefined : "cash", paid_at: cancelled ? undefined : when, completed_at: cancelled ? undefined : when,
      cancelled_at: cancelled ? when : null, cancellation_reason: cancelled ? "Customer no longer needs help" : "", cancelled_by: cancelled ? "admin" : undefined,
      job_reference: cancelled ? "" : `QA-${1000 + i}`, createdAt: when, assigned_at: when, accepted_at: when,
    });
  }

  const { createTechAppWithSocket } = require(path.join(API, "clicks-customer-tech-api/src/createApp"));
  const { app: techApp, server } = await createTechAppWithSocket();
  await new Promise((r) => server.listen(5198, "0.0.0.0", r));
  console.log("CUSTOMER_TECH_API_READY http://127.0.0.1:5198");
  const { createAdminApp } = require(path.join(API, "clicks-admin-api/src/createApp"));
  const adminApp = createAdminApp();
  const adminServer = require("http").createServer(adminApp);
  if (typeof adminApp.get("attachSocket") === "function") adminApp.get("attachSocket")(adminServer);
  await new Promise((r) => adminServer.listen(5199, "0.0.0.0", r));
  console.log("ADMIN_API_READY http://127.0.0.1:5199");

  // The sweepers production starts in index.js (escalation ladder, bookings, fee).
  try {
    require(path.join(API, "clicks-shared/services/sosEscalation")).startSosEscalationSweeper({ notifier: techApp.get("sosEscalationNotifier") });
    console.log("escalation sweeper on");
  } catch (e) { console.log("escalation sweeper failed:", e.message); }
  try {
    const { startServiceBookingSweeper } = require(path.join(API, "clicks-shared/services/serviceBookingSweeper"));
    startServiceBookingSweeper({
      alertAdmins: async (sr, waitingMinutes) => {
        const notify = techApp.get("notifyAdminServiceRequest");
        const { mapServiceRequest, populateForResponse } = require(path.join(API, "clicks-customer-tech-api/src/controllers/serviceRequestController"));
        const populated = await populateForResponse(sr._id);
        if (populated && typeof notify === "function") notify({ ...mapServiceRequest(populated), unanswered: true, waiting_minutes: waitingMinutes });
      },
    });
    console.log("booking sweeper on");
  } catch (e) { console.log("booking sweeper failed:", e.message); }
  try { require(path.join(API, "clicks-shared/services/inspectionFee")).startInspectionFeeSweeper(); } catch (e) { console.log("fee sweeper:", e.message); }

  // ---- simulated apps -------------------------------------------------------------
  const sockets = {};
  const connect = (who, ns, token) => new Promise((resolve) => {
    if (sockets[who]?.connected) return resolve(sockets[who]);
    const s = ioClient(`http://127.0.0.1:5198${ns}`, { transports: ["websocket"], auth: { token }, forceNew: true, reconnection: true });
    s.onAny((event, payload) => note(who, event, payload));
    s.on("connect", () => { note(who, "(connected)", null); s.emit("register", {}); resolve(s); });
    s.on("connect_error", (e) => { note(who, "(connect_error)", e.message); resolve(s); });
    sockets[who] = s;
  });
  for (const k of ["t1", "t2", "t4"]) await connect(k, "/technician", technicianToken(TECH[k].id));
  for (const k of Object.keys(CUST)) await connect(k, "/customer", customerToken(CUST[k].id));

  const call = async (base, method, p, body, token) => {
    const isForm = body instanceof FormData;
    const r = await fetch(`${base}${p}`, { method, headers: { authorization: `Bearer ${token}`, ...(isForm || body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
    let b = null; const txt = await r.text(); try { b = JSON.parse(txt); } catch (_) { b = txt.slice(0, 300); }
    return { status: r.status, body: b };
  };
  const admin = (as, method, p, body) => call("http://127.0.0.1:5199", method, p, body, adminToken(STAFF[as].role, STAFF[as]._id));
  const asTech = (k, method, p, body) => call("http://127.0.0.1:5198", method, p, body, technicianToken(TECH[k].id));
  const asCust = (k, method, p, body) => call("http://127.0.0.1:5198", method, p, body, customerToken(CUST[k].id));
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

  async function latestJobFor(k) {
    const j = await Job.findOne({ assignedTechnician: TECH[k].id, job_status: { $nin: ["completed", "cancelled"] } }).sort({ updatedAt: -1 }).lean();
    return j ? String(j._id) : null;
  }

  async function techDo(k, what, job, v) {
    const id = job || (await latestJobFor(k));
    const [lat, lng] = PLACES[TECH[k].place];
    switch (what) {
      case "accept": return asTech(k, "POST", `/api/technicians/jobs/${id}/accept`, {});
      case "reject": return asTech(k, "POST", `/api/technicians/jobs/${id}/reject`, { reasons: ["Too far"], description: v || "Too far from me" });
      case "enroute": return asTech(k, "PATCH", `/api/jobs/${id}/status`, { job_status: "en_route" });
      case "arrive": return asTech(k, "POST", `/api/jobs/${id}/arrive`, { latitude: lat, longitude: lng });
      case "start": return asTech(k, "POST", `/api/jobs/${id}/start`, { latitude: lat, longitude: lng });
      case "price": return asTech(k, "PATCH", `/api/jobs/${id}/details`, { price: Number(v || 150) });
      case "pay": return asTech(k, "POST", `/api/jobs/${id}/payment`, { payment_method: v || "cash" });
      case "sign": { const f = new FormData(); f.append("signature", new Blob([PNG], { type: "image/png" }), "sig.png"); return asTech(k, "POST", `/api/jobs/${id}/signature`, f); }
      case "complete": return asTech(k, "POST", `/api/jobs/${id}/complete`, { job_reference: v || `QA-${Date.now() % 100000}`, latitude: lat, longitude: lng, notes: "Done" });
      case "hold": return asTech(k, "POST", `/api/jobs/${id}/hold-request`, { reason: v || "Waiting for a spare part" });
      case "resume": return asTech(k, "POST", `/api/jobs/${id}/resume`, {});
      case "cancel": return asTech(k, "POST", `/api/jobs/${id}/cancel`, { reason: v || "Customer not reachable" });
      case "online": return asTech(k, "PATCH", "/api/technicians/status", { status: "Online", currentStatus: "Online" });
      case "offline": return asTech(k, "PATCH", "/api/technicians/status", { status: "Offline", currentStatus: "Offline" });
      case "session": return asTech(k, "GET", "/api/jobs/technician/session");
      case "loc": { const [la, ln] = v ? v.split(",").map(Number) : [lat, lng]; sockets[k]?.emit("updateLocation", { latitude: la, longitude: ln, accuracy: 10, heading: 90, speed: 8 }); return { status: 200, body: { sent: [la, ln] } }; }
      case "connect": await connect(k, "/technician", technicianToken(TECH[k].id)); return { status: 200, body: { connected: true } };
      case "disconnect": sockets[k]?.disconnect(); delete sockets[k]; return { status: 200, body: { disconnected: true } };
      case "finish": { // price -> pay -> sign -> complete from in_progress
        const out = {};
        for (const step of ["price", "pay", "sign", "complete"]) out[step] = (await techDo(k, step, id, step === "price" ? v : undefined)).status;
        return { status: 200, body: out };
      }
      case "run": { // accept -> en route -> arrive -> start
        const out = {};
        for (const step of ["accept", "enroute", "arrive", "start"]) { const r = await techDo(k, step, id); out[step] = r.status === 200 ? 200 : `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`; }
        return { status: 200, body: out };
      }
      default: return { status: 400, body: { error: `unknown ${what}` } };
    }
  }

  require("http").createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const q = (k, d) => u.searchParams.get(k) ?? d;
    const json = (o, s = 200) => { res.statusCode = s; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      if (u.pathname === "/ids") return json({ CUST, TECH, STAFF: Object.fromEntries(Object.entries(STAFF).map(([k, s]) => [k, { id: s._id, role: s.role, email: s.email }])), sources: Object.fromEntries(Object.entries(sources).map(([k, s]) => [k, String(s._id)])), places: PLACES });
      if (u.pathname === "/state") {
        const sos = await models.SOSRequest.find({}).sort({ createdAt: -1 }).limit(Number(q("n", 8))).lean();
        const jobs = await Job.find({}).sort({ updatedAt: -1 }).limit(Number(q("n", 8))).lean();
        const srs = await models.ServiceRequest.find({}).sort({ createdAt: -1 }).limit(6).lean();
        const techs = await Technician.find({}).select("firstName currentStatus isActive applicationStatus currentLocation").lean();
        const tname = (id) => (id ? Object.values(TECH).find((t) => t.id === String(id))?.name || String(id) : null);
        return json({
          techs: techs.map((t) => `${t.firstName}: ${t.currentStatus}${t.isActive ? "" : " (inactive)"} ${t.applicationStatus}`),
          sos: sos.map((s) => ({ id: String(s._id), status: s.status, claimed_by: s.claimed_by ? String(s.claimed_by) : null, job: s.job_id ? String(s.job_id) : null, at: s.createdAt, esc: s.escalation })),
          jobs: jobs.map((j) => ({ id: String(j._id), type: j.jobType, status: j.job_status, tech: tname(j.assignedTechnician), price: j.price, pay: j.payment_status, method: j.payment_method, hold: j.hold_request?.status, ref: j.job_reference, sos: j.sos_request_id ? String(j.sos_request_id) : null, sr: j.service_request_id ? String(j.service_request_id) : null, lead: j.lead_id ? String(j.lead_id) : null, at: j.dateTime })),
          service_requests: srs.map((s) => ({ id: String(s._id), type: s.service_type, timing: s.timing, status: s.status, job: s.job_id ? String(s.job_id) : null, when: s.scheduled_for })),
        });
      }
      if (u.pathname === "/doc") {
        const m = models[q("m", "Job")];
        return json(q("id") ? await m.findById(q("id")).lean() : await m.find(q("f") ? JSON.parse(q("f")) : {}).sort({ createdAt: -1 }).limit(Number(q("n", 5))).lean());
      }
      if (u.pathname === "/events") {
        const since = q("since") ? new Date(q("since")).toISOString() : "";
        return json(log.filter((r) => (!q("who") || q("who").split(",").includes(r.who)) && (!since || r.t >= since) && (!q("e") || r.event.includes(q("e")))).slice(-Number(q("n", 60))));
      }
      if (u.pathname === "/sos") {
        const k = q("c", "c1");
        const [lat, lng] = PLACES[q("at", "sadd")];
        const s = await connect(k, "/customer", customerToken(CUST[k].id));
        const ack = await s.timeout(10000).emitWithAck("createSOS", {
          latitude: lat, longitude: lng, ...(q("novehicle") ? { skip_vehicle: true } : { customer_vehicle_id: CUST[k].vehicle }),
          client_request_id: `qa-${Date.now()}`, accuracy_m: 12, fix_time: new Date().toISOString(), location_source: "gps", notes: q("note", "Car will not start"),
        }).catch((e) => ({ error: e.message }));
        return json(ack);
      }
      if (u.pathname === "/cancelsos") {
        const k = q("c", "c1");
        const s = await connect(k, "/customer", customerToken(CUST[k].id));
        return json(await s.timeout(10000).emitWithAck("cancelSOS", { sos_id: q("id"), reason: q("reason", "Fixed it myself") }).catch((e) => ({ error: e.message })));
      }
      if (u.pathname === "/book") {
        const k = q("c", "c2");
        const [lat, lng] = PLACES[q("at", "pearl")];
        const scheduled = q("timing", "scheduled") === "scheduled";
        const when = new Date(Date.now() + Number(q("inHours", 26)) * 3600000);
        when.setUTCMinutes(0, 0, 0);
        return json(await asCust(k, "POST", "/api/service-requests", { service_type: q("type", "Oil Change"), timing: scheduled ? "scheduled" : "now", ...(scheduled ? { scheduled_for: when.toISOString() } : {}), latitude: lat, longitude: lng, customer_vehicle_id: CUST[k].vehicle, address: q("address", "Tower 12, The Pearl"), note: q("note", "Please call before coming"), client_request_id: `qa-sr-${Date.now()}` }));
      }
      if (u.pathname === "/cancelbook") return json(await asCust(q("c", "c2"), "POST", `/api/service-requests/${q("id")}/cancel`, { reason: "cancelled_by_customer" }));
      if (u.pathname === "/ticket") return json(await asCust(q("c", "c3"), "POST", "/api/contact-us", { issue: q("issue", "Payment question"), category: q("cat", "payment"), description: q("desc", "I was charged twice for my last job, please check."), ...(q("job") ? { job_id: q("job") } : {}) }));
      if (u.pathname === "/tech") return json(await techDo(q("t", "t1"), q("do"), q("job"), q("v")));
      if (u.pathname === "/admin") return json(await admin(q("as", "disp1"), q("m", "GET"), q("p"), body ? JSON.parse(body) : q("b") ? JSON.parse(q("b")) : undefined));
      if (u.pathname === "/techapi") {
        const as = q("as", "c1");
        return json(as.startsWith("t") ? await asTech(as, q("m", "GET"), q("p"), body ? JSON.parse(body) : undefined) : await asCust(as, q("m", "GET"), q("p"), body ? JSON.parse(body) : undefined));
      }
      if (u.pathname === "/token") return json({ token: adminToken(STAFF[q("as", "disp1")].role, STAFF[q("as", "disp1")]._id) });
      json({ error: "no such control" }, 404);
    } catch (e) { json({ error: e.message, stack: String(e.stack).split("\n").slice(0, 4) }, 500); }
  }).listen(5194, () => console.log("CONTROL_READY http://127.0.0.1:5194"));
})().catch((e) => { console.error("stack failed:", e); process.exit(1); });
