// The shop's kinds of part, their words and drawings, and the order steps as a customer reads them.
import { t, tn } from "./i18n.js";

export const CATEGORIES = ["battery", "tyre", "oil", "part"];

const NAMES = {
  battery: { many: "Batteries", page: "Car batteries", one: "battery", plural: "batteries" },
  tyre: { many: "Tyres", page: "Tyres", one: "tyre", plural: "tyres" },
  oil: { many: "Engine oil", page: "Engine oil", one: "oil", plural: "oils" },
  part: { many: "Spare parts", page: "Spare parts", one: "part", plural: "parts" },
};

export const categoryName = (key) => t(NAMES[key]?.many || "Parts");
export const categoryTitle = (key) => t(NAMES[key]?.page || "Parts");
export const isCategory = (key) => CATEGORIES.includes(key);
export const art = (key) => `/art/${CATEGORIES.includes(key) ? key : "part"}.svg`;

/** "12 batteries from 4 sellers fit your car" and the like. */
export function foundText({ category, total, sellers, withCar }) {
  const vars = { n: total, m: sellers };
  const s = sellers === 1;
  const key = category || "any";
  const one = total === 1;
  const texts = {
    battery: withCar
      ? [one ? (s ? "1 battery from 1 seller fits your car" : "1 battery fits your car") : s ? "{n} batteries from 1 seller fit your car" : "{n} batteries from {m} sellers fit your car"]
      : [one ? "1 battery from 1 seller" : s ? "{n} batteries from 1 seller" : "{n} batteries from {m} sellers"],
    tyre: [one ? "1 tyre from 1 seller" : s ? "{n} tyres from 1 seller" : "{n} tyres from {m} sellers"],
    oil: withCar
      ? [one ? "1 oil from 1 seller fits your car" : s ? "{n} oils from 1 seller fit your car" : "{n} oils from {m} sellers fit your car"]
      : [one ? "1 oil from 1 seller" : s ? "{n} oils from 1 seller" : "{n} oils from {m} sellers"],
    part: withCar
      ? [one ? "1 part from 1 seller fits your car" : s ? "{n} parts from 1 seller fit your car" : "{n} parts from {m} sellers fit your car"]
      : [one ? "1 part from 1 seller" : s ? "{n} parts from 1 seller" : "{n} parts from {m} sellers"],
    any: withCar
      ? [one ? "1 part from 1 seller fits your car" : s ? "{n} parts from 1 seller fit your car" : "{n} parts from {m} sellers fit your car"]
      : [one ? "1 part from 1 seller" : s ? "{n} parts from 1 seller" : "{n} parts from {m} sellers"],
  };
  return t(texts[key][0], vars);
}

export const warrantyText = (months) =>
  months > 0 ? tn(months, "1-month warranty from the seller", "{n}-month warranty from the seller") : t("No seller warranty");

export const ORDER_STATUS = {
  new: "Placed",
  preparing: "Being prepared",
  ready: "Ready at the seller",
  collected: "With the technician",
  out_for_delivery: "On the way",
  delivered: "Delivered",
  fitted: "Fitted",
  cancelled: "Cancelled",
};

export const STEP_LABEL = {
  delivery: { new: "Placed", preparing: "Being prepared", ready: "Ready", out_for_delivery: "On the way", delivered: "Delivered" },
  fitting: { new: "Placed", preparing: "Being prepared", ready: "Ready", collected: "Collected by the technician", fitted: "Fitted" },
};

export const statusText = (status) => t(ORDER_STATUS[status] || status);
