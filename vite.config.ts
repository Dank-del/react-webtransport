import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "examples/browser",
  plugins: [react()],
  resolve: {
    alias: {
      "react-webtransport": fileURLToPath(new URL("./src/index.ts", import.meta.url)),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
});
