// Google Tag Manager, only when the site is built with VITE_GTM_ID. The shop
// tells it what happened in the shape Google Analytics 4 reads for shops
// (view_item, add_to_cart, begin_checkout, purchase); no phone number, name
// or address is ever sent.
const GTM_ID = import.meta.env.VITE_GTM_ID || "";

export function startTagManager() {
  if (!GTM_ID || !/^GTM-[A-Z0-9]+$/.test(GTM_ID)) return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(s);
}

export function track(event, payload = {}) {
  if (!GTM_ID) return;
  window.dataLayer = window.dataLayer || [];
  if (payload.ecommerce) window.dataLayer.push({ ecommerce: null });
  window.dataLayer.push({ event, ...payload });
}

/** A product as GA4 names its fields. */
export const gaItem = (p, qty = 1) => ({
  item_id: p.id || p.productId,
  item_name: p.name,
  item_brand: p.brand || undefined,
  item_category: p.category,
  price: p.price,
  quantity: qty,
});
