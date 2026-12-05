import { expect, test } from "@playwright/test";
import { serveRestaurant } from "./support/restaurant-content";

test("language popover is styled, keyboard operable and does not overflow on small screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await serveRestaurant(page);
  await page.goto("/");
  const select = page.locator("ion-select");
  await select.click();
  const popover = page.locator("ion-popover");
  await expect(popover).toBeVisible();
  const box = await popover.locator(".popover-content").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(120);
  expect(box!.width).toBeLessThanOrEqual(320);
  await expect(page.getByRole("radio")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
});

test("recommended carousel is a focusable list that scrolls with the keyboard on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await serveRestaurant(page);
  await page.goto("/");
  const carousel = page.getByRole("list", { name: /consigliat/i });
  await expect(carousel).toBeVisible();
  const items = carousel.getByRole("listitem");
  expect(await items.count()).toBeGreaterThan(1);
  const box = await carousel.boundingBox();
  expect(box!.height).toBeLessThan(700);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
  ).toBe(false);
  const scrollable = await carousel.evaluate(
    (el) => el.scrollWidth > el.clientWidth,
  );
  if (scrollable) {
    await carousel.focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => carousel.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
  }
});

test("changing language updates menu content and keeps the selection after reload", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveRestaurant(page);
  await page.goto("/");
  const description = page.locator("app-restaurant-header");
  await expect(description).toContainText("Pizzeria tradizionale napoletana");
  await expect(page.locator(".price").first()).toHaveText(/\d+,\d{2} €/);
  await page.locator("ion-select").click();
  await page.getByRole("radio", { name: "English", exact: true }).click();
  await expect(description).toContainText("Traditional Neapolitan pizzeria");
  await expect(page.locator(".price").first()).toHaveText(/€\d+\.\d{2}/);
  await expect(
    page.getByRole("button", { name: "Book a table", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(description).toContainText("Traditional Neapolitan pizzeria");
  expect(errors).toEqual([]);
});
