// Phone test stack for the country work: the branch's customer/technician API (sockets on) on
// :5098 and its admin API on :5099, one in-memory database with Qatar, Egypt and Abu Dhabi open.
// SkipCash SANDBOX keys from the main folder's .env, real push keys. Nothing here touches production.
//   node stack-countries.js <clicks-api dir of the branch>
// Accounts (password Sanad@2026):
//   customer    +97455560001  Ahmed Mohamed (Toyota Land Cruiser)
//   technician  +97455550001  Khalid Hassan   Qatar   (khalid@test.local)
//   technician  +201055550001 Omar Farouk     Egypt   (omar@test.local)
// Control on :5094:
//   /state                    countries, bookings, jobs, receipts
//   /job?country=EG[&price=]  that country's dispatch turns the newest open booking into a job
//                             for that country's technician
//   /dispatch                 Qatar dispatch turns the newest open SOS into a job for Khalid
//   /country?code=EG&active=0 pause or reopen a country
//   /admin?m=GET&p=/api/..[&c=EG]  call the admin API as Super Admin (inside country c)
const path = require("path");
const fs = require("fs");
const API = fs.realpathSync.native(path.resolve(process.argv[2]));
require(path.join(API, "tests/setupEnv.js"));
process.env.NODE_ENV = "development";
process.env.CORS_ORIGINS = "";
// The phone is in Doha; an Egypt job is 2,000 km away.
process.env.JOB_START_MAX_METERS = "100000000";

const envText = fs.readFileSync("C:/Users/TS/Downloads/clicks-workspace/clicks-api/clicks-customer-tech-api/.env", "utf8");
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^(SKIPCASH_[A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
if (process.env.SKIPCASH_ENV !== "sandbox") throw new Error("refusing: SKIPCASH_ENV is not sandbox");
delete process.env.SKIPCASH_WEBHOOK_URL;
process.env.SKIPCASH_JOB_PAYMENTS = "true";
process.env.BOOKING_PHOTOS_ENABLED = "false";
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
  const registry = require(path.join(API, "clicks-shared/services/countryRegistry"));
  const { Admin, Customer, Technician, CustomerVehicle, VehicleMake, VehicleModel, VehicleType, Job, Country, ServiceRequest, Receipt } = models;

  // The three countries, all open. (The staging seed makes Egypt and Abu Dhabi closed.)
  await registry.seedQatarCountry();
  await registry.seedStagingMarkets();
  await Country.updateMany({ code: { $in: ["EG", "AE"] } }, { $set: { active: true } });
  // Egypt has a support number of its own; Abu Dhabi has none.
  await Country.updateOne({ code: "EG" }, { $set: { supportPhone: "+201000000001" } });
  registry.clearCountryCache();
  for (const c of await Country.find({}).lean()) {
    console.log("country", c.code, c.brandName, c.currency, c.active ? "open" : "closed", "zones:", (c.zones || []).filter((z) => z.published).map((z) => z.name).join(", ") || "none");
  }

  const pw = await bcrypt.hash("Sanad@2026", 10);
  const SUPER = "507f1f77bcf86cd799439011";
  await Admin.create({ _id: SUPER, firstName: "Head", lastName: "Office", role: "Super Admin", email: "admin@local.test", phone: "+97466600001", password: pw, isActive: true });
  const STAFF = {
    QA: { id: "507f1f77bcf86cd799439021", role: "Job Dispatcher" },
    EG: { id: "507f1f77bcf86cd799439022", role: "Country GM" },
    AE: { id: "507f1f77bcf86cd799439023", role: "Country GM" },
  };
  for (const [code, s] of Object.entries(STAFF)) {
    await Admin.create({ _id: s.id, firstName: "Dispatch", lastName: code, role: s.role, countryCode: code, email: `dispatch-${code.toLowerCase()}@local.test`, phone: "+97466600004", password: pw, isActive: true });
  }
  const customer = await Customer.create({ phone_number: "+97455560001", first_name: "Ahmed", last_name: "Mohamed", email: "ahmed@example.com", password: pw, status: "Active", claimed_at: new Date() });
  const make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
  const type = await VehicleType.create({ typeName: "SUV", isActive: true });
  const model = await VehicleModel.create({ modelName: "Land Cruiser", makeId: make._id, isActive: true });
  await CustomerVehicle.create({ customer_id: customer._id, vehicle_make: make._id, vehicle_type: type._id, vehicle_model: model._id, year: 2022, vehicle_color: "White", plate_number: "123456" });
  const allowed = Technician.schema.path("expertise")?.caster?.enumValues || [];
  const wanted = ["Flat Tire", "Battery Replacement", "Jump Start", "Towing", "Inspection", "Mechanical", "Car Wash", "Oil Change"];
  const skills = allowed.length ? wanted.filter((w) => allowed.includes(w)) : wanted;
  const TECH = {
    QA: await Technician.create({ countryCode: "QA", firstName: "Khalid", lastName: "Hassan", email: "khalid@test.local", phone: "+97455550001", password: pw, applicationStatus: "Approved", isActive: true, currentStatus: "Online", expertise: skills }),
    EG: await Technician.create({ countryCode: "EG", firstName: "Omar", lastName: "Farouk", email: "omar@test.local", phone: "+201055550001", password: pw, applicationStatus: "Approved", isActive: true, currentStatus: "Online", expertise: skills }),
  };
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

  const admin = async (method, p, body, as = SUPER, role = "Super Admin", country = null) => {
    const headers = { authorization: `Bearer ${adminToken(role, as)}`, "content-type": "application/json" };
    if (country) headers["x-country"] = country;
    const r = await fetch(`http://127.0.0.1:5099${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    let b = null; try { b = await r.json(); } catch (_) {}
    return { status: r.status, body: b };
  };

  // Qatar sells one package (Egypt and Abu Dhabi sell none).
  const plan = await admin("POST", "/api/subscription-plans", {
    code: "wash-weekly", name_en: "Weekly Wash", name_ar: "غسيل أسبوعي", category: "wash", description_en: "Three washes every week.", discountPercent: 10,
    eligibleServiceTypes: ["Car Wash - Full", "Car Wash - Exterior"],
    intervals: [{ interval: "month", durationMonths: 1, priceQar: 120, included: [{ serviceTypes: ["Car Wash - Full", "Car Wash - Exterior"], quota: 3, bucket: "wash", per: "week" }] }],
  });
  console.log("plan", plan.status, plan.status >= 300 ? JSON.stringify(plan.body).slice(0, 200) : "");

  const techName = (id) => (id ? (String(id) === String(TECH.QA._id) ? "Khalid (QA)" : String(id) === String(TECH.EG._id) ? "Omar (EG)" : "other") : null);

  require("http").createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const q = (k, d) => u.searchParams.get(k) ?? d;
    const json = (o, s = 200) => { res.statusCode = s; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
    try {
      if (u.pathname === "/state") {
        const countries = await Country.find({}).lean();
        const bookings = await ServiceRequest.find({}).sort({ createdAt: -1 }).limit(6).lean();
        const sos = await models.SOSRequest.find({}).sort({ createdAt: -1 }).limit(4).lean();
        const jobs = await Job.find({}).sort({ createdAt: -1 }).limit(6).lean();
        const receipts = await Receipt.find({}).sort({ createdAt: -1 }).limit(4).lean();
        const c = await Customer.findById(customer._id).lean();
        const earnings = await models.TechnicianEarnings.find({}).lean();
        return json({
          countries: countries.map((x) => `${x.code} ${x.active ? "open" : "closed"}`),
          customer: { lastCountry: c.lastMarketCode || null, push: c.fcm_token || (c.fcm_tokens && c.fcm_tokens.length) ? "yes" : "no" },
          bookings: bookings.map((b) => ({ id: String(b._id), country: b.countryCode, type: b.service_type, status: b.status, timing: b.timing })),
          sos: sos.map((s) => ({ id: String(s._id), country: s.countryCode, status: s.status })),
          jobs: jobs.map((j) => ({ id: String(j._id), ref: j.job_reference, country: j.countryCode, currency: j.currency, legalName: j.legalName, type: j.jobType, status: j.job_status, tech: techName(j.assignedTechnician), price: j.price, payment: j.payment_status, method: j.payment_method })),
          receipts: receipts.map((r) => ({ number: r.number || r.receipt_number, country: r.countryCode, currency: r.currency, legalName: r.legalName, amount: r.amount ?? r.total })),
          earnings: earnings.map((e) => ({ tech: techName(e.technician_id), country: e.countryCode, earned: e.total_earned, cash: e.cash_balance })),
        });
      }
      if (u.pathname === "/job") {
        const code = String(q("country", "EG")).toUpperCase();
        const staff = STAFF[code];
        const tech = TECH[code];
        if (!staff) return json({ error: "no staff for " + code }, 400);
        const booking = await ServiceRequest.findOne({ countryCode: code, status: { $nin: ["cancelled", "converted", "completed", "declined"] } }).sort({ createdAt: -1 }).lean();
        if (!booking) return json({ error: "no open booking in " + code }, 404);
        const lat = booking.location?.coordinates?.[1];
        const lng = booking.location?.coordinates?.[0];
        const vehicle = booking.customer_vehicle_id || (await CustomerVehicle.findOne({ customer_id: booking.customer_id }).lean())?._id;
        const body = {
          customer_id: String(booking.customer_id),
          ...(vehicle ? { customer_vehicle_id: String(vehicle) } : {}),
          clientName: "Ahmed Mohamed", clientMobileNumber: "+97455560001",
          issue: booking.note || booking.service_type, location: booking.address || `${lat}, ${lng}`,
          latitude: lat, longitude: lng,
          dateTime: new Date().toISOString(), jobType: q("type", "Battery Replacement"), source: String(source._id),
          service_request_id: String(booking._id), price: Number(q("price", 900)),
          ...(tech ? { assignedTechnician: String(tech._id) } : {}),
        };
        const r = await admin("POST", "/api/jobs", body, staff.id, staff.role);
        return json({ status: r.status, job: r.body?.job?._id, job_status: r.body?.job?.job_status, country: r.body?.job?.countryCode, currency: r.body?.job?.currency, error: r.body?.error || r.body?.message, code: r.body?.code });
      }
      if (u.pathname === "/dispatch") {
        const sos = await models.SOSRequest.findOne({ status: { $nin: ["cancelled", "converted", "closed", "completed"] } }).sort({ createdAt: -1 }).lean();
        if (!sos) return json({ error: "no open SOS" }, 404);
        const code = sos.countryCode || "QA";
        const staff = STAFF[code];
        const tech = TECH[code];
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
          sos_request_id: String(sos._id), ...(tech ? { assignedTechnician: String(tech._id) } : {}),
        };
        const r = await admin("POST", "/api/jobs", body, staff.id, staff.role);
        return json({ status: r.status, sos_country: code, job: r.body?.job?._id, job_status: r.body?.job?.job_status, country: r.body?.job?.countryCode, error: r.body?.error || r.body?.message });
      }
      if (u.pathname === "/country") {
        const code = String(q("code", "EG")).toUpperCase();
        const r = await admin("PATCH", `/api/countries/${code}`, { active: q("active", "1") !== "0" });
        return json({ status: r.status, active: r.body?.country?.active, error: r.body?.error || r.body?.message });
      }
      if (u.pathname === "/admin") {
        const r = await admin(q("m", "GET"), q("p"), q("b") ? JSON.parse(q("b")) : undefined, SUPER, "Super Admin", q("c", null));
        return json(r);
      }
      json({ error: "no" }, 404);
    } catch (e) { json({ error: e.message, stack: String(e.stack).split("\n").slice(0, 3) }, 500); }
  }).listen(5094, () => console.log("CONTROL_READY http://127.0.0.1:5094"));
})().catch((e) => { console.error("stack failed:", e); process.exit(1); });
