// The front page: pick your car, the kinds of part, what fits your car,
// this week's offers, how fitting works, and selling on Sanad Parts.
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { t } from "../i18n.js";
import { money } from "../format.js";
import { api } from "../api.js";
import { useShop, carQuery, carShort } from "../shop.jsx";
import { useSeo } from "../seo.js";
import { CATEGORIES, art, categoryName } from "../catalog.js";
import CarPicker from "../components/CarPicker.jsx";
import ProductCard from "../components/ProductCard.jsx";
import { Check, Shield, Truck, Wrench, Bag } from "../components/Icons.jsx";

function Grid({ products }) {
  return (
    <div className="sp-grid">
      {products.map((p) => (
        <ProductCard key={p.id} product={p} />
      ))}
    </div>
  );
}

export default function Home() {
  const { meta, garage } = useShop();
  const [forCar, setForCar] = useState(null);
  const [offers, setOffers] = useState(null);
  useSeo({});

  const carKey = JSON.stringify(carQuery(garage));
  useEffect(() => {
    let live = true;
    api
      .products({ ...carQuery(garage), sort: "popular", limit: 6 })
      .then((r) => live && setForCar(r))
      .catch(() => live && setForCar({ products: [], total: 0 }));
    api
      .products({ ...carQuery(garage), sale: 1, sort: "match", limit: 5 })
      .then((r) => live && setOffers(r))
      .catch(() => live && setOffers({ products: [] }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carKey]);

  const cats = meta?.categories || CATEGORIES.map((key) => ({ key }));
  const batteryFee = meta?.categories?.find((c) => c.key === "battery")?.fittingFee;

  return (
    <>
      <section className="sp-wrap sp-hero">
        <div className="sp-hero__photo">
          <img src="/photos/hero.webp" alt="" fetchpriority="high" />
          <div className="sp-hero__shade" />
          <div className="sp-hero__words">
            <div className="sp-hero__kicker">{t("Batteries, tyres, oil and spare parts")}</div>
            <h1>{t("Parts for your car, delivered and fitted at your door")}</h1>
            <p>{t("Pick your car and see only what fits. Compare sellers, and add a Sanad RSA technician to fit it.")}</p>
            <div className="sp-hero__btns">
              <Link className="sp-btn sp-btn--red sp-btn--big" to={garage ? "/all" : "/c/battery"}>
                {t("Shop for my car")}
              </Link>
              <a className="sp-btn sp-btn--ghost sp-btn--big" href="#fitting">
                {t("How fitting works")}
              </a>
            </div>
          </div>
        </div>
        <div className="sp-hero__picker">
          <h2>{t("Find parts that fit")}</h2>
          <CarPicker />
        </div>
      </section>

      <section className="sp-wrap sp-trust">
        <div>
          <Check size={28} />
          <span>
            <b>{t("Matched to your car")}</b>
            <span>{t("By make, model and year")}</span>
          </span>
        </div>
        <div>
          <Truck size={28} />
          <span>
            <b>{t("Delivered to you")}</b>
            <span>{t("By the seller's courier")}</span>
          </span>
        </div>
        <div>
          <Wrench size={28} />
          <span>
            <b>{t("Fitted at your door")}</b>
            <span>{t("By Sanad RSA technicians")}</span>
          </span>
        </div>
        <div>
          <Shield size={28} />
          <span>
            <b>{t("Seller warranty")}</b>
            <span>{t("Claims handled for you")}</span>
          </span>
        </div>
      </section>

      <section className="sp-wrap sp-section">
        <div className="sp-h2">
          <h2>{t("Shop by category")}</h2>
        </div>
        <div className="sp-cats">
          {cats.map((c) => (
            <Link key={c.key} className="sp-cat" to={`/c/${c.key}`}>
              <img src={art(c.key)} alt="" />
              <b>{categoryName(c.key)}</b>
              <span>
                {c.fromPrice != null
                  ? c.key === "tyre"
                    ? t("From {price} each", { price: money(c.fromPrice) })
                    : t("From {price}", { price: money(c.fromPrice) })
                  : c.count === 0
                    ? t("Coming soon")
                    : "\u00a0"}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="sp-wrap sp-section">
        <div className="sp-h2">
          <h2 dir="auto">{garage ? t("Fits your {car}", { car: carShort(garage) }) : t("Popular parts")}</h2>
          {forCar?.total > 0 && (
            <Link className="sp-more" to="/all">
              {t("See all {n}", { n: forCar.total })}
            </Link>
          )}
        </div>
        {!forCar ? (
          <div className="sp-grid sp-grid--loading" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="sp-card sp-card--ghost" />
            ))}
          </div>
        ) : forCar.products.length ? (
          <Grid products={forCar.products} />
        ) : (
          <div className="sp-empty">
            <Bag size={32} />
            <p>{garage ? t("No parts listed for your car yet. Sellers are adding parts every day.") : t("Sellers are adding parts every day.")}</p>
          </div>
        )}
      </section>

      <section className="sp-wrap sp-section sp-banners">
        <Link className="sp-banner" to="/c/battery">
          <img src="/photos/battery.webp" alt="" loading="lazy" />
          <div className="sp-banner__shade" />
          <div className="sp-banner__words">
            <h3>{t("Car won't start?")}</h3>
            <p>{t("A new battery, delivered and fitted at your door.")}</p>
            <span className="sp-btn sp-btn--white">{t("Shop batteries")}</span>
          </div>
        </Link>
        <Link className="sp-banner" to="/c/tyre">
          <img src="/photos/tyres.webp" alt="" loading="lazy" />
          <div className="sp-banner__shade" />
          <div className="sp-banner__words">
            <h3>{t("Tyres for the summer heat")}</h3>
            <p>{t("Search by your tyre size, and have them fitted.")}</p>
            <span className="sp-btn sp-btn--white">{t("Shop tyres")}</span>
          </div>
        </Link>
      </section>

      {offers?.products?.length > 0 && (
        <section className="sp-dark">
          <div className="sp-wrap">
            <div className="sp-h2">
              <h2>{t("This week's offers")}</h2>
              <Link className="sp-more sp-more--light" to="/offers">
                {t("See all offers")}
              </Link>
            </div>
            <Grid products={offers.products} />
          </div>
        </section>
      )}

      <section id="fitting" className="sp-wrap sp-section sp-fitting">
        <div className="sp-fitting__photo">
          <img src="/photos/fitting.webp" alt={t("A Sanad RSA technician at work beside a car")} loading="lazy" />
        </div>
        <div>
          <div className="sp-kicker">{t("Fitting by Sanad RSA")}</div>
          <h2>{t("Don't want to fit it yourself? Add fitting at checkout.")}</h2>
          <p className="sp-lead">{t("A Sanad RSA technician collects your part from the seller, checks it is the right one for your car, and fits it at your home or office.")}</p>
          <ol className="sp-steps3">
            <li>
              <span>
                <Bag size={22} />
              </span>
              <span>
                <b>{t("Order the part")}</b> {t("and tick \"Fit it for me\"")}
              </span>
            </li>
            <li>
              <span>
                <Truck size={22} />
              </span>
              <span>
                <b>{t("We collect it")}</b> {t("from the seller and check it")}
              </span>
            </li>
            <li>
              <span>
                <Wrench size={22} />
              </span>
              <span>
                <b>{t("Fitted at your door")}</b> {t("at the time you choose")}
              </span>
            </li>
          </ol>
          {batteryFee != null && (
            <div className="sp-fitting__price">
              <span>
                {t("Battery fitting")} <b>{money(batteryFee)}</b>
              </span>
              <Link className="sp-btn sp-btn--outline" to="/help#fitting">
                {t("See fitting prices")}
              </Link>
            </div>
          )}
        </div>
      </section>

      {(
        <section className="sp-wrap sp-section">
          <div className="sp-sell">
            <div>
              <h2>{t("Sell your parts on Sanad Parts")}</h2>
              <p>{t("You set the price and the stock. We bring the customers and arrange the fitting.")}</p>
            </div>
            <Link className="sp-btn sp-btn--dark sp-btn--big" to="/help#sell">
              {t("Become a seller")}
            </Link>
          </div>
        </section>
      )}
    </>
  );
}
