import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useGetShopOverviewQuery } from "../../store/shopApi";
import { ShopPage, Loading, Empty, Pill, StatusPill, ModePill, AttentionPill, money, pct, when, day, CATEGORY_LABEL, STANDING_LABEL, errorText } from "./shopShared.jsx";
import { StatTile, Pipeline, ColumnChart, RankedBars, SegmentBar, Avatar, Thumb, Meter, CategoryArt, CATEGORY_ORDER, CATEGORY_COLOR } from "./shopVisuals.jsx";

const STANDING_TONE = { good: "green", watch: "amber", new: "blue", paused: "muted" };

function shortDay(raw) {
  const d = new Date(`${raw}T00:00:00`);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function dayLabel(d) {
  const date = new Date(`${d.day}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(d.day).slice(8) : date.toLocaleDateString("en-GB", { weekday: "short" }).slice(0, 2) + " " + date.getDate();
}

export default function ShopOverview() {
  const navigate = useNavigate();
  const { data, isLoading, error } = useGetShopOverviewQuery(undefined, { pollingInterval: 60000 });

  const counts = { attention: data?.needsAttention || 0, products: data?.pendingProducts || 0 };

  return (
    <ShopPage
      title="Sanad Parts"
      sub="Batteries, tyres, oil and parts sold by partner sellers, fitted by your technicians."
      active="overview"
      counts={counts}
      actions={
        <button type="button" className="biz-add-btn" onClick={() => navigate("/shop/orders/new")}>
          <span>+</span>
          New order
        </button>
      }
    >
      {isLoading ? (
        <Loading>Loading the shop…</Loading>
      ) : error ? (
        <Empty>{errorText(error, "Could not load the shop. Full admin access is required.")}</Empty>
      ) : (
        <>
          <div className="shop-kpis">
            <StatTile icon="cart" label="Orders this week" value={data.ordersThisWeek} hint={`${data.activeSellers} active seller${data.activeSellers === 1 ? "" : "s"}`} />
            <StatTile icon="wrench" label="Chose fitting" value={pct(data.fittingSharePct)} hint={`${data.fittingThisWeek || 0} fitted · ${data.deliveryThisWeek || 0} delivered only`} tone="brand" />
            <StatTile icon="wallet" label="Owed to sellers" value={money(data.owedToSellers)} hint={`${data.owedOrders} order${data.owedOrders === 1 ? "" : "s"} · paid out ${shortDay(data.nextPayoutDay)}`} />
            <StatTile icon="alert" label="Needs attention" value={data.needsAttention} hint={`${data.openClaims} open claim${data.openClaims === 1 ? "" : "s"}`} tone={data.needsAttention ? "red" : "muted"} />
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Where the open orders are</h3>
              <span className="biz-muted">
                {data.openOrders || 0} open · <Link to="/shop/orders">All orders</Link>
              </span>
            </div>
            <Pipeline counts={data.statusCounts} onPick={(s) => navigate(`/shop/orders?status=${s}`)} />
          </div>

          {data.thinCategories?.length ? (
            <div className="shop-warn">
              Only one seller covers {data.thinCategories.map((c) => CATEGORY_LABEL[c] || c).join(", ")}. If that seller stops, the shop has nothing to offer in
              that category. Add a second seller when you can.
            </div>
          ) : null}

          <div className="shop-cols">
            <div className="shop-card">
              <div className="shop-card-head">
                <h3>Orders per day</h3>
                <span className="biz-muted">Last two weeks</span>
              </div>
              <ColumnChart
                days={data.ordersPerDay}
                labelOf={dayLabel}
                tooltipOf={(d) => `${day(d.day)}: ${d.count} order${d.count === 1 ? "" : "s"} · ${money(d.total)}`}
                maxLabel={(m) => `${m} order${m === 1 ? "" : "s"}`}
                emptyText="No orders in the last two weeks."
              />
              <p className="shop-hint">Point at a bar for the day's orders and money.</p>
            </div>

            <div className="shop-card">
              <div className="shop-card-head">
                <h3>What sells</h3>
                <span className="biz-muted">Parts money, last 30 days</span>
              </div>
              <RankedBars
                rows={CATEGORY_ORDER.map((c) => ({
                  key: c,
                  label: CATEGORY_LABEL[c],
                  value: data.byCategory?.[c]?.sales || 0,
                  sub: data.byCategory?.[c] ? `${data.byCategory[c].units} sold in ${data.byCategory[c].orders} order${data.byCategory[c].orders === 1 ? "" : "s"}` : "",
                  icon: <CategoryArt category={c} size={36} />,
                  onClick: () => navigate(`/shop/products?category=${c}`),
                }))}
                format={(v) => money(v)}
                emptyText="Nothing sold in the last 30 days."
              />
              {data.ordersThisWeek ? (
                <div className="shop-split">
                  <div className="shop-split-title">How customers chose this week</div>
                  <SegmentBar
                    thin
                    segments={[
                      { label: "Deliver and fit", value: data.fittingThisWeek || 0, color: CATEGORY_COLOR.battery },
                      { label: "Delivery only", value: data.deliveryThisWeek || 0, color: "#98a2b3" },
                    ]}
                  />
                </div>
              ) : null}
            </div>
          </div>

          <div className="shop-card">
              <div className="shop-card-head">
                <h3>Sellers</h3>
                <span className="biz-muted">
                  Payouts go out every week, after the customer has the part · <Link to="/shop/sellers">All sellers</Link>
                </span>
              </div>
              {data.sellers?.length ? (
                <div className="biz-table-wrap">
                  <table className="biz-table responsive-table">
                    <thead>
                      <tr>
                        <th>Seller</th>
                        <th>Orders</th>
                        <th>Ready on time</th>
                        <th>Claims</th>
                        <th>Standing</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.sellers.map((s) => (
                        <tr key={s.id} onClick={() => navigate(`/shop/sellers/${s.id}`)}>
                          <td data-label="Seller">
                            <div className="shop-who">
                              <Avatar name={s.name} size={36} />
                              <div>
                                <div className="biz-name">{s.name}</div>
                                {s.nameAr ? <div className="biz-muted">{s.nameAr}</div> : null}
                              </div>
                            </div>
                          </td>
                          <td data-label="Orders">
                            {s.orders}
                            <div className="biz-muted">{pct(s.sharePct)} of the shop</div>
                          </td>
                          <td data-label="Ready on time">{s.onTimePct == null ? <span className="biz-muted">No orders ready yet</span> : <Meter value={s.onTimePct} label={pct(s.onTimePct)} width={180} />}</td>
                          <td data-label="Claims">{s.claims}</td>
                          <td data-label="Standing">
                            <Pill tone={STANDING_TONE[s.standing] || "muted"}>{STANDING_LABEL[s.standing] || s.standing}</Pill>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  No sellers yet. <Link to="/shop/sellers">Add the first seller</Link> to start.
                </Empty>
              )}
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Latest orders</h3>
              <Link to="/shop/orders">All orders</Link>
            </div>
            {data.recent?.length ? (
              <div className="biz-table-wrap">
                <table className="biz-table responsive-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Parts</th>
                      <th>Customer</th>
                      <th>Seller</th>
                      <th>How</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th>Placed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((o) => (
                      <tr key={o.id} onClick={() => navigate(`/shop/orders/${o.id}`)}>
                        <td data-label="Order">
                          <div className="biz-name">{o.number}</div>
                          <AttentionPill kind={o.attention?.kind} />
                        </td>
                        <td data-label="Parts">
                          <div className="shop-who">
                            <Thumb category={o.items[0]?.category} size={36} />
                            <div>{o.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ")}</div>
                          </div>
                        </td>
                        <td data-label="Customer">
                          <div>{o.customer?.name || "—"}</div>
                          <div className="biz-muted">{o.customer?.phone}</div>
                        </td>
                        <td data-label="Seller">{o.sellerName}</td>
                        <td data-label="How">
                          <ModePill mode={o.mode} />
                        </td>
                        <td data-label="Total">{money(o.totals?.total)}</td>
                        <td data-label="Status">
                          <StatusPill status={o.status} />
                        </td>
                        <td data-label="Placed" className="biz-muted">
                          {when(o.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No orders yet. The first one will show here.</Empty>
            )}
          </div>
        </>
      )}
    </ShopPage>
  );
}
