// Arabic for the portal. The pages are written in English; in Arabic the page turns
// right-to-left and every English text on screen that has an Arabic wording in
// locales/ar.js is shown in Arabic. Names, plates, case numbers and anything typed
// by people stay as they are. Mark an element data-no-translate to leave it alone.
import { WORDS, PATTERNS } from "./locales/ar.js";

const KEY = "sanad-insurance-lang";

function readLang() {
  try {
    // The driver's pages (/t/<token>, /h/<code>): the link's own ?lang comes first.
    if (/^\/[th]\//.test(window.location.pathname)) {
      const linked = new URLSearchParams(window.location.search).get("lang");
      if (linked === "ar" || linked === "en") return linked;
    }
    const saved = localStorage.getItem(KEY);
    if (saved === "ar" || saved === "en") return saved;
    const asked = new URLSearchParams(window.location.search).get("lang");
    if (asked === "ar" || asked === "en") return asked;
  } catch {
    /* private mode: English */
  }
  return "en";
}

export const lang = readLang();
export const isArabic = lang === "ar";
/** For Intl: Arabic dates and numbers in Arabic digits. */
export const locale = isArabic ? "ar-QA" : "en-GB";

export function setLang(next) {
  try {
    localStorage.setItem(KEY, next === "ar" ? "ar" : "en");
  } catch {
    /* ignore */
  }
  window.location.reload();
}

const lower = new Map(Object.entries(WORDS).map(([en, ar]) => [en.toLowerCase(), ar]));

/** The Arabic for one English text, or the text unchanged. */
export function arabicFor(text) {
  if (!text) return text;
  const lead = text.match(/^\s*/)[0];
  const tail = text.match(/\s*$/)[0];
  const core = text.trim();
  if (!core) return text;
  let out = WORDS[core] ?? lower.get(core.toLowerCase());
  if (out == null) {
    const west = core.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\u066C/g, ",");
    for (const [re, to] of PATTERNS) {
      if (re.test(west)) {
        out = west.replace(re, (...m) => (typeof to === "function" ? to(...m) : to.replace(/\$(\d)/g, (_, i) => arabicFor(m[i] ?? ""))));
        break;
      }
    }
  }
  return out == null ? text : lead + out + tail;
}

/** For code that builds text itself. */
export const t = (text) => (isArabic ? arabicFor(text) : text);

const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE", "NOSCRIPT"]);
const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const done = new WeakMap(); // node -> the Arabic we put there

function skipped(el) {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.isContentEditable || e.hasAttribute?.("data-no-translate")) return true;
  }
  return false;
}

// Plates and phones such as "55 2665" or "+974 5000 1000" would read backwards in
// right-to-left text: keep each one left-to-right with Unicode isolates.
const SPACED_NUMBER = /(?<![\u2066\d])\+?\d+(?: \d+)+(?![\d\u2069])/g;
const isolate = (t) => t.replace(SPACED_NUMBER, (m) => `\u2066${m}\u2069`);

function doText(node) {
  const now = node.nodeValue;
  if (done.get(node) === now) return;
  const letters = /[A-Za-z]/.test(now);
  if (!letters && !/\d \d/.test(now)) return;
  if (skipped(node.parentElement)) return;
  let ar = letters ? arabicFor(now) : now;
  // English left as it is (names, addresses, car models) keeps its own direction.
  if (letters && ar === now && !now.includes("\u2068") && now.trim()) ar = now.replace(/^(\s*)(.*?)(\s*)$/s, "$1\u2068$2\u2069$3");
  ar = isolate(ar);
  if (ar !== now) {
    done.set(node, ar);
    node.nodeValue = ar;
  }
}

function doAttrs(el) {
  // A text box's own words are left alone, not its placeholder or label.
  if (el.closest?.("[data-no-translate]") || skipped(el.parentElement)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v && /[A-Za-z]/.test(v)) {
      const ar = arabicFor(v);
      if (ar !== v) el.setAttribute(a, ar);
    }
  }
  if (el.tagName === "INPUT" && (el.type === "submit" || el.type === "button") && el.value) {
    const ar = arabicFor(el.value);
    if (ar !== el.value) el.value = ar;
  }
}

function walk(root) {
  if (root.nodeType === 3) return doText(root);
  if (root.nodeType !== 1) return;
  doAttrs(root);
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (n.nodeType === 3) doText(n);
    else doAttrs(n);
  }
}

function translateTitle() {
  const ar = arabicFor(document.title);
  if (ar !== document.title) document.title = ar;
}

export function startArabic() {
  if (!isArabic) return;
  document.documentElement.lang = "ar";
  document.documentElement.dir = "rtl";
  const run = () => {
    walk(document.body);
    translateTitle();
    new MutationObserver((changes) => {
      for (const c of changes) {
        if (c.type === "characterData") doText(c.target);
        else if (c.type === "attributes") doAttrs(c.target);
        else c.addedNodes.forEach(walk);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    const head = document.querySelector("title");
    if (head) new MutationObserver(translateTitle).observe(head, { childList: true });
  };
  if (document.body) run();
  else document.addEventListener("DOMContentLoaded", run);
}

/** The words used by the Arabic/English switch. */
export const switchLabel = isArabic ? "English" : "العربية";
