import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ROOT_DIR, "");
  const API_TARGET = env.SIGNALFORGE_API_URL || "http://127.0.0.1:3001";

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      watch: {
        ignored: ["**/.simulation-worker.js.*", "**/.compare-worker.js.*", "**/*.tmpdir/**"],
      },
      proxy: {
        "/api": { target: API_TARGET, changeOrigin: true },
        "/socket.io": { target: API_TARGET, changeOrigin: true, ws: true },
      },
    },
    preview: {
      port: 4173,
      strictPort: true,
      proxy: {
        "/api": { target: API_TARGET, changeOrigin: true },
        "/socket.io": { target: API_TARGET, changeOrigin: true, ws: true },
      },
    },
    build: { outDir: "dist", sourcemap: false },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.js"],
      globals: true,
      css: false,
      restoreMocks: true,
      include: ["src/**/*.test.{js,jsx}"],
    },
  };
});
