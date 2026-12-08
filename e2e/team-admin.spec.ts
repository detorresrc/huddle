import type { Browser, Page } from "@playwright/test";
import { expect, fixture, pageAs, PASSWORD, test, unique } from "./helpers";

test("sign-ups need an invite, even through the API", async ({ browser, request }) => {
  // The test servers let @e2e.test addresses register, so the form is there with that hint.
  const page = await (await browser.newContext()).newPage();
  await page.goto("/signup");
  await expect(page.getByText("Use your @e2e.test address.")).toBeVisible();
  // Anyone else is refused with an explanation.
  await page.getByPlaceholder("Full name").fill("Mallory");
  await page.getByPlaceholder("Email").fill(`mallory-${Date.now()}@evil.test`);
  await page.getByPlaceholder("Password (min 8 characters)").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("Sign-ups on this server are by invitation.")).toBeVisible();
  await page.context().close();
  await new Promise((r) => setTimeout(r, 10_000)); // Better Auth allows 3 sign-up attempts per 10 seconds

  // Calling the sign-up endpoint directly is refused too, and a made-up invite doesn't help.
  for (const callbackURL of [undefined, "/join/not-a-real-code-123"]) {
    const res = await request.post("/api/auth/sign-up/email", {
      headers: { origin: "http://localhost:3100" },
      data: { name: "Mallory", email: `mallory-${Date.now()}@evil.test`, password: PASSWORD, callbackURL },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).message).toContain("by invitation");
  }
});

/** Alice makes a team of her own and Bob joins it, so the shared fixture team stays as it is. */
async function teamWithBob(browser: Browser) {
  const { bob: bobName } = fixture();
  const alice = await pageAs(browser, "alice");
  alice.on("dialog", (d) => void d.accept());
  await alice.goto("/teams");
  const name = unique("Admin team ");
  await alice.getByPlaceholder("Team name").fill(name);
  await alice.getByRole("button", { name: "Create" }).click();
  await alice.waitForURL(/\/t\/[^/]+\/c\//);
  const slug = new URL(alice.url()).pathname.split("/")[2];
  await alice.getByRole("link", { name: "Invite people" }).click();
  await alice.waitForURL(`**/t/${slug}/members**`);
  const invite = new URL((await alice.locator("#invite-link-text").textContent())!.trim()).pathname;

  const bob = await pageAs(browser, "bob");
  bob.on("dialog", (d) => void d.accept());
  await bob.goto(invite);
  await bob.getByRole("button", { name: "Join team" }).click();
  await bob.waitForURL(`**/t/${slug}**`);
  await alice.reload();
  const bobRow = alice.getByRole("list", { name: "Team members" }).locator(`[data-member="${bobName}"]`);
  await expect(bobRow).toContainText("Member");
  return { alice, bob, slug, name, invite, bobRow };
}

const blocked = async (page: Page, slug: string) => {
  const res = await page.goto(`/t/${slug}`);
  return res?.status() === 404;
};

test("owner changes roles, resets the invite link and removes people", async ({ browser }) => {
  const { alice, bob, slug, invite, bobRow } = await teamWithBob(browser);

  await bobRow.getByRole("combobox", { name: /Role for/ }).selectOption("admin");
  await expect(bobRow.getByRole("status")).toHaveText("Made an admin");
  await alice.reload();
  await expect(alice.getByRole("list", { name: "Team members" }).locator(`[data-member]`).filter({ hasText: "Admin" })).toHaveCount(1);
  // As an admin, Bob sees the invite tools and emails, but can't remove the owner.
  await bob.goto(`/t/${slug}/members`);
  await expect(bob.getByRole("region", { name: "Invite people" })).toBeVisible();
  await expect(bob.getByRole("region", { name: "Delete team" })).toHaveCount(0);
  await expect(bob.getByRole("button", { name: "Remove" })).toHaveCount(0);

  // A new invite link: the old one stops working.
  await alice.getByRole("button", { name: "Reset invite link" }).click();
  await expect(alice.getByRole("region", { name: "Invite people" }).getByRole("status")).toContainText("New invite link");
  await expect(alice.locator("#invite-link-text")).not.toContainText(invite);
  expect((await bob.goto(invite))?.status()).toBe(404);

  // Removing Bob takes the team away from him at once.
  const row = alice.getByRole("list", { name: "Team members" }).locator(`[data-member="${fixture().bob}"]`);
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);
  expect(await blocked(bob, slug)).toBe(true);
});

test("ownership can be handed over, and the new owner can delete the team", async ({ browser }) => {
  const { alice, bob, slug, name, bobRow } = await teamWithBob(browser);

  // Owners have no Leave button: the team needs an owner.
  await alice.goto(`/t/${slug}`);
  await alice.waitForSelector("textarea");
  await expect(alice.getByRole("button", { name: "Leave team" })).toHaveCount(0);

  await alice.goto(`/t/${slug}/members`);
  await bobRow.getByRole("button", { name: "Make owner" }).click();
  await expect(alice.getByRole("region", { name: "Delete team" })).toHaveCount(0); // Alice is an admin now
  await alice.reload();
  await expect(alice.getByRole("list", { name: "Team members" }).locator(`[data-member="${fixture().alice}"]`)).toContainText("Admin");

  await bob.goto(`/t/${slug}/members`);
  const del = bob.getByRole("region", { name: "Delete team" });
  await expect(del.getByRole("button", { name: "Delete team" })).toBeDisabled();
  await del.getByRole("textbox").fill(name);
  await del.getByRole("button", { name: "Delete team" }).click();
  await bob.waitForURL("**/teams");
  await expect(bob.getByRole("link", { name })).toHaveCount(0);
  expect(await blocked(alice, slug)).toBe(true);
});
