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
// Set to a livekit-server binary to run the call tests (CI downloads one); without it they are skipped.
const LIVEKIT_BIN = process.env.LIVEKIT_SERVER_BIN;
export const SINK_SMTP_PORT = 2599;
export const SINK_HTTP_PORT = 2598;

const env = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://huddle:huddle@localhost:5432/huddle_e2e",
  BETTER_AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e",
  BETTER_AUTH_URL: baseURL,
  REALTIME_PORT: String(REALTIME_PORT),
  REALTIME_INTERNAL_SECRET: "e2e-realtime-secret",
  REALTIME_PUBLIC_URL: `ws://localhost:${REALTIME_PORT}/ws`,
  REALTIME_INTERNAL_URL: `http://localhost:${REALTIME_PORT}`,
  // Invite-only sign-ups, as in production. Alice's address domain may register; Bob needs an invite.
  SIGNUP_MODE: "invite",
  SIGNUP_ALLOWED_DOMAINS: "e2e.test",
  // Limits ten times higher than production, so fast test typing isn't refused.
  RATE_LIMIT_SCALE: "10",
  // Shorter than production so the "goes offline" test doesn't wait long.
  PRESENCE_GRACE_MS: "1000",
  // "Away" after 6 seconds without activity instead of 5 minutes, so the idle test is quick.
  PRESENCE_AWAY_MS: "6000",
  // 127.0.0.1 rather than localhost: LiveKit is bound to IPv4 only.
  LIVEKIT_PUBLIC_URL: "ws://127.0.0.1:7880",
  LIVEKIT_API_URL: "http://127.0.0.1:7880",
  LIVEKIT_API_KEY: "devkey",
  LIVEKIT_API_SECRET: "secret",
  // Mail goes to e2e/smtp-sink.mjs, which the tests read back.
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: String(SINK_SMTP_PORT),
  SMTP_SECURE: "false",
  MAIL_FROM: "Huddle E2E <e2e@example.test>",
  // Email mentions left unread for a minute, without the hourly limit.
  MENTION_EMAIL_DELAY_MINUTES: "1",
  MENTION_EMAIL_INTERVAL_MINUTES: "0",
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
    // Calls use Chromium's fake camera and microphone, with no permission prompt.
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /setup\.ts$/ },
    { name: "desktop", testMatch: /\.spec\.ts$/, testIgnore: /mobile/, dependencies: ["setup"], use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", testMatch: /mobile.*\.spec\.ts$/, dependencies: ["setup"], use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" } },
  ],
  webServer: [
    ...(LIVEKIT_BIN
      ? [
          {
            // Dev mode uses the devkey/secret credentials above.
            command: `${LIVEKIT_BIN} --dev --bind 127.0.0.1`,
            url: "http://127.0.0.1:7880",
            reuseExistingServer: false,
            stdout: "ignore" as const,
            stderr: "ignore" as const,
          },
        ]
      : []),
    {
      command: "node e2e/smtp-sink.mjs",
      cwd: "..",
      url: `http://127.0.0.1:${SINK_HTTP_PORT}/`,
      env: { SINK_SMTP_PORT: String(SINK_SMTP_PORT), SINK_HTTP_PORT: String(SINK_HTTP_PORT) },
      reuseExistingServer: false,
    },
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
