import type { Page } from "@playwright/test";
import { createChannel, expect, fixture, openChannel, pageAs, send, test, unique } from "./helpers";

const messageWith = (page: Page, text: string) =>
  page.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: text }).last();

test("edit history shows every version of a message", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await openChannel(alice, slug, "general");
  const word = unique("hist");
  await send(alice, `${word} first draft`);

  for (const next of ["second try", "final **version**"]) {
    const msg = messageWith(alice, word);
    await msg.hover();
    await msg.getByRole("button", { name: "Edit message" }).click();
    const box = alice.getByRole("textbox", { name: "Edited message text" });
    await expect(box).toBeFocused(); // the cursor is placed one frame after opening
    await box.fill(`${word} ${next}`);
    await box.press("Enter");
    await expect(box).toHaveCount(0);
    await expect(messageWith(alice, word).locator("p").last()).toHaveText(`${word} ${next.replace(/\*/g, "")}`);
  }

  // Bob (any reader) can open the history.
  const bob = await pageAs(browser, "bob");
  await openChannel(bob, slug, "general");
  await messageWith(bob, word).getByRole("button", { name: "(edited)" }).click();
  const history = bob.getByRole("dialog", { name: "Edit history" });
  await expect(history.getByRole("listitem")).toHaveCount(3);
  await expect(history.getByRole("listitem").nth(0)).toContainText("Current");
  await expect(history.getByRole("listitem").nth(0).locator("strong")).toHaveText("version");
  await expect(history.getByRole("listitem").nth(0)).toContainText(`${word} final version`);
  await expect(history.getByRole("listitem").nth(0)).not.toContainText("second try");
  await expect(history.getByRole("listitem").nth(1)).toContainText(`${word} second try`);
  await expect(history.getByRole("listitem").nth(2)).toContainText("Original");
  await expect(history.getByRole("listitem").nth(2)).toContainText("first draft");
});

test("react with any emoji from the full picker", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await openChannel(alice, slug, "general");
  const word = unique("emo");
  await send(alice, `${word} launched`);
  const msg = messageWith(alice, word);
  await msg.hover();
  await msg.getByRole("button", { name: "Add reaction" }).click();
  await msg.getByRole("button", { name: "More emoji" }).click();
  const picker = alice.getByRole("dialog", { name: "Add a reaction" });
  await picker.getByRole("searchbox", { name: "Search emoji" }).fill("rock");
  await picker.getByRole("button", { name: "rocket" }).click();
  await expect(picker).toBeHidden();
  await expect(msg.getByRole("button", { name: "🚀 1" })).toBeVisible();
});

test("drafts survive switching channels and clear when sent", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await openChannel(alice, slug, "general");
  const draft = unique("draft");
  await alice.getByPlaceholder("Message #general").fill(`${draft} half-written`);

  const other = unique("drafts-");
  await createChannel(alice, other);
  await expect(alice.getByPlaceholder(`Message #${other}`)).toHaveValue("");

  await openChannel(alice, slug, "general");
  await expect(alice.getByPlaceholder("Message #general")).toHaveValue(`${draft} half-written`);
  await alice.getByPlaceholder("Message #general").press("Enter");
  await expect(messageWith(alice, draft)).toBeVisible();
  await alice.reload();
  await expect(alice.getByPlaceholder("Message #general")).toHaveValue("");
});

test("opening a channel shows where unread messages start", async ({ browser }) => {
  test.setTimeout(120_000);
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  const channel = unique("unread-");
  await createChannel(alice, channel);
  const url = alice.url();

  // Bob reads the channel, then leaves.
  const bob = await pageAs(browser, "bob");
  await bob.goto(url);
  await bob.waitForSelector("textarea");
  await bob.waitForTimeout(1200);
  await bob.goto(`/t/${slug}/saved`);

  await send(alice, "unread one");
  await send(alice, "unread two");
  await send(alice, "unread three");

  await bob.goto(url);
  const divider = bob.getByRole("separator", { name: "New messages" });
  await expect(divider).toBeVisible();
  // The line sits right above the first unread message.
  const next = bob.locator("[data-unread-divider] + li");
  await expect(next).toContainText("unread one");

  // More unread than one page: the banner jumps to the first one.
  await bob.waitForTimeout(1200); // reading is saved shortly after viewing
  await bob.goto(`/t/${slug}/saved`);
  for (let i = 1; i <= 55; i++) await send(alice, `bulk ${i}`);
  await bob.goto(url);
  const banner = bob.getByRole("status").filter({ hasText: "55 new messages" });
  await expect(banner).toBeVisible();
  await banner.getByRole("link", { name: "Jump to first unread" }).click();
  await bob.waitForURL(/\?m=/);
  await expect(bob.locator("[data-highlighted]")).toContainText("bulk 1");
});

test("a muted channel hides its unread count but still shows mentions", async ({ browser }) => {
  const { slug, bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  const channel = unique("quiet-");
  await createChannel(alice, channel);
  const url = alice.url();

  const bob = await pageAs(browser, "bob");
  await bob.goto(url);
  await bob.getByRole("button", { name: "Mute channel" }).click();
  await expect(bob.getByRole("button", { name: "Unmute channel" })).toBeVisible();
  const link = bob.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(channel) });
  await expect(link.getByRole("img", { name: "Muted" })).toBeVisible();
  await bob.goto(`/t/${slug}/saved`);

  await send(alice, "just chatting");
  await bob.waitForTimeout(1000);
  await expect(link.getByLabel(/unread/)).toHaveCount(0);

  await send(alice, `@${bobName} please look`);
  // A mention shows the badge again, counting everything unread (both messages).
  await expect(link.getByLabel("2 unread")).toBeVisible();
});

test("status message and do not disturb show to teammates", async ({ browser }) => {
  const { slug, alice: aliceName, bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  // A DM, so Bob's sidebar lists Alice.
  await alice.getByText("New conversation").click();
  await alice.getByRole("checkbox", { name: new RegExp(bobName) }).check();
  await alice.getByRole("button", { name: "Start conversation" }).click();
  // /t/<team> already redirects to a channel, so wait for the DM itself.
  await expect(alice.getByRole("heading", { level: 1 })).toContainText(bobName);
  await alice.waitForSelector("textarea");
  await send(alice, "status check");

  const bob = await pageAs(browser, "bob");
  await bob.goto(alice.url());
  await bob.waitForSelector("textarea");
  const dm = bob.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(aliceName) });

  await alice.locator("[data-status-menu]").click();
  const menu = alice.getByRole("dialog", { name: "Status", exact: true });
  await menu.getByRole("button", { name: "Set status message" }).click();
  const messageDialog = alice.getByRole("dialog", { name: "Status message" });
  await messageDialog.getByRole("button", { name: /On holiday/ }).click();
  await messageDialog.getByRole("button", { name: "Save status" }).click();
  await expect(messageDialog).toBeHidden();

  // Bob sees it live: in the sidebar and next to Alice's messages.
  await expect(dm.getByRole("img", { name: "Status: 🌴 On holiday" })).toBeVisible();
  await expect(messageWith(bob, "status check").getByRole("img", { name: "Status: 🌴 On holiday" })).toBeVisible();

  // Do not disturb for an hour: Bob sees it, and Alice's menu says when it resets.
  await alice.getByRole("button", { name: /On holiday/ }).click();
  await menu.getByLabel("Reset after").selectOption("1h");
  await menu.getByRole("radio", { name: "Do not disturb" }).click();
  await expect(menu).toBeHidden();
  await expect(dm.getByRole("img", { name: "Do not disturb" })).toBeVisible();
  await alice.locator("[data-status-menu]").click();
  await expect(menu.getByRole("radio", { name: /Do not disturb/ })).toHaveAttribute("aria-checked", "true");
  await expect(menu.getByRole("radio", { name: /Do not disturb/ })).toContainText("until");

  // Back to automatic, and clear the message; it disappears for Bob, and survives a reload as cleared.
  await menu.getByRole("radio", { name: /Available/ }).click();
  await expect(dm.getByRole("img", { name: "Available" })).toBeVisible();
  await alice.locator("[data-status-menu]").click();
  await menu.getByRole("button", { name: /Edit status message/ }).click();
  await messageDialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(messageDialog).toBeHidden();
  await expect(dm.getByRole("img", { name: /Status:|Do not disturb/ })).toHaveCount(0);
  await bob.reload();
  await expect(bob.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: new RegExp(aliceName) }).getByRole("img", { name: /Status:/ })).toHaveCount(0);
});

test("quiet hours are saved in the profile", async ({ browser }) => {
  const alice = await pageAs(browser, "alice");
  await alice.goto("/profile");
  const section = alice.getByRole("region", { name: "Quiet hours" });
  await section.getByRole("checkbox").check();
  await section.getByLabel("Quiet hours start").fill("21:30");
  await section.getByLabel("Quiet hours end").fill("06:45");
  await section.getByRole("button", { name: "Save" }).click();
  await expect(section.getByRole("status")).toHaveText("Saved");
  await alice.reload();
  const again = alice.getByRole("region", { name: "Quiet hours" });
  await expect(again.getByLabel("Quiet hours start")).toHaveValue("21:30");
  await expect(again.getByLabel("Quiet hours end")).toHaveValue("06:45");
  await again.getByRole("checkbox").uncheck();
  await again.getByRole("button", { name: "Save" }).click();
  await expect(again.getByRole("status")).toHaveText("Saved");
});
