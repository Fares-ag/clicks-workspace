import React, { useEffect, useMemo, useState } from "react";
import { useGetShopSettingsQuery, useUpdateShopSettingsMutation, usePreviewShopMarginMutation } from "../../store/shopApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { ShopPage, Loading, Empty, Field, money, CATEGORY_LABEL, errorText } from "./shopShared.jsx";
import { CategoryArt, SegmentBar, SPLIT_COLORS } from "./shopVisuals.jsx";

const CATEGORIES = ["battery", "tyre", "oil", "part"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function toForm(s) {
  return {
    commissionPct: s.commissionPct,
    deliveryFee: s.deliveryFee,
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, { sharePct: s.categories[c].sharePct, fittingFee: s.categories[c].fittingFee, fittingOffered: s.categories[c].fittingOffered }])),
    costs: { ...s.costs },
    rules: { ...s.rules },
    payouts: { ...s.payouts },
    cars: { ...s.cars },
    store: { phone: s.store?.phone || "", licenceNumber: s.store?.licenceNumber || "", commercialRegistration: s.store?.commercialRegistration || "" },
  };
}

export default function ShopSettings() {
  const { data, isLoading, error } = useGetShopSettingsQuery();
  const [save, { isLoading: saving }] = useUpdateShopSettingsMutation();
  const [preview, { data: previewData }] = usePreviewShopMarginMutation();
  const [form, setForm] = useState(null);
  const [example, setExample] = useState({ price: 395, category: "battery", withFitting: true, paidByCard: false, qty: 1 });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (data?.settings && !form) setForm(toForm(data.settings));
  }, [data, form]);

  const previewArgs = useMemo(() => (form ? { ...example, settings: form } : null), [form, example]);
  const debounced = useDebouncedValue(previewArgs, 300);
  useEffect(() => {
    if (debounced) preview(debounced);
  }, [debounced, preview]);

  if (isLoading || !form) {
    return (
      <ShopPage title="Settings" active="settings">
        {error ? <Empty>{errorText(error)}</Empty> : <Loading />}
      </ShopPage>
    );
  }

  const setNum = (path) => (e) => {
    const value = e.target.value;
    setForm((f) => {
      const next = structuredClone(f);
      let node = next;
      const keys = path.split(".");
      for (let i = 0; i < keys.length - 1; i += 1) node = node[keys[i]];
      node[keys[keys.length - 1]] = value === "" ? "" : Number(value);
      return next;
    });
  };
  const setText = (path) => (e) => {
    const value = e.target.value;
    setForm((f) => {
      const next = structuredClone(f);
      let node = next;
      const keys = path.split(".");
      for (let i = 0; i < keys.length - 1; i += 1) node = node[keys[i]];
      node[keys[keys.length - 1]] = value;
      return next;
    });
  };
  const setBool = (path) => (e) => {
    const value = e.target.checked;
    setForm((f) => {
      const next = structuredClone(f);
      let node = next;
      const keys = path.split(".");
      for (let i = 0; i < keys.length - 1; i += 1) node = node[keys[i]];
      node[keys[keys.length - 1]] = value;
      return next;
    });
  };

  const onSave = async (e) => {
    e.preventDefault();
    setErr("");
    setMsg("");
    try {
      const res = await save(form).unwrap();
      setForm(toForm(res.settings));
      setMsg("Saved. New orders use these figures; orders already placed keep theirs.");
      setTimeout(() => setMsg(""), 4000);
    } catch (ex) {
      setErr(errorText(ex));
    }
  };

  const m = previewData?.margin || data.example;

  return (
    <ShopPage title="Settings" sub="Your share, the fees and what an order costs you. Every figure here is yours to change." active="settings">
      <form onSubmit={onSave} className="shop-settings-grid">
        <div style={{ display: "grid", gap: 20 }}>
          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Prices and your share</h3>
            </div>
            <table className="shop-cat-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Your share of the seller's price</th>
                  <th>Fitting fee the customer pays</th>
                  <th>Fitting offered</th>
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((c) => (
                  <tr key={c}>
                    <td>
                      <span className="shop-cat-cell">
                        <CategoryArt category={c} size={30} />
                        {CATEGORY_LABEL[c]}
                      </span>
                    </td>
                    <td>
                      <input type="number" min="0" max="100" step="0.5" value={form.categories[c].sharePct} onChange={setNum(`categories.${c}.sharePct`)} /> %
                    </td>
                    <td>
                      <input type="number" min="0" step="1" value={form.categories[c].fittingFee} onChange={setNum(`categories.${c}.fittingFee`)} />
                      {c === "tyre" ? <span className="shop-hint"> per tyre</span> : null}
                    </td>
                    <td>
                      <input type="checkbox" checked={form.categories[c].fittingOffered !== false} onChange={setBool(`categories.${c}.fittingOffered`)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="biz-form-grid" style={{ marginTop: 16 }}>
              <Field label="Delivery fee" hint="Charged on every order, delivered or fitted.">
                <input type="number" min="0" value={form.deliveryFee} onChange={setNum("deliveryFee")} />
              </Field>
              <Field label="Share when a category sets none" hint="Also the starting point for a new category.">
                <input type="number" min="0" max="100" step="0.5" value={form.commissionPct} onChange={setNum("commissionPct")} />
              </Field>
            </div>
            <p className="shop-hint">A seller can be given its own share on its page; that wins over the category's.</p>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>What an order costs you</h3>
              <span className="biz-muted">Guesses until you know the real figures</span>
            </div>
            <div className="biz-form-grid">
              <Field label="Card fee" hint="% of what the customer pays by card. Cash has none.">
                <input type="number" min="0" max="100" step="0.1" value={form.costs.cardFeePct} onChange={setNum("costs.cardFeePct")} />
              </Field>
              <Field label="Technician per fitting" hint="What a fitting visit costs you.">
                <input type="number" min="0" value={form.costs.technicianPerFitting} onChange={setNum("costs.technicianPerFitting")} />
              </Field>
              <Field label="Delivery costs you" hint="Per order, when you pay for the delivery.">
                <input type="number" min="0" value={form.costs.deliveryToUs} onChange={setNum("costs.deliveryToUs")} />
              </Field>
              <Field label="Support per order" hint="Calls, follow-ups, paperwork.">
                <input type="number" min="0" value={form.costs.supportPerOrder} onChange={setNum("costs.supportPerOrder")} />
              </Field>
            </div>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Rules</h3>
            </div>
            <div className="biz-form-grid">
              <Field label="Remind the seller after" hint="Minutes without the order marked ready.">
                <input type="number" min="1" value={form.rules.remindSellerAfterMin} onChange={setNum("rules.remindSellerAfterMin")} />
              </Field>
              <Field label="Move the order after" hint="Minutes. It lands on Needs attention to be sent to another seller.">
                <input type="number" min="1" value={form.rules.moveOrderAfterMin} onChange={setNum("rules.moveOrderAfterMin")} />
              </Field>
              <Field label="Cancellation fee" hint="Charged when the customer cancels after the part was collected. 0: none.">
                <input type="number" min="0" value={form.rules.cancellationFee} onChange={setNum("rules.cancellationFee")} />
              </Field>
              <div className="biz-field">
                <label className="shop-toggle" style={{ marginTop: 22 }}>
                  <input type="checkbox" checked={form.rules.holdPayoutWhileClaim !== false} onChange={setBool("rules.holdPayoutWhileClaim")} /> Hold a seller's payout while it has an open claim
                </label>
              </div>
            </div>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Payouts and claims</h3>
            </div>
            <div className="biz-form-grid">
              <Field label="Payout day">
                <select value={form.payouts.dayOfWeek} onChange={setNum("payouts.dayOfWeek")}>
                  {DAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Paid this many days after delivery" hint="Gives the customer time to raise a problem first.">
                <input type="number" min="0" value={form.payouts.daysAfterDelivery} onChange={setNum("payouts.daysAfterDelivery")} />
              </Field>
              <Field label="Claim window (days)" hint="How long after delivery a customer can claim.">
                <input type="number" min="0" value={form.payouts.claimWindowDays} onChange={setNum("payouts.claimWindowDays")} />
              </Field>
            </div>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Cars and the store</h3>
            </div>
            <div className="biz-form-grid">
              <Field label="Car years from" hint="For models with no years of their own (see Cars).">
                <input type="number" min="1950" max="2100" value={form.cars.yearFrom} onChange={setNum("cars.yearFrom")} />
              </Field>
              <Field label="Car years to">
                <input type="number" min="1950" max="2100" value={form.cars.yearTo} onChange={setNum("cars.yearTo")} />
              </Field>
              <Field label="Store phone" hint="Shown on the store once it is live.">
                <input type="text" value={form.store.phone} onChange={setText("store.phone")} style={{ textAlign: "left" }} />
              </Field>
              <Field label="E-commerce licence" hint="Leave empty until the licence is in hand.">
                <input type="text" value={form.store.licenceNumber} onChange={setText("store.licenceNumber")} style={{ textAlign: "left" }} />
              </Field>
              <Field label="Commercial registration">
                <input type="text" value={form.store.commercialRegistration} onChange={setText("store.commercialRegistration")} style={{ textAlign: "left" }} />
              </Field>
            </div>
          </div>

          {err ? <div className="biz-error">{err}</div> : null}
          {msg ? <div className="shop-ok">{msg}</div> : null}
          <div className="biz-actions">
            <button type="submit" className="biz-btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save settings"}
            </button>
            <button type="button" className="biz-btn-secondary" onClick={() => setForm(toForm(data.settings))}>
              Undo changes
            </button>
          </div>
        </div>

        <div className="shop-card shop-margin">
          <div className="shop-card-head">
            <h3>What one order earns you</h3>
          </div>
          <p className="shop-hint" style={{ marginTop: 0 }}>
            Changes as you type, before you save.
          </p>
          <div className="shop-margin-controls">
            <Field label="Part price">
              <input type="number" min="0" value={example.price} onChange={(e) => setExample({ ...example, price: Number(e.target.value) || 0 })} />
            </Field>
            <Field label="Category">
              <select value={example.category} onChange={(e) => setExample({ ...example, category: e.target.value })}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Quantity">
              <input type="number" min="1" max="20" value={example.qty} onChange={(e) => setExample({ ...example, qty: Math.max(1, Number(e.target.value) || 1) })} />
            </Field>
            <div className="biz-field">
              <label className="shop-toggle">
                <input type="checkbox" checked={example.withFitting} onChange={(e) => setExample({ ...example, withFitting: e.target.checked })} /> With fitting
              </label>
              <label className="shop-toggle">
                <input type="checkbox" checked={example.paidByCard} onChange={(e) => setExample({ ...example, paidByCard: e.target.checked })} /> Paid by card
              </label>
            </div>
          </div>
          {m ? (
            <div className="shop-margin-lines">
              <div className="shop-margin-line">
                <span>Customer pays</span>
                <span>{money(m.customerPays)}</span>
              </div>
              <div className="shop-margin-line">
                <span>Your share ({m.sharePct}% of {money(m.parts)})</span>
                <span>{money(m.commission)}</span>
              </div>
              <div className="shop-margin-line">
                <span>
                  Delivery margin ({money(m.deliveryFee)} − {money(m.deliveryCost)})
                </span>
                <span>{money(m.deliveryMargin)}</span>
              </div>
              {example.withFitting ? (
                <div className="shop-margin-line">
                  <span>
                    Fitting margin ({money(m.fittingFee)} − {money(m.technicianCost)})
                  </span>
                  <span>{money(m.fittingMargin)}</span>
                </div>
              ) : null}
              {example.paidByCard ? (
                <div className="shop-margin-line is-minus">
                  <span>Card fee</span>
                  <span>− {money(m.cardFee)}</span>
                </div>
              ) : null}
              <div className="shop-margin-line is-minus">
                <span>Support</span>
                <span>− {money(m.support)}</span>
              </div>
              <div className="shop-margin-line is-total">
                <span>You earn</span>
                <span className="shop-margin-value">{money(m.total)}</span>
              </div>
              <div className="shop-margin-line">
                <span>The seller gets</span>
                <span>{money(m.sellerGets)}</span>
              </div>
              <div className="shop-split">
                <div className="shop-split-title">Where the customer's {money(m.customerPays)} goes</div>
                <SegmentBar
                  segments={[
                    { label: "Seller", value: m.sellerGets, color: SPLIT_COLORS.seller },
                    { label: "You earn", value: Math.max(0, m.total), color: SPLIT_COLORS.sanad },
                    { label: "Your costs", value: Math.max(0, m.customerPays - m.sellerGets - Math.max(0, m.total)), color: SPLIT_COLORS.costs },
                  ]}
                  format={(v) => money(v)}
                />
              </div>
            </div>
          ) : (
            <Loading />
          )}
        </div>
      </form>
    </ShopPage>
  );
}
