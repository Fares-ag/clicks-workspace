// One order as its customer follows it: the steps with their times, the
// parts and money, where and when, and a free cancel until the part is ready.
import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { t, nameOf } from "../i18n.js";
import { money, when, calendarDay, clock, number, year } from "../format.js";
import { api, errorText } from "../api.js";
import { useShop } from "../shop.jsx";
import { useSeo } from "../seo.js";
import { STEP_LABEL } from "../catalog.js";
import PhoneSignIn from "../components/PhoneSignIn.jsx";
import Modal from "../components/Modal.jsx";
import { Check, Phone, Pin, Clock, Car, Cash } from "../components/Icons.jsx";
import { StatusChip } from "./Orders.jsx";

function Steps({ order }) {
  const labels = STEP_LABEL[order.mode];
  const lastDone = order.steps.reduce((n, s, i) => (s.at ? i : n), -1);
  return (
    <ol className={`sp-track${order.status === "cancelled" ? " is-cancelled" : ""}`}>
      {order.steps.map((s, i) => (
        <li key={s.status} className={i <= lastDone ? "is-done" : i === lastDone + 1 && order.status !== "cancelled" ? "is-next" : ""}>
          <span className="sp-track__dot">{i <= lastDone ? <Check size={14} /> : null}</span>
          <span className="sp-track__words">
            <b>{t(labels[s.status])}</b>
            <span>{s.at ? when(s.at) : "\u00a0"}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function OrderPage() {
  const { number: orderNumber } = useParams();
  const { session, meta } = useShop();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useSeo({ title: t("Order {n}", { n: orderNumber }), noindex: true, path: `/orders/${orderNumber}` });

  useEffect(() => {
    if (!session) return undefined;
    let live = true;
    const read = () =>
      api
        .order(orderNumber)
        .then((r) => live && setOrder(r.order))
        .catch((e) => live && setError(e));
    read();
    // Follows the order while the page is open.
    const timer = setInterval(read, 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [orderNumber, session]);

  if (!session) {
    return (
      <div className="sp-wrap sp-section sp-narrow">
        <h1>{t("Order {n}", { n: orderNumber })}</h1>
        <div className="sp-box">
          <PhoneSignIn intro={t("Sign in with the phone number you ordered with to see this order.")} />
        </div>
      </div>
    );
  }

  if (error)
    return (
      <div className="sp-wrap sp-section sp-narrow">
        <div className="sp-alert">{errorText(error)}</div>
        <Link to="/orders">{t("All my orders")}</Link>
      </div>
    );
  if (!order)
    return (
      <div className="sp-wrap sp-section sp-narrow">
        <div className="sp-card--ghost sp-ghost-box" aria-busy="true" />
      </div>
    );

  async function cancel() {
    setBusy(true);
    try {
      const r = await api.cancel(order.number);
      setOrder(r.order);
      setAsking(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const a = order.address;
  const plate = [a.zone && t("Zone {n}", { n: a.zone }), a.street && t("Street {n}", { n: a.street }), a.building && t("Building {n}", { n: a.building })].filter(Boolean).join(", ");
  const storePhone = meta?.store?.phone;

  return (
    <div className="sp-wrap sp-section sp-narrow">
      <nav className="sp-crumbs" aria-label={t("You are here")}>
        <Link to="/orders">{t("My orders")}</Link>
        <span aria-hidden="true">›</span>
        <span dir="ltr">{order.number}</span>
      </nav>
      <div className="sp-orderhead">
        <h1>
          {t("Order")} <span dir="ltr">{order.number}</span>
        </h1>
        <StatusChip status={order.status} />
      </div>
      <p className="sp-muted sp-mt0">
        {t("Placed {when}", { when: when(order.createdAt) })} · {order.mode === "fitting" ? t("Delivered and fitted by Sanad RSA") : t("Delivered by the seller")}
      </p>

      {order.status === "cancelled" ? (
        <div className="sp-alert sp-alert--soft">
          {t("Cancelled {when}.", { when: when(order.cancellation?.at) })}
          {order.cancellation?.fee > 0 ? ` ${t("A cancellation fee of {fee} applies, as the part had already been collected.", { fee: money(order.cancellation.fee) })}` : ""}
        </div>
      ) : (
        <section className="sp-box">
          <Steps order={order} />
        </section>
      )}

      <section className="sp-box">
        <h2 className="sp-box__title">{t("Parts")}</h2>
        <ul className="sp-orderitems">
          {order.items.map((i) => (
            <li key={i.productId}>
              <span dir="auto">{i.name}</span>
              <span className="sp-muted">× {number(i.qty)}</span>
              <b>{money(i.unitPrice * i.qty)}</b>
            </li>
          ))}
        </ul>
        <dl className="sp-totals">
          <div>
            <dt>{t("Parts")}</dt>
            <dd>{money(order.totals.parts)}</dd>
          </div>
          {order.totals.fitting > 0 && (
            <div>
              <dt>{t("Fitting")}</dt>
              <dd>{money(order.totals.fitting)}</dd>
            </div>
          )}
          <div>
            <dt>{t("Delivery")}</dt>
            <dd>{money(order.totals.delivery)}</dd>
          </div>
          <div className="sp-totals__total">
            <dt>{t("Total")}</dt>
            <dd>{money(order.totals.total)}</dd>
          </div>
        </dl>
        <p className="sp-small sp-muted">
          <Cash size={16} />{" "}
          {order.payment.status === "paid"
            ? t("Paid. Thank you.")
            : order.mode === "fitting"
              ? t("Pay the Sanad RSA technician when it is fitted: cash or card tap.")
              : t("Pay the seller's courier when it arrives.")}
        </p>
      </section>

      <section className="sp-box sp-facts">
        <div>
          <Pin size={20} />
          <span dir="auto">{[plate, a.text].filter(Boolean).join(" · ") || t("No address given")}</span>
        </div>
        {order.slot && (
          <div>
            <Clock size={20} />
            <span>
              {t("Fitting {day}, {from} to {to}", { day: calendarDay(order.slot.date), from: clock(order.slot.from), to: clock(order.slot.to) })}
            </span>
          </div>
        )}
        {order.car && (
          <div>
            <Car size={20} />
            <span dir="auto">{[order.car.make, order.car.model, year(order.car.year)].filter(Boolean).join(" ")}</span>
          </div>
        )}
        {order.seller && (
          <div>
            <span className="sp-facts__label">{t("Seller")}</span>
            <span>
              <b dir="auto">{nameOf(order.seller)}</b>
              {order.seller.phone && (
                <>
                  {" · "}
                  <a href={`tel:${order.seller.phone}`} dir="ltr">
                    {order.seller.phone}
                  </a>
                </>
              )}
            </span>
          </div>
        )}
      </section>

      {order.canCancel && (
        <div className="sp-cancelrow">
          <button type="button" className="sp-btn sp-btn--outline" onClick={() => setAsking(true)}>
            {t("Cancel this order")}
          </button>
          <span className="sp-small sp-muted">{t("Free until the seller has the part ready.")}</span>
        </div>
      )}
      {storePhone && (
        <p className="sp-small sp-muted">
          <Phone size={16} /> {t("Questions about this order? Call us on")}{" "}
          <a href={`tel:${storePhone}`} dir="ltr">
            {storePhone}
          </a>
        </p>
      )}

      <Modal open={asking} onClose={() => setAsking(false)} title={t("Cancel order {n}?", { n: order.number })}>
        <p>{t("The seller has not made the part ready yet, so there is nothing to pay.")}</p>
        <div className="sp-modal__btns">
          <button type="button" className="sp-btn sp-btn--outline" onClick={() => setAsking(false)}>
            {t("Keep the order")}
          </button>
          <button type="button" className="sp-btn sp-btn--red" onClick={cancel} disabled={busy}>
            {busy ? t("Cancelling…") : t("Cancel the order")}
          </button>
        </div>
      </Modal>
    </div>
  );
}
