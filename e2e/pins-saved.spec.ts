import { createChannel, expect, fixture, pageAs, send, test, unique } from "./helpers";

test("pinning is shared with the channel and shows in the pinned list", async ({ browser }) => {
  const { slug, alice: aliceName } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  const channel = unique("pins-");
  await createChannel(alice, channel);
  const word = unique("pinme");
  await send(alice, `${word} release notes`);
  const channelUrl = alice.url();

  const bob = await pageAs(browser, "bob");
  await bob.goto(channelUrl);
  await bob.waitForSelector("textarea");

  const message = alice.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: word });
  await message.hover();
  await message.getByRole("button", { name: "Pin message" }).click();
  await expect(message.getByText(`Pinned by ${aliceName}`)).toBeVisible();

  // Bob sees the pin live, and in the channel's pinned list.
  const bobMessage = bob.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: word });
  await expect(bobMessage.getByText(`Pinned by ${aliceName}`)).toBeVisible();
  await bob.getByRole("button", { name: "Pinned messages" }).click();
  const list = bob.getByRole("dialog", { name: "Pinned messages" });
  await expect(list).toContainText(word);

  // Opening a pin jumps to the message.
  await list.getByRole("link").filter({ hasText: word }).click();
  await bob.waitForURL(/\?m=/);
  await expect(bob.locator("[data-highlighted]")).toContainText(word);

  // Unpinning from the list removes it for everyone.
  await bob.getByRole("button", { name: "Pinned messages" }).click();
  await bob.getByRole("dialog", { name: "Pinned messages" }).getByRole("button", { name: "Unpin" }).click();
  await expect(message.getByText(/Pinned by/)).toHaveCount(0);
});

test("saved messages are private and listed on the Saved page", async ({ browser }) => {
  const { slug } = fixture();
  const alice = await pageAs(browser, "alice");
  await alice.goto(`/t/${slug}`);
  await alice.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: "general", exact: true }).click();
  await alice.waitForSelector("textarea");
  const word = unique("saveme");
  await send(alice, `${word} read this later`);

  const message = alice.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: word });
  await message.hover();
  await message.getByRole("button", { name: "Save for later" }).click();
  await expect(message.getByRole("img", { name: "Saved" })).toBeVisible();

  await alice.getByRole("navigation", { name: "Channels" }).getByRole("link", { name: "Saved" }).click();
  const saved = alice.getByRole("list", { name: "Saved messages" });
  await expect(saved).toContainText(word);

  // Bob doesn't see Alice's saved items.
  const bob = await pageAs(browser, "bob");
  await bob.goto(`/t/${slug}/saved`);
  await expect(bob.getByRole("list", { name: "Saved messages" })).not.toContainText(word);

  // Removing it empties the list again; the channel shows it as not saved after a reload.
  await saved.getByRole("listitem").filter({ hasText: word }).getByRole("button", { name: "Remove" }).click();
  await expect(saved).not.toContainText(word);
  await alice.goBack();
  await alice.reload();
  await expect(alice.getByRole("list", { name: "Messages" }).getByRole("listitem").filter({ hasText: word }).getByRole("img", { name: "Saved" })).toHaveCount(0);
});
