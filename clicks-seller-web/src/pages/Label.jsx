import React, { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { get } from "../api.js";
import { useAuth } from "../auth.jsx";
import { t } from "../i18n.js";
import { calendarDay, money, number, when } from "../format.js";
import { ErrorBox, Loading } from "../components/ui.jsx";
import { Brand } from "../components/Layout.jsx";
import { Icon } from "../components/visuals.jsx";
import { carLine } from "../components/orderBits.jsx";

/**
 * The label that goes on the bag: the order number large, the parts, the car,
 * and who takes it. It never carries the pickup code: the technician must
 * show that code from their own phone.
 */
export default function Label() {
  const { id } = useParams();
  const auth = useAuth();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!auth.me) return;
    get(`/orders/${id}`)
      .then((res) => setOrder(res.order))
      .catch(setError);
  }, [id, auth.me]);

  useEffect(() => {
    if (!order) return undefined;
    const timer = window.setTimeout(() => window.print(), 400);
    return () => window.clearTimeout(timer);
  }, [order]);

  if (auth.loading) return <Loading />;
  if (!auth.me) return <Navigate to="/login" replace />;
  if (error) return <div className="sc-label-page"><ErrorBox error={error} /></div>;
  if (!order) return <Loading />;

  const delivery = order.mode === "delivery";
  return (
    <div className="sc-label-page">
      <div className="sc-label-tools">
        <button type="button" className="sc-btn sc-btn--primary" onClick={() => window.print()}>
          <Icon name="print" size={17} />
          <span>{t("Print")}</span>
        </button>
        <span className="sc-muted">{t("Fits a 10 × 15 cm label or half an A4 sheet.")}</span>
      </div>
      <article className="sc-label">
        <header className="sc-label-head">
          <Brand />
          <span className="sc-label-mode">{delivery ? t("Your courier delivers") : t("Sanad RSA technician collects")}</span>
        </header>
        <div className="sc-label-number" dir="ltr">
          {order.number}
        </div>
        <div className="sc-label-shop">
          {t("From")}: <strong>{auth.seller.name}</strong> · {when(order.createdAt)}
        </div>
        <table className="sc-label-items">
          <thead>
            <tr>
              <th>{t("Part")}</th>
              <th>{t("Part no.")}</th>
              <th>{t("Qty")}</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => (
              <tr key={`${i.product_id}-${i.partNumber}`}>
                <td dir="auto">{i.name}</td>
                <td dir="ltr">{i.partNumber || "—"}</td>
                <td>{number(i.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {carLine(order.car) ? (
          <div className="sc-label-row">
            <span>{t("Car")}</span>
            <strong>{carLine(order.car)}</strong>
          </div>
        ) : null}
        {delivery ? (
          <>
            <div className="sc-label-row">
              <span>{t("Deliver to")}</span>
              <strong>
                {order.customer.name} · <span dir="ltr">{order.customer.phone}</span>
              </strong>
            </div>
            <div className="sc-label-row">
              <span>{t("Address")}</span>
              <strong>
                {[order.address?.text, order.address?.zone && t("Zone {n}", { n: order.address.zone }), order.address?.street && t("Street {n}", { n: order.address.street }), order.address?.building && t("Building {n}", { n: order.address.building })]
                  .filter(Boolean)
                  .join(" · ")}
              </strong>
            </div>
            {order.slot?.date ? (
              <div className="sc-label-row">
                <span>{t("When")}</span>
                <strong>
                  {calendarDay(order.slot.date)} {order.slot.from}–{order.slot.to}
                </strong>
              </div>
            ) : null}
            <div className="sc-label-cash">
              {t("Collect from the customer")}: <strong>{money(order.money.courierCollects)}</strong>
            </div>
          </>
        ) : (
          <div className="sc-label-cash">{t("Hand over only to the Sanad RSA technician who shows this order's pickup code.")}</div>
        )}
      </article>
    </div>
  );
}
