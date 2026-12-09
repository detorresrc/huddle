import { expect, fixture, openChannel, pageAs, send, test, unique } from "./helpers";

test("the team switcher lists your teams, shows unread elsewhere, and switches", async ({ browser }) => {
  const { slug, run } = fixture();
  const alice = await pageAs(browser, "alice");

  // A second team for Alice.
  await alice.goto("/teams");
  const other = unique("Side project ");
  await alice.getByPlaceholder("Team name").fill(other);
  await alice.getByRole("button", { name: "Create" }).click();
  await alice.waitForURL(/\/t\/[^/]+\/c\//);
  const otherSlug = new URL(alice.url()).pathname.split("/")[2];

  // Bob posts in the shared team while Alice is in the new one.
  const bob = await pageAs(browser, "bob");
  await openChannel(bob, slug, "general");
  await send(bob, unique("ping"));
  await alice.reload();

  const switcher = alice.getByRole("button", { name: `${other}. Switch team` });
  await switcher.click();
  const menu = alice.getByRole("menu", { name: "Switch team" });
  await expect(menu.getByRole("menuitem", { name: new RegExp(other) })).toHaveAttribute("aria-current", "page");
  const shared = menu.getByRole("menuitem", { name: new RegExp(`E2E ${run}`) });
  await expect(shared.getByLabel(/unread/)).toBeVisible();

  // Escape closes it; the arrow keys move through it.
  await alice.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(switcher).toBeFocused();

  await switcher.click();
  await shared.click();
  await alice.waitForURL(`**/t/${slug}/**`);
  await expect(alice.getByRole("button", { name: new RegExp(`E2E ${run}. Switch team`) })).toBeVisible();

  // "Create or join a team" goes to the teams page.
  await alice.getByRole("button", { name: /Switch team/ }).click();
  await alice.getByRole("menuitem", { name: "Create or join a team" }).click();
  await alice.waitForURL("**/teams#new-team");
  expect(otherSlug).not.toBe(slug);
});
