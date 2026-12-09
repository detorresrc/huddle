import { readFileSync } from "node:fs";
import { expect, test as base, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const AUTH_DIR = `${__dirname}/.auth`;
export const PASSWORD = "e2e-password-123";

export type Fixture = { run: string; slug: string; alice: string; bob: string; inviteUrl: string };

export const fixture = (): Fixture => JSON.parse(readFileSync(`${AUTH_DIR}/fixture.json`, "utf8"));

const openContexts = new Set<BrowserContext>();

/**
 * The tests' `test`: closes every browser opened with `pageAs` after each test, so nobody
 * stays "online" into the next one. (A plain afterEach in this module would only apply to
 * the first test file that imports it.)
 */
export const test = base.extend<{ closeContexts: void }>({
  closeContexts: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use();
      await Promise.all([...openContexts].map((c) => c.close().catch(() => {})));
      openContexts.clear();
    },
    { auto: true },
  ],
});
export { expect };

/** A page signed in as alice or bob. Closed automatically after the test. */
export async function pageAs(browser: Browser, who: "alice" | "bob", options: Parameters<Browser["newContext"]>[0] = {}) {
  const ctx = await browser.newContext({ ...options, storageState: `${AUTH_DIR}/${who}.json` });
  openContexts.add(ctx);
  return ctx.newPage();
}

/** A word no other test or run has used, for searching. */
export const unique = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 8)}`;

export async function openChannel(page: Page, slug: string, name: string) {
  await page.goto(`/t/${slug}`);
  await page.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(`^${name}(\\s|$)`) }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  await page.waitForSelector("textarea");
}

/** Sends a message from the main composer and waits until it shows in the list. */
export async function send(page: Page, text: string) {
  const box = page.getByPlaceholder(/^Message /);
  await box.fill(text);
  await box.press("Enter");
  const firstLine = text.split("\n")[0].replace(/[*_`~]/g, "").slice(0, 30);
  await expect(page.getByRole("list", { name: "Messages" }).getByText(firstLine, { exact: false }).last()).toBeVisible();
}

export async function createChannel(page: Page, name: string, { isPrivate = false } = {}) {
  await page.getByPlaceholder("new-channel").fill(name);
  if (isPrivate) await page.getByLabel("Private (invite only)").check();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  await page.waitForSelector("textarea");
}

export type SentMail = { to: string; subject: string; body: string };

/** Emails captured by e2e/smtp-sink.mjs since the test servers started. */
export async function sentMails(): Promise<SentMail[]> {
  const res = await fetch("http://127.0.0.1:2598/");
  return res.json();
}

/** True when the test servers include LiveKit (LIVEKIT_SERVER_BIN), so calls can be tested. */
export const hasLiveKit = !!process.env.LIVEKIT_SERVER_BIN;

/** Permissions for a signed-in page that joins calls with the fake camera and microphone. */
export const mediaPermissions = { permissions: ["camera", "microphone"] };
