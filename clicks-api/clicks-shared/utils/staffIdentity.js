/**
 * A person's name, numbers and job as their government papers print them,
 * for the letters and forms HR issues. Shared by the HR portal
 * (services/hr/facts.js) and the technician app's salary advance form.
 */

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

/** A name in capitals as a letter prints it: "ARJUN AL-NAIR" to "Arjun Al-Nair". */
const titleCase = (name) =>
  String(name || "")
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (_, before, letter) => before + letter.toUpperCase())
    .trim();

const digits = (value) => String(value || "").replace(/\D/g, "");
const code = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** What was read off a document's scan, or null. */
const readOf = (doc) => (doc?.read?.fields && doc.read.fields.readable !== false ? doc.read.fields : null);
/** A value read off a scan, when the reader was sure of it. */
const sure = (fields, key) => (fields && fields[key] && !(fields.unsure || []).includes(key) ? fields[key] : "");

/** The one document of a kind on a file: the one changed last, when there are more. */
const one = (docs, type) =>
  docs.filter((d) => d.type === type).sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))[0] || null;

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

module.exports = { arabicWords, titleCase, digits, code, readOf, sure, one, officialIdentity };
