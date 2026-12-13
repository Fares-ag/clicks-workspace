/**
 * The document reader that runs on our own server (13 Dec 2026): free,
 * open-source software and layout rules, in English and Arabic. Nothing is
 * sent outside the HR system and nothing is paid for.
 *  - it is the reader unless the server is set otherwise, and it is on for a
 *    country until an HR manager switches it off;
 *  - a Qatar ID, a Qatar driving licence, a passport, an e-visa and an
 *    employment contract (as a PDF and as a scan) are read from drawn,
 *    made-up samples (tests/fixtures/hr-documents);
 *  - a contract's term gives the date it ends, its probation the date that
 *    ends, and its pay is shown only to those who see pay;
 *  - what cannot be read surely is left empty or marked for HR to check;
 *  - each reading is logged as read on this server, without the values.
 * The readings themselves need the reader's packages (tesseract.js and the
 * others in clicks-admin-api/package.json); where those are not installed,
 * those tests are skipped and the rules are still tested.
 * Every person, number and date here is made up.
 */
const fs = require("fs");
const path = require("path");
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const reader = require("../../clicks-admin-api/src/services/hr/documentReader");
const localReader = require("../../clicks-admin-api/src/services/hr/localReader");
const layouts = require("../../clicks-admin-api/src/services/hr/localReader/layouts");
const engine = require("../../clicks-admin-api/src/services/hr/localReader/engine");
const words = require("../../clicks-admin-api/src/services/hr/localReader/text");
const countries = require("../../clicks-admin-api/src/services/hr/localReader/countries");

const { HrUser, HrDocument, HrAuditLog } = models;

const SAMPLES = path.join(__dirname, "..", "fixtures", "hr-documents");
const sample = (name) => fs.readFileSync(path.join(SAMPLES, `${name}.png`));
const sampleFile = (name) => fs.readFileSync(path.join(SAMPLES, name));
const installed = localReader.available();
const whenInstalled = installed ? describe : describe.skip;

let app;
let seq = 0;

async function hrUser(role = "manager") {
  seq += 1;
  return HrUser.create({
    name: `${role} ${seq}`,
    email: `hr-local-reader-${role}-${seq}@test.local`,
    password: bcrypt.hashSync("hr-reading-pass-1", 4),
    role,
    countryCode: "QA",
  });
}

const as = (user) => ({ Authorization: `Bearer ${hrAuth.tokenFor(user)}` });

async function employee(manager, body = {}) {
  const made = await request(app)
    .post("/api/hr/staff")
    .set(as(manager))
    .send({ name: "Sample Person", start_date: "2023-01-01", ...body });
  expect(made.status).toBe(201);
  return made.body.staff.id;
}

const read = (user, fields, picture, { filename = "front.png", contentType = "image/png" } = {}) => {
  let call = request(app).post("/api/hr/documents/read").set(as(user));
  for (const [key, value] of Object.entries(fields)) call = call.field(key, value);
  return call.attach("front", picture, { filename, contentType });
};

beforeAll(async () => {
  await connectTestDb();
  process.env.HR_TWO_STEP = "optional";
  delete process.env.HR_DOCUMENT_READER;
  delete process.env.ANTHROPIC_API_KEY;
  reader.setReader(null);
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  localReader.stop();
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  registry.clearCountryCache();
});

describe("the rules the reader checks its own readings with", () => {
  test("a Qatar ID number holds the year of birth and the country", () => {
    expect(layouts.insideQatarId("29435600002")).toMatchObject({ year: 1994 });
    expect(layouts.insideQatarId("29435600002").country.nationality).toBe("Indian");
    expect(layouts.insideQatarId("30135600007").year).toBe(2001);
    // Not built like one: too short, or a century digit that does not exist.
    expect(layouts.insideQatarId("2943560000")).toBeNull();
    expect(layouts.insideQatarId("59435600002")).toBeNull();
  });

  test("an Arabic name is kept only when it spells the Latin name", () => {
    expect(words.transliterates("عمران أحمد شيخ", "IMRAN AHMED SHEIKH")).toBe(true);
    expect(words.transliterates("بلال حسين", "BILAL HUSSAIN")).toBe(true);
    // One letter read wrong makes another name: it is not kept.
    expect(words.transliterates("عمان أحمد شيخ", "IMRAN AHMED SHEIKH")).toBe(false);
    expect(words.transliterates("بلال حسين", "IMRAN AHMED SHEIKH")).toBe(false);
  });

  test("dates as documents print them, day first, and never a date that does not exist", () => {
    expect(words.parseDate("17/09/2028")).toBe("2028-09-17");
    expect(words.parseDate("17-09-2028")).toBe("2028-09-17");
    expect(words.parseDate("2028-09-17")).toBe("2028-09-17");
    expect(words.parseDate("31/02/2028")).toBe("");
  });

  test("a contract's term, in English words or figures and in Arabic, and the day it ends", () => {
    expect(layouts.englishNumber("Two")).toBe(2);
    expect(layouts.englishNumber("four thousand five hundred")).toBe(4500);
    expect(layouts.englishSpan("Two Years")).toEqual({ months: 24, clash: false });
    expect(layouts.englishSpan("(3) months, starting from the date of proceeding")).toEqual({ months: 3, clash: false });
    expect(layouts.englishSpan("two years and six months")).toEqual({ months: 30, clash: false });
    expect(layouts.englishSpan("90 days")).toEqual({ days: 90, clash: false });
    expect(layouts.englishSpan("Unlimited")).toEqual({ unlimited: true });
    // Another matter after the length is not added to it.
    expect(layouts.englishSpan("3 months, extendable by 3 months")).toEqual({ months: 3, clash: false });
    // The words and the figure, or a length put again in brackets, saying different things.
    expect(layouts.englishSpan("three (2) years").clash).toBe(true);
    expect(layouts.englishSpan("5 years (48 months)").clash).toBe(true);
    expect(layouts.englishSpan("5 years (60 months)")).toEqual({ months: 60, clash: false });
    expect(layouts.arabicSpan(["سنتان"])).toEqual({ months: 24 });
    expect(layouts.arabicSpan(["3", "أشهر"])).toEqual({ months: 3 });
    expect(layouts.arabicSpan(["خمس", "سنوات"])).toEqual({ months: 60 });
    expect(layouts.arabicSpan(["غير", "محددة"])).toEqual({ unlimited: true });
    // The day before the same date that many months on; a month without that date ends on its last day.
    expect(layouts.lastDayOf("2026-03-15", { months: 24 })).toBe("2028-03-14");
    expect(layouts.lastDayOf("2026-01-01", { months: 60 })).toBe("2030-12-31");
    expect(layouts.lastDayOf("2026-01-31", { months: 1 })).toBe("2026-02-28");
    expect(layouts.lastDayOf("2024-02-29", { months: 12 })).toBe("2025-02-28");
    expect(layouts.lastDayOf("2026-03-15", { days: 90 })).toBe("2026-06-12");
  });

  test("a contract's check link is kept only when it is the labour ministry's own", () => {
    const link = (check_link) => reader.tidy({ kind: "contract", contract: { check_link } }).contract.check_link;
    expect(link("https://www.mol.gov.qa/sample-check?c=000")).toBe("https://www.mol.gov.qa/sample-check?c=000");
    expect(link("http://www.mol.gov.qa/sample-check")).toBe("");
    expect(link("https://example.com/mol.gov.qa")).toBe("");
    expect(link("https://mol.gov.qa.example.com/")).toBe("");
    expect(link("javascript:alert(1)")).toBe("");
    // Only a contract carries contract details.
    expect(reader.tidy({ kind: "qid", contract: { start_date: "2026-03-15" } }).contract).toBeNull();
  });

  test("a PDF's own Arabic that came out broken is told from Arabic as written", () => {
    const at = (texts) => texts.map((text) => ({ text }));
    // Persian ye and heh for the Arabic letters, and words run together.
    expect(engine.arabicBroken(at(["ریال", "ھ", "شركةالنم", "سمرخللح", "ی", "طري"]))).toBe(true);
    expect(engine.arabicBroken(at(["اسم", "العامل", "شركة", "النموذج", "للتجارة", "ريال", "قطري"]))).toBe(false);
  });

  test("countries by their passport code, their ID code and their Arabic name", () => {
    expect(countries.fromAlpha3("IND").nationality).toBe("Indian");
    expect(countries.fromCode("356").country).toBe("India");
    expect(countries.fromArabic("الأردن").nationality).toBe("Jordanian");
    expect(countries.fromAlpha3("XXX")).toBeFalsy();
  });
});

describe("reading on our own server is the default, and a manager can switch it off", () => {
  test("the settings say who reads; no key is needed", async () => {
    const manager = await hrUser("manager");
    const settings = await request(app).get("/api/hr/settings").set(as(manager));
    expect(settings.status).toBe(200);
    expect(settings.body.settings.document_reading).toMatchObject({ reader: "local", ready: installed, on: true });
    expect(reader.name()).toBe("local");
  });

  test("the server can be set to no reading at all", async () => {
    process.env.HR_DOCUMENT_READER = "off";
    try {
      const manager = await hrUser("manager");
      const id = await employee(manager);
      const settings = await request(app).get("/api/hr/settings").set(as(manager));
      expect(settings.body.settings.document_reading).toMatchObject({ reader: "off", ready: false });
      const answer = await read(manager, { employee_id: id, type: "qid" }, sample("sample-id-both-faces"));
      expect(answer.status).toBe(409);
      expect(answer.body.code).toBe("READING_OFF");
    } finally {
      delete process.env.HR_DOCUMENT_READER;
    }
  });
});

whenInstalled("documents read on our own server", () => {
  jest.setTimeout(180 * 1000);

  test("a Qatar ID, both faces: the details fill the form, nothing is saved, and it is logged as read here", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const id = await employee(manager, { name: "Imran Ahmed Sheikh" });
    expect((await request(app).get(`/api/hr/staff/${id}`).set(as(manager))).body.can_read_documents).toBe(true);

    const answer = await read(officer, { employee_id: id, type: "qid" }, sample("sample-id-both-faces"));
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      readable: true,
      type: "qid",
      number: "29435600002",
      holder_name: "IMRAN AHMED SHEIKH",
      holder_name_ar: "عمران أحمد شيخ",
      nationality: "Indian",
      date_of_birth: "1994-01-10",
      // The card's own expiry, not the passport's printed on its back.
      expires: "2028-09-17",
    });
    expect(answer.body.reading.unsure).toEqual([]);

    expect(await HrDocument.countDocuments({})).toBe(0);
    const logs = await HrAuditLog.find({ action: "document.scan_read" }).lean();
    expect(logs).toHaveLength(1);
    expect(String(logs[0].employee)).toBe(id);
    expect(logs[0].detail).toEqual({ kind_picked: "qid", scans: 1, read_by: "this server" });
    expect(JSON.stringify(logs[0])).not.toContain("29435600002");
    // Nothing was sent to an outside service.
    expect(await HrAuditLog.countDocuments({ action: "document.sent_for_reading" })).toBe(0);
  });

  test("a Qatar driving licence carries the same personal number, with its two dates", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Imran Ahmed Sheikh" });
    const answer = await read(manager, { employee_id: id, type: "driving_licence" }, sample("sample-driving-licence-both-faces"));
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      readable: true,
      type: "driving_licence",
      number: "29435600002",
      holder_name: "IMRAN AHMED SHEIKH",
      nationality: "Indian",
      date_of_birth: "1994-01-10",
      issued: "2024-04-15",
      expires: "2029-04-14",
    });
  });

  test("a passport: the number and the dates come from the machine-readable lines, which check themselves", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Arjun Nair" });
    const answer = await read(manager, { employee_id: id, type: "passport" }, sample("sample-passport"));
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      readable: true,
      type: "passport",
      number: "Z0000001",
      holder_name: "ARJUN NAIR",
      nationality: "Indian",
      date_of_birth: "1991-08-14",
      expires: "2031-05-19",
    });
    // The values that passed their check digits are not in doubt.
    for (const sure of ["number", "date_of_birth", "expires"]) expect(answer.body.reading.unsure).not.toContain(sure);
  });

  test("an e-visa: its number, its dates and how long the stay is; a company's name from a picture is for HR to check", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager);
    const answer = await read(manager, { employee_id: id, type: "business_visa" }, sample("sample-e-visa"));
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      readable: true,
      type: "business_visa",
      number: "000000000001",
      nationality: "Lebanese",
      issued: "2026-11-05",
      last_entry_date: "2027-02-03",
    });
  });

  test("an employment contract PDF: the person, the term and probation, and the pay for an HR manager to set", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Samir Khalil Haddad", start_date: "2026-03-15" });
    const answer = await read(manager, { employee_id: id, type: "contract" }, sampleFile("sample-employment-contract.pdf"), {
      filename: "contract.pdf",
      contentType: "application/pdf",
    });
    expect(answer.status).toBe(200);
    const reading = answer.body.reading;
    expect(reading).toMatchObject({
      readable: true,
      type: "contract",
      // The contract's number is in its barcode, not in its text.
      number: "WP-260310-0000001",
      holder_name: "SAMIR KHALIL HADDAD",
      holder_name_ar: "سمير خليل حداد",
      nationality: "Jordanian",
      issued: "2026-03-10",
      // Not printed: worked out from a two-year term from the day work starts.
      expires: "2028-03-14",
      expires_from_term: true,
      occupation: "Driver",
      occupation_ar: "سائق",
      sponsor: "Sample Trading W.L.L.",
    });
    expect(reading.contract).toMatchObject({
      start_date: "2026-03-15",
      term_months: 24,
      unlimited: false,
      end_date: "2028-03-14",
      probation_months: 3,
      probation_end: "2026-06-14",
      id_number: "29840012345",
      pay: {
        currency: "QAR",
        basic: 4500,
        allowances: [
          { name: "Food", amount: 700 },
          { name: "Transport", amount: 300 },
        ],
        housing: "provided",
        housing_kind: "Shared",
        total: 5500,
        adds_up: true,
      },
    });
    // The browser that made this PDF broke its Arabic text: the Arabic was read from the page's picture,
    // and an Arabic value that could not be read surely is left empty, never put in wrong.
    expect(["", "شركة النموذج للتجارة"]).toContain(reading.sponsor_ar);

    expect(answer.body.checks.map((check) => check.code)).toContain("end_from_term");
    expect(answer.body.checks.map((check) => check.code)).not.toContain("other_start");
    expect(answer.body.staff_file).toMatchObject({
      contract_end: "2028-03-14",
      probation_end: "2026-06-14",
      job_title: "Driver",
      job_title_ar: "سائق",
      nationality: "Jordanian",
    });
    // The pay is offered for a file that has none yet, from the day work starts; nothing is saved by reading.
    expect(answer.body.pay_offer).toMatchObject({ effective_from: "2026-03-15", basic: 4500, total: 5500, currency: "QAR", unsure: false });
    expect(await HrDocument.countDocuments({})).toBe(0);
    expect(await HrAuditLog.countDocuments({ action: "pay.read_from_contract" })).toBe(1);
  });

  test("a scanned contract read by an officer: the same details, and no pay", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const id = await employee(manager, { name: "Samir Khalil Haddad", start_date: "2026-03-01" });
    const answer = await read(officer, { employee_id: id, type: "contract" }, sampleFile("sample-employment-contract-scan.jpg"), {
      filename: "contract.jpg",
      contentType: "image/jpeg",
    });
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      type: "contract",
      number: "WP-260310-0000001",
      holder_name: "SAMIR KHALIL HADDAD",
      nationality: "Jordanian",
      expires: "2028-03-14",
      occupation: "Driver",
    });
    expect(answer.body.reading.contract).toMatchObject({ start_date: "2026-03-15", term_months: 24, probation_end: "2026-06-14", pay: null });
    // A company's name read from a picture is for HR to check.
    expect(answer.body.reading.unsure).toContain("sponsor");
    // The staff file says work started on another day.
    expect(answer.body.checks.map((check) => check.code)).toContain("other_start");
    expect(answer.body.pay_offer).toBeNull();
    expect(await HrAuditLog.countDocuments({ action: "pay.read_from_contract" })).toBe(0);
  });

  test("a picture with nothing on it is not read, and the form still works by hand", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager);
    const blankPicture = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64"
    );
    const answer = await read(manager, { employee_id: id, type: "qid" }, blankPicture);
    expect([200, 422]).toContain(answer.status);
    if (answer.status === 200) {
      expect(answer.body.reading.readable).toBe(false);
      expect(answer.body.reading.number).toBe("");
    }
  });

  test("a manager switches reading off for the country, and on again", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager);
    const off = await request(app).put("/api/hr/settings").set(as(manager)).send({ document_reading: { on: false } });
    expect(off.status).toBe(200);
    expect(off.body.settings.document_reading.on).toBe(false);
    expect((await read(manager, { employee_id: id, type: "qid" }, sample("sample-id-both-faces"))).body.code).toBe("READING_OFF");
    expect((await request(app).get(`/api/hr/staff/${id}`).set(as(manager))).body.can_read_documents).toBe(false);

    const on = await request(app).put("/api/hr/settings").set(as(manager)).send({ document_reading: { on: true } });
    expect(on.body.settings.document_reading.on).toBe(true);
    expect((await read(manager, { employee_id: id, type: "passport" }, sample("sample-passport"))).status).toBe(200);
  });
});
