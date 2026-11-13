import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  areaMapUrl,
  areasPayload,
  areasToForm,
  filterCountries,
  newAreaRow,
  phoneModeOf,
  phonePolicyPayload,
  sosOffEverywhere,
  uniqueAreaId,
  validateAreas,
  validatePhonePolicy,
} from "./settingsForm.js";

const QATAR = {
  id: "qa",
  name: "Qatar",
  country: "QA",
  bounds: { minLat: 24.4, maxLat: 26.4, minLng: 50.6, maxLng: 51.75 },
  sos: true,
  services: true,
};
const SAUDI_PRESET = {
  id: "sa",
  name: "Saudi Arabia",
  country: "SA",
  bounds: { minLat: 16.3, maxLat: 32.2, minLng: 34.5, maxLng: 55.7 },
};
const COUNTRIES = [
  { dial_code: "+974", iso: "QA", name: "Qatar" },
  { dial_code: "+44", iso: "GB", name: "United Kingdom" },
  { dial_code: "+971", iso: "AE", name: "United Arab Emirates" },
];

describe("customer phone countries", () => {
  it("recognises the three choices", () => {
    assert.equal(phoneModeOf({ mode: "list", codes: ["+974"] }), "qatar");
    assert.equal(phoneModeOf({ mode: "list", codes: ["+974", "+44"] }), "list");
    assert.equal(phoneModeOf({ mode: "all", codes: [] }), "all");
  });

  it("builds the request value", () => {
    assert.deepEqual(phonePolicyPayload("qatar", ["+44"]), { mode: "list", codes: ["+974"] });
    assert.deepEqual(phonePolicyPayload("list", ["+974", "+44", "+44"]), { mode: "list", codes: ["+974", "+44"] });
    assert.deepEqual(phonePolicyPayload("all", []), { mode: "all" });
  });

  it("a selected list needs at least one country", () => {
    assert.deepEqual(validatePhonePolicy("list", []), ["Choose at least one country"]);
    assert.deepEqual(validatePhonePolicy("list", ["+44"]), []);
    assert.deepEqual(validatePhonePolicy("all", []), []);
  });

  it("searches by name, ISO code or dial code", () => {
    assert.deepEqual(filterCountries(COUNTRIES, "united").map((c) => c.iso), ["GB", "AE"]);
    assert.deepEqual(filterCountries(COUNTRIES, "gb").map((c) => c.iso), ["GB"]);
    assert.deepEqual(filterCountries(COUNTRIES, "+97").map((c) => c.iso), ["QA", "AE"]);
    assert.equal(filterCountries(COUNTRIES, "").length, 3);
  });
});

describe("service areas", () => {
  it("round-trips the server's areas unchanged", () => {
    assert.deepEqual(areasPayload(areasToForm([QATAR])), [QATAR]);
    assert.deepEqual(validateAreas(areasToForm([QATAR])), []);
  });

  it("a preset is added switched off, with a free id", () => {
    const rows = areasToForm([QATAR]);
    const row = newAreaRow(SAUDI_PRESET, rows);
    assert.equal(row.id, "sa");
    assert.equal(row.sos, false);
    assert.equal(row.services, false);
    assert.equal(row.bounds.maxLat, "32.2");
    assert.equal(uniqueAreaId("qa", rows), "qa-2");
    assert.equal(uniqueAreaId("North Qatar!", rows), "north-qatar");
  });

  it("flags the same problems the API refuses", () => {
    const rows = areasToForm([QATAR]);
    rows.push({ ...newAreaRow(null, rows), name: "", bounds: { minLat: "30", maxLat: "20", minLng: "1", maxLng: "2" } });
    rows.push({ ...newAreaRow(SAUDI_PRESET, rows), id: "qa", bounds: { minLat: "", maxLat: "1", minLng: "1", maxLng: "2" } });
    const errors = validateAreas(rows).join("\n");
    assert.match(errors, /Each area needs a name/);
    assert.match(errors, /south must be below north/);
    assert.match(errors, /share the id "qa"/);
    assert.match(errors, /fill in all four boundaries/);
  });

  it("an empty list is refused in the form (the API would reset it to Qatar)", () => {
    assert.match(validateAreas([]).join(), /Keep at least one area/);
  });

  it("warns when SOS is off everywhere", () => {
    assert.equal(sosOffEverywhere(areasToForm([{ ...QATAR, sos: false }])), true);
    assert.equal(sosOffEverywhere(areasToForm([QATAR])), false);
    assert.equal(sosOffEverywhere([]), false);
  });

  it("links to the middle of the rectangle on a map", () => {
    const [row] = areasToForm([QATAR]);
    assert.equal(areaMapUrl(row), "https://www.google.com/maps/@25.4000,51.1750,9z");
    assert.equal(areaMapUrl({ bounds: { minLat: "", maxLat: "1", minLng: "1", maxLng: "2" } }), null);
  });
});
