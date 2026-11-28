import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Local presentation only: `npm run dev`, then open the printed address.
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { port: 5180, open: false },
});
