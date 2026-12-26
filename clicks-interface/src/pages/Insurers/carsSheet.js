// Reads a list of covered cars from an Excel or CSV file, in this browser.
// The file itself is never sent: only the rows read from it are.
import * as XLSX from "xlsx";

/** Column headings we recognise, written any way people write them. */
const COLUMNS = {
  plate: ["plate", "platenumber", "plateno", "licenseplate", "licenceplate", "vehicleplate", "carplate", "registration", "regno", "رقماللوحة", "اللوحة"],
  policyNumber: ["policynumber", "policyno", "policy", "policyid", "رقمالوثيقة"],
  holderName: ["policyholder", "holdername", "name", "customername", "insured", "insuredname", "clientname", "الاسم"],
  holderPhone: ["phone", "mobile", "phonenumber", "mobilenumber", "holderphone", "contact", "tel", "الهاتف", "الجوال"],
  make: ["make", "vehiclemake", "brand", "carmake"],
  model: ["model", "vehiclemodel", "carmodel"],
  year: ["year", "vehicleyear", "modelyear"],
  vin: ["vin", "vinnumber", "chassis", "chassisnumber", "chassisno"],
  coverStart: ["coverstarts", "coverstart", "startdate", "start", "from", "inception", "inceptiondate", "policystart", "effectivedate"],
  coverEnd: ["coverends", "coverend", "enddate", "end", "to", "expiry", "expirydate", "policyend", "expirationdate"],
};

/** The headings of the file we ask for, in order. */
export const CAR_COLUMNS = [
  "Plate",
  "Policy number",
  "Policyholder",
  "Phone",
  "Make",
  "Model",
  "Year",
  "VIN",
  "Cover starts",
  "Cover ends",
];

/** The most cars sent to the server in one request. */
export const CARS_PER_REQUEST = 1000;

const keyOf = (heading) => String(heading ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

const pad = (n) => String(n).padStart(2, "0");

const DAY_MS = 24 * 60 * 60 * 1000;
/** Excel's day 0, and its last day (31 Dec 9999). */
const EXCEL_DAY_ZERO = Date.UTC(1899, 11, 30);
const EXCEL_LAST_DAY = 2958465;

/**
 * A date cell as "2026-12-31". Excel keeps a date as a count of days, which
 * is turned into a date here without any time zone; a CSV gives the text as
 * typed ("31/12/2026" or "2026-12-31"), which the server reads.
 */
function dateText(value, date1904) {
  if (value == null || value === "") return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    // Midday of the same day, so a time a few seconds off midnight still
    // lands on the day the sheet shows.
    const d = new Date(value.getTime() + DAY_MS / 2);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0 && value <= EXCEL_LAST_DAY) {
    const days = Math.floor(value) + (date1904 ? 1462 : 0);
    const d = new Date(EXCEL_DAY_ZERO + days * DAY_MS);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  return String(value).trim();
}

const textOf = (value) => String(value ?? "").trim();

/**
 * @returns {Promise<{ rows: object[], lines: number[], missingDates: boolean }>}
 * `lines[i]` is the row of the file that `rows[i]` came from (the headings
 * are row 1), so a refused car can be found in the file again.
 */
export async function readCarsFile(file) {
  const name = String(file?.name || "").toLowerCase();
  const isText = name.endsWith(".csv") || name.endsWith(".txt");
  // A CSV is read as text and kept as typed: left alone, a date written
  // day-first ("05/12/2026") would be taken for the 12th of May.
  const book = isText
    ? XLSX.read(await file.text(), { type: "string", raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet) throw new Error("The file has no sheet in it");
  const date1904 = Boolean(book.Workbook?.WBProps?.date1904);
  const table = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true, blankrows: true });
  if (table.length < 2) throw new Error("The file has no rows under its headings");

  const headings = (table[0] || []).map(keyOf);
  const at = {};
  for (const [field, names] of Object.entries(COLUMNS)) {
    const i = headings.findIndex((h) => names.includes(h));
    if (i >= 0) at[field] = i;
  }
  if (at.plate == null) {
    throw new Error("No “Plate” column was found. The first row of the file must hold the headings.");
  }

  const rows = [];
  const lines = [];
  table.slice(1).forEach((line, index) => {
    const cell = (field) => (at[field] == null || !line ? "" : line[at[field]]);
    const plate = textOf(cell("plate"));
    if (!plate && !textOf(cell("policyNumber"))) return;
    const year = textOf(cell("year"));
    rows.push({
      plate,
      policyNumber: textOf(cell("policyNumber")),
      holderName: textOf(cell("holderName")),
      holderPhone: textOf(cell("holderPhone")),
      make: textOf(cell("make")),
      model: textOf(cell("model")),
      year: year === "" || Number.isNaN(Number(year)) ? "" : Number(year),
      vin: textOf(cell("vin")),
      coverStart: dateText(cell("coverStart"), date1904),
      coverEnd: dateText(cell("coverEnd"), date1904),
    });
    lines.push(index + 2);
  });
  if (!rows.length) throw new Error("The file has no cars in it");
  return { rows, lines, missingDates: at.coverStart == null || at.coverEnd == null };
}
