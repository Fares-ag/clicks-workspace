import "./sentry.js";
import { startArabic } from "./i18n.js";
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "leaflet/dist/leaflet.css";
import "./styles.css";
import "./rtl.css";
import App from "./App.jsx";
import { ErrorBoundary } from "./sentry.js";

function Broken() {
  return (
    <div style={{ padding: 48, fontFamily: "Inter, system-ui, sans-serif", maxWidth: 520 }}>
      <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Something went wrong on this page</h1>
      <p style={{ color: "#555", margin: "0 0 20px" }}>
        Reload the page to carry on. If it keeps happening, tell Sanad support.
      </p>
      <button
        onClick={() => window.location.reload()}
        style={{ background: "#981F1F", color: "#fff", border: 0, borderRadius: 8, padding: "10px 18px", font: "inherit", cursor: "pointer" }}
      >
        Reload
      </button>
    </div>
  );
}

startArabic();

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary fallback={<Broken />}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
