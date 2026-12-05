import { expect, test } from "@playwright/test";
import { serveRestaurant } from "./support/restaurant-content";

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
