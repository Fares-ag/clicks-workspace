// Web test of the Package sales pages (7 Dec 2026): the finance portal's and the admin
// website's. The branch's technician API on :5098 and admin API on :5099, one in-memory
// database, texts printed here (nothing is sent), no payment gateway. Nothing touches production.
//   node web-stack.js <clicks-api dir of the branch>
// Sign in (password Sanad@2026): finance finance@local.test, admin admin@local.test.
// Control on :5094: /state (every sale and its status).
const path = require("path");
const fs = require("fs");
const API = fs.realpathSync.native(path.resolve(process.argv[2]));
require(path.join(API, "tests/setupEnv.js"));
process.env.NODE_ENV = "development";
process.env.CORS_ORIGINS = "";
process.env.SMS_PROVIDER = "console";
process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
process.env.TECHNICIAN_PACKAGE_SALES = "true";
process.env.PACKAGE_SALE_FAWRAN_NUMBER = "+974 7000 0000"; // made up for the test
process.env.INTERNAL_API_SECRET = "web-test-internal";
process.env.CUSTOMER_TECH_API_URL = "http://127.0.0.1:5098";
process.env.TECH_API_URL = "http://127.0.0.1:5098";
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
delete process.env.FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON;

const smsService = require(path.join(API, "clicks-customer-tech-api/src/services/smsService"));
smsService.sendSMS = async (to, message) => {
  console.log(`[TEXT to ${to}] ${message}`);
  return { ok: true, provider: "console" };
};

const { connectTestDb } = require(path.join(API, "tests/helpers/db"));
const { adminToken, technicianToken } = require(path.join(API, "tests/helpers/tokens"));
const seed = require(path.join(API, "tests/helpers/seed"));
const bcrypt = require(path.join(API, "clicks-admin-api/node_modules/bcryptjs"));

(async () => {
  await connectTestDb();
  const models = require(path.join(API, "clicks-shared/models"));
  const { Admin, Customer, Technician, CustomerVehicle, VehicleMake, VehicleModel, VehicleType,
    SubscriptionPlan, CustomerSubscription, TechnicianSettlement, FinanceUser } = models;
  await TechnicianSettlement.createIndexes();
  await CustomerSubscription.createIndexes();
  const pw = await bcrypt.hash("Sanad@2026", 10);
  const SUPER = "507f1f77bcf86cd799439011";
  await Admin.create({ _id: SUPER, firstName: "Clicks", lastName: "Admin", role: "Super Admin", email: "admin@local.test", phone: "+97466600001", password: pw, isActive: true });
  await FinanceUser.create({ name: "Mona Saleh", email: "finance@local.test", phone: "+97477700001", password: pw, role: "operator", isActive: true });

  const makes = {};
  for (const [mk, mods] of Object.entries({ Toyota: ["Land Cruiser", "Camry", "Hilux"], Nissan: ["Patrol", "Sunny"], Kia: ["Sportage"], Lexus: ["LX 600"], Hyundai: ["Tucson"] })) {
    const m = await VehicleMake.create({ makeName: mk, isActive: true });
    makes[mk] = { id: m._id, models: {} };
    for (const n of mods) makes[mk].models[n] = (await VehicleModel.create({ modelName: n, makeId: m._id, isActive: true }))._id;
  }
  const suv = await VehicleType.create({ typeName: "SUV", isActive: true });

  const { seedMembershipPlans } = require(path.join(API, "clicks-shared/services/membershipPlans"));
  await seedMembershipPlans(SubscriptionPlan);

  const person = async (phone, first, last, make, model, plate, year = 2022) => {
    const c = await Customer.create({ phone_number: phone, first_name: first, last_name: last, email: `${first.toLowerCase()}${phone.slice(-4)}@example.com`, password: pw, status: "Active", claimed_at: new Date() });
    const v = await CustomerVehicle.create({ customer_id: c._id, vehicle_make: makes[make].id, vehicle_type: suv._id, vehicle_model: makes[make].models[model], year, vehicle_color: "White", plate_number: plate });
    return { c, v };
  };
  const cars = {
    ahmed: await person("+97455560001", "Ahmed", "Mohamed", "Toyota", "Land Cruiser", "123456"),
    salem: await person("+97455560002", "Salem", "Al-Marri", "Nissan", "Patrol", "778812"),
    mariam: await person("+97455560003", "Mariam", "Al-Thani", "Toyota", "Camry", "445566"),
    hamad: await person("+97455560004", "Hamad", "Al-Sulaiti", "Kia", "Sportage", "556677"),
    noura: await person("+97455560005", "Noura", "Al-Kaabi", "Nissan", "Sunny", "667788"),
    omar: await person("+97455560006", "Omar", "Haddad", "Toyota", "Hilux", "778899"),
    layla: await person("+97455560007", "Layla", "Mansour", "Lexus", "LX 600", "889900"),
    hessa: await person("+97455560008", "Hessa", "Al-Naimi", "Hyundai", "Tucson", "990011"),
    jassim: await person("+97455560009", "Jassim", "Al-Khater", "Toyota", "Camry", "101112"),
    rashid: await person("+97455560010", "Rashid", "Al-Emadi", "Nissan", "Patrol", "121314"),
  };

  const techs = {};
  for (const [key, first, last, phone] of [["khalid", "Khalid", "Hassan", "+97455550001"], ["yousef", "Yousef", "Ali", "+97455550003"], ["samir", "Samir", "Nasser", "+97455550004"]]) {
    techs[key] = await Technician.create({ firstName: first, lastName: last, email: `${key}@test.local`, phone, password: pw, applicationStatus: "Approved", isActive: true, currentStatus: "Offline" });
  }

  const { createTechAppWithSocket } = require(path.join(API, "clicks-customer-tech-api/src/createApp"));
  const { server } = await createTechAppWithSocket();
  await new Promise((r) => server.listen(5098, "0.0.0.0", r));
  const { createAdminApp } = require(path.join(API, "clicks-admin-api/src/createApp"));
  const adminApp = createAdminApp();
  const adminServer = require("http").createServer(adminApp);
  await new Promise((r) => adminServer.listen(5099, "0.0.0.0", r));

  const call = async (base, method, p, body, headers) => {
    const r = await fetch(`${base}${p}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    let b = null; try { b = await r.json(); } catch (_) {}
    if (r.status >= 300) console.log("!!", method, p, r.status, JSON.stringify(b).slice(0, 200));
    return { status: r.status, body: b };
  };
  const admin = (m, p, b) => call("http://127.0.0.1:5099", m, p, b, { authorization: `Bearer ${adminToken("Super Admin", SUPER)}` });
  const login = await call("http://127.0.0.1:5099", "POST", "/api/finance/auth/login", { email: "finance@local.test", password: "Sanad@2026" });
  const finance = (m, p, b) => call("http://127.0.0.1:5099", m, p, b, { authorization: `Bearer ${login.body?.accessToken}` });
  const tech = (key) => (m, p, b) => call("http://127.0.0.1:5098", m, p, b, { authorization: `Bearer ${technicianToken(techs[key]._id)}` });

  // A second kind of package (car wash), so a car can hold two kinds.
  await admin("POST", "/api/subscription-plans", { code: "wash-weekly", name_en: "Weekly Wash", name_ar: "غسيل أسبوعي", category: "wash",
    description_en: "Three washes every week.", discountPercent: 10, eligibleServiceTypes: ["Car Wash - Full", "Car Wash - Exterior"],
    intervals: [{ interval: "month", durationMonths: 1, priceQar: 120, included: [{ serviceTypes: ["Car Wash - Full", "Car Wash - Exterior"], quota: 3, bucket: "wash", per: "week" }] }] });
  const plans = await SubscriptionPlan.find({ active: true }).lean();
  const plan = (code) => plans.find((p) => p.code === code) || plans[0];
  console.log("plans:", plans.map((p) => `${p.code}/${p.category}`).join(", "));

  const sell = async (key, car, code, method, extra = {}) => {
    const res = await tech(key)("POST", "/api/technicians/package-sales", { vehicle_id: String(car.v._id), plan_id: String(plan(code)._id), interval: "month", method, ...extra });
    return res.body?.sale;
  };
  const backdate = async (sale, daysAgo) => {
    const at = new Date(Date.now() - daysAgo * 86400000);
    await CustomerSubscription.updateOne({ _id: sale.id }, { $set: { createdAt: at, ...(sale.paid_at ? { paid_at: at } : {}) } }, { timestamps: false });
  };

  // Last month: two cash sales and one on the card machine.
  const old1 = await sell("khalid", cars.jassim, "basic", "cash");
  const old2 = await sell("samir", cars.rashid, "plus", "card", { reference: "000611" });
  await backdate(old1, 33);
  await backdate(old2, 35);

  // This month.
  const s1 = await sell("khalid", cars.ahmed, "basic", "cash");
  await backdate(s1, 3);
  const s2 = await sell("khalid", cars.salem, "plus", "card", { reference: "000777" });
  await backdate(s2, 2);
  const s5 = await sell("yousef", cars.noura, "basic", "fawran");
  await finance("POST", `/api/finance/package-sales/${s5.id}/confirm-fawran`, { reference: "FW 2612 0617" });
  const s6 = await sell("khalid", cars.omar, "basic", "fawran");
  await finance("POST", `/api/finance/package-sales/${s6.id}/reject-fawran`, { note: `Nothing arrived with ${s6.number} by 7 Dec.` });
  const s7 = await sell("samir", cars.layla, "plus", "fawran");
  await tech("samir")("POST", `/api/technicians/package-sales/${s7.id}/cancel`);
  const s8 = await sell("yousef", cars.ahmed, "wash-weekly", "cash");
  // A customer the technician added (no app yet), paid in cash.
  const added = await tech("khalid")("POST", "/api/technicians/package-sales/customers", {
    phone: "+97455560020", name: "Fahad Al-Shammari",
    vehicle: { vehicle_make: String(makes.Toyota.id), vehicle_model: String(makes.Toyota.models["Land Cruiser"]), year: 2023, plate_number: "131415" },
  });
  const fahadCar = { v: { _id: added.body.vehicles[0].id } };
  await sell("khalid", fahadCar, "basic", "cash");
  // Paid twice: the Fawran transfer is confirmed after the car got the same kind in the app.
  const s10 = await sell("yousef", cars.hessa, "basic", "fawran");
  await CustomerSubscription.updateOne({ _id: s10.id }, { $set: { status: "cancelled" } });
  {
    const { activateSubscription } = require(path.join(API, "clicks-shared/services/membershipEntitlement"));
    const b = plan("basic");
    const iv = (b.intervals || []).find((i) => i.interval === "month");
    const sub = await CustomerSubscription.create({ customer_id: cars.hessa.c._id, customer_vehicle_id: cars.hessa.v._id, plan_id: b._id, planCode: b.code, planName: b.name_en, category: b.category, interval: "month", durationMonths: iv.durationMonths, priceQar: iv.priceQar, currency: "QAR", included: iv.included || [], status: "pending_payment", source: "app" });
    await activateSubscription(sub, null);
  }
  await CustomerSubscription.updateOne({ _id: s10.id }, { $set: { status: "pending_payment" } });
  const dup = await finance("POST", `/api/finance/package-sales/${s10.id}/confirm-fawran`, {});
  console.log("paid twice outcome:", dup.body?.outcome);
  // Waiting for finance: the work for the page.
  const w1 = await sell("yousef", cars.mariam, "basic", "fawran");
  await backdate(w1, 1);
  await sell("samir", cars.hamad, "wash-weekly", "fawran");
  // Khalid's open settlement takes his cash sales.
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;
  const set = await finance("POST", "/api/finance/settlements", { technician_id: String(techs.khalid._id), period_from: monthStart, period_to: today });
  console.log("settlement:", set.status, set.body?.settlement?.number);

  const list = await finance("GET", "/api/finance/package-sales");
  console.log("sales this month:", list.body?.sales?.length, "waiting:", list.body?.waiting_fawran?.length, "totals:", JSON.stringify(list.body?.totals));
  console.log("statuses:", list.body?.sales?.map((s) => `${s.number}:${s.method}:${s.status}`).join(" "));

  require("http").createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const json = (o, s = 200) => { res.statusCode = s; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
    try {
      if (u.pathname === "/state") return json((await finance("GET", `/api/finance/package-sales${u.search}`)).body);
      json({ error: "unknown" }, 404);
    } catch (e) { json({ error: e.message }, 500); }
  }).listen(5094, () => console.log("WEB_STACK_READY"));
})().catch((e) => { console.error(e); process.exit(1); });
