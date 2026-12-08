import { expect, test } from "@playwright/test";
import { createChannel, fixture, openChannel, pageAs, send, unique } from "./helpers";

test("messages show formatting", async ({ browser }) => {
  const { slug } = fixture();
  const page = await pageAs(browser, "alice");
  await openChannel(page, slug, "general");

  const word = unique("fmt");
  await send(page, `${word} **bold** _slanted_ ~~gone~~ \`npm test\` my_var\n- first\n- second`);

  const message = page.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: word });
  await expect(message.locator("strong", { hasText: "bold" })).toBeVisible();
  await expect(message.locator("em", { hasText: "slanted" })).toBeVisible();
  await expect(message.locator("del", { hasText: "gone" })).toBeVisible();
  await expect(message.locator("code", { hasText: "npm test" })).toBeVisible();
  await expect(message.getByText("my_var")).toBeVisible(); // snake_case stays as typed
  await expect(message.locator("ul > li")).toHaveText(["first", "second"]);
});

test("channel settings rename a channel and set its topic", async ({ browser }) => {
  const { slug } = fixture();
  const page = await pageAs(browser, "alice");
  await page.goto(`/t/${slug}`);
  const name = unique("plans-");
  await createChannel(page, name);

  await page.getByRole("button", { name: "Channel settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Channel settings" });
  await dialog.getByLabel("Name").fill(`${name}-v2`);
  await dialog.getByLabel("Topic").fill("Weekly **planning** notes");
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`${name}-v2`);
  await expect(page.locator("header strong", { hasText: "planning" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: `${name}-v2` })).toBeVisible();

  // Names stay unique within the team.
  await page.getByRole("button", { name: "Channel settings" }).click();
  await dialog.getByLabel("Name").fill("general");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("A channel with that name already exists");
});

test("search finds messages and opens the channel at the result", async ({ browser }) => {
  const { slug } = fixture();
  const page = await pageAs(browser, "alice");
  await page.goto(`/t/${slug}`);
  const channel = unique("search-");
  await createChannel(page, channel);

  const word = unique("zebra");
  await send(page, `The ${word} deployment checklist`);
  // Push the result off the first page so opening it must load the messages around it.
  for (let i = 1; i <= 27; i++) await send(page, `filler message ${i}`);

  await page.getByRole("search").first().getByRole("searchbox").fill(`${word.slice(0, -2)} DEPLOY`);
  await page.getByRole("search").first().getByRole("searchbox").press("Enter");
  await page.waitForURL("**/search?**");

  const results = page.getByRole("list", { name: "Search results" });
  await expect(results.getByRole("listitem")).toHaveCount(1);
  await expect(results.locator("mark").first()).toHaveText(word);
  await results.getByRole("link").click();

  await page.waitForURL(/\?m=/);
  const hit = page.locator("[data-highlighted]");
  await expect(hit).toContainText(word);
  await expect(hit).toBeInViewport();
  // Newer messages weren't all loaded, so the list offers them instead of showing a gap.
  await expect(page.getByRole("button", { name: "Load newer messages" })).toBeVisible();
  await expect(page.getByText("filler message 27")).toHaveCount(0);
  await page.getByRole("button", { name: "Load newer messages" }).click();
  await expect(page.getByText("filler message 27")).toBeVisible();
  await expect(page.getByRole("button", { name: "Load newer messages" })).toHaveCount(0);
});

test("search opens thread replies in their thread", async ({ browser }) => {
  const { slug } = fixture();
  const page = await pageAs(browser, "alice");
  await openChannel(page, slug, "general");
  const rootWord = unique("root");
  await send(page, `${rootWord} needs a reply`);

  const root = page.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: rootWord });
  await root.hover();
  await root.getByRole("button", { name: "Reply in thread" }).click();
  const thread = page.getByRole("complementary", { name: "Thread" });
  const replyWord = unique("reply");
  await thread.getByPlaceholder("Reply…").fill(`${replyWord} is the answer`);
  await thread.getByPlaceholder("Reply…").press("Enter");
  await expect(thread.getByText(`${replyWord} is the answer`)).toBeVisible();

  await page.goto(`/t/${slug}/search?q=${replyWord}`);
  const results = page.getByRole("list", { name: "Search results" });
  await expect(results).toContainText("in a thread");
  await results.getByRole("link").click();
  await expect(page.getByRole("complementary", { name: "Thread" }).locator("[data-highlighted]")).toContainText(replyWord);
});

test("search never shows messages from private channels you aren't in", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await createChannel(alice, unique("secret-"), { isPrivate: true });
  const word = unique("hidden");
  await send(alice, `${word} salary numbers`);

  await alice.goto(`/t/${slug}/search?q=${word}`);
  await expect(alice.getByRole("list", { name: "Search results" }).getByRole("listitem")).toHaveCount(1);

  const bob = await pageAs(browser, "bob");
  await bob.goto(`/t/${slug}/search?q=${word}`);
  await expect(bob.getByRole("status")).toHaveText(`No messages match “${word}”.`);
});
