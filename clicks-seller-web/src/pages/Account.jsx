import React, { useState } from "react";
import { post, keepsSignIn, setToken } from "../api.js";
import { useAuth } from "../auth.jsx";
import { t, otherLang, otherLangLabel, setLang } from "../i18n.js";
import { percent } from "../format.js";
import { Button, Card, ErrorBox, Field, Notice, Page, Phone, Pill } from "../components/ui.jsx";
import { Avatar, CATEGORY_ORDER, CATEGORY_PLURAL, CategoryArt } from "../components/visuals.jsx";

/** The login, the shop as Sanad has it, Sanad's share per kind of part, and a new password. */
export default function Account() {
  const auth = useAuth();
  const { seller, user, country } = auth;
  const [form, setForm] = useState({ current: "", next: "", again: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const change = async (e) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (form.next.length < 10) return setError({ message: t("The new password needs at least 10 characters") });
    if (form.next !== form.again) return setError({ message: t("The two new passwords are not the same") });
    setBusy(true);
    try {
      const res = await post("/auth/password", { current: form.current, next: form.next });
      // Every other device is signed out; this one carries on with the new sign-in.
      setToken(res.token, { remember: keepsSignIn() });
      setForm({ current: "", next: "", again: "" });
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const categories = CATEGORY_ORDER.filter((c) => seller.categories.includes(c));
  return (
    <Page title={t("Account")}>
      <div className="sc-cols sc-cols--even">
        <Card title={t("Your shop")} icon="store">
          <div className="sc-shop-head">
            <Avatar name={seller.name} logo={seller.logo} size={52} />
            <div>
              <strong>{seller.name}</strong>
              {seller.nameAr ? <div dir="rtl">{seller.nameAr}</div> : null}
              <Pill tone={seller.status === "paused" ? "red" : "green"}>{t(seller.status === "paused" ? "Paused" : "Selling")}</Pill>
            </div>
          </div>
          <dl className="sc-kv">
            <dt>{t("Phone")}</dt>
            <dd>{seller.phone ? <Phone number={seller.phone} /> : "—"}</dd>
            <dt>{t("Pickup address")}</dt>
            <dd>{seller.address || "—"}</dd>
            <dt>{t("Delivery")}</dt>
            <dd>{seller.hasCourier ? t("Your own courier delivers orders without fitting") : t("Sanad RSA technicians collect every order")}</dd>
            <dt>{t("Market")}</dt>
            <dd>{country?.name}</dd>
          </dl>
          <p className="sc-muted sc-small">{t("To change these details, call your Sanad contact.")}</p>
        </Card>

        <Card title={t("Sanad's share")} icon="percent">
          <p className="sc-muted sc-small">{t("Sanad keeps this share of the price of each part sold. You get the rest.")}</p>
          <ul className="sc-shares">
            {(categories.length ? categories : CATEGORY_ORDER).map((c) => (
              <li key={c}>
                <CategoryArt category={c} size={34} />
                <span>{t(CATEGORY_PLURAL[c])}</span>
                <strong>{percent(auth.me.shares?.[c] ?? 0)}</strong>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={t("Your login")} icon="user">
          <dl className="sc-kv">
            <dt>{t("Name")}</dt>
            <dd>{user.name}</dd>
            <dt>{t("Email")}</dt>
            <dd dir="ltr">{user.email}</dd>
            <dt>{t("Role")}</dt>
            <dd>{t(auth.isOwner ? "Owner: orders, stock, prices, new parts and the statement" : "Staff: orders and stock")}</dd>
            <dt>{t("Language")}</dt>
            <dd>
              <button type="button" className="sc-link" onClick={() => setLang(otherLang)}>
                {otherLangLabel}
              </button>
            </dd>
          </dl>
        </Card>

        <Card title={t("Change your password")} icon="lock">
          <form onSubmit={change} className="sc-form-stack">
            <Field label={t("Current password")}>
              <input type="password" autoComplete="current-password" dir="ltr" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} required />
            </Field>
            <Field label={t("New password")} hint={t("At least 10 characters.")}>
              <input type="password" autoComplete="new-password" dir="ltr" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} required />
            </Field>
            <Field label={t("New password again")}>
              <input type="password" autoComplete="new-password" dir="ltr" value={form.again} onChange={(e) => setForm({ ...form, again: e.target.value })} required />
            </Field>
            <ErrorBox error={error} />
            {done ? <Notice tone="green" icon="check">{t("Password changed. Your other devices are signed out.")}</Notice> : null}
            <Button kind="primary" icon="lock" busy={busy} type="submit">
              {t("Change password")}
            </Button>
          </form>
        </Card>
      </div>
    </Page>
  );
}
