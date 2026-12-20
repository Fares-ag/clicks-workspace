// How the shop works: delivery, fitting and its prices, paying, cancelling,
// returns, warranty, selling, and how to reach us. The figures come from the
// shop's settings, so they change when Sanad changes them.
import React, { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { t } from "../i18n.js";
import { money } from "../format.js";
import { useShop } from "../shop.jsx";
import { useSeo } from "../seo.js";
import { categoryName } from "../catalog.js";

export default function Help() {
  const { meta } = useShop();
  const location = useLocation();
  useSeo({
    title: t("How Sanad Parts works"),
    description: t("Delivery, fitting by Sanad RSA technicians, paying, cancelling, returns and warranty on Sanad Parts."),
    path: "/help",
  });

  useEffect(() => {
    if (!location.hash || !meta) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) setTimeout(() => el.scrollIntoView({ block: "start" }), 50);
  }, [location.hash, meta]);

  const fee = meta?.deliveryFee;
  const fitted = (meta?.categories || []).filter((c) => c.fittingFee != null);
  const phone = meta?.store?.phone;

  return (
    <div className="sp-wrap sp-section sp-narrow sp-help">
      <h1>{t("How Sanad Parts works")}</h1>
      <p className="sp-lead">{t("Car parts from trusted sellers, delivered to you or fitted at your door by Sanad RSA technicians.")}</p>

      <nav className="sp-help__toc" aria-label={t("On this page")}>
        {[
          ["delivery", "Delivery"],
          ["fitting", "Fitting"],
          ["pay", "Paying"],
          ["cancel", "Cancelling"],
          ["returns", "Returns"],
          ["warranty", "Warranty claims"],
          ["sell", "Selling"],
          ["contact", "Contact us"],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`}>
            {t(label)}
          </a>
        ))}
      </nav>

      <section id="delivery">
        <h2>{t("Delivery")}</h2>
        <p>{t("Parts you do not need fitted are delivered by the seller's own courier, to the address you give at checkout.")}</p>
        {fee != null && <p>{t("Delivery is {fee} for each order. A cart with parts from two sellers makes two orders, each with its own delivery.", { fee: money(fee) })}</p>}
      </section>

      <section id="fitting">
        <h2>{t("Fitting")}</h2>
        <p>{t("Tick \"Fit it for me\" at checkout and pick a time. A Sanad RSA technician collects the part from the seller, checks it is the right one for your car, and fits it at your home or office.")}</p>
        {fitted.length > 0 && (
          <table className="sp-table">
            <caption className="sp-hide">{t("Fitting prices")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("Part")}</th>
                <th scope="col">{t("Fitting")}</th>
              </tr>
            </thead>
            <tbody>
              {fitted.map((c) => (
                <tr key={c.key}>
                  <td>{categoryName(c.key)}</td>
                  <td>{c.fittingPerUnit ? t("{price} each", { price: money(c.fittingFee) }) : money(c.fittingFee)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="sp-muted">{t("The delivery to the technician is charged as for any order.")}</p>
      </section>

      <section id="pay">
        <h2>{t("Paying")}</h2>
        <p>{t("You pay when the part reaches you: to the seller's courier on delivery, or to the Sanad RSA technician once it is fitted, in cash or by card tap.")}</p>
        <p>{t("Online card payment is coming soon.")}</p>
      </section>

      <section id="cancel">
        <h2>{t("Cancelling")}</h2>
        <p>{t("Cancel free of charge from My orders until the seller has your part ready. After that, call us.")}</p>
        {meta?.cancellationFee > 0 && <p>{t("If the part has already been collected, a cancellation fee of {fee} applies.", { fee: money(meta.cancellationFee) })}</p>}
      </section>

      <section id="returns">
        <h2>{t("Returns")}</h2>
        <p>{t("Wrong part for your car? On a fitting order the technician checks the part before fitting it. If it is wrong, it goes back to the seller and we arrange the right one.")}</p>
        <p className="sp-muted">{t("The full returns policy will be published here before the shop opens.")}</p>
      </section>

      <section id="warranty">
        <h2>{t("Warranty claims")}</h2>
        <p>{t("Each part carries its seller's warranty, shown on the part's page. If it fails within the warranty, call us with your order number and we take the claim up with the seller for you.")}</p>
      </section>

      <section id="sell">
        <h2>{t("Selling on Sanad Parts")}</h2>
        <p>{t("Shops that sell batteries, tyres, oil or spare parts can list them on Sanad Parts. You set the price and the stock; we bring the customers and arrange the fitting. Call us to join.")}</p>
        {meta?.sellerCentreUrl && (
          <p>
            {t("Already a seller?")} <a href={meta.sellerCentreUrl}>{t("Sign in to the seller centre")}</a>
          </p>
        )}
      </section>

      <section id="contact">
        <h2>{t("Contact us")}</h2>
        {phone ? (
          <p>
            {t("Call us on")}{" "}
            <a href={`tel:${phone}`} dir="ltr">
              {phone}
            </a>
            .
          </p>
        ) : (
          <p>{t("Our phone number will be shown here before the shop opens.")}</p>
        )}
        <p>
          <Link to="/orders">{t("Track an order")}</Link>
        </p>
      </section>

      <section id="terms">
        <h2>{t("Terms")}</h2>
        <p className="sp-muted">{t("The terms of sale will be published here before the shop opens.")}</p>
      </section>
      <section id="privacy">
        <h2>{t("Privacy")}</h2>
        <p>{t("We use your phone number, name and address only to deliver and fit your order, and to reach you about it.")}</p>
        <p className="sp-muted">{t("The full privacy notice will be published here before the shop opens.")}</p>
      </section>
    </div>
  );
}
