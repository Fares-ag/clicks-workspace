import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  useGetShopProductsQuery,
  useGetShopSellersQuery,
  useGetShopCarsQuery,
  useCreateShopProductMutation,
  useUpdateShopProductMutation,
  useSetShopProductStatusMutation,
  useCheckShopSheetMutation,
} from "../../store/shopApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { ShopPage, Loading, Empty, Modal, Field, Pill, money, when, CATEGORY_LABEL, CATEGORY_ONE, PRODUCT_STATUS_LABEL, PRODUCT_STATUS_TONE, errorText } from "./shopShared.jsx";
import { Thumb, CategoryArt, Icon, CATEGORY_TINT } from "./shopVisuals.jsx";

const CATEGORIES = ["battery", "tyre", "oil", "part"];

function fitsText(p) {
  return p.fitmentMode === "universal" ? "Every car" : p.fitmentMode === "tyre_size" ? "By tyre size" : `${p.fits.length} car${p.fits.length === 1 ? "" : "s"}`;
}

/** The approve / refuse / hide / show buttons for one part. */
function RowActions({ p, act, onReject }) {
  return (
    <div className="shop-row-actions">
      {p.status === "pending" || p.status === "draft" ? (
        <button type="button" className="shop-btn-small is-primary" onClick={() => act(p, "approve")}>
          Approve
        </button>
      ) : null}
      {p.status === "pending" ? (
        <button type="button" className="shop-btn-small is-danger" onClick={() => onReject(p)}>
          Refuse
        </button>
      ) : null}
      {p.status === "live" ? (
        <button type="button" className="shop-btn-small" onClick={() => act(p, "off")}>
          Hide
        </button>
      ) : null}
      {p.status === "off" || p.status === "rejected" ? (
        <button type="button" className="shop-btn-small" onClick={() => act(p, "on")}>
          Show
        </button>
      ) : null}
    </div>
  );
}

/** One part as a card: picture, name, price, stock and the buttons. */
function ProductCard({ p, sellerName, onOpen, act, onReject }) {
  const photo = p.photos?.[0];
  return (
    <div className="shop-tile" onClick={onOpen}>
      <div className={`shop-tile-art${photo ? " shop-tile-art--photo" : ""}`} style={photo ? undefined : { background: CATEGORY_TINT[p.category] }}>
        {photo ? <img src={photo} alt="" /> : <CategoryArt category={p.category} size={84} />}
        <span className="shop-tile-badges">
          <Pill tone={PRODUCT_STATUS_TONE[p.status]}>{PRODUCT_STATUS_LABEL[p.status]}</Pill>
          {p.stock <= 0 ? <Pill tone="red">Out of stock</Pill> : p.stock <= 3 ? <Pill tone="amber">Low stock</Pill> : null}
        </span>
      </div>
      <div>
        <div className="biz-name">{p.name}</div>
        <div className="shop-tile-meta">
          {CATEGORY_ONE[p.category]}
          {p.brand ? ` · ${p.brand}` : ""}
          {p.partNumber ? ` · ${p.partNumber}` : ""}
        </div>
      </div>
      <div className="shop-tile-price">
        {p.salePrice != null ? (
          <>
            <span className="now">{money(p.salePrice)}</span>
            <span className="was">{money(p.price)}</span>
          </>
        ) : (
          money(p.price)
        )}
      </div>
      <div className="shop-tile-stats">
        <div className="shop-tile-stat">
          <strong>{p.stock}</strong>
          in stock
        </div>
        <div className="shop-tile-stat">
          <strong>{p.soldCount || 0}</strong>
          sold
        </div>
        <div className="shop-tile-stat">
          <strong>{p.warrantyMonths ? `${p.warrantyMonths} mo` : "—"}</strong>
          warranty
        </div>
      </div>
      <div className="shop-tile-foot">
        <span className="shop-kv-ico">
          <Icon name="store" size={14} /> {sellerName}
        </span>
        <span className="shop-kv-ico">
          <Icon name="car" size={14} /> {fitsText(p)}
          {p.excluded?.length ? ` · ${p.excluded.length} excluded` : ""}
          {p.unmatchedRows?.length ? ` · ${p.unmatchedRows.length} rows to fix` : ""}
        </span>
      </div>
      {p.rejectReason ? <div className="shop-warn">{p.rejectReason}</div> : null}
      <div onClick={(e) => e.stopPropagation()}>
        <RowActions p={p} act={act} onReject={onReject} />
      </div>
    </div>
  );
}
const SPEC_HINT = {
  battery: "Ampere-hours, cold cranking amps, size group, terminal side.",
  tyre: "Width, profile and rim: 265 / 65 / R17. Speed and load rating.",
  oil: "Grade (5W-30), litres, API spec.",
  part: "Anything a buyer checks: side, position, material.",
};

const EMPTY = {
  seller_id: "",
  category: "battery",
  name: "",
  nameAr: "",
  brand: "",
  partNumber: "",
  quality: "standard",
  warrantyMonths: 12,
  price: "",
  salePrice: "",
  stock: 1,
  description: "",
  specsText: "",
  fitmentMode: "cars",
  fits: [],
  sheet: "",
  status: "live",
};

function specsToText(specs) {
  return Object.entries(specs || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

function textToSpecs(text) {
  const out = {};
  for (const line of String(text || "").split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx < 1) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k && v) out[k] = v;
  }
  return out;
}

function ProductForm({ initial, sellers, cars, onSubmit, saving, error, onCancel, isEdit }) {
  const [form, setForm] = useState(initial);
  const [checkSheet, { data: checked, isLoading: checking, reset }] = useCheckShopSheetMutation();
  const [pick, setPick] = useState({ makeId: "", modelId: "", yearFrom: "", yearTo: "" });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const makes = cars?.makes || [];
  const pickMake = makes.find((m) => m.id === pick.makeId);

  const addFit = () => {
    if (!pick.makeId || !pick.modelId) return;
    const model = pickMake.models.find((m) => m.id === pick.modelId);
    const row = {
      makeId: pick.makeId,
      modelId: pick.modelId,
      makeName: pickMake.name,
      modelName: model?.name || "",
      yearFrom: pick.yearFrom ? Number(pick.yearFrom) : null,
      yearTo: pick.yearTo ? Number(pick.yearTo) : null,
    };
    setForm({ ...form, fits: [...form.fits, row] });
    setPick({ ...pick, modelId: "", yearFrom: "", yearTo: "" });
  };

  const submit = (e) => {
    e.preventDefault();
    const body = {
      category: form.category,
      name: form.name,
      nameAr: form.nameAr,
      brand: form.brand,
      partNumber: form.partNumber,
      quality: form.quality,
      warrantyMonths: Number(form.warrantyMonths) || 0,
      price: Number(form.price),
      salePrice: form.salePrice === "" ? null : Number(form.salePrice),
      stock: Number(form.stock) || 0,
      description: form.description,
      specs: textToSpecs(form.specsText),
      fitmentMode: form.fitmentMode,
    };
    if (form.fitmentMode === "cars") {
      body.fits = form.fits.map(({ makeId, modelId, makeName, modelName, yearFrom, yearTo }) => ({ makeId, modelId, makeName, modelName, yearFrom, yearTo }));
      if (form.sheet.trim()) body.sheet = form.sheet;
    }
    if (!isEdit) {
      body.seller_id = form.seller_id;
      body.status = form.status;
    }
    onSubmit(body);
  };

  return (
    <form onSubmit={submit}>
      <div className="biz-form-grid">
        {!isEdit ? (
          <Field label="Seller" full>
            <select value={form.seller_id} onChange={set("seller_id")} required>
              <option value="">Choose…</option>
              {sellers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label="Category">
          <select value={form.category} onChange={set("category")}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_ONE[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Brand">
          <input type="text" value={form.brand} onChange={set("brand")} placeholder="Varta, Michelin, Castrol" />
        </Field>
        <Field label="Name" full>
          <input type="text" value={form.name} onChange={set("name")} required placeholder="Varta Blue Dynamic 70Ah" />
        </Field>
        <Field label="Name in Arabic" full>
          <input type="text" value={form.nameAr} onChange={set("nameAr")} dir="rtl" />
        </Field>
        <Field label="Part number" hint="Lets the order move to another seller with the same part.">
          <input type="text" value={form.partNumber} onChange={set("partNumber")} />
        </Field>
        <Field label="Quality">
          <select value={form.quality} onChange={set("quality")}>
            <option value="original">Original or equal</option>
            <option value="standard">Standard</option>
          </select>
        </Field>
        <Field label="Price">
          <input type="number" min="0" step="0.01" value={form.price} onChange={set("price")} required />
        </Field>
        <Field label="Sale price" hint="Empty: no sale.">
          <input type="number" min="0" step="0.01" value={form.salePrice} onChange={set("salePrice")} />
        </Field>
        <Field label="Stock">
          <input type="number" min="0" value={form.stock} onChange={set("stock")} />
        </Field>
        <Field label="Warranty (months)">
          <input type="number" min="0" max="120" value={form.warrantyMonths} onChange={set("warrantyMonths")} />
        </Field>
        <Field label="Details" full hint={SPEC_HINT[form.category]}>
          <textarea value={form.specsText} onChange={set("specsText")} placeholder={"Capacity: 70Ah\nCCA: 640"} />
        </Field>
        <Field label="Description" full>
          <textarea value={form.description} onChange={set("description")} />
        </Field>

        <Field label="Fits" full>
          <div className="shop-filters">
            <button type="button" className={`shop-chip${form.fitmentMode === "cars" ? " is-active" : ""}`} onClick={() => setForm({ ...form, fitmentMode: "cars" })}>
              Chosen cars
            </button>
            <button type="button" className={`shop-chip${form.fitmentMode === "tyre_size" ? " is-active" : ""}`} onClick={() => setForm({ ...form, fitmentMode: "tyre_size" })}>
              Any car on this tyre size
            </button>
            <button type="button" className={`shop-chip${form.fitmentMode === "universal" ? " is-active" : ""}`} onClick={() => setForm({ ...form, fitmentMode: "universal" })}>
              Every car
            </button>
          </div>
        </Field>

        {form.fitmentMode === "cars" ? (
          <>
            <Field label="Tick the cars" full>
              <div className="shop-filters">
                <select value={pick.makeId} onChange={(e) => setPick({ ...pick, makeId: e.target.value, modelId: "" })}>
                  <option value="">Make…</option>
                  {makes.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <select value={pick.modelId} onChange={(e) => setPick({ ...pick, modelId: e.target.value })} disabled={!pickMake}>
                  <option value="">Model…</option>
                  {(pickMake?.models || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <input type="number" placeholder="From" value={pick.yearFrom} onChange={(e) => setPick({ ...pick, yearFrom: e.target.value })} style={{ width: 90, minWidth: 0 }} />
                <input type="number" placeholder="To" value={pick.yearTo} onChange={(e) => setPick({ ...pick, yearTo: e.target.value })} style={{ width: 90, minWidth: 0 }} />
                <button type="button" className="shop-btn-small" onClick={addFit} disabled={!pick.modelId}>
                  Add
                </button>
              </div>
              {form.fits.length ? (
                <div className="shop-filters" style={{ marginTop: 8 }}>
                  {form.fits.map((f, idx) => (
                    <span key={idx} className="shop-pill shop-pill--muted" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                      {f.makeName} {f.modelName} {f.yearFrom || f.yearTo ? `${f.yearFrom || "…"}–${f.yearTo || "…"}` : "all years"}
                      <button type="button" className="shop-x" style={{ fontSize: 16 }} onClick={() => setForm({ ...form, fits: form.fits.filter((_, i) => i !== idx) })} aria-label="Remove">
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </Field>
            <Field label="Or paste the seller's sheet" full hint="One car per line: Make, Model, Years (2016-2021). Rows we do not recognise are listed with a suggestion.">
              <textarea
                className="shop-sheet"
                value={form.sheet}
                onChange={(e) => {
                  setForm({ ...form, sheet: e.target.value });
                  if (checked) reset();
                }}
                placeholder={"Toyota, Land Cruiser, 2016-2021\nNissan, Patrol, 2010-2019"}
              />
              <div>
                <button type="button" className="shop-btn-small" onClick={() => checkSheet(form.sheet)} disabled={!form.sheet.trim() || checking}>
                  {checking ? "Checking…" : "Check the sheet"}
                </button>
              </div>
              {checked ? (
                <div className="shop-sheet-result">
                  <strong>{checked.matched} matched.</strong> {checked.unmatched.length ? `${checked.unmatched.length} not recognised:` : "Every row is on our car list."}
                  {checked.unmatched.length ? (
                    <ul>
                      {checked.unmatched.map((u, idx) => (
                        <li key={idx}>
                          {u.row}
                          {u.suggestion ? <span className="biz-muted"> → {u.suggestion}</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </Field>
          </>
        ) : null}

        {!isEdit ? (
          <Field label="When saved" full>
            <select value={form.status} onChange={set("status")}>
              <option value="live">Live on the shop at once</option>
              <option value="pending">Wait for approval</option>
              <option value="draft">Keep as a draft</option>
            </select>
          </Field>
        ) : null}
      </div>
      {error ? <div className="biz-error">{error}</div> : null}
      <div className="biz-actions">
        <button type="submit" className="biz-btn-primary" disabled={saving}>
          {saving ? "Saving…" : isEdit ? "Save" : "Add the part"}
        </button>
        <button type="button" className="biz-btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function ShopProducts() {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(params.get("status") || "");
  const [category, setCategory] = useState(CATEGORIES.includes(params.get("category")) ? params.get("category") : "");
  const [search, setSearch] = useState("");
  const [layout, setLayout] = useState(() => localStorage.getItem("shop.products.layout") || "cards");
  const pickLayout = (l) => {
    setLayout(l);
    localStorage.setItem("shop.products.layout", l);
  };
  const q = useDebouncedValue(search, 400);
  const seller = params.get("seller") || "";

  const { data, isLoading, error } = useGetShopProductsQuery({ seller, status, category, q: q.trim() });
  const { data: sellersData } = useGetShopSellersQuery({});
  const { data: cars } = useGetShopCarsQuery();
  const [create, { isLoading: creating }] = useCreateShopProductMutation();
  const [update, { isLoading: updating }] = useUpdateShopProductMutation();
  const [setStatusOf] = useSetShopProductStatusMutation();

  const [modal, setModal] = useState(null); // { mode: "add" | "edit", product? }
  const [formErr, setFormErr] = useState("");
  const [rejecting, setRejecting] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [notice, setNotice] = useState("");

  const products = data?.products || [];
  const sellers = sellersData?.sellers || [];

  // Deep links from a seller's page: ?add=1 or ?edit=<id>.
  useEffect(() => {
    if (params.get("add") === "1") {
      setModal({ mode: "add" });
      params.delete("add");
      setParams(params, { replace: true });
    }
    const editId = params.get("edit");
    if (editId && products.length) {
      const p = products.find((x) => x.id === editId);
      if (p) setModal({ mode: "edit", product: p });
      params.delete("edit");
      setParams(params, { replace: true });
    }
  }, [params, products.length]);

  const initial = useMemo(() => {
    if (!modal) return null;
    if (modal.mode === "add") return { ...EMPTY, seller_id: seller || "" };
    const p = modal.product;
    return {
      ...EMPTY,
      seller_id: p.seller_id,
      category: p.category,
      name: p.name,
      nameAr: p.nameAr,
      brand: p.brand,
      partNumber: p.partNumber,
      quality: p.quality,
      warrantyMonths: p.warrantyMonths,
      price: p.price,
      salePrice: p.salePrice ?? "",
      stock: p.stock,
      description: p.description,
      specsText: specsToText(p.specs),
      fitmentMode: p.fitmentMode,
      fits: p.fits || [],
    };
  }, [modal, seller]);

  const onSave = async (body) => {
    setFormErr("");
    try {
      const res = modal.mode === "add" ? await create(body).unwrap() : await update({ id: modal.product.id, ...body }).unwrap();
      setModal(null);
      if (res.sheetResult?.unmatched?.length) {
        setNotice(`Saved. ${res.sheetResult.matched} cars matched, ${res.sheetResult.unmatched.length} rows kept for fixing (shown on the part).`);
      } else {
        setNotice("Saved.");
      }
      setTimeout(() => setNotice(""), 4000);
    } catch (e) {
      setFormErr(errorText(e));
    }
  };

  const act = async (p, action, reason) => {
    try {
      await setStatusOf({ id: p.id, action, reason }).unwrap();
      setRejecting(null);
      setRejectReason("");
    } catch (e) {
      setNotice(errorText(e));
    }
  };

  const sellerName = (id) => sellers.find((s) => s.id === id)?.name || "";

  return (
    <ShopPage
      title="Products"
      sub="Every part on the shop, and the ones waiting for your approval."
      active="products"
      counts={{ products: data?.pendingCount || 0 }}
      actions={
        <button type="button" className="biz-add-btn" onClick={() => setModal({ mode: "add" })}>
          <span>+</span>
          Add a part
        </button>
      }
    >
      <div className="shop-filters">
        {[
          ["", "All"],
          ["pending", `Waiting${data?.pendingCount ? ` (${data.pendingCount})` : ""}`],
          ["live", "Live"],
          ["off", "Hidden"],
          ["rejected", "Refused"],
          ["draft", "Drafts"],
        ].map(([k, label]) => (
          <button key={k} type="button" className={`shop-chip${status === k ? " is-active" : ""}`} onClick={() => setStatus(k)}>
            {label}
          </button>
        ))}
        <select
          value={seller}
          onChange={(e) => {
            if (e.target.value) params.set("seller", e.target.value);
            else params.delete("seller");
            setParams(params);
          }}
        >
          <option value="">All sellers</option>
          {sellers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
        <input type="text" placeholder="Name, part number or brand" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="shop-view-toggle" role="group" aria-label="Layout">
          <button type="button" className={layout === "cards" ? "is-active" : ""} onClick={() => pickLayout("cards")}>
            <Icon name="grid" size={14} /> Cards
          </button>
          <button type="button" className={layout === "list" ? "is-active" : ""} onClick={() => pickLayout("list")}>
            <Icon name="list" size={14} /> List
          </button>
        </div>
      </div>
      {notice ? <div className="shop-ok">{notice}</div> : null}

      {layout === "cards" && !isLoading && !error && products.length ? (
        <div className="shop-grid shop-grid--products">
          {products.map((p) => (
            <ProductCard
              key={p.id}
              p={p}
              sellerName={p.sellerName || sellerName(p.seller_id)}
              onOpen={() => setModal({ mode: "edit", product: p })}
              act={act}
              onReject={(x) => {
                setRejecting(x);
                setRejectReason("");
              }}
            />
          ))}
        </div>
      ) : null}

      {layout === "list" || isLoading || error || !products.length ? (
      <div className="biz-table-wrap">
        {isLoading ? (
          <Loading>Loading parts…</Loading>
        ) : error ? (
          <Empty>{errorText(error)}</Empty>
        ) : products.length === 0 ? (
          <Empty>No parts here.</Empty>
        ) : (
          <table className="biz-table responsive-table">
            <thead>
              <tr>
                <th>Part</th>
                <th>Seller</th>
                <th>Fits</th>
                <th>Price</th>
                <th>Stock</th>
                <th>Status</th>
                <th>Updated</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} onClick={() => setModal({ mode: "edit", product: p })}>
                  <td data-label="Part">
                    <div className="shop-who">
                      <Thumb photo={p.photos?.[0]} category={p.category} size={44} />
                      <div>
                        <div className="biz-name">{p.name}</div>
                        <div className="biz-muted">
                          {CATEGORY_ONE[p.category]}
                          {p.brand ? ` · ${p.brand}` : ""}
                          {p.partNumber ? ` · ${p.partNumber}` : ""}
                          {p.warrantyMonths ? ` · ${p.warrantyMonths} mo warranty` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td data-label="Seller">{p.sellerName || sellerName(p.seller_id)}</td>
                  <td data-label="Fits">
                    {fitsText(p)}
                    {p.unmatchedRows?.length ? <div className="biz-muted">{p.unmatchedRows.length} rows to fix</div> : null}
                    {p.excluded?.length ? <div className="biz-muted">{p.excluded.length} car{p.excluded.length === 1 ? "" : "s"} excluded</div> : null}
                  </td>
                  <td data-label="Price">
                    {money(p.price)}
                    {p.salePrice != null ? <div className="biz-muted">Now {money(p.salePrice)}</div> : null}
                  </td>
                  <td data-label="Stock">
                    {p.stock}
                    {p.soldCount ? <div className="biz-muted">{p.soldCount} sold</div> : null}
                  </td>
                  <td data-label="Status">
                    <Pill tone={PRODUCT_STATUS_TONE[p.status]}>{PRODUCT_STATUS_LABEL[p.status]}</Pill>
                    {p.rejectReason ? <div className="biz-muted">{p.rejectReason}</div> : null}
                  </td>
                  <td data-label="Updated" className="biz-muted">
                    {when(p.updatedAt)}
                  </td>
                  <td data-label="" onClick={(e) => e.stopPropagation()}>
                    <RowActions
                      p={p}
                      act={act}
                      onReject={(x) => {
                        setRejecting(x);
                        setRejectReason("");
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      ) : null}

      {modal && initial ? (
        <Modal title={modal.mode === "add" ? "Add a part" : `Edit ${modal.product.name}`} onClose={() => setModal(null)} width={720}>
          {modal.mode === "edit" && modal.product.unmatchedRows?.length ? (
            <div className="shop-warn" style={{ marginBottom: 12 }}>
              Rows from the sheet we did not recognise: {modal.product.unmatchedRows.join("; ")}
            </div>
          ) : null}
          <ProductForm key={modal.product?.id || "add"} initial={initial} sellers={sellers} cars={cars} onSubmit={onSave} saving={creating || updating} error={formErr} onCancel={() => setModal(null)} isEdit={modal.mode === "edit"} />
        </Modal>
      ) : null}

      {rejecting ? (
        <Modal title={`Refuse ${rejecting.name}`} onClose={() => setRejecting(null)}>
          <Field label="Tell the seller why" hint="Shown to the seller on its product.">
            <input type="text" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Price far above the market; no warranty stated" />
          </Field>
          <div className="biz-actions">
            <button type="button" className="biz-btn-danger" disabled={!rejectReason.trim()} onClick={() => act(rejecting, "reject", rejectReason)}>
              Refuse the part
            </button>
            <button type="button" className="biz-btn-secondary" onClick={() => setRejecting(null)}>
              Back
            </button>
          </div>
        </Modal>
      ) : null}
    </ShopPage>
  );
}
