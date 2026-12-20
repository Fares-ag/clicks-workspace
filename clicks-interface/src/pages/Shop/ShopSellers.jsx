import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGetShopSellersQuery, useCreateShopSellerMutation } from "../../store/shopApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { ShopPage, Loading, Empty, Modal, Field, Pill, pct, money, CATEGORY_LABEL, SELLER_STATUS_LABEL, STANDING_LABEL, errorText } from "./shopShared.jsx";
import { Avatar, CategoryChips, CategoryArt, Meter, Icon } from "./shopVisuals.jsx";

const STATUS_TONE = { new: "blue", active: "green", paused: "muted" };
const STANDING_TONE = { good: "green", watch: "amber", new: "blue", paused: "muted" };
const CATEGORIES = ["battery", "tyre", "oil", "part"];

/** One seller as a card: who they are, what they sell, how they are doing. */
function SellerCard({ s, onOpen }) {
  const perf = s.performance;
  return (
    <div className="shop-tile" onClick={onOpen}>
      <div className="shop-tile-top">
        <div className="shop-tile-head">
          <Avatar name={s.name} logo={s.logo} size={48} />
          <div>
            <div className="biz-name">{s.name}</div>
            <div className="biz-muted">{s.nameAr || s.contactPerson || ""}</div>
          </div>
        </div>
        <Pill tone={STATUS_TONE[s.status] || "muted"}>{SELLER_STATUS_LABEL[s.status] || s.status}</Pill>
      </div>
      <CategoryChips categories={s.categories} size={22} />
      <div className="shop-tile-stats">
        <div className="shop-tile-stat">
          <strong>{s.products.live}</strong>
          parts live
          {s.products.pending ? <em>{s.products.pending} waiting</em> : null}
        </div>
        <div className="shop-tile-stat">
          <strong>{s.orders}</strong>
          orders
          {perf ? <em>{pct(perf.sharePct)} of the shop</em> : null}
        </div>
        <div className="shop-tile-stat">
          <strong>{s.commissionPct == null ? "By category" : pct(s.commissionPct)}</strong>
          our share
        </div>
      </div>
      <div className="shop-tile-meter">
        <span className="shop-kv-ico">
          <Icon name="clock" size={14} /> Ready on time
        </span>
        {perf?.onTimePct == null ? <span className="biz-muted">None yet</span> : <Meter value={perf.onTimePct} label={pct(perf.onTimePct)} />}
        {perf ? <Pill tone={STANDING_TONE[perf.standing] || "muted"}>{STANDING_LABEL[perf.standing] || perf.standing}</Pill> : null}
      </div>
      <div className="shop-tile-foot" style={{ borderTop: "none", paddingTop: 0 }}>
        <span className="shop-kv-ico">
          <Icon name="phone" size={14} /> {s.phone || "—"}
        </span>
        <span className="shop-kv-ico">
          <Icon name="truck" size={14} /> {s.hasCourier ? "Own courier" : "No courier"}
        </span>
        {perf?.sales ? <span>Sales {money(perf.sales)}</span> : null}
      </div>
    </div>
  );
}

export function SellerForm({ initial, onSubmit, saving, error, submitLabel = "Save", onCancel }) {
  const [form, setForm] = useState(
    initial || { name: "", nameAr: "", contactPerson: "", phone: "", email: "", addressText: "", hasCourier: true, categories: ["battery"], commissionPct: "", autoApprove: false, notes: "" }
  );
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const toggleCat = (c) => setForm({ ...form, categories: form.categories.includes(c) ? form.categories.filter((x) => x !== c) : [...form.categories, c] });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          name: form.name,
          nameAr: form.nameAr,
          contactPerson: form.contactPerson,
          phone: form.phone,
          email: form.email,
          address: { text: form.addressText },
          hasCourier: form.hasCourier,
          categories: form.categories,
          commissionPct: form.commissionPct === "" ? null : Number(form.commissionPct),
          autoApprove: form.autoApprove,
          notes: form.notes,
          ...(form.status ? { status: form.status } : {}),
        });
      }}
    >
      <div className="biz-form-grid">
        <Field label="Name">
          <input type="text" value={form.name} onChange={set("name")} required />
        </Field>
        <Field label="Name in Arabic">
          <input type="text" value={form.nameAr} onChange={set("nameAr")} dir="rtl" />
        </Field>
        <Field label="Contact person">
          <input type="text" value={form.contactPerson} onChange={set("contactPerson")} />
        </Field>
        <Field label="Phone">
          <input type="tel" value={form.phone} onChange={set("phone")} />
        </Field>
        <Field label="Email">
          <input type="email" value={form.email} onChange={set("email")} />
        </Field>
        <Field label="Our share" hint="Leave empty to use the category's share from Settings.">
          <input type="number" min="0" max="100" step="0.5" value={form.commissionPct} onChange={set("commissionPct")} placeholder="Settings" />
        </Field>
        <Field label="Pickup address" full hint="Where the technician collects the part.">
          <input type="text" value={form.addressText} onChange={set("addressText")} />
        </Field>
        <Field label="Sells" full>
          <div className="shop-filters">
            {CATEGORIES.map((c) => (
              <button key={c} type="button" className={`shop-chip${form.categories.includes(c) ? " is-active" : ""}`} onClick={() => toggleCat(c)}>
                {CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        </Field>
        <div className="biz-field">
          <label className="shop-toggle">
            <input type="checkbox" checked={form.hasCourier} onChange={set("hasCourier")} /> Has its own courier (delivery-only orders)
          </label>
        </div>
        <div className="biz-field">
          <label className="shop-toggle">
            <input type="checkbox" checked={form.autoApprove} onChange={set("autoApprove")} /> Its new parts go live without approval
          </label>
        </div>
        {initial ? (
          <Field label="Status" hint="Paused hides every part of this seller from the store.">
            <select value={form.status || "active"} onChange={set("status")}>
              <option value="new">New</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
            </select>
          </Field>
        ) : null}
        <Field label="Notes" full>
          <textarea value={form.notes} onChange={set("notes")} />
        </Field>
      </div>
      {error ? <div className="biz-error">{error}</div> : null}
      <div className="biz-actions">
        <button type="submit" className="biz-btn-primary" disabled={saving}>
          {saving ? "Saving…" : submitLabel}
        </button>
        {onCancel ? (
          <button type="button" className="biz-btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}

export default function ShopSellers() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const q = useDebouncedValue(search, 400);
  const { data, isLoading, error } = useGetShopSellersQuery({ q: q.trim(), status });
  const [create, { isLoading: saving }] = useCreateShopSellerMutation();
  const [adding, setAdding] = useState(false);
  const [addErr, setAddErr] = useState("");
  const [layout, setLayout] = useState(() => localStorage.getItem("shop.sellers.layout") || "cards");
  const pickLayout = (l) => {
    setLayout(l);
    localStorage.setItem("shop.sellers.layout", l);
  };

  const sellers = data?.sellers || [];

  const onCreate = async (body) => {
    setAddErr("");
    try {
      const res = await create(body).unwrap();
      setAdding(false);
      navigate(`/shop/sellers/${res.seller.id}`);
    } catch (e) {
      setAddErr(errorText(e));
    }
  };

  return (
    <ShopPage
      title="Sellers"
      sub="The companies whose parts are on the shop."
      active="sellers"
      actions={
        <>
          <div className="biz-search">
            <img src="/icons/Search.svg" alt="" width={16} height={16} />
            <input type="text" placeholder="Search sellers" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="biz-filter">
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="new">New</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
            </select>
          </div>
          <button type="button" className="biz-add-btn" onClick={() => setAdding(true)}>
            <span>+</span>
            Add seller
          </button>
        </>
      }
    >
      <div className="shop-filters">
        <span className="biz-muted">
          {sellers.length} seller{sellers.length === 1 ? "" : "s"}
        </span>
        <div className="shop-view-toggle" role="group" aria-label="Layout">
          <button type="button" className={layout === "cards" ? "is-active" : ""} onClick={() => pickLayout("cards")}>
            <Icon name="grid" size={14} /> Cards
          </button>
          <button type="button" className={layout === "list" ? "is-active" : ""} onClick={() => pickLayout("list")}>
            <Icon name="list" size={14} /> List
          </button>
        </div>
      </div>

      {layout === "cards" && !isLoading && !error && sellers.length ? (
        <div className="shop-grid">
          {sellers.map((s) => (
            <SellerCard key={s.id} s={s} onOpen={() => navigate(`/shop/sellers/${s.id}`)} />
          ))}
        </div>
      ) : null}

      {layout === "list" || isLoading || error || !sellers.length ? (
      <div className="biz-table-wrap">
        {isLoading ? (
          <Loading>Loading sellers…</Loading>
        ) : error ? (
          <Empty>{errorText(error)}</Empty>
        ) : sellers.length === 0 ? (
          <Empty>No sellers yet. Add the first one with the button above.</Empty>
        ) : (
          <table className="biz-table responsive-table">
            <thead>
              <tr>
                <th>Seller</th>
                <th>Contact</th>
                <th>Sells</th>
                <th>Our share</th>
                <th>Parts</th>
                <th>Orders</th>
                <th>Courier</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {sellers.map((s) => (
                <tr key={s.id} onClick={() => navigate(`/shop/sellers/${s.id}`)}>
                  <td data-label="Seller">
                    <div className="shop-who">
                      <Avatar name={s.name} logo={s.logo} size={36} />
                      <div>
                        <div className="biz-name">{s.name}</div>
                        {s.nameAr ? <div className="biz-muted">{s.nameAr}</div> : null}
                      </div>
                    </div>
                  </td>
                  <td data-label="Contact">
                    <div>{s.phone || "—"}</div>
                    <div className="biz-muted">{s.contactPerson || s.email || ""}</div>
                  </td>
                  <td data-label="Sells">
                    <span className="shop-cat-chips" title={s.categories.map((c) => CATEGORY_LABEL[c] || c).join(", ")}>
                      {CATEGORIES.filter((c) => s.categories.includes(c)).map((c) => (
                        <CategoryArt key={c} category={c} size={28} />
                      ))}
                    </span>
                  </td>
                  <td data-label="Our share">{s.commissionPct == null ? <span className="biz-muted">Settings</span> : pct(s.commissionPct)}</td>
                  <td data-label="Parts">
                    {s.products.live} live
                    {s.products.pending ? <div className="biz-muted">{s.products.pending} waiting</div> : null}
                  </td>
                  <td data-label="Orders">{s.orders}</td>
                  <td data-label="Courier">{s.hasCourier ? "Yes" : "No"}</td>
                  <td data-label="Status">
                    <Pill tone={STATUS_TONE[s.status] || "muted"}>{SELLER_STATUS_LABEL[s.status] || s.status}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      ) : null}

      {adding ? (
        <Modal title="Add a seller" onClose={() => setAdding(false)} width={640}>
          <SellerForm onSubmit={onCreate} saving={saving} error={addErr} submitLabel="Add seller" onCancel={() => setAdding(false)} />
        </Modal>
      ) : null}
    </ShopPage>
  );
}
