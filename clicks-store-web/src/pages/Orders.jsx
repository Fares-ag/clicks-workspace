// "My orders": sign in with the phone number, then every order from this
// number, newest first. Just after checkout it says thank you, too.
import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { t, tn, nameOf, isolate } from "../i18n.js";
import { money, date } from "../format.js";
import { api, errorText } from "../api.js";
import { useShop } from "../shop.jsx";
import { useSeo } from "../seo.js";
import { statusText } from "../catalog.js";
import PhoneSignIn from "../components/PhoneSignIn.jsx";
import { Check, Truck, Wrench, Bag } from "../components/Icons.jsx";

export function StatusChip({ status }) {
  const tone = status === "cancelled" ? "grey" : ["delivered", "fitted"].includes(status) ? "green" : "red";
  return <span className={`sp-chip sp-chip--${tone}`}>{statusText(status)}</span>;
}

export default function Orders() {
  const { session, signOut } = useShop();
  const [params] = useSearchParams();
  const placed = (params.get("placed") || "").split(",").filter(Boolean);
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);
  useSeo({ title: t("My orders"), noindex: true, path: "/orders" });

  useEffect(() => {
    if (!session) return undefined;
    let live = true;
    setError(null);
    api
      .orders()
      .then((r) => live && setOrders(r.orders))
      .catch((e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [session]);

  if (!session) {
    return (
      <div className="sp-wrap sp-section sp-narrow">
        <h1>{t("Track an order")}</h1>
        <div className="sp-box">
          <PhoneSignIn intro={t("Sign in with the phone number you ordered with. No password: we text you a code.")} />
        </div>
      </div>
    );
  }

  return (
    <div className="sp-wrap sp-section sp-narrow">
      {placed.length > 0 && (
        <div className="sp-thanks" role="status">
          <span className="sp-thanks__tick">
            <Check size={26} />
          </span>
          <div>
            <h1>{t("Thank you! Your order is placed.")}</h1>
            <p>
              {tn(placed.length, "Order {list}. The seller is getting it ready: follow it here.", "Orders {list}: one for each seller. Follow each one here.", {
                list: isolate(placed.join(", ")),
              })}
            </p>
          </div>
        </div>
      )}
      <div className="sp-h2">
        {placed.length ? <h2>{t("My orders")}</h2> : <h1>{t("My orders")}</h1>}
        <span className="sp-small sp-muted">
          <bdi dir="ltr">{session.phone}</bdi> ·{" "}
          <button type="button" className="sp-linkbtn" onClick={signOut}>
            {t("Sign out")}
          </button>
        </span>
      </div>
      {error && <div className="sp-alert">{errorText(error)}</div>}
      {!orders && !error && <div className="sp-card--ghost sp-ghost-box" aria-busy="true" />}
      {orders && !orders.length && (
        <div className="sp-empty">
          <Bag size={36} />
          <p>{t("No orders from this number yet.")}</p>
          <Link className="sp-btn sp-btn--red" to="/">
            {t("Start shopping")}
          </Link>
        </div>
      )}
      {orders?.length > 0 && (
        <ul className="sp-orders">
          {orders.map((o) => (
            <li key={o.number} className={placed.includes(o.number) ? "is-new" : ""}>
              <Link to={`/orders/${o.number}`} className="sp-orderrow">
                <span className="sp-orderrow__icon">{o.mode === "fitting" ? <Wrench size={22} /> : <Truck size={22} />}</span>
                <span className="sp-orderrow__main">
                  <span className="sp-orderrow__top">
                    <b dir="ltr">{o.number}</b>
                    <StatusChip status={o.status} />
                  </span>
                  <span className="sp-orderrow__items" dir="auto">
                    {o.items.map((i) => (i.qty > 1 ? `${i.qty} × ${i.name}` : i.name)).join(", ")}
                  </span>
                  <span className="sp-small sp-muted">
                    {[date(o.createdAt), nameOf(o.seller), o.mode === "fitting" ? t("Fitting") : t("Delivery")].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <b className="sp-orderrow__total">{money(o.totals.total)}</b>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
