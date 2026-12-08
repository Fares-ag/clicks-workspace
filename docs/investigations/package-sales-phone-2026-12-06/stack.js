// Phone test of technicians selling packages (6 Dec 2026). The branch's customer/technician
// API on :5098 and admin API on :5099, one in-memory database, SkipCash SANDBOX keys from the
// main folder's .env (refused unless SKIPCASH_ENV=sandbox), texts printed to this console
// (SMS_PROVIDER=console: nothing is sent to any phone). Nothing here touches production.
//   node stack.js <clicks-api dir of the branch>
// Technician (password Sanad@2026): +97455550001 Khalid Hassan.
// Customers: +97455560001 Ahmed Mohamed (Land Cruiser, no package),
//            +97455560002 Fatima Al-Kuwari (Patrol, Basic on it already).
// Control on :5094:
//   /state                         sales, packages, cash balance, settlement lines, texts
//   /texts                         every text the server "sent"
//   /confirm-fawran?id=..          finance confirms a Fawran sale (newest waiting if no id)
//   /reject-fawran?id=..&note=..   finance says it did not arrive
//   /admin?m=GET&p=/api/..         call the admin API as Super Admin
const path = require("path");
const fs = require("fs");
const API = fs.realpathSync.native(path.resolve(process.argv[2]));
require(path.join(API, "tests/setupEnv.js"));
process.env.NODE_ENV = "development";
process.env.CORS_ORIGINS = "";

const envText = fs.readFileSync("C:/Users/TS/Downloads/clicks-workspace/clicks-api/clicks-customer-tech-api/.env", "utf8");
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^(SKIPCASH_[A-Z_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
if (process.env.SKIPCASH_ENV !== "sandbox") throw new Error("refusing: SKIPCASH_ENV is not sandbox");
delete process.env.SKIPCASH_WEBHOOK_URL;
process.env.SMS_PROVIDER = "console";
process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
process.env.TECHNICIAN_PACKAGE_SALES = "true";
process.env.PACKAGE_SALE_FAWRAN_NUMBER = "+974 7000 0000"; // a made-up number for the test
process.env.INTERNAL_API_SECRET = "phone-test-internal";
process.env.CUSTOMER_TECH_API_URL = "http://127.0.0.1:5098";
process.env.TECH_API_URL = "http://127.0.0.1:5098";
const fbKey = "C:/Users/TS/Downloads/clicks-workspace/clicks-technician/assets/clicks-technician-qa-firebase-adminsdk-fbsvc-fb47f37543.json";
if (fs.existsSync(fbKey)) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = fs.readFileSync(fbKey, "utf8");
delete process.env.FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON;

// Every text goes here instead of a phone.
const texts = [];
const smsService = require(path.join(API, "clicks-customer-tech-api/src/services/smsService"));
const realSend = smsService.sendSMS;
smsService.sendSMS = async (to, message) => {
  texts.push({ at: new Date().toISOString(), to, message });
  console.log(`[TEXT to ${to}] ${message}`);
  return { ok: true, provider: "console" };
};
void realSend;

const { connectTestDb } = require(path.join(API, "tests/helpers/db"));
const { adminToken } = require(path.join(API, "tests/helpers/tokens"));
const seed = require(path.join(API, "tests/helpers/seed"));
const bcrypt = require(path.join(API, "clicks-admin-api/node_modules/bcryptjs"));

(async () => {
  await connectTestDb();
  const models = require(path.join(API, "clicks-shared/models"));
  const { Admin, Customer, Technician, CustomerVehicle, VehicleMake, VehicleModel, VehicleType, Job,
    SubscriptionPlan, CustomerSubscription, TechnicianEarnings, TechnicianSettlement, FinanceUser } = models;
  await TechnicianSettlement.createIndexes();
  await CustomerSubscription.createIndexes();
  const pw = await bcrypt.hash("Sanad@2026", 10);
  const SUPER = "507f1f77bcf86cd799439011";
  await Admin.create({ _id: SUPER, firstName: "Clicks", lastName: "Admin", role: "Super Admin", email: "admin@local.test", phone: "+97466600001", password: pw, isActive: true });
  await FinanceUser.create({ name: "Mona Finance", email: "finance@local.test", phone: "+97477700001", password: pw, role: "operator", isActive: true });

  const makes = {};
  for (const [mk, mods] of Object.entries({ Toyota: ["Land Cruiser", "Camry", "Hilux"], Nissan: ["Patrol", "Sunny"], Kia: ["Sportage"], Lexus: ["LX 600"] })) {
    const m = await VehicleMake.create({ makeName: mk, isActive: true });
    makes[mk] = { id: m._id, models: {} };
    for (const n of mods) makes[mk].models[n] = (await VehicleModel.create({ modelName: n, makeId: m._id, isActive: true }))._id;
  }
  const suv = await VehicleType.create({ typeName: "SUV", isActive: true });
  await VehicleType.create({ typeName: "Sedan", isActive: true });

  const { seedMembershipPlans } = require(path.join(API, "clicks-shared/services/membershipPlans"));
  await seedMembershipPlans(SubscriptionPlan);
  const plans = await SubscriptionPlan.find({}).lean();
  console.log("plans:", plans.map((p) => `${p.code}/${p.category || "-"}/${p.isActive === false ? "off" : "on"}`).join(", "));

  const ahmed = await Customer.create({ phone_number: "+97455560001", first_name: "Ahmed", last_name: "Mohamed", email: "ahmed@example.com", password: pw, status: "Active", claimed_at: new Date() });
  await CustomerVehicle.create({ customer_id: ahmed._id, vehicle_make: makes.Toyota.id, vehicle_type: suv._id, vehicle_model: makes.Toyota.models["Land Cruiser"], year: 2022, vehicle_color: "White", plate_number: "123456" });
  const fatima = await Customer.create({ phone_number: "+97455560002", first_name: "Fatima", last_name: "Al-Kuwari", email: "fatima@example.com", password: pw, status: "Active", claimed_at: new Date() });
  const patrol = await CustomerVehicle.create({ customer_id: fatima._id, vehicle_make: makes.Nissan.id, vehicle_type: suv._id, vehicle_model: makes.Nissan.models.Patrol, year: 2021, vehicle_color: "Black", plate_number: "234567" });

  // Fatima's Patrol already has a package (sold in the customer app), so its kind is blocked.
  const basic = plans.find((p) => p.code === "basic") || plans[0];
  {
    const { activateSubscription } = require(path.join(API, "clicks-shared/services/membershipEntitlement"));
    const interval = (basic.intervals || []).find((i) => i.interval === "month") || (basic.intervals || [])[0] || {};
    const sub = await CustomerSubscription.create({
      customer_id: fatima._id, customer_vehicle_id: patrol._id, plan_id: basic._id, planCode: basic.code,
      planName: basic.name_en || basic.name || basic.code, planNameAr: basic.name_ar || "",
      category: basic.category, interval: interval.interval || "month", durationMonths: interval.durationMonths || 1,
      priceQar: interval.priceQar ?? 149, currency: "QAR", included: interval.included || [], status: "pending_payment", source: "app",
    }).catch((e) => { console.log("could not seed Fatima's package:", e.message); return null; });
    if (sub) await activateSubscription(sub, null).catch((e) => console.log("activate failed:", e.message));
  }

  const tech = await Technician.create({ firstName: "Khalid", lastName: "Hassan", email: "khalid@test.local", phone: "+97455550001", password: pw, applicationStatus: "Approved", isActive: true, currentStatus: "Offline" });
  await TechnicianEarnings.updateOne({ technician_id: tech._id }, { $set: { cash_balance: 350 } }, { upsert: true });

  // Jobs for the Earnings card: three audited (one with a refund), two waiting for audit.
  const source = await seed.seedSource("Customer App");
  const job = async (fields, price = 200) => {
    const j = await seed.seedCompletedJob({ technician: tech, source, price });
    await Job.updateOne({ _id: j._id }, { $set: { payment_status: "paid", ...fields } });
  };
  await job({ finance_status: "audited", finance_revenue: 250, finance_cost_total: 90, finance_net_profit: 160 }, 250);
  await job({ finance_status: "audited", finance_revenue: 400, finance_cost_total: 150, finance_net_profit: 250, refunded_amount: 40 }, 400);
  await job({ finance_status: "audited", finance_revenue: 180, finance_cost_total: 60, finance_net_profit: 120 }, 180);
  await job({}, 300);
  await job({}, 220);
  console.log("expected Total Earnings: 160 + (250 - 40) + 120 = 490; 2 waiting for audit");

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

  // A second kind of package, so the category chips show.
  {
    const r = await fetch("http://127.0.0.1:5099/api/subscription-plans", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${adminToken("Super Admin", SUPER)}` },
      body: JSON.stringify({ code: "wash-weekly", name_en: "Weekly Wash", name_ar: "غسيل أسبوعي", category: "wash",
        description_en: "Three washes every week.", discountPercent: 10, eligibleServiceTypes: ["Car Wash - Full", "Car Wash - Exterior"],
        intervals: [{ interval: "month", durationMonths: 1, priceQar: 120, included: [{ serviceTypes: ["Car Wash - Full", "Car Wash - Exterior"], quota: 3, bucket: "wash", per: "week" }] }] }),
    });
    console.log("wash plan:", r.status, r.status >= 300 ? (await r.text()).slice(0, 200) : "");
  }

  const call = async (method, p, body, headers) => {
    const r = await fetch(`http://127.0.0.1:5099${p}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    let b = null; try { b = await r.json(); } catch (_) {}
    return { status: r.status, body: b };
  };
  const admin = (m, p, b) => call(m, p, b, { authorization: `Bearer ${adminToken("Super Admin", SUPER)}` });
  const finance = async (m, p, b) => {
    const login = await call("POST", "/api/finance/auth/login", { email: "finance@local.test", password: "Sanad@2026" });
    return call(m, p, b, { authorization: `Bearer ${login.body?.accessToken}` });
  };

  const newestWaitingFawran = async () => {
    const s = await CustomerSubscription.findOne({ source: "technician", "sale.method": "fawran", "sale.status": "waiting_finance" }).sort({ createdAt: -1 }).lean();
    return s ? String(s._id) : "";
  };

  require("http").createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const q = (k, d) => u.searchParams.get(k) ?? d;
    const json = (o, s = 200) => { res.statusCode = s; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
    try {
      if (u.pathname === "/state") {
        const subs = await CustomerSubscription.find({}).sort({ createdAt: -1 }).limit(12).lean();
        const earn = await TechnicianEarnings.findOne({ technician_id: tech._id }).lean();
        const sets = await TechnicianSettlement.find({}).lean();
        const t = await Technician.findById(tech._id).select("currentStatus fcm_token").lean();
        const customers = await Customer.find({}).select("phone_number first_name last_name account_origin claimed_at created_by_technician").lean();
        return json({
          technician: { status: t.currentStatus, push: t.fcm_token ? "yes" : "no", cash_balance: earn?.cash_balance },
          packages: subs.map((s) => ({ id: String(s._id), plan: s.planCode, status: s.status, source: s.source,
            sale: s.sale ? { number: s.sale.number, method: s.sale.method, status: s.sale.status, reference: s.sale.reference, sms_count: s.sale.sms_count, in_settlement: s.sale.settlement_id ? "yes" : "no" } : undefined,
            starts: s.startDate, ends: s.endDate })),
          settlements: sets.map((s) => ({ status: s.status, entries: (s.entries || []).map((e) => ({ type: e.type, amount: e.amount, sale: e.package_sale_id ? String(e.package_sale_id) : undefined })) })),
          customers: customers.map((c) => ({ phone: c.phone_number, name: `${c.first_name} ${c.last_name}`, origin: c.account_origin, claimed: !!c.claimed_at, by_tech: c.created_by_technician ? "yes" : "no" })),
          texts: texts.slice(-6),
        });
      }
      if (u.pathname === "/texts") return json(texts);
      if (u.pathname === "/confirm-fawran") {
        const id = q("id") || (await newestWaitingFawran());
        if (!id) return json({ error: "no Fawran sale waiting" }, 404);
        return json(await finance("POST", `/api/finance/package-sales/${id}/confirm-fawran`, { note: "Arrived in the Fawran account.", reference: "FW-PHONE-TEST" }));
      }
      if (u.pathname === "/reject-fawran") {
        const id = q("id") || (await newestWaitingFawran());
        if (!id) return json({ error: "no Fawran sale waiting" }, 404);
        return json(await finance("POST", `/api/finance/package-sales/${id}/reject-fawran`, { note: q("note", "Nothing arrived in the account.") }));
      }
      if (u.pathname === "/finance") return json(await finance(q("m", "GET"), q("p"), q("b") ? JSON.parse(q("b")) : undefined));
      if (u.pathname === "/admin") return json(await admin(q("m", "GET"), q("p"), q("b") ? JSON.parse(q("b")) : undefined));
      json({ error: "no" }, 404);
    } catch (e) { json({ error: e.message, stack: String(e.stack).split("\n").slice(0, 3) }, 500); }
  }).listen(5094, () => console.log("CONTROL_READY http://127.0.0.1:5094"));
})().catch((e) => { console.error("stack failed:", e); process.exit(1); });
