import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test as setup, type Page } from "@playwright/test";
import { AUTH_DIR, PASSWORD, type Fixture } from "./helpers";

/**
 * Signs up two people, has the first create a team and the second join it, and saves their
 * sessions. Signing up once per run keeps the tests clear of the sign-in rate limit.
 */
async function signUp(page: Page, name: string, email: string) {
  await page.goto("/signup");
  await page.getByPlaceholder("Full name").fill(name);
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password (min 8 characters)").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.waitForURL("**/teams");
}

setup("create users and a team", async ({ browser }) => {
  const run = Date.now().toString(36);
  mkdirSync(AUTH_DIR, { recursive: true });

  const aliceCtx = await browser.newContext();
  const alice = await aliceCtx.newPage();
  await signUp(alice, `Alice ${run}`, `alice-${run}@e2e.test`);
  await alice.getByPlaceholder("Team name").fill(`E2E ${run}`);
  await alice.getByRole("button", { name: "Create" }).click();
  await alice.waitForURL(/\/t\/[^/]+/);
  const slug = new URL(alice.url()).pathname.split("/")[2];
  await alice.goto(`/t/${slug}/members`);
  const inviteUrl = (await alice.locator("#invite-link-text").textContent())!.trim();
  expect(inviteUrl).toContain("/join/");

  // Bob's address isn't on the allowed list, so he signs up through the invite link.
  const bobCtx = await browser.newContext();
  const bob = await bobCtx.newPage();
  await bob.goto(new URL(inviteUrl).pathname);
  await bob.waitForURL("**/login?next=**");
  await bob.getByRole("link", { name: "Create an account" }).click();
  await bob.getByPlaceholder("Full name").fill(`Bob ${run}`);
  await bob.getByPlaceholder("Email").fill(`bob-${run}@guest.test`);
  await bob.getByPlaceholder("Password (min 8 characters)").fill(PASSWORD);
  await bob.getByRole("button", { name: "Sign up" }).click();
  await bob.getByRole("button", { name: "Join team" }).click();
  await bob.waitForURL(`**/t/${slug}**`);

  await aliceCtx.storageState({ path: `${AUTH_DIR}/alice.json` });
  await bobCtx.storageState({ path: `${AUTH_DIR}/bob.json` });
  const fixture: Fixture = { run, slug, alice: `Alice ${run}`, bob: `Bob ${run}`, inviteUrl };
  writeFileSync(`${AUTH_DIR}/fixture.json`, JSON.stringify(fixture));
  await aliceCtx.close();
  await bobCtx.close();
});
