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

function currentMatch() {
  // Required here, not at the top: the context needs the registry, which
  // needs the Country model, and models load before all of them.
  return require("../../utils/countryContext").currentCountryMatch();
}

function countryScope(schema) {
  schema.pre(QUERY_OPERATIONS, function narrowQueryToMarket() {
    const match = currentMatch();
    if (match) this.where(match);
  });

  schema.pre("aggregate", function narrowAggregateToMarket() {
    const match = currentMatch();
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
