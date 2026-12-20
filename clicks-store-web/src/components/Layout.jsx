// The frame around every page: the dark strip, the header with search, the
// garage and the cart, the category menu, and the footer.
import React, { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { otherLangLabel, switchLang, t, isArabic } from "../i18n.js";
import { money } from "../format.js";
import { useShop, carShort } from "../shop.jsx";
import { CATEGORIES, categoryName } from "../catalog.js";
import { Bag, Car, Logo, Search, User, Check, Close } from "./Icons.jsx";
import CarPicker from "./CarPicker.jsx";
import Modal from "./Modal.jsx";

export function Brand({ size = 36, light = false }) {
  return (
    <span className={`sp-brand${light ? " sp-brand--light" : ""}`}>
      <Logo size={size} />
      {isArabic ? (
        <span>
          سند <span className="sp-brand__thin">لقطع الغيار</span>
        </span>
      ) : (
        <span>
          Sanad <span className="sp-brand__thin">Parts</span>
        </span>
      )}
    </span>
  );
}

function SearchBox() {
  const navigate = useNavigate();
  const location = useLocation();
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get("q") || "");
  useEffect(() => {
    if (location.pathname !== "/search") setQ("");
  }, [location.pathname]);
  return (
    <form
      className="sp-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const text = q.trim();
        if (text) navigate(`/search?q=${encodeURIComponent(text)}`);
      }}
    >
      <label htmlFor="sp-q" className="sp-hide">
        {t("Search")}
      </label>
      <input id="sp-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search batteries, tyres, part numbers…")} enterKeyHint="search" />
      <button type="submit" aria-label={t("Search")}>
        <Search size={22} />
      </button>
    </form>
  );
}

function AddedNotice() {
  const { notice, setNotice } = useShop();
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice, setNotice]);
  if (!notice) return null;
  return (
    <div className="sp-toast" role="status">
      <span className="sp-toast__tick">
        <Check size={16} />
      </span>
      <span className="sp-toast__text">
        <b>{t("Added to your cart")}</b>
        <span dir="auto">{isArabic && notice.nameAr ? notice.nameAr : notice.name}</span>
      </span>
      <Link className="sp-toast__go" to="/cart" onClick={() => setNotice(null)}>
        {t("View cart")}
      </Link>
      <button type="button" className="sp-toast__x" aria-label={t("Close")} onClick={() => setNotice(null)}>
        <Close size={18} />
      </button>
    </div>
  );
}

export function GarageModal({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title={t("My garage")}>
      <p className="sp-muted sp-mt0">{t("Pick your car once. Every page then shows only the parts that fit it.")}</p>
      <CarPicker compact onDone={onClose} />
    </Modal>
  );
}

export default function Layout({ children }) {
  const { garage, totals, session } = useShop();
  const [garageOpen, setGarageOpen] = useState(false);
  const [tyreOpen, setTyreOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    const open = () => setGarageOpen(true);
    const openTyre = () => setTyreOpen(true);
    window.addEventListener("sanad-parts-pick-car", open);
    window.addEventListener("sanad-parts-pick-tyre", openTyre);
    return () => {
      window.removeEventListener("sanad-parts-pick-car", open);
      window.removeEventListener("sanad-parts-pick-tyre", openTyre);
    };
  }, []);

  return (
    <div className="sp-page">
      <a className="sp-skip" href="#main">
        {t("Skip to the page")}
      </a>
      <div className="sp-strip">
        <div className="sp-wrap sp-strip__in">
          <span className="sp-strip__promise">{t("Delivery across Doha · Fitting at your door by Sanad RSA technicians")}</span>
          <span className="sp-strip__links">
            <Link to="/orders">{t("Track an order")}</Link>
            <Link to="/help#sell">{t("Sell on Sanad Parts")}</Link>
            <button type="button" className="sp-linkbtn" lang={isArabic ? "en" : "ar"} onClick={switchLang}>
              {otherLangLabel}
            </button>
          </span>
        </div>
      </div>

      <header className="sp-header">
        <div className="sp-wrap sp-header__in">
          <Link to="/" className="sp-header__brand" aria-label={t("Sanad Parts home")}>
            <Brand />
          </Link>
          <SearchBox />
          <button type="button" className="sp-headbtn sp-headbtn--garage" onClick={() => setGarageOpen(true)}>
            <Car size={26} />
            <span className="sp-headbtn__two">
              <span className="sp-headbtn__small">{t("My garage")}</span>
              <b dir="auto">{garage ? carShort(garage) : t("Add your car")}</b>
            </span>
          </button>
          <Link to="/orders" className="sp-headbtn sp-headbtn--user">
            <User size={24} />
            <b>{session ? t("My orders") : t("Sign in")}</b>
          </Link>
          <Link to="/cart" className="sp-headbtn sp-headbtn--cart" aria-label={t("Cart, {n} items", { n: totals.count })}>
            <span className="sp-cartico">
              <Bag size={26} />
              {totals.count > 0 && <span className="sp-cartico__n">{totals.count > 9 ? "9+" : totals.count}</span>}
            </span>
            <b>{totals.count > 0 ? money(totals.parts) : t("Cart")}</b>
          </Link>
        </div>
        <nav className="sp-wrap sp-nav" aria-label={t("Categories")}>
          {CATEGORIES.map((c) => (
            <NavLink key={c} to={`/c/${c}`}>
              {categoryName(c)}
            </NavLink>
          ))}
          <NavLink to="/offers" className="sp-nav__offers">
            {t("Offers")}
          </NavLink>
          <NavLink to="/help">{t("How it works")}</NavLink>
        </nav>
      </header>

      <main id="main" tabIndex={-1}>
        {children}
      </main>

      <Footer />
      <AddedNotice />
      <GarageModal open={garageOpen} onClose={() => setGarageOpen(false)} />
      <Modal open={tyreOpen} onClose={() => setTyreOpen(false)} title={t("Tyre size")}>
        <CarPicker compact startWith="tyre" onDone={() => setTyreOpen(false)} />
      </Modal>
    </div>
  );
}

export function Footer() {
  const { meta } = useShop();
  const store = meta?.store || {};
  return (
    <footer className="sp-footer">
      <div className="sp-wrap">
        <div className="sp-footer__grid">
          <div>
            <Brand size={32} light />
            <p className="sp-footer__line">{t("Car parts from trusted sellers, fitted by Sanad RSA.")}</p>
          </div>
          <div>
            <b>{t("Shop")}</b>
            {CATEGORIES.map((c) => (
              <Link key={c} to={`/c/${c}`}>
                {categoryName(c)}
              </Link>
            ))}
            <Link to="/offers">{t("Offers")}</Link>
          </div>
          <div>
            <b>{t("Help")}</b>
            <Link to="/orders">{t("Track an order")}</Link>
            <Link to="/help#delivery">{t("Delivery and fitting")}</Link>
            <Link to="/help#returns">{t("Returns")}</Link>
            <Link to="/help#warranty">{t("Warranty claims")}</Link>
            <Link to="/help#contact">{t("Contact us")}</Link>
          </div>
          <div>
            <b>{t("Company")}</b>
            <Link to="/help#sell">{t("Sell on Sanad Parts")}</Link>
            <a href="https://clicks.qa">{t("Roadside help by Sanad RSA")}</a>
            <Link to="/help#terms">{t("Terms")}</Link>
            <Link to="/help#privacy">{t("Privacy")}</Link>
          </div>
          <div>
            <b>{t("Pay with")}</b>
            <div className="sp-footer__pay">
              <span>{t("Pay on delivery")}</span>
              <span>{t("Pay when fitted")}</span>
            </div>
          </div>
        </div>
        <div className="sp-footer__legal">
          <span>
            {[store.licenceNumber && t("E-commerce licence no. {n}", { n: store.licenceNumber }), store.commercialRegistration && t("Commercial registration {n}", { n: store.commercialRegistration })]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span>{t("© {year} Sanad RSA", { year: new Date().getFullYear() })}</span>
        </div>
      </div>
    </footer>
  );
}
