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
import { ALL_CALLING_CODES, COUNTRIES } from "./countryCallingCodes.js";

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

  it("opens a number from any country under its own code", () => {
    const uk = roundTrip("+447700900123");
    assert.deepEqual(uk, { code: "+44", local: "7700900123", saved: "+447700900123" });
    assert.ok(isValidLocalPhone(uk.local, uk.code));
    assert.deepEqual(roundTrip("+15551234567"), { code: "+1", local: "5551234567", saved: "+15551234567" });
    assert.deepEqual(roundTrip("+919876543210"), { code: "+91", local: "9876543210", saved: "+919876543210" });
    assert.deepEqual(roundTrip("+639171234567"), { code: "+63", local: "9171234567", saved: "+639171234567" });
    assert.equal(roundTrip("0044 7700 900123").saved, "+447700900123");
  });

  it("keeps a number with a code no country has exactly", () => {
    const odd = roundTrip("+99912345678");
    assert.deepEqual(odd, { code: OTHER_COUNTRY_CODE, local: "99912345678", saved: "+99912345678" });
  });

  it("refuses an Other number without its country code", () => {
    assert.ok(!isValidLocalPhone("07700900123", OTHER_COUNTRY_CODE));
    assert.ok(!isValidLocalPhone("1234", OTHER_COUNTRY_CODE));
  });
});

describe("the country list", () => {
  it("has every country once and real codes", () => {
    const isos = COUNTRIES.map((c) => c.iso);
    assert.equal(new Set(isos).size, isos.length);
    assert.ok(COUNTRIES.length >= 240);
    for (const c of COUNTRIES) assert.match(c.code, /^\+[1-9]\d{0,2}$/, c.name);
  });

  it("no calling code starts another one, so a pasted number finds one country code", () => {
    for (const a of ALL_CALLING_CODES) {
      for (const b of ALL_CALLING_CODES) {
        if (a !== b) assert.ok(!b.startsWith(a), `${a} starts ${b}`);
      }
    }
  });
});

describe("a number typed the way it is dialled at home", () => {
  it("drops the home 0 when it is saved", () => {
    assert.equal(toE164("07700900123", "+44"), "+447700900123");
    assert.ok(isValidLocalPhone("07700900123", "+44"));
    assert.equal(toE164("09171234567", "+63"), "+639171234567");
  });

  it("keeps the 0 where it is part of the number", () => {
    assert.equal(toE164("0612345678", "+39"), "+390612345678");
    assert.equal(toE164("0701234567", "+225"), "+2250701234567");
  });

  it("leaves Qatar and the Gulf as before", () => {
    assert.equal(toE164("55123456", "+974"), "+97455123456");
    assert.equal(toE164("0501234567", "+971"), "+971501234567");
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
    assert.deepEqual(parsePhoneEntry("+44 7700 900123", "+974"), { countryCode: "+44", local: "7700900123" });
    assert.deepEqual(parsePhoneEntry("0091 98765 43210", "+974"), { countryCode: "+91", local: "9876543210" });
    assert.deepEqual(parsePhoneEntry("+1 (555) 123-4567", "+974"), { countryCode: "+1", local: "5551234567" });
    assert.deepEqual(parsePhoneEntry("+999 1234 5678", "+974"), {
      countryCode: OTHER_COUNTRY_CODE,
      local: "99912345678",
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
