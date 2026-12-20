// One part in a grid: picture, "fits your car", name, seller, price and Add to cart.
import React from "react";
import { Link } from "react-router-dom";
import { t, nameOf, isolate } from "../i18n.js";
import { money, slug, number } from "../format.js";
import { useShop } from "../shop.jsx";
import ProductImage from "./ProductImage.jsx";
import { Check } from "./Icons.jsx";

export const productPath = (p) => `/p/${p.id}/${slug(p.name)}`;

export default function ProductCard({ product: p, showFit = true }) {
  const { addToCart } = useShop();
  const off = p.wasPrice ? Math.round((1 - p.price / p.wasPrice) * 100) : 0;
  const name = nameOf(p);
  return (
    <article className="sp-card">
      <Link className="sp-card__img" to={productPath(p)} tabIndex={-1} aria-hidden="true">
        <ProductImage product={p} alt="" />
        {off > 0 && <span className="sp-off">{t("-{n}%", { n: off })}</span>}
      </Link>
      {showFit && p.fitsCar === true && (
        <div className="sp-fit">
          <Check size={14} />
          {t("Fits your car")}
        </div>
      )}
      {showFit && p.tyreSize && (
        <div className="sp-fit sp-fit--size" dir="ltr">
          {p.tyreSize}
        </div>
      )}
      <Link className="sp-card__name" to={productPath(p)} dir="auto">
        {name}
      </Link>
      {p.seller && <div className="sp-card__seller">{t("Sold by {seller}", { seller: isolate(nameOf(p.seller)) })}</div>}
      <div className="sp-price">
        <b>{money(p.price)}</b>
        {p.wasPrice && <s>{money(p.wasPrice)}</s>}
        {p.category === "tyre" && <span className="sp-price__each">{t("each")}</span>}
      </div>
      <div className="sp-card__meta">
        {[p.fittingFee != null && t("Fitting available"), p.fewLeft && t("Only {n} left", { n: number(p.fewLeft) })].filter(Boolean).join(" · ")}
      </div>
      <button type="button" className="sp-add" onClick={() => addToCart(p)}>
        {t("Add to cart")}
      </button>
    </article>
  );
}
