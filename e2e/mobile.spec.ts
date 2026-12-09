import type { Page } from "@playwright/test";
import { expect, fixture, pageAs, test } from "./helpers";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("phone layout: sidebar drawer and no sideways scrolling", async ({ browser }) => {
  const { slug } = fixture();
  const page = await pageAs(browser, "alice", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(`/t/${slug}`);

  const sidebar = page.locator("#team-sidebar");
  await expect(sidebar).not.toBeInViewport();
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(sidebar).toBeInViewport();
  await sidebar.getByRole("link", { name: /^general(\s|$)/ }).click();
  await expect(sidebar).not.toBeInViewport(); // navigating closes it
  await page.waitForSelector("textarea");
  expect(await overflow(page)).toBe(0);

  for (const path of ["calendar", "calendar/new", "search?q=hello", "activity", "members"]) {
    await page.goto(`/t/${slug}/${path}`);
    await page.waitForLoadState("networkidle");
    expect(await overflow(page), path).toBe(0);
  }
});

test("phone: status dialogs open from the sidebar, and Escape closes only the dialog", async ({ browser }) => {
  const { slug } = fixture();
  const page = await pageAs(browser, "alice", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(`/t/${slug}`);
  await page.waitForSelector("textarea");
  await page.getByRole("button", { name: "Open menu" }).click();
  const sidebar = page.locator("#team-sidebar");
  await expect(sidebar).toBeInViewport();

  await sidebar.locator("[data-status-menu]").click();
  const menu = page.getByRole("dialog", { name: "Status", exact: true });
  await expect(menu).toBeInViewport({ ratio: 1 }); // the whole menu fits on screen
  await menu.getByRole("button", { name: "Set status message" }).click();
  const dialog = page.getByRole("dialog", { name: "Status message" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(sidebar).toBeInViewport();
  expect(await overflow(page)).toBe(0);
});
