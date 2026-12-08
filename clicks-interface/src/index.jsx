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



// Ant Design components (tables, switches, pop-ups) follow the Sanad brand
// instead of the library's default blue. Colours only; behaviour is untouched.
const antTheme = {
  token: {
    colorPrimary: "#981F1F",
    colorLink: "#981F1F",
    borderRadius: 8,
    fontFamily: '"Helvetica Neue", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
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
