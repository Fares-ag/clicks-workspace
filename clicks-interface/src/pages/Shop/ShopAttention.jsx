import React from "react";
import { useNavigate } from "react-router-dom";
import { useGetShopAttentionQuery } from "../../store/shopApi";
import { ShopPage, Loading, Empty, StatusPill, ModePill, money, ago, ATTENTION_LABEL, errorText } from "./shopShared.jsx";
import { Icon, Thumb } from "./shopVisuals.jsx";

const ORDER = ["late", "cannot_supply", "wrong_part", "claim", "cancelled_after_pickup"];

const KIND_ICON = { late: "clock", cannot_supply: "box", wrong_part: "swap", claim: "flag", cancelled_after_pickup: "undo" };

const WHAT_TO_DO = {
  late: "Call the seller, or send the order to another seller that has the part.",
  cannot_supply: "The seller said in the seller centre it cannot supply the part. Send the order to another seller, or cancel it.",
  wrong_part: "Ask the seller for the right part, or order it from another seller. The part is hidden for that car.",
  claim: "Look at the photos, then replace, refund or refuse. The seller's payout waits meanwhile.",
  cancelled_after_pickup: "Return the part to the seller and charge the cancellation fee if there is one.",
};

export default function ShopAttention() {
  const navigate = useNavigate();
  const { data, isLoading, error } = useGetShopAttentionQuery(undefined, { pollingInterval: 30000 });

  return (
    <ShopPage title="Needs attention" sub="Orders that will not finish on their own." active="attention" counts={{ attention: data?.total || 0 }}>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <Empty>{errorText(error)}</Empty>
      ) : (
        <>
          {data.rules ? (
            <div className="shop-rules-note">
              Automatic rules: a reminder goes to the seller after {data.rules.remindSellerAfterMin} minutes without "ready"; after {data.rules.moveOrderAfterMin} minutes the
              order lands here to be moved
              {data.rules.holdPayoutWhileClaim ? "; a seller's payout waits while it has an open claim" : ""}. Change them under Settings.
            </div>
          ) : null}
          {data.total === 0 ? (
            <Empty>Nothing needs attention right now.</Empty>
          ) : (
            <div className="shop-attn-groups">
              {ORDER.filter((k) => data.groups[k]?.length).map((kind) => (
                <section key={kind} className="shop-attn-group">
                  <h3>
                    <Icon name={KIND_ICON[kind]} size={18} />
                    {ATTENTION_LABEL[kind]} <span className="shop-tab-count">{data.groups[kind].length}</span>
                  </h3>
                  <p className="shop-hint" style={{ marginTop: 0 }}>
                    {WHAT_TO_DO[kind]}
                  </p>
                  {data.groups[kind].map((o) => (
                    <div key={o.id} className={`shop-attn-card shop-attn-card--${kind}`} onClick={() => navigate(`/shop/orders/${o.id}`)}>
                      <div className="shop-attn-main">
                        <Thumb category={o.items[0]?.category} size={44} />
                        <div>
                          <strong>
                            {o.number} · {o.sellerName}
                          </strong>
                          <div>{o.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ")}</div>
                          <div className="biz-muted">
                            {o.customer?.name || "Customer"} · {o.customer?.phone} {o.attention?.note ? `· ${o.attention.note}` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="shop-attn-side">
                        <div>
                          <StatusPill status={o.status} /> <ModePill mode={o.mode} />
                        </div>
                        <div style={{ marginTop: 6 }}>{money(o.totals?.total)}</div>
                        <div className="shop-kv-ico" style={{ justifyContent: "flex-end" }}>
                          <Icon name="clock" size={12} /> for {ago(o.attention?.since)}
                        </div>
                      </div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </ShopPage>
  );
}
