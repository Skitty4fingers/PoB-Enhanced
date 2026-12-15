import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Dev: `npm run dev` proxies the API to `pob2-web` on :8080 (POB2_API to use another server).
// Build output is served by the Python web app (python/src/pob2/web/static).
export default defineConfig(({ mode }) => {
  const target = loadEnv(mode, ".", "POB2_").POB2_API ?? "http://127.0.0.1:8080";
  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: {
        "/api": target,
        "/mcp": target,
        "/tree-art": target,
      },
    },
    build: {
      outDir: "../python/src/pob2/web/static",
      emptyOutDir: true,
    },
  };
});
