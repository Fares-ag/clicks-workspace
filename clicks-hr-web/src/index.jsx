import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { AuthProvider } from "./auth.jsx";
// The admin's look, as the finance portal carries it.
import "./styles/reset.css";
import "./styles/theme.css";
import "./styles/global.css";
import "./styles/admin-page.css";
import "./styles/responsive.css";
import "./styles/fonts.css";
// Last, so the shared look wins over each page's own control styles.
import "./styles/ui.css";
import "./styles/hr.css";
// The letterhead HR documents are printed on.
import "./styles/letter.css";

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <BrowserRouter>
    <AuthProvider>
      <App />
    </AuthProvider>
  </BrowserRouter>
);
