// Phone test stack for an unreleased branch: the branch's customer/technician API (sockets on) on
// :5098 and its admin API on :5099, one in-memory database, SkipCash SANDBOX keys from the main
// folder's .env, real push keys for both apps. Nothing here touches production.
//   node stack.js <clicks-api dir of the branch>
// Accounts (password Sanad@2026):
//   customer   +97455560001  Ahmed Mohamed (Toyota Land Cruiser)
//   technician +97455550001  Khalid Hassan (Online)
// Control on :5094:
//   /state                 SOS requests, jobs, fee and payment rows, saved cards
//   /dispatch[?waive=..]   dispatcher turns the newest open SOS into a job for Khalid
//   /admin?m=GET&p=/api/.. call the admin API as Super Admin (body = JSON in ?b=)
const path = require("path");
const fs = require("fs");
const API = fs.realpathSync.native(path.resolve(process.argv[2]));
require(path.join(API, "tests/setupEnv.js"));
process.env.NODE_ENV = "development";
process.env.CORS_ORIGINS = "";
process.env.JOB_START_MAX_METERS = "500";

// SkipCash sandbox keys, read from the main folder's tech .env (values never printed).
const envText = fs.readFileSync("C:/Users/TS/Downloads/clicks-workspace/clicks-api/clicks-customer-tech-api/.env", "utf8");
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^(SKIPCASH_[A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
if (process.env.SKIPCASH_ENV !== "sandbox") throw new Error("refusing: SKIPCASH_ENV is not sandbox");
delete process.env.SKIPCASH_WEBHOOK_URL;
process.env.SKIPCASH_JOB_PAYMENTS = "true";
process.env.SKIPCASH_SAVED_CARDS = "true";
process.env.SOS_INSPECTION_FEE_QAR = "100";
process.env.BOOKING_PHOTOS_ENABLED = process.env.BOOKING_PHOTOS_ENABLED || "false";
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = fs.readFileSync(
  "C:/Users/TS/Downloads/clicks-workspace/clicks-technician/assets/clicks-technician-qa-firebase-adminsdk-fbsvc-fb47f37543.json", "utf8");
process.env.FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON = fs.readFileSync(
  "C:/Users/TS/Downloads/clicks-workspace/clicks-user/assets/clicks-customer-firebase-adminsdk-fbsvc.json", "utf8");
process.env.CUSTOMER_TECH_API_URL = "http://127.0.0.1:5098";

const { connectTestDb } = require(path.join(API, "tests/helpers/db"));
const { adminToken } = require(path.join(API, "tests/helpers/tokens"));
const bcrypt = require(path.join(API, "clicks-admin-api/node_modules/bcryptjs"));

(async () => {
  await connectTestDb();
  const models = require(path.join(API, "clicks-shared/models"));
  const { Admin, Customer, Technician, CustomerVehicle, VehicleMake, VehicleModel, VehicleType, Job, Source } = models;
  const pw = await bcrypt.hash("Sanad@2026", 10);
  const SUPER = "507f1f77bcf86cd799439011";
  await Admin.create({ _id: SUPER, firstName: "Clicks", lastName: "Admin", role: "Super Admin", email: "admin@local.test", phone: "+97466600001", password: pw, isActive: true });
  const DISP = "507f1f77bcf86cd799439021";
  await Admin.create({ _id: DISP, firstName: "Yousef", lastName: "Karim", role: "Job Dispatcher", email: "dispatch@local.test", phone: "+97466600004", password: pw, isActive: true });
  const customer = await Customer.create({ phone_number: "+97455560001", first_name: "Ahmed", last_name: "Mohamed", email: "ahmed@example.com", password: pw, status: "Active", claimed_at: new Date() });
  const make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
  for (const n of ["Nissan", "Lexus", "Kia"]) await VehicleMake.create({ makeName: n, isActive: true });
  const type = await VehicleType.create({ typeName: "SUV", isActive: true });
  await VehicleType.create({ typeName: "Sedan", isActive: true });
  const model = await VehicleModel.create({ modelName: "Land Cruiser", makeId: make._id, isActive: true });
  await VehicleModel.create({ modelName: "Camry", makeId: make._id, isActive: true });
  await CustomerVehicle.create({ customer_id: customer._id, vehicle_make: make._id, vehicle_type: type._id, vehicle_model: model._id, year: 2022, vehicle_color: "White", plate_number: "123456" });
  const allowed = Technician.schema.path("expertise")?.caster?.enumValues || [];
  const wanted = ["Flat Tire", "Battery Replacement", "Jump Start", "Towing", "Inspection", "Mechanical", "Car Wash"];
  const tech = await Technician.create({ firstName: "Khalid", lastName: "Hassan", email: "khalid@test.local", phone: "+97455550001", password: pw, applicationStatus: "Approved", isActive: true, currentStatus: "Online",
    expertise: allowed.length ? wanted.filter((w) => allowed.includes(w)) : wanted });
  console.log("technician skills:", (tech.expertise || []).join(", "));
  const source = await require(path.join(API, "tests/helpers/seed")).seedSource("Customer App");

  const { createTechAppWithSocket } = require(path.join(API, "clicks-customer-tech-api/src/createApp"));
  const { server } = await createTechAppWithSocket();
  await new Promise((r) => server.listen(5098, "0.0.0.0", r));
  console.log("CUSTOMER_TECH_API_READY http://127.0.0.1:5098");
  const { createAdminApp } = require(path.join(API, "clicks-admin-api/src/createApp"));
  const adminApp = createAdminApp();
  const adminServer = require("http").createServer(adminApp);
  if (typeof adminApp.get("attachSocket") === "function") adminApp.get("attachSocket")(adminServer);
  await new Promise((r) => adminServer.listen(5099, "0.0.0.0", r));
  console.log("ADMIN_API_READY http://127.0.0.1:5099");

  const admin = async (method, p, body, as = SUPER, role = "Super Admin") => {
    const r = await fetch(`http://127.0.0.1:5099${p}`, { method, headers: { authorization: `Bearer ${adminToken(role, as)}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    let b = null; try { b = await r.json(); } catch (_) {}
    return { status: r.status, body: b };
  };

  // Packages (only on branches that have the package editor).
  const plans = [
    { code: "wash-weekly", name_en: "Weekly Wash", name_ar: "غسيل أسبوعي", category: "wash", description_en: "Three washes every week.", discountPercent: 10,
      eligibleServiceTypes: ["Car Wash - Full", "Car Wash - Exterior"],
      intervals: [{ interval: "month", durationMonths: 1, priceQar: 120, included: [{ serviceTypes: ["Car Wash - Full", "Car Wash - Exterior"], quota: 3, bucket: "wash", per: "week" }] }] },
    { code: "care", name_en: "Care", name_ar: "عناية", category: "maintenance", description_en: "An oil change every month.", discountPercent: 0, eligibleServiceTypes: [],
      intervals: [{ interval: "month", durationMonths: 3, priceQar: 150, included: [{ serviceTypes: ["Oil Change"], quota: 1, bucket: "oil", per: "month" }] }] },
  ];
  for (const p of plans) {
    const r = await admin("POST", "/api/subscription-plans", p);
    console.log("plan", p.code, r.status, r.status >= 300 ? JSON.stringify(r.body).slice(0, 200) : "");
  }

  require("http").createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const q = (k, d) => u.searchParams.get(k) ?? d;
    const json = (o, s = 200) => { res.statusCode = s; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
    try {
      if (u.pathname === "/state") {
        const sos = await models.SOSRequest.find({}).sort({ createdAt: -1 }).limit(5).lean();
        const jobs = await Job.find({}).sort({ createdAt: -1 }).limit(6).lean();
        const pays = models.PaymentAttempt ? await models.PaymentAttempt.find({}).sort({ createdAt: -1 }).limit(8).lean() : [];
        const cards = models.SavedCard ? await models.SavedCard.find({}).lean() : [];
        const subs = models.CustomerSubscription ? await models.CustomerSubscription.find({}).sort({ createdAt: -1 }).limit(5).lean() : [];
        const t = await Technician.findById(tech._id).select("currentStatus fcm_token").lean();
        const c = await Customer.findById(customer._id).lean();
        return json({
          technician: { status: t.currentStatus, push: t.fcm_token ? "yes" : "no" },
          customer: { push: c.fcm_token || (c.fcm_tokens && c.fcm_tokens.length) ? "yes" : "no" },
          sos: sos.map((s) => ({ id: String(s._id), status: s.status, type: s.service_type || s.issue_type || s.type, at: s.createdAt })),
          jobs: jobs.map((j) => ({ id: String(j._id), type: j.jobType, status: j.job_status, tech: j.assignedTechnician ? String(j.assignedTechnician) === String(tech._id) ? "Khalid" : "other" : null, price: j.price, payment: j.payment_status, fee: j.inspection_fee ? { status: j.inspection_fee.status, amount: j.inspection_fee.amount, waived: j.inspection_fee.waive_reason } : null })),
          payments: pays.map((p) => ({ kind: p.kind, status: p.status, amount: p.amount, method: p.method || p.payment_method, ref: p.skipcash_payment_id ? "sandbox" : "", card: p.card_id ? "saved" : "" })),
          saved_cards: cards.map((k) => ({ brand: k.brand, last4: k.last4 })),
          subscriptions: subs.map((s) => ({ plan: s.plan_code || String(s.plan_id), status: s.status, payment: s.payment_status })),
        });
      }
      if (u.pathname === "/dispatch") {
        const sos = await models.SOSRequest.findOne({ status: { $nin: ["cancelled", "converted", "closed", "completed"] } }).sort({ createdAt: -1 }).lean();
        if (!sos) return json({ error: "no open SOS" }, 404);
        const vehicle = await CustomerVehicle.findOne({ customer_id: sos.customer_id || customer._id }).lean();
        const lat = sos.location?.coordinates?.[1] ?? sos.latitude ?? 25.2854;
        const lng = sos.location?.coordinates?.[0] ?? sos.longitude ?? 51.531;
        const body = {
          customer_id: String(sos.customer_id || customer._id),
          ...(vehicle ? { customer_vehicle_id: String(vehicle._id) } : {}),
          clientName: "Ahmed Mohamed", clientMobileNumber: "+97455560001",
          issue: sos.notes || sos.description || "Car will not start", location: sos.address || `${lat},${lng}`,
          latitude: lat, longitude: lng,
          dateTime: new Date().toISOString(), jobType: q("type", "Jump Start"), source: String(source._id),
          sos_request_id: String(sos._id), assignedTechnician: String(tech._id),
          ...(q("waive") ? { inspection_fee_waive_reason: q("waive") } : {}),
        };
        const r = await admin("POST", "/api/jobs", body, DISP, "Job Dispatcher");
        return json({ status: r.status, job: r.body?.job?._id, job_status: r.body?.job?.job_status, error: r.body?.error || r.body?.message });
      }
      if (u.pathname === "/onboard") {
        // A Mobile Support Specialist sets up an existing customer and offers the free inspection.
        const SPEC = "507f1f77bcf86cd799439031";
        if (!(await Admin.findById(SPEC))) await Admin.create({ _id: SPEC, firstName: "Sara", lastName: "Nasser", role: "Mobile Support Specialist", email: "sara@local.test", phone: "+97466600002", password: pw, isActive: true });
        const as = (m, p, b) => admin(m, `/api/onboarding${p}`, b, SPEC, "Mobile Support Specialist");
        const cat = (await as("GET", "/catalog")).body;
        const makeId = cat.makes.find((m) => m.name === "Toyota").id;
        const models_ = (await as("GET", `/catalog/models?make=${makeId}`)).body.models;
        const created = await as("POST", "", { first_name: "Ahmed", last_name: "Mohamed", phone_number: "55560009",
          vehicles: [{ vehicle_make: makeId, vehicle_model: models_.find((m) => m.name === "Camry").id, year: 2021, vehicle_color: "White", plate_number: "208815" }],
          note: "Prefers mornings." });
        if (created.status >= 300) return json({ step: "create", ...created }, 500);
        const id = created.body.onboarding.id;
        // The customer takes the account over (in real life: sign-up code or Forgot password).
        const rec = await models.CustomerOnboarding.findById(id);
        const cust = await Customer.findById(rec.customer_id);
        cust.password = pw; cust.claimed_at = new Date(); cust.email = "ahmed.m@example.com"; await cust.save();
        const { markOnboardingSignedIn } = require(path.join(API, "clicks-shared/services/customerOnboardingClaim"));
        await markOnboardingSignedIn(cust);
        const d = new Date(Date.now() + 2 * 86400000); d.setUTCHours(10 - 3, 0, 0, 0);
        const veh = (await as("GET", `/${id}`)).body.vehicles?.[0]?.id;
        const offer = await as("POST", `/${id}/inspection`, { scheduled_for: d.toISOString(), customer_vehicle_id: veh, note: "We check the battery, tyres, brakes and fluids. About 30 minutes." });
        return json({ onboarding: id, phone: "+97455560009", offer: offer.status, body: offer.status >= 300 ? offer.body : undefined });
      }
      if (u.pathname === "/leads") {
        const r = await admin("GET", "/api/leads?limit=5");
        const list = r.body?.leads || r.body?.data || [];
        return json(list.map((l) => ({ id: l._id, status: l.status, inquiry: l.inquiry || l.issue, serviceType: l.serviceType, price: l.proposedPrice, note: (l.internalNote || l.notes || "").slice(0, 80) })));
      }
      if (u.pathname === "/spec") {
        // Call the onboarding API as the Mobile Support Specialist.
        const r = await admin(q("m", "GET"), `/api/onboarding${q("p", "")}`, q("b") ? JSON.parse(q("b")) : undefined, "507f1f77bcf86cd799439031", "Mobile Support Specialist");
        return json(r);
      }
      if (u.pathname === "/jobset") {
        // Test shortcut: put a job straight into a status (no technician app needed).
        const set = { job_status: q("s", "in_progress") };
        if (q("s", "in_progress") === "in_progress") set.started_at = new Date();
        const r = await Job.updateOne({ _id: q("id") }, { $set: set });
        const j = await Job.findById(q("id")).lean();
        return json({ matched: r.matchedCount, status: j?.job_status, type: j?.jobType, price: j?.price, total: j?.pricing?.total });
      }
      if (u.pathname === "/admin") {
        const r = await admin(q("m", "GET"), q("p"), q("b") ? JSON.parse(q("b")) : undefined);
        return json(r);
      }
      json({ error: "no" }, 404);
    } catch (e) { json({ error: e.message, stack: String(e.stack).split("\n").slice(0, 3) }, 500); }
  }).listen(5094, () => console.log("CONTROL_READY http://127.0.0.1:5094"));
})().catch((e) => { console.error("stack failed:", e); process.exit(1); });
