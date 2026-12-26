/**
 * Saved cards: a customer who ticks "Save Card" on SkipCash's payment page can
 * pay next time without typing the card again.
 *
 * How SkipCash does it (dev.skipcash.app "Tokenization", checked against their
 * sandbox on 20 Nov 2026):
 *   - the customer ticks "Save Card" on SkipCash's own page; we never see the
 *     card number;
 *   - the paid payment then carries a `tokenId` (GET /api/v1/payments/{id});
 *   - GET /token/cardDetails/{tokenId} gives the last four digits, the brand
 *     (1 Visa, 2 MasterCard) and the expiry;
 *   - a later payment created with `TokenId` opens straight on the bank's
 *     one-time-code step. There is no charge without the customer present.
 *
 * Off unless SKIPCASH_SAVED_CARDS=true and the gateway is on. SkipCash also has
 * to show the "Save Card" box for the merchant account; until it does, no token
 * ever arrives and nothing here does anything.
 */
const mongoose = require("mongoose");
const SavedCard = require("../models/SavedCard");
const { getSkipcashConfig, SKIPCASH_STATUS } = require("../utils/skipcash");

const MAX_CARDS = 5;
// Keeping a card must never hold up the payment it came from (SkipCash gives
// its webhook ten seconds): the lookups get this long, then we carry on.
const CAPTURE_TIMEOUT_MS = 4000;

class SavedCardError extends Error {
  constructor(message, { status = 409, code = "SAVED_CARD_UNAVAILABLE" } = {}) {
    super(message);
    this.name = "SavedCardError";
    this.status = status;
    this.code = code;
  }
}

// Tests inject the in-memory SkipCash here; production uses global fetch.
let fetchOverride = null;
function setFetchImpl(fn) {
  fetchOverride = typeof fn === "function" ? fn : null;
}

function savedCardsEnabled(env = process.env) {
  return getSkipcashConfig(env).savedCards;
}

/** "visa" | "mastercard" | "amex" | "" from whatever SkipCash sent. */
function brandFrom(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    if (Number(value) === 1) return "visa";
    if (Number(value) === 2) return "mastercard";
    const text = String(value).toLowerCase();
    if (text.includes("visa")) return "visa";
    if (text.includes("master")) return "mastercard";
    if (text.includes("amex") || text.includes("american")) return "amex";
  }
  return "";
}

function last4From(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : "";
}

/** "03/2026" from "03/2026", "3/26", "2026-03"; empty when unreadable. */
function expiryFrom(value) {
  const text = String(value || "").trim();
  let match = text.match(/^(\d{1,2})\s*[/-]\s*(\d{2}|\d{4})$/);
  let month;
  let year;
  if (match) {
    month = Number(match[1]);
    year = Number(match[2]);
  } else {
    match = text.match(/^(\d{4})\s*[/-]\s*(\d{1,2})$/);
    if (!match) return "";
    year = Number(match[1]);
    month = Number(match[2]);
  }
  if (!(month >= 1 && month <= 12)) return "";
  if (year < 100) year += 2000;
  return `${String(month).padStart(2, "0")}/${year}`;
}

/** True once the month printed on the card has passed. */
function isExpired(expiry, now = new Date()) {
  const match = String(expiry || "").match(/^(\d{2})\/(\d{4})$/);
  if (!match) return false;
  const month = Number(match[1]);
  const year = Number(match[2]);
  // Good through the last day of its month.
  return now.getTime() >= Date.UTC(year, month, 1);
}

/** What the gateway says about how a payment was made. */
function cardFromPayment(remote = {}) {
  const tokenRaw = String(remote.tokenId ?? remote.TokenId ?? "").trim();
  const tokenId = tokenRaw && tokenRaw.toUpperCase() !== "NA" ? tokenRaw : "";
  const kind = String(remote.cardType ?? remote.CardType ?? "").toLowerCase();
  const wallet = kind.includes("apple") ? "apple_pay" : kind.includes("google") ? "google_pay" : "";
  return {
    tokenId,
    wallet,
    brand: brandFrom(remote.scheme, remote.brandName, remote.cardType ?? remote.CardType),
    last4: last4From(remote.cardNumber ?? remote.CardNumber ?? remote.CardNubmer),
  };
}

function serializeCard(card, now = new Date()) {
  return {
    id: String(card._id),
    brand: card.brand || "",
    last4: card.last4 || "",
    expiry: card.expiry || "",
    expired: isExpired(card.expiry, now),
    added_at: card.createdAt || null,
    last_used_at: card.last_used_at || null,
  };
}

async function listCards(customerId) {
  if (!customerId || !mongoose.isValidObjectId(customerId)) return [];
  return SavedCard.find({ customer_id: customerId, removed_at: null }).sort({
    last_used_at: -1,
    createdAt: -1,
  });
}

async function retire(cardId, reason) {
  return SavedCard.findOneAndUpdate(
    { _id: cardId, removed_at: null },
    { $set: { removed_at: new Date(), removed_reason: String(reason || "").slice(0, 120) } },
    { new: true }
  );
}

/** The customer removes a card. True when there was one to remove. */
async function removeCard(customerId, cardId) {
  if (!mongoose.isValidObjectId(cardId)) return false;
  const card = await SavedCard.findOne({ _id: cardId, customer_id: customerId, removed_at: null });
  if (!card) return false;
  await retire(card._id, "removed by the customer");
  return true;
}

/** Account deleted: nothing of the customer's cards is kept. */
async function forgetCustomerCards(customerId) {
  if (!customerId) return 0;
  const result = await SavedCard.deleteMany({ customer_id: customerId });
  return result.deletedCount || 0;
}

/**
 * The card a checkout asked for. Null when it asked for none; refuses a card
 * that is not this customer's, was removed, or has passed its expiry.
 */
async function cardForCheckout(customerId, cardId) {
  const id = String(cardId || "").trim();
  if (!id) return null;
  if (!savedCardsEnabled()) {
    throw new SavedCardError("Saved cards are not available right now", {
      status: 409,
      code: "SAVED_CARD_UNAVAILABLE",
    });
  }
  const card =
    customerId && mongoose.isValidObjectId(id)
      ? await SavedCard.findOne({ _id: id, customer_id: customerId, removed_at: null })
      : null;
  if (!card) {
    throw new SavedCardError("That card is no longer saved. Choose another way to pay.", {
      status: 404,
      code: "SAVED_CARD_NOT_FOUND",
    });
  }
  if (isExpired(card.expiry)) {
    throw new SavedCardError("That card has expired. Choose another way to pay.", {
      status: 409,
      code: "SAVED_CARD_EXPIRED",
    });
  }
  return card;
}

/** Was this open checkout made for the same choice (that card, or none)? */
function sameCard(attempt, card) {
  return String(attempt?.saved_card_id || "") === String(card?._id || "");
}

/**
 * A customer who is part-way through paying on one link must not be handed a
 * second one because they picked another card: both could be paid. SkipCash
 * marks that moment with status 12 and clears it after two minutes.
 */
function assertNotMidPayment(remoteStatusId) {
  if (Number(remoteStatusId) !== SKIPCASH_STATUS.CUSTOMER_STARTED) return;
  throw new SavedCardError(
    "A payment is already in progress. Wait two minutes, then try again.",
    { status: 409, code: "CHECKOUT_IN_PROGRESS" }
  );
}

function tokenRejected(err) {
  const errors = err?.details?.validationErrors;
  if (Array.isArray(errors)) {
    return errors.some((e) => String(e?.propertyName || "").toLowerCase() === "tokenid");
  }
  return /card token/i.test(String(err?.message || ""));
}

/**
 * Create the SkipCash payment for a checkout, with the saved card when one was
 * chosen. A token SkipCash no longer knows retires the card and tells the
 * customer to pay another way, instead of a gateway error.
 */
async function createCheckoutPayment(input, { card = null, fetchImpl } = {}) {
  const { createPayment } = require("./skipcashClient");
  if (!card) return createPayment(input, { fetchImpl });
  try {
    return await createPayment({ ...input, tokenId: card.token_id }, { fetchImpl });
  } catch (err) {
    if (!tokenRejected(err)) throw err;
    await retire(card._id, "SkipCash no longer accepts this card");
    throw new SavedCardError("This card can no longer be used. Choose another way to pay.", {
      status: 409,
      code: "SAVED_CARD_REJECTED",
    });
  }
}

/** Keep (or refresh) a card for a customer. Returns the row. */
async function rememberCard({ customerId, tokenId, brand = "", last4 = "", expiry = "", attemptId = null }) {
  const token = String(tokenId || "").trim();
  if (!customerId || !token) return null;
  const details = {};
  if (brand) details.brand = brand;
  if (last4) details.last4 = last4;
  if (expiry) details.expiry = expiry;

  // The same token again (a card removed, then saved once more).
  let card = await SavedCard.findOne({ customer_id: customerId, token_id: token });
  // The same plastic under a new token: keep one row, with the newest token.
  if (!card && last4) {
    const twins = await SavedCard.find({ customer_id: customerId, removed_at: null, last4 });
    card =
      twins.find(
        (c) => (!c.brand || !brand || c.brand === brand) && (!c.expiry || !expiry || c.expiry === expiry)
      ) || null;
  }
  if (card) {
    Object.assign(card, details, {
      token_id: token,
      removed_at: null,
      removed_reason: "",
      last_used_at: new Date(),
    });
    if (attemptId) card.source_attempt_id = attemptId;
    try {
      await card.save();
    } catch (err) {
      if (err.code !== 11000) throw err;
      return SavedCard.findOne({ customer_id: customerId, token_id: token });
    }
    return card;
  }
  try {
    card = await SavedCard.create({
      customer_id: customerId,
      token_id: token,
      ...details,
      source_attempt_id: attemptId,
      // Saved while paying, so it has just been used.
      last_used_at: new Date(),
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    return SavedCard.findOne({ customer_id: customerId, token_id: token });
  }
  // A short list: the oldest unused ones go once there are more than five.
  const live = await SavedCard.find({ customer_id: customerId, removed_at: null }).sort({
    last_used_at: -1,
    createdAt: -1,
  });
  for (const extra of live.slice(MAX_CARDS)) {
    await retire(extra._id, "replaced by a newer card");
  }
  return card;
}

/**
 * Called once, when a payment turns paid. If the customer ticked "Save Card",
 * SkipCash now has a token for it: keep it. A payment made WITH a saved card
 * just marks that card as used. Never throws: a card that failed to save must
 * not disturb the payment that was just taken, nor slow it down.
 */
async function captureFromPaidAttempt(attempt, { fetchImpl, timeoutMs = CAPTURE_TIMEOUT_MS } = {}) {
  if (!savedCardsEnabled() || !attempt?.customer_id) return null;
  let timer;
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => {
      console.warn("[saved-cards] SkipCash was slow; the card was not kept this time");
      resolve(null);
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([keepCardFrom(attempt, { fetchImpl }), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

const inBackground = new Set();

/** Keep the card without holding up the payment it came from. */
function captureInBackground(attempt, options) {
  const work = captureFromPaidAttempt(attempt, options)
    .catch((err) => console.warn("[saved-cards] could not keep the card:", err.message))
    .finally(() => inBackground.delete(work));
  inBackground.add(work);
}

/** Resolves when no card is still being kept (tests). */
async function backgroundIdle() {
  while (inBackground.size) await Promise.all([...inBackground]);
}

async function keepCardFrom(attempt, { fetchImpl } = {}) {
  try {
    if (attempt.saved_card_id) {
      await SavedCard.updateOne(
        { _id: attempt.saved_card_id },
        { $set: { last_used_at: new Date() } }
      );
      return null;
    }
    const client = require("./skipcashClient");
    const doFetch = fetchImpl || fetchOverride || undefined;
    // Read from SkipCash itself, not from a webhook body: the token fields are
    // not part of the webhook's signature.
    const remote = await client.getPayment(attempt.provider_payment_id, { fetchImpl: doFetch });
    const seen = cardFromPayment(remote);
    if (!seen.tokenId || seen.wallet) return null;
    let details = {};
    try {
      details = (await client.getCardDetails(seen.tokenId, { fetchImpl: doFetch })) || {};
    } catch {
      // The payment's own masked number and brand are enough to label the card.
    }
    return await rememberCard({
      customerId: attempt.customer_id,
      tokenId: seen.tokenId,
      brand: brandFrom(details.cardType, seen.brand),
      last4: last4From(details.cardNumber) || seen.last4,
      expiry: expiryFrom(details.cardExpiry),
      attemptId: attempt._id,
    });
  } catch (err) {
    console.warn("[saved-cards] could not keep the card:", err.message);
    return null;
  }
}

module.exports = {
  MAX_CARDS,
  SavedCardError,
  setFetchImpl,
  savedCardsEnabled,
  brandFrom,
  last4From,
  expiryFrom,
  isExpired,
  cardFromPayment,
  serializeCard,
  listCards,
  removeCard,
  forgetCustomerCards,
  cardForCheckout,
  sameCard,
  assertNotMidPayment,
  createCheckoutPayment,
  rememberCard,
  captureFromPaidAttempt,
  captureInBackground,
  backgroundIdle,
};
