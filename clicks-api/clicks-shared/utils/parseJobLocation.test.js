const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseJobLocation,
  toGeoPoint,
  parseJobLocationToGeoPoint,
  normalizeLocationString,
  formatGeoPointAsLocationString,
  formatJobLocationDisplay,
  isWithinQatar,
  extractGeocodeQuery,
  isExpandableMapsUrl,
  parseJobLocationDetailed,
  locationLabelFromInput,
  unwrapRedirectUrl,
} = require("./parseJobLocation");

describe("what dispatch pastes (dispatcher QA, 28 Nov)", () => {
  const near = (got, lat, lng) => {
    assert.ok(got, "expected coordinates");
    assert.ok(Math.abs(got.lat - lat) < 1e-5, `lat ${got.lat} != ${lat}`);
    assert.ok(Math.abs(got.lng - lng) < 1e-5, `lng ${got.lng} != ${lng}`);
  };

  it("reads Google's dropped-pin degrees, minutes, seconds", () => {
    near(parseJobLocation(`25°17'07.6"N 51°31'51.8"E`), 25.285444, 51.531056);
  });

  it("reads 'lat lng' with a space and with degree marks", () => {
    near(parseJobLocation("25.2854 51.5310"), 25.2854, 51.531);
    near(parseJobLocation("25.2854° N, 51.5310° E"), 25.2854, 51.531);
  });

  it("turns round a pair typed as lng, lat", () => {
    near(parseJobLocation("51.5310, 25.2854"), 25.2854, 51.531);
  });

  it("reads Waze ul?ll= links", () => {
    near(parseJobLocation("https://waze.com/ul?ll=25.2854%2C51.5310&navigate=yes"), 25.2854, 51.531);
    near(parseJobLocation("https://www.waze.com/ul?ll=25.2854,51.5310&navigate=yes&zoom=17"), 25.2854, 51.531);
  });

  it("reads Apple Maps pins and never geocodes 'Dropped Pin'", () => {
    const url = "https://maps.apple.com/?ll=25.2854,51.5310&q=Dropped%20Pin";
    near(parseJobLocation(url), 25.2854, 51.531);
    assert.equal(extractGeocodeQuery("https://maps.apple.com/?q=Dropped%20Pin"), null);
  });

  it("reads Google search, directions and destination links with encoded commas", () => {
    near(parseJobLocation("https://www.google.com/maps/search/?api=1&query=25.2854%2C51.5310"), 25.2854, 51.531);
    near(parseJobLocation("https://www.google.com/maps/search/25.2854,+51.5310?entry=tts"), 25.2854, 51.531);
    near(parseJobLocation("https://www.google.com/maps/dir/?api=1&destination=25.2854,51.5310"), 25.2854, 51.531);
    near(parseJobLocation("https://www.google.com/maps/dir/25.30,51.50/25.2854,51.5310/@25.29,51.51,14z"), 25.2854, 51.531);
  });

  it("prefers a link's destination over its map centre", () => {
    near(parseJobLocation("https://maps.google.com/?daddr=25.2854,51.5310&ll=25.30,51.40"), 25.2854, 51.531);
  });

  it("finds the link inside a WhatsApp message", () => {
    const msg = "Here is my location 📍 https://www.google.com/maps?q=25.2854,51.5310 please hurry";
    near(parseJobLocation(msg), 25.2854, 51.531);
    assert.equal(parseJobLocationDetailed(msg).kind, "link");
  });

  it("unwraps Google's consent page to the map link it hides", () => {
    const consent =
      "https://consent.google.com/m?continue=https://www.google.com/maps/place/X/data%3D!3d25.2854!4d51.5310&gl=DE";
    near(parseJobLocation(unwrapRedirectUrl(consent)), 25.2854, 51.531);
  });

  it("keeps the words for the technician, never bare coordinates", () => {
    assert.equal(locationLabelFromInput("Villa 12, Street 340, Al Waab"), "Villa 12, Street 340, Al Waab");
    assert.equal(locationLabelFromInput("25.2854, 51.5310"), "");
    assert.equal(locationLabelFromInput("Al Rayyan, Doha (25.260448, 51.497161)"), "Al Rayyan, Doha");
    assert.equal(
      locationLabelFromInput("https://www.google.com/maps/place/Villaggio+Mall/@25.2554,51.4429,17z/data=!3d25.2537!4d51.4441"),
      "Villaggio Mall"
    );
  });

  it("still refuses phone numbers and street numbers", () => {
    assert.equal(parseJobLocation("+974 5047 5279"), null);
    assert.equal(parseJobLocation("5047 5279"), null);
    assert.equal(parseJobLocation("Villa 12, 45 St"), null);
  });
});

describe("parseJobLocation", () => {
  it("parses LatLng(...)", () => {
    assert.deepEqual(parseJobLocation("LatLng(25.1506195, 51.5856095)"), {
      lat: 25.1506195,
      lng: 51.5856095,
    });
  });

  it("parses plain lat, lng", () => {
    assert.deepEqual(parseJobLocation("25.35, 51.52"), {
      lat: 25.35,
      lng: 51.52,
    });
  });

  it("parses Waze URL with %2C", () => {
    const url =
      "https://www.waze.com/live-map/directions?to=ll.25.321963%2C51.53281";
    assert.deepEqual(parseJobLocation(url), {
      lat: 25.321963,
      lng: 51.53281,
    });
  });

  it("parses Waze URL with comma", () => {
    const url =
      "https://www.waze.com/live-map/directions?to=ll.25.236776,51.512511";
    assert.deepEqual(parseJobLocation(url), {
      lat: 25.236776,
      lng: 51.512511,
    });
  });

  it("takes a dropped pin from the place path, not the @ map centre", () => {
    // The pin is 25°15'37.6"N 51°29'59.1"E; "@25.2604477,51.4971613" is
    // only where the sender's map was centred (about 250 m west).
    const url =
      "https://www.google.com/maps/place/25%C2%B015'37.6%22N+51%C2%B029'59.1%22E/@25.2604477,51.4971613,17z";
    const got = parseJobLocation(url);
    assert.ok(Math.abs(got.lat - 25.2604444) < 1e-6);
    assert.ok(Math.abs(got.lng - 51.49975) < 1e-6);
  });

  it("falls back to the @ map centre when a link has nothing else", () => {
    const url = "https://www.google.com/maps/@25.2604477,51.4971613,17z";
    assert.deepEqual(parseJobLocation(url), { lat: 25.2604477, lng: 51.4971613 });
    assert.equal(parseJobLocationDetailed(url).viewport, true);
  });

  it("parses Google Maps !3d!4d embed coords", () => {
    const url =
      "https://www.google.com/maps/place/Doha/data=!3d25.285447!4d51.53104!7e2";
    assert.deepEqual(parseJobLocation(url), {
      lat: 25.285447,
      lng: 51.53104,
    });
  });

  it("prefers the !3d place pin over the @ viewport centre", () => {
    const url =
      "https://www.google.com/maps/place/Villaggio+Mall/@25.2554,51.4429,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d25.2537!4d51.4441";
    assert.deepEqual(parseJobLocation(url), {
      lat: 25.2537,
      lng: 51.4441,
    });
  });

  it("parses address with trailing (lat, lng)", () => {
    assert.deepEqual(
      parseJobLocation("Al Rayyan, Doha (25.260448, 51.497161)"),
      { lat: 25.260448, lng: 51.497161 }
    );
  });

  it("parses Google Maps q=lat,lng", () => {
    assert.deepEqual(
      parseJobLocation("https://www.google.com/maps?q=25.35,51.52"),
      { lat: 25.35, lng: 51.52 }
    );
  });

  it("rejects phone numbers", () => {
    assert.equal(parseJobLocation("+974 5047 5279"), null);
  });

  it("rejects empty / null", () => {
    assert.equal(parseJobLocation(""), null);
    assert.equal(parseJobLocation(null), null);
  });

  it("rejects out-of-bounds coordinates", () => {
    assert.equal(parseJobLocation("40.7128, -74.0060"), null); // NYC
    assert.equal(parseJobLocation("LatLng(0, 0)"), null);
  });

  it("accepts Qatar bounds edges", () => {
    assert.ok(isWithinQatar(24.0, 50.0));
    assert.ok(isWithinQatar(26.5, 52.5));
    assert.equal(isWithinQatar(23.9, 51.5), false);
  });
});

describe("toGeoPoint", () => {
  it("returns GeoJSON Point [lng, lat]", () => {
    assert.deepEqual(toGeoPoint({ lat: 25.3, lng: 51.5 }), {
      type: "Point",
      coordinates: [51.5, 25.3],
    });
  });
});

describe("parseJobLocationToGeoPoint", () => {
  it("returns point for valid location", () => {
    assert.deepEqual(parseJobLocationToGeoPoint("25.3, 51.5"), {
      type: "Point",
      coordinates: [51.5, 25.3],
    });
  });

  it("returns null for invalid", () => {
    assert.equal(parseJobLocationToGeoPoint("not a place"), null);
  });
});

describe("formatGeoPointAsLocationString", () => {
  it("formats GeoJSON as lat, lng", () => {
    assert.equal(
      formatGeoPointAsLocationString({
        type: "Point",
        coordinates: [51.5142408, 25.2701124],
      }),
      "25.2701124, 51.5142408"
    );
  });
});

describe("formatJobLocationDisplay", () => {
  it("prefers locationCoordinates over URL in location field", () => {
    assert.equal(
      formatJobLocationDisplay({
        location:
          "https://www.google.com/maps/place/Espoir+Psychology+Center",
        locationCoordinates: {
          type: "Point",
          coordinates: [51.5142408, 25.2701124],
        },
      }),
      "25.2701124, 51.5142408"
    );
  });
});

describe("normalizeLocationString", () => {
  it("converts LatLng to comma form", () => {
    assert.equal(
      normalizeLocationString("LatLng(25.1, 51.5)"),
      "25.1, 51.5"
    );
  });

  it("passes through other strings", () => {
    assert.equal(normalizeLocationString("  Doha  "), "Doha");
  });
});

describe("extractGeocodeQuery", () => {
  it("returns null when coords are parseable", () => {
    assert.equal(extractGeocodeQuery("25.3, 51.5"), null);
  });

  it("extracts q= place name from Google Maps URL", () => {
    assert.equal(
      extractGeocodeQuery(
        "https://www.google.com/maps/search/?api=1&query=Souq+Waqif+Doha"
      ),
      "Souq Waqif Doha"
    );
  });

  it("extracts place segment from Google Maps place URL", () => {
    const q = extractGeocodeQuery(
      "https://www.google.com/maps/place/The+Pearl-Qatar"
    );
    assert.ok(q && q.includes("Pearl"));
  });

  it("returns plain address text", () => {
    assert.equal(extractGeocodeQuery("Al Sadd, Doha"), "Al Sadd, Doha");
  });

  it("rejects phone numbers", () => {
    assert.equal(extractGeocodeQuery("+974 5047 5279"), null);
  });
});

describe("isExpandableMapsUrl", () => {
  it("detects maps.app.goo.gl short links", () => {
    assert.equal(
      isExpandableMapsUrl("https://maps.app.goo.gl/abc123"),
      true
    );
  });

  it("returns false for plain addresses", () => {
    assert.equal(isExpandableMapsUrl("Al Rayyan"), false);
  });
});

describe("office jobs anywhere in the office's own country (Egypt, 18 Dec)", () => {
  const { runInCountryScope } = require("./countryContext");
  const NEW_CAIRO = "30.0300, 31.4700";
  const ALEXANDRIA = "31.2001, 29.9187";
  const ABU_DHABI = "24.4539, 54.3773";

  it("the Egypt office may place a job anywhere in Egypt, zones or not", () => {
    runInCountryScope("EG", () => {
      assert.deepEqual(parseJobLocation(NEW_CAIRO), { lat: 30.03, lng: 31.47 });
      assert.deepEqual(parseJobLocation(ALEXANDRIA), { lat: 31.2001, lng: 29.9187 });
    });
  });

  it("the Egypt office still may not place one in another market's country", () => {
    runInCountryScope("EG", () => {
      assert.equal(parseJobLocation(ABU_DHABI), null);
      assert.equal(parseJobLocation("51.5074, -0.1278"), null); // London
    });
  });

  it("the Qatar office keeps Qatar, and is not given Egypt", () => {
    runInCountryScope("QA", () => {
      assert.deepEqual(parseJobLocation("25.2854, 51.5310"), { lat: 25.2854, lng: 51.531 });
      assert.equal(parseJobLocation(NEW_CAIRO), null);
    });
  });

  it("with no country (sockets, scripts) a stored place in any market reads back", () => {
    assert.deepEqual(parseJobLocation(NEW_CAIRO), { lat: 30.03, lng: 31.47 });
    assert.equal(parseJobLocation("40.7128, -74.0060"), null); // NYC
  });

  it("an Egyptian pair is read as typed, not turned round", () => {
    runInCountryScope("EG", () => {
      assert.deepEqual(parseJobLocation("30.0444, 31.2357"), { lat: 30.0444, lng: 31.2357 });
    });
  });
});
