import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { createChannel, expect, fixture, pageAs, send, test, unique } from "./helpers";

const sharp = createRequire(`${__dirname}/../apps/web/package.json`)("sharp") as typeof import("sharp").default;

const messages = (page: Page) => page.getByRole("list", { name: "Messages" });
const messageWith = (page: Page, text: string) => messages(page).getByRole("listitem").filter({ hasText: text }).last();

/** Opens the "⋯" menu on a message and picks an action. */
async function moreAction(page: Page, text: string, action: string) {
  const item = messageWith(page, text);
  await item.hover();
  await item.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

test("polls: vote, change the vote, see results live, close", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await createChannel(alice, unique("poll-"));
  const url = alice.url();

  await alice.getByRole("button", { name: "Create a poll" }).click();
  const dialog = alice.getByRole("dialog", { name: "Create a poll" });
  await dialog.getByLabel("Question").fill("Team lunch where?");
  await dialog.getByRole("textbox", { name: "Option 1", exact: true }).fill("Tacos");
  await dialog.getByRole("textbox", { name: "Option 2", exact: true }).fill("Ramen");
  // Duplicate options are refused.
  await dialog.getByRole("button", { name: "+ Add option" }).click();
  await dialog.getByRole("textbox", { name: "Option 3", exact: true }).fill("tacos");
  await dialog.getByRole("button", { name: "Post poll" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Each option must be different");
  await dialog.getByRole("textbox", { name: "Option 3", exact: true }).fill("Pizza");
  await dialog.getByRole("button", { name: "Post poll" }).click();
  await expect(dialog).toBeHidden();

  const alicePoll = alice.getByRole("group", { name: "Poll: Team lunch where?" });
  await expect(alicePoll.getByRole("button", { name: /Tacos/ })).toBeVisible();
  // A poll can't be edited.
  await messageWith(alice, "Team lunch where?").hover();
  await expect(messageWith(alice, "Team lunch where?").getByRole("button", { name: "Edit message" })).toHaveCount(0);

  const bob = await pageAs(browser, "bob");
  await bob.goto(url);
  const bobPoll = bob.getByRole("group", { name: "Poll: Team lunch where?" });
  // Results stay hidden until you vote.
  await expect(bobPoll).toContainText("vote to see results");
  await expect(bobPoll).not.toContainText("%");

  await bobPoll.getByRole("button", { name: /Tacos/ }).click();
  await expect(bobPoll.getByRole("button", { name: /Tacos/ })).toHaveAttribute("aria-pressed", "true");
  await expect(bobPoll.getByRole("button", { name: /Tacos/ })).toContainText("1 · 100%");
  // Single choice: voting again moves the vote.
  await bobPoll.getByRole("button", { name: /Ramen/ }).click();
  await expect(bobPoll.getByRole("button", { name: /Ramen/ })).toContainText("1 · 100%");
  await expect(bobPoll.getByRole("button", { name: /Tacos/ })).toHaveAttribute("aria-pressed", "false");
  // Alice sees the count change live.
  await expect(alicePoll).toContainText("1 person voted");

  // Only the asker sees "Close poll".
  await expect(bobPoll.getByRole("button", { name: "Close poll" })).toHaveCount(0);
  alice.once("dialog", (d) => void d.accept());
  await alicePoll.getByRole("button", { name: "Close poll" }).click();
  await expect(bobPoll).toContainText("Closed");
  await expect(bobPoll.getByRole("button", { name: /Pizza/ })).toBeDisabled();
  // Closed polls show results to everyone, including people who didn't vote.
  await expect(alicePoll.getByRole("button", { name: /Ramen/ })).toContainText("1 · 100%");
});

test("quote reply jumps to the original, and forwarding copies a photo", async ({ browser }) => {
  const { slug, alice: aliceName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  const target = unique("fwd-to-");
  await createChannel(alice, target);
  const source = unique("fwd-from-");
  await createChannel(alice, source);
  const url = alice.url();
  const original = unique("idea-");
  await send(alice, `${original} let's ship on Friday`);

  const bob = await pageAs(browser, "bob");
  await bob.goto(url);
  await moreAction(bob, original, "Quote reply");
  await expect(bob.locator("[data-quote-draft]")).toContainText(`Replying to ${aliceName}`);
  // Escape cancels the quote; quote again and send.
  await bob.getByPlaceholder(`Message #${source}`).press("Escape");
  await expect(bob.locator("[data-quote-draft]")).toHaveCount(0);
  await moreAction(bob, original, "Quote reply");
  await send(bob, "Agreed, Friday works");
  await expect(bob.locator("[data-quote-draft]")).toHaveCount(0);

  const reply = messageWith(alice, "Agreed, Friday works");
  await expect(reply.locator("[data-quote]")).toContainText(aliceName);
  await expect(reply.locator("[data-quote]")).toContainText(original);
  await reply.locator("[data-quote]").click();
  await alice.waitForURL(/\?m=/);
  await expect(messages(alice).locator("[data-highlighted]")).toContainText(original);

  // Forward a photo with a comment to another channel.
  const jpeg = await sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 200, g: 90, b: 40 } } }).jpeg().toBuffer();
  await alice.goto(url);
  await alice.waitForSelector("textarea");
  await alice.locator('input[type="file"]').setInputFiles([{ name: "mockup.jpg", mimeType: "image/jpeg", buffer: jpeg }]);
  await expect(alice.getByRole("list", { name: "Attachments" }).getByText("mockup.jpg")).toBeVisible();
  const caption = unique("mock-");
  await send(alice, `${caption} new mockup`);
  await moreAction(alice, caption, "Forward");
  const dialog = alice.getByRole("dialog", { name: "Forward message" });
  await dialog.getByLabel("Find a channel or person").fill(target);
  await dialog.getByRole("button", { name: `#${target}` }).click();
  await dialog.getByLabel("Comment").fill("FYI for the design review");
  await dialog.getByRole("button", { name: "Forward", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText(`Forwarded to #${target}`);
  await dialog.getByRole("button", { name: "Done" }).click();

  await bob.goto(`/t/${slug}`);
  await bob.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(`^${target}(\\s|$)`) }).click();
  await expect(messages(bob).getByText("FYI for the design review")).toBeVisible();
  const copy = messageWith(bob, caption);
  await expect(copy).toContainText(`Forwarded from ${aliceName}`);
  const img = copy.getByRole("list", { name: "Photos" }).locator("img");
  await expect(img).toHaveCount(1);
  const res = await bob.request.get((await img.getAttribute("src"))!);
  expect(res.status()).toBe(200);
});

test("remind me lists the reminder on the Saved page until cancelled", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await createChannel(alice, unique("remind-"));
  const text = unique("todo-");
  await send(alice, `${text} send the invoice`);

  await moreAction(alice, text, "Remind me");
  const dialog = alice.getByRole("dialog", { name: "Remind me" });
  await dialog.getByRole("button", { name: /Tomorrow at 9:00/ }).click();
  await expect(dialog.getByRole("status")).toContainText("I'll remind you");
  await dialog.getByRole("button", { name: "Done" }).click();

  await alice.goto(`/t/${slug}/saved`);
  const list = alice.getByRole("list", { name: "Upcoming reminders" });
  const row = list.getByRole("listitem").filter({ hasText: text });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Cancel" }).click();
  await expect(alice.getByRole("listitem").filter({ hasText: text })).toHaveCount(0);
});

test("links to private addresses get no preview", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await createChannel(alice, unique("links-"));
  await send(alice, "internal http://127.0.0.1:3000/ and http://localhost:3000/");
  const msg = messageWith(alice, "internal");
  await expect(msg.getByRole("link", { name: "http://127.0.0.1:3000/" })).toBeVisible();
  await alice.waitForTimeout(2000);
  await expect(msg.locator("[data-link-preview]")).toHaveCount(0);
});

test("direct messages show Seen once the other person reads them", async ({ browser }) => {
  const { slug, bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await alice.getByText("New conversation").click();
  await alice.getByRole("checkbox", { name: new RegExp(bobName) }).check();
  await alice.getByRole("button", { name: "Start conversation" }).click();
  await expect(alice.getByRole("heading", { level: 1 })).toContainText(bobName);
  await alice.waitForSelector("textarea");
  const text = unique("seen-");
  await send(alice, text);
  await expect(messages(alice).locator("[data-seen]")).toHaveCount(0);

  const bob = await pageAs(browser, "bob");
  await bob.goto(alice.url());
  await expect(messageWith(bob, text)).toBeVisible();
  await expect(messages(alice).locator("[data-seen]")).toHaveText("Seen");

  // A newer message isn't seen yet; Bob reading it moves "Seen" down.
  const later = unique("later-");
  await send(alice, later);
  await expect(messageWith(bob, later)).toBeVisible();
  await expect(messages(alice).locator("[data-seen]")).toHaveCount(1);
  const seenAfter = await messages(alice).locator("li").evaluateAll((items) => {
    const i = items.findIndex((li) => li.hasAttribute("data-seen"));
    return items[i - 1]?.textContent ?? "";
  });
  expect(seenAfter).toContain(later);
});
