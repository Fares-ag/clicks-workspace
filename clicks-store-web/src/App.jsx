import React from "react";
import { Route, Routes } from "react-router-dom";
import { t } from "./i18n.js";
import { errorText } from "./api.js";
import { useShop } from "./shop.jsx";
import Layout from "./components/Layout.jsx";
import Home from "./pages/Home.jsx";
import List from "./pages/List.jsx";
import Product from "./pages/Product.jsx";
import Cart from "./pages/Cart.jsx";
import Orders from "./pages/Orders.jsx";
import OrderPage from "./pages/OrderPage.jsx";
import Help from "./pages/Help.jsx";
import NotFound from "./pages/NotFound.jsx";

export default function App() {
  const { metaError, reloadMeta } = useShop();
  return (
    <Layout>
      {metaError && (
        <div className="sp-wrap">
          <div className="sp-alert">
            {errorText(metaError)}{" "}
            <button type="button" className="sp-linkbtn" onClick={reloadMeta}>
              {t("Try again")}
            </button>
          </div>
        </div>
      )}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/c/:category" element={<List kind="category" />} />
        <Route path="/offers" element={<List kind="offers" />} />
        <Route path="/search" element={<List kind="search" />} />
        <Route path="/all" element={<List kind="all" />} />
        <Route path="/p/:id/:slug?" element={<Product />} />
        <Route path="/cart" element={<Cart />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/orders/:number" element={<OrderPage />} />
        <Route path="/help" element={<Help />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  );
}
