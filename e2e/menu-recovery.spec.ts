import { expect, test } from "@playwright/test";
import {
  configureTestApi,
  mockRestaurantContent,
} from "./support/restaurant-content";

test("retry recovers the menu after a failed content request without reloading", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const content = await mockRestaurantContent();
  await configureTestApi(page);
  let requests = 0;
  await page.route(
    "https://api.e2e.test/api/v1/restaurants/pizzeria-vesuvio/content",
    (route) => {
      requests++;
      return requests === 1
        ? route.fulfill({ status: 404, json: { error: "not_found" } })
        : route.fulfill({ json: content });
    },
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Riprova", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Pizzeria Vesuvio", exact: true }),
  ).toBeVisible();
  await expect(page.locator("app-menu-item-card").first()).toBeVisible();
  expect(requests).toBe(2);
  expect(errors).toEqual([]);
});
