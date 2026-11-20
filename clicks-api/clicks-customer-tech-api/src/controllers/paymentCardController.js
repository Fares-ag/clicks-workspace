/**
 * The customer's saved cards: the list the app shows before a payment and on
 * the "Payment cards" screen, and removing one. The rules are in
 * clicks-shared/services/savedCards.js.
 */
const {
  savedCardsEnabled,
  listCards,
  removeCard,
  serializeCard,
} = require("../../../clicks-shared/services/savedCards");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

async function payload(customerId) {
  const cards = await listCards(customerId);
  return { enabled: savedCardsEnabled(), cards: cards.map((card) => serializeCard(card)) };
}

const list = async (req, res) => {
  try {
    return res.json(await payload(req.user.id));
  } catch (err) {
    captureHandledError(err, req);
    return res.status(500).json({ error: "Could not load your cards", code: "SAVED_CARDS_FAILED" });
  }
};

/** Removing works even while the feature is switched off. */
const remove = async (req, res) => {
  try {
    const removed = await removeCard(req.user.id, req.params.id);
    if (!removed) {
      return res.status(404).json({ error: "Card not found", code: "SAVED_CARD_NOT_FOUND" });
    }
    return res.json({ removed: true, ...(await payload(req.user.id)) });
  } catch (err) {
    captureHandledError(err, req);
    return res.status(500).json({ error: "Could not remove the card", code: "SAVED_CARDS_FAILED" });
  }
};

module.exports = { list, remove };
