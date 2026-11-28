function digitsOnly(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length > 8) return d.slice(-8);
  return d;
}

function normalizeSearchName(name) {
  return String(name || "").trim().toLowerCase();
}

/**
 * The digits of a phone number typed into a search box, in the form the
 * search_phone fields store (the last 8 digits, no country code).
 *
 * "+974 5551", "00974 5551" and "974 5551" all search for "5551": the stored
 * numbers carry no country code, so the typed one has to go. Without this
 * only "5551" found the customer (dispatcher QA, 28 Nov 2026). A bare "974"
 * is only taken as the code when local digits follow it; no Qatar number
 * starts with 9, so this cannot eat the start of a local one.
 */
function searchPhoneDigits(term) {
  const compact = String(term || "").trim().replace(/[\s()-]/g, "");
  let digits = compact.replace(/\D/g, "");
  const international = compact.startsWith("+") || compact.startsWith("00");
  if (compact.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("974") && (international || digits.length >= 7)) {
    digits = digits.slice(3);
  }
  if (digits.length > 8) digits = digits.slice(-8);
  return digits;
}

/**
 * A job or lead number as the lists show it ("#31CB01": "#" and the last
 * characters of the record's id), or the whole id. Returns the hex to match
 * at the end of the id, lowercased, or "".
 *
 * Typed with "#", any 4 to 24 hex characters count. Typed without it, the
 * term must mix letters and digits (a phone number has no letters, a name
 * no digits), so "31cb01" is a number but "5551" stays a phone search.
 */
function idSuffixTerm(term) {
  const raw = String(term || "").trim();
  const withHash = /^#\s*([0-9a-f]{4,24})$/i.exec(raw);
  if (withHash) return withHash[1].toLowerCase();
  if (/^[0-9a-f]{6,24}$/i.test(raw) && /[a-f]/i.test(raw) && /\d/.test(raw)) {
    return raw.toLowerCase();
  }
  return "";
}

/** Records whose id ends with this hex (see idSuffixTerm). */
function idSuffixClause(hex) {
  return {
    $expr: {
      $regexMatch: { input: { $toString: "$_id" }, regex: `${hex}$` },
    },
  };
}

function computeJobSearchFields(doc) {
  return {
    search_phone: digitsOnly(doc.clientMobileNumber),
    search_name: normalizeSearchName(doc.clientName),
  };
}

function computeLeadSearchFields(doc) {
  return {
    search_phone: digitsOnly(doc.clientMobileNumber),
    search_name: normalizeSearchName(doc.clientName),
  };
}

/** Build indexed prefix search filter for jobs/leads list endpoints. */
function buildPrefixSearchFilter(search, { phoneField, nameField, businessNameField }) {
  const term = String(search || "").trim();
  if (!term) return null;

  const { escapeRegex } = require("./escapeRegex");

  // "#31CB01", the number the job list shows for a job with no reference.
  const idHex = idSuffixTerm(term);
  if (idHex) return idSuffixClause(idHex);

  const digits = searchPhoneDigits(term);

  if (digits.length >= 4) {
    const escaped = escapeRegex(digits);
    return { [phoneField]: new RegExp(`^${escaped}`) };
  }

  const namePrefix = escapeRegex(normalizeSearchName(term));
  const or = [{ [nameField]: new RegExp(`^${namePrefix}`) }];
  if (businessNameField) {
    or.push({ [businessNameField]: new RegExp(`^${escapeRegex(term)}`, "i") });
  }
  return { $or: or };
}

/**
 * The Leads list search box: "Search name, phone, inquiry…".
 *   - a phone number, with or without +974 and spaces;
 *   - the start of the first name or of any later name (a surname);
 *   - any words of the inquiry;
 *   - the lead's number as the list shows it ("#A1B2C3D4").
 */
function buildLeadSearchFilter(search) {
  const term = String(search || "").trim().slice(0, 100);
  if (!term) return null;

  const { escapeRegex } = require("./escapeRegex");

  const idHex = idSuffixTerm(term);
  if (idHex) return idSuffixClause(idHex);

  const or = [];
  const phoneLike = /^[\d\s+()-]+$/.test(term);
  const digits = searchPhoneDigits(term);
  if (phoneLike && digits.length >= 4) {
    or.push({ search_phone: new RegExp(`^${escapeRegex(digits)}`) });
  } else {
    const name = escapeRegex(normalizeSearchName(term));
    or.push({ search_name: new RegExp(`^${name}`) });
    or.push({ search_name: new RegExp(`\\s${name}`) });
  }
  or.push({ inquiry: new RegExp(escapeRegex(term), "i") });
  return { $or: or };
}

function computeCustomerSearchFields(doc) {
  return {
    search_name: normalizeSearchName(`${doc.first_name || ""} ${doc.last_name || ""}`),
    search_phone: digitsOnly(doc.phone_number),
  };
}

function computeTechnicianSearchFields(doc) {
  return {
    search_name: normalizeSearchName(`${doc.firstName || ""} ${doc.lastName || ""}`),
    search_phone: digitsOnly(doc.phone),
  };
}

module.exports = {
  digitsOnly,
  normalizeSearchName,
  searchPhoneDigits,
  idSuffixTerm,
  computeJobSearchFields,
  computeLeadSearchFields,
  computeCustomerSearchFields,
  computeTechnicianSearchFields,
  buildPrefixSearchFilter,
  buildLeadSearchFilter,
};
