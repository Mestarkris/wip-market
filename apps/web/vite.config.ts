import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: process.env.VITE_BASE || "/",   // "/wip-market/" on GitHub Pages
  plugins: [react(), tailwindcss()],
  define: { "process.env": {} },
  server: { port: 5173 },
  // one bundle on purpose: the Buffer polyfill must run before web3.js; ~1 MB is mostly web3.js + wallet adapter
  build: { chunkSizeWarningLimit: 1200 },
});
