// One part: pictures, price, whether it fits the garage car, the seller and
// warranty, "deliver to me" or "deliver and fit it", the other sellers of
// the same part, and what goes with it.
import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { t, tn, nameOf, isolate } from "../i18n.js";
import { money, number, year } from "../format.js";
import { api, errorText, photoUrl } from "../api.js";
import { useShop, carQuery, carLong } from "../shop.jsx";
import { siteUrl, useSeo } from "../seo.js";
import { categoryName, warrantyText } from "../catalog.js";
import { track, gaItem } from "../gtm.js";
import ProductImage from "../components/ProductImage.jsx";
import ProductCard, { productPath } from "../components/ProductCard.jsx";
import { Check, Shield, Truck, Wrench, Warn } from "../components/Icons.jsx";
import NotFound from "./NotFound.jsx";

// A figure the seller typed, short enough for a chip: "100 Ah", "830 CCA", "4 L".
const CHIP = { "Capacity (Ah)": "{v} Ah", CCA: "{v} CCA", Litres: "{v} L" };
function chipText(key, value) {
  const v = /^\d+(\.\d+)?$/.test(String(value).trim()) ? Number(value) : value;
  return CHIP[key] ? t(CHIP[key], { v }) : t("{v}", { v });
}

function FitLine({ product: p, garage }) {
  if (p.fitmentMode === "tyre_size") {
    return (
      <div className="sp-fitline sp-fitline--ok">
        <Check size={18} />
        <span>
          {t("Size")} <b dir="ltr">{p.tyreSize}</b> · {t("fits any car that takes this size")}
        </span>
      </div>
    );
  }
  if (p.fitmentMode === "universal") {
    return (
      <div className="sp-fitline sp-fitline--ok">
        <Check size={18} />
        <span>{t("Fits all cars")}</span>
      </div>
    );
  }
  if (!garage) {
    return (
      <div className="sp-fitline">
        <Warn size={18} />
        <span>
          {t("Check it fits:")}{" "}
          <button type="button" className="sp-linkbtn" onClick={() => window.dispatchEvent(new Event("sanad-parts-pick-car"))}>
            {t("pick your car")}
          </button>
        </span>
      </div>
    );
  }
  return p.fitsCar ? (
    <div className="sp-fitline sp-fitline--ok">
      <Check size={18} />
      <span>
        {t("Fits your")} <bdi>{carLong(garage)}</bdi>
      </span>
    </div>
  ) : (
    <div className="sp-fitline sp-fitline--no">
      <Warn size={18} />
      <span>
        {t("Not listed for your")} <bdi>{carLong(garage)}</bdi>.{" "}
        <a href="#fits">{t("See the cars it fits")}</a>
      </span>
    </div>
  );
}

export default function Product() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { garage, addToCart, meta } = useShop();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [photo, setPhoto] = useState(0);
  const [mode, setMode] = useState("delivery");
  const [qty, setQty] = useState(1);
  const [tab, setTab] = useState("specs");
  const sellersRef = useRef(null);

  const carKey = JSON.stringify(carQuery(garage));
  useEffect(() => {
    let live = true;
    setError(null);
    setPhoto(0);
    api
      .product(id, carQuery(garage))
      .then((r) => {
        if (!live) return;
        setData(r);
        const fittable = r.product.fittingFee != null && r.product.fitsCar !== false;
        setMode((m) => (m === "fitting" && !fittable ? "delivery" : m));
        track("view_item", { ecommerce: { currency: meta?.market?.currency || "QAR", value: r.product.price, items: [gaItem(r.product)] } });
      })
      .catch((e) => live && setError(e));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, carKey]);

  const p = data?.product;
  const name = p ? nameOf(p) : "";
  useSeo({
    title: p ? `${name}${p.brand && !name.toLowerCase().includes(p.brand.toLowerCase()) ? ` · ${p.brand}` : ""}` : undefined,
    description: p
      ? t("{name} from {seller}, {price}. Delivered to you or fitted at your door by a Sanad RSA technician.", { name, seller: nameOf(p.seller), price: money(p.price) })
      : undefined,
    path: p ? productPath(p) : undefined,
    image: p && p.photoCount ? siteUrl(photoUrl(p, 0)) : undefined,
    jsonLd: p
      ? {
          "@context": "https://schema.org",
          "@type": "Product",
          name: p.name,
          brand: p.brand ? { "@type": "Brand", name: p.brand } : undefined,
          mpn: p.partNumber || undefined,
          category: categoryName(p.category),
          image: p.photoCount ? [siteUrl(photoUrl(p, 0))] : undefined,
          offers: {
            "@type": "Offer",
            price: p.price,
            priceCurrency: meta?.market?.currency || "QAR",
            availability: p.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
            seller: { "@type": "Organization", name: p.seller?.name },
          },
        }
      : undefined,
  });

  if (error?.status === 404) return <NotFound />;
  if (error)
    return (
      <div className="sp-wrap sp-section">
        <div className="sp-alert">{errorText(error)}</div>
      </div>
    );
  if (!p)
    return (
      <div className="sp-wrap sp-section">
        <div className="sp-product sp-product--ghost" aria-busy="true">
          <div className="sp-card--ghost sp-ghost-box" />
          <div className="sp-card--ghost sp-ghost-box" />
        </div>
      </div>
    );

  const fittable = p.fittingFee != null;
  const fitsGarage = p.fitsCar !== false;
  const fitFee = p.fittingFee != null ? (p.fittingPerUnit ? p.fittingFee * qty : p.fittingFee) : 0;
  const lineTotal = p.price * qty + (mode === "fitting" ? fitFee : data.deliveryFee);
  const off = p.wasPrice ? p.wasPrice - p.price : 0;
  const cheaper = data.others.length ? Math.min(...data.others.map((o) => o.price)) : null;
  const specs = Object.entries(p.specs || {});
  const photos = Array.from({ length: Math.max(1, p.photoCount) }, (_, i) => i);

  function add(go) {
    addToCart(p, { qty, mode });
    if (go) navigate("/cart");
  }

  return (
    <div className="sp-wrap">
      <nav className="sp-crumbs" aria-label={t("You are here")}>
        <Link to="/">{t("Home")}</Link>
        <span aria-hidden="true">›</span>
        <Link to={`/c/${p.category}`}>{categoryName(p.category)}</Link>
        <span aria-hidden="true">›</span>
        <span dir="auto">{name}</span>
      </nav>

      <div className="sp-product">
        <div className="sp-gallery">
          <div className="sp-gallery__main">
            <ProductImage product={p} n={photo} alt={name} eager />
            {off > 0 && <span className="sp-off">{t("-{n}%", { n: Math.round((off / p.wasPrice) * 100) })}</span>}
          </div>
          {p.photoCount > 1 && (
            <div className="sp-gallery__thumbs">
              {photos.map((n) => (
                <button key={n} type="button" className={n === photo ? "is-on" : ""} onClick={() => setPhoto(n)} aria-label={t("Picture {n}", { n: n + 1 })}>
                  <ProductImage product={p} n={n} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="sp-buy">
          {p.brand && <div className="sp-buy__brand" dir="auto">{p.brand}</div>}
          <h1 dir="auto">{name}</h1>
          <FitLine product={p} garage={garage} />
          {specs.length > 0 && (
            <div className="sp-chips">
              {specs.slice(0, 5).map(([k, v]) => (
                <span key={k} dir="auto" title={t(k)}>
                  {chipText(k, v)}
                </span>
              ))}
            </div>
          )}

          <div className="sp-price sp-price--big">
            <b>{money(p.price)}</b>
            {p.wasPrice && <s>{money(p.wasPrice)}</s>}
            {p.category === "tyre" && <span className="sp-price__each">{t("each")}</span>}
          </div>
          {off > 0 && <div className="sp-save">{t("You save {amount}", { amount: money(off) })}</div>}

          <div className="sp-soldby">
            <span>
              {t("Sold by")} <b dir="auto">{nameOf(p.seller)}</b>
            </span>
            <span className="sp-soldby__w">
              <Shield size={18} />
              {warrantyText(p.warrantyMonths)}
            </span>
          </div>

          {!p.inStock ? (
            <div className="sp-alert">{t("Sold out at this seller.")}</div>
          ) : (
            <>
              <fieldset className="sp-howto">
                <legend>{t("How do you want it?")}</legend>
                <label className={`sp-option${mode === "delivery" ? " is-on" : ""}`}>
                  <input type="radio" name="mode" checked={mode === "delivery"} onChange={() => setMode("delivery")} />
                  <Truck size={24} />
                  <span className="sp-option__words">
                    <b>{t("Deliver to me")}</b>
                    <span>{t("The seller's courier brings it to your address.")}</span>
                  </span>
                  <span className="sp-option__price">{money(data.deliveryFee)}</span>
                </label>
                <label className={`sp-option${mode === "fitting" ? " is-on" : ""}${!fittable || !fitsGarage ? " is-off" : ""}`}>
                  <input type="radio" name="mode" checked={mode === "fitting"} disabled={!fittable || !fitsGarage} onChange={() => setMode("fitting")} />
                  <Wrench size={24} />
                  <span className="sp-option__words">
                    <b>{t("Deliver and fit it")}</b>
                    <span>
                      {!fittable
                        ? t("Fitting is not offered for this part.")
                        : !fitsGarage
                          ? t("Not offered: this part is not listed for your car.")
                          : p.category === "battery"
                            ? t("A Sanad RSA technician brings it, fits it, tests the charging and takes the old battery away.")
                            : t("A Sanad RSA technician collects it from the seller, checks it fits, and fits it at your address.")}
                    </span>
                  </span>
                  {fittable && (
                    <span className="sp-option__price">
                      {money(p.fittingFee)}
                      {p.fittingPerUnit && <small>{t("per tyre")}</small>}
                    </span>
                  )}
                </label>
              </fieldset>

              <div className="sp-buy__row">
                <div className="sp-qty" role="group" aria-label={t("Quantity")}>
                  <button type="button" onClick={() => setQty((n) => Math.max(1, n - 1))} aria-label={t("One less")}>
                    −
                  </button>
                  <span aria-live="polite">{number(qty)}</span>
                  <button type="button" onClick={() => setQty((n) => Math.min(p.fewLeft || 10, n + 1))} aria-label={t("One more")}>
                    +
                  </button>
                </div>
                <button type="button" className="sp-btn sp-btn--dark sp-grow" onClick={() => add(false)}>
                  {t("Add to cart")} · {money(lineTotal)}
                </button>
              </div>
              <button type="button" className="sp-btn sp-btn--red sp-btn--block" onClick={() => add(true)}>
                {t("Buy now")}
              </button>
              <p className="sp-small sp-muted">
                {mode === "fitting"
                  ? t("Includes the fitting and the delivery to the technician. You pay when it is fitted.")
                  : t("Includes delivery. You pay when it arrives.")}
              </p>
              {p.fewLeft && <p className="sp-small sp-red">{t("Only {n} left at this seller", { n: number(p.fewLeft) })}</p>}
            </>
          )}

          {cheaper != null && (
            <button type="button" className="sp-others" onClick={() => sellersRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>
              <b>{tn(data.others.length, "1 more seller", "{n} more sellers")}</b> {t("have this from {price}", { price: money(cheaper) })}
              <span className="sp-others__go">{t("Compare")}</span>
            </button>
          )}

          <ul className="sp-promises">
            {p.warrantyMonths > 0 && <li>{t("{n}-month seller warranty. We handle the claim for you.", { n: p.warrantyMonths })}</li>}
            {fittable && <li>{t("Wrong part for your car? The technician checks it before fitting and we replace it.")}</li>}
          </ul>
        </div>
      </div>

      <section className="sp-section">
        <div className="sp-tabs" role="tablist">
          {[
            ["specs", "Specifications"],
            ["fits", "Fits these cars"],
            ["seller", "Seller and warranty"],
          ].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>
              {t(label)}
            </button>
          ))}
        </div>
        <div className="sp-tabpanel" id="fits">
          {tab === "specs" && (
            <dl className="sp-specs">
              {p.partNumber && (
                <div>
                  <dt>{t("Part number")}</dt>
                  <dd dir="ltr">{p.partNumber}</dd>
                </div>
              )}
              {p.tyreSize && (
                <div>
                  <dt>{t("Tyre size")}</dt>
                  <dd dir="ltr">{p.tyreSize}</dd>
                </div>
              )}
              {specs.map(([k, v]) => (
                <div key={k}>
                  <dt dir="auto">{t(k)}</dt>
                  <dd dir="auto">{v}</dd>
                </div>
              ))}
              <div>
                <dt>{t("Quality")}</dt>
                <dd>{t(p.quality === "original" ? "Original or equal" : "Standard")}</dd>
              </div>
              {(p.description || p.descriptionAr) && (
                <div className="sp-specs__wide">
                  <dt>{t("About this part")}</dt>
                  <dd dir="auto">{nameOf({ name: p.description, nameAr: p.descriptionAr })}</dd>
                </div>
              )}
            </dl>
          )}
          {tab === "fits" &&
            (p.fitmentMode === "universal" ? (
              <p>{t("This part fits all cars.")}</p>
            ) : p.fitmentMode === "tyre_size" ? (
              <p>
                {t("Any car that takes size")} <b dir="ltr">{p.tyreSize}</b>.
              </p>
            ) : (
              <ul className="sp-fitlist">
                {p.fits.map((f, i) => (
                  <li key={i} dir="auto">
                    {f.make} {f.model}{" "}
                    <span className="sp-muted">
                      {f.yearFrom && f.yearTo ? `${year(f.yearFrom)}–${year(f.yearTo)}` : f.yearFrom ? t("{y} on", { y: year(f.yearFrom) }) : f.yearTo ? t("up to {y}", { y: year(f.yearTo) }) : t("all years")}
                    </span>
                  </li>
                ))}
              </ul>
            ))}
          {tab === "seller" && (
            <div className="sp-sellerbox">
              <p>
                {t("Sold and sent by")} <b dir="auto">{nameOf(p.seller)}</b>. {warrantyText(p.warrantyMonths)}.
              </p>
              <p className="sp-muted">{t("If it fails within the warranty, call us with your order number and we take the claim up with the seller for you.")}</p>
            </div>
          )}
        </div>
      </section>

      {data.others.length > 0 && (
        <section className="sp-section" ref={sellersRef}>
          <div className="sp-h2">
            <h2>{t("All sellers of this part")}</h2>
          </div>
          <div className="sp-sellers">
            <div className="sp-sellers__row is-this">
              <span dir="auto">
                <b>{nameOf(p.seller)}</b>
              </span>
              <span className="sp-muted">{warrantyText(p.warrantyMonths)}</span>
              <b>{money(p.price)}</b>
              <span className="sp-sellers__this">{t("This one")}</span>
            </div>
            {data.others.map((o) => (
              <div className="sp-sellers__row" key={o.id}>
                <span dir="auto">
                  <b>{nameOf(o.seller)}</b>
                </span>
                <span className="sp-muted">{warrantyText(o.warrantyMonths)}</span>
                <b>{money(o.price)}</b>
                <Link className="sp-btn sp-btn--outline sp-btn--small" to={productPath(o)}>
                  {t("Choose")}
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {data.also.length > 0 && (
        <section className="sp-section">
          <div className="sp-h2">
            <h2>{t("You may also need")}</h2>
          </div>
          <div className="sp-grid">
            {data.also.map((o) => (
              <ProductCard key={o.id} product={o} />
            ))}
          </div>
        </section>
      )}
      <p className="sp-small sp-muted">{t("Product details come from the seller {seller}.", { seller: isolate(nameOf(p.seller)) })}</p>
    </div>
  );
}
