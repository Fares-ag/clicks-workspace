import React from "react";
import { Link } from "react-router-dom";
import { t } from "../i18n.js";
import { useSeo } from "../seo.js";

export default function NotFound() {
  useSeo({ title: t("Page not found"), noindex: true });
  return (
    <div className="sp-wrap sp-section">
      <div className="sp-empty">
        <h1>{t("This page is not on the shop")}</h1>
        <p className="sp-muted">{t("The part may have sold out, or the address has a typo.")}</p>
        <Link className="sp-btn sp-btn--red" to="/">
          {t("Back to the shop")}
        </Link>
      </div>
    </div>
  );
}
