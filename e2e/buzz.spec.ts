import type { Page } from "@playwright/test";
import { createChannel, expect, fixture, pageAs, test, unique } from "./helpers";

/** Times the screen shook (BuzzListener stamps body[data-buzzed]). */
const buzzedAt = (page: Page) => page.evaluate(() => document.body.dataset.buzzed ?? null);

test("buzz shakes everyone in the conversation and shows in the history", async ({ browser }) => {
  const { slug, alice: aliceName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  const channel = unique("buzz-");
  await createChannel(alice, channel);
  const url = alice.url();

  // Bob is in the channel; a second Bob tab is elsewhere in the team.
  const bob = await pageAs(browser, "bob");
  await bob.goto(url);
  await bob.waitForSelector("textarea");
  const bobElsewhere = await bob.context().newPage();
  await bobElsewhere.goto(`/t/${slug}/saved`);
  await bobElsewhere.getByRole("heading", { name: "Saved" }).waitFor();

  await alice.getByRole("button", { name: "Buzz" }).click();

  // History: a BUZZ!!! line for everyone.
  await expect(alice.locator("[data-buzz]")).toContainText("You buzzed the conversation");
  await expect(bob.locator("[data-buzz]")).toContainText("BUZZ!!!");
  // Bob feels it in both tabs; the sender doesn't shake their own screen.
  await expect.poll(() => buzzedAt(bob)).not.toBeNull();
  await expect.poll(() => buzzedAt(bobElsewhere)).not.toBeNull();
  expect(await buzzedAt(alice)).toBeNull();
  // Elsewhere, a pop-up says who and where, and opens the conversation.
  const toast = bobElsewhere.getByRole("alert").filter({ hasText: `${aliceName} buzzed you!` });
  await expect(toast).toContainText(`in #${channel}`);
  await toast.getByRole("link", { name: "Open" }).click();
  await bobElsewhere.waitForURL(url);
  // ...but not in the tab already showing that conversation.
  await expect(bob.getByRole("alert").filter({ hasText: "buzzed you!" })).toHaveCount(0);

  // "/buzz" works like the button, and a buzz can't be edited.
  const box = alice.getByPlaceholder(`Message #${channel}`);
  await box.fill("/buzz");
  await box.press("Enter");
  await expect(alice.locator("[data-buzz]")).toHaveCount(2);
  await expect(box).toHaveValue("");
  const buzzMsg = alice.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ has: alice.locator("[data-buzz]") }).first();
  await buzzMsg.hover();
  await expect(buzzMsg.getByRole("button", { name: "Edit message" })).toHaveCount(0);
});

test("a muted conversation still records the buzz, without the shake", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await createChannel(alice, unique("hush-"));
  const url = alice.url();

  const bob = await pageAs(browser, "bob");
  await bob.goto(url);
  await bob.getByRole("button", { name: "Mute channel" }).click();
  await expect(bob.getByRole("button", { name: "Unmute channel" })).toBeVisible();

  await alice.getByRole("button", { name: "Buzz" }).click();
  await expect(bob.locator("[data-buzz]")).toContainText("BUZZ!!!");
  await bob.waitForTimeout(1500);
  expect(await buzzedAt(bob)).toBeNull();
});
