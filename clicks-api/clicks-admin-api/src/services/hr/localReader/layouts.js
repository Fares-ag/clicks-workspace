/**
 * What is printed where, on the documents HR files most: the Qatar ID, the
 * Qatar driving licence, the entry e-visa and a passport's photo page; and a
 * careful best effort on any other document that labels its values.
 *
 * The reading works on "rows": the words of the page grouped by the line
 * they sit on, each with its place. A value is found by its label. Every
 * value that matters is then read a second time on its own (a cut-out
 * holding only the characters it can hold), and checked against whatever
 * else the document says about it: a barcode, a second printing, the check
 * digits of a passport, the year of birth inside a Qatar ID number. A value
 * that passes is returned; one read two ways is returned marked "unsure";
 * one that cannot be made out is left empty. Nothing is guessed.
 */
const { ARABIC, western, digitsOf, arabicKey, distance, isArabic, parseDate, longDay, transliterates } = require("./text");
const countries = require("./countries");

// ---------------------------------------------------------------- rows --

const strip = (text) => String(text || "").replace(/^[\s:.,;|'"`()[\]{}*_~-]+|[\s:.,;|'"`()[\]{}*_~-]+$/g, "");
const union = (words) => ({
  x0: Math.min(...words.map((w) => w.x0)),
  y0: Math.min(...words.map((w) => w.y0)),
  x1: Math.max(...words.map((w) => w.x1)),
  y1: Math.max(...words.map((w) => w.y1)),
});

/** The first row holding a label, and the label: { row, label }. */
function labelled(doc, test, not) {
  for (const row of doc.rows) {
    if (not && not(row)) continue;
    const label = test(row);
    if (label) return { row, label };
  }
  return null;
}

/** The first word of a row (or run of up to `most` words, three unless said) that matches a pattern. */
function latinLabel(row, pattern, most = 3) {
  for (let i = 0; i < row.words.length; i += 1) {
    for (let span = 1; span <= most && i + span <= row.words.length; span += 1) {
      const run = row.words.slice(i, i + span);
      if (pattern.test(run.map((w) => w.text).join(" "))) return { ...union(run), first: i, last: i + span - 1, arabic: false };
    }
  }
  return null;
}

/** The word of a row that is an Arabic label, whatever the scan made of a letter or two. */
function arabicLabel(row, ...labels) {
  for (let i = 0; i < row.words.length; i += 1) {
    const word = strip(row.words[i].text);
    if (ARABIC.test(word) && labels.some((label) => isArabic(word, label))) {
      const w = row.words[i];
      return { x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, first: i, last: i, arabic: true };
    }
  }
  return null;
}

const says = (pattern, most = 3) => (row) => latinLabel(row, pattern, most);
const saysArabic = (...labels) => (row) => arabicLabel(row, ...labels);
const either = (...tests) => (row) => {
  for (const test of tests) {
    const hit = test(row);
    if (hit) return hit;
  }
  return null;
};

/** The words of a row on the value's side of its label: after a Latin label, before an Arabic one. */
function beside(row, label) {
  if (!label) return row.words;
  return label.arabic
    ? row.words.filter((w) => w.x1 <= label.x0 + 2).sort((a, b) => b.x1 - a.x1)
    : row.words.filter((w) => w.x0 >= label.x1 - 2).sort((a, b) => a.x0 - b.x0);
}

/** Rows level with a label but not its own: where a value sits when its label wraps over two lines. */
function level(doc, hit, reach = 1.3) {
  const cy = (hit.label.y0 + hit.label.y1) / 2;
  return doc.rows
    .filter((row) => row.page === hit.row.page && row !== hit.row && Math.abs(row.cy - cy) <= hit.row.h * reach)
    .sort((a, b) => a.cy - b.cy);
}

/** The words printed under a label, in its column: where a value sits on a document that prints labels above values. */
function under(doc, hit) {
  const { row, label } = hit;
  const h = row.h;
  const below = doc.rows
    .filter((r) => r.page === row.page && r.cy > label.y1 && r.cy - label.y1 <= h * 3)
    .sort((a, b) => a.cy - b.cy);
  for (const r of below) {
    const words = label.arabic
      ? r.words.filter((w) => w.x1 <= label.x1 + h * 1.5 && w.x1 >= label.x1 - h * 16).sort((a, b) => b.x1 - a.x1)
      : r.words.filter((w) => w.x0 >= label.x0 - h * 1.5 && w.x0 <= label.x0 + h * 16).sort((a, b) => a.x0 - b.x0);
    if (!words.length) continue;
    // The value starts under the label, and runs until a wide gap.
    const first = words[0];
    if (label.arabic ? label.x1 - first.x1 > h * 4 : first.x0 - label.x0 > h * 4) continue;
    const run = [first];
    for (const word of words.slice(1)) {
      const last = run[run.length - 1];
      const gap = label.arabic ? last.x0 - word.x1 : word.x0 - last.x1;
      if (gap > r.h * 2.2) break;
      run.push(word);
    }
    return { row: r, words: run };
  }
  return null;
}

// --------------------------------------------------------------- values --

/**
 * A value read more than once: on the page, then alone, at up to three sizes.
 * Sure as soon as two readings say the same.
 */
async function twice(doc, row, words, charset, clean) {
  if (!words.length) return { value: "", sure: false };
  const first = clean(words.map((w) => w.text).join(" "));
  if (doc.exact(row, words)) return { value: first, sure: Boolean(first) };
  const seen = first ? [first] : [];
  for (const tall of [96, 64, 128]) {
    const again = clean(await doc.reread(row, union(words), charset, { tall }));
    if (again && seen.includes(again)) return { value: again, sure: true };
    if (again) seen.push(again);
  }
  return { value: "", sure: false, first, second: seen.find((value) => value !== first) || "" };
}

/** A date among words: the first that is a real date. Read two ways, it is kept but marked unsure. */
async function dateAmong(doc, row, words) {
  for (const word of words) {
    if (digitsOf(word.text).length < 6) continue;
    const read = await twice(doc, row, [word], "digits", parseDate);
    if (read.sure) return read;
    const day = read.second || read.first;
    if (day) return { value: day, sure: false };
  }
  return { value: "", sure: false };
}

/**
 * The date a label names. On the label's own row first; then, where the
 * layout calls for it, level with a label that wraps ("wrap") or under a
 * label printed above its value ("below").
 */
async function dateFor(doc, hit, { wrap = false, below = false } = {}) {
  if (!hit) return { value: "", sure: false };
  let read = await dateAmong(doc, hit.row, beside(hit.row, hit.label));
  if (!read.value && wrap) {
    for (const row of level(doc, hit)) {
      read = await dateAmong(doc, row, beside(row, hit.label));
      if (read.value) break;
    }
  }
  if (!read.value && below) {
    const found = under(doc, hit);
    if (found) read = await dateAmong(doc, found.row, found.words);
  }
  return read;
}

/** A run of digits of a given length on a row. */
async function digitsOn(doc, row, lengths, words = row.words) {
  for (const word of words) {
    if (!lengths.includes(digitsOf(word.text).length) || /[A-Za-z]{3}/.test(word.text)) continue;
    const read = await twice(doc, row, [word], "digits", digitsOf);
    if (read.sure) return read;
    const value = [read.second, read.first].find((v) => v && lengths.includes(v.length));
    if (value) return { value, sure: false };
  }
  return { value: "", sure: false };
}

/** A number of letters and digits (a visa or passport number): the first such word among these. */
async function codeAmong(doc, row, words, pattern = /^[A-Z0-9][A-Z0-9-]{4,19}$/) {
  const clean = (text) => strip(String(text || "").toUpperCase().replace(/\s+/g, ""));
  for (const word of words) {
    const text = clean(word.text);
    if (!pattern.test(text) || !/\d{3}/.test(text)) continue;
    const read = await twice(doc, row, [word], "alnum", clean);
    if (read.sure) return read;
    return { value: read.first || read.second, sure: false };
  }
  return { value: "", sure: false };
}

const isNameWord = (text) => /^[A-Za-z][A-Za-z'-]{1,}$/.test(text);
const cleanName = (text) =>
  String(text || "")
    .toUpperCase()
    .replace(/[^A-Z' -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** A name in Latin letters: these words, as far as they are words of a name. */
async function latinName(doc, row, candidates) {
  const words = [];
  for (const word of candidates) {
    const text = strip(word.text);
    if (!text) continue;
    if (!isNameWord(text)) break;
    words.push({ ...word, text });
  }
  const read = await twice(doc, row, words, "latin", cleanName);
  if (read.sure) return read;
  // Read two ways: the page's own reading is kept when every word of it was read with confidence.
  const confident = words.length && words.every((w) => w.conf >= 85);
  return { value: confident ? read.first : read.second || read.first || "", sure: false };
}

const arabicText = (text) =>
  western(text)
    .replace(/[^ء-ي.\s]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");

const arabicTokens = (text) =>
  arabicText(text)
    .split(" ")
    .filter((word) => arabicKey(word).length > 1);

/**
 * A stretch of a row read in Arabic alone, five ways (which reads Arabic far
 * better than the pass that also looks for English): the words of each
 * reading. Two readings of one engine can agree and both be wrong, so what
 * is done with them depends on what the value can be checked against: see
 * arabicNameFrom, occupationFrom and agreed.
 *
 * `labels` are the label's spellings. With `anchored`, the stretch holds
 * the value alone. Without it, the stretch holds the label too (its place
 * was not known): each reading must find the label, and the value is what
 * follows it.
 */
async function arabicReadings(doc, row, box, labels = [], anchored = true) {
  const isLabel = (word) => labels.some((label) => isArabic(word, label));
  const readings = [];
  for (const [mode, tall] of [["13", 96], ["7", 96], ["13", 128], ["7", 128], ["13", 64]]) {
    let words = arabicTokens(await doc.reread(row, box, "arabic", { mode, tall }));
    if (!anchored) {
      const at = words.findIndex(isLabel);
      if (at === -1) continue;
      words = words.slice(at + 1);
    }
    words = words.filter((word) => !isLabel(word));
    if (words.length) readings.push(words);
  }
  return readings;
}

// A hamza or the dots of a final letter are the first thing a scan loses: readings that differ only there are one reading.
const looseKey = (word) => arabicKey(word).replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ء/g, "");

/**
 * The reading most of them give, when at least `least` give it. Readings
 * that differ only by a hamza count as one, spelled the way most of them
 * spell it when that is clear.
 */
function agreed(readings, least) {
  const groups = new Map();
  for (const words of readings) {
    const key = words.map(looseKey).join(" ");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(words);
  }
  const best = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  if (!best || best.length < least) return null;
  const spellings = new Map();
  for (const words of best) spellings.set(words.join(" "), (spellings.get(words.join(" ")) || 0) + 1);
  const ranked = [...spellings.entries()].sort((a, b) => b[1] - a[1]);
  // A scan loses a hamza far more often than it makes one up: a spelling with more of them than the most read is
  // taken when two readings show it, and when only one does, the letter in doubt cannot be settled.
  const hamzas = (spelling) => (spelling.match(/[ءؤئ]/g) || []).length;
  const fuller = ranked.filter(([spelling]) => hamzas(spelling) > hamzas(ranked[0][0]));
  if (fuller.length) return fuller[0][1] >= 2 ? fuller[0][0].split(" ") : null;
  // Two spellings with nothing to choose between them: the letter in doubt cannot be settled, so no reading.
  if (ranked.length > 1 && (ranked[0][1] < 3 || ranked[0][1] < ranked[1][1] * 2)) return null;
  return ranked[0][0].split(" ");
}

/** The Arabic words the page pass read on a row, in reading order: one more reading, made a different way. */
const pageReading = (row, labels) =>
  [...row.words]
    .filter((w) => ARABIC.test(w.text) && arabicKey(w.text).length > 1 && !labels.some((label) => isArabic(strip(w.text), label)))
    .sort((a, b) => b.x1 - a.x1)
    .map((w) => arabicText(w.text))
    .filter(Boolean);

/**
 * The holder's name in Arabic. Where the document prints the name in Latin
 * letters too, a reading counts only if it spells the same sounds, and two
 * such readings must agree. On a document in Arabic alone there is nothing
 * to check the letters against: three readings must agree, and the page
 * pass, which reads another way, must have read every word the same.
 */
function arabicNameFrom(readings, latinName, row = null) {
  if (latinName) {
    const fitting = readings.filter((words) => transliterates(words.join(""), latinName));
    return (agreed(fitting, 2) || []).join(" ");
  }
  const words = agreed(readings, 3);
  if (!words || !row) return "";
  const page = row.words.filter((w) => ARABIC.test(w.text)).map((w) => arabicKey(w.text));
  return words.every((word) => page.includes(arabicKey(word))) ? words.join(" ") : "";
}

/** An employer's or sponsor's name in Arabic: three readings agree, and the page pass read every word the same. */
function arabicCompanyFrom(readings, row) {
  const words = agreed(readings, 3);
  if (!words) return "";
  const page = row.words.filter((w) => ARABIC.test(w.text)).map((w) => arabicKey(w.text));
  return words.every((word) => page.includes(arabicKey(word))) ? words.join(" ") : "";
}

/** The words beside an Arabic label that belong to its value: up to the first wide gap, or another label. */
function runBeside(row, label, until) {
  const run = [];
  let edge = label.x0;
  let started = false;
  for (const word of beside(row, label)) {
    if (word === until) break;
    if (until && word.x0 < until.x1 - 2) break;
    // The value may start some way from its label; once started, its words sit close together.
    if (edge - word.x1 > row.h * (started ? 2.5 : 8)) break;
    if (!strip(word.text)) continue;
    run.push(word);
    started = true;
    edge = word.x0;
  }
  return run;
}

/**
 * Readings of the Arabic value beside an Arabic label on its row. `until`
 * is a label at the other end of the row, where the value stops.
 */
async function arabicBeside(doc, row, label, labels, until = null) {
  const run = runBeside(row, label, until);
  if (doc.exact(row)) {
    const words = run
      .filter((w) => ARABIC.test(w.text))
      .map((w) => arabicText(w.text))
      .filter((word) => word && !labels.some((name) => isArabic(word, name)));
    // A PDF's own text is exact: it stands for every reading.
    return words.length ? [words, words, words, words, words] : [];
  }
  if (!run.length) return [];
  const box = { x0: Math.max(until ? until.x1 + row.h * 0.4 : 0, Math.min(...run.map((w) => w.x0)) - row.h * 0.6), x1: label.x0 - 4, y0: row.y0, y1: row.y1 };
  return box.x1 - box.x0 > row.h ? arabicReadings(doc, row, box, labels) : [];
}

/**
 * The same when the Arabic label was not made out on the page: the whole
 * Arabic end of the row is read, and each reading must show the label.
 */
async function arabicOnRow(doc, row, labels, from = null) {
  if (!row || doc.exact(row)) return [];
  const words = from ? row.words.filter((w) => w.x0 >= from.x1 - 2) : row.words;
  if (!words.some((w) => ARABIC.test(w.text))) return [];
  const box = { x0: from ? from.x1 + row.h * 0.4 : row.x0 - row.h, x1: row.x1 + row.h, y0: row.y0, y1: row.y1 };
  return arabicReadings(doc, row, box, labels, false);
}

/** The row just above another that carries Arabic: where a card prints the Arabic name, over the English one. */
function arabicRowAbove(doc, row) {
  return (
    doc.rows
      .filter((r) => r.page === row.page && r.cy < row.cy && row.cy - r.cy <= row.h * 4.5 && r.words.some((w) => ARABIC.test(w.text) && w.conf >= 50))
      .sort((a, b) => b.cy - a.cy)[0] || null
  );
}

/** The country named by these words: up to three of them, as long as they name one. */
function countryAmong(words) {
  const latin = words.map((w) => strip(w.text)).filter((text) => /^[A-Za-z.']+$/.test(text));
  for (let take = Math.min(3, latin.length); take >= 1; take -= 1) {
    const found = countries.fromName(latin.slice(0, take).join(" "));
    if (found) return found;
  }
  for (const word of words) {
    const found = ARABIC.test(word.text) && word.conf >= 75 ? countries.fromArabic(strip(word.text)) : null;
    if (found) return found;
  }
  return null;
}

/** The nationality a document prints, beside its English label or its Arabic one. */
function nationalityOf(doc, { below = false } = {}) {
  for (const test of [says(/^(Nationality|NAT\.?):?$/i), saysArabic("الجنسية")]) {
    const hit = labelled(doc, test);
    if (!hit) continue;
    let found = countryAmong(beside(hit.row, hit.label));
    if (!found && below) {
      const lower = under(doc, hit);
      if (lower) found = countryAmong(lower.words);
    }
    if (found) return found.nationality;
  }
  return "";
}

const blank = () => ({
  kind: "unknown",
  number: "",
  holder_name: "",
  holder_name_arabic: "",
  nationality: "",
  date_of_birth: "",
  issued: "",
  expires: "",
  last_entry_date: "",
  duration_of_stay: "",
  vehicle_classes: "",
  issuing_country: "",
  occupation: "",
  occupation_arabic: "",
  sponsor: "",
  sponsor_arabic: "",
  // The back of a Qatar ID prints the holder's passport: the one the state knows of.
  passport_number: "",
  passport_expires: "",
  unsure: new Set(),
  notes: [],
});

/** Puts a reading in its field; one that was not confirmed is marked for HR. */
function put(out, field, read) {
  if (!read || !read.value) return false;
  out[field] = read.value;
  if (!read.sure) out.unsure.add(field);
  return true;
}

// Occupations as the Qatar ID prints them, with their English. An occupation is returned only
// when a reading is one of these: a closed list is the one check an Arabic word can be given.
const OCCUPATIONS = [
  ["فني", "Technician"], ["فني سيارات", "Car technician"], ["سائق", "Driver"], ["سائق خاص", "Private driver"], ["ميكانيكي", "Mechanic"],
  ["ميكانيكي سيارات", "Car mechanic"], ["كهربائي", "Electrician"], ["كهربائي سيارات", "Auto electrician"], ["محاسب", "Accountant"],
  ["مهندس", "Engineer"], ["مدير", "Manager"], ["مدير عام", "General manager"], ["مدير مبيعات", "Sales manager"],
  ["مدير تسويق", "Marketing manager"], ["مدير مشروع", "Project manager"], ["مدير عمليات", "Operations manager"],
  ["مندوب مبيعات", "Sales representative"], ["مندوب", "Representative"], ["مسؤول مبيعات", "Sales officer"], ["بائع", "Salesman"],
  ["عامل", "Worker"], ["عامل تنظيف", "Cleaner"], ["مشرف", "Supervisor"], ["سكرتير", "Secretary"], ["موظف", "Employee"],
  ["موظف إداري", "Administrative employee"], ["كاتب", "Clerk"], ["منسق", "Coordinator"], ["استشاري", "Consultant"],
  ["مستشار", "Consultant"], ["محلل", "Analyst"], ["مبرمج", "Programmer"], ["مصمم", "Designer"], ["مسوق", "Marketer"],
  ["حارس", "Guard"], ["طباخ", "Cook"], ["مراسل", "Messenger"], ["لحام", "Welder"], ["سمكري", "Panel beater"], ["دهان", "Painter"],
  ["شريك", "Partner"], ["مستثمر", "Investor"], ["رجل أعمال", "Businessman"],
];
// The ID often ends an occupation with "of every kind": مهندس بأنواعه.
const OF_KINDS = "بأنواعه";
const near = (a, b) => a === b || (b.length >= 5 && Math.abs(a.length - b.length) <= 1 && distance(a, b) <= 1);

/** The occupation among these readings: { arabic, english }, or null when none of them is a known occupation. */
function occupationFrom(readings) {
  for (const reading of readings) {
    let words = reading.map(arabicKey);
    const kinds = words.length > 1 && distance(words[words.length - 1], arabicKey(OF_KINDS)) <= 2;
    if (kinds) words = words.slice(0, -1);
    const found = OCCUPATIONS.find(([arabic]) => near(words.join(""), arabicKey(arabic)));
    if (found) return { arabic: kinds ? `${found[0]} ${OF_KINDS}` : found[0], english: found[1] };
  }
  return null;
}

const RESIDENCY = [
  ["عمل", "work"],
  ["عائلي", "family"],
  ["عائلية", "family"],
  ["شخصي", "personal"],
  ["شخصية", "personal"],
];

/** Year of birth and country as a Qatar ID number holds them, or null when it is not built like one. */
function insideQatarId(number) {
  const m = /^([23])(\d{2})(\d{3})\d{5}$/.exec(number || "");
  if (!m) return null;
  return { year: (m[1] === "2" ? 1900 : 2000) + Number(m[2]), country: countries.fromCode(m[3]) };
}

/** Checks a date of birth and a nationality against a Qatar ID number, and fills a missing nationality. */
function againstIdNumber(out) {
  const inside = insideQatarId(out.number);
  if (!inside) {
    if (out.number) out.unsure.add("number");
    return;
  }
  if (out.date_of_birth && Number(out.date_of_birth.slice(0, 4)) !== inside.year) {
    // The number and the date of birth cannot both be right: HR looks at both.
    out.unsure.add("number");
    out.unsure.add("date_of_birth");
  }
  if (inside.country) {
    if (!out.nationality) out.nationality = inside.country.nationality;
    else if (out.nationality !== inside.country.nationality) out.unsure.add("nationality");
  }
}

/** Says so when a document's numbers are in Arabic numerals, which this reader cannot read surely. */
function arabicNumerals(doc, out) {
  if (!/[٠-٩]/.test(doc.flat)) return;
  const missing = ["number", "date_of_birth", "issued", "expires"].filter((field) => !out[field]);
  if (missing.length) out.notes.push("Numbers on this document are printed in Arabic numerals, which were not read: type the number and the dates.");
}

/**
 * Readings of the holder's name in Arabic on a card: beside its Arabic
 * label, and, when the label was not made out, on the row above the English
 * name. The page pass's own reading of that row is one of them.
 */
async function arabicNameReadings(doc, latinHit) {
  const hit = labelled(doc, saysArabic(...NAME_AR));
  let readings = hit ? await arabicBeside(doc, hit.row, hit.label, NAME_AR) : [];
  let row = hit ? hit.row : null;
  if (!readings.length && latinHit) {
    row = arabicRowAbove(doc, latinHit.row);
    readings = await arabicOnRow(doc, row, NAME_AR);
  }
  const page = row && !doc.exact(row) ? pageReading(row, NAME_AR) : [];
  return { readings: page.length ? [...readings, page] : readings, row };
}

/** Readings of a value a card prints only in Arabic, between its English label and its Arabic one: { readings, row }. */
async function arabicField(doc, labels, latin) {
  const hit = labelled(doc, saysArabic(...labels));
  if (hit) {
    const readings = await arabicBeside(doc, hit.row, hit.label, labels, latinLabel(hit.row, latin));
    if (readings.length) return { readings, row: hit.row };
  }
  const other = labelled(doc, says(latin));
  return other ? { readings: await arabicOnRow(doc, other.row, labels, other.label), row: other.row } : { readings: [], row: null };
}

// ------------------------------------------------------------ Qatar ID --

const PASSPORT_ROW = either(says(/passport/i), saysArabic("جواز", "الجواز", "انتهاءالجواز"));
const NAME_AR = ["الإسم", "الاسم", "الكامل"];

async function qatarId(doc) {
  const out = blank();
  out.kind = "qid";
  out.issuing_country = "Qatar";

  // The number: beside "ID No", and again as the tail of the serial number on the back.
  const idRow = labelled(doc, either(says(/^ID\.?\s*N[o0]\b/i), saysArabic("الشخصي")), PASSPORT_ROW);
  const printed = idRow ? await digitsOn(doc, idRow.row, [11]) : { value: "", sure: false };
  const serialRow = labelled(doc, either(says(/^Serial/i), saysArabic("المسلسل")));
  const serial = serialRow ? await digitsOn(doc, serialRow.row, [13, 14, 15]) : { value: "" };
  const tail = serial.value ? serial.value.slice(-11) : "";
  const coded = doc.codes.map(digitsOf).find((code) => code.length >= 11 && insideQatarId(code.slice(-11))) || "";
  const second = [tail, coded.slice(-11)].find((value) => value && insideQatarId(value));
  if (printed.value && second && second !== printed.value) put(out, "number", { value: printed.value, sure: false });
  else if (printed.value) put(out, "number", { value: printed.value, sure: printed.sure || second === printed.value });
  else if (second) put(out, "number", { value: second, sure: false });

  put(out, "date_of_birth", await dateFor(doc, labelled(doc, either(says(/^D\.?\s?[O0]\.?\s?[B8]\b|^Date\s+of\s+B/i), saysArabic("الميلاد")))));
  // "Expiry" on the front is the card's. "Passport Expiry" on the back is the passport's.
  put(out, "expires", await dateFor(doc, labelled(doc, either(says(/^Expiry/i), saysArabic("الصلاحية")), PASSPORT_ROW)));

  out.nationality = nationalityOf(doc);
  againstIdNumber(out);

  const name = labelled(doc, says(/^Name\b/i));
  if (name) put(out, "holder_name", await latinName(doc, name.row, beside(name.row, name.label)));
  const nameAr = await arabicNameReadings(doc, name);
  out.holder_name_arabic = arabicNameFrom(nameAr.readings, out.holder_name, nameAr.row);
  const job = occupationFrom((await arabicField(doc, ["المهنة"], /^Occupation/i)).readings);
  if (job) {
    out.occupation_arabic = job.arabic;
    out.occupation = job.english;
  }
  const employer = await arabicField(doc, ["المستقدم"], /^Employer/i);
  if (employer.row) out.sponsor_arabic = arabicCompanyFrom(employer.readings, employer.row);

  // What the back says about the passport, for HR's eye: not the card's own number or expiry.
  const passportNo = labelled(doc, says(/^Passport\s+N/i));
  const passportExpiry = labelled(doc, says(/^Passport\s+Exp/i));
  const number = passportNo ? await codeAmong(doc, passportNo.row, beside(passportNo.row, passportNo.label), /^[A-Z0-9]{6,10}$/) : { value: "" };
  const expires = await dateFor(doc, passportExpiry);
  const sureNumber = number.sure ? number.value : "";
  const sureExpiry = expires.sure ? expires.value : "";
  put(out, "passport_number", number);
  put(out, "passport_expires", expires);
  if (sureNumber && sureExpiry) out.notes.push(`The back prints passport ${sureNumber}, which expires on ${longDay(sureExpiry)}.`);
  else if (sureNumber) out.notes.push(`The back prints passport ${sureNumber}.`);
  else if (sureExpiry) out.notes.push(`The back prints a passport that expires on ${longDay(sureExpiry)}.`);

  const type = labelled(doc, either(says(/^Residency\s+Type/i), saysArabic("الرخصة:")), saysArabic("إقامة", "اقامة"));
  if (type) {
    const word = type.row.words.filter((w) => w.conf >= 80).map((w) => strip(w.text)).find((text) => RESIDENCY.some(([ar]) => arabicKey(ar) === arabicKey(text)));
    if (word) out.notes.push(`Residency type: ${RESIDENCY.find(([ar]) => arabicKey(ar) === arabicKey(word))[1]}.`);
  }
  return out;
}

// ------------------------------------------------- Qatar driving licence --

async function qatarLicence(doc) {
  const out = blank();
  out.kind = "driving_licence";
  out.issuing_country = "Qatar";

  // A Qatar licence has no number of its own: it prints the holder's personal number,
  // at the top, again under the barcode, and inside the barcode itself.
  const seen = [];
  for (const row of doc.rows) {
    for (const word of row.words) {
      const digits = digitsOf(word.text);
      if (digits.length === 11 && !/[A-Za-z]{2}/.test(word.text)) seen.push(digits);
    }
  }
  const coded = doc.codes.map(digitsOf).filter((code) => code.length === 11);
  const counts = new Map();
  for (const value of [...seen, ...coded]) counts.set(value, (counts.get(value) || 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  // Sure when the number is found twice the same: printed twice, or printed and in the barcode.
  if (best) put(out, "number", { value: best[0], sure: best[1] >= 2 });

  put(out, "date_of_birth", await dateFor(doc, labelled(doc, either(says(/^DATE\s+OF\s+B/i), saysArabic("الميلاد")))));
  put(out, "issued", await dateFor(doc, labelled(doc, either(says(/^FIRST\s+ISSUE/i), saysArabic("إصدار", "اصدار")))));
  put(out, "expires", await dateFor(doc, labelled(doc, either(says(/^VALIDITY/i), saysArabic("الإنتهاء", "الانتهاء")))));
  // The three dates of a licence come in one order. Out of order, one of them was read wrong.
  const order = [out.date_of_birth, out.issued, out.expires].filter(Boolean);
  if (order.some((day, i) => i > 0 && day <= order[i - 1])) for (const field of ["date_of_birth", "issued", "expires"]) if (out[field]) out.unsure.add(field);

  const name = labelled(doc, says(/^NAME\b/i));
  if (name) put(out, "holder_name", await latinName(doc, name.row, beside(name.row, name.label)));
  const nameAr = await arabicNameReadings(doc, name);
  out.holder_name_arabic = arabicNameFrom(nameAr.readings, out.holder_name, nameAr.row);
  out.nationality = nationalityOf(doc);
  againstIdNumber(out);
  // The ticked boxes on the back (what the holder may drive) are not read:
  // a tick cannot be told from an empty box surely enough, so HR types them.
  return out;
}

// ---------------------------------------------------------------- visas --

const VISA_KINDS = ["business_visa", "work_visa", "visit_visa"];

async function visa(doc) {
  const out = blank();
  const flat = doc.flat;
  if (/Hayya|State\s+of\s+Qatar|Visit\s+Qatar/i.test(flat)) out.issuing_country = "Qatar";

  const number = labelled(doc, says(/^Visa\s+(No|Number)\b/i));
  if (number) put(out, "number", await codeAmong(doc, number.row, beside(number.row, number.label)));
  // The e-visa system's own number is not the visa's.
  const other = labelled(doc, says(/^(Hayya|E-?visa|Application|Permit)\s+(Number|No)\b/i));
  if (other) {
    const read = await codeAmong(doc, other.row, beside(other.row, other.label));
    if (read.sure) out.notes.push(`${/hayya/i.test(other.row.text) ? "The Hayya number" : "The e-visa system's own number"} is ${read.value}.`);
  }

  const table = { wrap: true };
  put(out, "issued", await dateFor(doc, labelled(doc, either(says(/^(Issue\s+Date|Date\s+of\s+Issue)/i), saysArabic("الإصدار"))), table));
  put(out, "expires", await dateFor(doc, labelled(doc, either(says(/^(Expiry|Valid\s+(Until|Till|To)|Date\s+of\s+Expiry)/i), saysArabic("صالحة"))), table));
  put(out, "last_entry_date", await dateFor(doc, labelled(doc, says(/^(Last\s+Entry|Enter\s+Before|Valid\s+for\s+Entry)/i)), table));
  put(out, "date_of_birth", await dateFor(doc, labelled(doc, either(says(/^(Date\s+of\s+Birth|D\.?O\.?B)/i), saysArabic("الميلاد"))), table));

  // Words in the cell to the right of a label, over the lines the cell takes.
  const cell = (hit) => {
    const rows = [hit.row, ...level(doc, hit)].sort((a, b) => a.cy - b.cy);
    const words = [];
    for (const row of rows) {
      let edge = hit.label.x1;
      for (const word of beside(row, { ...hit.label, arabic: false })) {
        // The value's column starts some way from the label; its own words sit close together.
        if (word.x0 - edge > hit.row.h * (edge === hit.label.x1 ? 14 : 6)) break;
        if (ARABIC.test(word.text)) break;
        words.push({ ...word, row });
        edge = word.x1;
      }
    }
    return words;
  };
  const stay = labelled(doc, says(/^Duration\s+of/i));
  if (stay) {
    const m = /(\d{1,3})\s*(Days?|Weeks?|Months?)/i.exec(cell(stay).map((w) => w.text).join(" "));
    if (m) out.duration_of_stay = `${m[1]} ${m[2][0].toUpperCase()}${m[2].slice(1).toLowerCase()}`;
  }
  const sponsor = labelled(doc, says(/^Sponsor\b/i));
  if (sponsor) {
    const words = cell(sponsor);
    // A sponsor's name is kept only when every word of it was read with confidence.
    if (words.length && words.every((w) => w.conf >= 80)) {
      out.sponsor = words
        .map((w) => w.text)
        .join(" ")
        .replace(/- (?=\d)/g, "-")
        .replace(/\b(Single|Multiple)\s+Entry\b.*$/i, "")
        .trim();
      // From a scan, a company's name has nothing to be checked against: HR checks it.
      if (out.sponsor && !doc.exact(sponsor.row, words)) out.unsure.add("sponsor");
    }
  }

  const sponsorAr = labelled(doc, saysArabic("الكفيل", "المستقدم"));
  if (sponsorAr) {
    out.sponsor_arabic = arabicCompanyFrom(await arabicBeside(doc, sponsorAr.row, sponsorAr.label, ["الكفيل", "المستقدم"], latinLabel(sponsorAr.row, /^Sponsor/i)), sponsorAr.row);
  }

  out.nationality = nationalityOf(doc);

  // The holder's name: beside a "Name" label, or alone on a row near the top (capitals, often beside the Arabic).
  const name = labelled(doc, says(/^(Full\s+)?Name\b/i));
  if (name) {
    put(out, "holder_name", await latinName(doc, name.row, beside(name.row, name.label)));
    const nameAr = arabicLabel(name.row, ...NAME_AR);
    const latinEnd = { x1: Math.max(name.label.x1, ...beside(name.row, name.label).filter((w) => isNameWord(strip(w.text))).map((w) => w.x1)) };
    if (nameAr) out.holder_name_arabic = arabicNameFrom(await arabicBeside(doc, name.row, nameAr, NAME_AR, latinEnd), out.holder_name);
  } else {
    const LABELS = /visa|detail|scan|qr|immigration|entry|nationality|number|date|duration|sponsor|notice|hayya|doorway|qatar|sample|official/i;
    for (const row of doc.rows.slice(0, 14)) {
      const latin = row.words.map((w) => ({ ...w, text: strip(w.text) })).filter((w) => /^[A-Z][A-Z'-]+$/.test(w.text));
      if (!latin.length || LABELS.test(row.text) || /\d/.test(row.text) || row.words.length > 8) continue;
      const read = await twice(doc, row, latin, "latin", cleanName);
      put(out, "holder_name", read.sure ? read : { value: read.first, sure: false });
      const arabic = row.words.filter((w) => ARABIC.test(w.text));
      if (arabic.length && doc.exact(row)) out.holder_name_arabic = [...arabic].sort((a, b) => b.x1 - a.x1).map((w) => arabicText(w.text)).filter(Boolean).join(" ");
      else if (arabic.length) {
        const box = union(arabic);
        out.holder_name_arabic = arabicNameFrom(await arabicReadings(doc, row, { ...box, x0: box.x0 - row.h * 0.5, x1: box.x1 + row.h * 0.5 }), out.holder_name);
      }
      break;
    }
  }

  // Which visa: the one the officer expects when the visa does not print its purpose.
  const arabic = (...sets) => doc.rows.some((row) => sets.every((labels) => arabicLabel(row, ...labels)));
  if (/business\s+visa/i.test(flat) || arabic(["تأشيرة", "تاشيرة"], ["تجارية", "تجاري"])) out.kind = "business_visa";
  else if (/\bwork\s+visa\b|employment\s+visa/i.test(flat) || arabic(["تأشيرة", "تاشيرة"], ["عمل"])) out.kind = "work_visa";
  else if (/tourist|family\s+visit|visit\s+visa/i.test(flat) || arabic(["تأشيرة", "تاشيرة"], ["زيارة", "سياحية"])) out.kind = "visit_visa";
  else if (VISA_KINDS.includes(doc.expectedKind)) out.kind = doc.expectedKind;
  else {
    // A visa with a sponsor is for the sponsor's business; one without is a visit. Not printed: HR checks.
    out.kind = out.sponsor ? "business_visa" : "visit_visa";
    out.unsure.add("kind");
  }
  if (/Single\s+Entry/i.test(flat)) out.notes.push("Single entry.");
  else if (/Multiple\s+Entry/i.test(flat)) out.notes.push("Multiple entry.");
  arabicNumerals(doc, out);
  return out;
}

// ------------------------------------------------------------- passport --

const mrzText = (text) => String(text || "").toUpperCase().replace(/[«‹]/g, "<").replace(/[^A-Z0-9<]/g, "");

/** The two machine lines at the foot of a passport's photo page, when the page has them. */
function mrzRows(doc) {
  const rows = doc.rows
    .map((row) => ({ row, text: mrzText(row.words.map((w) => w.text).join("")) }))
    .filter(({ text }) => text.length >= 28 && (text.match(/</g) || []).length >= 3);
  for (let i = 0; i + 1 < rows.length; i += 1) {
    if (/^P[A-Z<]/.test(rows[i].text)) return [rows[i], rows[i + 1]];
  }
  return null;
}

// What a scan makes of a digit where only a digit can stand.
const AS_DIGIT = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6" };
// And of a letter where only a letter can stand: a country's code (an O read as 0 is the usual one).
const AS_LETTER = { 0: "O", 1: "I", 2: "Z", 5: "S", 6: "G", 8: "B" };
const countryCode = (text) => [...String(text || "")].map((c) => AS_LETTER[c] || c).join("");

/**
 * The second machine-readable line, put right where a scan gets it wrong in
 * known ways: a letter read where only a digit can stand, and the run of
 * filler signs (<) at its end read as K, L or C. Whether the repair is right
 * is then settled by the line's own check digits.
 */
function secondLine(text) {
  const line = mrzText(text);
  if (line.length < 30) return "";
  const head = [...line.slice(0, 28)]
    .map((c, i) => ((i === 9 || (i >= 13 && i <= 19) || (i >= 21 && i <= 27)) && AS_DIGIT[c]) || (i >= 10 && i <= 12 && AS_LETTER[c]) || c)
    .join("");
  const tail = line.slice(28);
  const digit = (c) => AS_DIGIT[c] || c;
  if (/^[<KLCE]*$/.test(tail.slice(0, -2))) {
    const check = digit(tail.slice(-2, -1));
    return `${head}${"<".repeat(14)}${/\d/.test(check) ? check : "<"}${digit(tail.slice(-1))}`;
  }
  return line.length === 44 ? `${head}${tail}` : "";
}

/** Pairs of machine-readable lines among lines of text: a first line that starts with P, and the line after it. */
function mrzPairs(lines) {
  const long = lines.map(mrzText).filter((line) => line.length >= 36);
  const pairs = [];
  for (let i = 0; i + 1 < long.length; i += 1) {
    const second = /^P[A-Z<]/.test(long[i]) ? secondLine(long[i + 1]) : "";
    if (second) pairs.push([long[i], second]);
  }
  return pairs;
}

/** A passport's machine-readable lines, read every way this reader can: [[line 1, line 2], ...]. */
async function machineReadings(doc) {
  const pairs = [];
  for (const lines of await doc.machineLines()) pairs.push(...mrzPairs(lines));
  const rows = mrzRows(doc);
  if (rows) pairs.push(...mrzPairs(rows.map(({ text }) => text)));
  return pairs;
}

/**
 * The name part of a first machine-readable line, as it may be: the filler
 * signs at its end are often read as K, L, C or E, so each place where the
 * filler may begin gives one more way to read it. Longest first.
 */
function nameZones(firstLine) {
  const zone = firstLine.slice(5);
  const zones = [zone];
  const tail = zone.match(/<[<KLCE]*$/);
  if (tail) {
    for (let i = zone.length - 1; i >= tail.index; i -= 1) if (zone[i] === "<") zones.push(zone.slice(0, i));
  }
  return [...new Set(zones.map((text) => text.replace(/<+$/, "")))].filter(Boolean);
}

/**
 * The holder's names from the first machine-readable line. That line has no
 * check digit, and a scan reads its filler signs as letters, so a name is
 * taken from it only when the page prints the same: each word read on the
 * page, or the printed name line, read as one run of capitals, spelling the
 * same letters (a hologram over a word can spoil the page pass's reading of
 * it). Returns { surname, given } or null.
 */
function namesFrom(firstLine, printed, runs = []) {
  const zone = firstLine.slice(5);
  const tokens = (text) => text.split("<").filter(Boolean);
  const all = (text) => tokens(text).length > 0 && tokens(text).every((word) => printed.has(word));
  const inRun = (first, second) => {
    const joined = [...tokens(first), ...tokens(second)].join("");
    return joined.length >= 6 && runs.some((run) => run.includes(joined));
  };
  for (const text of nameZones(firstLine)) {
    if (!/^[A-Z]+(<[A-Z]+)*<<[A-Z]+(<[A-Z]+)*$/.test(text)) continue;
    const [surname, given] = text.split("<<");
    // A passport prints the given names first or the surname first.
    if ((all(surname) && all(given)) || inRun(given, surname) || inRun(surname, given)) {
      return { surname: tokens(surname).join(" "), given: tokens(given).join(" "), split: true };
    }
  }
  const words = [];
  for (const token of zone.split(/<+/).filter(Boolean)) {
    const tries = [token, token.replace(/^[KLC]{1,2}/, ""), token.replace(/[KLC]{1,2}$/, ""), token.replace(/^[KLC]{1,2}|[KLC]{1,2}$/g, "")];
    const word = tries.find((text) => text.length > 1 && printed.has(text));
    if (word) words.push(word);
    else if (!/^[KLCE]+$/.test(token)) return null;
  }
  if (words.length < 2 || words.length > 6) return null;
  // Where the surname ends was not read: the first word is taken as the surname, and HR is asked to check.
  return { surname: words[0], given: words.slice(1).join(" "), split: false };
}

/** Where the page prints the holder's name: the row with most of its words (two at least), and those words. */
function nameRow(doc, name) {
  const wanted = new Set(name.split(" "));
  let best = null;
  for (const row of doc.rows) {
    const words = row.words.filter((w) => wanted.has(strip(w.text).toUpperCase()));
    if (new Set(words.map((w) => strip(w.text).toUpperCase())).size >= 2 && (!best || words.length > best.words.length)) best = { row, words };
  }
  return best;
}

/**
 * Readings of the Arabic name a passport prints under the Latin one: the
 * strip under the name's own words (its row may take in a label above it),
 * read at two depths. A reading counts only if it spells the Latin name's
 * sounds (arabicNameFrom); a hologram over the name usually means none does,
 * and the field is left for HR to type.
 */
async function arabicUnder(doc, { row, words }) {
  const canvas = row.page.canvas;
  if (!canvas || doc.exact(row)) return [];
  const heights = words.map((w) => w.y1 - w.y0).sort((a, b) => a - b);
  const h = heights[Math.floor(heights.length / 2)];
  const foot = Math.max(...words.map((w) => w.y1));
  const left = Math.min(...words.map((w) => w.x0));
  const readings = [];
  for (const [top, bottom] of [[0.2, 2.6], [0.4, 3]]) {
    const box = { x0: Math.max(0, left - h * 2), x1: canvas.width, y0: foot + h * top, y1: Math.min(canvas.height, foot + h * bottom) };
    if (box.y1 - box.y0 > h) readings.push(...(await arabicReadings(doc, row, box, NAME_AR)));
  }
  return readings;
}

async function passport(doc, readings) {
  const out = blank();
  out.kind = "passport";
  const { parse } = require("mrz");
  const KEYS = ["documentNumber", "documentNumberCheckDigit", "birthDate", "birthDateCheckDigit", "expirationDate", "expirationDateCheckDigit"];
  const passedIn = (parsed, name) => (parsed.details || []).filter((d) => d.field === name).every((d) => d.valid);
  let best = null;
  let bestLines = null;
  let bestScore = -1;
  for (const lines of readings) {
    let parsed;
    try {
      // Only the second line carries what is checked; the first is given in a form the parser always takes.
      parsed = parse([`${lines[0].slice(0, 5)}X<<X`.padEnd(44, "<"), lines[1]]);
    } catch {
      continue;
    }
    const score = KEYS.filter((name) => passedIn(parsed, name)).length;
    if (score > bestScore) {
      best = parsed;
      bestLines = lines;
      bestScore = score;
    }
  }
  if (!best) return out;
  const f = best.fields || {};
  const passed = (name) => passedIn(best, name);
  // The check digits printed in the line say whether each value was read right.
  // A value that fails its check digit was misread somewhere: it is left empty, not guessed.
  let failed = false;
  const take = (field, value, checked) => {
    if (!value) return;
    if (checked) out[field] = value;
    else failed = true;
  };
  const day = (yymmdd, future) => {
    if (!/^\d{6}$/.test(yymmdd || "")) return "";
    const yy = Number(yymmdd.slice(0, 2));
    const now = new Date().getUTCFullYear() % 100;
    const year = future ? 2000 + yy : yy > now ? 1900 + yy : 2000 + yy;
    return parseDate(`${year}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4)}`);
  };
  take("number", String(f.documentNumber || "").replace(/</g, ""), passed("documentNumber") && passed("documentNumberCheckDigit"));
  take("date_of_birth", day(f.birthDate, false), passed("birthDate") && passed("birthDateCheckDigit"));
  take("expires", day(f.expirationDate, true), passed("expirationDate") && passed("expirationDateCheckDigit"));
  const whole = passed("compositeCheckDigit");
  const nationality = countries.fromAlpha3(countryCode(f.nationality));
  if (nationality) {
    out.nationality = nationality.nationality;
    if (!whole) out.unsure.add("nationality");
  }
  const issuer = countries.fromAlpha3(countryCode(bestLines[0].slice(2, 5)));
  if (issuer) out.issuing_country = issuer.country;

  const printed = new Set(doc.rows.flatMap((row) => row.words.filter((w) => w.conf >= 80).map((w) => strip(w.text).toUpperCase())));
  // The foot of the page read with the machine lines' letters: the printed name line is among them, without its spaces.
  const runs = (await doc.machineLines()).flat().filter((line) => !line.includes("<"));
  const names = namesFrom(bestLines[0], printed, runs);
  if (names) {
    out.holder_name = `${names.given} ${names.surname}`.trim();
    if (!names.split) out.unsure.add("holder_name");
    const printedName = nameRow(doc, out.holder_name);
    if (printedName) out.holder_name_arabic = arabicNameFrom(await arabicUnder(doc, printedName), out.holder_name);
  }
  if (failed) out.notes.push("Part of the machine-readable lines at the foot of the page did not pass its own check and was left empty: type what is missing.");

  put(out, "issued", await dateFor(doc, labelled(doc, either(says(/^Date\s+of\s+issue/i), saysArabic("الإصدار"))), { below: true }));
  if (out.issued) out.unsure.add("issued");
  return out;
}

// -------------------------------------------------------- anything else --

/**
 * A document whose layout is not known: values are looked for beside or
 * under the usual labels, in English and Arabic. Found without knowing the
 * layout, every one of them is marked for HR to confirm.
 */
async function other(doc, kind) {
  const out = blank();
  out.kind = kind;
  const loose = { wrap: true, below: true };
  put(
    out,
    "expires",
    await dateFor(
      doc,
      labelled(doc, either(says(/^(Expiry|Expires|Date\s+of\s+Expiry|Valid\s+(Until|Till|To|Thru)|VALIDITY)/i), saysArabic("الانتهاء", "الإنتهاء", "الصلاحية")), PASSPORT_ROW),
      loose
    )
  );
  put(out, "issued", await dateFor(doc, labelled(doc, either(says(/^(Date\s+of\s+Issue|Issue\s+Date|Issued|FIRST\s+ISSUE)/i), saysArabic("الإصدار", "اصدار", "إصدار"))), loose));
  put(out, "date_of_birth", await dateFor(doc, labelled(doc, either(says(/^(Date\s+of\s+Birth|D\.?O\.?B)/i), saysArabic("الميلاد"))), loose));

  const number = labelled(doc, says(/^(ID|Card|Document|Permit|Licen[sc]e|Civil|Iqama|Policy|Member(ship)?)\.?\s*(No|Number|#)/i));
  if (number) {
    let read = await codeAmong(doc, number.row, beside(number.row, number.label));
    if (!read.value) {
      const lower = under(doc, number);
      if (lower) read = await codeAmong(doc, lower.row, lower.words);
    }
    put(out, "number", read);
  }

  const name = labelled(doc, says(/^(Full\s+)?Name\b/i));
  if (name) {
    let read = await latinName(doc, name.row, beside(name.row, name.label));
    if (!read.value) {
      const lower = under(doc, name);
      if (lower) read = await latinName(doc, lower.row, lower.words);
    }
    put(out, "holder_name", read);
  }
  const nameAr = labelled(doc, saysArabic(...NAME_AR));
  if (nameAr) {
    let readings = await arabicBeside(doc, nameAr.row, nameAr.label, NAME_AR);
    if (!readings.length) {
      const lower = under(doc, nameAr);
      const arabic = lower ? lower.words.filter((w) => ARABIC.test(w.text)) : [];
      if (arabic.length) {
        const box = union(arabic);
        readings = await arabicReadings(doc, lower.row, { ...box, x0: box.x0 - lower.row.h * 0.5, x1: box.x1 + lower.row.h * 0.5 }, NAME_AR);
      }
    }
    out.holder_name_arabic = arabicNameFrom(readings, out.holder_name, readings.length ? (under(doc, nameAr) || nameAr).row : null);
  }
  out.nationality = nationalityOf(doc, { below: true });
  for (const field of ["number", "expires", "issued", "date_of_birth", "holder_name"]) if (out[field]) out.unsure.add(field);
  arabicNumerals(doc, out);
  return out;
}

// ------------------------------------------------------------- contract --

/**
 * Two Arabic words read as one label: one of `firsts`, and next to it, on its
 * left, one of `seconds`. A line read from a picture can lose the alef it
 * starts with ("سم" for "اسم"), so the word at the right end of a row is also
 * tried with it put back.
 */
function arabicPair(row, firsts, seconds) {
  for (let i = 1; i < row.words.length; i += 1) {
    const a = strip(row.words[i].text);
    const b = strip(row.words[i - 1].text);
    const ways = i === row.words.length - 1 && !row.page.exact ? [a, `ا${a}`] : [a];
    if (ARABIC.test(a) && ARABIC.test(b) && firsts.some((label) => ways.some((way) => isArabic(way, label))) && seconds.some((label) => isArabic(b, label))) {
      return { ...union([row.words[i - 1], row.words[i]]), first: i - 1, last: i, arabic: true };
    }
  }
  return null;
}
const saysPair = (firsts, seconds) => (row) => arabicPair(row, firsts, seconds);

/** A label that starts its line: an English one at the left (a speck before it allowed), an Arabic one at the right. */
const opens = (test) => (row) => {
  const hit = test(row);
  if (!hit) return null;
  return (hit.arabic ? row.words.length - 1 - hit.last : hit.first) <= 1 ? hit : null;
};

/**
 * The words beside a label on its own side of the page, in reading order:
 * an English label's stop at Arabic, an Arabic label's at English. Taken by
 * their order on the line, not their places: a scan can give a word a box
 * that runs over its neighbours.
 */
function sideOf(row, label) {
  const words = label.arabic ? row.words.slice(0, label.first).reverse() : row.words.slice(label.last + 1);
  const stop = words.findIndex((w) => (label.arabic ? /[A-Za-z]{2}/.test(w.text) : ARABIC.test(w.text)));
  return stop === -1 ? words : words.slice(0, stop);
}

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** A number written in English words at the start of a text ("three thousand five hundred Qatari Riyal"), or null. */
function englishNumber(text) {
  const words = String(text || "").toLowerCase().replace(/-/g, " ").split(/[^a-z]+/).filter(Boolean);
  let total = 0;
  let part = 0;
  let any = false;
  for (const word of words) {
    if (word in NUMBER_WORDS) part += NUMBER_WORDS[word];
    else if (word === "hundred") part = (part || 1) * 100;
    else if (word === "thousand" || word === "million") {
      total += (part || 1) * (word === "thousand" ? 1000 : 1000000);
      part = 0;
    } else if (word === "and" && any) continue;
    else break;
    any = true;
  }
  return any ? total + part : null;
}

// Arabic counting words and lengths of time, written the way arabicKey writes them.
const ARABIC_COUNTS = {
  واحد: 1, واحده: 1, اثنان: 2, اثنين: 2, اثنتان: 2, اثنتين: 2, ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5,
  ست: 6, سته: 6, سبع: 7, سبعه: 7, ثمان: 8, ثماني: 8, ثمانيه: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10,
};
const ARABIC_UNITS = [
  [["سنه", "سنوات", "سنين", "عام", "اعوام"], "years", 1],
  [["سنتين", "سنتان", "عامين", "عامان"], "years", 2],
  [["شهر", "اشهر", "شهور"], "months", 1],
  [["شهرين", "شهران"], "months", 2],
  [["اسبوع", "اسابيع"], "weeks", 1],
  [["يوم", "ايام"], "days", 1],
];

const sameSpan = (a, b) => Boolean(a.unlimited) === Boolean(b.unlimited) && a.months === b.months && a.days === b.days;

/** A length as months or days: { months } or { days }. */
const spanOf = (count, unit) =>
  unit === "years" ? { months: count * 12 } : unit === "months" ? { months: count } : unit === "weeks" ? { days: count * 7 } : { days: count };

/**
 * A length of time in English: "Five Years", "(0) month", "two (2) years",
 * "two years and six months", "Unlimited". { months } or { days } or
 * { unlimited: true }, with `clash` when the words and the figure beside
 * them say different things, or a length put again in brackets ("5 years
 * (60 months)") says another; or null.
 */
function englishSpan(text) {
  const t = String(text || "").toLowerCase();
  if (/\b(unlimited|indefinite|open[\s-]?ended|not\s+limited|unspecified|no\s+fixed\s+term)\b/.test(t)) return { unlimited: true };
  const parts = [];
  let from = 0;
  for (const m of t.matchAll(/\b(years?|months?|weeks?|days?)\b/g)) {
    const tokens = t.slice(from, m.index).split(/\s+/).filter(Boolean);
    let figure = null;
    const words = [];
    let i = tokens.length - 1;
    for (; i >= 0; i -= 1) {
      const bare = tokens[i].replace(/^\(|\)?[,.]?$/g, "");
      if (/^\d{1,3}$/.test(bare) && figure === null) figure = Number(bare);
      else if (/^[a-z]+$/.test(bare) && (bare in NUMBER_WORDS || bare === "hundred")) words.unshift(bare);
      else if (bare === "a" && !words.length && figure === null) words.unshift("one");
      else break;
    }
    // A later part follows the one before it with only "and" or a comma between: anything else is another matter ("extendable by 3 months").
    if (parts.length && tokens.slice(0, i + 1).join(" ").replace(/[(),]/g, " ").trim().replace(/^and$/, "")) break;
    const said = words.length ? englishNumber(words.join(" ")) : null;
    if (figure === null && said === null) break;
    parts.push({
      span: spanOf(figure ?? said, `${m[1].replace(/s$/, "")}s`),
      clash: figure !== null && said !== null && figure !== said,
      again: parts.length > 0 && t.slice(m.index + m[0].length).trimStart().startsWith(")"),
    });
    from = m.index + m[0].length;
  }
  const sum = (list) => {
    if (!list.length) return null;
    if (list.every((p) => p.span.months !== undefined)) return { months: list.reduce((n, p) => n + p.span.months, 0) };
    if (list.every((p) => p.span.days !== undefined)) return { days: list.reduce((n, p) => n + p.span.days, 0) };
    return undefined;
  };
  const span = sum(parts.filter((p) => !p.again));
  if (!span) return null;
  const again = sum(parts.filter((p) => p.again));
  return { ...span, clash: parts.some((p) => p.clash) || again === undefined || Boolean(again && !sameSpan(span, again)) };
}

/** The same in Arabic, from the words in reading order: "خمس سنوات", "0 أشهر", "سنتين", "غير محددة". */
function arabicSpan(words) {
  const keys = words.map((word) => (/\d/.test(western(word)) ? digitsOf(word) : arabicKey(word))).filter(Boolean);
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] === "غير" && /^محدد/.test(keys[i + 1] || "")) return { unlimited: true };
    const unit = ARABIC_UNITS.find(([names]) => names.includes(keys[i]));
    if (!unit) continue;
    const before = keys[i - 1];
    const count = before && /^\d+$/.test(before) ? Number(before) : before in ARABIC_COUNTS ? ARABIC_COUNTS[before] : unit[2];
    return spanOf(count, unit[1]);
  }
  return null;
}

/**
 * A length of time a contract prints beside an English label and an Arabic
 * one: { span, sure }. Sure when both say the same, or when it is the PDF's
 * own text and says one thing.
 */
function spanBothWays(doc, en, ar) {
  const a = en ? englishSpan(valueText(sideOf(en.row, en.label))) : null;
  const b = ar ? arabicSpan(sideOf(ar.row, ar.label).map((w) => w.text)) : null;
  const span = a || b;
  if (!span) return { span: null, sure: false };
  if (a && b) return { span, sure: !a.clash && sameSpan(a, b) };
  const found = en || ar;
  return { span, sure: !span.clash && doc.exact(found.row, sideOf(found.row, found.label)) };
}

/** The last day of a length of time that starts on a day: a five-year contract from 1 Jan 2026 runs to 31 Dec 2030. */
function lastDayOf(start, span) {
  const [y, m, d] = start.split("-").map(Number);
  let end;
  if (span.months !== undefined) {
    const months = m - 1 + span.months;
    const year = y + Math.floor(months / 12);
    const month = months % 12;
    const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    // The day before the same date that many months on; a month without that date ends on its last day (a month from 31 January runs to the end of February).
    if (d > days) return new Date(Date.UTC(year, month, days)).toISOString().slice(0, 10);
    end = new Date(Date.UTC(year, month, d));
  } else end = new Date(Date.UTC(y, m - 1, d + span.days));
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}

const amountText = (text) => {
  const t = western(String(text || "")).replace(/[,٬\s]/g, "").replace(/[^\d.]/g, "");
  return /^\d{1,7}(\.\d{1,2})?$/.test(t) ? String(Math.round(Number(t) * 100) / 100) : "";
};

/** An amount beside a label: the first of the next few words that is a figure. { value (a number or null), sure, row } */
async function amountFor(doc, hit) {
  if (!hit) return { value: null, sure: false };
  for (const word of sideOf(hit.row, hit.label).slice(0, 4)) {
    if (!amountText(strip(word.text))) continue;
    const read = await twice(doc, hit.row, [word], "digits", amountText);
    const value = read.value || read.second || read.first;
    // The page pass's own reading of the figure, which the close-up readings may not share.
    const page = amountText(strip(word.text));
    return value ? { value: Number(value), sure: read.sure, page: page ? Number(page) : null, row: hit.row } : { value: null, sure: false };
  }
  return { value: null, sure: false };
}

/** The amount a contract spells out in words on the line under a figure: "three thousand Qatari Riyal". */
function amountInWords(doc, row) {
  const at = doc.rows.indexOf(row);
  for (const next of doc.rows.slice(at + 1, at + 4)) {
    if (next.page !== row.page || next.cy - row.cy > row.h * 3) break;
    const latin = next.words.filter((w) => /^[A-Za-z-]+$/.test(strip(w.text)) && w.x0 < row.x0 + (row.x1 - row.x0) / 2);
    const value = englishNumber(latin.map((w) => strip(w.text)).join(" "));
    if (value !== null) return value;
  }
  return null;
}

/**
 * An amount a bilingual contract prints three times: in figures in English,
 * in figures in Arabic, and in English words. Each reading is a vote (the
 * page pass's and the close-up's of a figure count apart when they differ):
 * the amount most of them give is sure when two or more give it and no
 * other amount has as many. Readings that disagree leave it marked.
 */
async function amountOf(doc, latin, arabic) {
  const en = await amountFor(doc, labelled(doc, latin));
  const ar = arabic ? await amountFor(doc, labelled(doc, arabic)) : { value: null, sure: false };
  const votes = new Map();
  const vote = (value) => {
    if (value !== null && value !== undefined) votes.set(value, (votes.get(value) || 0) + 1);
  };
  for (const read of [en, ar]) {
    vote(read.value);
    if (read.page !== null && read.page !== undefined && read.page !== read.value) vote(read.page);
  }
  vote(en.row ? amountInWords(doc, en.row) : null);
  if (!votes.size) return { value: null, sure: false };
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  const [value, count] = ranked[0];
  if (ranked.length === 1) return { value, sure: count >= 2 || [en, ar].some((read) => read.value === value && read.sure) };
  if (count >= 2 && ranked[1][1] < count) return { value, sure: true };
  return { value: en.value ?? ar.value ?? value, sure: false };
}

/** A value read in English and in Arabic: sure when both say the same, the English kept but marked when they differ. */
function bothWays(en, ar) {
  if (en.value && ar.value) return en.value === ar.value ? { value: en.value, sure: true } : { value: en.value, sure: false, clash: true };
  return en.value ? en : ar;
}

/** A run of digits beside a label, among its next few words. */
async function figuresBeside(doc, hit, least = 6, most = 15) {
  if (!hit) return { value: "", sure: false };
  const word = sideOf(hit.row, hit.label)
    .slice(0, 6)
    .find((w) => digitsOf(w.text).length >= least && digitsOf(w.text).length <= most && !/[A-Za-z]{2}/.test(w.text));
  return word ? digitsOn(doc, hit.row, [digitsOf(word.text).length], [word]) : { value: "", sure: false };
}

const CURRENCIES = [
  [/\bQAR\b|Qatari\s+Riyals?|ريال\s+قطري/i, "QAR"], [/\bSAR\b|Saudi\s+Riyals?|ريال\s+سعودي/i, "SAR"],
  [/\bAED\b|Dirhams?|درهم/i, "AED"], [/\bKWD\b|Kuwaiti\s+Dinars?|دينار\s+كويتي/i, "KWD"], [/\bBHD\b|Bahraini\s+Dinars?/i, "BHD"],
  [/\bOMR\b|Omani\s+Ria[ls]s?|ريال\s+عماني/i, "OMR"], [/\bUSD\b|US\s+Dollars?/i, "USD"], [/\bEUR\b|Euros?\b/i, "EUR"],
];

// The pay lines of a contract: the name an allowance is filed under, its English label and its Arabic one.
const ALLOWANCES = [
  ["Food", /^(Food|Living|Subsistence)\s+allowance:?$/i, saysPair(["بدل"], ["معيشة", "المعيشة", "طعام", "الطعام", "غذاء", "تغذية"])],
  ["Transport", /^Transport(ation)?\s+allowance:?$/i, saysPair(["بدل"], ["التنقل", "تنقل", "النقل", "نقل", "مواصلات", "المواصلات"])],
  ["Housing", /^(Accommodation|Housing)\s+allowance:?$/i, saysPair(["بدل"], ["سكن", "السكن"])],
  ["Phone", /^(Phone|Mobile|Telephone)\s+allowance:?$/i, saysPair(["بدل"], ["هاتف", "الهاتف", "اتصال", "اتصالات"])],
  ["Other", /^Others?:?$/i, saysArabic("أخرى", "اخرى", "أخري")],
];
const PROVIDED = /^(available|provided|free|included|furnished)$/i;
const PROVIDED_AR = ["متوفر", "متوفرة", "مؤمن", "مؤمنة", "مجاني", "مجانا"];

/** Arabic words in a row from a place rightwards, up to a wide gap: the first may sit some way off. */
function arabicRunFrom(row, x, firstGap) {
  const run = [];
  let edge = x;
  for (const word of row.words.filter((w) => w.x0 >= x - 2).sort((a, b) => a.x0 - b.x0)) {
    if (word.x0 - edge > row.h * (run.length ? 2.5 : firstGap)) break;
    if (!ARABIC.test(word.text)) break;
    run.push(word);
    edge = word.x1;
  }
  return run;
}

/** The page pass's own reading of some Arabic words, in reading order: one more reading, made another way. */
const pageWords = (words) =>
  [...words]
    .sort((a, b) => b.x1 - a.x1)
    .map((w) => arabicText(w.text))
    .filter((word) => arabicKey(word).length > 1);

/**
 * The employer's name in Arabic. The ministry's contract prints it twice on
 * one line: in the Arabic column before "بصفته صاحب العمل", to its right; and
 * in the English column after "in his capacity as the Employer". From a scan,
 * the readings of both copies count together.
 */
async function employerArabic(doc) {
  const hit = labelled(doc, saysArabic("بصفته", "بصفتها"));
  if (!hit) return "";
  const { row, label } = hit;
  // The name is set against the right edge of its column, some way from the label.
  const run = arabicRunFrom(row, label.x1, 30);
  if (doc.exact(row)) return run.length ? pageWords(run).join(" ") : "";
  const english = latinLabel(row, /^Employer:?$/i);
  const copy = english && english.x1 < label.x0 ? arabicRunFrom(row, english.x1, 4).filter((w) => w.x1 < label.x0) : [];
  const readings = [];
  for (const words of [run, copy]) {
    if (!words.length) continue;
    const box = union(words);
    readings.push(...(await arabicReadings(doc, row, { ...box, x0: box.x0 - row.h * 0.6, x1: box.x1 + row.h * 0.6 }, ["بصفته"])));
    readings.push(pageWords(words));
  }
  return arabicCompanyFrom(readings.filter((words) => words.length), row);
}

/** The words of a value beside its label, as text: Latin words joined, or Arabic words in reading order. */
const valueText = (words) => words.map((w) => strip(w.text)).filter(Boolean).join(" ");

/**
 * An employment contract, as Qatar's Ministry of Labour prints the attested
 * electronic one (English on the left, Arabic on the right, both saying the
 * same) and as most bilingual contracts label their lines. The values HR
 * keeps on the staff file: who, from when, for how long, doing what, and for
 * how much. A value printed both ways is sure when both say the same.
 */
async function contract(doc) {
  const out = blank();
  out.kind = "contract";
  const c = { start_date: "", term_months: null, unlimited: false, end_date: "", probation_months: null, probation_days: null, probation_end: "", id_number: "", check_link: "", pay: null, unsure: new Set() };

  // The contract's number: the ministry prints it only in the barcode at the top (WP-yymmdd-nnnnnnn).
  const codes = [...doc.codes, ...(await doc.moreCodes())];
  const ministry = codes.find((code) => /^WP-\d{6}-\d{4,}$/.test(code));
  if (ministry) put(out, "number", { value: ministry, sure: true });
  else {
    const printed = labelled(doc, either(says(/^(Contract|Agreement)\s+(No|Number|Ref(erence)?)\.?:?$/i), saysPair(["رقم"], ["العقد"])));
    if (printed) put(out, "number", await codeAmong(doc, printed.row, sideOf(printed.row, printed.label)));
  }
  for (const code of codes) {
    try {
      const link = new URL(code);
      if (link.protocol === "https:" && /(^|\.)mol\.gov\.qa$/i.test(link.hostname) && code.length <= 500) c.check_link = code;
    } catch {
      // Not a link.
    }
  }

  // The day it was signed, and the day work starts.
  const signed = bothWays(
    await dateFor(doc, labelled(doc, says(/^(corresponding\s+to|Date\s+of\s+(the\s+)?contract|Contract\s+date):?$/i, 4))),
    await dateFor(doc, labelled(doc, either(saysArabic("الموافق"), saysPair(["تاريخ"], ["العقد", "التعاقد"]))))
  );
  // The ministry's number holds the day too.
  const coded = ministry ? parseDate(`20${ministry.slice(3, 5)}-${ministry.slice(5, 7)}-${ministry.slice(7, 9)}`) : "";
  put(out, "issued", signed.value && coded === signed.value ? { value: signed.value, sure: true } : signed);
  const start = bothWays(
    await dateFor(doc, labelled(doc, says(/^(Working\s+start\s+date|Start(ing)?\s+date|Date\s+of\s+(joining|commencement)|Joining\s+date|Commencement\s+date):?$/i, 4)), { wrap: true }),
    await dateFor(doc, labelled(doc, saysPair(["تاريخ"], ["مباشرة", "بدء", "بداية", "الالتحاق"])), { wrap: true })
  );
  c.start_date = start.value || "";
  if (start.value && !start.sure) c.unsure.add("start_date");

  // Who: the employee's name in both scripts, nationality and personal number.
  const name = labelled(doc, says(/^(Name\s+of\s+(the\s+)?(Employee|Worker)|(Employee|Worker)('?s)?\s+Name):?$/i, 4));
  if (name) put(out, "holder_name", await latinName(doc, name.row, sideOf(name.row, name.label)));
  const NAME_LABELS = [...NAME_AR, "اسم", "إسم", "العامل", "الموظف"];
  const nameAr = labelled(doc, saysPair(["اسم", "إسم", "الاسم"], ["العامل", "الموظف"]));
  if (nameAr) {
    const readings = await arabicBeside(doc, nameAr.row, nameAr.label, NAME_LABELS);
    // The page pass's own reading of the name, beside the label: one more reading, made another way.
    if (!doc.exact(nameAr.row)) {
      const page = sideOf(nameAr.row, nameAr.label)
        .filter((w) => ARABIC.test(w.text) && arabicKey(w.text).length > 1)
        .map((w) => arabicText(w.text))
        .filter(Boolean);
      if (page.length) readings.push(page);
    }
    out.holder_name_arabic = arabicNameFrom(readings, out.holder_name, nameAr.row);
    // The PDF's own text with no English name to check it against is still the PDF's own text.
    if (!out.holder_name_arabic && !out.holder_name && doc.exact(nameAr.row) && readings.length) out.holder_name_arabic = readings[0].join(" ");
  }
  out.nationality = nationalityOf(doc);
  const idEn = await figuresBeside(doc, labelled(doc, says(/^(Personal\s+ID|QID|Qatar\s+ID|ID\s+No|Civil\s+ID)\b/i, 2)));
  const idAr = await figuresBeside(doc, labelled(doc, saysPair(["الرقم"], ["الشخصي"])));
  let id = bothWays(idEn, idAr);
  // The two sides read differently: one built as a Qatar ID is built is taken over one that is not, still for HR to check.
  if (id.clash && !insideQatarId(idEn.value) && insideQatarId(idAr.value)) id = { value: idAr.value, sure: false };
  c.id_number = id.value || "";
  if (id.value && !id.sure) c.unsure.add("id_number");
  const inside = insideQatarId(c.id_number);
  if (inside?.country) {
    if (!out.nationality) out.nationality = inside.country.nationality;
    else if (out.nationality !== inside.country.nationality) out.unsure.add("nationality");
  }
  const place = labelled(doc, says(/^Place\s+of\s+(the\s+)?contract:?$/i, 4));
  const country = place ? countryAmong(sideOf(place.row, place.label)) : null;
  if (country) out.issuing_country = country.country;

  // The employer: in Arabic before "in his capacity as the Employer"; in English where the contract prints it.
  out.sponsor_arabic = await employerArabic(doc);
  // A label that starts its line, with its colon: "The First Party shall …" is a sentence, not where the employer is named.
  const employer = labelled(doc, opens(says(/^(First\s+Party|Employer|Company)(\s+Name)?:$/i, 2)));
  // Or before "in his capacity as the Employer", on the line under "First Party:".
  const capacity = labelled(doc, says(/^in\s+(his|its|her)\s+capacity$/i, 3));
  const named = [
    employer ? { row: employer.row, words: sideOf(employer.row, employer.label) } : null,
    capacity ? { row: capacity.row, words: capacity.row.words.slice(0, capacity.label.first) } : null,
  ].find((found) => found && found.words.some((w) => /[A-Za-z]{2}/.test(w.text)));
  if (named) {
    const words = named.words.filter((w) => /^[A-Za-z0-9&.,'()-]+$/.test(w.text));
    if (words.length && words.length <= 10 && words.every((w) => w.conf >= 80)) {
      out.sponsor = words.map((w) => w.text).join(" ").replace(/^[\s,;:]+|[\s,;:]+$/g, "");
      if (!doc.exact(named.row, words)) out.unsure.add("sponsor");
    }
  }

  // What: the profession, in both languages.
  // "in his profession as …", or a labelled line: a word like "position" in a sentence is not a label.
  const job = labelled(doc, says(/^((profession|occupation|designation|position)\s+as|(profession|occupation|designation|position|job\s+title):)$/i, 3));
  if (job) {
    const words = sideOf(job.row, job.label);
    if (words.length && words.length <= 6 && !words.some((w) => /\d/.test(w.text)) && words.every((w) => w.conf >= 80)) {
      out.occupation = words.map((w) => w.text).join(" ").replace(/^[\s:]+|[\s,;:.]+$/g, "");
    }
  }
  const jobAr = labelled(doc, saysArabic("بمهنة", "بمهنه", "المهنة", "المهنه"));
  if (jobAr) {
    const readings = await arabicBeside(doc, jobAr.row, jobAr.label, ["بمهنة", "المهنة"]);
    if (doc.exact(jobAr.row)) out.occupation_arabic = readings.length ? readings[0].join(" ") : "";
    else {
      // A known occupation; or, from the scan, one that three readings (the page pass's among them) read the same.
      const page = pageWords(runBeside(jobAr.row, jobAr.label).filter((w) => ARABIC.test(w.text)));
      const all = page.length ? [...readings, page] : readings;
      const known = occupationFrom(all);
      out.occupation_arabic = known ? known.arabic : arabicCompanyFrom(all, jobAr.row);
    }
  }

  // How long: the term and the probation, in both languages.
  const term = spanBothWays(
    doc,
    labelled(doc, says(/^(Contract\s+(term|period|duration)|(Term|Duration|Period)\s+of\s+(the\s+)?contract):?$/i, 4)),
    labelled(doc, saysPair(["مدة", "مده"], ["العقد"]))
  );
  if (term.span) {
    c.unlimited = Boolean(term.span.unlimited);
    if (term.span.months) c.term_months = term.span.months;
    if (!term.sure) c.unsure.add("term");
  }
  if (c.start_date && c.term_months) {
    c.end_date = lastDayOf(c.start_date, { months: c.term_months });
    out.expires = c.end_date;
    out.expires_from_term = true;
  }
  const probation = spanBothWays(
    doc,
    labelled(doc, says(/^Probation(ary)?(\s+period)?:?$/i, 2)),
    labelled(doc, either(saysPair(["فترة", "فتره"], ["الاختبار", "التجربة", "التجربه"]), saysArabic("الاختبار")))
  );
  if (probation.span && !probation.span.unlimited) {
    if (probation.span.months !== undefined) c.probation_months = probation.span.months;
    else c.probation_days = probation.span.days;
    if (c.start_date && (probation.span.months || probation.span.days)) c.probation_end = lastDayOf(c.start_date, probation.span);
    if (!probation.sure) c.unsure.add("probation");
  }

  // For how much: basic pay, each allowance and the monthly total, checked against each other.
  const basic = await amountOf(doc, says(/^basic\s+(salary|wage|pay)(\s+of)?:?$/i, 3), saysArabic("أساسي", "اساسي"));
  if (basic.value !== null) {
    const pay = { currency: "", basic: basic.value, allowances: [], housing: "", housing_kind: "", total: null, adds_up: null };
    const unsure = new Set(basic.sure ? [] : ["basic"]);
    for (const [allowance, latin, arabic] of ALLOWANCES) {
      const amount = await amountOf(doc, opens(says(latin, 2)), opens(arabic));
      if (amount.value) {
        pay.allowances.push({ name: allowance, amount: amount.value });
        if (!amount.sure) unsure.add(allowance);
      } else if (allowance === "Housing") {
        // Housing the employer gives in kind, not in money.
        const hit = labelled(doc, opens(says(latin, 2)));
        const hitAr = labelled(doc, opens(arabic));
        const given = (hit && sideOf(hit.row, hit.label).some((w) => PROVIDED.test(strip(w.text)))) || (hitAr && sideOf(hitAr.row, hitAr.label).some((w) => PROVIDED_AR.some((word) => isArabic(strip(w.text), word))));
        if (given) pay.housing = "provided";
      }
    }
    const kind = labelled(doc, opens(says(/^Acc?om+[eo]dation\s+from\s+(the\s+)?employer:?$/i, 4)));
    if (kind) {
      const words = sideOf(kind.row, kind.label).filter((w) => /^[A-Za-z]+$/.test(strip(w.text)));
      if (words.length && words.length <= 3 && words.every((w) => w.conf >= 80)) pay.housing_kind = valueText(words);
    }
    const total = await amountOf(doc, says(/^Total(\s+monthly)?\s+(payment|salary|wage|pay|remuneration)s?:?$/i, 3), saysPair(["اجمالي", "إجمالي", "مجموع"], ["الأجر", "الاجر", "الراتب"]));
    if (total.value !== null) {
      pay.total = total.value;
      if (!total.sure) unsure.add("total");
      pay.adds_up = Math.abs(pay.basic + pay.allowances.reduce((sum, a) => sum + a.amount, 0) - pay.total) < 0.01;
      // Lines that do not add up to the total: one of them, or a line missed, is wrong.
      if (!pay.adds_up) unsure.add("total");
    }
    const money = labelled(doc, says(/^basic\s+(salary|wage|pay)/i, 2));
    const said = [money ? money.row.text : "", doc.flat].find((text) => CURRENCIES.some(([pattern]) => pattern.test(text)));
    if (said) pay.currency = CURRENCIES.find(([pattern]) => pattern.test(said))[1];
    pay.unsure = [...unsure];
    c.pay = pay;
  }

  out.contract = { ...c, unsure: [...c.unsure] };
  if (/[٠-٩]/.test(doc.flat) && !out.issued && !c.start_date) {
    out.notes.push("Numbers on this contract are printed in Arabic numerals, which were not read: type the dates.");
  }
  return out;
}

// ------------------------------------------------------------- which one --

const arabicRow = (doc, ...sets) => doc.rows.some((row) => sets.every((labels) => arabicLabel(row, ...labels)));
const CONTRACT = /\b(Employment|Work|Labou?r|Service)\s+(Contract|Agreement)\b|\bContract\s+of\s+Employment\b|\bElectronic\s+Contract\b/i;

function kindOf(doc) {
  // A title set with a space between its letters (D R I V I N G) is put back together.
  const flat = doc.flat.replace(/\b([A-Z]) (?=[A-Z]\b)/g, "$1");
  if (mrzRows(doc)) return "passport";
  // A contract names the employer and the employee as its two parties. It mentions visas and residence permits, so it is known first.
  if (CONTRACT.test(flat) || (/\bFirst\s+Party\b/i.test(flat) && /\bSecond\s+Party\b/i.test(flat) && /\bEmploy(er|ee)\b/i.test(flat)) || arabicRow(doc, ["عقد"], ["العمل", "عمل"])) {
    return "contract";
  }
  if (/DRIVING\s*LICEN[SC]E/i.test(flat) || arabicRow(doc, ["رخصة"], ["سوق", "قيادة"]) || (/FIRST\s+ISSUE/i.test(flat) && /VALIDITY/i.test(flat))) return "driving_licence";
  if (/Residency\s+Permit/i.test(flat) || arabicRow(doc, ["رخصة"], ["إقامة"]) || (/State\s+Of\s+Qatar/i.test(flat) && /\bID\.?\s*No\b/i.test(flat))) return "qid";
  if (/\bE-?\s?Visa\b|\bVisa\s+(No|Number|Type)\b|Hayya|Entry\s+Visa/i.test(flat) || arabicRow(doc, ["تأشيرة", "تاشيرة"])) return "visa";
  if (/Health\s+Card/i.test(flat) || arabicRow(doc, ["الصحية"])) return "health_card";
  if (/Work\s+Permit|Labou?r\s+Card/i.test(flat)) return "work_permit";
  if (/Residen(ce|t)\s+(ID|Permit|Card)|Iqama/i.test(flat) || arabicRow(doc, ["بطاقة", "هوية"], ["إقامة", "مقيم"])) return "residence_permit";
  return "unknown";
}

async function read(doc) {
  const kind = kindOf(doc);
  if (kind === "qid") return qatarId(doc);
  if (kind === "contract") return contract(doc);
  if (kind === "visa") return visa(doc);
  if (kind === "driving_licence") {
    const qatari = /Traffic\s+Department|State\s+of\s+Qatar|FIRST\s+ISSUE/i.test(doc.flat) || arabicRow(doc, ["الشخصي", "الشخصى"]);
    return qatari ? qatarLicence(doc) : other(doc, kind);
  }
  // A passport is known by its machine-readable lines, looked for where nothing else was recognised.
  if (kind === "passport" || kind === "unknown") {
    const readings = await machineReadings(doc);
    if (readings.length) return passport(doc, readings);
  }
  return other(doc, kind === "passport" ? "unknown" : kind);
}

module.exports = { read, kindOf, insideQatarId, blank, englishNumber, englishSpan, arabicSpan, lastDayOf };
