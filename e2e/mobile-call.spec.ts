import { expect, fixture, hasLiveKit, mediaPermissions, openChannel, pageAs, test } from "./helpers";

test.skip(!hasLiveKit, "needs LiveKit (set LIVEKIT_SERVER_BIN)");

const IPHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...mediaPermissions };

test("joining a call on a phone fits the screen", async ({ browser }, testInfo) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice", { ...mediaPermissions, viewport: { width: 1280, height: 800 } });
  await openChannel(alice, slug, "general");
  await alice.getByRole("button", { name: "Start meeting" }).click();
  await alice.waitForURL(/\/m\/[0-9a-f-]{36}/);
  const meetingUrl = new URL(alice.url()).pathname;

  const bob = await pageAs(browser, "bob", IPHONE);
  await bob.goto(meetingUrl);
  // The pre-join screen fits too.
  expect(await bob.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await bob.getByRole("button", { name: "Join meeting" }).click();
  await expect(bob.locator(".lk-video-conference")).toBeVisible({ timeout: 20_000 });

  await alice.getByRole("button", { name: "Join meeting" }).click();
  await expect(alice.locator(".lk-video-conference")).toBeVisible({ timeout: 20_000 });
  // Bob sees Alice's tile arrive.
  await expect(bob.locator(".lk-participant-tile")).toHaveCount(2, { timeout: 20_000 });

  // The control bar is on screen and nothing scrolls sideways.
  const bar = bob.locator(".lk-control-bar");
  await expect(bar).toBeInViewport({ ratio: 1 });
  expect(await bob.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await testInfo.attach("phone-call", { body: await bob.screenshot(), contentType: "image/png" });
});
