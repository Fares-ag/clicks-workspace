import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const ADMIN_API = process.env.VITE_DEV_ADMIN_PROXY || "http://localhost:5000";

// A local page talking to the live API: the API only answers the seller centre's own address.
function rewriteOrigin(proxyReq) {
  const target = String(ADMIN_API || "");
  if (/localhost|127\.0\.0\.1/i.test(target) || target.startsWith("http://")) return;
  const site = process.env.VITE_SELLER_SITE || "https://sellers.sanadparts.qa";
  proxyReq.setHeader("origin", site);
  proxyReq.setHeader("referer", `${site}/`);
}

// Libraries change far less often than the site's own code: in their own
// file they stay cached in the browser across releases.
function vendorChunk(id) {
  return id.includes("node_modules") ? "vendor" : undefined;
}

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: { manualChunks: vendorChunk },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3008,
    proxy: {
      "/api": {
        target: ADMIN_API,
        changeOrigin: true,
        secure: true,
        configure: (proxy) => {
          proxy.on("proxyReq", rewriteOrigin);
        },
      },
    },
  },
  preview: {
    host: "0.0.0.0",
    port: 3008,
  },
});
