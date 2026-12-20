// A list of parts: one kind (/c/battery), the offers, a search, or
// everything that fits the garage car (/all). Filters on the side, sort on
// top, and only the parts that fit the car in the garage.
import React, { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { t, isolate } from "../i18n.js";
import { api, errorText } from "../api.js";
import { number } from "../format.js";
import { useShop, carQuery, carLong } from "../shop.jsx";
import { useSeo } from "../seo.js";
import { categoryName, categoryTitle, foundText, isCategory } from "../catalog.js";
import ProductCard from "../components/ProductCard.jsx";
import { Car, Filter, Close } from "../components/Icons.jsx";
import NotFound from "./NotFound.jsx";

const PAGE = 24;
const SORTS = [
  ["match", "Best match"],
  ["price", "Price, low to high"],
  ["price_desc", "Price, high to low"],
  ["popular", "Most popular"],
  ["new", "Newest"],
];

const DESCRIPTIONS = {
  battery: "Car batteries that fit your car, from trusted sellers in Qatar. Delivered, or fitted at your door by a Sanad RSA technician who takes the old battery away.",
  tyre: "Tyres by size from trusted sellers in Qatar. Delivered, or fitted at your door by Sanad RSA technicians.",
  oil: "Engine oil from trusted sellers in Qatar. Delivered, or an oil change at your door by Sanad RSA technicians.",
  part: "Spare parts that fit your car, from trusted sellers in Qatar, delivered to your door.",
};

export default function List({ kind = "category" }) {
  const { category } = useParams();
  const [params, setParams] = useSearchParams();
  const { garage } = useShop();
  const [data, setData] = useState(null);
  const [more, setMore] = useState([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const cat = kind === "category" ? category : undefined;
  const q = kind === "search" ? params.get("q") || "" : "";
  const sort = params.get("sort") || "match";
  const brand = params.get("brand") || "";
  const fitting = params.get("fitting") === "1";
  const sale = kind === "offers" || params.get("sale") === "1";
  const quality = params.get("quality") || "";
  const tyre = params.get("tyre") || "";
  // Tyres go by size: the car's own list would hide tyres that fit it.
  const useCar = cat !== "tyre" && garage;
  const brands = useMemo(() => brand.split(",").filter(Boolean), [brand]);

  const query = useMemo(
    () => ({
      category: cat,
      q: q || undefined,
      sort,
      brand: brand || undefined,
      fitting: fitting ? 1 : undefined,
      sale: sale ? 1 : undefined,
      quality: quality || undefined,
      tyre: tyre || undefined,
      ...(useCar ? carQuery(garage) : {}),
      limit: PAGE,
    }),
    [cat, q, sort, brand, fitting, sale, quality, tyre, useCar, garage]
  );
  const key = JSON.stringify(query);

  useEffect(() => {
    let live = true;
    setData(null);
    setMore([]);
    setPage(1);
    setError(null);
    api
      .products(query)
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const heading =
    kind === "offers" ? t("This week's offers") : kind === "search" ? t("Results for {q}", { q: isolate(q) }) : kind === "all" ? t("Parts for your car") : categoryTitle(cat);

  useSeo({
    title: kind === "category" ? t("{name} in Qatar, delivered and fitted", { name: categoryTitle(cat) }) : heading,
    description: kind === "category" ? t(DESCRIPTIONS[cat] || DESCRIPTIONS.part) : undefined,
    noindex: kind === "search" || kind === "all",
  });

  if (kind === "category" && !isCategory(cat)) return <NotFound />;

  function set(name, value) {
    const next = new URLSearchParams(params);
    if (value === "" || value == null || value === false) next.delete(name);
    else next.set(name, value);
    setParams(next, { replace: true });
  }

  function toggleBrand(name) {
    const list = brands.includes(name) ? brands.filter((b) => b !== name) : [...brands, name];
    set("brand", list.join(","));
  }

  async function showMore() {
    const next = page + 1;
    try {
      const r = await api.products({ ...query, page: next });
      setMore((m) => [...m, ...r.products]);
      setPage(next);
    } catch (e) {
      setError(e);
    }
  }

  const products = data ? [...data.products, ...more] : [];
  const anyFilter = brands.length || fitting || quality || (sale && kind !== "offers") || tyre;

  const filters = (
    <div className="sp-filters__in">
      <div className="sp-filters__head">
        <b>{t("Filters")}</b>
        {anyFilter ? (
          <button type="button" className="sp-linkbtn" onClick={() => setParams(new URLSearchParams(q ? { q } : {}), { replace: true })}>
            {t("Clear all")}
          </button>
        ) : null}
        <button type="button" className="sp-iconbtn sp-filters__x" aria-label={t("Close")} onClick={() => setFiltersOpen(false)}>
          <Close size={20} />
        </button>
      </div>
      <fieldset>
        <legend>{t("Fitting")}</legend>
        <label className="sp-check">
          <input type="checkbox" checked={fitting} onChange={(e) => set("fitting", e.target.checked ? "1" : "")} />
          {t("Fitting by Sanad RSA")}
        </label>
      </fieldset>
      {kind !== "offers" && (
        <fieldset>
          <legend>{t("Price")}</legend>
          <label className="sp-check">
            <input type="checkbox" checked={sale} onChange={(e) => set("sale", e.target.checked ? "1" : "")} />
            {t("On offer")}
          </label>
        </fieldset>
      )}
      <fieldset>
        <legend>{t("Quality")}</legend>
        {[
          ["", "Any"],
          ["original", "Original or equal"],
          ["standard", "Standard"],
        ].map(([v, label]) => (
          <label className="sp-check" key={v || "any"}>
            <input type="radio" name="quality" checked={quality === v} onChange={() => set("quality", v)} />
            {t(label)}
          </label>
        ))}
      </fieldset>
      {data?.brands?.length > 0 && (
        <fieldset>
          <legend>{t("Brand")}</legend>
          {data.brands.map((b) => (
            <label className="sp-check" key={b.name}>
              <input type="checkbox" checked={brands.includes(b.name)} onChange={() => toggleBrand(b.name)} />
              <span dir="auto">{b.name}</span>
              <span className="sp-check__n">{number(b.count)}</span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );

  return (
    <div className="sp-wrap sp-list">
      <nav className="sp-crumbs" aria-label={t("You are here")}>
        <Link to="/">{t("Home")}</Link>
        <span aria-hidden="true">›</span>
        <span>{kind === "category" ? categoryName(cat) : heading}</span>
      </nav>

      <div className="sp-list__top">
        <div>
          <h1 dir="auto">{heading}</h1>
          {data && (
            <p className="sp-muted sp-mt0">
              {foundText({ category: cat, total: data.total, sellers: data.sellerCount, withCar: Boolean(useCar) })}
            </p>
          )}
        </div>
        <div className="sp-list__tools">
          <button type="button" className="sp-btn sp-btn--outline sp-filters__open" onClick={() => setFiltersOpen(true)}>
            <Filter size={20} />
            {t("Filters")}
            {anyFilter ? <span className="sp-dot" /> : null}
          </button>
          <label className="sp-sort">
            <span>{t("Sort by")}</span>
            <select value={sort} onChange={(e) => set("sort", e.target.value)}>
              {SORTS.map(([v, label]) => (
                <option key={v} value={v}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {cat === "tyre" ? (
        <div className="sp-carbar">
          <Car size={22} />
          {tyre ? (
            <span>
              {t("Showing tyres in size")} <b dir="ltr">{tyre.replace(/R/i, " R")}</b>
            </span>
          ) : (
            <span>{t("Pick your tyre size to see only tyres that fit.")}</span>
          )}
          <button type="button" className="sp-linkbtn" onClick={() => window.dispatchEvent(new CustomEvent("sanad-parts-pick-tyre"))}>
            {tyre ? t("Change size") : t("Pick tyre size")}
          </button>
          {tyre && (
            <button type="button" className="sp-linkbtn" onClick={() => set("tyre", "")}>
              {t("All sizes")}
            </button>
          )}
        </div>
      ) : (
        <div className="sp-carbar">
          <Car size={22} />
          {garage ? (
            <span>
              {t("Showing only parts that fit your")} <b dir="auto">{carLong(garage)}</b>
            </span>
          ) : (
            <span>{t("Pick your car to see only the parts that fit it.")}</span>
          )}
          <button type="button" className="sp-linkbtn" onClick={() => window.dispatchEvent(new Event("sanad-parts-pick-car"))}>
            {garage ? t("Change car") : t("Pick my car")}
          </button>
        </div>
      )}

      <div className="sp-list__body">
        <aside className={`sp-filters${filtersOpen ? " is-open" : ""}`} aria-label={t("Filters")}>
          {filters}
          <button type="button" className="sp-btn sp-btn--dark sp-btn--block sp-filters__done" onClick={() => setFiltersOpen(false)}>
            {data ? t("Show {n} parts", { n: data.total }) : t("Show parts")}
          </button>
        </aside>

        <div className="sp-list__main">
          {error && <div className="sp-alert">{errorText(error)}</div>}
          {!data && !error ? (
            <div className="sp-grid sp-grid--loading" aria-busy="true">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="sp-card sp-card--ghost" />
              ))}
            </div>
          ) : products.length ? (
            <>
              <div className="sp-grid">
                {products.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              <div className="sp-list__more">
                <span className="sp-muted">{t("Showing {n} of {total}", { n: products.length, total: data.total })}</span>
                {products.length < data.total && (
                  <button type="button" className="sp-btn sp-btn--outline" onClick={showMore}>
                    {t("Show more")}
                  </button>
                )}
              </div>
            </>
          ) : data ? (
            <div className="sp-empty">
              <h2>{useCar ? t("Nothing here fits your car yet") : t("Nothing found")}</h2>
              <p className="sp-muted">{t("Sellers are adding parts every day. Try fewer filters, or another kind of part.")}</p>
              <div className="sp-empty__btns">
                {anyFilter ? (
                  <button type="button" className="sp-btn sp-btn--outline" onClick={() => setParams(new URLSearchParams(q ? { q } : {}), { replace: true })}>
                    {t("Clear filters")}
                  </button>
                ) : null}
                <Link className="sp-btn sp-btn--dark" to="/">
                  {t("Back to the shop")}
                </Link>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
