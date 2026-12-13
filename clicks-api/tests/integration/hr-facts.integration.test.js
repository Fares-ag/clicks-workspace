/**
 * What the HR portal does with what it reads off documents (13 Dec 2026):
 *  - a reading saved with its document stays with that document, and only
 *    when it is a reading of the same scan; the staff file is filled from it
 *    and remembers which document each fact came from;
 *  - an employment contract's pay becomes the staff file's pay (only for an
 *    HR manager), from the day the contract's work starts;
 *  - "Needs a look": a file and its documents that say different things
 *    (name, date of birth, an older passport than the QID lists, a sponsor
 *    that is not the company, a contract's personal number or pay), looked
 *    at and left, or shown again;
 *  - the days coming up: probation (confirmed or extended), the contract's
 *    end, the last day a visit visa allows;
 *  - a person found by a QID or passport number;
 *  - letters print the person as the government papers do, and a
 *    no-objection letter says what for;
 *  - payroll warns about the papers; head office sees every country.
 * The reader itself is not called: a stand-in answers. Every person, number,
 * company and date here is made up.
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const reader = require("../../clicks-admin-api/src/services/hr/documentReader");

const { HrUser, HrEmployee, HrDocument, HrReading, HrAuditLog, HrSettings, Country } = models;

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
/** Another scan: a different file. */
const OTHER_PNG = Buffer.concat([PNG, Buffer.from([0])]);

const qatarDay = (at = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const TODAY = qatarDay();
const MONTH = TODAY.slice(0, 7);
const [YEAR, MON] = MONTH.split("-").map(Number);
const LAST_OF_MONTH = `${MONTH}-${String(new Date(Date.UTC(YEAR, MON, 0)).getUTCDate()).padStart(2, "0")}`;
/** The day n days from today. */
const dayFrom = (n) => {
  const [y, m, d] = TODAY.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const COMPANY = "Sample Roadside Company W.L.L.";

/** What the reader would say about a made-up QID. */
const qidReading = (extra = {}) => ({
  readable: true,
  kind: "qid",
  number: "29935600001",
  holder_name: "SAMPLE PERSON KUMAR",
  holder_name_arabic: "شخص تجريبي كومار",
  nationality: "Indian",
  date_of_birth: "1990-03-12",
  expires: "2031-05-20",
  issuing_country: "Qatar",
  occupation: "Technician",
  occupation_arabic: "فني",
  sponsor: "Sample Roadside Company WLL",
  passport_number: "Z1234567",
  passport_expires: "2033-02-01",
  unsure: [],
  ...extra,
});

/** What the reader would say about a made-up employment contract. */
const contractReading = ({ contract = {}, pay = {}, ...extra } = {}) => ({
  readable: true,
  kind: "contract",
  number: "WP-000000-0000001",
  holder_name: "SAMPLE PERSON KUMAR",
  nationality: "Indian",
  issued: "2026-03-10",
  expires: "2028-03-14",
  occupation: "Driver",
  occupation_arabic: "سائق",
  sponsor: COMPANY,
  unsure: [],
  contract: {
    start_date: "2026-03-15",
    term_months: 24,
    end_date: "2028-03-14",
    probation_months: 3,
    probation_end: "2026-06-14",
    id_number: "29935600001",
    pay: {
      currency: "QAR",
      basic: 4500,
      allowances: [
        { name: "Food", amount: 700 },
        { name: "Transport", amount: 300 },
      ],
      total: 5500,
      adds_up: true,
      unsure: [],
      ...pay,
    },
    unsure: [],
    ...contract,
  },
  ...extra,
});

let app;
let seq = 0;
let answer = null;

async function hrUser(role = "manager", countryCode = "QA") {
  seq += 1;
  return HrUser.create({
    name: `${role} ${seq}`,
    email: `hr-facts-${role}-${seq}@test.local`,
    password: bcrypt.hashSync("hr-facts-pass-1", 4),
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
    .send({ name: "Sample Person Kumar", start_date: "2023-01-01", ...body });
  expect(made.status).toBe(201);
  return made.body.staff.id;
}

const switchOn = (manager) => request(app).put("/api/hr/settings").set(as(manager)).send({ document_reading: { on: true } });

const setCompany = (manager) =>
  request(app)
    .put("/api/hr/settings")
    .set(as(manager))
    .send({ company: { legal_name: COMPANY, registration_no: "000000", address_lines: ["Sample Street", "Doha, Qatar"] }, signatory: { name: "Sample Signatory", title: "Manager" } });

/** Reads a scan as the HR site does: the reader answers `reading`. */
async function readScan(user, id, type, reading, picture = PNG) {
  answer = reading;
  const read = await request(app)
    .post("/api/hr/documents/read")
    .set(as(user))
    .field("employee_id", id)
    .field("type", type)
    .attach("front", picture, { filename: "front.png", contentType: "image/png" });
  expect(read.status).toBe(200);
  return read.body;
}

/** Saves a document as the HR site does, with these form fields and this scan. */
function saveDocument(user, id, fields, picture = PNG) {
  let call = request(app).post(`/api/hr/staff/${id}/documents`).set(as(user));
  for (const [key, value] of Object.entries(fields)) call = call.field(key, value);
  if (picture) call = call.attach("front", picture, { filename: "front.png", contentType: "image/png" });
  return call;
}

/** Reads a scan, then saves it with its reading: what HR does when it accepts what was read. */
async function readAndSave(user, id, type, reading, fields = {}) {
  const read = await readScan(user, id, type, reading);
  const saved = await saveDocument(user, id, { type, number: read.reading.number, reading_id: read.reading_id, ...fields });
  expect(saved.status).toBe(201);
  return saved.body;
}

const checksOf = async (user, id) => (await request(app).get(`/api/hr/staff/${id}`).set(as(user))).body.checks;
const keys = (issues) => issues.map((issue) => issue.key);

beforeAll(async () => {
  await connectTestDb();
  process.env.HR_TWO_STEP = "optional";
  delete process.env.ANTHROPIC_API_KEY;
  reader.setReader(async () => answer);
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  reader.setReader(null);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  registry.clearCountryCache();
  answer = null;
});

describe("a reading saved with its document", () => {
  test("stays with the document, fills the file and notes where each fact came from", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager);

    const read = await readScan(manager, id, "qid", qidReading());
    expect(read.reading_id).toMatch(/^[0-9a-f]{36}$/);
    expect(await HrDocument.countDocuments({})).toBe(0);

    const saved = await saveDocument(manager, id, { type: "qid", number: "29935600001", expires: "2031-05-20", reading_id: read.reading_id, fill: "1" });
    expect(saved.status).toBe(201);
    expect(saved.body.filled.sort()).toEqual(["date_of_birth", "name_ar", "nationality"]);

    const doc = await HrDocument.findOne({ type: "qid" }).lean();
    expect(doc.read.by).toBe(manager.name);
    expect(doc.read.fields).toMatchObject({ number: "29935600001", passport_number: "Z1234567", sponsor: "Sample Roadside Company WLL" });

    const file = (await request(app).get(`/api/hr/staff/${id}`).set(as(manager))).body.staff;
    expect(file).toMatchObject({ nationality: "Indian", date_of_birth: "1990-03-12", name_ar: "شخص تجريبي كومار" });
    expect(file.sources.nationality).toMatchObject({ type: "qid", label: "QID", document_id: String(doc._id), at: TODAY });
    expect(await HrAuditLog.countDocuments({ action: "staff.filled_from_document" })).toBe(1);

    // A reading is used once.
    expect(await HrReading.countDocuments({})).toBe(0);

    // Typing a fact over the one from the document forgets where it came from.
    await request(app).patch(`/api/hr/staff/${id}`).set(as(manager)).send({ nationality: "Sri Lankan" });
    const typed = (await request(app).get(`/api/hr/staff/${id}`).set(as(manager))).body.staff;
    expect(typed.sources.nationality).toBeUndefined();
    expect(typed.sources.date_of_birth).toMatchObject({ type: "qid" });
  });

  test("a reading of another scan, another person or another kind is not kept", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager);
    const other = await employee(manager, { name: "Another Sample" });

    // Read one scan, save another.
    let read = await readScan(manager, id, "qid", qidReading());
    let saved = await saveDocument(manager, id, { type: "qid", number: "29935600001", reading_id: read.reading_id, fill: "1" }, OTHER_PNG);
    expect(saved.status).toBe(201);
    expect(saved.body.filled).toEqual([]);
    expect((await HrDocument.findOne({ type: "qid" }).lean()).read).toBeNull();

    // Read for one person, save on another's file.
    read = await readScan(manager, id, "qid", qidReading());
    saved = await saveDocument(manager, other, { type: "qid", number: "29935600001", reading_id: read.reading_id, fill: "1" });
    expect(saved.body.filled).toEqual([]);
    expect((await HrDocument.findOne({ employee: other, type: "qid" }).lean()).read).toBeNull();

    // A QID's reading saved as a passport.
    read = await readScan(manager, id, "qid", qidReading());
    saved = await saveDocument(manager, id, { type: "passport", number: "Z1234567", reading_id: read.reading_id });
    expect((await HrDocument.findOne({ employee: id, type: "passport" }).lean()).read).toBeNull();

    // A reading in another person's name fills nothing, even when it is kept.
    read = await readScan(manager, id, "qid", qidReading({ holder_name: "DIFFERENT NAME ENTIRELY", holder_name_arabic: "" }));
    saved = await saveDocument(manager, id, { type: "qid", number: "29935600001", reading_id: read.reading_id, fill: "1" });
    expect(saved.body.filled).toEqual([]);
    expect((await request(app).get(`/api/hr/staff/${id}`).set(as(manager))).body.staff.nationality).toBe("");
  });

  test("a scan already on file, read again and saved without a new upload, keeps its reading", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager);
    const first = await saveDocument(manager, id, { type: "qid", number: "29935600001" });
    const docId = first.body.documents.find((d) => d.type === "qid").id;

    answer = qidReading();
    const read = await request(app).post("/api/hr/documents/read").set(as(manager)).send({ employee_id: id, document_id: docId, type: "qid" });
    expect(read.status).toBe(200);
    const updated = await request(app).patch(`/api/hr/documents/${docId}`).set(as(manager)).field("reading_id", read.body.reading_id).field("fill", "1");
    expect(updated.status).toBe(200);
    expect(updated.body.filled).toContain("nationality");
    expect((await HrDocument.findById(docId).lean()).read.fields.number).toBe("29935600001");

    // A new scan put in its place without being read loses the old reading.
    await request(app).patch(`/api/hr/documents/${docId}`).set(as(manager)).attach("front", OTHER_PNG, { filename: "front.png", contentType: "image/png" });
    expect((await HrDocument.findById(docId).lean()).read).toBeNull();
  });
});

describe("only a QID is kept as a front and a back", () => {
  test("any other document is one file, which replaces a back from before", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager);
    const upload = (type, files, extra = {}) => {
      let call = request(app).post(`/api/hr/staff/${id}/documents`).set(as(manager)).field("type", type);
      for (const [key, value] of Object.entries(extra)) call = call.field(key, value);
      for (const [side, picture] of Object.entries(files)) call = call.attach(side, picture, { filename: `${side}.png`, contentType: "image/png" });
      return call;
    };

    expect((await upload("qid", { front: PNG, back: OTHER_PNG })).status).toBe(201);
    const qid = await HrDocument.findOne({ type: "qid" }).lean();
    expect(qid.front).toBeTruthy();
    expect(qid.back).toBeTruthy();

    // A licence sent with a back keeps only its one file.
    expect((await upload("driving_licence", { front: PNG, back: OTHER_PNG })).status).toBe(201);
    let licence = await HrDocument.findOne({ type: "driving_licence" }).lean();
    expect(licence.front).toBeTruthy();
    expect(licence.back).toBeNull();
    expect(licence.bothSides).toBe(false);

    // A file sent as the back alone is the document's file.
    expect((await upload("passport", { back: PNG })).status).toBe(201);
    const passport = await HrDocument.findOne({ type: "passport" }).lean();
    expect(passport.front).toBeTruthy();
    expect(passport.back).toBeNull();

    // A licence saved before with a back: a new file replaces both.
    await HrDocument.updateOne({ _id: licence._id }, { $set: { back: qid.back } });
    expect((await upload("driving_licence", { front: OTHER_PNG })).status).toBe(201);
    licence = await HrDocument.findOne({ type: "driving_licence" }).lean();
    expect(licence.back).toBeNull();
  });
});

describe("an employment contract's pay becomes the staff file's pay", () => {
  test("for a file with no pay, from the day work starts, and only when an HR manager saves it", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    await switchOn(manager);
    const id = await employee(manager, { start_date: "2026-03-15" });

    // An officer saves the contract: the file is filled, the pay is not set.
    const byOfficer = await readAndSave(officer, id, "contract", contractReading(), { fill: "1", set_pay: "1" });
    expect(byOfficer.pay).toBeNull();
    expect(byOfficer.filled).toEqual(expect.arrayContaining(["contract_end", "probation_end", "job_title", "job_title_ar", "nationality"]));
    expect((await request(app).get(`/api/hr/staff/${id}/pay`).set(as(manager))).body.history).toHaveLength(0);

    // The manager reads it again and saves it: the pay goes on the file.
    const read = await readScan(manager, id, "contract", contractReading());
    expect(read.pay_offer).toMatchObject({ effective_from: "2026-03-15", basic: 4500, total: 5500, replaces: null });
    const byManager = await saveDocument(manager, id, { type: "contract", reading_id: read.reading_id, set_pay: "1" });
    expect(byManager.body.pay).toMatchObject({ effective_from: "2026-03-15", basic: 4500, total: 5500, by: manager.name });
    expect(byManager.body.pay.note).toMatch(/^From the employment contract read on /);
    expect(byManager.body.pay.allowances).toEqual([
      { name: "Food", amount: 700 },
      { name: "Transport", amount: 300 },
    ]);

    // The pay is the contract's: nothing to look at.
    expect(keys((await checksOf(manager, id)).open)).not.toContain("pay:contract");
  });

  test("a new contract on new terms replaces older pay; one older than the pay on file does not", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager, { start_date: "2024-01-01" });
    await request(app).post(`/api/hr/staff/${id}/pay`).set(as(manager)).send({ effective_from: "2024-01-01", basic: 3000 });

    const read = await readScan(manager, id, "contract", contractReading());
    expect(read.pay_offer).toMatchObject({ effective_from: "2026-03-15", basic: 4500, replaces: { effective_from: "2024-01-01", basic: 3000, total: 3000 } });
    const saved = await saveDocument(manager, id, { type: "contract", reading_id: read.reading_id, set_pay: "1" });
    expect(saved.body.pay).toMatchObject({ effective_from: "2026-03-15", basic: 4500 });
    const history = (await request(app).get(`/api/hr/staff/${id}/pay`).set(as(manager))).body.history;
    expect(history.map((row) => row.effective_from).sort()).toEqual(["2024-01-01", "2026-03-15"]);

    // A contract that started before the latest pay is not offered.
    const older = await readScan(manager, id, "contract", contractReading({ contract: { start_date: "2025-01-01" } }));
    expect(older.pay_offer).toBeNull();
    // Nor is one whose pay lines do not add up, or that was hard to read.
    const wrong = await readScan(manager, id, "contract", contractReading({ contract: { start_date: TODAY }, pay: { adds_up: false } }));
    expect(wrong.pay_offer).toBeNull();
  });

  test("pay that is not the contract's is shown to those who see pay, and payroll warns about it", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    await switchOn(manager);
    const id = await employee(manager, { start_date: "2026-03-15" });
    await readAndSave(manager, id, "contract", contractReading(), { set_pay: "1" });
    await request(app).post(`/api/hr/staff/${id}/pay`).set(as(manager)).send({ effective_from: `${MONTH}-01`, basic: 5000 });

    const seen = (await checksOf(manager, id)).open.find((issue) => issue.key === "pay:contract");
    expect(seen).toMatchObject({ tone: "amber", pay: true });
    expect(seen.text).toContain("5,500 a month (basic 4,500)");
    expect(await HrAuditLog.countDocuments({ action: "pay.compared_with_contract" })).toBeGreaterThan(0);
    // An officer does not see pay.
    expect(keys((await checksOf(officer, id)).open)).not.toContain("pay:contract");
    const list = await request(app).get("/api/hr/checks").set(as(officer));
    expect(list.body.can_see_pay).toBe(false);
    expect(list.body.people.flatMap((p) => keys(p.open))).not.toContain("pay:contract");

    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    expect(run.status).toBe(201);
    const slip = run.body.people.find((p) => p.employee_id === id);
    expect(slip.warnings).toContain("The pay on file is not the employment contract's: see Needs a look");
  });
});

describe("Needs a look", () => {
  test("what the documents say that the file does not, looked at and left, or shown again", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    await switchOn(manager);
    await setCompany(manager);
    const id = await employee(manager, { date_of_birth: "1991-01-01", nationality: "Indian" });

    await readAndSave(officer, id, "qid", qidReading({ sponsor: "Other Trading W.L.L." }), { expires: "2031-05-20" });
    await saveDocument(officer, id, { type: "passport", number: "Z1111111", expires: "2028-01-01" }, null);
    await readAndSave(officer, id, "contract", contractReading({ contract: { id_number: "29935600009" } }));

    const checks = await checksOf(officer, id);
    expect(keys(checks.open)).toEqual(expect.arrayContaining(["birth:qid", "sponsor", "passport:old", "qid:contract", "contract:start"]));
    const birth = checks.open.find((issue) => issue.key === "birth:qid");
    expect(birth.text).toBe("The QID read on " + new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${TODAY}T00:00:00Z`)) + " gives the date of birth as 12 Mar 1990. The staff file says 1 Jan 1991.");
    expect(checks.open.find((issue) => issue.key === "passport:old").text).toContain("Z1234567");
    expect(checks.open.find((issue) => issue.key === "sponsor").text).toContain("Other Trading W.L.L.");

    // The same company printed another way is not another sponsor.
    await readAndSave(officer, id, "qid", qidReading({ sponsor: "SAMPLE ROADSIDE CO. WLL" }));
    expect(keys((await checksOf(officer, id)).open)).not.toContain("sponsor");

    // Looked at and left as it is, with a note: it moves to "Looked at".
    const stale = await request(app).post(`/api/hr/staff/${id}/checks`).set(as(officer)).send({ key: "birth:qid", sig: "something else" });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("CHANGED");
    const looked = await request(app).post(`/api/hr/staff/${id}/checks`).set(as(officer)).send({ key: "birth:qid", sig: birth.sig, note: "The card is wrong" });
    expect(looked.status).toBe(200);
    expect(keys(looked.body.checks.open)).not.toContain("birth:qid");
    expect(looked.body.checks.seen.find((issue) => issue.key === "birth:qid").looked).toMatchObject({ by: officer.name, note: "The card is wrong" });

    // Shown again when the values change, and when HR undoes it.
    await request(app).patch(`/api/hr/staff/${id}`).set(as(manager)).send({ date_of_birth: "1992-02-02" });
    expect(keys((await checksOf(officer, id)).open)).toContain("birth:qid");
    await request(app).patch(`/api/hr/staff/${id}`).set(as(manager)).send({ date_of_birth: "1991-01-01" });
    expect(keys((await checksOf(officer, id)).open)).not.toContain("birth:qid");
    await request(app).post(`/api/hr/staff/${id}/checks`).set(as(officer)).send({ key: "birth:qid", undo: true });
    expect(keys((await checksOf(officer, id)).open)).toContain("birth:qid");

    // Fixing the file ends it.
    await request(app).patch(`/api/hr/staff/${id}`).set(as(manager)).send({ date_of_birth: "1990-03-12" });
    expect(keys((await checksOf(officer, id)).open)).not.toContain("birth:qid");

    // The list and the home page count them.
    const list = await request(app).get("/api/hr/checks").set(as(officer));
    expect(list.body.people.map((p) => p.id)).toEqual([id]);
    expect(list.body.counts.people).toBe(1);
    const home = await request(app).get("/api/hr/home").set(as(officer));
    expect(home.body.counts.needs_look).toBe(list.body.counts.open);
  });

  test("a value the reader was unsure of is not held against the file", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager, { date_of_birth: "1991-01-01", nationality: "Nepali" });
    await readAndSave(manager, id, "qid", qidReading({ unsure: ["date_of_birth", "nationality"] }));
    const open = keys((await checksOf(manager, id)).open);
    expect(open).not.toContain("birth:qid");
    expect(open).not.toContain("nationality:qid");
  });

  test("the QID lists a passport the file does not have", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager);
    await readAndSave(manager, id, "qid", qidReading());
    const missing = (await checksOf(manager, id)).open.find((issue) => issue.key === "passport:missing");
    expect(missing).toMatchObject({ tone: "blue" });
    expect(missing.text).toContain("Z1234567");

    // A passport newer than the one the QID lists: the QID has to catch up.
    await saveDocument(manager, id, { type: "passport", number: "Z9999999", expires: "2036-01-01" }, null);
    expect(keys((await checksOf(manager, id)).open)).toContain("passport:qid_old");
  });
});

describe("the days coming up", () => {
  test("probation: confirmed, or extended to a later day within a year of the start", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    const id = await employee(manager, { start_date: dayFrom(-80), probation_end: dayFrom(10), contract_type: "fixed", contract_end: dayFrom(45) });

    const before = await checksOf(officer, id);
    expect(before.deadlines.find((d) => d.key === "probation")).toMatchObject({ day: dayFrom(10), days_left: 10, tone: "amber", action: "probation" });
    expect(before.deadlines.find((d) => d.key === "contract_end")).toMatchObject({ day: dayFrom(45), tone: "blue" });

    const decide = (body) => request(app).post(`/api/hr/staff/${id}/probation`).set(as(officer)).send(body);
    expect((await decide({ outcome: "maybe" })).status).toBe(400);
    expect((await decide({ outcome: "extended", until: dayFrom(5) })).body.code).toBe("BAD_DATE");
    expect((await decide({ outcome: "extended", until: dayFrom(300) })).body.code).toBe("TOO_LONG");

    const extended = await decide({ outcome: "extended", until: dayFrom(40), note: "More time on the night shift" });
    expect(extended.status).toBe(200);
    expect(extended.body.staff).toMatchObject({ probation_end: dayFrom(40) });
    expect(extended.body.staff.probation_decision).toMatchObject({ outcome: "extended", end: dayFrom(10), by: officer.name });
    // The new end is more than 30 days away: nothing to do yet.
    expect(keys(extended.body.checks.deadlines)).not.toContain("probation");
    expect(await HrAuditLog.countDocuments({ action: "probation.decided" })).toBe(1);

    // A probation that has ended is red until it is decided.
    const late = await employee(manager, { name: "Late Decision", start_date: dayFrom(-100), probation_end: dayFrom(-5) });
    expect((await checksOf(officer, late)).deadlines.find((d) => d.key === "probation")).toMatchObject({ tone: "red", days_left: -5 });
    const passed = await request(app).post(`/api/hr/staff/${late}/probation`).set(as(officer)).send({ outcome: "passed" });
    expect(keys(passed.body.checks.deadlines)).not.toContain("probation");

    // The home page lists what is coming up.
    const home = await request(app).get("/api/hr/home").set(as(officer));
    expect(home.body.coming_up.map((d) => d.key)).toContain("contract_end");
  });

  test("a visit visa: the last day the person may stay, from the last day to enter and the length of stay", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager);
    await readAndSave(manager, id, "visit_visa", {
      readable: true,
      kind: "visit_visa",
      number: "000000001",
      holder_name: "SAMPLE PERSON KUMAR",
      last_entry_date: dayFrom(-10),
      duration_of_stay: "30 Days",
      unsure: [],
    });
    const leave = (await checksOf(manager, id)).deadlines.find((d) => d.key === "leave_by:visit_visa");
    expect(leave).toMatchObject({ day: dayFrom(19), days_left: 19, tone: "amber" });

    // With a QID, the visa no longer sets the day.
    await saveDocument(manager, id, { type: "qid", number: "29935600001" }, null);
    expect(keys((await checksOf(manager, id)).deadlines)).not.toContain("leave_by:visit_visa");
  });

  test("a passport that runs out before the QID", async () => {
    const manager = await hrUser("manager");
    const id = await employee(manager);
    await saveDocument(manager, id, { type: "qid", number: "29935600001", expires: dayFrom(150) }, null);
    await saveDocument(manager, id, { type: "passport", number: "Z1234567", expires: dayFrom(100) }, null);
    const due = (await checksOf(manager, id)).deadlines.find((d) => d.key === "passport_before_qid");
    expect(due).toMatchObject({ day: dayFrom(100), tone: "blue" });
    expect(due.text).toMatch(/before the QID/);
  });
});

describe("finding a person by a number on their papers", () => {
  test("a QID or passport number, typed or read off a scan, with or without spaces", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    const id = await employee(manager);
    await employee(manager, { name: "Someone Else" });
    await readAndSave(manager, id, "qid", qidReading());

    const find = async (q) => (await request(app).get("/api/hr/staff").query({ q }).set(as(manager))).body.staff.map((s) => s.id);
    expect(await find("29935600001")).toEqual([id]);
    expect(await find("2993 5600 001")).toEqual([id]);
    // The passport number the QID's back lists.
    expect(await find("z1234567")).toEqual([id]);
    // Too short to be a number on a paper.
    expect(await find("299")).toEqual([]);
  });
});

describe("letters print the person as the government papers do", () => {
  test("a no-objection letter: the name, Arabic name, QID and passport numbers and job title off the QID", async () => {
    const manager = await hrUser("manager");
    const officer = await hrUser("officer");
    await switchOn(manager);
    await setCompany(manager);
    const id = await employee(manager, { name: "Sample Kumar", job_title: "Field technician" });
    await readAndSave(manager, id, "qid", qidReading());
    await saveDocument(manager, id, { type: "passport", number: "Z1234567", expires: "2033-02-01" }, null);

    const ask = (body) => request(app).post(`/api/hr/staff/${id}/letters`).set(as(officer)).send({ type: "no_objection", ...body });
    expect((await ask({})).body.code).toBe("MISSING");
    const issued = await ask({ purpose: "a visit visa for the employee's family", addressed_to: "Whom it may concern" });
    expect(issued.status).toBe(201);
    expect(issued.body.letter.ref_no).toMatch(new RegExp(`^NO-QA-${TODAY.slice(0, 4)}-0001$`));
    expect(issued.body.letter.data).toMatchObject({
      purpose: "a visit visa for the employee's family",
      employee: {
        name: "Sample Person Kumar",
        name_ar: "شخص تجريبي كومار",
        nationality: "Indian",
        qid: "29935600001",
        passport: "Z1234567",
        job_title: "Technician",
        job_title_ar: "فني",
      },
    });
  });

  test("what was not read surely is the staff file's", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    await setCompany(manager);
    const id = await employee(manager, { name: "Sample Kumar", job_title: "Field technician" });
    await readAndSave(manager, id, "qid", qidReading({ unsure: ["holder_name", "occupation"] }));
    const issued = await request(app).post(`/api/hr/staff/${id}/letters`).set(as(manager)).send({ type: "employment_certificate" });
    expect(issued.body.letter.data.employee).toMatchObject({ name: "Sample Kumar", job_title: "Field technician", qid: "29935600001", passport: "Z1234567" });
  });
});

describe("payroll warns about the papers", () => {
  test("a QID number the bank turns down or that is not the card's, a QID running out, another sponsor", async () => {
    const manager = await hrUser("manager");
    await switchOn(manager);
    await setCompany(manager);
    const id = await employee(manager);
    await request(app).post(`/api/hr/staff/${id}/pay`).set(as(manager)).send({ effective_from: "2023-01-01", basic: 3000 });
    // The typed number is one digit short of the card's.
    await readAndSave(manager, id, "qid", qidReading({ sponsor: "Other Trading W.L.L." }), { number: "2993560000", expires: LAST_OF_MONTH });

    const run = await request(app).post("/api/hr/payroll/runs").set(as(manager)).send({ month: MONTH });
    expect(run.status).toBe(201);
    const warnings = run.body.people.find((p) => p.employee_id === id).warnings;
    expect(warnings).toEqual(
      expect.arrayContaining([
        "The QID number on file is not 11 digits: the bank turns the salary line down",
        "The QID number on file is not the one on the card's scan",
        "The QID names another sponsor, not the company",
      ])
    );
    expect(warnings.some((w) => /^The QID expires on /.test(w))).toBe(true);

    // HR looked at the sponsor and left it: payroll no longer repeats it.
    const sponsor = (await checksOf(manager, id)).open.find((issue) => issue.key === "sponsor");
    await request(app).post(`/api/hr/staff/${id}/checks`).set(as(manager)).send({ key: "sponsor", sig: sponsor.sig, note: "On loan, paid by us" });
    const again = await request(app).post(`/api/hr/payroll/runs/${run.body.run.id}/recalculate`).set(as(manager));
    expect(again.body.people.find((p) => p.employee_id === id).warnings).not.toContain("The QID names another sponsor, not the company");
  });
});

describe("head office", () => {
  test("sees every active country at a glance, with no names and no pay", async () => {
    await registry.seedStagingMarkets();
    await Country.updateOne({ code: "EG" }, { $set: { active: true } });
    registry.clearCountryCache();
    const manager = await hrUser("manager");
    const headOffice = await hrUser("head_office");
    await employee(manager, { nationality: "Indian", contract_type: "fixed", contract_end: dayFrom(20) });
    await employee(manager, { name: "No Nationality Yet" });

    expect((await request(app).get("/api/hr/overview").set(as(manager))).status).toBe(403);
    const seen = await request(app).get("/api/hr/overview").set(as(headOffice));
    expect(seen.status).toBe(200);
    const qatar = seen.body.countries.find((c) => c.code === "QA");
    expect(qatar).toMatchObject({ staff: 2, contracts_ending: 1 });
    expect(qatar.nationalities).toEqual([
      { name: "Indian", count: 1 },
      { name: "Not on file", count: 1 },
    ]);
    expect(seen.body.countries.find((c) => c.code === "EG")).toMatchObject({ staff: 0 });
    expect(JSON.stringify(seen.body)).not.toContain("No Nationality Yet");
    expect(await HrAuditLog.countDocuments({ action: "overview.viewed" })).toBe(1);
    // Looking does not create settings for a country that has none.
    expect(await HrSettings.countDocuments({ countryCode: "EG" })).toBe(0);
    expect(await HrEmployee.countDocuments({})).toBe(2);
  });
});
