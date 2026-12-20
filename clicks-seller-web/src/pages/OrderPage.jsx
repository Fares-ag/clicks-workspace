import React, { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { get } from "../api.js";
import { isolate, t } from "../i18n.js";
import { calendarDay, clock, money, number, time, when } from "../format.js";
import { Card, ErrorBox, Loading, ModePill, Notice, Page, Phone, Pill, StatusPill } from "../components/ui.jsx";
import { CATEGORY_LABEL, Icon, ORDER_STATUS_LABEL, StepTracker, Thumb } from "../components/visuals.jsx";
import { ReadyClock, StepButtons, carLine, useTick } from "../components/orderBits.jsx";

const PAYOUT = {
  pending: { label: "Sanad pays you on payout day", tone: "amber" },
  held: { label: "Held while a claim is open", tone: "red" },
  paid: { label: "Paid to you", tone: "green" },
  none: { label: "Nothing to pay", tone: "muted" },
};

const SHARE_DUE = {
  due: { label: "You owe Sanad its share", tone: "amber" },
  paid: { label: "Sanad's share settled", tone: "green" },
  none: { label: "Nothing owed yet", tone: "muted" },
};

const WHO = { seller: "You", technician: "Technician", sanad: "Sanad" };

// Notes Sanad writes with something added on the end ("Claim opened: the battery is dead").
const NOTE_WITH_TEXT = [
  ["Moved to ", "Moved to {x}"],
  ["Claim opened: ", "Claim opened: {x}"],
  ["Payout held: ", "Payout held: {x}"],
  ["Cannot supply: ", "Cannot supply: {x}"],
];

/** One line of the order's history, in the seller's language. */
function eventText(e) {
  const note = e.note || "";
  if (!note) return t(ORDER_STATUS_LABEL[e.status] || e.status);
  for (const [start, text] of NOTE_WITH_TEXT) {
    if (note.startsWith(start)) return t(text, { x: isolate(note.slice(start.length)) });
  }
  const paid = note.match(/^(Seller paid|Sanad's share received)(?: \((.*)\))?$/);
  if (paid) return paid[2] ? t(`${paid[1]} ({x})`, { x: isolate(paid[2]) }) : t(paid[1]);
  return t(note);
}

/** One order: what to prepare, for which car, who collects it, the money, and the next step. */
export default function OrderPage() {
  const { id } = useParams();
  const { refreshCounts } = useOutletContext() || {};
  const now = useTick();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await get(`/orders/${id}`);
      setOrder(res.order);
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (!order && error) return <Page title={t("Order")}><ErrorBox error={error} /></Page>;
  if (!order) return <Loading />;

  const delivery = order.mode === "delivery";
  const DONE_TEXT = {
    accept: "Accepted. Get the part ready.",
    ready: "Marked ready. Print the label and keep the part at the counter.",
    handed_over: "Handed over. The technician takes it to the customer.",
    out_for_delivery: "On its way with your courier.",
    delivered: "Delivered. Thank you!",
    cannot_supply: "Sanad has been told. It will move the order or call you.",
  };

  return (
    <Page
      title={
        <span className="sc-title-row">
          <span dir="ltr">{order.number}</span>
          <StatusPill status={order.status} />
        </span>
      }
      sub={t("Placed {when}", { when: when(order.createdAt) })}
      actions={
        <>
          <Link to="/orders" className="sc-btn sc-btn--ghost">
            <Icon name="chevronLeft" size={17} className="sc-flip" />
            <span>{t("Orders")}</span>
          </Link>
          {order.status !== "cancelled" ? (
            <a className="sc-btn sc-btn--secondary" href={`/orders/${order.id}/label`} target="_blank" rel="noreferrer">
              <Icon name="print" size={17} />
              <span>{t("Print label")}</span>
            </a>
          ) : null}
        </>
      }
      wide
    >
      {done ? <Notice tone="green" icon="check">{t(DONE_TEXT[done] || "Saved.")}</Notice> : null}
      {order.attention?.kind === "cannot_supply" ? (
        <Notice tone="amber" icon="send">
          {t("You told Sanad you can't supply this order: {why}. Sanad will move it to another seller or call you.", { why: isolate(order.attention.note) })}
        </Notice>
      ) : order.late ? (
        <Notice tone="red" icon="clock">{t("This order is late. Mark it ready as soon as you can, or tell Sanad you can't supply it.")}</Notice>
      ) : null}
      {order.status === "cancelled" ? (
        <Notice tone="muted" icon="x">
          {t("Cancelled {when}.", { when: when(order.cancellation?.at) })} {order.cancellation?.reason ? <bdi>{t(order.cancellation.reason)}</bdi> : ""}
        </Notice>
      ) : null}

      <Card>
        <StepTracker order={order} timeOf={(at) => time(at)} />
        <div className="sc-order-next">
          <div className="sc-order-next-text">
            <ModePill mode={order.mode} />
            <ReadyClock order={order} now={now} />
            {order.slot?.date ? (
              <span className="sc-muted">
                <Icon name="calendar" size={14} /> {t("Customer's slot: {day}, {from}–{to}", { day: calendarDay(order.slot.date), from: clock(order.slot.from), to: clock(order.slot.to) })}
              </span>
            ) : null}
          </div>
          <StepButtons
            order={order}
            onDone={(next, action) => {
              setOrder(next);
              setDone(action);
              refreshCounts?.();
            }}
          />
        </div>
      </Card>

      <div className="sc-cols">
        <div className="sc-col-main">
          <Card title={t("What to prepare")} icon="box" flush>
            <ul className="sc-items">
              {order.items.map((item) => (
                <li key={`${item.product_id}-${item.partNumber}`}>
                  <Thumb category={item.category} size={52} />
                  <div className="sc-item-text">
                    <strong dir="auto">{item.name}</strong>
                    <span className="sc-muted">
                      {t(CATEGORY_LABEL[item.category])}
                      {item.partNumber ? (
                        <>
                          {" · "}
                          <span className="sc-nowrap">
                            {t("Part no.")} <span dir="ltr">{item.partNumber}</span>
                          </span>
                        </>
                      ) : null}
                    </span>
                  </div>
                  <div className="sc-item-qty">
                    <span className="sc-muted">{t("Qty")}</span>
                    <strong>{number(item.qty)}</strong>
                  </div>
                  <div className="sc-item-price">{money(item.unitPrice * item.qty)}</div>
                </li>
              ))}
            </ul>
            {carLine(order.car) ? (
              <div className="sc-car">
                <Icon name="car" size={18} />
                <span>
                  {t("For a {car}", { car: carLine(order.car) })}. {t("Check the part fits this car before you mark it ready.")}
                </span>
              </div>
            ) : null}
          </Card>

          {order.pickupCode ? (
            <Card title={delivery ? t("Order code") : t("Pickup code")} icon="key">
              <div className="sc-code-row">
                <div className="sc-code" dir="ltr">
                  {order.pickupCode}
                </div>
                <p className="sc-muted">
                  {delivery
                    ? t("Your courier can quote this code if the customer asks which order it is.")
                    : t("The Sanad RSA technician shows this code on their phone. Hand the part over only if it matches.")}
                </p>
              </div>
            </Card>
          ) : null}

          <Card title={t("What happened")} icon="history">
            <ol className="sc-history">
              {[...order.events].reverse().map((e, i) => (
                <li key={`${e.at}-${i}`}>
                  <span className="sc-history-time">{when(e.at)}</span>
                  <span>
                    <strong>{t(WHO[e.by] || "Sanad")}</strong> · {eventText(e)}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="sc-col-side">
          <Card title={delivery ? t("Deliver to") : t("Customer")} icon={delivery ? "pin" : "user"}>
            {delivery ? (
              <dl className="sc-kv">
                <dt>{t("Name")}</dt>
                <dd>{order.customer.name || "—"}</dd>
                <dt>{t("Phone")}</dt>
                <dd>
                  <Phone number={order.customer.phone} />
                </dd>
                <dt>{t("Address")}</dt>
                <dd>
                  {order.address?.text || "—"}
                  {order.address?.zone || order.address?.street || order.address?.building ? (
                    <div className="sc-muted">
                      {[order.address.zone && t("Zone {n}", { n: order.address.zone }), order.address.street && t("Street {n}", { n: order.address.street }), order.address.building && t("Building {n}", { n: order.address.building })]
                        .filter(Boolean)
                        .map((part, i) => (
                          <React.Fragment key={part}>
                            {i ? " · " : ""}
                            <span className="sc-nowrap">{part}</span>
                          </React.Fragment>
                        ))}
                    </div>
                  ) : null}
                  {order.address?.lat != null && order.address?.lng != null ? (
                    <a className="sc-link" href={`https://maps.google.com/?q=${order.address.lat},${order.address.lng}`} target="_blank" rel="noreferrer">
                      {t("Open the map")}
                    </a>
                  ) : null}
                </dd>
              </dl>
            ) : (
              <p className="sc-muted">
                {t("{name} is a Sanad RSA customer. A Sanad RSA technician collects the part from you and fits it, so you do not need to contact the customer.", {
                  name: order.customer.name || t("The customer"),
                })}
              </p>
            )}
          </Card>

          <Card title={t("Money")} icon="wallet">
            <dl className="sc-kv sc-kv--money">
              <dt>{t("Parts")}</dt>
              <dd>{money(order.money.parts)}</dd>
              <dt>{t("Sanad's share")}</dt>
              <dd>− {money(order.money.commission)}</dd>
              <dt className="sc-kv-total">{t("You get")}</dt>
              <dd className="sc-kv-total">{money(order.money.sellerGets)}</dd>
            </dl>
            {delivery ? (
              <>
                <div className="sc-collect">
                  <Icon name="cash" size={18} />
                  <span>
                    {t("Your courier collects {total} from the customer: parts {parts} plus delivery {delivery}.", {
                      total: money(order.money.courierCollects),
                      parts: money(order.money.parts),
                      delivery: money(order.money.delivery),
                    })}
                  </span>
                </div>
                {order.commissionDue ? <Pill tone={(SHARE_DUE[order.commissionDue.status] || SHARE_DUE.none).tone}>{t((SHARE_DUE[order.commissionDue.status] || SHARE_DUE.none).label)}</Pill> : null}
              </>
            ) : (
              <>
                <div className="sc-collect">
                  <Icon name="cash" size={18} />
                  <span>{t("The technician collects the payment. Sanad pays you {amount} on payout day.", { amount: money(order.money.sellerGets) })}</span>
                </div>
                {order.payout ? <Pill tone={(PAYOUT[order.payout.status] || PAYOUT.none).tone}>{t((PAYOUT[order.payout.status] || PAYOUT.none).label)}</Pill> : null}
              </>
            )}
          </Card>

          {order.claim ? (
            <Card title={t("Customer claim")} icon="flag">
              <p dir="auto">{order.claim.reason || t("The customer says the part is faulty or wrong.")}</p>
              <p className="sc-muted sc-small">
                {order.claim.resolvedAt
                  ? t("Settled {when}: {how}.", { when: when(order.claim.resolvedAt), how: t(order.claim.resolution) })
                  : t("Opened {when}. Sanad will call you about it.", { when: when(order.claim.openedAt) })}
              </p>
            </Card>
          ) : null}

          {order.note ? (
            <Card title={t("Note")} icon="edit">
              <p dir="auto">{order.note}</p>
            </Card>
          ) : null}
        </div>
      </div>
    </Page>
  );
}
