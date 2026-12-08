import { expect, test } from "@playwright/test";
import { fixture, pageAs } from "./helpers";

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
  await expect(dmLink.getByRole("img", { name: "Online" })).toBeVisible();
  // The DM header shows it too.
  await expect(alice.getByRole("heading", { level: 1 }).getByRole("img", { name: "Online" })).toBeVisible();

  await bob.context().close();
  await expect(dmLink.getByRole("img", { name: "Offline" })).toBeVisible();
});
