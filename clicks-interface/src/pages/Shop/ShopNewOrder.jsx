import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGetShopSellersQuery, useGetShopProductsQuery, useGetShopCarsQuery, useGetShopSettingsQuery, useCreateShopOrderMutation } from "../../store/shopApi";
import { ShopPage, Field, Loading, money, CATEGORY_ONE, errorText } from "./shopShared.jsx";

/** An order typed in by the office for a customer on the phone. */
export default function ShopNewOrder() {
  const navigate = useNavigate();
  const { data: sellersData, isLoading } = useGetShopSellersQuery({ status: "" });
  const { data: carsData } = useGetShopCarsQuery();
  const { data: settingsData } = useGetShopSettingsQuery();
  const [create, { isLoading: saving }] = useCreateShopOrderMutation();

  const [sellerId, setSellerId] = useState("");
  const [lines, setLines] = useState([{ product_id: "", qty: 1 }]);
  const [mode, setMode] = useState("fitting");
  const [customer, setCustomer] = useState({ name: "", phone: "" });
  const [car, setCar] = useState({ makeId: "", modelId: "", year: "", plate: "" });
  const [address, setAddress] = useState({ text: "", zone: "", street: "", building: "" });
  const [slot, setSlot] = useState({ date: "", from: "", to: "" });
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");

  const sellers = (sellersData?.sellers || []).filter((s) => s.status !== "paused");
  const seller = sellers.find((s) => s.id === sellerId);
  const { data: productsData } = useGetShopProductsQuery({ seller: sellerId, status: "live" }, { skip: !sellerId });
  const products = productsData?.products || [];

  const makes = carsData?.makes || [];
  const make = makes.find((m) => m.id === car.makeId);
  const model = make?.models.find((m) => m.id === car.modelId);

  const settings = settingsData?.settings;

  const estimate = useMemo(() => {
    if (!settings) return null;
    let parts = 0;
    let fitting = 0;
    for (const l of lines) {
      const p = products.find((x) => x.id === l.product_id);
      if (!p) continue;
      const price = p.salePrice != null && p.salePrice < p.price ? p.salePrice : p.price;
      const qty = Math.max(1, Number(l.qty) || 1);
      parts += price * qty;
      if (mode === "fitting") {
        const fee = settings.categories[p.category]?.fittingFee || 0;
        fitting += p.category === "tyre" ? fee * qty : fee;
      }
    }
    return { parts, fitting, delivery: settings.deliveryFee, total: parts + fitting + settings.deliveryFee };
  }, [lines, products, mode, settings]);

  const setLine = (idx, patch) => setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    const items = lines.filter((l) => l.product_id).map((l) => ({ product_id: l.product_id, qty: Number(l.qty) || 1 }));
    if (!sellerId) return setErr("Choose the seller.");
    if (!items.length) return setErr("Add at least one part.");
    if (!customer.phone.trim()) return setErr("The customer's phone is needed.");
    try {
      const res = await create({
        seller_id: sellerId,
        items,
        mode,
        customer,
        car: { makeId: car.makeId || null, modelId: car.modelId || null, makeName: make?.name || "", modelName: model?.name || "", year: car.year ? Number(car.year) : null, plate: car.plate },
        address,
        slot,
        note,
      }).unwrap();
      navigate(`/shop/orders/${res.order.id}`);
    } catch (ex) {
      setErr(errorText(ex));
    }
  };

  return (
    <ShopPage title="New order" sub="For a customer on the phone. The store will place its own orders later." active="orders">
      {isLoading ? (
        <Loading />
      ) : (
        <form onSubmit={submit} className="shop-cols">
          <div style={{ display: "grid", gap: 20 }}>
            <div className="shop-card">
              <div className="shop-card-head">
                <h3>Parts</h3>
              </div>
              <div className="biz-form-grid">
                <Field label="Seller" full>
                  <select
                    value={sellerId}
                    onChange={(e) => {
                      setSellerId(e.target.value);
                      setLines([{ product_id: "", qty: 1 }]);
                    }}
                  >
                    <option value="">Choose…</option>
                    {sellers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {s.products?.live || 0} parts live
                      </option>
                    ))}
                  </select>
                </Field>
                {lines.map((l, idx) => (
                  <React.Fragment key={idx}>
                    <Field label={idx === 0 ? "Part" : ""}>
                      <select value={l.product_id} onChange={(e) => setLine(idx, { product_id: e.target.value })} disabled={!sellerId}>
                        <option value="">{sellerId ? "Choose a part…" : "Choose the seller first"}</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id} disabled={p.stock < 1}>
                            {CATEGORY_ONE[p.category]} · {p.name}
                            {p.partNumber ? ` (${p.partNumber})` : ""} · {money(p.salePrice ?? p.price)} · {p.stock} left
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={idx === 0 ? "Quantity" : ""}>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input type="number" min="1" max="20" value={l.qty} onChange={(e) => setLine(idx, { qty: e.target.value })} style={{ width: 90 }} />
                        {lines.length > 1 ? (
                          <button type="button" className="shop-btn-small" onClick={() => setLines(lines.filter((_, i) => i !== idx))}>
                            Remove
                          </button>
                        ) : null}
                      </div>
                    </Field>
                  </React.Fragment>
                ))}
                <div className="biz-field full">
                  <button type="button" className="shop-btn-small" onClick={() => setLines([...lines, { product_id: "", qty: 1 }])} disabled={!sellerId}>
                    + Another part from this seller
                  </button>
                </div>
                <Field label="How the customer gets it" full>
                  <div className="shop-filters">
                    <button type="button" className={`shop-chip${mode === "fitting" ? " is-active" : ""}`} onClick={() => setMode("fitting")}>
                      Deliver and fit (technician)
                    </button>
                    <button
                      type="button"
                      className={`shop-chip${mode === "delivery" ? " is-active" : ""}`}
                      onClick={() => setMode("delivery")}
                      disabled={seller && seller.hasCourier === false}
                      title={seller && seller.hasCourier === false ? "This seller has no courier" : ""}
                    >
                      Delivery only (seller's courier)
                    </button>
                  </div>
                </Field>
              </div>
            </div>

            <div className="shop-card">
              <div className="shop-card-head">
                <h3>Customer and car</h3>
              </div>
              <div className="biz-form-grid">
                <Field label="Name">
                  <input type="text" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
                </Field>
                <Field label="Phone">
                  <input type="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} placeholder="+974…" required />
                </Field>
                <Field label="Make">
                  <select value={car.makeId} onChange={(e) => setCar({ ...car, makeId: e.target.value, modelId: "", year: "" })}>
                    <option value="">—</option>
                    {makes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Model">
                  <select value={car.modelId} onChange={(e) => setCar({ ...car, modelId: e.target.value, year: "" })} disabled={!make}>
                    <option value="">—</option>
                    {(make?.models || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Year">
                  <select value={car.year} onChange={(e) => setCar({ ...car, year: e.target.value })} disabled={!model}>
                    <option value="">—</option>
                    {(model?.years || []).map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Plate">
                  <input type="text" value={car.plate} onChange={(e) => setCar({ ...car, plate: e.target.value })} />
                </Field>
                <Field label="Address" full>
                  <input type="text" value={address.text} onChange={(e) => setAddress({ ...address, text: e.target.value })} placeholder="Area, landmark" />
                </Field>
                <Field label="Zone">
                  <input type="text" value={address.zone} onChange={(e) => setAddress({ ...address, zone: e.target.value })} />
                </Field>
                <Field label="Street">
                  <input type="text" value={address.street} onChange={(e) => setAddress({ ...address, street: e.target.value })} />
                </Field>
                <Field label="Building">
                  <input type="text" value={address.building} onChange={(e) => setAddress({ ...address, building: e.target.value })} />
                </Field>
                <Field label="Day" hint="Leave empty for as soon as possible.">
                  <input type="date" value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} />
                </Field>
                <Field label="From">
                  <input type="time" value={slot.from} onChange={(e) => setSlot({ ...slot, from: e.target.value })} />
                </Field>
                <Field label="To">
                  <input type="time" value={slot.to} onChange={(e) => setSlot({ ...slot, to: e.target.value })} />
                </Field>
                <Field label="Note" full>
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
              </div>
            </div>
          </div>

          <div className="shop-card shop-margin">
            <div className="shop-card-head">
              <h3>The customer pays</h3>
            </div>
            {estimate ? (
              <div className="shop-margin-lines">
                <div className="shop-margin-line">
                  <span>Parts</span>
                  <span>{money(estimate.parts)}</span>
                </div>
                {mode === "fitting" ? (
                  <div className="shop-margin-line">
                    <span>Fitting</span>
                    <span>{money(estimate.fitting)}</span>
                  </div>
                ) : null}
                <div className="shop-margin-line">
                  <span>Delivery</span>
                  <span>{money(estimate.delivery)}</span>
                </div>
                <div className="shop-margin-line is-total">
                  <span>Total</span>
                  <span className="shop-margin-value">{money(estimate.total)}</span>
                </div>
              </div>
            ) : (
              <Loading />
            )}
            <p className="shop-hint" style={{ marginTop: 12 }}>
              {mode === "fitting" ? "Cash to the technician when the part is fitted." : "Cash to the seller's courier at the door."}
            </p>
            {err ? <div className="biz-error">{err}</div> : null}
            <div className="biz-actions">
              <button type="submit" className="biz-btn-primary" disabled={saving}>
                {saving ? "Placing…" : "Place the order"}
              </button>
              <button type="button" className="biz-btn-secondary" onClick={() => navigate("/shop/orders")}>
                Back
              </button>
            </div>
          </div>
        </form>
      )}
    </ShopPage>
  );
}
