import React from "react";
import ReactDOM from "react-dom/client";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import store from "./store/store";
import "./styles/reset.css";
import "./styles/theme.css";
import "./styles/global.css";
import "./styles/admin-page.css";
import "./styles/responsive.css";
import "./styles/fonts.css";
// Last, so the shared look wins over each page's own control styles.
import "./styles/ui.css";

// Open the connection to the API while the app is still starting, so the
// first data request does not also pay for the handshake.
const apiBase = import.meta.env.VITE_API_BASE_URL || "";
if (/^https?:\/\//i.test(apiBase)) {
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = new URL(apiBase).origin;
  link.crossOrigin = "anonymous";
  document.head.appendChild(link);
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <Provider store={store}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </Provider>
);
