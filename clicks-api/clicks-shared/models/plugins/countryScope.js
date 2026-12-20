/**
 * Mongoose plugin for market-owned collections (those with a countryCode).
 *
 * While work runs inside a market (utils/countryContext.js), every query,
 * update, delete and aggregation on the model is narrowed to that market's
 * rows. Outside a market it does nothing.
 *
 * Not narrowed, on purpose:
 *   - inserts (Model.create, doc.save, insertMany): each create site stamps
 *     the market itself;
 *   - estimatedDocumentCount: it cannot take a filter, use countDocuments.
 *
 * Options:
 *   - stamp: a new row saved inside a market is given that market, so the
 *     create sites of a collection that is only ever written from inside one
 *     (the finance portal's tables) do not each have to;
 *   - accessList: staff logins (finance, HR) that may work in several
 *     countries: a row is also seen in every country on its `access` list;
 *   - readsOnly: only reads are narrowed. For rows that are always written
 *     by their owner's id (a technician's earnings): a write can then never
 *     miss the row and start a second one.
 *
 * Customers and admins do not use this plugin. A customer is one account in
 * every market, and a head-office admin must stay readable to their own
 * session while they look at another market; their lists are narrowed in the
 * controllers instead.
 */
const QUERY_OPERATIONS = [
  "find",
  "findOne",
  "countDocuments",
  "distinct",
  "findOneAndUpdate",
  "findOneAndDelete",
  "findOneAndReplace",
  "updateOne",
  "updateMany",
  "replaceOne",
  "deleteOne",
  "deleteMany",
];

/** The operations that only read. */
const READ_OPERATIONS = ["find", "findOne", "countDocuments", "distinct"];

function currentCode() {
  return require("../../utils/countryContext").currentCountryCode();
}

function currentMatch() {
  // Required here, not at the top: the context needs the registry, which
  // needs the Country model, and models load before all of them.
  return require("../../utils/countryContext").currentCountryMatch();
}

function countryScope(schema, options = {}) {
  if (options.stamp) {
    schema.pre("save", function stampNewRowWithMarket() {
      if (!this.isNew || this.countryCode) return;
      const code = currentCode();
      if (code) this.countryCode = code;
    });
  }

  // accessList: a staff login that works in several countries keeps them in
  // `access: [{countryCode, role}]` (services/staffAccess.js). Inside a market
  // it is seen there when the market is its own or one on its list.
  const marketMatch = () => {
    const match = currentMatch();
    if (!match || !options.accessList) return match;
    return { $or: [match, { "access.countryCode": currentCode() }] };
  };

  schema.pre(options.readsOnly ? READ_OPERATIONS : QUERY_OPERATIONS, function narrowQueryToMarket() {
    const match = marketMatch();
    if (!match) return;
    // `and` adds to the query's own conditions; `where` would replace an $or
    // the query already has.
    if (match.$or) this.and([match]);
    else this.where(match);
  });

  schema.pre("aggregate", function narrowAggregateToMarket() {
    const match = marketMatch();
    if (!match) return;
    const pipeline = this.pipeline();
    const first = pipeline[0];
    if (first && first.$geoNear) {
      // $geoNear must stay first: the market goes into its own filter.
      first.$geoNear.query = { ...(first.$geoNear.query || {}), ...match };
    } else {
      pipeline.unshift({ $match: match });
    }
  });
}

module.exports = countryScope;
module.exports.QUERY_OPERATIONS = QUERY_OPERATIONS;
module.exports.READ_OPERATIONS = READ_OPERATIONS;
