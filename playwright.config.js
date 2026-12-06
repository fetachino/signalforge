import { defineConfig, devices } from "@playwright/test";

const API_PORT = 4811;
const WEB_PORT = 4813;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  timeout: 90_000,
  expect: { timeout: 12_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 960 } },
    },
  ],
  webServer: [
    {
      command: "npm run dev -w @signalforge/server",
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        PORT: String(API_PORT),
        HOST: "127.0.0.1",
        SIGNALFORGE_DB: ":memory:",
        WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
        LOG_LEVEL: "warn",
      },
    },
    {
      command: `npm run preview -w @signalforge/web -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        SIGNALFORGE_API_URL: `http://127.0.0.1:${API_PORT}`,
      },
    },
  ],
});
