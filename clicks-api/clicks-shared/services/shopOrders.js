/**
 * Sanad Parts: an order's money and its life (19 Dec 2026).
 *
 * Pricing is fixed when the order is placed: the product's price, our share
 * (the seller's own figure, else the category's), the fitting fee per
 * category and the delivery fee, all copied onto the order so a later change
 * of the settings never changes an order already placed.
 *
 * Money is cash at first (owner, 19 Dec 2026):
 *   delivery   the seller's courier collects the whole amount and keeps it;
 *              the seller owes Sanad the commission (its statement);
 *   fitting    the technician collects the whole amount and settles it through
 *              the finance cash box; Sanad owes the seller the parts minus
 *              the commission (the weekly payout).
 *
 * "Needs attention" (the canvas's Exceptions screen): late seller, wrong
 * part, customer claim, cancelled after pickup. The admin's actions on those
 * are here too, so the admin API and later the seller centre share them.
 */
const crypto = require("crypto");
const ShopOrder = require("../models/ShopOrder");
const ShopProduct = require("../models/ShopProduct");
const ShopSeller = require("../models/ShopSeller");
const { nextSequence } = require("./sequence");
const settingsService = require("./shopSettings");
const { currentCountryCode } = require("../utils/countryContext");
const { DEFAULT_COUNTRY_CODE } = require("./countryRegistry");

const { round2 } = settingsService;
const MINUTE = 60 * 1000;

class Refusal extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
const refuse = (status, code, message, extra) => new Refusal(status, code, message, extra);

const PICKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function pickupCode() {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => PICKUP_ALPHABET[b % PICKUP_ALPHABET.length]).join("");
}

async function nextOrderNumber() {
  const seq = await nextSequence("shop_order");
  return `SH-${String(1000 + seq)}`;
}

/** The steps an order may take from each status, whoever takes them. */
const NEXT = {
  new: ["preparing", "ready", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["collected", "out_for_delivery", "cancelled"],
  collected: ["fitted", "cancelled"],
  out_for_delivery: ["delivered", "cancelled"],
  delivered: ["completed"],
  fitted: ["completed"],
  completed: [],
  cancelled: [],
};

const OPEN_STATUSES = ["new", "preparing", "ready", "collected", "out_for_delivery"];
/** The part has left the seller: a cancellation now costs the customer the fee. */
const AFTER_PICKUP = ["collected", "out_for_delivery", "delivered", "fitted"];

function canMove(from, to) {
  return (NEXT[from] || []).includes(to);
}

/**
 * Prices an order from its products and the settings. Items name a product
 * and a quantity; everything else is looked up here.
 */
async function priceItems({ items, mode, settings, seller }) {
  const ids = items.map((i) => i.product_id);
  const products = await ShopProduct.find({ _id: { $in: ids }, status: "live" });
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const lines = [];
  for (const item of items) {
    const product = byId.get(String(item.product_id));
    if (!product) throw refuse(400, "PRODUCT_UNAVAILABLE", "One of the parts is no longer on the shop");
    if (String(product.seller_id) !== String(seller._id)) {
      throw refuse(400, "MIXED_SELLERS", "An order holds the parts of one seller");
    }
    const qty = Math.max(1, Math.floor(Number(item.qty) || 1));
    if (product.stock != null && product.stock < qty) {
      throw refuse(409, "OUT_OF_STOCK", `Only ${product.stock} of "${product.name}" left`, { productId: String(product._id) });
    }
    const unitPrice = product.salePrice != null && product.salePrice < product.price ? product.salePrice : product.price;
    const withFitting = mode === "fitting" && settingsService.fittingOffered(settings, product.category);
    if (mode === "fitting" && !withFitting) {
      throw refuse(400, "NO_FITTING", `"${product.name}" is delivery only`);
    }
    lines.push({
      product_id: product._id,
      name: product.name,
      partNumber: product.partNumber || "",
      category: product.category,
      unitPrice: round2(unitPrice),
      qty,
      commissionPct: settingsService.sharePctFor(settings, product.category, seller),
      fittingFee: withFitting ? settingsService.fittingFeeFor(settings, product.category) : 0,
    });
  }
  return { lines, products };
}

function totalsOf(lines, deliveryFee) {
  let parts = 0;
  let fitting = 0;
  let commission = 0;
  for (const l of lines) {
    const lineParts = l.unitPrice * l.qty;
    parts += lineParts;
    // Tyres are fitted one by one; a battery or an oil change is one fitting.
    fitting += l.category === "tyre" ? l.fittingFee * l.qty : l.fittingFee;
    commission += (lineParts * (l.commissionPct || 0)) / 100;
  }
  parts = round2(parts);
  fitting = round2(fitting);
  commission = round2(commission);
  const delivery = round2(deliveryFee);
  return {
    parts,
    fitting,
    delivery,
    total: round2(parts + fitting + delivery),
    commission,
    sellerPayout: round2(parts - commission),
  };
}

/**
 * Places an order.
 * @param {object} input  seller_id, items[{product_id, qty}], mode, customer{},
 *                        car{}, address{}, slot{}, source, note, by{kind,id}
 */
async function createOrder(input) {
  const settings = await settingsService.getSettings();
  const seller = await ShopSeller.findById(input.seller_id);
  if (!seller) throw refuse(404, "NO_SELLER", "That seller is not on the shop");
  if (seller.status === "paused") throw refuse(409, "SELLER_PAUSED", "That seller is paused");
  const mode = input.mode === "delivery" ? "delivery" : "fitting";
  if (mode === "delivery" && seller.hasCourier === false) {
    throw refuse(400, "NO_COURIER", "This seller does not deliver on its own; choose fitting");
  }
  if (!Array.isArray(input.items) || !input.items.length) throw refuse(400, "EMPTY", "The order has no parts");

  const { lines, products } = await priceItems({ items: input.items, mode, settings, seller });
  const totals = totalsOf(lines, settings.deliveryFee);
  const now = new Date();
  const readyBy = new Date(now.getTime() + (Number(settings.rules?.moveOrderAfterMin) || 45) * MINUTE);

  // Stock goes down before the order is written, line by line and only while
  // enough is left, so two customers can never both buy the last one.
  const taken = [];
  const giveBack = (list) =>
    Promise.all(list.map((l) => ShopProduct.updateOne({ _id: l.product_id }, { $inc: { stock: l.qty, soldCount: -l.qty } })));
  for (const l of lines) {
    const result = await ShopProduct.updateOne({ _id: l.product_id, stock: { $gte: l.qty } }, { $inc: { stock: -l.qty, soldCount: l.qty } });
    if (!result.modifiedCount) {
      await giveBack(taken);
      throw refuse(409, "OUT_OF_STOCK", `"${l.name}" has just sold out`, { productId: String(l.product_id) });
    }
    taken.push(l);
  }

  let order;
  try {
    order = await ShopOrder.create({
      countryCode: currentCountryCode() || DEFAULT_COUNTRY_CODE || "QA",
      number: await nextOrderNumber(),
      seller_id: seller._id,
      source: input.source || "office",
      customer: input.customer || {},
      car: input.car || {},
      items: lines,
      mode,
      deliveryFee: settings.deliveryFee,
      address: input.address || {},
      slot: input.slot || {},
      totals,
      payment: {
        method: input.payment?.method || (mode === "fitting" ? "cash_to_technician" : "cash_on_delivery"),
        status: "unpaid",
      },
      status: "new",
      readyBy,
      pickupCode: pickupCode(),
      // Delivery-only: the seller keeps the cash, so there is nothing for Sanad to pay out.
      payout: { status: mode === "delivery" ? "none" : "pending" },
      note: input.note || "",
      events: [{ at: now, status: "new", by: input.by?.kind || "system", byId: input.by?.id || "", note: "Order placed" }],
    });
  } catch (err) {
    await giveBack(taken);
    throw err;
  }
  if (seller.status === "new") await ShopSeller.updateOne({ _id: seller._id }, { $set: { status: "active" } });
  void products;
  return order;
}

function addEvent(order, status, by, note = "") {
  order.events.push({ at: new Date(), status, by: by?.kind || "system", byId: by?.id || "", note });
}

/** Moves an order one step along; refuses a step that is not next. */
async function moveStatus(order, to, by, note = "") {
  if (!canMove(order.status, to)) {
    throw refuse(409, "BAD_STEP", `An order that is "${order.status}" cannot become "${to}"`);
  }
  const now = new Date();
  order.status = to;
  if (to === "ready") {
    order.readyAt = now;
    if (order.attention?.kind === "late" && !order.attention.resolvedAt) order.attention.resolvedAt = now;
  }
  if (to === "delivered" || to === "fitted") {
    if (order.payment.status === "unpaid") {
      order.payment.status = "paid";
      order.payment.paidAt = now;
      order.payment.heldBy = order.mode === "fitting" ? "technician" : "seller";
    }
    // The courier kept the cash: Sanad's share is now owed by the seller.
    if (order.mode === "delivery" && (order.totals?.commission || 0) > 0 && order.commissionDue?.status !== "paid") {
      order.commissionDue = { status: "due", paidAt: null, reference: "" };
    }
  }
  if (to === "cancelled") {
    order.cancellation.at = now;
    order.cancellation.by = by?.kind || "system";
    if (!order.cancellation.reason) order.cancellation.reason = note;
    if (order.payout.status === "pending") order.payout.status = "none";
    await Promise.all(
      order.items.map((l) => ShopProduct.updateOne({ _id: l.product_id }, { $inc: { stock: l.qty, soldCount: -l.qty } }))
    );
  }
  addEvent(order, to, by, note);
  await order.save();
  return order;
}

/**
 * Marks the orders a seller has not made ready in time (the canvas's
 * automatic rule: "after 45 min, the order is offered to another seller").
 * Run by a sweeper and before the attention list is read. Safe to run twice.
 */
async function flagLateOrders(now = new Date()) {
  const late = await ShopOrder.find({
    status: { $in: ["new", "preparing"] },
    readyBy: { $lt: now },
    "attention.kind": null,
  });
  // Two pages asking at the same moment would both find the order unmarked: the
  // update only lands while it is still unmarked, so the note is written once.
  let flagged = 0;
  for (const order of late) {
    const result = await ShopOrder.updateOne(
      { _id: order._id, status: { $in: ["new", "preparing"] }, "attention.kind": null },
      {
        $set: { attention: { kind: "late", since: order.readyBy || now, note: "Seller has not marked it ready", resolvedAt: null } },
        $push: { events: { at: new Date(), status: order.status, by: "system", byId: "", note: "Late: the seller has not marked it ready" } },
      },
    );
    flagged += result.modifiedCount || 0;
  }
  return flagged;
}

/** The actions the admin takes on an order that needs attention. */
const ACTIONS = {
  /** Sends the order to another seller that sells the same part. */
  async move_seller(order, { sellerId, productId, by }) {
    if (!sellerId) throw refuse(400, "MISSING", "Choose the seller to move it to");
    if (!OPEN_STATUSES.slice(0, 3).includes(order.status)) {
      throw refuse(409, "BAD_STEP", "Only an order the seller still holds can be moved");
    }
    const seller = await ShopSeller.findById(sellerId);
    if (!seller || seller.status === "paused") throw refuse(404, "NO_SELLER", "That seller is not available");
    const settings = await settingsService.getSettings();
    // Same parts from the new seller: matched by part number, or the one the admin picks.
    const items = [];
    for (const line of order.items) {
      let product = productId ? await ShopProduct.findOne({ _id: productId, seller_id: seller._id, status: "live" }) : null;
      if (!product && line.partNumber) {
        product = await ShopProduct.findOne({ seller_id: seller._id, partNumber: line.partNumber, status: "live" });
      }
      if (!product) throw refuse(409, "NO_MATCH", `${seller.name} has no "${line.name}" on the shop`);
      items.push({ product_id: product._id, qty: line.qty });
    }
    const { lines } = await priceItems({ items, mode: order.mode, settings, seller });
    // Put the first seller's stock back, take the new seller's.
    await Promise.all(
      order.items.map((l) => ShopProduct.updateOne({ _id: l.product_id }, { $inc: { stock: l.qty, soldCount: -l.qty } }))
    );
    await Promise.all(lines.map((l) => ShopProduct.updateOne({ _id: l.product_id }, { $inc: { stock: -l.qty, soldCount: l.qty } })));
    const from = order.seller_id;
    order.movedFrom = from;
    order.seller_id = seller._id;
    order.items = lines;
    order.totals = totalsOf(lines, order.deliveryFee);
    order.status = "new";
    order.readyBy = new Date(Date.now() + (Number(settings.rules?.moveOrderAfterMin) || 45) * MINUTE);
    order.pickupCode = pickupCode();
    if (["late", "cannot_supply"].includes(order.attention?.kind)) order.attention.resolvedAt = new Date();
    addEvent(order, "new", by, `Moved to ${seller.name}`);
    await order.save();
    return order;
  },

  /** The technician found the part does not fit: the order waits for the right one. */
  async wrong_part(order, { note, by }) {
    order.attention = { kind: "wrong_part", since: new Date(), note: note || "Technician refused: wrong part", resolvedAt: null };
    // The car this part was sold for never sees it again.
    if (order.car?.makeId) {
      const exclusion = {
        makeId: order.car.makeId,
        modelId: order.car.modelId || null,
        makeName: order.car.makeName || "",
        modelName: order.car.modelName || "",
        yearFrom: order.car.year || null,
        yearTo: order.car.year || null,
      };
      await Promise.all(
        order.items.map((l) =>
          ShopProduct.updateOne({ _id: l.product_id }, { $push: { excluded: exclusion }, $inc: { returnCount: 1 } })
        )
      );
    }
    addEvent(order, order.status, by, "Wrong part");
    await order.save();
    return order;
  },

  /** The customer says the part is faulty or wrong after delivery. */
  async open_claim(order, { reason, photos, by }) {
    if (!["delivered", "fitted", "completed"].includes(order.status)) {
      throw refuse(409, "BAD_STEP", "A claim is opened once the customer has the part");
    }
    const settings = await settingsService.getSettings();
    order.claim = { reason: reason || "", photos: Array.isArray(photos) ? photos.slice(0, 6) : [], openedAt: new Date(), resolution: "", resolvedAt: null };
    order.attention = { kind: "claim", since: new Date(), note: reason || "Customer claim", resolvedAt: null };
    if (settings.rules?.holdPayoutWhileClaim !== false && order.payout.status === "pending") {
      order.payout.status = "held";
      order.payout.heldReason = "Claim open";
    }
    addEvent(order, order.status, by, `Claim opened: ${reason || ""}`.trim());
    await order.save();
    return order;
  },

  /** Ends a claim: replaced, refunded or refused. */
  async resolve_claim(order, { resolution, by }) {
    if (!["replaced", "refunded", "refused"].includes(resolution)) {
      throw refuse(400, "BAD_RESOLUTION", "A claim ends as replaced, refunded or refused");
    }
    order.claim.resolution = resolution;
    order.claim.resolvedAt = new Date();
    if (order.attention?.kind === "claim") order.attention.resolvedAt = new Date();
    if (resolution === "refunded") {
      order.payment.status = "refunded";
      order.payment.refundedAt = new Date();
      order.payout.status = "none";
      order.payout.heldReason = "Refunded";
      // Nothing was earned on a refunded order, so no share is owed on it.
      if (order.commissionDue?.status === "due") order.commissionDue.status = "none";
    } else if (order.payout.status === "held" && order.payout.heldReason === "Claim open") {
      order.payout.status = "pending";
      order.payout.heldReason = "";
    }
    addEvent(order, order.status, by, `Claim ${resolution}`);
    await order.save();
    return order;
  },

  async hold_payout(order, { reason, by }) {
    if (order.payout.status === "paid") throw refuse(409, "PAID", "This payout was already paid");
    order.payout.status = "held";
    order.payout.heldReason = reason || "Held by Sanad";
    addEvent(order, order.status, by, `Payout held: ${order.payout.heldReason}`);
    await order.save();
    return order;
  },

  async release_payout(order, { by }) {
    if (order.payout.status !== "held") throw refuse(409, "NOT_HELD", "This payout is not held");
    order.payout.status = "pending";
    order.payout.heldReason = "";
    addEvent(order, order.status, by, "Payout released");
    await order.save();
    return order;
  },

  async mark_payout_paid(order, { reference, by }) {
    if (order.payout.status !== "pending") throw refuse(409, "NOT_DUE", "This payout is not due");
    order.payout.status = "paid";
    order.payout.paidAt = new Date();
    order.payout.reference = reference || "";
    addEvent(order, order.status, by, `Seller paid${reference ? ` (${reference})` : ""}`);
    await order.save();
    return order;
  },

  /** The seller handed Sanad its share of a delivery-only order. */
  async mark_commission_paid(order, { reference, by }) {
    if (order.commissionDue?.status !== "due") throw refuse(409, "NOT_DUE", "Nothing is owed on this order");
    order.commissionDue = { status: "paid", paidAt: new Date(), reference: reference || "" };
    addEvent(order, order.status, by, `Sanad's share received${reference ? ` (${reference})` : ""}`);
    await order.save();
    return order;
  },

  /**
   * The seller cannot supply the part (seller centre). The order stays with
   * the seller until Sanad moves it to another seller or cancels it.
   */
  async cannot_supply(order, { reason, outOfStock, by }) {
    if (!["new", "preparing"].includes(order.status)) {
      throw refuse(409, "BAD_STEP", "Only an order not yet ready can be handed back");
    }
    const note = String(reason || "").trim() || "The seller cannot supply this part";
    order.attention = { kind: "cannot_supply", since: new Date(), note, resolvedAt: null };
    if (outOfStock) {
      // Out of stock: nobody else orders it from this seller until it is restocked.
      await Promise.all(order.items.map((l) => ShopProduct.updateOne({ _id: l.product_id }, { $set: { stock: 0 } })));
    }
    addEvent(order, order.status, by, `Cannot supply: ${note}`);
    await order.save();
    return order;
  },

  /** Cancels; after pickup the settings' cancellation fee is charged. */
  async cancel(order, { reason, fee, by }) {
    if (!canMove(order.status, "cancelled")) throw refuse(409, "BAD_STEP", "This order can no longer be cancelled");
    const settings = await settingsService.getSettings();
    const afterPickup = AFTER_PICKUP.includes(order.status);
    order.cancellation.reason = reason || "";
    order.cancellation.fee = afterPickup ? round2(fee != null ? Number(fee) : Number(settings.rules?.cancellationFee) || 0) : 0;
    if (afterPickup) {
      order.attention = { kind: "cancelled_after_pickup", since: new Date(), note: reason || "Cancelled after pickup", resolvedAt: null };
    } else if (order.attention?.kind && !order.attention.resolvedAt) {
      order.attention.resolvedAt = new Date();
    }
    return moveStatus(order, "cancelled", by, reason || "Cancelled");
  },

  /** The part goes back to the seller (after a cancellation or a wrong part). */
  async return_to_seller(order, { by }) {
    if (order.attention?.kind && !order.attention.resolvedAt) order.attention.resolvedAt = new Date();
    addEvent(order, order.status, by, "Part returned to the seller");
    await order.save();
    return order;
  },

  /** Nothing more to do: taken off the attention list. */
  async resolve_attention(order, { note, by }) {
    if (order.attention?.kind) order.attention.resolvedAt = new Date();
    addEvent(order, order.status, by, note || "Attention resolved");
    await order.save();
    return order;
  },

  /** A plain step along the life of the order (ready, collected, delivered...). */
  async status(order, { to, note, by }) {
    if (to === "cancelled") return ACTIONS.cancel(order, { reason: note, by });
    return moveStatus(order, to, by, note || "");
  },
};

async function applyAction(order, action, args) {
  const fn = ACTIONS[action];
  if (!fn) throw refuse(400, "BAD_ACTION", `Unknown action "${action}"`);
  return fn(order, args || {});
}

/** The figures for the Overview page. */
async function overview({ now = new Date() } = {}) {
  await flagLateOrders(now);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * MINUTE);
  const [ordersThisWeek, fittingThisWeek, owed, openClaims, attention, sellers, perDay] = await Promise.all([
    ShopOrder.countDocuments({ createdAt: { $gte: weekAgo }, status: { $ne: "cancelled" } }),
    ShopOrder.countDocuments({ createdAt: { $gte: weekAgo }, status: { $ne: "cancelled" }, mode: "fitting" }),
    ShopOrder.aggregate([
      { $match: { "payout.status": { $in: ["pending", "held"] }, status: { $in: ["delivered", "fitted", "completed"] } } },
      { $group: { _id: null, total: { $sum: "$totals.sellerPayout" }, count: { $sum: 1 } } },
    ]),
    ShopOrder.countDocuments({ "attention.kind": "claim", "attention.resolvedAt": null }),
    ShopOrder.countDocuments({ "attention.kind": { $ne: null }, "attention.resolvedAt": null }),
    ShopSeller.countDocuments({ status: { $ne: "paused" } }),
    ShopOrder.aggregate([
      { $match: { createdAt: { $gte: new Date(now.getTime() - 14 * 24 * 60 * MINUTE) } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 }, total: { $sum: "$totals.total" } } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * MINUTE);
  const [settings, byStatus, byCategory] = await Promise.all([
    settingsService.getSettings(),
    // Where every open order stands right now (the pipeline strip).
    ShopOrder.aggregate([{ $match: { status: { $in: OPEN_STATUSES } } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    // What sold in the last 30 days, per category (parts money, not fitting or delivery).
    ShopOrder.aggregate([
      { $match: { createdAt: { $gte: monthAgo }, status: { $ne: "cancelled" } } },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.category",
          orders: { $sum: 1 },
          units: { $sum: "$items.qty" },
          sales: { $sum: { $multiply: ["$items.unitPrice", "$items.qty"] } },
        },
      },
    ]),
  ]);
  const statusCounts = Object.fromEntries(OPEN_STATUSES.map((s) => [s, 0]));
  for (const row of byStatus) statusCounts[row._id] = row.count;
  const categories = Object.fromEntries(byCategory.map((c) => [c._id, { orders: c.orders, units: c.units, sales: round2(c.sales) }]));
  return {
    ordersThisWeek,
    fittingThisWeek,
    deliveryThisWeek: ordersThisWeek - fittingThisWeek,
    fittingSharePct: ordersThisWeek ? Math.round((fittingThisWeek / ordersThisWeek) * 100) : 0,
    owedToSellers: round2(owed[0]?.total || 0),
    owedOrders: owed[0]?.count || 0,
    nextPayoutDay: nextPayoutDay(settings, now),
    openClaims,
    needsAttention: attention,
    activeSellers: sellers,
    ordersPerDay: perDay.map((d) => ({ day: d._id, count: d.count, total: round2(d.total) })),
    statusCounts,
    openOrders: Object.values(statusCounts).reduce((a, b) => a + b, 0),
    byCategory: categories,
  };
}

function nextPayoutDay(settings, now = new Date()) {
  const want = Number(settings.payouts?.dayOfWeek) || 0;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const diff = (want - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  // The local calendar day; toISOString() would give the day before east of Greenwich.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** good, watch (late too often or too many claims), new (under 3 orders) or paused. */
function standingOf({ orders, onTimePct, claims, status }) {
  if (status === "paused") return "paused";
  if (orders < 3) return "new";
  return (onTimePct != null && onTimePct < 80) || claims > Math.max(1, orders * 0.1) ? "watch" : "good";
}

/** Each seller with its share, on-time rate, claims and standing (the Overview table). */
async function sellerTable() {
  const rows = await ShopOrder.aggregate([
    { $match: { status: { $ne: "cancelled" } } },
    {
      $group: {
        _id: "$seller_id",
        orders: { $sum: 1 },
        onTime: { $sum: { $cond: [{ $and: ["$readyAt", { $lte: ["$readyAt", "$readyBy"] }] }, 1, 0] } },
        ready: { $sum: { $cond: ["$readyAt", 1, 0] } },
        claims: { $sum: { $cond: ["$claim.openedAt", 1, 0] } },
        sales: { $sum: "$totals.parts" },
      },
    },
  ]);
  const totalOrders = rows.reduce((s, r) => s + r.orders, 0) || 1;
  const sellers = await ShopSeller.find({}).select("name nameAr status createdAt").lean();
  return sellers.map((s) => {
    const r = rows.find((x) => String(x._id) === String(s._id)) || { orders: 0, onTime: 0, ready: 0, claims: 0, sales: 0 };
    const onTimePct = r.ready ? Math.round((r.onTime / r.ready) * 100) : null;
    const standing = standingOf({ orders: r.orders, onTimePct, claims: r.claims, status: s.status });
    return {
      id: String(s._id),
      name: s.name,
      nameAr: s.nameAr || "",
      status: s.status,
      orders: r.orders,
      sharePct: Math.round((r.orders / totalOrders) * 100),
      onTimePct,
      claims: r.claims,
      sales: round2(r.sales),
      standing,
    };
  });
}

/* ------------------------------------------------------------------ */
/* One seller's own figures (the seller centre)                         */
/* ------------------------------------------------------------------ */

const DELIVERED = ["delivered", "fitted", "completed"];

/** A seller's on-time rate, claims and standing, over all its orders. */
async function sellerPerformance(seller) {
  const [r] = await ShopOrder.aggregate([
    { $match: { seller_id: seller._id, status: { $ne: "cancelled" } } },
    {
      $group: {
        _id: null,
        orders: { $sum: 1 },
        onTime: { $sum: { $cond: [{ $and: ["$readyAt", { $lte: ["$readyAt", "$readyBy"] }] }, 1, 0] } },
        ready: { $sum: { $cond: ["$readyAt", 1, 0] } },
        claims: { $sum: { $cond: ["$claim.openedAt", 1, 0] } },
      },
    },
  ]);
  const row = r || { orders: 0, onTime: 0, ready: 0, claims: 0 };
  const onTimePct = row.ready ? Math.round((row.onTime / row.ready) * 100) : null;
  return {
    orders: row.orders,
    onTimePct,
    claims: row.claims,
    standing: standingOf({ orders: row.orders, onTimePct, claims: row.claims, status: seller.status }),
  };
}

/**
 * What Sanad and the seller owe each other right now, whatever the month:
 * fitting orders Sanad holds the cash for, and Sanad's share of the
 * delivery-only orders the seller's courier was paid for.
 */
async function sellerBalances(sellerId) {
  const [toSeller, toSanad] = await Promise.all([
    ShopOrder.aggregate([
      { $match: { seller_id: sellerId, mode: "fitting", status: { $in: DELIVERED }, "payout.status": { $in: ["pending", "held"] } } },
      {
        $group: {
          _id: "$payout.status",
          total: { $sum: "$totals.sellerPayout" },
          count: { $sum: 1 },
        },
      },
    ]),
    ShopOrder.aggregate([
      { $match: { seller_id: sellerId, "commissionDue.status": "due" } },
      { $group: { _id: null, total: { $sum: "$totals.commission" }, count: { $sum: 1 } } },
    ]),
  ]);
  const pending = toSeller.find((x) => x._id === "pending") || { total: 0, count: 0 };
  const held = toSeller.find((x) => x._id === "held") || { total: 0, count: 0 };
  const owedToSeller = round2(pending.total + held.total);
  const owedToSanad = round2(toSanad[0]?.total || 0);
  return {
    owedToSeller,
    owedToSellerOrders: pending.count + held.count,
    heldForClaims: round2(held.total),
    owedToSanad,
    owedToSanadOrders: toSanad[0]?.count || 0,
    /** Above 0: Sanad pays the seller the difference; below 0: the seller pays Sanad. */
    net: round2(owedToSeller - owedToSanad),
  };
}

/**
 * One seller's statement for a stretch of days: every order placed in it,
 * with what the customer paid for the parts, Sanad's share, what the seller
 * gets, who holds the cash, and the claims.
 */
async function sellerStatement(seller, { from, to }) {
  const list = await ShopOrder.find({ seller_id: seller._id, createdAt: { $gte: from, $lt: to } })
    .sort({ createdAt: 1 })
    .lean();
  const rows = list.map((o) => {
    const refunded = o.payment?.status === "refunded";
    const cancelled = o.status === "cancelled";
    const counts = !cancelled && !refunded;
    return {
      id: String(o._id),
      number: o.number,
      date: o.createdAt,
      mode: o.mode,
      status: o.status,
      items: (o.items || []).map((i) => ({ name: i.name, qty: i.qty, category: i.category })),
      parts: counts ? o.totals?.parts || 0 : 0,
      commission: counts ? o.totals?.commission || 0 : 0,
      sellerGets: counts ? o.totals?.sellerPayout || 0 : 0,
      /** seller: the courier was paid; sanad: the technician was paid; none: not paid (yet). */
      cashWith: o.payment?.status === "paid" ? (o.mode === "delivery" ? "seller" : "sanad") : "none",
      payout: o.mode === "fitting" ? { status: o.payout?.status || "pending", paidAt: o.payout?.paidAt || null, reference: o.payout?.reference || "" } : null,
      commissionDue: o.mode === "delivery" ? { status: o.commissionDue?.status || "none", paidAt: o.commissionDue?.paidAt || null } : null,
      claim: o.claim?.openedAt ? { reason: o.claim.reason || "", openedAt: o.claim.openedAt, resolution: o.claim.resolution || "", resolvedAt: o.claim.resolvedAt || null } : null,
      cancelled,
      refunded,
    };
  });
  const sum = (key, pick = () => true) => round2(rows.filter(pick).reduce((s, r) => s + (r[key] || 0), 0));
  const counted = (r) => !r.cancelled && !r.refunded;
  const summary = {
    orders: rows.filter(counted).length,
    cancelled: rows.filter((r) => r.cancelled).length,
    sales: sum("parts"),
    commission: sum("commission"),
    sellerGets: sum("sellerGets"),
    fittingOrders: rows.filter((r) => counted(r) && r.mode === "fitting").length,
    deliveryOrders: rows.filter((r) => counted(r) && r.mode === "delivery").length,
    claims: rows.filter((r) => r.claim).length,
  };
  // Payouts paid inside the stretch, whenever their order was placed.
  const paid = await ShopOrder.find({ seller_id: seller._id, "payout.status": "paid", "payout.paidAt": { $gte: from, $lt: to } })
    .select("number totals.sellerPayout payout")
    .sort({ "payout.paidAt": 1 })
    .lean();
  const payouts = paid.map((o) => ({ number: o.number, amount: o.totals?.sellerPayout || 0, paidAt: o.payout.paidAt, reference: o.payout.reference || "" }));
  summary.paidToSeller = round2(payouts.reduce((s, p) => s + p.amount, 0));
  return { rows, summary, payouts };
}

module.exports = {
  refuse,
  Refusal,
  NEXT,
  OPEN_STATUSES,
  AFTER_PICKUP,
  canMove,
  createOrder,
  moveStatus,
  flagLateOrders,
  applyAction,
  ACTIONS,
  overview,
  sellerTable,
  standingOf,
  sellerPerformance,
  sellerBalances,
  sellerStatement,
  totalsOf,
  nextPayoutDay,
};
