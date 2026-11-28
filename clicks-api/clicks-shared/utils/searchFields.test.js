const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  searchPhoneDigits,
  idSuffixTerm,
  buildPrefixSearchFilter,
  buildLeadSearchFilter,
} = require("./searchFields");

const JOB = { phoneField: "search_phone", nameField: "search_name", businessNameField: "businessName" };

function matches(filter, doc) {
  // Enough of Mongo's $or / RegExp matching for these filters.
  if (filter.$or) return filter.$or.some((f) => matches(f, doc));
  if (filter.$expr) {
    const { regex } = filter.$expr.$regexMatch;
    return new RegExp(regex).test(String(doc._id));
  }
  return Object.entries(filter).every(([k, rx]) => rx.test(String(doc[k] || "")));
}

describe("searchPhoneDigits", () => {
  it("drops the Qatar code however it is typed", () => {
    assert.equal(searchPhoneDigits("+974 5551"), "5551");
    assert.equal(searchPhoneDigits("00974 5551 2345"), "55512345");
    assert.equal(searchPhoneDigits("974-5551-23"), "555123");
    assert.equal(searchPhoneDigits("+97455512345"), "55512345");
    assert.equal(searchPhoneDigits("5551 2345"), "55512345");
  });

  it("keeps short or local digits, and the last 8 of a foreign number", () => {
    assert.equal(searchPhoneDigits("5551"), "5551");
    assert.equal(searchPhoneDigits("9745"), "9745");
    assert.equal(searchPhoneDigits("+44 7700 900123"), "00900123");
  });
});

describe("idSuffixTerm", () => {
  it("reads the number the lists show", () => {
    assert.equal(idSuffixTerm("#31cb01"), "31cb01");
    assert.equal(idSuffixTerm("#A1B2C3D4"), "a1b2c3d4");
    assert.equal(idSuffixTerm("31CB01"), "31cb01");
    assert.equal(idSuffixTerm("#123456"), "123456");
  });

  it("leaves phones and names alone", () => {
    assert.equal(idSuffixTerm("55512345"), "");
    assert.equal(idSuffixTerm("faisal"), "");
    assert.equal(idSuffixTerm("+974 5551"), "");
  });
});

describe("job search (buildPrefixSearchFilter) keeps its behaviour", () => {
  const job = { _id: "65f0c0ffee0000000031cb01", search_phone: "55512345", search_name: "omar khalid" };

  it("phone, name prefix and business name as before", () => {
    assert.ok(matches(buildPrefixSearchFilter("5551", JOB), job));
    assert.ok(matches(buildPrefixSearchFilter("55512345", JOB), job));
    assert.ok(matches(buildPrefixSearchFilter("omar", JOB), job));
    assert.ok(!matches(buildPrefixSearchFilter("khalid", JOB), job));
  });

  it("now also finds +974 numbers and the #number of a job", () => {
    assert.ok(matches(buildPrefixSearchFilter("+974 5551", JOB), job));
    assert.ok(matches(buildPrefixSearchFilter("#31cb01", JOB), job));
    assert.ok(!matches(buildPrefixSearchFilter("#31cb02", JOB), job));
  });
});

describe("lead search (buildLeadSearchFilter)", () => {
  const lead = {
    _id: "65f0c0ffee000000a1b2c3d4",
    search_phone: "55512345",
    search_name: "ahmed al mansouri",
    inquiry: "Battery Change (car won't start)",
  };

  it("finds by phone with or without the code", () => {
    assert.ok(matches(buildLeadSearchFilter("+974 5551"), lead));
    assert.ok(matches(buildLeadSearchFilter("5551 2345"), lead));
    assert.ok(!matches(buildLeadSearchFilter("6661"), lead));
  });

  it("finds by first name, surname and inquiry words", () => {
    assert.ok(matches(buildLeadSearchFilter("Ahmed"), lead));
    assert.ok(matches(buildLeadSearchFilter("mansouri"), lead));
    assert.ok(matches(buildLeadSearchFilter("battery"), lead));
    assert.ok(matches(buildLeadSearchFilter("won't start"), lead));
    assert.ok(!matches(buildLeadSearchFilter("hmed"), lead));
  });

  it("escapes what is typed and finds the lead number", () => {
    assert.ok(!matches(buildLeadSearchFilter("(car"), { ...lead, inquiry: "xcar" }));
    assert.ok(matches(buildLeadSearchFilter("(car"), lead));
    assert.ok(matches(buildLeadSearchFilter("#A1B2C3D4"), lead));
  });
});
