import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

interface MenuIndex {
  categories?: Array<{ file?: string }>;
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

async function mockRestaurantContent(
  restaurantId = "pizzeria-vesuvio",
): Promise<object> {
  const contentDirectory = join(
    process.cwd(),
    "src",
    "assets",
    "clients",
    restaurantId,
  );
  const client = await readJson<Record<string, unknown>>(
    join(contentDirectory, "client.json"),
  );
  const allergens = await readJson<unknown[]>(
    join(contentDirectory, "allergens.json"),
  );
  const menuIndex = await readJson<MenuIndex>(
    join(contentDirectory, "menu", "index.json"),
  );
  const categoryFiles = Array.from(
    new Set(
      (menuIndex.categories ?? [])
        .map((category) => category.file)
        .filter((file): file is string => Boolean(file)),
    ),
  );
  const menuCategories = Object.fromEntries(
    await Promise.all(
      categoryFiles.map(async (file) => [
        file,
        await readJson(join(contentDirectory, "menu", file)),
      ]),
    ),
  );
  const reservations = client["reservations"] as
    Record<string, unknown> | undefined;

  return {
    client: {
      ...client,
      reservations: {
        ...reservations,
        enabled: true,
        bookingTermsVersion: "booking-terms-v1",
        privacyNoticeVersion: "privacy-notice-v1",
      },
    },
    allergens,
    menuIndex,
    menuCategories,
  };
}

test("loads the selected tenant from its public slug route", async ({ page }) => {
  const restaurantContent = await mockRestaurantContent("bar-milano");
  await page.route("**/runtime-config.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'window.menuSmartQrRuntime = Object.freeze({ apiBaseUrl: "https://api.e2e.test" });',
    }),
  );
  await page.route(
    "https://api.e2e.test/api/v1/restaurants/bar-milano/content",
    (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(restaurantContent),
      }),
  );

  await page.goto("/r/bar-milano");

  await expect(page.getByRole("heading", { name: "Bar Milano" })).toBeVisible();
});

test("reservation dialog is named, modal, keyboard closable, and restores focus", async ({
  page,
}) => {
  const restaurantContent = await mockRestaurantContent();
  await page.route("**/runtime-config.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'window.menuSmartQrRuntime = Object.freeze({ apiBaseUrl: "https://api.e2e.test" });',
    }),
  );
  await page.route(
    "https://api.e2e.test/api/v1/restaurants/pizzeria-vesuvio/content",
    (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(restaurantContent),
      }),
  );

  await page.goto("/");
  const openButton = page.getByRole("button", { name: "Prenota un tavolo" });
  await expect(openButton).toBeVisible();
  await openButton.click();

  const dialog = page.getByRole("dialog", { name: "Prenota un tavolo" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(openButton).toHaveAttribute("aria-expanded", "true");
  await expect(
    dialog.getByRole("heading", { name: "Prenota un tavolo" }),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Chiudi" })).toBeFocused();

  const legalLinks = dialog.getByRole("link", { name: "Leggi" });
  await expect(legalLinks).toHaveCount(2);
  const legalPaths = [
    "/legal/demo-booking-terms.html",
    "/legal/demo-privacy-notice.html",
  ];
  for (const [index, path] of legalPaths.entries()) {
    const link = legalLinks.nth(index);
    await expect(link).toHaveAttribute("href", path);
    const documentPage = await page.context().newPage();
    const response = await documentPage.goto(path);
    expect(response?.status()).toBe(200);
    await expect(
      documentPage.getByText("Documento fittizio di collaudo.", { exact: false }),
    ).toBeVisible();
    await documentPage.close();
  }

  const lastFocusable = dialog
    .locator(
      'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    .last();
  await page.keyboard.press("Shift+Tab");
  await expect(lastFocusable).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(openButton).toBeFocused();
  await expect(openButton).toHaveAttribute("aria-expanded", "false");
});

test("mobile WhatsApp checkout opens externally and preserves the cart on return", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const restaurantContent = await mockRestaurantContent();
  await page.route("**/runtime-config.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'window.menuSmartQrRuntime = Object.freeze({ apiBaseUrl: "https://api.e2e.test" });',
    }),
  );
  await page.route(
    "https://api.e2e.test/api/v1/restaurants/pizzeria-vesuvio/content",
    (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(restaurantContent),
      }),
  );
  await page.context().route("https://wa.me/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>WhatsApp</title>" }),
  );

  await page.goto("/");
  await expect(page.locator(".contact-bar")).toHaveCSS("position", "fixed");
  const contactLink = page.locator('.contact-bar a[aria-label="WhatsApp"]');
  await expect(contactLink).toBeVisible();

  const addButton = page.getByRole("button", { name: "Aggiungi" }).first();
  await expect(addButton).toBeVisible();
  await addButton.click();
  const cartTrigger = page.getByRole("button", { name: "Ordine (1)" });
  await expect(cartTrigger).toBeVisible();
  await cartTrigger.click();

  const dialog = page.getByRole("dialog", { name: "Ordine" });
  const checkout = dialog.getByRole("link", {
    name: "Invia ordine su WhatsApp",
  });
  await expect(checkout).toHaveAttribute("target", "_blank");
  await expect(checkout).toHaveAttribute("rel", "noopener noreferrer");

  const checkoutUrl = new URL((await checkout.getAttribute("href"))!);
  expect(checkoutUrl.hostname).toBe("wa.me");
  expect(checkoutUrl.pathname).toMatch(/^\/[1-9]\d{7,14}$/);
  expect(new URL((await contactLink.getAttribute("href"))!).pathname).toBe(
    checkoutUrl.pathname,
  );

  const [externalPage] = await Promise.all([
    page.context().waitForEvent("page"),
    checkout.click(),
  ]);
  await expect(externalPage).toHaveURL(/^https:\/\/wa\.me\//);
  await externalPage.close();
  await expect(dialog).toBeVisible();

  await page.reload();
  const restoredCartTrigger = page.getByRole("button", { name: "Ordine (1)" });
  await expect(restoredCartTrigger).toBeVisible();
  await restoredCartTrigger.click();
  await expect(
    page.getByRole("dialog", { name: "Ordine" }).locator(".cart-entry"),
  ).toHaveCount(1);
});
