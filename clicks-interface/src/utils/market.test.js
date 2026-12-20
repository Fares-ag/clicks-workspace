import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { marketMapCenter, setCurrentMarket } from "./market.js";

const QATAR_CENTER = { lat: 25.276987, lng: 51.520008 };

describe("where the maps open", () => {
  beforeEach(() => setCurrentMarket(null));

  it("opens on the country being worked in, not on Doha", () => {
    setCurrentMarket({ code: "EG", currency: "EGP", mapCenter: { lat: 30.03, lng: 31.47 } });
    assert.deepEqual({ ...marketMapCenter() }, { lat: 30.03, lng: 31.47 });
  });

  it("opens on Qatar before any country is known, or if the list could not load", () => {
    assert.deepEqual({ ...marketMapCenter() }, QATAR_CENTER);
  });

  it("falls back to Qatar when the country's centre is missing or blank", () => {
    for (const mapCenter of [undefined, null, {}, { lat: 0, lng: 0 }, { lat: "x", lng: 31 }, { lat: 95, lng: 31 }]) {
      setCurrentMarket({ code: "EG", mapCenter });
      assert.deepEqual({ ...marketMapCenter() }, QATAR_CENTER, JSON.stringify(mapCenter));
    }
  });

  it("hands back the same object until the country changes", () => {
    setCurrentMarket({ code: "EG", mapCenter: { lat: 30.03, lng: 31.47 } });
    assert.equal(marketMapCenter(), marketMapCenter());
  });
});

describe("the phone box starts on the country's calling code (18 Dec)", async () => {
  const { marketCallingCode } = await import("./market.js");
  beforeEach(() => setCurrentMarket(null));

  it("is +974 before any country is known, and in Qatar", () => {
    assert.equal(marketCallingCode(), "+974");
    setCurrentMarket({ code: "QA", callingCode: "+974" });
    assert.equal(marketCallingCode(), "+974");
  });

  it("is +20 in Egypt's office", () => {
    setCurrentMarket({ code: "EG", currency: "EGP", callingCode: "+20" });
    assert.equal(marketCallingCode(), "+20");
  });

  it("falls back to the phone list when the country has none, then to Qatar", () => {
    setCurrentMarket({ code: "AE" });
    assert.equal(marketCallingCode(), "+971");
    setCurrentMarket({ code: "EG", callingCode: "twenty" });
    assert.equal(marketCallingCode(), "+20");
    setCurrentMarket({ code: "ZZ" });
    assert.equal(marketCallingCode(), "+974");
  });
});
