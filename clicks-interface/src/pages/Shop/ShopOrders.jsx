import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useGetShopOrdersQuery, useGetShopSellersQuery, useGetShopOverviewQuery } from "../../store/shopApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { ShopPage, Loading, Empty, StatusPill, ModePill, AttentionPill, Pill, money, when, ORDER_STATUS_LABEL, errorText } from "./shopShared.jsx";
import { Pipeline, Thumb, StepDots, STAGES } from "./shopVisuals.jsx";

const VIEWS = [
  { key: "open", label: "Open" },
  { key: "all", label: "All" },
  { key: "delivered", label: "Delivered" },
  { key: "fitted", label: "Fitted" },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
];

const STAGE_KEYS = STAGES.map((s) => s.key);

export default function ShopOrders() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get("status");
  const [view, setView] = useState(fromUrl && (STAGE_KEYS.includes(fromUrl) || VIEWS.some((v) => v.key === fromUrl)) ? fromUrl : "open");
  const [seller, setSeller] = useState(params.get("seller") || "");
  const [mode, setMode] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search, 400);

  // Overview → a stage tile → this page with ?status=
  useEffect(() => {
    if (fromUrl && (STAGE_KEYS.includes(fromUrl) || VIEWS.some((v) => v.key === fromUrl))) setView(fromUrl);
  }, [fromUrl]);

  const pick = (key) => {
    setView(key);
    if (key === "open") params.delete("status");
    else params.set("status", key);
    setParams(params, { replace: true });
  };

  const args = useMemo(() => {
    const a = { seller, mode, q: q.trim() };
    if (view === "open") a.open = true;
    else if (view !== "all") a.status = view;
    return a;
  }, [view, seller, mode, q]);

  const { data, isLoading, isFetching, error } = useGetShopOrdersQuery(args, { pollingInterval: 30000 });
  const { data: sellersData } = useGetShopSellersQuery({});
  const { data: overview } = useGetShopOverviewQuery(undefined, { pollingInterval: 60000 });
  const orders = data?.orders || [];

  return (
    <ShopPage
      title="Orders"
      sub="Every order, from placed to paid out."
      active="orders"
      counts={{ attention: overview?.needsAttention || 0, products: overview?.pendingProducts || 0 }}
      actions={
        <button type="button" className="biz-add-btn" onClick={() => navigate("/shop/orders/new")}>
          <span>+</span>
          New order
        </button>
      }
    >
      {overview ? <Pipeline counts={overview.statusCounts} active={STAGE_KEYS.includes(view) ? view : undefined} onPick={(s) => pick(view === s ? "open" : s)} /> : null}

      <div className="shop-filters">
        {VIEWS.map((v) => (
          <button key={v.key} type="button" className={`shop-chip${view === v.key ? " is-active" : ""}`} onClick={() => pick(v.key)}>
            {v.label}
          </button>
        ))}
        <select value={seller} onChange={(e) => setSeller(e.target.value)}>
          <option value="">All sellers</option>
          {(sellersData?.sellers || []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="">Any way</option>
          <option value="fitting">Deliver and fit</option>
          <option value="delivery">Delivery only</option>
        </select>
        <input type="text" placeholder="Order number, phone, name or plate" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="biz-table-wrap">
        {isLoading ? (
          <Loading>Loading orders…</Loading>
        ) : error ? (
          <Empty>{errorText(error)}</Empty>
        ) : orders.length === 0 ? (
          <Empty>
            {STAGE_KEYS.includes(view) ? `No orders are "${ORDER_STATUS_LABEL[view]}" right now` : "No orders here"}
            {isFetching ? "…" : "."}
          </Empty>
        ) : (
          <table className="biz-table responsive-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Parts</th>
                <th>Customer</th>
                <th>Car</th>
                <th>Seller</th>
                <th>How</th>
                <th>Total</th>
                <th>Paid</th>
                <th>Status</th>
                <th>Placed</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} onClick={() => navigate(`/shop/orders/${o.id}`)}>
                  <td data-label="Order">
                    <div className="biz-name">{o.number}</div>
                    <AttentionPill kind={o.attention?.kind} />
                  </td>
                  <td data-label="Parts">
                    <div className="shop-who">
                      <Thumb category={o.items[0]?.category} size={34} />
                      <div>
                        {o.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ")}
                        {o.items.length > 1 ? <div className="biz-muted">{o.items.length} lines</div> : null}
                      </div>
                    </div>
                  </td>
                  <td data-label="Customer">
                    <div>{o.customer?.name || "—"}</div>
                    <div className="biz-muted" style={{ whiteSpace: "nowrap" }}>
                      {o.customer?.phone}
                    </div>
                  </td>
                  <td data-label="Car">
                    {o.car?.makeName ? `${o.car.makeName} ${o.car.modelName || ""} ${o.car.year || ""}`.trim() : "—"}
                    {o.car?.plate ? <div className="biz-muted">{o.car.plate}</div> : null}
                  </td>
                  <td data-label="Seller">{o.sellerName}</td>
                  <td data-label="How">
                    <ModePill mode={o.mode} />
                  </td>
                  <td data-label="Total">{money(o.totals?.total)}</td>
                  <td data-label="Paid">
                    <Pill tone={o.payment?.status === "paid" ? "green" : o.payment?.status === "refunded" ? "red" : "muted"}>
                      {o.payment?.status === "paid" ? "Paid" : o.payment?.status === "refunded" ? "Refunded" : "Unpaid"}
                    </Pill>
                  </td>
                  <td data-label="Status">
                    <StatusPill status={o.status} />
                    <div>
                      <StepDots order={o} />
                    </div>
                  </td>
                  <td data-label="Placed" className="biz-muted">
                    {when(o.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="shop-hint">
        Statuses: {Object.values(ORDER_STATUS_LABEL).join(" → ")}. "Ready at seller" means the part waits for the technician or courier.
      </p>
    </ShopPage>
  );
}
