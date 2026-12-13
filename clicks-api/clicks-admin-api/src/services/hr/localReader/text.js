/**
 * Small tools for the text that comes off a scan: digits in either numeral
 * system, dates in the orders documents print them, Arabic words with the
 * spellings that vary made one, and words that are nearly a label.
 */

const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;

/** Arabic-Indic and Persian numerals as Western digits. */
const western = (text) =>
  String(text || "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

const digitsOf = (text) => western(text).replace(/\D/g, "");

/** An Arabic word without marks, with alef, ta marbuta and alef maqsura each written one way. */
const arabicKey = (text) =>
  String(text || "")
    .normalize("NFKC")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[آأإٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^ء-ي]/g, "");

/** How many letters must change to turn one word into the other. */
function distance(a, b) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const keep = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = keep;
    }
  }
  return prev[b.length];
}

/** True when an Arabic word read off a scan is the label meant, give or take a letter or two. */
function isArabic(word, label) {
  const a = arabicKey(word);
  const b = arabicKey(label);
  if (!a || !b) return false;
  if (a === b) return true;
  // A short word must match more closely than a long one.
  const allowed = b.length >= 7 ? 2 : b.length >= 4 ? 1 : 0;
  return Math.abs(a.length - b.length) <= allowed && distance(a, b) <= allowed;
}

const realDay = (y, m, d) => {
  if (y < 1930 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return "";
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

/**
 * A date printed on a document, as YYYY-MM-DD, or "".
 * Documents here print day/month/year or year-month-day; a scan can lose
 * the separators (20250610), so the digits alone are also understood.
 */
function parseDate(token) {
  const text = western(token).replace(/[oO]/g, "0").replace(/[lI|]/g, "1");
  const parts = text.match(/\d+/g) || [];
  const digits = parts.join("");
  if (parts.length === 3) {
    const [a, b, c] = parts;
    if (a.length === 4) return realDay(Number(a), Number(b), Number(c));
    if (c.length === 4) return realDay(Number(c), Number(b), Number(a));
  }
  if (digits.length !== 8) return "";
  const yearFirst = realDay(Number(digits.slice(0, 4)), Number(digits.slice(4, 6)), Number(digits.slice(6)));
  const dayFirst = realDay(Number(digits.slice(4)), Number(digits.slice(2, 4)), Number(digits.slice(0, 2)));
  if (yearFirst && dayFirst) {
    // Both orders give a real date: the first separator says which was printed.
    const lead = (text.match(/^\D*(\d+)\D/) || [])[1] || "";
    if (lead.length === 4) return yearFirst;
    if (lead.length && lead.length <= 2) return dayFirst;
    return "";
  }
  return yearFirst || dayFirst;
}

// How each Arabic consonant may be written in Latin letters. Long vowels and hamzas may be written or not.
const SOUNDS = {
  ب: "b|p", ت: "t", ث: "th|s|t", ج: "j|g|dj|ch", ح: "h", خ: "kh|k|h|ch", د: "d", ذ: "dh|z|th|d", ر: "r", ز: "z", س: "s|c",
  ش: "sh|ch|s", ص: "s", ض: "d|dh|z", ط: "t", ظ: "z|dh|d", غ: "gh|g", ف: "f|ph|v", ق: "q|k|g|c", ك: "k|c|ck|ch|q", ل: "l",
  م: "m", ن: "n", ه: "h", پ: "p", چ: "ch", ڤ: "v", گ: "g",
};
const OPTIONAL = { و: "w|v", ؤ: "w", ي: "y|j", ئ: "y", ى: "y", ع: "'" };

/**
 * True when a name in Arabic letters and a name in Latin letters can be the
 * same name: the consonants of one, in order, are the consonants of the
 * other. A card prints the holder's name both ways, so a reading of the
 * Arabic that does not fit the English was read wrong.
 */
function transliterates(arabic, latin) {
  const letters = [...String(arabic || "").normalize("NFKC").replace(/[\u064B-\u065F\u0670\u0640\s]/g, "")];
  const target = String(latin || "").toLowerCase().replace(/[^a-z']/g, "");
  if (letters.length < 2 || target.length < 2) return false;
  const vowels = "[aeiou]*";
  let pattern = `^${vowels}`;
  letters.forEach((letter, i) => {
    if (letter === letters[i - 1] && SOUNDS[letter]) return;
    if (SOUNDS[letter]) {
      // A written h at the end of a name is often not written in Latin (Abdalla).
      const last = i === letters.length - 1 && letter === "ه";
      pattern += `(?:${SOUNDS[letter]})${last ? "*" : "+"}${vowels}`;
    } else if (OPTIONAL[letter]) pattern += `(?:${OPTIONAL[letter]})?${vowels}`;
    else if (/[اأإآءة]/.test(letter)) pattern += `${letter === "ة" ? "(?:h|t)?" : ""}${vowels}`;
    else pattern += "#";
  });
  return new RegExp(`${pattern}$`).test(target);
}

const longDay = (day) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

module.exports = { ARABIC, LATIN, western, digitsOf, arabicKey, distance, isArabic, parseDate, longDay, transliterates };
