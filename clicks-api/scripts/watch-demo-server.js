/**
 * A local server for trying the watch apps (Wear OS, Apple Watch) with no
 * production data: the real customer API on a throwaway in-memory database,
 * one signed-in customer with two cars, and a few extra addresses that move
 * the customer's request along, standing in for dispatch and the technician.
 *
 *   node scripts/watch-demo-server.js            (from clicks-api; port 5055)
 *
 * It prints the customer's sign-in token. Then, from another terminal:
 *   curl http://localhost:5055/__demo/step/assigned     en_route | arrived | in_progress | completed | fee_due | reset
 *   curl http://localhost:5055/__demo/cars/1            how many cars the customer has (0, 1 or 2)
 *
 * Never run this against a real database: it refuses unless it started the
 * in-memory one itself.
 */
// The same start-up the integration tests use: test settings, an in-memory
// database, and the one copy of mongoose the server's own code loads.
require("../tests/setupEnv");
const path = require("path");
const { connectTestDb } = require("../tests/helpers/db");
const { customerToken } = require("../tests/helpers/tokens");

const PORT = Number(process.env.PORT || 5055);
const DOHA = { lat: 25.2854, lng: 51.531 };

(async () => {
  await connectTestDb();

  const models = require("../clicks-shared/models");
  const { Customer, CustomerVehicle, VehicleMake, VehicleModel, VehicleType, Technician, Job, SOSRequest } = models;
  await SOSRequest.init();

  const { createTechAppWithSocket } = require(path.join("..", "clicks-customer-tech-api", "src", "createApp"));
  const { app, server } = await createTechAppWithSocket();

  const customer = await Customer.create({
    phone_number: "+97455512087",
    first_name: "Sara",
    last_name: "Al-Kuwari",
    email: "sara@demo.local",
    password: "not-used",
    status: "Active",
  });
  const type = await VehicleType.create({ typeName: "SUV", isActive: true });
  async function car(makeName, modelName, plate) {
    const make = await VehicleMake.create({ makeName, isActive: true });
    const model = await VehicleModel.create({ modelName, makeId: make._id, isActive: true });
    return CustomerVehicle.create({
      customer_id: customer._id,
      vehicle_make: make._id,
      vehicle_type: type._id,
      vehicle_model: model._id,
      year: 2023,
      vehicle_color: "White",
      plate_number: plate,
    });
  }
  const cars = [await car("Toyota", "Land Cruiser", "384721"), await car("Nissan", "Patrol", "519270")];
  const technician = await Technician.create({
    firstName: "Ahmed",
    lastName: "Al-Mansouri",
    email: "ahmed@demo.local",
    phone: "+97466342291",
    password: "not-used",
    applicationStatus: "Approved",
    isActive: true,
    currentStatus: "Online",
  });
  const source = await require("../tests/helpers/seed").seedSource("Demo");

  const token = customerToken(customer._id);

  async function liveJob() {
    return Job.findOne({ customer_id: customer._id, job_status: { $nin: ["completed", "cancelled"] } }).sort({ createdAt: -1 });
  }

  async function step(name) {
    if (name === "reset") {
      await Job.deleteMany({});
      await SOSRequest.deleteMany({});
      return "nothing running";
    }
    let job = await liveJob();
    if (!job) {
      const sos = await SOSRequest.findOne({ customer_id: customer._id, status: { $in: ["pending", "in_call"] } });
      const point = sos?.location?.coordinates || [DOHA.lng, DOHA.lat];
      job = await Job.create({
        customer_id: customer._id,
        clientName: "Sara Al-Kuwari",
        clientMobileNumber: customer.phone_number,
        issue: "Flat tire",
        location: `${point[1]},${point[0]}`,
        locationCoordinates: { type: "Point", coordinates: point },
        dateTime: new Date(),
        jobType: "Flat tire",
        price: 150,
        source: source._id,
        job_status: "pending",
        payment_status: "unpaid",
        ...(sos ? { sos_request_id: sos._id } : {}),
      });
      if (sos) await SOSRequest.updateOne({ _id: sos._id }, { status: "accepted" });
    }
    const point = job.locationCoordinates.coordinates;
    const set = {};
    if (name === "fee_due") {
      Object.assign(set, { job_status: "pending", assignedTechnician: null, "inspection_fee.status": "due", "inspection_fee.amount": 100 });
    } else if (name === "completed") {
      Object.assign(set, { job_status: "completed", payment_status: "paid", completed_at: new Date() });
    } else if (["assigned", "en_route", "arrived", "in_progress", "on_hold"].includes(name)) {
      Object.assign(set, { job_status: name, assignedTechnician: technician._id, "inspection_fee.status": "none" });
      if (name === "en_route") {
        // About 8 km away: 12 minutes at the 40 km/h the app assumes.
        await Technician.updateOne(
          { _id: technician._id },
          { currentLocation: { type: "Point", coordinates: [point[0], point[1] + 0.0712] }, lastLocationAt: new Date() }
        );
      }
    } else {
      return `unknown step "${name}"`;
    }
    await Job.updateOne({ _id: job._id }, set);
    return `request is now ${name}`;
  }

  // Keeps the technician's position fresh, so the minutes stay on screen.
  setInterval(() => Technician.updateOne({ _id: technician._id }, { lastLocationAt: new Date() }).catch(() => {}), 20000);

  app.get("/__demo/step/:name", async (req, res) => {
    try {
      res.json({ ok: true, result: await step(req.params.name) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });
  app.get("/__demo/cars/:count", async (req, res) => {
    const count = Math.max(0, Math.min(2, Number(req.params.count) || 0));
    await CustomerVehicle.deleteMany({ customer_id: customer._id });
    for (const c of cars.slice(0, count)) await CustomerVehicle.create(c.toObject());
    res.json({ ok: true, cars: count });
  });
  app.get("/__demo/token", (req, res) => res.json({ token }));

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`WATCH DEMO SERVER READY on http://localhost:${PORT}`);
    console.log(`TOKEN ${token}`);
  });
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
