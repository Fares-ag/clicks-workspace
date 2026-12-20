import React, { useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { useGetShopOrderQuery, useActOnShopOrderMutation } from "../../store/shopApi";
import {
  ShopPage,
  Loading,
  Empty,
  Modal,
  Field,
  Pill,
  StatusPill,
  ModePill,
  AttentionPill,
  money,
  when,
  ago,
  ORDER_STATUS_LABEL,
  CATEGORY_ONE,
  errorText,
} from "./shopShared.jsx";
import { StepTracker, StatTile, Thumb, Avatar, SegmentBar, Icon, orderMoneySegments } from "./shopVisuals.jsx";

const PAYMENT_LABEL = { cash_on_delivery: "Cash to the courier", cash_to_technician: "Cash to the technician", card: "Card" };
const PAYOUT_LABEL = { pending: "Due", held: "Held", paid: "Paid", none: "None (seller keeps the cash)" };
const PAYOUT_TONE = { pending: "amber", held: "red", paid: "green", none: "muted" };

/** Which plain steps make sense to offer from each status. */
const STEP_LABEL = {
  preparing: "Seller is preparing",
  ready: "Mark ready at seller",
  collected: "Technician collected it",
  out_for_delivery: "Courier has it",
  delivered: "Delivered to customer",
  fitted: "Fitted",
  completed: "Close the order",
};

export default function ShopOrderDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, isLoading, error } = useGetShopOrderQuery(id, { pollingInterval: 30000 });
  const [act, { isLoading: acting }] = useActOnShopOrderMutation();
  const [dialog, setDialog] = useState(null); // { action, title }
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const order = data?.order;
  const seller = data?.seller;
  const alternatives = data?.alternatives || [];

  const open = (action, title, defaults = {}) => {
    setForm(defaults);
    setErr("");
    setDialog({ action, title });
  };

  const run = async (action, extra = {}) => {
    setErr("");
    setMsg("");
    try {
      await act({ id, action, ...extra }).unwrap();
      setDialog(null);
      setMsg("Done.");
      setTimeout(() => setMsg(""), 2500);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  if (isLoading) {
    return (
      <ShopPage title="Order" active="orders">
        <Loading />
      </ShopPage>
    );
  }
  if (error || !order) {
    return (
      <ShopPage title="Order" active="orders">
        <Empty>{errorText(error, "Order not found")}</Empty>
      </ShopPage>
    );
  }

  const openAttention = order.attention;
  const steps = (order.nextSteps || []).filter((s) => s !== "cancelled");
  const canCancel = (order.nextSteps || []).includes("cancelled");
  const hasPart = ["delivered", "fitted", "completed"].includes(order.status);

  return (
    <ShopPage
      title={
        <span className="shop-order-head">
          <button type="button" className="biz-back" style={{ margin: 0 }} onClick={() => navigate("/shop/orders")}>
            ← Orders
          </button>
          <span className="shop-order-number">{order.number}</span>
          <StatusPill status={order.status} />
          <ModePill mode={order.mode} />
          <AttentionPill kind={openAttention?.kind} />
        </span>
      }
      active="orders"
    >
      {msg ? <div className="shop-ok">{msg}</div> : null}
      {err && !dialog ? <div className="biz-error">{err}</div> : null}

      {openAttention ? (
        <div className="shop-warn">
          <strong>{openAttention.note || "Needs attention"}</strong> · for {ago(openAttention.since)}.{" "}
          {openAttention.kind === "late" ? "The seller has not marked the order ready. Call them, or send the order to another seller below." : null}
          {openAttention.kind === "cannot_supply" ? "The seller said it cannot supply this part. Send the order to another seller below, or cancel it." : null}
          {openAttention.kind === "claim" ? "The seller's payout is held until the claim is settled." : null}
          {openAttention.kind === "wrong_part" ? "The part is now hidden for this car. Order the right one or ask the seller to replace it." : null}
          {openAttention.kind === "cancelled_after_pickup" ? "The part is out with a technician or courier and must go back to the seller." : null}
        </div>
      ) : null}

      <StepTracker order={order} />

      <div className="shop-order-sum">
        <StatTile icon="cash" label="Customer pays" value={money(order.totals.total)} hint={PAYMENT_LABEL[order.payment?.method] || order.payment?.method} tone="brand" />
        <StatTile icon="percent" label="Sanad's share" value={money(order.totals.commission)} hint={`${order.items[0]?.commissionPct ?? "—"}% of the parts`} />
        <StatTile icon="store" label="Seller gets" value={money(order.totals.sellerPayout)} hint={PAYOUT_LABEL[order.payout?.status] || order.payout?.status} tone="muted" />
        <StatTile
          icon={order.mode === "fitting" ? "wrench" : "truck"}
          label={order.mode === "fitting" ? "Deliver and fit" : "Delivery only"}
          value={order.slot?.date ? `${order.slot.date}` : "As soon as possible"}
          hint={order.slot?.from ? `${order.slot.from}${order.slot.to ? ` – ${order.slot.to}` : ""}` : `Placed ${when(order.createdAt)}`}
          tone="muted"
        />
      </div>

      <div className="shop-cols">
        <div style={{ display: "grid", gap: 20 }}>
          <div className="shop-card">
            <div className="shop-card-head">
              <h3>What was ordered</h3>
              <span className="biz-muted">Placed {when(order.createdAt)} · from the {order.source}</span>
            </div>
            <table className="shop-cat-table">
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Qty</th>
                  <th>Price</th>
                  <th>Our share</th>
                  <th>Fitting</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((i, idx) => (
                  <tr key={idx}>
                    <td>
                      <div className="shop-item-row">
                        <Thumb category={i.category} size={44} />
                        <div>
                          <div className="biz-name">{i.name}</div>
                          <div className="biz-muted">
                            {CATEGORY_ONE[i.category] || i.category}
                            {i.partNumber ? ` · ${i.partNumber}` : ""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>{i.qty}</td>
                    <td>{money(i.unitPrice)}</td>
                    <td>{i.commissionPct}%</td>
                    <td>{i.fittingFee ? money(i.fittingFee) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="shop-margin-lines" style={{ marginTop: 12, maxWidth: 360, marginLeft: "auto" }}>
              <div className="shop-margin-line">
                <span>Parts</span>
                <span>{money(order.totals.parts)}</span>
              </div>
              {order.totals.fitting ? (
                <div className="shop-margin-line">
                  <span>Fitting</span>
                  <span>{money(order.totals.fitting)}</span>
                </div>
              ) : null}
              <div className="shop-margin-line">
                <span>Delivery</span>
                <span>{money(order.totals.delivery)}</span>
              </div>
              <div className="shop-margin-line is-total">
                <span>Customer pays</span>
                <span className="shop-margin-value">{money(order.totals.total)}</span>
              </div>
              <div className="shop-margin-line">
                <span>Our share of the parts</span>
                <span>{money(order.totals.commission)}</span>
              </div>
              <div className="shop-margin-line">
                <span>Seller gets for the parts</span>
                <span>{money(order.totals.sellerPayout)}</span>
              </div>
            </div>
            <div className="shop-split">
              <div className="shop-split-title">Where the customer's money goes</div>
              <SegmentBar segments={orderMoneySegments(order.totals)} format={(v) => money(v)} />
            </div>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Customer and car</h3>
            </div>
            <dl className="shop-kv">
              <dt className="shop-kv-ico">
                <Icon name="user" size={14} /> Name
              </dt>
              <dd>{order.customer?.name || "—"}</dd>
              <dt className="shop-kv-ico">
                <Icon name="phone" size={14} /> Phone
              </dt>
              <dd>{order.customer?.phone || "—"}</dd>
              <dt className="shop-kv-ico">
                <Icon name="car" size={14} /> Car
              </dt>
              <dd>{order.car?.makeName ? `${order.car.makeName} ${order.car.modelName || ""} ${order.car.year || ""}`.trim() : "—"}</dd>
              <dt>Plate</dt>
              <dd>{order.car?.plate || "—"}</dd>
              <dt className="shop-kv-ico">
                <Icon name="pin" size={14} /> Address
              </dt>
              <dd>
                {order.address?.text || "—"}
                {order.address?.zone ? ` · Zone ${order.address.zone}` : ""}
                {order.address?.street ? `, Street ${order.address.street}` : ""}
                {order.address?.building ? `, Building ${order.address.building}` : ""}
              </dd>
              <dt>When</dt>
              <dd>{order.slot?.date ? `${order.slot.date} ${order.slot.from || ""}${order.slot.to ? ` – ${order.slot.to}` : ""}` : "As soon as possible"}</dd>
              {order.note ? (
                <>
                  <dt>Note</dt>
                  <dd>{order.note}</dd>
                </>
              ) : null}
            </dl>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>
                <Icon name="history" size={16} /> History
              </h3>
            </div>
            <ul className="shop-timeline">
              {[...order.events].reverse().map((e, idx) => (
                <li key={idx}>
                  <span>{when(e.at)}</span>
                  <span>
                    <strong>{ORDER_STATUS_LABEL[e.status] || e.status}</strong>
                    {e.note ? ` · ${e.note}` : ""} <span className="biz-muted">({e.by})</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Seller</h3>
              {seller ? <Link to={`/shop/sellers/${seller.id}`}>Open</Link> : null}
            </div>
            {seller ? (
              <dl className="shop-kv">
                <dt>Name</dt>
                <dd>
                  <div className="shop-who">
                    <Avatar name={seller.name} logo={seller.logo} size={32} />
                    <div>
                      <div className="biz-name">{seller.name}</div>
                      {order.movedFrom ? <div className="biz-muted">Moved from another seller</div> : null}
                    </div>
                  </div>
                </dd>
                <dt className="shop-kv-ico">
                  <Icon name="phone" size={14} /> Phone
                </dt>
                <dd>{seller.phone || "—"}</dd>
                <dt className="shop-kv-ico">
                  <Icon name="pin" size={14} /> Pickup from
                </dt>
                <dd>{seller.address?.text || "—"}</dd>
                <dt>Ready by</dt>
                <dd>
                  {when(order.readyBy)}
                  {order.readyAt ? <div className="biz-muted">Marked ready {when(order.readyAt)}</div> : null}
                </dd>
                <dt>Pickup code</dt>
                <dd>
                  <span className="shop-code">{order.pickupCode}</span>
                  <div className="shop-hint">The technician or courier shows this at the counter.</div>
                </dd>
              </dl>
            ) : (
              <Empty>Seller not found</Empty>
            )}
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Money</h3>
            </div>
            <dl className="shop-kv">
              <dt>Payment</dt>
              <dd>
                {PAYMENT_LABEL[order.payment?.method] || order.payment?.method} ·{" "}
                <Pill tone={order.payment?.status === "paid" ? "green" : order.payment?.status === "refunded" ? "red" : "muted"}>
                  {order.payment?.status === "paid" ? `Paid ${when(order.payment.paidAt)}` : order.payment?.status === "refunded" ? "Refunded" : "Unpaid"}
                </Pill>
              </dd>
              <dt>Seller payout</dt>
              <dd>
                <Pill tone={PAYOUT_TONE[order.payout?.status] || "muted"}>{PAYOUT_LABEL[order.payout?.status] || order.payout?.status}</Pill>
                {order.payout?.heldReason ? <div className="biz-muted">{order.payout.heldReason}</div> : null}
                {order.payout?.paidAt ? (
                  <div className="biz-muted">
                    Paid {when(order.payout.paidAt)}
                    {order.payout.reference ? ` · ${order.payout.reference}` : ""}
                  </div>
                ) : null}
              </dd>
              {order.mode === "delivery" && order.commissionDue?.status && order.commissionDue.status !== "none" ? (
                <>
                  <dt>Sanad&apos;s share</dt>
                  <dd>
                    <Pill tone={order.commissionDue.status === "paid" ? "green" : "amber"}>
                      {order.commissionDue.status === "paid" ? "Received" : "Owed by the seller"}
                    </Pill>
                    <div className="biz-muted">
                      {money(order.totals.commission)}: the seller&apos;s courier collected the cash
                      {order.commissionDue.paidAt ? ` · received ${when(order.commissionDue.paidAt)}` : ""}
                      {order.commissionDue.reference ? ` · ${order.commissionDue.reference}` : ""}
                    </div>
                  </dd>
                </>
              ) : null}
              {order.cancellation?.at ? (
                <>
                  <dt>Cancelled</dt>
                  <dd>
                    {when(order.cancellation.at)} by {order.cancellation.by}
                    {order.cancellation.reason ? ` · ${order.cancellation.reason}` : ""}
                    {order.cancellation.fee ? <div>Cancellation fee {money(order.cancellation.fee)}</div> : null}
                  </dd>
                </>
              ) : null}
              {order.claim?.openedAt ? (
                <>
                  <dt>Claim</dt>
                  <dd>
                    {order.claim.reason || "—"} · opened {when(order.claim.openedAt)}
                    {order.claim.resolution ? <div>Settled: {order.claim.resolution}</div> : null}
                  </dd>
                </>
              ) : null}
            </dl>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Actions</h3>
            </div>
            <div className="shop-actions">
              {steps.map((s) => (
                <button key={s} type="button" className="shop-btn-small is-primary" disabled={acting} onClick={() => run("status", { to: s })}>
                  {STEP_LABEL[s] || s}
                </button>
              ))}
              {openAttention?.kind === "late" || ["new", "preparing", "ready"].includes(order.status) ? (
                <button
                  type="button"
                  className="shop-btn-small"
                  onClick={() => open("move_seller", "Send to another seller", alternatives[0] ? { pick: `${alternatives[0].sellerId}|${alternatives[0].productId}` } : {})}
                >
                  Send to another seller
                </button>
              ) : null}
              {["collected", "out_for_delivery"].includes(order.status) && openAttention?.kind !== "wrong_part" ? (
                <button type="button" className="shop-btn-small" onClick={() => open("wrong_part", "Technician refused: wrong part")}>
                  Wrong part
                </button>
              ) : null}
              {hasPart && !order.claim?.openedAt ? (
                <button type="button" className="shop-btn-small" onClick={() => open("open_claim", "Open a customer claim")}>
                  Customer claim
                </button>
              ) : null}
              {order.claim?.openedAt && !order.claim?.resolvedAt ? (
                <button type="button" className="shop-btn-small is-primary" onClick={() => open("resolve_claim", "Settle the claim", { resolution: "replaced" })}>
                  Settle claim
                </button>
              ) : null}
              {order.payout?.status === "pending" ? (
                <>
                  <button type="button" className="shop-btn-small" onClick={() => open("hold_payout", "Hold the seller's payout")}>
                    Hold payout
                  </button>
                  {hasPart ? (
                    <button type="button" className="shop-btn-small" onClick={() => open("mark_payout_paid", "Mark the seller paid")}>
                      Seller paid
                    </button>
                  ) : null}
                </>
              ) : null}
              {order.commissionDue?.status === "due" ? (
                <button type="button" className="shop-btn-small" onClick={() => open("mark_commission_paid", "Sanad's share received from the seller")}>
                  Share received
                </button>
              ) : null}
              {order.payout?.status === "held" ? (
                <button type="button" className="shop-btn-small" disabled={acting} onClick={() => run("release_payout")}>
                  Release payout
                </button>
              ) : null}
              {openAttention && ["cancelled_after_pickup", "wrong_part"].includes(openAttention.kind) ? (
                <button type="button" className="shop-btn-small" disabled={acting} onClick={() => run("return_to_seller")}>
                  Part returned to seller
                </button>
              ) : null}
              {openAttention && openAttention.kind !== "claim" ? (
                <button type="button" className="shop-btn-small" disabled={acting} onClick={() => run("resolve_attention")}>
                  Nothing more to do
                </button>
              ) : null}
              {canCancel ? (
                <button type="button" className="shop-btn-small is-danger" onClick={() => open("cancel", "Cancel the order")}>
                  Cancel order
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {dialog ? (
        <Modal title={dialog.title} onClose={() => setDialog(null)}>
          {dialog.action === "move_seller" ? (
            <>
              {alternatives.length ? (
                <Field label="Seller that has the same part">
                  <select value={form.pick || ""} onChange={(e) => setForm({ ...form, pick: e.target.value })}>
                    <option value="">Choose…</option>
                    {alternatives.map((a) => (
                      <option key={a.productId} value={`${a.sellerId}|${a.productId}`}>
                        {a.sellerName} · {a.name} · {money(a.price)} · {a.stock} in stock
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <p className="shop-hint">No other seller has this part number live. Add it to another seller first, under Products.</p>
              )}
              <div className="biz-actions">
                <button
                  type="button"
                  className="biz-btn-primary"
                  disabled={!form.pick || acting}
                  onClick={() => {
                    const [sellerId, productId] = form.pick.split("|");
                    run("move_seller", { sellerId, productId });
                  }}
                >
                  Move the order
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Keep it
                </button>
              </div>
            </>
          ) : null}

          {dialog.action === "wrong_part" ? (
            <>
              <Field label="What was wrong" hint="The part is hidden for this car so it is not sold for it again.">
                <input type="text" value={form.note || ""} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Terminals the other way round" />
              </Field>
              <div className="biz-actions">
                <button type="button" className="biz-btn-primary" disabled={acting} onClick={() => run("wrong_part", { note: form.note })}>
                  Mark wrong part
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Back
                </button>
              </div>
            </>
          ) : null}

          {dialog.action === "open_claim" ? (
            <>
              <Field label="What the customer says">
                <textarea value={form.reason || ""} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Battery dead after two days" />
              </Field>
              <div className="biz-actions">
                <button type="button" className="biz-btn-primary" disabled={acting || !form.reason} onClick={() => run("open_claim", { reason: form.reason })}>
                  Open the claim
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Back
                </button>
              </div>
            </>
          ) : null}

          {dialog.action === "resolve_claim" ? (
            <>
              <Field label="How it ends">
                <select value={form.resolution} onChange={(e) => setForm({ ...form, resolution: e.target.value })}>
                  <option value="replaced">Replaced: the seller gives a new part</option>
                  <option value="refunded">Refunded: the customer gets the money back</option>
                  <option value="refused">Refused: the claim does not hold</option>
                </select>
              </Field>
              <p className="shop-hint">Replaced or refused releases the seller's payout. Refunded cancels it.</p>
              <div className="biz-actions">
                <button type="button" className="biz-btn-primary" disabled={acting} onClick={() => run("resolve_claim", { resolution: form.resolution })}>
                  Settle
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Back
                </button>
              </div>
            </>
          ) : null}

          {dialog.action === "hold_payout" ? (
            <>
              <Field label="Why">
                <input type="text" value={form.reason || ""} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Waiting for the seller's statement" />
              </Field>
              <div className="biz-actions">
                <button type="button" className="biz-btn-primary" disabled={acting} onClick={() => run("hold_payout", { reason: form.reason })}>
                  Hold
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Back
                </button>
              </div>
            </>
          ) : null}

          {dialog.action === "mark_commission_paid" ? (
            <>
              <Field label="Reference" hint={`The seller hands Sanad ${money(order.totals.commission)}, its share of this order.`}>
                <input type="text" value={form.reference || ""} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="Receipt, bank or Fawran reference" />
              </Field>
              <div className="biz-actions">
                <button type="button" className="biz-btn-primary" disabled={acting} onClick={() => run("mark_commission_paid", { reference: form.reference })}>
                  Mark received
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Back
                </button>
              </div>
            </>
          ) : null}

          {dialog.action === "mark_payout_paid" ? (
            <>
              <Field label="Transfer reference" hint={`Pays the seller ${money(order.totals.sellerPayout)} for the parts.`}>
                <input type="text" value={form.reference || ""} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="Bank or Fawran reference" />
              </Field>
              <div className="biz-actions">
                <button type="button" className="biz-btn-primary" disabled={acting} onClick={() => run("mark_payout_paid", { reference: form.reference })}>
                  Mark paid
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Back
                </button>
              </div>
            </>
          ) : null}

          {dialog.action === "cancel" ? (
            <>
              <Field label="Reason">
                <input type="text" value={form.reason || ""} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Customer changed their mind" />
              </Field>
              {["collected", "out_for_delivery"].includes(order.status) ? (
                <Field label="Cancellation fee" hint="Leave empty for the fee set under Settings.">
                  <input type="number" min="0" value={form.fee ?? ""} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
                </Field>
              ) : null}
              <div className="biz-actions">
                <button
                  type="button"
                  className="biz-btn-danger"
                  disabled={acting}
                  onClick={() => run("cancel", { reason: form.reason, fee: form.fee === "" || form.fee == null ? undefined : Number(form.fee) })}
                >
                  Cancel the order
                </button>
                <button type="button" className="biz-btn-secondary" onClick={() => setDialog(null)}>
                  Keep it
                </button>
              </div>
            </>
          ) : null}
          {err ? <div className="biz-error">{err}</div> : null}
        </Modal>
      ) : null}
    </ShopPage>
  );
}
