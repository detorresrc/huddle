import type { Browser, Page } from "@playwright/test";
import { expect, fixture, pageAs, test } from "./helpers";

test("online status follows whether the other person has the app open", async ({ browser }) => {
  const { slug, bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);

  // Start (or reopen) the direct message with Bob.
  await alice.getByText("New conversation").click();
  await alice.getByRole("checkbox", { name: new RegExp(bobName) }).check();
  await alice.getByRole("button", { name: "Start conversation" }).click();
  await alice.waitForURL(/\/c\//);

  const dmLink = alice.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(bobName) });
  await expect(dmLink.getByRole("img", { name: "Offline" })).toBeVisible();

  const bob = await pageAs(browser, "bob");
  await bob.goto(`/t/${slug}`);
  await expect(dmLink.getByRole("img", { name: "Available" })).toBeVisible();
  // The DM header shows it too.
  await expect(alice.getByRole("heading", { level: 1 }).getByRole("img", { name: "Available" })).toBeVisible();

  await bob.context().close();
  await expect(dmLink.getByRole("img", { name: "Offline" })).toBeVisible();
});

/** Alice and Bob in their DM, each with the other's sidebar link. */
async function dmPair(browser: Browser) {
  const { slug, alice: aliceName, bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await alice.getByText("New conversation").click();
  await alice.getByRole("checkbox", { name: new RegExp(bobName) }).check();
  await alice.getByRole("button", { name: "Start conversation" }).click();
  await expect(alice.getByRole("heading", { level: 1 })).toContainText(bobName);
  await alice.waitForSelector("textarea");
  const bob = await pageAs(browser, "bob");
  await bob.goto(alice.url());
  await bob.waitForSelector("textarea");
  const aliceLink = bob.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(aliceName) });
  const bobLink = alice.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(bobName) });
  return { slug, alice, bob, aliceName, bobName, aliceLink, bobLink };
}

const statusMenu = (page: Page) => page.getByRole("dialog", { name: "Status", exact: true });

async function choose(page: Page, availability: string | RegExp) {
  await page.locator("[data-status-menu]").click();
  await statusMenu(page).getByRole("radio", { name: availability }).click();
  await expect(statusMenu(page)).toBeHidden();
}

test("availability shows to teammates, and Appear offline hides you", async ({ browser }) => {
  const { alice, bob, aliceLink } = await dmPair(browser);
  await expect(aliceLink.getByRole("img", { name: "Available" })).toBeVisible();

  await choose(alice, "Busy");
  await expect(aliceLink.getByRole("img", { name: "Busy" })).toBeVisible();
  // Her own menu button shows it too.
  await expect(alice.locator("[data-status-menu]")).toContainText("Busy");

  await choose(alice, "Be right back");
  await expect(aliceLink.getByRole("img", { name: "Be right back" })).toBeVisible();

  // Appear offline: Bob sees Offline although Alice's tab is open, also after reloading.
  await choose(alice, "Appear offline");
  await expect(aliceLink.getByRole("img", { name: "Offline" })).toBeVisible();
  // The gateway leaves her out, so her real state never reaches Bob's browser.
  const snapshots: string[][] = [];
  bob.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.event?.type === "presence.snapshot") snapshots.push(frame.event.online);
    }),
  );
  await bob.reload();
  await expect(aliceLink.getByRole("img", { name: "Offline" })).toBeVisible();
  await expect.poll(() => snapshots.length).toBeGreaterThan(0);
  expect(snapshots.at(-1)).toHaveLength(1); // only Bob himself

  // Back to automatic.
  await choose(alice, /Available/);
  await expect(aliceLink.getByRole("img", { name: "Available" })).toBeVisible();
});

test("people show as Away after a while without activity, and Available again when back", async ({ browser }) => {
  const { alice, bob, bobLink } = await dmPair(browser);
  await expect(bobLink.getByRole("img", { name: "Available" })).toBeVisible();
  // Alice keeps busy; Bob does nothing for longer than PRESENCE_AWAY_MS (6 s in tests).
  await expect(async () => {
    await alice.mouse.move(Math.random() * 200, Math.random() * 200);
    await expect(bobLink.getByRole("img", { name: "Away" })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await bob.mouse.move(120, 120);
  await bob.keyboard.press("Shift");
  await expect(bobLink.getByRole("img", { name: "Available" })).toBeVisible();
});

test("out of office shows in chats and mentions, only during its time period", async ({ browser }) => {
  const { slug, alice, bob, aliceName, aliceLink } = await dmPair(browser);
  const note = bob.getByRole("note", { name: `${aliceName} is out of office` });

  await alice.locator("[data-status-menu]").click();
  await statusMenu(alice).getByRole("button", { name: "Schedule out of office" }).click();
  const dialog = alice.getByRole("dialog", { name: "Out of office" });
  await expect(dialog.getByLabel("Turn on out of office")).toBeChecked();
  await dialog.getByLabel("Message").fill("Back on Monday. Ask Carol for anything urgent.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();

  // Bob sees it live: the purple icon in his sidebar, and the message above his message box.
  await expect(aliceLink.getByRole("img", { name: "Out of office" })).toBeVisible();
  await expect(note).toContainText("Back on Monday. Ask Carol for anything urgent.");
  await expect(alice.locator("[data-status-menu]")).toContainText("Out of office");

  // Mentioning her in a channel shows it too.
  await bob.goto(`/t/${slug}`);
  await bob.waitForSelector("textarea");
  const box = bob.getByPlaceholder(/^Message /);
  await box.fill(`@${aliceName.slice(0, 5)}`);
  await expect(bob.getByRole("option", { name: new RegExp(aliceName) })).toContainText("Out of office");
  await box.press("Enter");
  await expect(bob.locator("[data-ooo-mention]")).toContainText(`${aliceName} is out of office.`);
  await expect(bob.locator("[data-ooo-mention]")).toContainText("Ask Carol");
  await box.fill("");

  // Scheduled for tomorrow: not out of office yet.
  await alice.locator("[data-status-menu]").click();
  await statusMenu(alice).getByRole("button", { name: "Edit out of office" }).click();
  await expect(dialog.getByLabel("Message")).toHaveValue("Back on Monday. Ask Carol for anything urgent.");
  await dialog.getByLabel("Only during a time period").check();
  const day = (offset: number) => {
    const d = new Date(Date.now() + offset * 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T09:00`;
  };
  await dialog.getByLabel("Start").fill(day(1));
  await dialog.getByLabel("End").fill(day(1).replace("T09:00", "T08:00"));
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("The end must be after the start");
  await dialog.getByLabel("End").fill(day(3));
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(aliceLink.getByRole("img", { name: "Available" })).toBeVisible();
  await alice.locator("[data-status-menu]").click();
  await expect(statusMenu(alice).locator("[data-ooo-summary]")).toContainText("Scheduled from");

  // Turn it off.
  await statusMenu(alice).getByRole("button", { name: "Turn off out of office" }).click();
  await expect(statusMenu(alice).locator("[data-ooo-summary]")).toHaveText("Off");
});

test("a status message can show to people who message you", async ({ browser }) => {
  const { alice, bob, aliceName } = await dmPair(browser);
  await alice.locator("[data-status-menu]").click();
  await statusMenu(alice).getByRole("button", { name: "Set status message" }).click();
  const dialog = alice.getByRole("dialog", { name: "Status message" });
  await dialog.getByLabel("Status text").fill("In a workshop until 3pm");
  await dialog.getByLabel("Show when people message me").check();
  await dialog.getByRole("button", { name: "Save status" }).click();
  await expect(dialog).toBeHidden();
  await expect(alice.locator("[data-status-menu]")).toContainText("In a workshop until 3pm");

  const note = bob.getByRole("note", { name: `${aliceName}'s status` });
  await expect(note).toContainText("In a workshop until 3pm");

  await alice.locator("[data-status-menu]").click();
  await statusMenu(alice).getByRole("button", { name: /Edit status message/ }).click();
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(note).toHaveCount(0);
});
