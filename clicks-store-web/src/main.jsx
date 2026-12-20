import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { ShopProvider } from "./shop.jsx";
import { applyLang } from "./i18n.js";
import { startTagManager } from "./gtm.js";
import "./styles.css";

applyLang();
startTagManager();

ReactDOM.createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <ShopProvider>
      <App />
    </ShopProvider>
  </BrowserRouter>
);
