import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  OTHER_COUNTRY_CODE,
  countryCodeFromPhone,
  isValidLocalPhone,
  parsePhoneEntry,
  toE164,
  toLocalDigits,
} from "./phone.js";

/** What an edit form shows for a stored number, and what it saves back. */
function roundTrip(stored) {
  const code = countryCodeFromPhone(stored);
  const local = toLocalDigits(stored, code);
  return { code, local, saved: toE164(local, code) };
}

describe("a stored number survives the edit form", () => {
  it("keeps Gulf numbers as before", () => {
    assert.deepEqual(roundTrip("+97455512345"), { code: "+974", local: "55512345", saved: "+97455512345" });
    assert.deepEqual(roundTrip("+971501234567"), { code: "+971", local: "501234567", saved: "+971501234567" });
    assert.deepEqual(roundTrip("55512345"), { code: "+974", local: "55512345", saved: "+97455512345" });
    assert.deepEqual(roundTrip("97455512345"), { code: "+974", local: "55512345", saved: "+97455512345" });
  });

  it("supports Egypt", () => {
    assert.deepEqual(roundTrip("+201012345678"), { code: "+20", local: "1012345678", saved: "+201012345678" });
    assert.ok(isValidLocalPhone("1012345678", "+20"));
  });

  it("keeps a number from a country not in the list exactly", () => {
    const uk = roundTrip("+447700900123");
    assert.equal(uk.code, OTHER_COUNTRY_CODE);
    assert.equal(uk.local, "447700900123");
    assert.equal(uk.saved, "+447700900123");
    assert.ok(isValidLocalPhone(uk.local, uk.code));
    assert.equal(roundTrip("+15551234567").saved, "+15551234567");
    assert.equal(roundTrip("0044 7700 900123").saved, "+447700900123");
  });

  it("refuses an Other number without its country code", () => {
    assert.ok(!isValidLocalPhone("07700900123", OTHER_COUNTRY_CODE));
    assert.ok(!isValidLocalPhone("1234", OTHER_COUNTRY_CODE));
  });
});

describe("typing or pasting into the number box", () => {
  it("strips +974, 00974, spaces and dashes from a paste", () => {
    assert.deepEqual(parsePhoneEntry("+974 5512 3456", "+974"), { countryCode: "+974", local: "55123456" });
    assert.deepEqual(parsePhoneEntry("00974-5512-3456", "+974"), { countryCode: "+974", local: "55123456" });
    assert.deepEqual(parsePhoneEntry("974 5512 3456", "+974"), { countryCode: "+974", local: "55123456" });
    assert.deepEqual(parsePhoneEntry("5512 3456", "+974"), { countryCode: "+974", local: "55123456" });
  });

  it("switches the prefix when another code is pasted", () => {
    assert.deepEqual(parsePhoneEntry("+971 50 123 4567", "+974"), { countryCode: "+971", local: "501234567" });
    assert.deepEqual(parsePhoneEntry("+20 10 1234 5678", "+974"), { countryCode: "+20", local: "1012345678" });
    assert.deepEqual(parsePhoneEntry("+44 7700 900123", "+974"), {
      countryCode: OTHER_COUNTRY_CODE,
      local: "447700900123",
    });
    assert.deepEqual(parsePhoneEntry("+974 5512 3456", OTHER_COUNTRY_CODE), { countryCode: "+974", local: "55123456" });
  });

  it("keeps the prefix while a code is still being typed", () => {
    assert.deepEqual(parsePhoneEntry("+9", "+974"), { countryCode: "+974", local: "9" });
    assert.deepEqual(parsePhoneEntry("+", "+974"), { countryCode: "+974", local: "" });
  });

  it("still cuts a typed number at the local length", () => {
    assert.deepEqual(parsePhoneEntry("555123456", "+974"), { countryCode: "+974", local: "55512345" });
  });
});
