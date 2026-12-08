import type { Page } from "@playwright/test";
import { expect, fixture, hasLiveKit, mediaPermissions, pageAs, test, unique } from "./helpers";

test.skip(!hasLiveKit, "needs LiveKit (set LIVEKIT_SERVER_BIN)");

/** From the pre-join screen, joins with the fake camera and microphone. */
async function joinCall(page: Page) {
  await page.getByRole("button", { name: "Join meeting" }).click();
}

const inCall = (page: Page) => page.locator(".lk-video-conference");

test("waiting room: a host admits, removes and turns people away", async ({ browser }) => {
  test.setTimeout(120_000);
  const { slug, bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice", mediaPermissions);
  alice.on("dialog", (d) => void d.accept()); // confirm "Remove …?"

  // Alice schedules a meeting with a waiting room and invites Bob.
  await alice.goto(`/t/${slug}/calendar/new`);
  const title = unique("Standup ");
  await alice.getByLabel("Title").fill(title);
  await alice.getByRole("checkbox", { name: bobName }).check();
  await alice.getByRole("checkbox", { name: /Waiting room/ }).check();
  await alice.getByRole("button", { name: "Schedule" }).click();
  await alice.waitForURL(/\/calendar\/[0-9a-f-]{36}/);
  await expect(alice.getByText("Waiting room: invitees wait until a host lets them in.")).toBeVisible();
  const meetingId = alice.url().split("/calendar/")[1].split(/[?#]/)[0];

  // The organizer is a host and goes straight in.
  await alice.goto(`/m/${meetingId}`);
  await joinCall(alice);
  await expect(inCall(alice)).toBeVisible({ timeout: 20_000 });

  // Bob waits.
  const bob = await pageAs(browser, "bob", mediaPermissions);
  await bob.goto(`/m/${meetingId}`);
  await joinCall(bob);
  await expect(bob.getByRole("status")).toHaveText("Waiting for a host to let you in…");
  await expect(inCall(bob)).toHaveCount(0);

  // Alice sees him and lets him in.
  const lobby = alice.getByRole("region", { name: "Waiting room" });
  await expect(lobby).toContainText(bobName);
  await lobby.getByRole("button", { name: "Admit" }).click();
  await expect(inCall(bob)).toBeVisible({ timeout: 20_000 });
  await expect(lobby).toHaveCount(0);
  await expect(alice.getByRole("button", { name: /Host controls \(2\)/ })).toBeVisible({ timeout: 15_000 });

  // Removing Bob also takes back his admission: rejoining puts him in the waiting room again.
  await alice.getByRole("button", { name: /Host controls/ }).click();
  await alice.getByRole("dialog", { name: "Host controls" }).locator(`[data-participant="${bobName}"]`).getByRole("button", { name: "Remove" }).click();
  await expect(bob.getByText("A host removed you from the meeting.")).toBeVisible({ timeout: 15_000 });
  await bob.goto(`/m/${meetingId}`);
  await joinCall(bob);
  await expect(bob.getByRole("status")).toHaveText("Waiting for a host to let you in…");

  // Turned away, Bob can ask again.
  await alice.keyboard.press("Escape");
  await lobby.getByRole("button", { name: "Deny" }).click();
  await expect(bob.getByRole("status")).toHaveText("A host didn't let you in.", { timeout: 10_000 });
  await bob.getByRole("button", { name: "Ask again" }).click();
  await expect(bob.getByRole("status")).toHaveText("Waiting for a host to let you in…");
  await expect(lobby).toContainText(bobName);
});

test("waiting room is enforced by the server, not just the page", async ({ browser }) => {
  const { slug, bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}/calendar/new`);
  await alice.getByLabel("Title").fill(unique("Locked "));
  await alice.getByRole("checkbox", { name: bobName }).check();
  await alice.getByRole("checkbox", { name: /Waiting room/ }).check();
  await alice.getByRole("button", { name: "Schedule" }).click();
  await alice.waitForURL(/\/calendar\/[0-9a-f-]{36}/);
  const meetingId = alice.url().split("/calendar/")[1].split(/[?#]/)[0];

  const bob = await pageAs(browser, "bob");
  // No token for Bob until a host admits him.
  const res = await bob.request.post(`/api/meetings/${meetingId}/token`, { data: {} });
  expect(res.status()).toBe(202);
  expect(await res.json()).toEqual({ status: "waiting" });
  // And he can't admit himself.
  const self = await bob.request.post(`/api/meetings/${meetingId}/lobby`, { data: { action: "admit_all" } });
  expect(self.status()).toBe(403);
  // Alice (the organizer) gets a token directly.
  const own = await alice.request.post(`/api/meetings/${meetingId}/token`, { data: {} });
  expect(own.status()).toBe(200);
  expect(await own.json()).toMatchObject({ isHost: true, waitingRoom: true, token: expect.any(String) });
});
