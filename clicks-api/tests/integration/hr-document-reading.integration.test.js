/**
 * Reading the details off a scan in the HR portal (13 Dec 2026):
 *  - off until the server has a key and an HR manager switches it on;
 *  - the reading fills the form and saves nothing; HR is told what to check;
 *  - only the scan goes to the reading service, and each reading is logged
 *    before it is sent, without the values that were read;
 *  - whatever the service returns is checked before it reaches the form;
 *  - documents printed in Arabic, in English or in both: Arabic numerals,
 *    values kept in both languages, a name in Arabic matched to the file;
 *  - the visa and ID kinds of document.
 * The reading service itself is never called here: a stand-in answers, and
 * the last block talks to a made-up server on this machine.
 * Every person and number here is made up.
 */
const http = require("http");
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const reader = require("../../clicks-admin-api/src/services/hr/documentReader");

const { HrUser, HrEmployee, HrDocument, HrAuditLog, Country } = models;

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const PDF = Buffer.from("%PDF-1.4\n%made-up\n");

/** What the reading service would say about a made-up QID. */
const QID = {
  readable: true,
  kind: "qid",
  number: "00000000000",
  holder_name: "SAMPLE PERSON KUMAR",
  holder_name_arabic: "شخص تجريبي",
  nationality: "Indian",
  date_of_birth: "1990-03-12",
  issued: "",
  expires: "2031-05-20",
  issuing_country: "Qatar",
  occupation: "Technician",
  occupation_arabic: "فني",
  sponsor: "",
  sponsor_arabic: "",
  unsure: ["expires"],
  remark: "",
};

let app;
let seq = 0;
let asked = [];

const answerWith = (answer) =>
  reader.setReader(async (input) => {
    asked.push(input);
    return typeof answer === "function" ? answer(input) : answer;
  });

async function hrUser(role = "manager", countryCode = "QA") {
  seq += 1;
  return HrUser.create({
    name: `${role} ${seq}`,
    email: `hr-reading-${role}-${seq}@test.local`,
    password: bcrypt.hashSync("hr-reading-pass-1", 4),
    role,
    countryCode,
  });
}

const as = (user, country) => ({
  Authorization: `Bearer ${hrAuth.tokenFor(user)}`,
  ...(country ? { "x-hr-country": country } : {}),
});

async function employee(manager, body = {}) {
  const made = await request(app)
    .post("/api/hr/staff")
    .set(as(manager))
    .send({ name: "Sample Person", start_date: "2023-01-01", ...body });
  expect(made.status).toBe(201);
  return made.body.staff.id;
}

const switchOn = (manager, on = true) =>
  request(app).put("/api/hr/settings").set(as(manager)).send({ document_reading: { on } });

const read = (user, fields = {}, files = { front: PNG }) => {
  let call = request(app).post("/api/hr/documents/read").set(as(user));
  for (const [key, value] of Object.entries(fields)) call = call.field(key, value);
  for (const [key, value] of Object.entries(files)) {
    const pdf = value === PDF;
    call = call.attach(key, value, { filename: `${key}.${pdf ? "pdf" : "png"}`, contentType: pdf ? "application/pdf" : "image/png" });
  }
  return call;
};

beforeAll(async () => {
  await connectTestDb();
  process.env.HR_TWO_STEP = "optional";
  // These tests are about the reader that sends the scan to an outside service; the one on this server has its own file.
  process.env.HR_DOCUMENT_READER = "claude";
  delete process.env.ANTHROPIC_API_KEY;
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  reader.setReader(null);
  delete process.env.HR_DOCUMENT_READER;
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await registry.seedStagingMarkets();
  await Country.updateOne({ code: "EG" }, { $set: { active: true } });
  registry.clearCountryCache();
  reader.setReader(null);
  asked = [];
});

describe("reading documents is off until it is set up and switched on", () => {
  test("without a key nothing can be read and the switch cannot be turned on", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager);

    const settings = await request(app).get("/api/hr/settings").set(as(manager));
    expect(settings.body.settings.document_reading).toMatchObject({ on: false, ready: false });
    expect((await request(app).get(`/api/hr/staff/${id}`).set(as(manager))).body.can_read_documents).toBe(false);

    const refused = await switchOn(manager);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("READING_OFF");

    const answer = await read(manager, { employee_id: id, type: "qid" });
    expect(answer.status).toBe(409);
    expect(answer.body.code).toBe("READING_OFF");
    expect(await HrAuditLog.countDocuments({ action: "document.sent_for_reading" })).toBe(0);
  });

  test("with a key it stays off until an HR manager switches it on, for their own country only", async () => {
    answerWith(QID);
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const egypt = await hrUser("manager", "EG");
    const id = await employee(manager);

    // Ready, but nobody has switched it on.
    expect((await read(officer, { employee_id: id })).status).toBe(409);
    expect(asked).toHaveLength(0);

    // An officer cannot switch it on; a manager can, and it is logged with their name.
    expect((await switchOn(officer)).status).toBe(403);
    const on = await switchOn(manager);
    expect(on.status).toBe(200);
    expect(on.body.settings.document_reading).toMatchObject({ on: true, ready: true, switched_by: manager.name });
    const logged = await HrAuditLog.findOne({ action: "settings.changed" }).sort({ _id: -1 }).lean();
    expect(logged.detail.changed).toContain("document reading on");

    expect((await request(app).get(`/api/hr/staff/${id}`).set(as(officer))).body.can_read_documents).toBe(true);
    expect((await read(officer, { employee_id: id })).status).toBe(200);

    // Egypt has not switched it on.
    const egyptId = await employee(egypt, { name: "Egypt Person" });
    expect((await read(egypt, { employee_id: egyptId })).status).toBe(409);

    // Saving other settings does not touch the switch; switching off stops it.
    const other = await request(app).put("/api/hr/settings").set(as(manager)).send({ signatory: { name: "A Signatory", title: "Manager" } });
    expect(other.body.settings.document_reading.on).toBe(true);
    expect((await switchOn(manager, false)).body.settings.document_reading.on).toBe(false);
    expect((await read(officer, { employee_id: id })).status).toBe(409);
  });
});

describe("a reading fills the form and saves nothing", () => {
  test("the details, what was hard to read, and what the staff file is missing", async () => {
    answerWith(QID);
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const headOffice = await hrUser("head_office");
    const id = await employee(manager, { name: "Sample Person" });
    await switchOn(manager);

    const answer = await read(officer, { employee_id: id, type: "qid" }, { front: PNG, back: PNG });
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      readable: true,
      type: "qid",
      type_label: "QID",
      number: "00000000000",
      holder_name: "SAMPLE PERSON KUMAR",
      holder_name_ar: "شخص تجريبي",
      nationality: "Indian",
      date_of_birth: "1990-03-12",
      issued: "",
      expires: "2031-05-20",
      unsure: ["expires"],
    });
    // "Sample Person" and "SAMPLE PERSON KUMAR" are the same person: nothing to flag.
    expect(answer.body.checks).toEqual([]);
    // The staff file has no nationality, date of birth or Arabic name yet.
    expect(answer.body.staff_file).toEqual({ nationality: "Indian", date_of_birth: "1990-03-12", name_ar: "شخص تجريبي" });

    // Only the scans went to the reader, with the kind HR picked, in words.
    expect(asked).toHaveLength(1);
    expect(Object.keys(asked[0]).sort()).toEqual(["expected", "expectedKind", "files"]);
    expect(asked[0].expected).toBe("QID");
    expect(asked[0].expectedKind).toBe("qid");
    expect(asked[0].files).toHaveLength(2);
    expect(Buffer.compare(asked[0].files[0].buffer, PNG)).toBe(0);
    expect(asked[0].files[0].mimetype).toBe("image/png");

    // Nothing was saved, on the file or its documents.
    expect(await HrDocument.countDocuments({})).toBe(0);
    const file = await HrEmployee.findById(id).lean();
    expect(file.nationality).toBe("");
    expect(file.dateOfBirth).toBeNull();

    // Logged once, against the person, without what was read.
    const logs = await HrAuditLog.find({ action: "document.sent_for_reading" }).lean();
    expect(logs).toHaveLength(1);
    expect(String(logs[0].employee)).toBe(id);
    expect(logs[0].actor.name).toBe(officer.name);
    expect(logs[0].detail).toEqual({ kind_picked: "qid", scans: 2, read_by: "outside service" });
    expect(JSON.stringify(logs[0])).not.toContain("00000000000");

    // Head office reads and changes nothing: it cannot send a scan either.
    expect((await read(headOffice, { employee_id: id }, { front: PNG })).status).toBe(403);
    expect((await request(app).post("/api/hr/documents/read").field("type", "qid").attach("front", PNG, "x.png")).status).toBe(401);
  });

  test("HR is told when the scan is another kind, another person's, expired, or cannot be read", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Sample Person", nationality: "Nepali", date_of_birth: "1988-01-02" });
    answerWith(QID);
    expect((await switchOn(manager)).status).toBe(200);

    answerWith({
      ...QID,
      kind: "passport",
      number: "X0000000",
      holder_name: "ANOTHER NAME",
      issued: "2015-06-01",
      expires: "2020-05-31",
      unsure: [],
    });
    const other = await read(manager, { employee_id: id, type: "qid" });
    expect(other.status).toBe(200);
    expect(other.body.reading.type).toBe("passport");
    const codes = other.body.checks.map((c) => c.code);
    expect(codes).toEqual(["other_kind", "expired", "other_name", "other_birthday"]);
    expect(other.body.checks.find((c) => c.code === "other_kind")).toMatchObject({
      tone: "blue",
      text: expect.stringContaining("looks like a Passport, not a QID"),
    });
    // A document already filed keeps its kind, so there it is a warning about the scan.
    const kept = await read(manager, { employee_id: id, type: "qid", keep_kind: "1" });
    expect(kept.body.checks.find((c) => c.code === "other_kind")).toMatchObject({
      tone: "amber",
      text: expect.stringContaining("this document is filed as a QID"),
    });
    expect(other.body.checks.find((c) => c.code === "expired").text).toContain("31 May 2020");
    expect(other.body.checks.find((c) => c.code === "other_name").text).toContain("ANOTHER NAME");
    // Another person's document never offers to fill this staff file.
    expect(other.body.staff_file).toEqual({});

    // The right person: what the file already has is left alone.
    answerWith({ ...QID, holder_name: "Person Sample", date_of_birth: "1988-01-02", holder_name_arabic: "" });
    const same = await read(manager, { employee_id: id, type: "qid" });
    expect(same.body.checks).toEqual([]);
    expect(same.body.staff_file).toEqual({});

    // Dates the wrong way round.
    answerWith({ ...QID, holder_name: "Sample Person", date_of_birth: "", issued: "2031-05-20", expires: "2031-05-20" });
    const swapped = await read(manager, { employee_id: id, type: "qid" });
    expect(swapped.body.checks.map((c) => c.code)).toEqual(["issued_later", "dates_swapped"]);

    // Not a document at all.
    answerWith({ ...QID, readable: false, number: "", holder_name: "" });
    const unreadable = await read(manager, { employee_id: id, type: "qid" });
    expect(unreadable.status).toBe(200);
    expect(unreadable.body.checks.map((c) => c.code)).toEqual(["unreadable"]);
    expect(unreadable.body.staff_file).toEqual({});
  });

  test("what the service returns is checked before it reaches the form", async () => {
    expect(reader.tidy(null)).toMatchObject({ readable: true, type: "", number: "", unsure: [] });
    const tidy = reader.tidy({
      readable: true,
      kind: "Passport",
      number: `  A1234567 ${"9".repeat(200)}`,
      holder_name: "  SAMPLE \n  PERSON  ",
      holder_name_arabic: 42,
      nationality: { $ne: "" },
      date_of_birth: "12/03/1990",
      issued: "2026-02-30",
      expires: "2031-05-20",
      unsure: ["number", "made_up_field", 7],
      remark: "x".repeat(900),
      extra: "ignored",
    });
    expect(tidy.type).toBe("passport");
    expect(tidy.number).toHaveLength(80);
    expect(tidy.holder_name).toBe("SAMPLE PERSON");
    expect(tidy.holder_name_ar).toBe("");
    expect(tidy.nationality).toBe("");
    // A date that is not a real day is dropped and flagged for HR to type.
    expect(tidy.date_of_birth).toBe("");
    expect(tidy.issued).toBe("");
    expect(tidy.expires).toBe("2031-05-20");
    expect(tidy.unsure.sort()).toEqual(["date_of_birth", "issued", "number"]);
    expect(tidy.remark).toHaveLength(300);
    expect(tidy).not.toHaveProperty("extra");
    expect(reader.tidy({ kind: "driving_license" }).type).toBe("");

    // The same through the API: an answer that is not an object reads as nothing.
    answerWith("<html>not an answer</html>");
    const manager = await hrUser("manager");
    expect((await switchOn(manager)).status).toBe(200);
    const answer = await read(manager, { type: "passport" });
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({ type: "", number: "", expires: "" });
  });

  test("a scan already on file can be read again; another person's or another country's cannot", async () => {
    answerWith({ ...QID, kind: "business_visa", number: "V-000-TEST", issued: "2026-11-01", expires: "2027-01-30", unsure: [] });
    const manager = await hrUser("manager");
    const egypt = await hrUser("manager", "EG");
    const id = await employee(manager, { name: "Sample Person" });
    const otherId = await employee(manager, { name: "Second Person" });
    await switchOn(manager);
    asked = [];

    const added = await request(app)
      .post(`/api/hr/staff/${id}/documents`)
      .set(as(manager))
      .field("type", "business_visa")
      .attach("front", PDF, { filename: "visa.pdf", contentType: "application/pdf" })
      .attach("back", PNG, { filename: "visa-back.png", contentType: "image/png" });
    expect(added.status).toBe(201);
    const doc = added.body.documents.find((d) => d.type === "business_visa");
    expect(doc.label).toBe("Business visa");

    const again = await request(app)
      .post("/api/hr/documents/read")
      .set(as(manager))
      .send({ employee_id: id, document_id: doc.id, type: "business_visa" });
    expect(again.status).toBe(200);
    expect(again.body.reading).toMatchObject({ type: "business_visa", type_label: "Business visa", number: "V-000-TEST" });
    expect(asked).toHaveLength(1);
    expect(asked[0].expected).toBe("Business visa");
    expect(asked[0].files.map((f) => f.mimetype)).toEqual(["application/pdf", "image/png"]);
    expect(Buffer.compare(asked[0].files[0].buffer, PDF)).toBe(0);
    expect(Buffer.compare(asked[0].files[1].buffer, PNG)).toBe(0);

    // Not through another person's file, and not from another country.
    const wrongFile = await request(app)
      .post("/api/hr/documents/read")
      .set(as(manager))
      .send({ employee_id: otherId, document_id: doc.id });
    expect(wrongFile.status).toBe(404);
    await request(app).put("/api/hr/settings").set(as(egypt)).send({ document_reading: { on: true } });
    const abroad = await request(app).post("/api/hr/documents/read").set(as(egypt)).send({ document_id: doc.id });
    expect(abroad.status).toBe(404);
    expect(asked).toHaveLength(1);

    // No scan at all, and a file that is not a picture or PDF.
    expect((await request(app).post("/api/hr/documents/read").set(as(manager)).send({ employee_id: id })).status).toBe(400);
    const html = await request(app)
      .post("/api/hr/documents/read")
      .set(as(manager))
      .attach("front", Buffer.from("<script>1</script>"), { filename: "x.html", contentType: "text/html" });
    expect(html.status).toBe(400);
  });

  test("a fault at the reading service is a clear message, and the form still works by hand", async () => {
    const { refuse } = require("../../clicks-admin-api/src/services/hr/common");
    const manager = await hrUser("manager");
    const id = await employee(manager);
    answerWith(() => {
      throw refuse(429, "READER_BUSY", "The reading service is busy. Try again in a minute, or type the details.");
    });
    await switchOn(manager);
    const busy = await read(manager, { employee_id: id, type: "qid" });
    expect(busy.status).toBe(429);
    expect(busy.body).toMatchObject({ code: "READER_BUSY" });
    expect(busy.body.message).toContain("type the details");

    // Typing it in is unaffected.
    const typed = await request(app)
      .post(`/api/hr/staff/${id}/documents`)
      .set(as(manager))
      .field("type", "qid")
      .field("number", "00000000000")
      .field("expires", "2031-05-20")
      .attach("front", PNG, { filename: "qid.png", contentType: "image/png" });
    expect(typed.status).toBe(201);
  });
});

describe("documents in Arabic and English", () => {
  /** What the reading service would say about a made-up licence printed in Arabic only. */
  const LICENCE = {
    readable: true,
    kind: "driving_licence",
    number: "٧٧٠٠٠١٢٣٤٥",
    holder_name: "",
    holder_name_arabic: "عمر صالح",
    nationality: "Jordanian",
    date_of_birth: "١٩٨٥-٠٦-٠٩",
    issued: "2024-02-11",
    expires: "۲۰۲۹-۰۲-۱۰",
    issuing_country: "Qatar",
    occupation: "Sales representative",
    occupation_arabic: "مندوب مبيعات",
    sponsor: "",
    sponsor_arabic: "شركة النموذج للتجارة",
    unsure: [],
    remark: "",
  };

  test("Arabic numerals become ordinary digits, and what is printed in Arabic is kept as it is", async () => {
    answerWith(LICENCE);
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Omar Saleh", name_ar: "عمر صالح" });
    expect((await switchOn(manager)).status).toBe(200);

    const answer = await read(manager, { employee_id: id, type: "driving_licence" });
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      type: "driving_licence",
      number: "7700012345",
      holder_name: "",
      holder_name_ar: "عمر صالح",
      nationality: "Jordanian",
      date_of_birth: "1985-06-09",
      issued: "2024-02-11",
      expires: "2029-02-10",
      occupation: "Sales representative",
      occupation_ar: "مندوب مبيعات",
      sponsor: "",
      sponsor_ar: "شركة النموذج للتجارة",
      unsure: [],
    });
    // The name printed only in Arabic is this person's: matched to the file's Arabic name.
    expect(answer.body.name_match).toBe("same");
    expect(answer.body.checks).toEqual([]);
    expect(answer.body.staff_file).toEqual({ nationality: "Jordanian", date_of_birth: "1985-06-09" });
  });

  test("an Arabic name is matched across its usual spellings, and another person's is flagged", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Ahmed Al Sayed", name_ar: "أحمد السيّد", nationality: "Egyptian", date_of_birth: "1985-06-09" });
    answerWith(LICENCE);
    expect((await switchOn(manager)).status).toBe(200);

    // Without the hamza and the shadda, and with the father's name added: the same person.
    answerWith({ ...LICENCE, holder_name_arabic: "احمد محمد السيد" });
    const same = await read(manager, { employee_id: id, type: "driving_licence" });
    expect(same.body.name_match).toBe("same");
    expect(same.body.checks).toEqual([]);

    // A document printed in both: the Latin name decides, however the Arabic is spelt.
    answerWith({ ...LICENCE, holder_name: "AHMED ALSAYED", holder_name_arabic: "أحمد السيد" });
    expect((await read(manager, { employee_id: id, type: "driving_licence" })).body.name_match).toBe("different");
    answerWith({ ...LICENCE, holder_name: "AHMED AL SAYED", holder_name_arabic: "احمد" });
    expect((await read(manager, { employee_id: id, type: "driving_licence" })).body.name_match).toBe("same");

    // Another person's document, known only from its Arabic name.
    answerWith(LICENCE);
    const other = await read(manager, { employee_id: id, type: "driving_licence" });
    expect(other.body.name_match).toBe("different");
    expect(other.body.checks.map((c) => c.code)).toEqual(["other_name"]);
    expect(other.body.checks[0].text).toContain("عمر صالح");
    expect(other.body.staff_file).toEqual({});
  });

  test("a name printed only in Arabic on a file with no Arabic name is left for HR to check", async () => {
    answerWith(LICENCE);
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Omar Saleh" });
    expect((await switchOn(manager)).status).toBe(200);

    const answer = await read(manager, { employee_id: id, type: "driving_licence" });
    expect(answer.body.name_match).toBe("unknown");
    expect(answer.body.checks.map((c) => c.code)).toEqual(["name_not_compared"]);
    expect(answer.body.checks[0].text).toContain("printed in Arabic only: عمر صالح");
    expect(answer.body.checks[0].text).toContain("Omar Saleh's document");
    // The Arabic name is offered for the file; the site leaves the box unticked for an unknown match.
    expect(answer.body.staff_file).toEqual({ nationality: "Jordanian", date_of_birth: "1985-06-09", name_ar: "عمر صالح" });
  });
});

describe("the visa and ID kinds of document", () => {
  test("a person holds one of each kind: adding it again replaces it; certificates can be many", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager);
    const add = (fields) => {
      let call = request(app).post(`/api/hr/staff/${id}/documents`).set(as(manager));
      for (const [key, value] of Object.entries(fields)) call = call.field(key, value);
      return call;
    };
    for (const type of ["business_visa", "work_visa", "visit_visa", "residence_permit", "national_id", "health_card"]) {
      expect((await add({ type, number: `${type}-1`, expires: "2027-01-30" })).status).toBe(201);
    }
    const renewed = await add({ type: "business_visa", number: "business_visa-2", expires: "2027-07-30" });
    expect(renewed.status).toBe(201);
    const visas = renewed.body.documents.filter((d) => d.type === "business_visa");
    expect(visas).toHaveLength(1);
    expect(visas[0]).toMatchObject({ number: "business_visa-2", expires: "2027-07-30", label: "Business visa" });
    expect(renewed.body.documents.map((d) => d.label)).toEqual(
      expect.arrayContaining(["Work visa", "Visit visa", "Residence permit", "National ID", "Health card"])
    );

    await add({ type: "certificate", title: "First aid" });
    const second = await add({ type: "certificate", title: "Defensive driving" });
    expect(second.body.documents.filter((d) => d.type === "certificate")).toHaveLength(2);
    expect((await add({ type: "green_card" })).status).toBe(400);
  });

  /** What the reading service would say about a made-up e-visa: a first name only, no expiry date. */
  const EVISA = {
    readable: true,
    kind: "business_visa",
    number: "000000000001",
    holder_name: "SAMIR",
    holder_name_arabic: "سمير",
    nationality: "Lebanese",
    date_of_birth: "",
    issued: "2026-11-05",
    expires: "",
    last_entry_date: "2099-01-20",
    duration_of_stay: "60 Days",
    issuing_country: "Qatar",
    occupation: "",
    occupation_arabic: "",
    sponsor: "SAMPLE FREE ZONE AUTHORITY (00-0000-00)",
    sponsor_arabic: "",
    unsure: [],
    remark: "The e-visa system's own number is AA0000000000.",
  };

  test("a visa with a last date to enter and no expiry: the last date stands in, and HR is told", async () => {
    answerWith(EVISA);
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Samir Khoury", nationality: "Lebanese" });
    expect((await switchOn(manager)).status).toBe(200);

    const answer = await read(manager, { employee_id: id, type: "business_visa" });
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      type: "business_visa",
      number: "000000000001",
      expires: "2099-01-20",
      expires_is_last_entry: true,
      last_entry_date: "2099-01-20",
      duration_of_stay: "60 Days",
      sponsor: "SAMPLE FREE ZONE AUTHORITY (00-0000-00)",
    });
    const codes = answer.body.checks.map((c) => c.code);
    expect(codes).toEqual(["last_entry", "one_name_only"]);
    const lastEntry = answer.body.checks[0].text;
    expect(lastEntry).toContain("no expiry date");
    expect(lastEntry).toContain("20 Jan 2099");
    expect(lastEntry).toContain("may then stay 60 Days");
    // Only a first name is printed: it is not called the same person, and not offered as the Arabic name.
    expect(answer.body.name_match).toBe("partial");
    expect(answer.body.checks[1].text).toBe("Only one name is printed on the document: SAMIR. Check it is Samir Khoury's document.");
    expect(answer.body.staff_file).toEqual({});

    // A printed expiry date is kept as the expiry, with the last date to enter beside it.
    answerWith({ ...EVISA, expires: "2099-03-20", last_entry_date: "2099-01-20" });
    const both = await read(manager, { employee_id: id, type: "business_visa" });
    expect(both.body.reading).toMatchObject({ expires: "2099-03-20", expires_is_last_entry: false, last_entry_date: "2099-01-20" });
    expect(both.body.checks.map((c) => c.code)).toEqual(["one_name_only"]);

    // A last date to enter that has passed is called that, not an expiry.
    answerWith({ ...EVISA, last_entry_date: "2026-01-20", unsure: ["last_entry_date"] });
    const passed = await read(manager, { employee_id: id, type: "business_visa" });
    expect(passed.body.reading.unsure).toEqual(expect.arrayContaining(["last_entry_date", "expires"]));
    const expired = passed.body.checks.find((c) => c.code === "expired");
    expect(expired.text).toBe("The last date to enter on this visa has passed: 20 Jan 2026.");
  });

  test("one kind of visa read as another is changed with a caution; a first name alone is not the Arabic name", async () => {
    answerWith({ ...EVISA, kind: "visit_visa" });
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Samir Khoury" });
    expect((await switchOn(manager)).status).toBe(200);

    const answer = await read(manager, { employee_id: id, type: "business_visa" });
    expect(answer.body.reading.type).toBe("visit_visa");
    const kind = answer.body.checks.find((c) => c.code === "other_kind");
    expect(kind).toMatchObject({ tone: "amber", text: "This reads as a Visit visa, not a Business visa. The kind was changed to match: check which the visa says." });
    // The nationality is offered (the box starts unticked on the site); the single Arabic word is not.
    expect(answer.body.name_match).toBe("partial");
    expect(answer.body.staff_file).toEqual({ nationality: "Lebanese" });

    // The whole name in Arabic, on a file with none, is offered.
    answerWith({ ...EVISA, holder_name: "", holder_name_arabic: "سمير خوري" });
    const whole = await read(manager, { employee_id: id, type: "business_visa" });
    expect(whole.body.name_match).toBe("unknown");
    expect(whole.body.staff_file).toEqual({ nationality: "Lebanese", name_ar: "سمير خوري" });
  });
});

describe("a Qatar ID and a Qatar driving licence", () => {
  /** What the reading service would say about a made-up Qatar ID, both faces in one picture. */
  const CARD = {
    readable: true,
    kind: "qid",
    number: "00000000001",
    holder_name: "SAMPLE MIDDLE PERSON",
    holder_name_arabic: "شخص أوسط تجريبي",
    nationality: "Lebanese",
    date_of_birth: "1990-03-12",
    issued: "",
    expires: "2099-11-04",
    last_entry_date: "",
    duration_of_stay: "",
    vehicle_classes: "",
    issuing_country: "Qatar",
    occupation: "Consultant",
    occupation_arabic: "استشاري",
    sponsor: "",
    sponsor_arabic: "شركة النموذج ذ.م.م",
    unsure: [],
    remark: "The back prints passport ZZ0000000, which expires on 8 Mar 2034. Residency type: work.",
  };
  /** And about that person's made-up driving licence: it carries the same personal number. */
  const LICENCE = {
    ...CARD,
    kind: "driving_licence",
    issued: "2024-04-15",
    expires: "2099-06-09",
    vehicle_classes: "Car. Automatic only.",
    occupation: "",
    occupation_arabic: "",
    sponsor_arabic: "",
    remark: "",
  };

  test("the card's own expiry is kept, not the passport's printed on its back; a middle name does not make it another person", async () => {
    answerWith(CARD);
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Sample Person", name_ar: "شخص تجريبي", nationality: "Lebanese", date_of_birth: "1990-03-12" });
    expect((await switchOn(manager)).status).toBe(200);

    const answer = await read(manager, { employee_id: id, type: "qid" });
    expect(answer.status).toBe(200);
    expect(answer.body.reading).toMatchObject({
      type: "qid",
      number: "00000000001",
      expires: "2099-11-04",
      expires_is_last_entry: false,
      occupation: "Consultant",
      occupation_ar: "استشاري",
      sponsor: "",
      sponsor_ar: "شركة النموذج ذ.م.م",
      may_drive: "",
    });
    expect(answer.body.reading.remark).toContain("passport ZZ0000000");
    expect(answer.body.name_match).toBe("same");
    expect(answer.body.checks).toEqual([]);
    expect(answer.body.staff_file).toEqual({});
  });

  test("a licence carries the same personal number as the ID, and what it allows comes back", async () => {
    answerWith(LICENCE);
    const manager = await hrUser("manager");
    const id = await employee(manager, { name: "Sample Person" });
    expect((await switchOn(manager)).status).toBe(200);

    // Read with the kind left at QID: the kind follows the scan.
    const answer = await read(manager, { employee_id: id, type: "qid" });
    expect(answer.body.reading).toMatchObject({
      type: "driving_licence",
      number: "00000000001",
      issued: "2024-04-15",
      expires: "2099-06-09",
      may_drive: "Car. Automatic only.",
    });
    expect(answer.body.checks.map((c) => c.code)).toEqual(["other_kind"]);
    expect(answer.body.checks[0]).toMatchObject({ tone: "blue" });

    // The ID and the licence are saved with the same number: neither is refused or replaces the other.
    const add = (fields) => {
      let call = request(app).post(`/api/hr/staff/${id}/documents`).set(as(manager));
      for (const [key, value] of Object.entries(fields)) call = call.field(key, value);
      return call;
    };
    expect((await add({ type: "qid", number: "00000000001", expires: "2099-11-04" })).status).toBe(201);
    const licence = await add({ type: "driving_licence", number: "00000000001", expires: "2099-06-09", note: "May drive: Car. Automatic only." });
    expect(licence.status).toBe(201);
    const saved = licence.body.documents.filter((d) => d.number === "00000000001");
    expect(saved.map((d) => d.type).sort()).toEqual(["driving_licence", "qid"]);
    expect(saved.find((d) => d.type === "driving_licence").note).toBe("May drive: Car. Automatic only.");
  });
});

// ------------------------------------------------- the real request --
// What is sent to the reading service and how its answers are handled,
// against a made-up server on this machine. Runs where the Claude SDK is
// installed (it is skipped in a checkout whose modules predate it).

const sdkInstalled = (() => {
  try {
    require.resolve("@anthropic-ai/sdk");
    return true;
  } catch {
    return false;
  }
})();

(sdkInstalled ? describe : describe.skip)("the request to the reading service", () => {
  let server;
  let received = [];
  let reply = null;

  const message = (text, extra = {}) => ({
    status: 200,
    body: {
      id: "msg_made_up",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: text === null ? [] : [{ type: "text", text }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
      ...extra,
    },
  });
  const fault = (status, type) => ({ status, body: { type: "error", error: { type, message: "made-up fault" } } });

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        received.push({ url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") });
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.ANTHROPIC_API_KEY = "made-up-key-for-the-test";
  });

  afterAll(async () => {
    delete process.env.ANTHROPIC_BASE_URL;
    delete process.env.ANTHROPIC_API_KEY;
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    received = [];
    reader.setReader(null);
  });

  test("the scans, the instructions and the answer format are sent; the answer is read", async () => {
    reply = message(JSON.stringify(QID));
    const reading = await reader.readDocument({
      files: [
        { buffer: PNG, mimetype: "image/png" },
        { buffer: PDF, mimetype: "application/pdf" },
      ],
      expected: "QID",
    });
    expect(reading).toMatchObject({ type: "qid", number: "00000000000", expires: "2031-05-20", unsure: ["expires"] });

    expect(received).toHaveLength(1);
    const { url, headers, body } = received[0];
    expect(url).toContain("/v1/messages");
    // The key travels in the sign-in header only (which one is the SDK's choice), never in the body.
    expect([headers.authorization, headers["x-api-key"]].join(" ")).toContain("made-up-key-for-the-test");
    expect(JSON.stringify(body)).not.toContain("made-up-key-for-the-test");
    expect(headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.fallbacks).toBe("default");
    expect(body.max_tokens).toBe(16000);
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("temperature");
    expect(body.output_config.effort).toBe("medium");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.additionalProperties).toBe(false);
    expect(body.output_config.format.schema.required.sort()).toEqual(Object.keys(body.output_config.format.schema.properties).sort());
    expect(body.system).toContain("blank value is always better than a guess");
    // Both languages: the instructions for Arabic, and a place for what is printed in Arabic.
    expect(body.system).toContain("printed in Arabic, in English, or in both");
    expect(body.system).toContain("٠١٢٣٤٥٦٧٨٩");
    // Visas: the visa's own number, and a last date to enter that is not an expiry.
    expect(body.system).toContain("Hayya number");
    expect(body.system).toContain('"last_entry_date" and "duration_of_stay"');
    expect(body.output_config.format.schema.required).toEqual(expect.arrayContaining(["last_entry_date", "duration_of_stay", "vehicle_classes"]));
    // The Qatar ID and licence: the card's title, the passport details on its back, the licence's number and boxes.
    expect(body.system).toContain("State of Qatar Residency Permit");
    expect(body.system).toContain("none of these is the card's own number or expiry");
    expect(body.system).toContain("has no licence number of its own");
    expect(body.system).toContain("Only what is clearly ticked");
    expect(body.system).toContain("one picture often shows both faces of a card");
    expect(Object.keys(body.output_config.format.schema.properties)).toEqual(
      expect.arrayContaining(["holder_name_arabic", "occupation_arabic", "sponsor_arabic"])
    );

    const content = body.messages[0].content;
    expect(body.messages).toHaveLength(1);
    expect(content.map((part) => part.type)).toEqual(["text", "image", "text", "document", "text"]);
    expect(content[1].source).toEqual({ type: "base64", media_type: "image/png", data: PNG.toString("base64") });
    expect(content[3].source).toEqual({ type: "base64", media_type: "application/pdf", data: PDF.toString("base64") });
    expect(content[4].text).toContain("expects this to be: QID");
  });

  test("a declined scan, a cut-off answer and a refused key are each a clear message", async () => {
    const files = [{ buffer: PNG, mimetype: "image/png" }];

    reply = message(null, { stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: "" } });
    await expect(reader.readDocument({ files })).rejects.toMatchObject({ status: 422, code: "NOT_READ" });

    reply = message('{"readable": true, "kind": "qi', { stop_reason: "max_tokens" });
    await expect(reader.readDocument({ files })).rejects.toMatchObject({ status: 502, code: "READER_FAILED" });

    reply = message("not json");
    await expect(reader.readDocument({ files })).rejects.toMatchObject({ status: 502, code: "READER_FAILED" });

    const silent = jest.spyOn(console, "error").mockImplementation(() => {});
    reply = fault(400, "invalid_request_error");
    await expect(reader.readDocument({ files })).rejects.toMatchObject({ status: 422, code: "NOT_READ" });

    reply = fault(429, "rate_limit_error");
    await expect(reader.readDocument({ files })).rejects.toMatchObject({ status: 429, code: "READER_BUSY" });

    reply = fault(401, "authentication_error");
    await expect(reader.readDocument({ files })).rejects.toMatchObject({ status: 503, code: "READER_NOT_READY" });
    // The key is never written to the log.
    expect(JSON.stringify(silent.mock.calls)).not.toContain("made-up-key-for-the-test");
    silent.mockRestore();
  });
});
