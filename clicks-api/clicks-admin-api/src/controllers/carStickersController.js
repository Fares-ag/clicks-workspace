/**
 * QR stickers for covered cars (services/carStickers.js): made and replaced
 * by the account's own staff on the portal, and the request a driver sends
 * after scanning one (routes/help.js, no sign-in).
 */
const mongoose = require("mongoose");
const { CoveredVehicle } = require("../../../clicks-shared/models");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const stickers = require("../../../clicks-shared/services/carStickers");
const dealerCover = require("../../../clicks-shared/services/dealerCover");
const cover = require("../../../clicks-shared/services/insurerCover");
const { getCountry } = require("../../../clicks-shared/services/countryRegistry");
const { getSupportPhone } = require("../../../clicks-shared/services/opsSettings");
const portal = require("./insurerPortalController");

const { handler, refuse } = portal;
const MAX_STICKERS = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

const supportPhone = async () => (await getSupportPhone().catch(() => "")) || "";

/** The cars a sticker can be made for: on the list and not past their cover. */
function printable(req) {
  return {
    insurer_id: req.insurer._id,
    status: "active",
    coverEnd: { $gte: new Date(Date.now() - DAY_MS + 1) },
    ...dealerCover.carScope(req.insurer, req.insurerUser),
  };
}

async function shown(req, vehicles, codes) {
  const { plans } = await dealerCover.namesFor(req.insurer._id, vehicles);
  return vehicles.map((v) => ({
    id: String(v._id),
    url: stickers.stickerUrl(codes.get(String(v._id))),
    plate: dealerCover.hasPlate(v) ? v.plate : "",
    vin_tail: String(v.vinNumber || "").slice(-6),
    car: [v.vehicleMake, v.vehicleModel].filter(Boolean).join(" "),
    plan: v.plan_id && plans.get(String(v.plan_id)) ? plans.get(String(v.plan_id)).name : "",
    coverEnd: v.coverEnd,
  }));
}

/** POST /cars/stickers { ids: [...] } or { without: true } : at most 200 stickers to print. */
const makeStickers = handler(async (req, res) => {
  const filter = printable(req);
  let left = 0;
  if (req.body?.without === true) {
    filter["sticker.code"] = { $in: [null, ""] };
  } else {
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map((i) => str(i, { maxLength: 40 })))];
    if (!ids.length || ids.some((i) => !mongoose.isValidObjectId(i))) throw refuse(400, "NO_CARS", "Choose the cars first");
    if (ids.length > MAX_STICKERS) throw refuse(400, "TOO_MANY", `Print at most ${MAX_STICKERS} stickers at a time`);
    filter._id = { $in: ids };
  }
  const vehicles = await CoveredVehicle.find(filter).sort({ createdAt: 1, _id: 1 }).limit(MAX_STICKERS).lean();
  if (!vehicles.length) {
    throw req.body?.without === true
      ? refuse(409, "NONE_LEFT", "Every car on cover already has a sticker")
      : refuse(409, "OFF_COVER", "A sticker is made only for a car on cover");
  }
  if (req.body?.without === true) left = (await CoveredVehicle.countDocuments(filter)) - vehicles.length;
  const codes = await stickers.codesFor(req.insurer._id, vehicles.map((v) => v._id));
  await recordInsurerActivity(req, {
    action: "cars.stickers",
    details: { cars: vehicles.length },
    summary: vehicles.length === 1 ? `Opened the QR sticker of ${dealerCover.plateOrVin(vehicles[0])}` : `Opened the QR stickers of ${vehicles.length} cars`,
  });
  res.json({
    account: req.insurer.name,
    phone: req.insurer.hotline || (await supportPhone()),
    stickers: await shown(req, vehicles.filter((v) => codes.has(String(v._id))), codes),
    left,
  });
});

/** POST /cars/:id/sticker/replace : the printed one was lost or copied. */
const replaceSticker = handler(async (req, res) => {
  const id = str(req.params.id, { maxLength: 40 });
  if (!mongoose.isValidObjectId(id)) throw refuse(404, "NOT_FOUND", "That car was not found");
  const vehicle = await CoveredVehicle.findOne({ ...printable(req), _id: id }).lean();
  if (!vehicle) throw refuse(404, "NOT_FOUND", "That car was not found, or is off cover");
  const code = await stickers.replaceCode(req.insurer._id, vehicle._id);
  await recordInsurerActivity(req, {
    action: "cars.sticker_replaced",
    target: { kind: "car", id: vehicle._id, name: dealerCover.plateOrVin(vehicle) },
    summary: `Replaced the QR sticker of ${dealerCover.plateOrVin(vehicle)}: the old one no longer works`,
  });
  const [sticker] = await shown(req, [vehicle], new Map([[id, code]]));
  res.json({ sticker });
});

// ---------------------------------------------------------------- the driver (public)

const gone = async () => refuse(404, "NO_STICKER", "This sticker is no longer in use.", { phone: await supportPhone() });

/** GET /api/help/:code */
const viewSticker = handler(async (req, res) => {
  const opened = await stickers.openSticker(req.params.code);
  if (!opened) throw await gone();
  const [busy, desk] = await Promise.all([stickers.hasOpenHelp(opened), supportPhone()]);
  res.json(stickers.publicView(opened, { busy, supportPhone: desk }));
});

/** POST /api/help/:code { problem, details?, phone, lat?, lng?, place? } */
const askForHelp = handler(async (req, res) => {
  const opened = await stickers.openSticker(req.params.code);
  if (!opened) throw await gone();
  const { vehicle, insurer } = opened;
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const problem = Object.prototype.hasOwnProperty.call(stickers.PROBLEMS, b.problem) ? stickers.PROBLEMS[b.problem] : null;
  if (!problem) throw refuse(400, "NO_PROBLEM", "Choose what is wrong");
  const details = str(b.details, { maxLength: 300 }).trim();
  if (b.problem === "other" && details.length < 3) throw refuse(400, "NO_DETAILS", "Say what is wrong");
  const country = await getCountry(insurer.countryCode || "QA");
  const phone = portal.phoneOf(str(b.phone, { maxLength: 30 }), country?.callingCode);
  if (!phone) throw refuse(400, "NO_PHONE", "Enter your phone number, so we can call you");
  const lat = num(b.lat, { min: -90, max: 90 });
  const lng = num(b.lng, { min: -180, max: 180 });
  const hasPin = lat != null && lng != null && !(lat === 0 && lng === 0);
  const place = str(b.place, { maxLength: 300 }).trim();
  if (!hasPin && place.length < 3) throw refuse(400, "NO_PLACE", "Show where the car is on the map, or type the place");

  if (!(await stickers.hold(vehicle._id))) throw refuse(409, "BUSY", "Your request is being sent. Wait a moment.");
  try {
    if (await stickers.hasOpenHelp(opened)) throw refuse(409, "ALREADY_OPEN", "Help has already been asked for this car.");
    if ((await stickers.countToday(vehicle._id)) >= stickers.MAX_PER_DAY) {
      throw refuse(429, "TOO_MANY_TODAY", "This sticker has been used many times today. Call us instead.");
    }
    const found = await cover.checkVehicleId(vehicle._id, { jobType: problem.jobType || undefined, insurerId: insurer._id });
    const digits = (t) => String(t || "").replace(/\D/g, "").slice(-8);
    const isOwner = Boolean(vehicle.holderPhone) && digits(vehicle.holderPhone) === digits(phone);
    const name = dealerCover.plateOrVin(vehicle);
    const notes = [
      `Sent from the QR sticker on the car (${insurer.name}). Anyone can scan it: ring the phone before you send a technician.`,
      isOwner ? "The phone is the owner's own on the list." : `The phone is not the owner's on the list${vehicle.holderName ? ` (${vehicle.holderName})` : ""}.`,
      found.active ? "" : `Not on cover today: ${found.reason_text || "cover has ended"}. The driver was told there is a price.`,
    ];
    const lead = await portal.makeCaseLead({
      insurer,
      found,
      jobType: problem.jobType,
      driverName: (isOwner && vehicle.holderName) || `Driver of ${name}`,
      phone,
      point: hasPin ? { lat, lng } : null,
      place,
      what: [problem.text, details].filter(Boolean).join(": "),
      internalNotes: notes.filter(Boolean).join(" "),
      // A car out of cover is an ordinary customer, not the account's case.
      asCase: found.active,
    });
    const secret = await stickers.remember(opened, lead);
    await recordInsurerActivity(null, {
      insurerId: insurer._id,
      actor: { kind: "system", id: "", name: "QR sticker" },
      action: "case.opened",
      target: { kind: "case", id: lead._id, name: lead.insurer?.caseNumber || "" },
      details: { plate: vehicle.plate, service: problem.text },
      summary: `Help asked from the QR sticker of ${name}`,
    });
    res.status(201).json({ message: "Sent", request: secret });
  } finally {
    await stickers.letGo(vehicle._id);
  }
});

/** GET /api/help/request/:secret : how the request is going, for the phone that sent it. */
const readRequest = handler(async (req, res) => {
  const state = await stickers.requestState(req.params.secret);
  if (!state) throw refuse(404, "ENDED", "This request has ended.");
  res.json(state);
});

module.exports = { makeStickers, replaceSticker, viewSticker, askForHelp, readRequest };
