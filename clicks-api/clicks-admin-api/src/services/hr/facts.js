/**
 * What the documents on a staff file say, set against the file and against
 * each other:
 *
 *  - issues: differences HR should look at ("needs a look"), such as a name,
 *    a date of birth or a number that one document prints one way and the
 *    file or another document another way, a passport the QID no longer
 *    lists, a sponsor that is not the company, or pay that is not the
 *    contract's;
 *  - deadlines: the days coming up that come from the documents: the end of
 *    probation, the end of a fixed contract, the last day a visit visa
 *    allows, a passport running out before the QID can be renewed;
 *  - the person's identity as the government papers print it, for letters.
 *
 * It works from what was read off each document's scan (HrDocument.read)
 * and what was typed on the file. A value the reader was unsure of is not
 * held against anything. Nothing here is saved.
 */
const { HrEmployee, HrDocument, HrCompensation } = require("../../../../clicks-shared/models");
const { DOCUMENT_LABELS, APP_DOCUMENTS } = require("./staff");
const { cc, dayOf, today, addDays, daysBetween, fromDay, getSettings } = require("./common");
const countries = require("./localReader/countries");
const { englishSpan, lastDayOf } = require("./localReader/layouts");

// ----------------------------------------------------------------- names --

/** The words of a name, without case, marks or punctuation. */
const nameWords = (name) =>
  String(name || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1);

/** The words of a name in Arabic, with the spellings that vary from one document to the next made one. */
const arabicWords = (name) =>
  String(name || "")
    .normalize("NFKC")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[آأإٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .split(/[^ء-ي]+/)
    .filter((word) => word.length > 1);

/** True when one name's words are all in the other: "Arjun Nair" and "NAIR ARJUN KUMAR". */
function sameWords(a, b) {
  const [short, long] = [a, b].sort((x, y) => x.length - y.length);
  return short.length > 0 && short.every((word) => long.includes(word));
}

/** "same", or "partial" when the document prints one name (a first name alone) and the file has more. */
const matched = (printed, filed) => (printed.length === 1 && filed.length > 1 ? "partial" : "same");

/**
 * Whether the name on a document is the staff file's: "same", "partial"
 * (only one of the names is printed, and it is one of the file's),
 * "different", "unknown" (the document's name is in a script the file has
 * no name in) or "none" (no name was read). The Latin name decides when both
 * have one; a name printed only in Arabic is compared with the file's Arabic name.
 */
function nameMatch(reading, employee) {
  if (!employee) return "none";
  const latin = nameWords(reading.holder_name);
  const arabic = arabicWords(reading.holder_name_ar);
  if (!latin.length && !arabic.length) return "none";
  const fileLatin = nameWords(employee.name);
  const fileArabic = arabicWords(employee.nameAr || employee.name);
  if (latin.length && fileLatin.length) return sameWords(latin, fileLatin) ? matched(latin, fileLatin) : "different";
  if (arabic.length && fileArabic.length) return sameWords(arabic, fileArabic) ? matched(arabic, fileArabic) : "different";
  return "unknown";
}

/** A name in capitals as a letter prints it: "ARJUN AL-NAIR" to "Arjun Al-Nair". */
const titleCase = (name) =>
  String(name || "")
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (_, before, letter) => before + letter.toUpperCase())
    .trim();

// ---------------------------------------------------------------- values --

const digits = (value) => String(value || "").replace(/\D/g, "");
const code = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const longDay = (day) =>
  day ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(fromDay(day)) : "";
const money = (amount) => Number(amount || 0).toLocaleString("en-GB", { maximumFractionDigits: 2 });
const totalOf = (pay) => (pay ? pay.basic + (pay.allowances || []).reduce((sum, a) => sum + a.amount, 0) : 0);

/** A country, however a document or a person wrote it: "Indian", "India", "هندي". */
const countryOf = (text) => {
  const found = countries.fromName(text) || countries.fromArabic(text);
  return found ? found.code : String(text || "").trim().toLowerCase();
};

/** What was read off a document's scan, or null. */
const readOf = (doc) => (doc?.read?.fields && doc.read.fields.readable !== false ? doc.read.fields : null);
/** A value read off a scan, when the reader was sure of it. */
const sure = (fields, key) => (fields && fields[key] && !(fields.unsure || []).includes(key) ? fields[key] : "");
const contractSure = (contract, key, mark = key) => (contract && contract[key] && !(contract.unsure || []).includes(mark) ? contract[key] : "");
const labelOf = (doc) => doc.title || DOCUMENT_LABELS[doc.type] || doc.type;
/** "the QID read on 13 Dec 2026" */
const fromText = (doc) => `the ${labelOf(doc)}${doc.read?.at ? ` read on ${longDay(dayOf(doc.read.at))}` : ""}`;
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Legal forms and filler that a company's name is printed with, or without.
const COMPANY_FILLER = new Set(["wll", "llc", "spc", "qpsc", "qfz", "co", "company", "est", "establishment", "the", "and", "for"]);
const COMPANY_FILLER_AR = new Set(["شركه", "مؤسسه", "ذات", "مسووليه", "مسؤوليه", "محدوده", "ذمم", "شمم", "و"]);
const companyWords = (name) => nameWords(String(name || "").replace(/\bw\.?\s*l\.?\s*l\.?/gi, " wll ")).filter((w) => !COMPANY_FILLER.has(w));
const companyWordsAr = (name) => arabicWords(name).filter((w) => !COMPANY_FILLER_AR.has(w));

/** The one document of a kind on a file: the one changed last, when there are more. */
const one = (docs, type) =>
  docs.filter((d) => d.type === type).sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))[0] || null;

// ---------------------------------------------------------------- issues --

/**
 * The differences between a staff file and its documents. Each is
 * { key, sig, tone, text, pay }: `key` names the difference, `sig` the
 * values compared (a difference HR looked at and left shows again when they
 * change), `pay` marks those only HR managers and head office may see.
 */
function issuesFor(employee, docs, { settings = null, payNow = null, showsPay = false } = {}) {
  const issues = [];
  const add = (key, values, tone, text, pay = false) => issues.push({ key, sig: values.map((v) => String(v ?? "")).join("|"), tone, text, pay });
  const read = docs.filter(readOf);

  // One person, one name, one birthday, one nationality on every paper.
  const born = dayOf(employee.dateOfBirth);
  const births = new Map();
  const nations = new Map();
  for (const doc of read) {
    const f = readOf(doc);
    if (nameMatch(f, employee) === "different") {
      const printed = f.holder_name || f.holder_name_ar;
      add(`name:${doc.type}`, [printed, employee.name], "amber", `${capital(fromText(doc))} is in the name ${printed}. The staff file is ${employee.name}'s.`);
    }
    const ar = arabicWords(f.holder_name_ar);
    if (ar.length > 1 && employee.nameAr && !sameWords(ar, arabicWords(employee.nameAr))) {
      add(`name_ar:${doc.type}`, [f.holder_name_ar, employee.nameAr], "amber", `${capital(fromText(doc))} prints the name in Arabic as ${f.holder_name_ar}. The staff file has ${employee.nameAr}.`);
    }
    const birth = sure(f, "date_of_birth");
    if (birth) {
      if (born && birth !== born) {
        add(`birth:${doc.type}`, [birth, born], "amber", `${capital(fromText(doc))} gives the date of birth as ${longDay(birth)}. The staff file says ${longDay(born)}.`);
      }
      if (!births.has(birth)) births.set(birth, doc);
    }
    const nationality = sure(f, "nationality");
    if (nationality) {
      if (employee.nationality && countryOf(nationality) !== countryOf(employee.nationality)) {
        add(`nationality:${doc.type}`, [nationality, employee.nationality], "amber", `${capital(fromText(doc))} gives the nationality as ${nationality}. The staff file says ${employee.nationality}.`);
      }
      const key = countryOf(nationality);
      if (!nations.has(key)) nations.set(key, { nationality, doc });
    }
  }
  if (!born && births.size > 1) {
    const list = [...births.entries()].map(([day, doc]) => `${longDay(day)} on the ${labelOf(doc)}`);
    add("birth:documents", [...births.keys()].sort(), "amber", `The documents do not agree on the date of birth: ${list.join(", ")}.`);
  }
  if (!employee.nationality && nations.size > 1) {
    const list = [...nations.values()].map(({ nationality, doc }) => `${nationality} on the ${labelOf(doc)}`);
    add("nationality:documents", [...nations.keys()].sort(), "amber", `The documents do not agree on the nationality: ${list.join(", ")}.`);
  }

  // What was typed against what the scan of the same document shows.
  for (const doc of read) {
    const f = readOf(doc);
    const fromApp = APP_DOCUMENTS[doc.type] && employee.technician;
    const typedNumber = code(doc.number);
    const readNumber = code(sure(f, "number"));
    if (typedNumber && readNumber && typedNumber !== readNumber) {
      add(`typed:${doc.type}:number`, [typedNumber, readNumber], "amber", `The ${labelOf(doc)} number on file is ${doc.number}. Its scan, read on ${longDay(dayOf(doc.read.at))}, shows ${f.number}.`);
    }
    // A technician's permit and licence dates are kept in the technician app; a visa's expiry may stand for its last date to enter.
    if (!fromApp && !f.expires_is_last_entry) {
      for (const [key, typed, word] of [["expires", dayOf(doc.expiresAt), "expiry date"], ["issued", dayOf(doc.issuedAt), "issue date"]]) {
        const seen = sure(f, key);
        if (typed && seen && typed !== seen) {
          add(`typed:${doc.type}:${key}`, [typed, seen], "amber", `The ${labelOf(doc)} ${word} on file is ${longDay(typed)}. Its scan shows ${longDay(seen)}.`);
        }
      }
    }
  }

  // The QID number: the card, the contract and a Qatar driving licence (its number is the QID number) print the same one.
  const qid = one(docs, "qid");
  const qidFields = readOf(qid);
  const qidNumber = digits(qid?.number) || digits(sure(qidFields, "number"));
  if (qid && cc() === "QA" && digits(qid.number) && digits(qid.number).length !== 11) {
    add("qid:length", [digits(qid.number)], "amber", `The QID number on file, ${qid.number}, is not 11 digits. The bank turns down a salary line with a wrong QID number.`);
  }
  const contract = one(docs, "contract");
  const terms = readOf(contract)?.contract || null;
  const contractId = digits(contractSure(terms, "id_number"));
  if (qidNumber && contractId && contractId.length === qidNumber.length && contractId !== qidNumber) {
    add("qid:contract", [contractId, qidNumber], "amber", `The personal number on ${fromText(contract)} is ${contractId}. The QID on file is ${qidNumber}.`);
  }
  const licence = one(docs, "driving_licence");
  const licenceNumber = digits(sure(readOf(licence), "number"));
  if (cc() === "QA" && qidNumber.length === 11 && licenceNumber.length === 11 && licenceNumber !== qidNumber) {
    add("qid:licence", [licenceNumber, qidNumber], "amber", `${capital(fromText(licence))} has the number ${licenceNumber}. A Qatar licence carries the holder's QID number, and the QID on file is ${qidNumber}.`);
  }

  // The passport the QID lists against the passport on file.
  const listed = code(sure(qidFields, "passport_number"));
  const listedUntil = sure(qidFields, "passport_expires");
  const passport = one(docs, "passport");
  const passportNumber = code(passport?.number) || code(sure(readOf(passport), "number"));
  const passportUntil = dayOf(passport?.expiresAt) || sure(readOf(passport), "expires");
  if (listed && !passport) {
    add("passport:missing", [listed], "blue", `The back of the QID lists passport ${listed}${listedUntil ? `, valid to ${longDay(listedUntil)}` : ""}. There is no passport on the staff file: add a copy.`);
  } else if (listed && passportNumber && listed !== passportNumber) {
    if (listedUntil && passportUntil && listedUntil > passportUntil) {
      add("passport:old", [listed, passportNumber], "amber", `The QID lists a newer passport, ${listed} valid to ${longDay(listedUntil)}, than the one on the staff file, ${passportNumber} valid to ${longDay(passportUntil)}. Ask for a copy of the new passport.`);
    } else if (listedUntil && passportUntil && passportUntil > listedUntil) {
      add("passport:qid_old", [listed, passportNumber], "amber", `The passport on file, ${passportNumber}, is newer than the one the QID lists, ${listed}. The new passport has to be recorded with the Ministry of Interior, and the QID's back then shows it.`);
    } else {
      add("passport:number", [listed, passportNumber], "amber", `The passport on file is ${passportNumber}. The back of the QID lists ${listed}.`);
    }
  }

  // The sponsor on the QID is the company the person works for.
  const company = settings?.company || {};
  const sponsor = sure(qidFields, "sponsor");
  const sponsorAr = sure(qidFields, "sponsor_ar");
  let otherSponsor = "";
  if (sponsor && companyWords(company.legalName).length && companyWords(sponsor).length) {
    if (!sameWords(companyWords(sponsor), companyWords(company.legalName))) otherSponsor = sponsor;
  } else if (sponsorAr && companyWordsAr(company.legalNameAr).length && companyWordsAr(sponsorAr).length) {
    if (!sameWords(companyWordsAr(sponsorAr), companyWordsAr(company.legalNameAr))) otherSponsor = sponsorAr;
  }
  if (otherSponsor) {
    add("sponsor", [otherSponsor], "amber", `The QID names ${otherSponsor} as the sponsor, not ${company.legalName || company.legalNameAr}. The person may be sponsored by another employer: check before paying them through the company's salary file.`);
  }

  // The contract's terms against the file's. End of service counts from the file's start date.
  if (terms) {
    const started = dayOf(employee.startDate);
    const start = contractSure(terms, "start_date");
    if (start && started && start !== started) {
      add("contract:start", [start, started], "amber", `${capital(fromText(contract))} says work started on ${longDay(start)}. The staff file says ${longDay(started)}, and end-of-service pay counts from it.`);
    } else if (start && !started) {
      add("contract:start", [start, ""], "blue", `${capital(fromText(contract))} says work started on ${longDay(start)}. The staff file has no start date.`);
    }
    const ends = dayOf(employee.contractEnd);
    const end = contractSure(terms, "end_date", "term");
    if (end && ends && end !== ends) {
      add("contract:end", [end, ends], "amber", `${capital(fromText(contract))} runs to ${longDay(end)}. The staff file says it ends on ${longDay(ends)}.`);
    }
    if (terms.unlimited && employee.contractType === "fixed") {
      add("contract:type", ["unlimited", "fixed"], "amber", `${capital(fromText(contract))} is unlimited. The staff file says it is for a fixed term.`);
    }
    const probation = contractSure(terms, "probation_end", "probation");
    const probationEnd = dayOf(employee.probationEnd);
    // An extended probation ends later than the contract says, on purpose.
    if (probation && probationEnd && probation !== probationEnd && employee.probation?.outcome !== "extended") {
      add("contract:probation", [probation, probationEnd], "amber", `${capital(fromText(contract))} has the probation end on ${longDay(probation)}. The staff file says ${longDay(probationEnd)}.`);
    }
    const pay = terms.pay;
    if (showsPay && pay && pay.adds_up !== false && !(pay.unsure || []).length) {
      const total = pay.total ?? totalOf(pay);
      if (!payNow) {
        add("pay:contract", [total, pay.basic, "", ""], "blue", `${capital(fromText(contract))} pays ${money(total)} a month (basic ${money(pay.basic)}). There is no pay on the staff file.`, true);
      } else if (Math.abs(totalOf(payNow) - total) >= 0.01 || Math.abs(payNow.basic - pay.basic) >= 0.01) {
        add(
          "pay:contract",
          [total, pay.basic, totalOf(payNow), payNow.basic],
          "amber",
          `${capital(fromText(contract))} pays ${money(total)} a month (basic ${money(pay.basic)}). The pay on file is ${money(totalOf(payNow))} (basic ${money(payNow.basic)}), and payslips and end-of-service pay use it.`,
          true
        );
      }
    }
  }
  return showsPay ? issues : issues.filter((issue) => !issue.pay);
}

/** Issues HR has not looked at and left, and those it has (with who and why). */
function sortLooked(issues, employee) {
  const looked = new Map((employee.looked || []).map((l) => [l.key, l]));
  const open = [];
  const seen = [];
  for (const issue of issues) {
    const mark = looked.get(issue.key);
    if (mark && mark.sig === issue.sig) seen.push({ ...issue, looked: { by: mark.by, at: mark.at, note: mark.note } });
    else open.push(issue);
  }
  return { open, seen };
}

// ------------------------------------------------------------- deadlines --

/**
 * The days coming up that the file and its documents set: { key, day,
 * days_left, tone, text, action }. A document's own expiry is not here: the
 * documents list and its reminders already carry it.
 */
function deadlinesFor(employee, docs, { day = today() } = {}) {
  const items = [];
  if (employee.status === "left") return items;
  const add = (key, on, tone, text, action = "") => items.push({ key, day: on, days_left: daysBetween(day, on), tone, text, action });

  // Probation: confirm the person or extend it, until a decision is recorded for this end date.
  const probationEnd = dayOf(employee.probationEnd);
  const decided = employee.probation?.outcome && dayOf(employee.probation.end) === probationEnd;
  if (probationEnd && !decided) {
    const left = daysBetween(day, probationEnd);
    if (left <= 30 && left >= -60) {
      add(
        "probation",
        probationEnd,
        left < 0 ? "red" : "amber",
        left < 0 ? `Probation ended on ${longDay(probationEnd)}: confirm the person or extend it` : `Probation ends on ${longDay(probationEnd)}: confirm the person or extend it`,
        "probation"
      );
    }
  }

  // A fixed contract: start the renewal 60 days before it ends, and do it by 30.
  const contractEnd = dayOf(employee.contractEnd);
  if (contractEnd && employee.status !== "leaving") {
    const left = daysBetween(day, contractEnd);
    if (left <= 60 && left >= -30) {
      const text =
        left < 0
          ? `The contract ended on ${longDay(contractEnd)}: renew it, or set the last working day`
          : left <= 30
            ? `The contract ends on ${longDay(contractEnd)}: renew it now`
            : `The contract ends on ${longDay(contractEnd)}: start the renewal`;
      add("contract_end", contractEnd, left < 0 ? "red" : left <= 30 ? "amber" : "blue", text);
    }
  }

  // A visit or business visa with no QID yet: the last day the person may stay, if they entered on the last day allowed.
  const qid = one(docs, "qid");
  if (!qid || !(qid.number || readOf(qid))) {
    for (const doc of docs.filter((d) => ["visit_visa", "business_visa"].includes(d.type))) {
      const f = readOf(doc);
      const entry = sure(f, "last_entry_date");
      const stay = sure(f, "duration_of_stay");
      const span = stay ? englishSpan(stay) : null;
      if (!entry || !span || span.unlimited || !(span.months || span.days)) continue;
      const by = lastDayOf(entry, span);
      const left = daysBetween(day, by);
      if (left <= 60 && left >= -30) {
        add(
          `leave_by:${doc.type}`,
          by,
          left <= 14 ? "red" : "amber",
          `${labelOf(doc)}: must leave the country or get residency by ${longDay(by)} at the latest (last date to enter ${longDay(entry)}, then ${stay.toLowerCase()})`
        );
      }
    }
  }

  // A QID is renewed only on a passport with six months left: renew the passport first.
  const passport = one(docs, "passport");
  const passportUntil = dayOf(passport?.expiresAt) || sure(readOf(passport), "expires");
  const qidUntil = dayOf(qid?.expiresAt);
  if (passportUntil && qidUntil && passportUntil < addDays(qidUntil, 180)) {
    const first = passportUntil < qidUntil ? passportUntil : qidUntil;
    const left = daysBetween(day, first);
    if (left <= 180 && left >= -30) {
      add(
        "passport_before_qid",
        first,
        left <= 60 ? "amber" : "blue",
        passportUntil < qidUntil
          ? `The passport expires on ${longDay(passportUntil)}, before the QID (${longDay(qidUntil)}): renew the passport`
          : `The passport expires on ${longDay(passportUntil)}, less than 6 months after the QID (${longDay(qidUntil)}): renew the passport before the QID`
      );
    }
  }
  return items.sort((a, b) => a.days_left - b.days_left);
}

// --------------------------------------------------------------- payroll --

/**
 * What a payroll run should warn about a person, from their papers: a QID
 * number the bank will turn down or that is not the one on the card, a QID
 * that runs out before the month ends, a sponsor that is not the company,
 * pay that is not the contract's. A difference HR looked at and left is not
 * repeated here.
 */
function payrollWarnings(employee, docs, { settings = null, payNow = null, lastDay = today() } = {}) {
  const out = [];
  const qid = one(docs, "qid");
  if (qid) {
    const typed = digits(qid.number);
    const seen = digits(sure(readOf(qid), "number"));
    if (cc() === "QA" && typed && typed.length !== 11) out.push("The QID number on file is not 11 digits: the bank turns the salary line down");
    if (typed && seen && typed !== seen) out.push("The QID number on file is not the one on the card's scan");
    const until = dayOf(qid.expiresAt);
    if (until && until <= lastDay) out.push(`The QID ${until < today() ? "expired" : "expires"} on ${longDay(until)}`);
  }
  const { open } = sortLooked(issuesFor(employee, docs, { settings, payNow, showsPay: true }), employee);
  if (open.some((issue) => issue.key === "sponsor")) out.push("The QID names another sponsor, not the company");
  if (open.some((issue) => issue.key === "pay:contract" && issue.tone === "amber")) {
    out.push("The pay on file is not the employment contract's: see Needs a look");
  }
  return out;
}

// -------------------------------------------------------------- identity --

/**
 * The person as the government papers print them, for letters: the name,
 * the Arabic name, the nationality and the job title read off the QID (or
 * the passport), with the QID and passport numbers. A value the reader was
 * unsure of, or that was never read, is the staff file's.
 */
function officialIdentity(employee, docs) {
  const qid = one(docs, "qid");
  const passport = one(docs, "passport");
  const qf = readOf(qid);
  const pf = readOf(passport);
  const arabic = (name) => (arabicWords(name).length > 1 ? name : "");
  return {
    name: titleCase(sure(qf, "holder_name") || sure(pf, "holder_name")) || employee.name,
    name_ar: arabic(sure(qf, "holder_name_ar")) || arabic(sure(pf, "holder_name_ar")) || employee.nameAr || "",
    nationality: sure(qf, "nationality") || sure(pf, "nationality") || employee.nationality || "",
    qid: digits(qid?.number) || digits(sure(qf, "number")),
    passport: code(passport?.number) || code(sure(pf, "number")) || code(sure(qf, "passport_number")),
    job_title: sure(qf, "occupation") || employee.jobTitle || "",
    job_title_ar: sure(qf, "occupation_ar") || employee.jobTitleAr || "",
  };
}

// ---------------------------------------------------------------- loaders --

const payOn = (rows, day) => {
  let found = null;
  for (const row of rows) if (dayOf(row.effectiveFrom) <= day) found = row;
  return found;
};

/**
 * Issues and deadlines for each of these people: Map of id to { open, seen,
 * deadlines }. Pay issues only with `showsPay`.
 */
async function checksFor(employees, { settings = null, showsPay = false } = {}) {
  const ids = employees.map((e) => e._id);
  const [docs, payRows, country] = await Promise.all([
    HrDocument.find({ employee: { $in: ids } }).select("-override").lean(),
    showsPay ? HrCompensation.find({ employee: { $in: ids } }).sort({ effectiveFrom: 1, createdAt: 1 }).lean() : [],
    settings || getSettings(),
  ]);
  const group = (rows) => {
    const map = new Map();
    for (const row of rows) {
      const key = String(row.employee);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return map;
  };
  const docsOf = group(docs);
  const payOf = group(payRows);
  const day = today();
  const out = new Map();
  for (const employee of employees) {
    const key = String(employee._id);
    const mine = docsOf.get(key) || [];
    const rows = payOf.get(key) || [];
    const issues = employee.status === "left" ? [] : issuesFor(employee, mine, { settings: country, payNow: payOn(rows, day) || null, showsPay });
    out.set(key, { ...sortLooked(issues, employee), deadlines: deadlinesFor(employee, mine, { day }) });
  }
  return out;
}

/** Staff whose documents carry this number: a QID, passport, licence or permit number, or one read off a scan. */
async function staffWithNumber(q) {
  const wanted = code(q);
  if (wanted.length < 4) return [];
  // Typed numbers may have spaces or dashes: the number is looked for with any of them between its characters.
  const loose = new RegExp(wanted.split("").map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s-]?"), "i");
  const docs = await HrDocument.find({
    $or: [
      { number: loose },
      { "read.fields.number": loose },
      { "read.fields.passport_number": loose },
      { "read.fields.contract.id_number": loose },
    ],
  })
    .select("employee")
    .limit(200)
    .lean();
  return [...new Set(docs.map((d) => String(d.employee)))];
}

/** The people who need a look, with what: for the "Needs a look" page and the home page. */
async function everyone({ showsPay = false } = {}) {
  const [employees, settings] = await Promise.all([
    HrEmployee.find({ status: { $in: ["active", "leaving"] } }).sort({ name: 1 }).lean(),
    getSettings(),
  ]);
  const checks = await checksFor(employees, { settings, showsPay });
  return employees.map((employee) => ({ employee, ...checks.get(String(employee._id)) }));
}

module.exports = {
  nameWords,
  arabicWords,
  sameWords,
  nameMatch,
  titleCase,
  countryOf,
  readOf,
  issuesFor,
  sortLooked,
  deadlinesFor,
  payrollWarnings,
  officialIdentity,
  checksFor,
  staffWithNumber,
  everyone,
  payOn,
};
