// Reads a list of covered cars from an Excel or CSV file, in this browser.
// The file itself is never sent: only the rows read from it are.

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

const keyOf = (heading) => String(heading || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

const pad = (n) => String(n).padStart(2, "0");

/** A date cell as "2026-12-31": Excel gives a real date, a CSV gives text. */
function dateText(value) {
  if (value == null || value === "") return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // An Excel date has no time zone: add half a day so that a date read a
    // few seconds short of midnight still lands on the day the sheet shows.
    const d = new Date(value.getTime() + 12 * 60 * 60 * 1000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  return String(value).trim();
}

export async function readCarsFile(file) {
  const XLSX = await import("xlsx");
  const book = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true, UTC: true });
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet) throw new Error("The file has no sheet in it");
  const table = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true, blankrows: false });
  if (table.length < 2) throw new Error("The file has no rows under its headings");

  const headings = table[0].map(keyOf);
  const at = {};
  for (const [field, names] of Object.entries(COLUMNS)) {
    const i = headings.findIndex((h) => names.includes(h));
    if (i >= 0) at[field] = i;
  }
  if (at.plate == null) {
    throw new Error('No "Plate" column was found. Download the template to see the columns.');
  }

  const rows = [];
  for (const line of table.slice(1)) {
    const cell = (field) => (at[field] == null ? "" : line[at[field]]);
    const plate = String(cell("plate") ?? "").trim();
    if (!plate && !String(cell("policyNumber") ?? "").trim()) continue;
    rows.push({
      plate,
      policyNumber: String(cell("policyNumber") ?? "").trim(),
      holderName: String(cell("holderName") ?? "").trim(),
      holderPhone: String(cell("holderPhone") ?? "").trim(),
      make: String(cell("make") ?? "").trim(),
      model: String(cell("model") ?? "").trim(),
      year: cell("year") === "" ? "" : Number(cell("year")),
      vin: String(cell("vin") ?? "").trim(),
      coverStart: dateText(cell("coverStart")),
      coverEnd: dateText(cell("coverEnd")),
    });
  }
  if (!rows.length) throw new Error("The file has no cars in it");
  return { rows, missingDates: at.coverStart == null || at.coverEnd == null };
}
