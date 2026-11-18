import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const ADMIN_API =
  process.env.VITE_DEV_ADMIN_PROXY || "http://localhost:5000";

function rewriteOrigin(proxyReq) {
  const target = String(ADMIN_API || "");
  const isLocal =
    /localhost|127\.0\.0\.1/i.test(target) || target.startsWith("http://");
  if (isLocal) return;
  proxyReq.setHeader("origin", "https://finance.clicks.qa");
  proxyReq.setHeader("referer", "https://finance.clicks.qa/");
}

// Libraries change far less often than the app's own code. In their own
// files they stay cached in the browser across releases.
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
    port: 3003,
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
    port: 3003,
  },
});
