import React, { useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import {
  useGetShopSellerQuery,
  useUpdateShopSellerMutation,
  useCreateShopSellerUserMutation,
  useUpdateShopSellerUserMutation,
  useResetShopSellerUserPasswordMutation,
} from "../../store/shopApi";
import { SellerForm } from "./ShopSellers.jsx";
import {
  ShopPage,
  Loading,
  Empty,
  Modal,
  Field,
  Pill,
  StatusPill,
  ModePill,
  money,
  pct,
  when,
  CATEGORY_ONE,
  PRODUCT_STATUS_LABEL,
  PRODUCT_STATUS_TONE,
  SELLER_STATUS_LABEL,
  STANDING_LABEL,
  errorText,
} from "./shopShared.jsx";
import { Avatar, StatTile, CategoryChips, Thumb, Meter, Icon } from "./shopVisuals.jsx";

const STATUS_TONE = { new: "blue", active: "green", paused: "muted" };

export default function ShopSellerDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, isLoading, error } = useGetShopSellerQuery(id);
  const [update, { isLoading: saving }] = useUpdateShopSellerMutation();
  const [createUser, { isLoading: creatingUser }] = useCreateShopSellerUserMutation();
  const [updateUser] = useUpdateShopSellerUserMutation();
  const [resetPassword] = useResetShopSellerUserPasswordMutation();

  const [editing, setEditing] = useState(false);
  const [editErr, setEditErr] = useState("");
  const [addUser, setAddUser] = useState(false);
  const [newUser, setNewUser] = useState({ name: "", email: "", phone: "", password: "", role: "owner" });
  const [userErr, setUserErr] = useState("");
  const [resetFor, setResetFor] = useState(null);
  const [resetPw, setResetPw] = useState("");
  const [resetMsg, setResetMsg] = useState("");
  const [tab, setTab] = useState("products");

  const seller = data?.seller;

  if (isLoading) {
    return (
      <ShopPage title="Seller" active="sellers">
        <Loading />
      </ShopPage>
    );
  }
  if (error || !seller) {
    return (
      <ShopPage title="Seller" active="sellers">
        <Empty>{errorText(error, "Seller not found")}</Empty>
      </ShopPage>
    );
  }

  const perf = data.performance;

  const onEdit = async (body) => {
    setEditErr("");
    try {
      await update({ id, ...body }).unwrap();
      setEditing(false);
    } catch (e) {
      setEditErr(errorText(e));
    }
  };

  const onAddUser = async (e) => {
    e.preventDefault();
    setUserErr("");
    try {
      await createUser({ sellerId: id, ...newUser }).unwrap();
      setAddUser(false);
      setNewUser({ name: "", email: "", phone: "", password: "", role: "owner" });
    } catch (ex) {
      setUserErr(errorText(ex));
    }
  };

  const onReset = async (e) => {
    e.preventDefault();
    setResetMsg("");
    try {
      await resetPassword({ sellerId: id, userId: resetFor.id, password: resetPw }).unwrap();
      setResetMsg("Password changed. Every device of this login is signed out.");
      setResetPw("");
    } catch (ex) {
      setResetMsg(errorText(ex));
    }
  };

  return (
    <ShopPage
      title={
        <span className="shop-order-head">
          <button type="button" className="biz-back" style={{ margin: 0 }} onClick={() => navigate("/shop/sellers")}>
            ← Sellers
          </button>
          <span className="shop-seller-head">
            <Avatar name={seller.name} logo={seller.logo} size={44} />
            <span>{seller.name}</span>
          </span>
          <Pill tone={STATUS_TONE[seller.status]}>{SELLER_STATUS_LABEL[seller.status]}</Pill>
        </span>
      }
      active="sellers"
      actions={
        <>
          <button type="button" className="biz-btn-secondary" onClick={() => setEditing(true)}>
            Edit seller
          </button>
          <button type="button" className="biz-add-btn" onClick={() => navigate(`/shop/products?seller=${id}&add=1`)}>
            <span>+</span>
            Add a part
          </button>
        </>
      }
    >
      <div className="shop-kpis">
        <StatTile icon="cart" label="Orders" value={perf?.orders ?? 0} hint={perf ? `${pct(perf.sharePct)} of the shop` : ""} />
        <StatTile icon="clock" label="Ready on time" value={perf?.onTimePct == null ? "—" : pct(perf.onTimePct)} hint={perf?.onTimePct == null ? "No order marked ready yet" : <Meter value={perf.onTimePct} width={140} />} />
        <StatTile icon="flag" label="Claims" value={perf?.claims ?? 0} tone={perf?.claims ? "red" : "muted"} />
        <StatTile icon="shield" label="Standing" value={STANDING_LABEL[perf?.standing] || "New"} hint={`Sales ${money(perf?.sales || 0)}`} tone="brand" />
      </div>

      <div className="shop-cols">
        <div className="shop-card">
          <div className="shop-card-head">
            <div className="shop-filters">
              <button type="button" className={`shop-chip${tab === "products" ? " is-active" : ""}`} onClick={() => setTab("products")}>
                Parts ({data.products.length})
              </button>
              <button type="button" className={`shop-chip${tab === "orders" ? " is-active" : ""}`} onClick={() => setTab("orders")}>
                Orders ({data.orders.length})
              </button>
            </div>
            {tab === "products" ? <Link to={`/shop/products?seller=${id}`}>Manage parts</Link> : <Link to={`/shop/orders?seller=${id}`}>All orders</Link>}
          </div>
          {tab === "products" ? (
            data.products.length ? (
              <div className="biz-table-wrap">
                <table className="biz-table responsive-table">
                  <thead>
                    <tr>
                      <th>Part</th>
                      <th>Price</th>
                      <th>Stock</th>
                      <th>Sold</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.products.map((p) => (
                      <tr key={p.id} onClick={() => navigate(`/shop/products?seller=${id}&edit=${p.id}`)}>
                        <td data-label="Part">
                          <div className="shop-who">
                            <Thumb photo={p.photos?.[0]} category={p.category} size={40} />
                            <div>
                              <div className="biz-name">{p.name}</div>
                              <div className="biz-muted">
                                {CATEGORY_ONE[p.category]}
                                {p.partNumber ? ` · ${p.partNumber}` : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td data-label="Price">
                          {money(p.price)}
                          {p.salePrice != null ? <div className="biz-muted">Now {money(p.salePrice)}</div> : null}
                        </td>
                        <td data-label="Stock">{p.stock}</td>
                        <td data-label="Sold">{p.soldCount}</td>
                        <td data-label="Status">
                          <Pill tone={PRODUCT_STATUS_TONE[p.status]}>{PRODUCT_STATUS_LABEL[p.status]}</Pill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No parts yet. Add the first one with "Add a part".</Empty>
            )
          ) : data.orders.length ? (
            <div className="biz-table-wrap">
              <table className="biz-table responsive-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Parts</th>
                    <th>How</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Placed</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.id} onClick={() => navigate(`/shop/orders/${o.id}`)}>
                      <td data-label="Order">
                        <div className="biz-name">{o.number}</div>
                      </td>
                      <td data-label="Parts">{o.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ""}${i.name}`).join(", ")}</td>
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
            <Empty>No orders yet.</Empty>
          )}
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          <div className="shop-card">
            <div className="shop-card-head">
              <h3>Details</h3>
            </div>
            <dl className="shop-kv">
              <dt>Arabic name</dt>
              <dd>{seller.nameAr || "—"}</dd>
              <dt className="shop-kv-ico">
                <Icon name="user" size={14} /> Contact
              </dt>
              <dd>
                {seller.contactPerson || "—"}
                <div className="biz-muted">
                  {seller.phone}
                  {seller.email ? ` · ${seller.email}` : ""}
                </div>
              </dd>
              <dt className="shop-kv-ico">
                <Icon name="pin" size={14} /> Pickup from
              </dt>
              <dd>{seller.address?.text || "—"}</dd>
              <dt>Sells</dt>
              <dd>
                <CategoryChips categories={seller.categories} size={22} />
              </dd>
              <dt className="shop-kv-ico">
                <Icon name="percent" size={14} /> Our share
              </dt>
              <dd>{seller.commissionPct == null ? "The category's share (Settings)" : pct(seller.commissionPct)}</dd>
              <dt className="shop-kv-ico">
                <Icon name="truck" size={14} /> Courier
              </dt>
              <dd>{seller.hasCourier ? "Delivers on its own" : "No courier: fitting orders only"}</dd>
              <dt>New parts</dt>
              <dd>{seller.autoApprove ? "Go live at once" : "Wait for Sanad's approval"}</dd>
              <dt>Finance</dt>
              <dd>{seller.vendorName || <span className="biz-muted">Not linked to a finance supplier yet</span>}</dd>
              {seller.notes ? (
                <>
                  <dt>Notes</dt>
                  <dd>{seller.notes}</dd>
                </>
              ) : null}
            </dl>
          </div>

          <div className="shop-card">
            <div className="shop-card-head">
              <h3>
                <Icon name="key" size={16} /> Seller centre logins
              </h3>
              <button type="button" className="shop-btn-small" onClick={() => setAddUser(true)}>
                + Add login
              </button>
            </div>
            {data.users.length ? (
              <table className="shop-cat-table">
                <tbody>
                  {data.users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="biz-name">{u.name}</div>
                        <div className="biz-muted">
                          {u.email} · {u.role === "owner" ? "Owner" : "Staff"}
                          {u.lastLoginAt ? ` · last in ${when(u.lastLoginAt)}` : " · never signed in"}
                        </div>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div className="shop-row-actions" style={{ justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="shop-btn-small"
                            onClick={() => {
                              setResetFor(u);
                              setResetPw("");
                              setResetMsg("");
                            }}
                          >
                            Password
                          </button>
                          <button type="button" className={`shop-btn-small${u.isActive ? " is-danger" : ""}`} onClick={() => updateUser({ sellerId: id, userId: u.id, isActive: !u.isActive })}>
                            {u.isActive ? "Switch off" : "Switch on"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="shop-hint">No logins yet. The seller centre site comes in the next step; the logins made here will work on it.</p>
            )}
          </div>
        </div>
      </div>

      {editing ? (
        <Modal title="Edit seller" onClose={() => setEditing(false)} width={640}>
          <SellerForm
            initial={{
              name: seller.name,
              nameAr: seller.nameAr,
              contactPerson: seller.contactPerson,
              phone: seller.phone,
              email: seller.email,
              addressText: seller.address?.text || "",
              hasCourier: seller.hasCourier,
              categories: seller.categories,
              commissionPct: seller.commissionPct == null ? "" : seller.commissionPct,
              autoApprove: seller.autoApprove,
              notes: seller.notes,
              status: seller.status,
            }}
            onSubmit={onEdit}
            saving={saving}
            error={editErr}
            onCancel={() => setEditing(false)}
          />
        </Modal>
      ) : null}

      {addUser ? (
        <Modal title="Add a seller centre login" onClose={() => setAddUser(false)}>
          <form onSubmit={onAddUser}>
            <div className="biz-form-grid">
              <Field label="Name">
                <input type="text" value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} required />
              </Field>
              <Field label="Role">
                <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
                  <option value="owner">Owner (prices, statements)</option>
                  <option value="staff">Staff (orders, stock)</option>
                </select>
              </Field>
              <Field label="Email">
                <input type="email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} required />
              </Field>
              <Field label="Phone">
                <input type="tel" value={newUser.phone} onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })} />
              </Field>
              <Field label="Password" full hint="At least 10 characters. Give it to the seller by phone, not by email.">
                <input type="text" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} required minLength={10} />
              </Field>
            </div>
            {userErr ? <div className="biz-error">{userErr}</div> : null}
            <div className="biz-actions">
              <button type="submit" className="biz-btn-primary" disabled={creatingUser}>
                Add login
              </button>
              <button type="button" className="biz-btn-secondary" onClick={() => setAddUser(false)}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {resetFor ? (
        <Modal title={`New password for ${resetFor.name}`} onClose={() => setResetFor(null)}>
          <form onSubmit={onReset}>
            <Field label="New password" hint="At least 10 characters.">
              <input type="text" value={resetPw} onChange={(e) => setResetPw(e.target.value)} required minLength={10} />
            </Field>
            {resetMsg ? <div className={resetMsg.startsWith("Password changed") ? "shop-ok" : "biz-error"}>{resetMsg}</div> : null}
            <div className="biz-actions">
              <button type="submit" className="biz-btn-primary">
                Change password
              </button>
              <button type="button" className="biz-btn-secondary" onClick={() => setResetFor(null)}>
                Close
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </ShopPage>
  );
}
