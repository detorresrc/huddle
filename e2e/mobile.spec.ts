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
  await sidebar.getByRole("link", { name: "general", exact: true }).click();
  await expect(sidebar).not.toBeInViewport(); // navigating closes it
  await page.waitForSelector("textarea");
  expect(await overflow(page)).toBe(0);

  for (const path of ["calendar", "calendar/new", "search?q=hello", "activity", "members"]) {
    await page.goto(`/t/${slug}/${path}`);
    await page.waitForLoadState("networkidle");
    expect(await overflow(page), path).toBe(0);
  }
});
