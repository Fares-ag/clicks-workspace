// What the whole site shares: the shop's facts (/meta), the car in "My
// garage", the cart and the sign-in. The car and the cart are kept on this
// device (localStorage), so they are still there tomorrow.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, getSession, setSession } from "./api.js";
import { setMarket, year } from "./format.js";
import { track, gaItem } from "./gtm.js";

const ShopContext = createContext(null);
const GARAGE_KEY = "sanad_parts_garage";
const CART_KEY = "sanad_parts_cart";
const MAX_QTY = 10;

function load(key, fallback) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    return raw ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode: kept for this visit only */
  }
}

/** The fields a cart line keeps of a product: enough to draw the cart without asking the server. */
function lineOf(p, { qty, mode }) {
  return {
    productId: p.id,
    sellerId: p.seller?.id,
    seller: p.seller,
    name: p.name,
    nameAr: p.nameAr || "",
    brand: p.brand || "",
    category: p.category,
    price: p.price,
    wasPrice: p.wasPrice,
    photoCount: p.photoCount,
    photoVersion: p.photoVersion,
    fittingFee: p.fittingFee,
    fittingPerUnit: p.fittingPerUnit,
    fitmentMode: p.fitmentMode,
    tyreSize: p.tyreSize || "",
    warrantyMonths: p.warrantyMonths || 0,
    delivery: p.delivery !== false,
    // null: not checked against a car (no car in the garage, or not a car-list part).
    fitsCar: p.fitsCar ?? null,
    qty,
    mode: mode === "fitting" && p.fittingFee != null ? "fitting" : "delivery",
  };
}

export function ShopProvider({ children }) {
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [cars, setCars] = useState(null);
  const [garage, setGarageState] = useState(() => load(GARAGE_KEY, null));
  const [cart, setCart] = useState(() => load(CART_KEY, []));
  const [session, setSessionState] = useState(() => getSession());
  const [cartOpen, setCartOpen] = useState(false);
  const [notice, setNotice] = useState(null);

  const loadMeta = useCallback(() => {
    setMetaError(null);
    api
      .meta()
      .then((m) => {
        setMarket(m.market);
        setMeta(m);
      })
      .catch(setMetaError);
  }, []);

  useEffect(loadMeta, [loadMeta]);

  useEffect(() => {
    const out = () => setSessionState(null);
    window.addEventListener("sanad-parts-signed-out", out);
    return () => window.removeEventListener("sanad-parts-signed-out", out);
  }, []);

  useEffect(() => save(CART_KEY, cart), [cart]);

  const loadCars = useCallback(() => {
    if (cars) return Promise.resolve(cars);
    return api.cars().then((c) => {
      setCars(c.makes);
      return c.makes;
    });
  }, [cars]);

  const setGarage = useCallback((car) => {
    setGarageState(car);
    save(GARAGE_KEY, car);
  }, []);

  const addToCart = useCallback((product, { qty = 1, mode = "delivery" } = {}) => {
    setCart((now) => {
      const at = now.findIndex((l) => l.productId === product.id);
      if (at >= 0) {
        const next = [...now];
        next[at] = { ...lineOf(product, { qty: Math.min(MAX_QTY, now[at].qty + qty), mode }), mode: mode === "fitting" && product.fittingFee != null ? "fitting" : now[at].mode };
        return next;
      }
      return [...now, lineOf(product, { qty: Math.min(MAX_QTY, qty), mode })];
    });
    track("add_to_cart", { ecommerce: { currency: "QAR", value: product.price * qty, items: [gaItem(product, qty)] } });
    setNotice({ kind: "added", name: product.name, nameAr: product.nameAr, at: Date.now() });
  }, []);

  const updateLine = useCallback((productId, change) => {
    setCart((now) =>
      now
        .map((l) => (l.productId === productId ? { ...l, ...change, qty: Math.max(1, Math.min(MAX_QTY, change.qty ?? l.qty)) } : l))
        .filter(Boolean)
    );
  }, []);

  const removeLine = useCallback((productId) => setCart((now) => now.filter((l) => l.productId !== productId)), []);

  /** Puts fresh prices and availability from the server into the cart. */
  const refreshLines = useCallback((fresh) => {
    setCart((now) =>
      now.map((l) => {
        const f = fresh[l.productId];
        if (f === undefined) return l;
        if (f === null) return { ...l, gone: true };
        return { ...lineOf(f, { qty: l.qty, mode: l.mode }), gone: !f.inStock };
      })
    );
  }, []);

  const clearCart = useCallback((productIds) => {
    setCart((now) => (productIds ? now.filter((l) => !productIds.includes(l.productId)) : []));
  }, []);

  const signIn = useCallback((s) => {
    setSession(s);
    setSessionState(s);
  }, []);

  const signOut = useCallback(() => {
    setSession(null);
    setSessionState(null);
  }, []);

  const totals = useMemo(() => {
    const count = cart.reduce((n, l) => n + l.qty, 0);
    const parts = cart.reduce((n, l) => n + l.price * l.qty, 0);
    return { count, parts: Math.round(parts * 100) / 100 };
  }, [cart]);

  const value = {
    meta,
    metaError,
    reloadMeta: loadMeta,
    cars,
    loadCars,
    garage,
    setGarage,
    cart,
    totals,
    addToCart,
    updateLine,
    removeLine,
    refreshLines,
    clearCart,
    cartOpen,
    setCartOpen,
    notice,
    setNotice,
    session,
    signIn,
    signOut,
  };
  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  return useContext(ShopContext);
}

/** The garage car as the server's query wants it. */
export const carQuery = (garage) => (garage?.makeId && garage?.modelId ? { makeId: garage.makeId, modelId: garage.modelId, year: garage.year || undefined } : {});

/** "Land Cruiser 2018" */
export const carShort = (garage) => (garage ? [garage.modelName, year(garage.year)].filter(Boolean).join(" ") : "");
/** "Toyota Land Cruiser 2018" */
export const carLong = (garage) => (garage ? [garage.makeName, garage.modelName, year(garage.year)].filter(Boolean).join(" ") : "");
