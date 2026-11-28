// Local QA stack for the technician app: the real tech API (sockets on) on :5098
// with in-memory Mongo. Nothing here touches production.
//   technician  +97455550001 / Sanad@2026 (approved, online)
// Control server on :5094:
//   /state            every job: status, price, payment, signature, Job ID + activity rows
//   /newjob?price=0&status=assigned[&lat=..&lng=..]   another job for the technician
//   /adminprice?job=<id>&price=N    what the office does: change the price directly
// node tech-stack.js <clicks-api dir>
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

(async () => {
  await connectTestDb();
  const { Job, TechnicianActivityLog, Technician } = require(path.join(API, "clicks-shared/models"));
  const technician = await seed.seedTechnician({
    firstName: "Khalid",
    lastName: "Hassan",
    phone: "+97455550001",
    password: await require(path.join(API, "clicks-admin-api/node_modules/bcryptjs")).hash("password123", 10),
    currentStatus: "Online",
    expertise: ["Flat Tire", "Battery Replacement", "Jump Start"],
  });
  const source = await seed.seedSource("QA");
  let n = 0;
  const makeJob = async ({ price = 0, status = "assigned", lat = LAT, lng = LNG, issue } = {}) => {
    n += 1;
    return Job.create({
      clientName: "Ahmed Mohamed",
      clientMobileNumber: "+97450000001",
      issue: issue || `Battery will not start (QA ${n})`,
      location: `${lat},${lng}`,
      locationCoordinates: { type: "Point", coordinates: [lng, lat] },
      dateTime: new Date(),
      jobType: "Battery Replacement",
      assignedTechnician: technician._id,
      assigned_at: new Date(),
      price,
      source: source._id,
      job_status: status,
      payment_status: "unpaid",
      vehicleMake: "Toyota",
      vehicleModel: "Land Cruiser",
      vehicleYear: 2022,
      licensePlate: "123456",
    });
  };
  await makeJob({ price: 150 });

  const { createTechAppWithSocket } = require(path.join(API, "clicks-customer-tech-api/src/createApp"));
  const { server } = await createTechAppWithSocket();
  await new Promise((r) => server.listen(5098, "0.0.0.0", r));
  console.log("TECH_API_READY http://localhost:5098");

  require("http")
    .createServer(async (req, res) => {
      const u = new URL(req.url, "http://x");
      const json = (o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
      try {
        if (u.pathname === "/state") {
          const jobs = await Job.find({}).sort({ createdAt: 1 }).lean();
          const rows = await TechnicianActivityLog.find({ category: { $in: ["job", "auth"] } }).sort({ at: 1 }).lean();
          const tech = await Technician.findById(technician._id).select("currentStatus currentLocation").lean();
          return json({
            technician: { status: tech.currentStatus, location: tech.currentLocation?.coordinates },
            jobs: jobs.map((j) => ({
              id: String(j._id),
              issue: j.issue,
              status: j.job_status,
              price: j.price,
              payment: `${j.payment_status}${j.payment_method ? "/" + j.payment_method : ""}`,
              signature: j.customerSignedAt ? `yes (${String(j.customerSignatureUrl || "").length} chars)` : "no",
              job_id_typed: j.job_reference || "",
              notes: j.completion_notes || "",
              client: `${j.clientName} ${j.clientMobileNumber}`,
            })),
            activity: rows.map((r) => `${new Date(r.at).toISOString().slice(11, 19)} ${r.event} [${r.outcome}] ${r.status_code || ""} ${r.metadata?.fields ? JSON.stringify(r.metadata.fields) : ""} ${r.metadata?.reason || ""} v=${r.app_version || "-"}`),
          });
        }
        if (u.pathname === "/newjob") {
          const j = await makeJob({
            price: Number(u.searchParams.get("price") || 0),
            status: u.searchParams.get("status") || "assigned",
            lat: Number(u.searchParams.get("lat") || LAT),
            lng: Number(u.searchParams.get("lng") || LNG),
          });
          return json({ id: String(j._id), status: j.job_status, price: j.price });
        }
        if (u.pathname === "/adminprice") {
          await Job.updateOne({ _id: u.searchParams.get("job") }, { $set: { price: Number(u.searchParams.get("price")) } });
          return json({ ok: true });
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
