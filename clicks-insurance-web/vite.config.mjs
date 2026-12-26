import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the site calls /api on its own address and Vite passes the
// call to the admin API: a local one by default, so nothing here reaches
// production unless VITE_DEV_ADMIN_PROXY says so.
const ADMIN_API = process.env.VITE_DEV_ADMIN_PROXY || "http://localhost:5000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PORT || 3005),
    proxy: {
      "/api": { target: ADMIN_API, changeOrigin: true },
    },
  },
  preview: { host: "127.0.0.1", port: 3005 },
  build: {
    rollupOptions: {
      output: {
        // The Excel reader is only needed when a list is uploaded.
        manualChunks: { leaflet: ["leaflet"] },
      },
    },
  },
});
