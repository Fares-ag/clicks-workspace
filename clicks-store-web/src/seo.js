// Each page's title, description and share picture, and its address in the
// other language, so search engines and chat apps show the right thing.
import { useEffect } from "react";
import { isArabic, t } from "./i18n.js";

const SITE = (import.meta.env.VITE_STORE_SITE || "https://sanadparts.qa").replace(/\/$/, "");

function setMeta(attr, key, value) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", value);
}

function setLink(rel, href, hreflang) {
  const sel = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector(sel);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    if (hreflang) el.setAttribute("hreflang", hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

/**
 * useSeo({ title, description, path, image, jsonLd, noindex })
 * title without the shop's name; it is added here.
 */
export function useSeo({ title, description, path = window.location.pathname, image, jsonLd, noindex = false }) {
  const key = JSON.stringify({ title, description, path, image, jsonLd, noindex });
  useEffect(() => {
    const brand = t("Sanad Parts");
    const full = title ? `${title} | ${brand}` : t("Sanad Parts: car batteries, tyres and oil, delivered and fitted in Qatar");
    document.title = full;
    const desc = description || t("Pick your car and see only the parts that fit. Batteries, tyres, engine oil and spare parts from trusted sellers, delivered to you or fitted at your door by Sanad RSA technicians.");
    setMeta("name", "description", desc);
    const en = `${SITE}${path}`;
    const ar = `${SITE}${path}?lang=ar`;
    setLink("canonical", isArabic ? ar : en);
    setLink("alternate", en, "en");
    setLink("alternate", ar, "ar");
    setLink("alternate", en, "x-default");
    setMeta("property", "og:title", full);
    setMeta("property", "og:description", desc);
    setMeta("property", "og:url", isArabic ? ar : en);
    setMeta("property", "og:image", image || `${SITE}/og.jpg`);
    setMeta("property", "og:locale", isArabic ? "ar_QA" : "en_GB");
    setMeta("name", "robots", noindex ? "noindex, nofollow" : "index, follow");
    let ld = document.getElementById("page-ld");
    if (jsonLd) {
      if (!ld) {
        ld = document.createElement("script");
        ld.type = "application/ld+json";
        ld.id = "page-ld";
        document.head.appendChild(ld);
      }
      ld.textContent = JSON.stringify(jsonLd);
    } else if (ld) {
      ld.remove();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

export const siteUrl = (path) => `${SITE}${path}`;
