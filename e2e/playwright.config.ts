import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests against a production build (`npm run build -w @huddle/web` first) and a
 * migrated Postgres database. Each run signs up new users, so the database can be reused.
 *
 *   E2E_DATABASE_URL=postgres://huddle:huddle@localhost:5432/huddle_e2e npm run test:e2e
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const REALTIME_PORT = Number(process.env.E2E_REALTIME_PORT ?? 4101);
const baseURL = `http://localhost:${PORT}`;

const env = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://huddle:huddle@localhost:5432/huddle_e2e",
  BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e",
  BETTER_AUTH_URL: baseURL,
  REALTIME_PORT: String(REALTIME_PORT),
  REALTIME_INTERNAL_SECRET: "e2e-realtime-secret",
  REALTIME_PUBLIC_URL: `ws://localhost:${REALTIME_PORT}/ws`,
  REALTIME_INTERNAL_URL: `http://localhost:${REALTIME_PORT}`,
  // Shorter than production so the "goes offline" test doesn't wait long.
  PRESENCE_GRACE_MS: "1000",
  LIVEKIT_PUBLIC_URL: "ws://localhost:7880",
  LIVEKIT_API_KEY: "devkey",
  LIVEKIT_API_SECRET: "secret",
  // No SMTP: emails go to the server log.
  SMTP_HOST: "",
};

export default defineConfig({
  testDir: ".",
  outputDir: "./test-results",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /setup\.ts$/ },
    { name: "desktop", testMatch: /\.spec\.ts$/, testIgnore: /mobile/, dependencies: ["setup"], use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", testMatch: /mobile\.spec\.ts$/, dependencies: ["setup"], use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" } },
  ],
  webServer: [
    {
      command: "npm run start -w @huddle/realtime",
      cwd: "..",
      url: `http://localhost:${REALTIME_PORT}/health`,
      env,
      reuseExistingServer: false,
      stdout: "pipe",
    },
    {
      command: `npm run start -w @huddle/web -- -p ${PORT}`,
      cwd: "..",
      url: `${baseURL}/login`,
      env,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
