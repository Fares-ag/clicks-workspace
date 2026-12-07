import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  areaMapUrl,
  areasPayload,
  areasToForm,
  bookingPayload,
  bookingToForm,
  moveService,
  newServiceRow,
  servicePhotoSrc,
  validateService,
  filterCountries,
  newAreaRow,
  parsePhoneLines,
  phoneModeOf,
  phonePolicyPayload,
  sosOffEverywhere,
  supportNumbersPayload,
  tidyPhone,
  uniqueAreaId,
  validateAreas,
  validateBooking,
  validatePhonePolicy,
  validateSupportNumbers,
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

describe("support and on-call numbers", () => {
  it("tidies spaces, local Qatar numbers and the 00 prefix", () => {
    assert.equal(tidyPhone("+974 7091 9191"), "+97470919191");
    assert.equal(tidyPhone("7091 9191"), "+97470919191");
    assert.equal(tidyPhone("0044 7700 900123"), "+447700900123");
  });

  it("reads one number per line or comma-separated, dropping duplicates", () => {
    assert.deepEqual(parsePhoneLines("+97455550001\n5555 0002, +97455550001\n\n"), [
      "+97455550001",
      "+97455550002",
    ]);
    assert.deepEqual(parsePhoneLines(""), []);
  });

  it("accepts good numbers and blanks", () => {
    assert.deepEqual(validateSupportNumbers("+974 7091 9191", "+97455550001"), []);
    assert.deepEqual(validateSupportNumbers("", ""), []);
  });

  it("names what is wrong", () => {
    assert.equal(validateSupportNumbers("call us", "").length, 1);
    assert.match(validateSupportNumbers("", "12345")[0], /12345/);
    const eleven = Array.from({ length: 11 }, (_, i) => `+9745555${String(1000 + i)}`).join("\n");
    assert.match(validateSupportNumbers("", eleven)[0], /At most 10/);
  });

  it("builds the request, with null clearing a blank field", () => {
    assert.deepEqual(supportNumbersPayload(" 7091 9191 ", "+97455550001\n+97455550002"), {
      support_phone: "+97470919191",
      oncall_phones: ["+97455550001", "+97455550002"],
    });
    assert.deepEqual(supportNumbersPayload("", ""), { support_phone: null, oncall_phones: null });
  });
});

describe("service bookings", () => {
  const row = (type, extra = {}) => ({
    type,
    enabled: true,
    allow_now: true,
    group: "maintenance",
    job_type: "Battery Replacement",
    name_en: type,
    name_ar: "اسم",
    desc_en: "",
    desc_ar: "",
    photo: null,
    ...extra,
  });
  const fromApi = {
    services: [
      row("Battery Change"),
      row("Car Tinting", { allow_now: false, group: "other", job_type: "Car Tinting" }),
    ],
    slot_capacity: 0,
    unanswered_minutes: 10,
    reminder_minutes: 60,
  };

  it("round-trips what the API sent", () => {
    const form = bookingToForm(fromApi);
    assert.equal(form.slot_capacity, "0");
    assert.equal(form.reminder_minutes, "60");
    assert.deepEqual(validateBooking(form), []);
    assert.deepEqual(bookingPayload(form), fromApi);
  });

  it("moves a service up and down, and not past either end", () => {
    const list = ["a", "b", "c"];
    assert.deepEqual(moveService(list, 1, -1), ["b", "a", "c"]);
    assert.deepEqual(moveService(list, 1, 1), ["a", "c", "b"]);
    assert.equal(moveService(list, 0, -1), list);
    assert.equal(moveService(list, 2, 1), list);
  });

  it("checks a new service before it is added", () => {
    const others = bookingToForm(fromApi).services;
    const draft = { ...newServiceRow(), name_en: "Engine Detailing", name_ar: "تنظيف المحرك", job_type: "Car Wash" };
    assert.deepEqual(validateService(draft, others), []);
    assert.equal(validateService({ ...draft, name_ar: " " }, others).length, 1);
    assert.equal(validateService({ ...draft, job_type: "" }, others).length, 1);
    assert.ok(validateService({ ...draft, name_en: "X!" }, others).length >= 1);
    assert.ok(validateService({ ...draft, name_en: "battery change" }, others).some((e) => e.includes("already")));
  });

  it("shows the admin's photo, else the app's own, else none", () => {
    assert.equal(
      servicePhotoSrc({ type: "Oil Change", photo: "0123456789abcdef01234567" }, "https://api.test/api"),
      "https://api.test/api/ops-settings/service-photos/0123456789abcdef01234567"
    );
    assert.equal(servicePhotoSrc({ type: "Oil Change", photo: null }, "x"), "/services/service_oil.jpg");
    assert.equal(servicePhotoSrc({ type: "Engine Detailing", photo: null }, "x"), null);
  });

  it("sends numbers, not the text typed in the fields", () => {
    const form = { ...bookingToForm(fromApi), slot_capacity: " 3 " };
    assert.equal(bookingPayload(form).slot_capacity, 3);
  });

  it("refuses to switch every service off", () => {
    const form = bookingToForm(fromApi);
    form.services = form.services.map((s) => ({ ...s, enabled: false }));
    assert.deepEqual(validateBooking(form), ["At least one service must stay on"]);
  });

  it("refuses numbers the server would refuse", () => {
    const form = bookingToForm(fromApi);
    assert.equal(validateBooking({ ...form, slot_capacity: "51" }).length, 1);
    assert.equal(validateBooking({ ...form, unanswered_minutes: "-1" }).length, 1);
    assert.equal(validateBooking({ ...form, reminder_minutes: "1.5" }).length, 1);
    assert.equal(validateBooking({ ...form, reminder_minutes: "" }).length, 1);
  });
});
