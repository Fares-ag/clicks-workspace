/**
 * Sanad Parts: the shop's figures (19 Dec 2026).
 *
 * One ShopSettings row per country, made with the starting values the first
 * time it is asked for. The margin here is the one the admin Settings page
 * shows beside the figures, so the owner sees what one order earns before
 * saving a change. Every figure is a guess until real costs are known, so
 * every figure is editable.
 */
const ShopSettings = require("../models/ShopSettings");
const { currentCountryCode } = require("../utils/countryContext");
const { DEFAULT_COUNTRY_CODE } = require("./countryRegistry");

const CATEGORIES = ["battery", "tyre", "oil", "part"];

const CATEGORY_LABELS = {
  battery: { en: "Batteries", ar: "بطاريات" },
  tyre: { en: "Tyres", ar: "إطارات" },
  oil: { en: "Engine oil", ar: "زيت المحرك" },
  part: { en: "Spare parts", ar: "قطع غيار" },
};

function codeNow() {
  return currentCountryCode() || DEFAULT_COUNTRY_CODE || "QA";
}

/** The country's settings row, made with the starting values when there is none. */
async function getSettings(countryCode = codeNow()) {
  let row = await ShopSettings.findOne({ countryCode });
  if (!row) {
    try {
      row = await ShopSettings.create({ countryCode });
    } catch (err) {
      // Two first requests at once: the other one made it.
      if (err && err.code === 11000) row = await ShopSettings.findOne({ countryCode });
      else throw err;
    }
  }
  return row;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Our share of a category's price, per cent: the seller's own figure first, then the category's, then the shop's. */
function sharePctFor(settings, category, seller = null) {
  if (seller && seller.commissionPct != null) return Number(seller.commissionPct);
  const cat = settings.categories && settings.categories[category];
  if (cat && cat.sharePct != null) return Number(cat.sharePct);
  return Number(settings.commissionPct) || 0;
}

function fittingFeeFor(settings, category) {
  const cat = settings.categories && settings.categories[category];
  return cat ? Number(cat.fittingFee) || 0 : 0;
}

function fittingOffered(settings, category) {
  const cat = settings.categories && settings.categories[category];
  return !cat || cat.fittingOffered !== false;
}

/**
 * What one order earns us, in the market's currency, as the Settings page
 * shows it (the canvas's "What one order earns" card):
 *
 *   commission            price × share%
 *   + delivery margin     delivery fee − what delivery costs us
 *   + fitting margin      fitting fee − what the technician costs us   (fitting orders)
 *   − card fee            what the customer paid × card fee%          (card payments)
 *   − support             per order
 *
 * Cash orders have no card fee. Delivery-only orders have no fitting line.
 */
function computeMargin(settings, { price, category = "battery", withFitting = true, paidByCard = false, qty = 1 } = {}) {
  const parts = round2((Number(price) || 0) * (Number(qty) || 1));
  const sharePct = sharePctFor(settings, category);
  const commission = round2((parts * sharePct) / 100);
  const deliveryFee = Number(settings.deliveryFee) || 0;
  const deliveryCost = Number(settings.costs?.deliveryToUs) || 0;
  const fittingFee = withFitting ? fittingFeeFor(settings, category) * (category === "tyre" ? Number(qty) || 1 : 1) : 0;
  const technicianCost = withFitting ? Number(settings.costs?.technicianPerFitting) || 0 : 0;
  const paid = round2(parts + deliveryFee + fittingFee);
  const cardFee = paidByCard ? round2((paid * (Number(settings.costs?.cardFeePct) || 0)) / 100) : 0;
  const support = Number(settings.costs?.supportPerOrder) || 0;
  const deliveryMargin = round2(deliveryFee - deliveryCost);
  const fittingMargin = round2(fittingFee - technicianCost);
  const total = round2(commission + deliveryMargin + fittingMargin - cardFee - support);
  return {
    parts,
    sharePct,
    commission,
    deliveryFee,
    deliveryCost,
    deliveryMargin,
    fittingFee,
    technicianCost,
    fittingMargin,
    customerPays: paid,
    cardFee,
    support,
    total,
    sellerGets: round2(parts - commission),
  };
}

function plain(settings) {
  const o = settings.toObject ? settings.toObject() : settings;
  return {
    countryCode: o.countryCode,
    commissionPct: o.commissionPct,
    categories: CATEGORIES.reduce((acc, c) => {
      const cat = (o.categories && o.categories[c]) || {};
      acc[c] = {
        label: CATEGORY_LABELS[c],
        sharePct: cat.sharePct == null ? o.commissionPct : cat.sharePct,
        fittingFee: cat.fittingFee || 0,
        fittingOffered: cat.fittingOffered !== false,
      };
      return acc;
    }, {}),
    deliveryFee: o.deliveryFee,
    costs: o.costs,
    rules: o.rules,
    payouts: o.payouts,
    cars: o.cars,
    store: o.store || {},
    updatedAt: o.updatedAt,
  };
}

module.exports = {
  CATEGORIES,
  CATEGORY_LABELS,
  getSettings,
  sharePctFor,
  fittingFeeFor,
  fittingOffered,
  computeMargin,
  plain,
  round2,
};
