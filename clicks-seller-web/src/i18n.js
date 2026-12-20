// English and Arabic. The site is written in English: t("Mark ready") gives the
// Arabic from locales/ar.js when the seller picked Arabic, and the English when
// there is no Arabic for it yet. {name} in a text is filled from the second
// argument: t("{n} orders to do", { n: 3 }).
//
// The language is read once when the page opens; switching reloads the page,
// so nothing has to re-render on a change.
import { AR } from "./locales/ar.js";

const KEY = "sanad-seller-lang";

function readLang() {
  try {
    const asked = new URLSearchParams(window.location.search).get("lang");
    if (asked === "ar" || asked === "en") {
      localStorage.setItem(KEY, asked);
      return asked;
    }
    const saved = localStorage.getItem(KEY);
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    /* private mode: English */
  }
  return (navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en";
}

export const lang = readLang();
export const isArabic = lang === "ar";
/** For Intl: in Arabic, dates and numbers come out in Arabic digits. */
export const locale = isArabic ? "ar-QA" : "en-GB";

export function setLang(next) {
  try {
    localStorage.setItem(KEY, next === "ar" ? "ar" : "en");
  } catch {
    /* ignore */
  }
  window.location.reload();
}

// A plain number put into a text comes out in the page's digits (Arabic digits in Arabic).
const digits = new Intl.NumberFormat(locale, { useGrouping: false });
const shown = (v) => (typeof v === "number" && Number.isFinite(v) ? digits.format(v) : String(v));

const fill = (text, vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : shown(vars[k]))) : text;

/** The text in the seller's language. */
export function t(text, vars) {
  if (text == null) return "";
  const out = isArabic ? AR[text] ?? text : text;
  return fill(out, vars);
}

/** Words someone typed, set apart so their own direction does not scramble the sentence around them. */
export const isolate = (text) => `\u2068${text ?? ""}\u2069`;

/** The text for a count: the first wording for exactly one, the second for any other number ({n}). */
export function tn(n, one, many, vars) {
  return t(n === 1 ? one : many, { ...vars, n });
}

/** Puts the page into the language: direction and the <html lang>. */
export function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = isArabic ? "rtl" : "ltr";
  document.title = t("Sanad Parts Seller Centre");
}

export const otherLangLabel = isArabic ? "English" : "العربية";
export const otherLang = isArabic ? "en" : "ar";
