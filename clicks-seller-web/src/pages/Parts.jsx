import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { get, patch, post } from "../api.js";
import { useAuth } from "../auth.jsx";
import { t, tn } from "../i18n.js";
import { money, number, percent } from "../format.js";
import { Button, Empty, ErrorBox, Loading, Page, Pill, ProductStatusPill } from "../components/ui.jsx";
import { CATEGORY_LABEL, CATEGORY_ORDER, CATEGORY_PLURAL, CategoryArt, Icon, Thumb } from "../components/visuals.jsx";

const TABS = [
  { key: "", label: "All" },
  { key: "live", label: "On the shop" },
  { key: "pending", label: "Waiting for Sanad" },
  { key: "rejected", label: "Refused" },
  { key: "off", label: "Switched off" },
  { key: "draft", label: "Drafts" },
  { key: "low", label: "Running low" },
];

/** The seller's parts: what is on the shop, what waits for Sanad, the stock and the prices. */
export default function Parts() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = TABS.some((x) => x.key === params.get("status")) ? params.get("status") || "" : "";
  const category = CATEGORY_ORDER.includes(params.get("category")) ? params.get("category") : "";
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams();
      if (status) query.set("status", status);
      if (category) query.set("category", category);
      if (q.trim()) query.set("q", q.trim());
      setData(await get(`/products?${query}`));
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [status, category, q]);

  useEffect(() => {
    const id = window.setTimeout(load, q ? 250 : 0);
    return () => window.clearTimeout(id);
  }, [load, q]);

  const pick = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };

  const mine = CATEGORY_ORDER.filter((c) => !auth.seller.categories.length || auth.seller.categories.includes(c));
  const replace = (product) => setData((d) => ({ ...d, products: d.products.map((p) => (p.id === product.id ? product : p)) }));

  return (
    <Page
      title={t("Parts and stock")}
      sub={t("Prices and stock change on the shop at once. A new part, or a change to a part's name, pictures or cars, waits for Sanad to check it.")}
      actions={
        auth.isOwner ? (
          <Button kind="primary" icon="plus" onClick={() => navigate("/parts/new")}>
            {t("Add a part")}
          </Button>
        ) : null
      }
      wide
    >
      <div className="sc-toolbar">
        <div className="sc-tabs sc-tabs--scroll" role="tablist">
          {TABS.map((x) => {
            const count = x.key ? data?.counts?.[x.key] : data?.counts?.all;
            return (
              <button key={x.key || "all"} type="button" role="tab" aria-selected={status === x.key} className={`sc-tab${status === x.key ? " is-active" : ""}`} onClick={() => pick("status", x.key)}>
                {t(x.label)}
                {count ? <span className={`sc-tab-count${x.key === "rejected" || x.key === "low" ? " is-alarm" : ""}`}>{number(count)}</span> : null}
              </button>
            );
          })}
        </div>
        <label className="sc-search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Name, brand or part number")} aria-label={t("Search parts")} />
        </label>
      </div>
      {mine.length > 1 ? (
        <div className="sc-chips">
          <button type="button" className={`sc-chip${!category ? " is-active" : ""}`} onClick={() => pick("category", "")}>
            {t("Every kind")}
          </button>
          {mine.map((c) => (
            <button key={c} type="button" className={`sc-chip${category === c ? " is-active" : ""}`} onClick={() => pick("category", c)}>
              <CategoryArt category={c} size={22} />
              {t(CATEGORY_PLURAL[c])}
            </button>
          ))}
        </div>
      ) : null}
      <ErrorBox error={error} />
      {!data ? (
        <Loading />
      ) : data.products.length ? (
        <div className="sc-part-grid">
          {data.products.map((p) => (
            <PartCard key={p.id} product={p} owner={auth.isOwner} onChange={replace} onReload={load} />
          ))}
        </div>
      ) : (
        <div className="sc-card">
          <Empty icon="layers">
            {status || category || q ? t("No part matches.") : t("No parts yet.")}{" "}
            {auth.isOwner && !status && !q ? <Link to="/parts/new" className="sc-link">{t("Add your first part")}</Link> : null}
          </Empty>
        </div>
      )}
    </Page>
  );
}

function fitsText(p) {
  if (p.fitmentMode === "universal") return t("Fits every car");
  if (p.fitmentMode === "tyre_size") {
    const s = p.specs || {};
    return s.width && s.profile && s.rim ? t("Any car on {size}", { size: `${s.width}/${s.profile} R${s.rim}` }) : t("Any car on this tyre size");
  }
  return p.fits.length ? tn(p.fits.length, "Fits 1 car model", "Fits {n} car models") : t("No cars picked yet");
}

/** One part: picture, status, price and what the seller gets, the stock with − and +, and the actions. */
function PartCard({ product: p, owner, onChange, onReload }) {
  const navigate = useNavigate();
  const [stock, setStock] = useState(String(p.stock));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState(null);
  useEffect(() => setStock(String(p.stock)), [p.stock]);

  const changed = Number(stock) !== p.stock && stock !== "" && Number(stock) >= 0;
  const saveStock = async () => {
    setBusy("stock");
    setError(null);
    try {
      const res = await patch(`/products/${p.id}`, { stock: Number(stock) });
      onChange(res.product);
    } catch (err) {
      setError(err);
    } finally {
      setBusy("");
    }
  };
  const status = async (action) => {
    setBusy(action);
    setError(null);
    try {
      await post(`/products/${p.id}/status`, { action });
      onReload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy("");
    }
  };
  const step = (by) => setStock((s) => String(Math.max(0, (Number(s) || 0) + by)));
  const onSale = p.salePrice != null && p.salePrice < p.price;

  return (
    <article className={`sc-part${p.status === "off" ? " is-off" : ""}`}>
      <div className="sc-part-art">
        <Thumb photo={p.photos[0]} category={p.category} size={92} />
        <div className="sc-part-badges">
          <ProductStatusPill status={p.status} />
          {p.status === "live" && p.stock === 0 ? <Pill tone="red">{t("Out of stock")}</Pill> : p.status === "live" && p.stock <= 3 ? <Pill tone="amber">{t("Low stock")}</Pill> : null}
        </div>
      </div>
      <div className="sc-part-body">
        <div className="sc-part-name">
          <strong dir="auto">{p.name}</strong>
          <span className="sc-muted">
            {t(CATEGORY_LABEL[p.category])}
            {p.brand ? ` · ${p.brand}` : ""}
            {p.partNumber ? (
              <>
                {" · "}
                <span dir="ltr">{p.partNumber}</span>
              </>
            ) : null}
          </span>
        </div>
        {p.status === "rejected" && p.rejectReason ? (
          <div className="sc-part-reason">
            <Icon name="alert" size={15} />
            <span>
              {t("Sanad's reason")}: <bdi>{p.rejectReason}</bdi>
            </span>
          </div>
        ) : null}
        <div className="sc-part-price">
          <div>
            <span className="sc-muted">{t("Customer pays")}</span>
            <strong>
              {money(p.customerPays)} {onSale ? <s className="sc-muted">{money(p.price)}</s> : null}
            </strong>
          </div>
          <div>
            <span className="sc-muted">{t("You get")}</span>
            <strong>{money(p.youGet)}</strong>
            <span className="sc-tiny">{t("after Sanad's {pct}", { pct: percent(p.sharePct) })}</span>
          </div>
        </div>
        <div className="sc-part-meta">
          <span>
            <Icon name="car" size={14} /> {fitsText(p)}
          </span>
          <span>
            <Icon name="cart" size={14} /> {t("{n} sold", { n: number(p.soldCount) })}
          </span>
          {p.warrantyMonths ? (
            <span>
              <Icon name="shield" size={14} /> {t("{n}-month warranty", { n: number(p.warrantyMonths) })}
            </span>
          ) : null}
        </div>
        <div className="sc-stock">
          <span className="sc-stock-label">{t("Stock")}</span>
          <div className="sc-stepper">
            <button type="button" aria-label={t("One less")} onClick={() => step(-1)}>
              <Icon name="minus" size={16} />
            </button>
            <input type="number" min="0" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} aria-label={t("Stock")} />
            <button type="button" aria-label={t("One more")} onClick={() => step(1)}>
              <Icon name="plus" size={16} />
            </button>
          </div>
          {changed ? (
            <Button kind="primary" className="sc-btn--small" busy={busy === "stock"} onClick={saveStock}>
              {t("Save")}
            </Button>
          ) : null}
        </div>
        <ErrorBox error={error} />
        {owner ? (
          <div className="sc-part-actions">
            <Button kind="ghost" icon="edit" className="sc-btn--small" onClick={() => navigate(`/parts/${p.id}`)}>
              {t("Edit")}
            </Button>
            {["draft", "rejected"].includes(p.status) ? (
              <Button kind="secondary" icon="send" className="sc-btn--small" busy={busy === "submit"} onClick={() => status("submit")}>
                {t("Send to Sanad")}
              </Button>
            ) : null}
            {["live", "pending"].includes(p.status) ? (
              <Button kind="ghost" icon="power" className="sc-btn--small" busy={busy === "off"} onClick={() => status("off")}>
                {t("Switch off")}
              </Button>
            ) : null}
            {p.status === "off" ? (
              <Button kind="secondary" icon="power" className="sc-btn--small" busy={busy === "on"} onClick={() => status("on")}>
                {t("Switch on")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
