// Pieces of an order used on Today, Orders and the order page.
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { post } from "../api.js";
import { t } from "../i18n.js";
import { money, number, readyClock, time } from "../format.js";
import { Thumb, Icon } from "./visuals.jsx";
import { Button, Dialog, ErrorBox, Field, ModePill, Pill, StatusPill } from "./ui.jsx";

/** The words on each step's button. */
export const STEP_BUTTON = {
  accept: { label: "Accept", icon: "check", kind: "secondary" },
  ready: { label: "Mark ready", icon: "box", kind: "primary" },
  handed_over: { label: "Handed to technician", icon: "wrench", kind: "primary" },
  out_for_delivery: { label: "Out for delivery", icon: "truck", kind: "primary" },
  delivered: { label: "Delivered", icon: "check", kind: "primary" },
};

/** Re-renders every 30 s, so "ready in 12 min" keeps counting down. */
export function useTick(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

export function itemsLine(items = []) {
  return items.map((i) => (i.qty > 1 ? `${number(i.qty)} × ${i.name}` : i.name)).join(", ");
}

export function carLine(car) {
  if (!car || (!car.makeName && !car.modelName)) return "";
  return [car.makeName, car.modelName, car.year ? number(car.year).replace(/[٬,]/g, "") : ""].filter(Boolean).join(" ");
}

/** The clock for an order still with the seller: ready by when, or late by how long. */
export function ReadyClock({ order, now }) {
  if (!["new", "preparing"].includes(order.status) || !order.readyBy) return null;
  const c = readyClock(order.readyBy, now);
  return (
    <span className={`sc-clock${c.late ? " is-late" : ""}`}>
      <Icon name="clock" size={14} />
      {c.text}
    </span>
  );
}

/**
 * The buttons for an order's next steps. Handing a part to a technician asks
 * the seller to check the technician's code first; "can't supply" asks why.
 */
export function StepButtons({ order, onDone, compact = false }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [reason, setReason] = useState("");
  const [outOfStock, setOutOfStock] = useState(false);

  const run = async (action, extra = {}) => {
    setBusy(action);
    setError(null);
    try {
      const res = await post(`/orders/${order.id}/actions`, { action, ...extra });
      setDialog(null);
      onDone?.(res.order, action);
    } catch (err) {
      setError(err);
    } finally {
      setBusy("");
    }
  };

  const steps = order.steps || [];
  const main = steps.filter((s) => s !== "cannot_supply");
  return (
    <div className={`sc-step-buttons${compact ? " is-compact" : ""}`}>
      {main.map((step) => {
        const b = STEP_BUTTON[step];
        if (!b) return null;
        const click = step === "handed_over" ? () => setDialog("handover") : () => run(step);
        return (
          <Button key={step} kind={b.kind} icon={b.icon} busy={busy === step} onClick={click}>
            {t(b.label)}
          </Button>
        );
      })}
      {steps.includes("cannot_supply") && !compact ? (
        <Button kind="ghost" icon="x" onClick={() => setDialog("cannot")}>
          {t("Can't supply")}
        </Button>
      ) : null}
      {error && !dialog ? <ErrorBox error={error} /> : null}

      {dialog === "handover" ? (
        <Dialog
          title={t("Hand the part to the technician")}
          onClose={() => setDialog(null)}
          footer={
            <>
              <Button kind="primary" icon="check" busy={busy === "handed_over"} onClick={() => run("handed_over")}>
                {t("The code matches: handed over")}
              </Button>
              <Button onClick={() => setDialog(null)}>{t("Back")}</Button>
            </>
          }
        >
          <p>{t("Ask the Sanad RSA technician for the pickup code on their phone. Hand the part over only if it is this code:")}</p>
          <div className="sc-code sc-code--big" dir="ltr">
            {order.pickupCode || "——"}
          </div>
          <ErrorBox error={error} />
        </Dialog>
      ) : null}

      {dialog === "cannot" ? (
        <Dialog
          title={t("You can't supply this order")}
          onClose={() => setDialog(null)}
          footer={
            <>
              <Button kind="danger" icon="send" busy={busy === "cannot_supply"} onClick={() => run("cannot_supply", { reason, outOfStock })}>
                {t("Tell Sanad")}
              </Button>
              <Button onClick={() => setDialog(null)}>{t("Back")}</Button>
            </>
          }
        >
          <p>{t("Sanad will send the order to another seller, or call the customer. Tell Sanad as early as you can, so the customer still gets the part on time.")}</p>
          <Field label={t("Why?")}>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("For example: the last one was damaged")} />
          </Field>
          <label className="sc-check">
            <input type="checkbox" checked={outOfStock} onChange={(e) => setOutOfStock(e.target.checked)} />
            <span>{t("We are out of stock: set the stock of this part to 0")}</span>
          </label>
          <ErrorBox error={error} />
        </Dialog>
      ) : null}
    </div>
  );
}

/** One order as a row: picture, number, parts, car, who takes it, the clock and the next step. */
export function OrderRow({ order, now, onChanged, showSteps = true }) {
  const navigate = useNavigate();
  const first = order.items?.[0] || {};
  const open = () => navigate(`/orders/${order.id}`);
  return (
    <div className={`sc-order-row${order.late ? " is-late" : ""}${order.attention ? " is-flagged" : ""}`}>
      <button type="button" className="sc-order-main" onClick={open}>
        <Thumb category={first.category} size={46} />
        <span className="sc-order-text">
          <span className="sc-order-top">
            <strong dir="ltr">{order.number}</strong>
            <StatusPill status={order.status} />
            {order.attention?.kind === "cannot_supply" ? <Pill tone="red">{t("Sent back to Sanad")}</Pill> : null}
          </span>
          <span className="sc-order-items" dir="auto">{itemsLine(order.items)}</span>
          <span className="sc-order-meta">
            {carLine(order.car) ? (
              <span>
                <Icon name="car" size={14} />
                {carLine(order.car)}
              </span>
            ) : null}
            <ModePill mode={order.mode} />
            <ReadyClock order={order} now={now} />
            {order.status === "ready" && order.readyAt ? (
              <span className="sc-muted">{t("Ready since {time}", { time: time(order.readyAt) })}</span>
            ) : null}
          </span>
        </span>
        <span className="sc-order-money">
          <span className="sc-muted">{t("You get")}</span>
          <strong>{money(order.money?.sellerGets)}</strong>
        </span>
      </button>
      {showSteps && (order.steps?.length || 0) > 0 ? (
        <div className="sc-order-steps">
          <StepButtons order={order} compact onDone={onChanged} />
        </div>
      ) : null}
    </div>
  );
}
