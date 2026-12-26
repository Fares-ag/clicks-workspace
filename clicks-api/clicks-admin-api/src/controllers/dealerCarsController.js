/**
 * Hire cars and returns, on the dealership side of the portal
 * (services/dealerCars.js). After-sales and Head office only; an After-sales
 * login with a service centre sees and changes only that centre's cars.
 */
const mongoose = require("mongoose");
const { HireCar, DealerCarMove, DealerBranch, Insurer, Job, Lead } = require("../../../clicks-shared/models");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const { can } = require("../../../clicks-shared/services/insurerRights");
const cars = require("../../../clicks-shared/services/dealerCars");
const portal = require("./insurerPortalController");
const { dealerOnly, incomingScope } = require("./dealerPortalController");
const { startOfBusinessDay } = require("../../../clicks-shared/utils/businessClock");
const { currentTimezone } = require("../../../clicks-shared/utils/countryContext");

const { handler, refuse } = portal;
const TOW = "insurer.towDestination";
const CASE_FIELDS =
  "clientName clientMobileNumber vehicleMake vehicleModel vehicleYear licensePlate job_status createdAt insurer";
const carText = (j) => [j.vehicleMake, j.vehicleModel, j.vehicleYear].filter(Boolean).join(" ");
const idOf = (value) => {
  const id = str(value, { maxLength: 40 });
  if (!mongoose.isValidObjectId(id)) throw refuse(404, "NOT_FOUND", "That was not found");
  return id;
};
const text = (value, maxLength) => str(value, { maxLength }).trim();

/** The scope of an After-sales login, on a record that carries its own branch. */
function branchScope(req) {
  const scope = incomingScope(req);
  return scope[`${TOW}.branch_id`] ? { branch_id: scope[`${TOW}.branch_id`] } : {};
}

function caseRow(job) {
  const tow = job.insurer?.towDestination || {};
  return {
    id: String(job._id),
    caseNumber: job.insurer?.caseNumber || "",
    plate: job.insurer?.plate || job.licensePlate || "",
    car: carText(job),
    owner: { name: job.clientName || "", phone: job.clientMobileNumber || "" },
    centre: tow.name || "",
    received_at: tow.received_at || null,
    ready_at: tow.ready_at || null,
    returned_at: tow.returned_at || null,
  };
}

function hireRow(h, job, move, now) {
  const owner = job ? caseRow(job) : null;
  const days = h.out?.at ? Math.max(0, Math.floor(((h.back?.at ? new Date(h.back.at) : now) - new Date(h.out.at)) / cars.DAY_MS)) : null;
  return {
    id: String(h._id),
    case_id: String(h.case_job_id),
    caseNumber: h.caseNumber,
    supplier: h.supplier,
    supplier_text: h.supplier === "own" ? "Your courtesy cars" : h.supplierName || "Rental company",
    plate: h.plate,
    car: h.car,
    driver: { name: h.driverName, phone: h.driverPhone },
    deliver_to: h.deliverTo,
    planned_at: h.planned_at,
    delivered_by: h.deliveredBy,
    driver_state: move ? cars.STATE_TEXT[move.state] : "",
    status: h.status,
    status_text: { booked: "Booked", out: "With the owner", back: "Back", cancelled: "Cancelled" }[h.status],
    out: h.out?.at ? h.out : null,
    back: h.back?.at ? h.back : null,
    days,
    own_car: owner,
    // The owner has their car again, and the hire car is still out.
    overdue: Boolean(h.status === "out" && owner?.returned_at),
  };
}

function moveRow(m) {
  return {
    id: String(m._id),
    kind: m.kind,
    case_id: String(m.case_job_id),
    caseNumber: m.caseNumber,
    plate: m.plate,
    car: m.car,
    to: m.to,
    contact: { name: m.contactName, phone: m.contactPhone },
    planned_at: m.planned_at,
    collect_hire: m.collectHire,
    state: m.state,
    state_text: cars.STATE_TEXT[m.state],
    delivered_at: m.delivered_at,
    // Until a driver is given the job, the dealership can call it off itself.
    can_cancel: m.state === "booked" && !m.job_id,
  };
}

/** GET /hire-cars : everything the page shows. */
const overview = handler(async (req, res) => {
  dealerOnly(req);
  await cars.ensureIndexes();
  const now = new Date();
  await cars.syncMoves(req.insurer, now);
  const mine = { insurer_id: req.insurer._id, ...branchScope(req) };
  const recent = new Date(now.getTime() - 30 * cars.DAY_MS);
  const [inWorkshop, hires, returns] = await Promise.all([
    Job.find({
      "insurer.insurer_id": req.insurer._id,
      [`${TOW}.branch_id`]: { $ne: null },
      [`${TOW}.received_at`]: { $ne: null },
      [`${TOW}.returned_at`]: null,
      job_status: { $ne: "cancelled" },
      ...incomingScope(req),
    })
      .select(CASE_FIELDS)
      .sort({ [`${TOW}.received_at`]: 1 })
      .limit(500)
      .lean(),
    HireCar.find({ ...mine, $or: [{ open: true }, { status: "back", "back.at": { $gte: recent } }] })
      .sort({ open: -1, createdAt: -1 })
      .limit(300)
      .lean(),
    DealerCarMove.find({ ...mine, kind: "return", $or: [{ state: { $in: cars.OPEN_STATES } }, { updatedAt: { $gte: recent } }] })
      .sort({ planned_at: -1 })
      .limit(300)
      .lean(),
  ]);
  const [hireCases, hireMoves] = await Promise.all([
    Job.find({ _id: { $in: hires.map((h) => h.case_job_id) } }).select(CASE_FIELDS).lean(),
    DealerCarMove.find({ insurer_id: req.insurer._id, kind: "hire_out", hire_id: { $in: hires.map((h) => h._id) } })
      .sort({ createdAt: 1 })
      .lean(),
  ]);
  const caseById = new Map(hireCases.map((j) => [String(j._id), j]));
  const moveByHire = new Map(hireMoves.map((m) => [String(m.hire_id), m]));

  const after = cars.hireAfterHours(req.insurer);
  const dueBefore = now.getTime() - after * cars.HOUR_MS;
  const due = inWorkshop.filter((j) => {
    const tow = j.insurer.towDestination;
    return !tow.ready_at && !tow.hire_id && !tow.hireSkipped?.at && new Date(tow.received_at).getTime() <= dueBefore;
  });
  const hireRows = hires.map((h) => hireRow(h, caseById.get(String(h.case_job_id)), moveByHire.get(String(h._id)), now));
  const out = hireRows.filter((h) => h.status === "out");
  const today = startOfBusinessDay(currentTimezone("Asia/Qatar"), now).getTime();
  const open = returns.filter((m) => cars.OPEN_STATES.includes(m.state));
  const rate = Number(req.insurer.feePerCarMove) || 0;
  res.json({
    now,
    settings: { hire_after_hours: after, can_change: can(req.insurerUser.role, "branches.manage") },
    // A price is a commercial term: only those who may read the statement see it.
    move_rate: can(req.insurerUser.role, "statement.view") && rate ? rate : null,
    summary: {
      hire_out: out.length,
      longest_days: out.length ? Math.max(...out.map((h) => h.days || 0)) : null,
      due: due.length,
      returns_open: open.length,
      returns_next_7_days: open.filter((m) => {
        const at = new Date(m.planned_at).getTime();
        return at >= today && at < today + 7 * cars.DAY_MS;
      }).length,
    },
    due: due.map((j) => ({
      ...caseRow(j),
      due_since: new Date(new Date(j.insurer.towDestination.received_at).getTime() + after * cars.HOUR_MS),
    })),
    hires: hireRows,
    returns: returns.map(moveRow),
    // Cars in the workshop: a hire car or a return can be booked for these.
    in_workshop: inWorkshop.map((j) => ({
      ...caseRow(j),
      has_hire: Boolean(j.insurer.towDestination.hire_id),
      has_return: Boolean(j.insurer.towDestination.return_id),
    })),
  });
});

/** PUT /hire-cars/settings { hire_after_hours } : Head office. */
const saveSettings = handler(async (req, res) => {
  dealerOnly(req);
  const hours = num(req.body?.hire_after_hours, { min: 1, max: 720, integer: true });
  if (hours == null) throw refuse(400, "BAD_NUMBER", "Type a number of hours, from 1 to 720");
  await Insurer.updateOne({ _id: req.insurer._id }, { $set: { hireCarAfterHours: hours } });
  await recordInsurerActivity(req, { action: "account.hire_after", details: { hours }, summary: `A hire car is due after ${hours} hours in the workshop` });
  res.json({ settings: { hire_after_hours: hours, can_change: true } });
});

/** One of this login's cars that is in the workshop. */
async function workshopCase(req, id) {
  const job = await Job.findOne({
    _id: idOf(id),
    "insurer.insurer_id": req.insurer._id,
    [`${TOW}.branch_id`]: { $ne: null },
    ...incomingScope(req),
  })
    .select(`${CASE_FIELDS} vinNumber`)
    .lean();
  if (!job) throw refuse(404, "NOT_FOUND", "That car was not found");
  const tow = job.insurer.towDestination;
  if (job.job_status === "cancelled") throw refuse(409, "CANCELLED", "This tow was cancelled");
  if (!tow.received_at) throw refuse(409, "NOT_RECEIVED", "Mark the car received first");
  if (tow.returned_at) throw refuse(409, "RETURNED", "This car has already been returned to its owner");
  return job;
}

function plannedAt(value) {
  if (!value) throw refuse(400, "NO_TIME", "Say when");
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw refuse(400, "NO_TIME", "Say when");
  const wait = at.getTime() - Date.now();
  if (wait < -cars.HOUR_MS) throw refuse(400, "PAST", "That time has passed");
  if (wait > 60 * cars.DAY_MS) throw refuse(400, "TOO_FAR", "Choose a time in the next 60 days");
  return at;
}

function contactOf(req, job, b) {
  const name = text(b.contact_name, 120) || job.clientName;
  const phone = portal.phoneOf(b.contact_phone || job.clientMobileNumber, req.country?.callingCode);
  if (!phone) throw refuse(400, "NO_PHONE", "Enter the owner's phone number, so the driver can call");
  return { name, phone };
}

/** Send a car move to dispatch: its record, then its lead, then the office's alert. */
async function sendMove(req, job, fields) {
  const insurer = req.insurer;
  const branch = await DealerBranch.findOne({ _id: job.insurer.towDestination.branch_id, insurer_id: insurer._id }).lean();
  const centre = [branch?.name || job.insurer.towDestination.name, branch?.address].filter(Boolean).join(", ");
  const atCentre = !fields.from;
  const from = fields.from || centre;
  const pin = branch?.location?.lat != null ? `${branch.location.lat}, ${branch.location.lng}` : "";
  const move = await DealerCarMove.create({
    countryCode: insurer.countryCode || "QA",
    insurer_id: insurer._id,
    case_job_id: job._id,
    caseNumber: job.insurer.caseNumber || "",
    branch_id: job.insurer.towDestination.branch_id,
    created_by_name: req.insurerUser.name,
    ...fields,
    from: from.slice(0, 400),
  });
  try {
    const source = await portal.sourceOf(insurer);
    const lead = await Lead.create({
      countryCode: insurer.countryCode || "QA",
      clientName: move.contactName,
      clientMobileNumber: move.contactPhone,
      inquiry: `${fields.kind === "return" ? "Take a repaired car back to its owner" : "Take a hire car to the owner"}, booked by ${insurer.name}`,
      internalNotes: `Car move for ${insurer.name} (${move.caseNumber}). Not a breakdown: no cover is used and the owner pays nothing.`,
      serviceType: "Towing",
      timing: "scheduled",
      preferredDateTime: move.planned_at,
      location: (atCentre && pin) || from,
      location_label: from.slice(0, 500),
      customer_note: cars.driverNote(move, insurer.name),
      ...(fields.kind === "return"
        ? { vehicleMake: job.vehicleMake || "", vehicleModel: job.vehicleModel || "", vehicleYear: job.vehicleYear || null, vinNumber: job.vinNumber || "" }
        : { vehicleModel: move.car }),
      licensePlate: move.plate,
      source: source._id,
      subSource: insurer.name,
      status: "new",
      proposedPrice: 0,
      dealerMove: { insurer_id: insurer._id, insurerName: insurer.name, move_id: move._id, kind: move.kind, caseNumber: move.caseNumber },
    });
    move.lead_id = lead._id;
    await move.save();
    const officeAlerted = await portal.alertDispatch(insurer, lead);
    return { move: move.toObject(), officeAlerted };
  } catch (err) {
    // Without its lead nobody at Sanad would ever see it.
    await DealerCarMove.deleteOne({ _id: move._id, lead_id: null });
    throw err;
  }
}

/**
 * POST /returns { case_id, to, at, contact_name?, contact_phone?, collect_hire?, note? }
 * A Sanad driver takes the repaired car to its owner.
 */
const bookReturn = handler(async (req, res) => {
  dealerOnly(req);
  await cars.ensureIndexes();
  await cars.syncMoves(req.insurer);
  const b = req.body || {};
  const job = await workshopCase(req, b.case_id);
  if (job.insurer.towDestination.return_id) throw refuse(409, "ALREADY", "A return is already booked for this car");
  const to = text(b.to, 400);
  if (to.length < 3) throw refuse(400, "NO_PLACE", "Say where the car goes");
  const planned_at = plannedAt(b.at);
  const contact = contactOf(req, job, b);
  const hire = job.insurer.towDestination.hire_id
    ? await HireCar.findOne({ _id: job.insurer.towDestination.hire_id, open: true }).select("_id").lean()
    : null;

  // Only one booking lands when two people press at once.
  const holdId = new mongoose.Types.ObjectId();
  const held = await Job.updateOne(
    { _id: job._id, [`${TOW}.return_id`]: null, [`${TOW}.returned_at`]: null },
    { $set: { [`${TOW}.return_id`]: holdId } }
  );
  if (held.modifiedCount !== 1) throw refuse(409, "ALREADY", "A return is already booked for this car");
  let sent;
  try {
    sent = await sendMove(req, job, {
      _id: holdId,
      kind: "return",
      plate: job.insurer.plate || job.licensePlate || "",
      car: carText(job),
      to,
      contactName: contact.name,
      contactPhone: contact.phone,
      planned_at,
      collectHire: Boolean(b.collect_hire === true && hire),
      note: text(b.note, 200),
    });
  } catch (err) {
    await Job.updateOne({ _id: job._id, [`${TOW}.return_id`]: holdId }, { $set: { [`${TOW}.return_id`]: null } });
    throw err;
  }
  await recordInsurerActivity(req, {
    action: "incoming.return_booked",
    target: { kind: "case", id: job._id, name: job.insurer.caseNumber || "" },
    summary: `Booked a Sanad driver to return the car of ${job.insurer.caseNumber || "a case"}`,
  });
  res.status(201).json({ message: "Sent to Sanad. A driver will be given to it.", return: moveRow(sent.move), office_alerted: sent.officeAlerted });
});

/** Take a booked move back from dispatch, while no driver has it. */
async function withdraw(move, reason) {
  const now = new Date();
  const lead = await Lead.findOneAndUpdate(
    {
      _id: move.lead_id,
      status: { $in: ["new", "contacted", "qualified"] },
      job_id: null,
      $or: [{ converting_at: null }, { converting_at: { $lt: new Date(now.getTime() - 5 * 60 * 1000) } }],
    },
    { $set: { status: "lost", lost_reason: reason, lost_at: now } }
  );
  if (!lead) throw refuse(409, "WITH_DRIVER", "Sanad has already given this to a driver. Call the desk to change it.");
  await DealerCarMove.updateOne({ _id: move._id }, { $set: { state: "cancelled", cancelled_at: now, cancelledBy: "dealer" } });
}

/** POST /returns/:id/cancel */
const cancelReturn = handler(async (req, res) => {
  dealerOnly(req);
  await cars.syncMoves(req.insurer);
  const move = await DealerCarMove.findOne({ _id: idOf(req.params.id), insurer_id: req.insurer._id, kind: "return", ...branchScope(req) }).lean();
  if (!move) throw refuse(404, "NOT_FOUND", "That return was not found");
  if (!cars.OPEN_STATES.includes(move.state)) throw refuse(409, "ENDED", "This return has already ended");
  await withdraw(move, `Cancelled by ${req.insurer.name}`);
  await Job.updateOne({ _id: move.case_job_id, [`${TOW}.return_id`]: move._id }, { $set: { [`${TOW}.return_id`]: null } });
  await recordInsurerActivity(req, {
    action: "incoming.return_cancelled",
    target: { kind: "case", id: move.case_job_id, name: move.caseNumber },
    summary: `Cancelled the return of the car of ${move.caseNumber}`,
  });
  res.json({ message: "Cancelled" });
});

/**
 * POST /hire-cars { case_id, supplier: own|rental, supplier_name?, plate, car?, deliver_to?, at,
 *   by: own|sanad, pick_up?, contact_name?, contact_phone?, note? }
 */
const bookHire = handler(async (req, res) => {
  dealerOnly(req);
  await cars.ensureIndexes();
  const b = req.body || {};
  const job = await workshopCase(req, b.case_id);
  if (job.insurer.towDestination.hire_id) throw refuse(409, "ALREADY", "This owner already has a hire car");
  const supplier = b.supplier === "rental" ? "rental" : "own";
  const supplierName = supplier === "rental" ? text(b.supplier_name, 120) : "";
  if (supplier === "rental" && !supplierName) throw refuse(400, "MISSING", "Type the rental company's name");
  const plate = text(b.plate, 40);
  const plateKey = cars.plateKeyOf(plate);
  if (!plateKey) throw refuse(400, "MISSING", "Type the hire car's plate");
  const bySanad = b.by === "sanad";
  const deliverTo = text(b.deliver_to, 400);
  if (bySanad && deliverTo.length < 3) throw refuse(400, "NO_PLACE", "Say where the hire car goes");
  const planned_at = plannedAt(b.at);
  const contact = contactOf(req, job, b);

  const _id = new mongoose.Types.ObjectId();
  const held = await Job.updateOne(
    { _id: job._id, [`${TOW}.hire_id`]: null, [`${TOW}.returned_at`]: null },
    { $set: { [`${TOW}.hire_id`]: _id } }
  );
  if (held.modifiedCount !== 1) throw refuse(409, "ALREADY", "This owner already has a hire car");
  const letGo = () => Job.updateOne({ _id: job._id, [`${TOW}.hire_id`]: _id }, { $set: { [`${TOW}.hire_id`]: null } });
  let hire;
  try {
    hire = await HireCar.create({
      _id,
      countryCode: req.insurer.countryCode || "QA",
      insurer_id: req.insurer._id,
      case_job_id: job._id,
      caseNumber: job.insurer.caseNumber || "",
      branch_id: job.insurer.towDestination.branch_id,
      supplier,
      supplierName,
      plate,
      plateKey,
      car: text(b.car, 120),
      driverName: contact.name,
      driverPhone: contact.phone,
      deliverTo,
      planned_at,
      deliveredBy: bySanad ? "sanad" : "own",
      created_by_name: req.insurerUser.name,
    });
  } catch (err) {
    await letGo();
    if (err?.code === 11000) throw refuse(409, "PLATE_OUT", "This hire car is already booked or out with another owner");
    throw err;
  }
  let sent = null;
  if (bySanad) {
    try {
      sent = await sendMove(req, job, {
        kind: "hire_out",
        hire_id: hire._id,
        plate,
        car: hire.car || "Hire car",
        from: supplier === "rental" ? text(b.pick_up, 400) : "",
        to: deliverTo,
        contactName: contact.name,
        contactPhone: contact.phone,
        planned_at,
        note: text(b.note, 200),
      });
    } catch (err) {
      await HireCar.deleteOne({ _id: hire._id });
      await letGo();
      throw err;
    }
  }
  await recordInsurerActivity(req, {
    action: "incoming.hire_booked",
    target: { kind: "case", id: job._id, name: job.insurer.caseNumber || "" },
    summary: `Booked hire car ${plate} for ${job.insurer.caseNumber || "a case"}`,
  });
  res.status(201).json({ message: "Saved", hire: hireRow(hire.toObject(), job, sent?.move, new Date()) });
});

async function ownHire(req) {
  await cars.syncMoves(req.insurer);
  const hire = await HireCar.findOne({ _id: idOf(req.params.id), insurer_id: req.insurer._id, ...branchScope(req) }).lean();
  if (!hire) throw refuse(404, "NOT_FOUND", "That hire car was not found");
  return hire;
}

function readingOf(req, before) {
  const b = req.body || {};
  let km = null;
  if (b.km !== undefined && b.km !== null && b.km !== "") {
    km = num(b.km, { min: 0, max: 2000000, integer: true });
    if (km == null) throw refuse(400, "BAD_NUMBER", "The kilometres are a whole number");
    if (before?.km != null && km < before.km) throw refuse(400, "BAD_NUMBER", `It left with ${before.km} km, so it cannot come back with fewer`);
  }
  return { at: new Date(), km, fuel: text(b.fuel, 20), note: text(b.note, 500), by_name: str(req.insurerUser.name, { maxLength: 120 }) };
}

/** POST /hire-cars/:id/out and /back { km?, fuel?, note? } ; /:id/cancel */
const stepHire = handler(async (req, res) => {
  dealerOnly(req);
  const step = str(req.params.step, { maxLength: 10 });
  const hire = await ownHire(req);
  const set = {};
  let needs;
  if (step === "out") {
    needs = "booked";
    if (hire.status === "booked" && hire.deliveredBy === "sanad") throw refuse(409, "SANAD_DRIVES", "A Sanad driver is taking it: it is marked by itself when they deliver it");
    Object.assign(set, { status: "out", out: readingOf(req) });
  } else if (step === "back") {
    needs = "out";
    Object.assign(set, { status: "back", open: false, back: readingOf(req, hire.out) });
  } else if (step === "cancel") {
    needs = "booked";
    if (hire.status === "booked" && hire.deliveredBy === "sanad") {
      const move = await DealerCarMove.findOne({ hire_id: hire._id, kind: "hire_out", state: { $in: cars.OPEN_STATES } }).lean();
      if (move) await withdraw(move, `Cancelled by ${req.insurer.name}`);
    }
    Object.assign(set, { status: "cancelled", open: false, cancelled_at: new Date() });
  } else throw refuse(404, "NOT_FOUND", "No such step");
  const done = await HireCar.findOneAndUpdate({ _id: hire._id, status: needs }, { $set: set }, { new: true, lean: true });
  if (!done) throw refuse(409, "ALREADY", needs === "out" ? "This hire car is not out" : "This hire car is no longer waiting");
  if (step !== "out") {
    // Back or called off: the owner can be given another one.
    await Job.updateOne({ _id: hire.case_job_id, [`${TOW}.hire_id`]: hire._id }, { $set: { [`${TOW}.hire_id`]: null, ...(step === "back" ? { [`${TOW}.hireSkipped`]: { at: new Date(), by_name: "" } } : {}) } });
  }
  await recordInsurerActivity(req, {
    action: `incoming.hire_${step}`,
    target: { kind: "case", id: hire.case_job_id, name: hire.caseNumber },
    summary: `${{ out: "Hire car given to the owner", back: "Hire car came back", cancel: "Hire car called off" }[step]}: ${hire.plate}`,
  });
  const job = await Job.findById(hire.case_job_id).select(CASE_FIELDS).lean();
  res.json({ hire: hireRow(done, job, null, new Date()) });
});

/** POST /hire-cars/not-needed { case_id, undo? } : the owner does not want a hire car. */
const notNeeded = handler(async (req, res) => {
  dealerOnly(req);
  const job = await workshopCase(req, req.body?.case_id);
  const undo = req.body?.undo === true;
  await Job.updateOne(
    { _id: job._id },
    undo ? { $unset: { [`${TOW}.hireSkipped`]: 1 } } : { $set: { [`${TOW}.hireSkipped`]: { at: new Date(), by_name: str(req.insurerUser.name, { maxLength: 120 }) } } }
  );
  await recordInsurerActivity(req, {
    action: "incoming.hire_not_needed",
    target: { kind: "case", id: job._id, name: job.insurer.caseNumber || "" },
    summary: `${undo ? "A hire car may be needed again" : "No hire car needed"}: ${job.insurer.caseNumber || ""}`.trim(),
  });
  res.json({ message: "Saved" });
});

module.exports = { overview, saveSettings, bookReturn, cancelReturn, bookHire, stepHire, notNeeded };
