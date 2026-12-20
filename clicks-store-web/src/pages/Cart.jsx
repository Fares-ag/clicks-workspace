// The cart and the checkout on one page: the parts grouped by seller, "fit
// it for me", the address and the fitting time, the phone number (signed in
// by a texted code), how to pay, and the order summary.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { t, tn, nameOf, isolate } from "../i18n.js";
import { money, number, calendarDay, clock, marketToday, latinDigits } from "../format.js";
import { api, errorText } from "../api.js";
import { useShop, carLong, carQuery } from "../shop.jsx";
import { useSeo } from "../seo.js";
import { warrantyText } from "../catalog.js";
import { track, gaItem } from "../gtm.js";
import ProductImage from "../components/ProductImage.jsx";
import { productPath } from "../components/ProductCard.jsx";
import PhoneSignIn from "../components/PhoneSignIn.jsx";
import { Bag, Cash, Check, Clock, Pin, Wrench, Warn, Truck, Car } from "../components/Icons.jsx";

const ADDRESS_KEY = "sanad_parts_address";
const MAX_ORDERS = 5;

function loadAddress() {
  try {
    return JSON.parse(localStorage.getItem(ADDRESS_KEY) || "null") || {};
  } catch {
    return {};
  }
}

/** The orders a cart becomes: one per seller and way of getting it. */
function groupsOf(cart) {
  const map = new Map();
  for (const l of cart) {
    if (l.gone) continue;
    const key = `${l.sellerId}:${l.mode}`;
    if (!map.has(key)) map.set(key, { key, sellerId: l.sellerId, seller: l.seller, mode: l.mode, lines: [] });
    map.get(key).lines.push(l);
  }
  return [...map.values()];
}

const fittingOf = (l) => (l.mode === "fitting" && l.fittingFee != null ? (l.fittingPerUnit ? l.fittingFee * l.qty : l.fittingFee) : 0);

function Line({ line: l, garage, onChange, onRemove }) {
  const fittable = l.fittingFee != null && !l.gone;
  const name = nameOf(l);
  return (
    <div className={`sp-line${l.gone ? " is-gone" : ""}`}>
      <Link className="sp-line__img" to={productPath({ id: l.productId, name: l.name })}>
        <ProductImage product={{ ...l, id: l.productId }} alt="" />
      </Link>
      <div className="sp-line__body">
        <div className="sp-line__top">
          <Link to={productPath({ id: l.productId, name: l.name })} className="sp-line__name" dir="auto">
            {name}
          </Link>
          <b className="sp-line__price">{money(l.price * l.qty)}</b>
        </div>
        {l.gone ? (
          <div className="sp-red sp-small">{t("No longer available. Remove it to continue.")}</div>
        ) : (
          <div className="sp-small sp-muted">
            {[l.tyreSize, l.qty > 1 && t("{price} each", { price: money(l.price) }), warrantyText(l.warrantyMonths)].filter(Boolean).join(" · ")}
          </div>
        )}
        {!l.gone && l.fitmentMode === "cars" && garage && l.fitsCar === false && (
          <div className="sp-small sp-red">
            <Warn size={14} /> {t("Not listed for your")} <bdi>{carLong(garage)}</bdi>
          </div>
        )}
        <div className="sp-line__tools">
          <div className="sp-qty sp-qty--small" role="group" aria-label={t("Quantity")}>
            <button type="button" onClick={() => onChange({ qty: l.qty - 1 })} disabled={l.qty <= 1} aria-label={t("One less")}>
              −
            </button>
            <span aria-live="polite">{number(l.qty)}</span>
            <button type="button" onClick={() => onChange({ qty: l.qty + 1 })} aria-label={t("One more")}>
              +
            </button>
          </div>
          <button type="button" className="sp-linkbtn" onClick={onRemove}>
            {t("Remove")}
          </button>
        </div>
        {fittable && (
          <label className={`sp-fitme${l.mode === "fitting" ? " is-on" : ""}`}>
            <input type="checkbox" checked={l.mode === "fitting"} disabled={l.fitsCar === false} onChange={(e) => onChange({ mode: e.target.checked ? "fitting" : "delivery" })} />
            <span className="sp-fitme__words">
              <b>{l.category === "oil" ? t("Change the oil for me") : t("Fit it for me")}</b>
              <span>
                {l.category === "battery"
                  ? t("A Sanad RSA technician collects the battery from the seller, fits it at your address, tests the charging and takes the old one away.")
                  : l.category === "oil"
                    ? t("A Sanad RSA technician brings the oil and changes it at your address.")
                    : t("A Sanad RSA technician collects it from the seller, checks it fits your car, and fits it at your address.")}
              </span>
            </span>
            <span className="sp-fitme__fee">+ {money(l.fittingPerUnit ? l.fittingFee * l.qty : l.fittingFee)}</span>
          </label>
        )}
      </div>
    </div>
  );
}

export default function Cart() {
  const { cart, garage, meta, updateLine, removeLine, refreshLines, clearCart, session, signOut } = useShop();
  const navigate = useNavigate();
  const [address, setAddress] = useState(loadAddress);
  const [name, setName] = useState(() => loadAddress().name || "");
  const [slot, setSlot] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [locating, setLocating] = useState(false);
  const [round, setRound] = useState(0);
  const phoneRef = useRef(null);
  const whereRef = useRef(null);
  useSeo({ title: t("Your cart"), noindex: true, path: "/cart" });

  // Fresh prices, stock and "fits your car" for what is in the cart.
  const ids = cart.map((l) => l.productId).join(",");
  const carKey = JSON.stringify(carQuery(garage));
  useEffect(() => {
    if (!cart.length) return;
    let live = true;
    Promise.all(
      cart.map((l) =>
        api
          .product(l.productId, carQuery(garage))
          .then((r) => [l.productId, r.product])
          .catch((e) => [l.productId, e.status === 404 ? null : undefined])
      )
    ).then((pairs) => {
      if (live) refreshLines(Object.fromEntries(pairs));
    });
    track("begin_checkout", { ecommerce: { currency: meta?.market?.currency || "QAR", items: cart.map((l) => gaItem({ ...l, id: l.productId }, l.qty)) } });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, carKey, round]);

  // A part that does not fit the car is not fitted.
  useEffect(() => {
    for (const l of cart) if (l.mode === "fitting" && l.fitsCar === false) updateLine(l.productId, { mode: "delivery" });
  }, [cart, updateLine]);

  const groups = useMemo(() => groupsOf(cart), [cart]);
  const bySeller = useMemo(() => {
    const map = new Map();
    for (const l of cart) {
      if (!map.has(l.sellerId)) map.set(l.sellerId, { seller: l.seller, lines: [] });
      map.get(l.sellerId).lines.push(l);
    }
    return [...map.values()];
  }, [cart]);

  const fitting = groups.some((g) => g.mode === "fitting");
  const deliveryFee = meta?.deliveryFee ?? 0;
  const partsTotal = cart.filter((l) => !l.gone).reduce((n, l) => n + l.price * l.qty, 0);
  const fittingTotal = cart.reduce((n, l) => n + (l.gone ? 0 : fittingOf(l)), 0);
  const deliveryTotal = deliveryFee * groups.length;
  const total = Math.round((partsTotal + fittingTotal + deliveryTotal) * 100) / 100;
  const isQatar = (meta?.market?.code || "QA") === "QA";
  const slots = meta?.slots || [];
  const today = marketToday();

  useEffect(() => {
    if (slot && !slots.some((d) => d.date === slot.date && d.windows.some((w) => w.from === slot.from))) setSlot(null);
  }, [slots, slot]);

  function setAddr(change) {
    setAddress((a) => ({ ...a, ...change }));
  }

  function useMyLocation() {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setAddr({ lat: Math.round(pos.coords.latitude * 1e6) / 1e6, lng: Math.round(pos.coords.longitude * 1e6) / 1e6 });
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  const problems = [];
  if (cart.some((l) => l.gone)) problems.push(t("Remove the parts that are no longer available."));
  if (groups.length > MAX_ORDERS) problems.push(t("Up to {n} sellers in one checkout. Place the rest in a second order.", { n: MAX_ORDERS }));
  if (fitting && !(garage && garage.year)) problems.push(t("For fitting, add your car to the garage."));
  if (fitting && !slot) problems.push(t("Pick a fitting time."));
  if (!name.trim()) problems.push(t("Type your name."));
  const hasAddress = (address.text || "").trim() || (isQatar && address.zone && address.street && address.building);
  if (!hasAddress) problems.push(isQatar ? t("Type the zone, street and building numbers, or your address.") : t("Type your address."));

  async function place() {
    setError(null);
    if (!session) {
      phoneRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      setError({ message: "Confirm your phone number first: we text you a code." });
      return;
    }
    if (problems.length) {
      whereRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      setError({ message: problems[0] });
      return;
    }
    setBusy(true);
    try {
      const body = {
        name: name.trim(),
        car: garage ? { makeId: garage.makeId, modelId: garage.modelId, year: garage.year } : null,
        address: {
          text: (address.text || "").trim(),
          zone: latinDigits(address.zone || "").trim(),
          street: latinDigits(address.street || "").trim(),
          building: latinDigits(address.building || "").trim(),
          lat: address.lat ?? null,
          lng: address.lng ?? null,
        },
        slot: fitting ? slot : null,
        note: note.trim(),
        groups: groups.map((g) => ({ sellerId: g.sellerId, mode: g.mode, items: g.lines.map((l) => ({ productId: l.productId, qty: l.qty })) })),
      };
      const res = await api.placeOrders(body);
      try {
        localStorage.setItem(ADDRESS_KEY, JSON.stringify({ ...body.address, name: body.name }));
      } catch {
        /* ignore */
      }
      track("purchase", {
        ecommerce: {
          transaction_id: res.orders.map((o) => o.number).join(","),
          currency: meta?.market?.currency || "QAR",
          value: res.orders.reduce((n, o) => n + o.totals.total, 0),
          items: cart.map((l) => gaItem({ ...l, id: l.productId }, l.qty)),
        },
      });
      clearCart(cart.map((l) => l.productId));
      navigate(`/orders?placed=${res.orders.map((o) => o.number).join(",")}`);
    } catch (err) {
      setError(err);
      if (err.code === "OUT_OF_STOCK" || err.code === "PRODUCT_UNAVAILABLE") {
        // Prices and stock changed: read them again.
        setRound((r) => r + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!cart.length) {
    return (
      <div className="sp-wrap sp-section">
        <div className="sp-empty">
          <Bag size={40} />
          <h1>{t("Your cart is empty")}</h1>
          <p className="sp-muted">{garage ? t("See the parts that fit your {car}.", { car: isolate(carLong(garage)) }) : t("Pick your car and see only the parts that fit.")}</p>
          <Link className="sp-btn sp-btn--red sp-btn--big" to={garage ? "/all" : "/"}>
            {t("Start shopping")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="sp-wrap sp-checkout">
      <div className="sp-checkout__main">
        <h1>
          {t("Your cart")} <span className="sp-muted sp-h1small">{tn(cart.reduce((n, l) => n + l.qty, 0), "1 item", "{n} items")}</span>
        </h1>

        {bySeller.map((s) => (
          <section className="sp-box" key={s.seller?.id || s.lines[0].sellerId}>
            <div className="sp-box__head">
              <span>
                {t("Sold by")} <b dir="auto">{nameOf(s.seller)}</b>
              </span>
            </div>
            {s.lines.map((l) => (
              <Line key={l.productId} line={l} garage={garage} onChange={(c) => updateLine(l.productId, c)} onRemove={() => removeLine(l.productId)} />
            ))}
          </section>
        ))}

        {fitting && !garage?.year && (
          <div className="sp-alert sp-alert--soft">
            <Car size={20} />
            <span>{t("For fitting, add your car so the technician brings the right part.")}</span>
            <button type="button" className="sp-btn sp-btn--dark sp-btn--small" onClick={() => window.dispatchEvent(new Event("sanad-parts-pick-car"))}>
              {t("Add my car")}
            </button>
          </div>
        )}

        <section className="sp-box" ref={phoneRef}>
          <h2 className="sp-box__title">{t("Your phone number")}</h2>
          {session ? (
            <div className="sp-signedin">
              <Check size={18} />
              <span>
                {t("Signed in as")} <bdi dir="ltr">{session.phone}</bdi>
              </span>
              <button type="button" className="sp-linkbtn" onClick={signOut}>
                {t("Use another number")}
              </button>
            </div>
          ) : (
            <PhoneSignIn
              intro={t("The technician and the courier call this number. We text you a code to confirm it.")}
              onSignedIn={(res) => {
                // What they typed last time fills an empty form.
                if (!res.last) return;
                if (!name.trim()) setName(res.last.name || "");
                setAddress((a) => (a.text || a.zone ? a : { ...a, ...res.last.address }));
              }}
            />
          )}
        </section>

        <section className="sp-box" ref={whereRef}>
          <h2 className="sp-box__title">{fitting ? t("Where and when") : t("Where to deliver")}</h2>
          <label className="sp-field">
            <span>{t("Your name")}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} />
          </label>
          {isQatar && (
            <>
              <div className="sp-row3">
                <label className="sp-field">
                  <span>{t("Zone")}</span>
                  <input value={address.zone || ""} onChange={(e) => setAddr({ zone: e.target.value })} inputMode="numeric" maxLength={3} dir="ltr" />
                </label>
                <label className="sp-field">
                  <span>{t("Street")}</span>
                  <input value={address.street || ""} onChange={(e) => setAddr({ street: e.target.value })} inputMode="numeric" maxLength={4} dir="ltr" />
                </label>
                <label className="sp-field">
                  <span>{t("Building")}</span>
                  <input value={address.building || ""} onChange={(e) => setAddr({ building: e.target.value })} inputMode="numeric" maxLength={4} dir="ltr" />
                </label>
              </div>
              <p className="sp-small sp-muted sp-mt0">{t("The numbers on the blue plate on your building.")}</p>
            </>
          )}
          <label className="sp-field">
            <span>{isQatar ? t("Area, landmark, flat (optional)") : t("Address")}</span>
            <input value={address.text || ""} onChange={(e) => setAddr({ text: e.target.value })} autoComplete="street-address" maxLength={400} placeholder={isQatar ? t("Al Sadd, near the mosque, flat 4") : ""} />
          </label>
          <div className="sp-locate">
            <button type="button" className="sp-btn sp-btn--outline sp-btn--small" onClick={useMyLocation} disabled={locating}>
              <Pin size={18} />
              {locating ? t("Finding you…") : address.lat ? t("Location added") : t("Use my location")}
            </button>
            {address.lat ? <span className="sp-small sp-green">{t("The technician will find you on the map.")}</span> : null}
          </div>

          {fitting && (
            <div className="sp-slots">
              <h3>
                <Clock size={18} /> {t("Fitting time")}
              </h3>
              {slots.length ? (
                slots.map((d) => (
                  <div className="sp-slots__day" key={d.date}>
                    <span className="sp-slots__date">{d.date === today ? t("Today") : calendarDay(d.date)}</span>
                    <div className="sp-slots__times">
                      {d.windows.map((w) => {
                        const on = slot && slot.date === d.date && slot.from === w.from;
                        return (
                          <button key={w.from} type="button" className={`sp-slot${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => setSlot({ date: d.date, from: w.from, to: w.to })}>
                            {t("{from} to {to}", { from: clock(w.from), to: clock(w.to) })}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              ) : (
                <p className="sp-muted">{t("No fitting times are open right now. Choose delivery, or try again later.")}</p>
              )}
            </div>
          )}

          <label className="sp-field">
            <span>{t("Note for the seller and the technician (optional)")}</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} dir="auto" />
          </label>
        </section>

        <section className="sp-box">
          <h2 className="sp-box__title">{t("How you pay")}</h2>
          {groups.some((g) => g.mode === "delivery") && (
            <div className="sp-pay">
              <Truck size={24} />
              <span>
                <b>{t("Pay on delivery")}</b>
                <span>{t("To the seller's courier when your part arrives.")}</span>
              </span>
            </div>
          )}
          {fitting && (
            <div className="sp-pay">
              <Wrench size={24} />
              <span>
                <b>{t("Pay when it is fitted")}</b>
                <span>{t("Cash or card tap to the Sanad RSA technician, after the fitting.")}</span>
              </span>
            </div>
          )}
          <p className="sp-small sp-muted">
            <Cash size={16} /> {t("Online card payment is coming soon.")}
          </p>
        </section>
      </div>

      <aside className="sp-summary">
        <div className="sp-summary__box">
          <h2>{t("Order summary")}</h2>
          <dl>
            <div>
              <dt>{tn(cart.reduce((n, l) => n + l.qty, 0), "Parts (1)", "Parts ({n})")}</dt>
              <dd>{money(partsTotal)}</dd>
            </div>
            {fittingTotal > 0 && (
              <div>
                <dt>{t("Fitting")}</dt>
                <dd>{money(fittingTotal)}</dd>
              </div>
            )}
            <div>
              <dt>{groups.length > 1 ? t("Delivery ({n} orders)", { n: groups.length }) : t("Delivery")}</dt>
              <dd>{money(deliveryTotal)}</dd>
            </div>
            <div className="sp-summary__total">
              <dt>{t("Total")}</dt>
              <dd>{money(total)}</dd>
            </div>
          </dl>
          {groups.length > 1 && <p className="sp-small sp-muted">{t("Each seller sends its own order, so this checkout makes {n} orders, each with its own delivery.", { n: groups.length })}</p>}
          {error && (
            <div className="sp-alert" role="alert">
              {errorText(error) || t(error.message)}
            </div>
          )}
          <button type="button" className="sp-btn sp-btn--red sp-btn--block sp-btn--big" onClick={place} disabled={busy}>
            {busy ? t("Placing your order…") : t("Place order · {total}", { total: money(total) })}
          </button>
          {!session && <p className="sp-small sp-muted">{t("You confirm your phone number with a texted code before the order is placed.")}</p>}
          <ul className="sp-promises">
            <li>{t("Each seller's warranty stays with your order. We handle the claim.")}</li>
            {fitting && <li>{t("Wrong part for your car? The technician checks it before fitting and we replace it.")}</li>}
            <li>{t("Cancel free of charge until the seller has your part ready.")}</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
