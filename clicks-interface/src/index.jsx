// Entry point for Clicks Interface

import React from "react";
import ReactDOM from "react-dom/client";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router-dom";
import { ConfigProvider } from "antd";
import App from "./App.jsx";
import store from "./store/store";
import "./styles/theme.css";
import "./styles/global.css";
import "./styles/admin-page.css";
import "./styles/responsive.css";
import "./styles/fonts.css";
import "./styles/brand.css";
import "./styles/consistency.css";
import "./styles/head-office-blue.css";
import { detectShell } from "./utils/shell";



// Head office wears the blue Sanad look of the QTree HQ phone app (see
// styles/head-office-blue.css); the country admin stays Sanad red.
const headOffice = detectShell() === "super";
if (headOffice) {
  document.documentElement.classList.add("ho-blue");
  document.title = "QTree HQ";
  const icon = document.querySelector('link[rel="icon"]');
  if (icon) icon.href = "/logo/qtree-icon.png";
}

// Ant Design components (tables, switches, pop-ups) follow the Sanad brand
// instead of the library's default blue. Colours only; behaviour is untouched.
const antTheme = {
  token: {
    colorPrimary: headOffice ? "#0E3B50" : "#981F1F",
    colorLink: headOffice ? "#0E3B50" : "#981F1F",
    borderRadius: 8,
    fontFamily: headOffice
      ? '"Titillium Web", "Helvetica Neue", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      : '"Helvetica Neue", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
};

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <Provider store={store}>
    <BrowserRouter>
      <ConfigProvider theme={antTheme}>
        <App />
      </ConfigProvider>
    </BrowserRouter>
  </Provider>
);
