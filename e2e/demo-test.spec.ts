import { expect, test } from "@playwright/test";
import { demoAvailability } from "../server/src/demo-availability";
import { configureTestApi, mockRestaurantContent } from "./support/restaurant-content";

test("demo preview checks and selects simulated tables without sending personal data", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await configureTestApi(page);
  const requests: string[] = [];
  await page.route("https://api.e2e.test/api/v1/**", (route) => {
    const request = route.request();
    requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    expect(request.method()).toBe("GET");
    const url = new URL(request.url());
    expect(url.pathname).toBe("/api/v1/demo/availability");
    return route.fulfill({
      json: demoAvailability(url.searchParams.get("date")!, url.searchParams.get("time")!,
        Number(url.searchParams.get("partySize"))),
    });
  });

  await page.goto("/demo-test");
  await expect(page.getByRole("heading", { name: "Locale demo-test" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Prova il menu e la prenotazione simulata" }))
    .toHaveAttribute("href", "/r/pizzeria-vesuvio");
  await page.getByRole("button", { name: "Verifica disponibilità (demo)" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Data", { exact: true }).fill("2099-12-31");
  await dialog.getByLabel("Ora", { exact: true }).fill("20:00");
  await dialog.getByRole("button", { name: "Verifica disponibilità", exact: true }).click();
  await expect(dialog.getByText("T3: Occupato")).toBeVisible();
  await expect(dialog.getByText("T4: Bloccato")).toBeVisible();
  await dialog.getByRole("button", { name: /^T2,/ }).click();
  await dialog.getByRole("group", { name: "Scegli una combinazione di tavoli" })
    .getByRole("button", { name: /T1, T2/ }).click();
  await expect(dialog.locator("svg").getByRole("button", { name: /^T1,/ })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator("svg").getByRole("button", { name: /^T2,/ })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByLabel("Nome", { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel("Telefono", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /prenotazione online/i })).toHaveCount(0);

  await dialog.getByLabel("Numero persone").fill("9");
  await dialog.getByRole("button", { name: "Verifica disponibilità", exact: true }).click();
  await expect(dialog.getByText("Nessuna disponibilità trovata", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("img", { name: /^T1,/ })).toBeVisible();
  expect(requests).toEqual(["GET /api/v1/demo/availability", "GET /api/v1/demo/availability"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("demo preview reports an unavailable endpoint as an error", async ({ page }) => {
  await configureTestApi(page);
  await page.route("https://api.e2e.test/api/v1/demo/availability?*", (route) =>
    route.fulfill({ status: 404, json: { error: "Not found" } }),
  );
  await page.goto("/demo-test");
  await page.getByRole("button", { name: "Verifica disponibilità (demo)" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Data", { exact: true }).fill("2099-12-31");
  await dialog.getByLabel("Ora", { exact: true }).fill("20:00");
  await dialog.getByRole("button", { name: "Verifica disponibilità", exact: true }).click();
  await expect(dialog.getByText("Non è stato possibile verificare la disponibilità.", { exact: false })).toBeVisible();
  await expect(dialog.locator("app-floor-plan")).toHaveCount(0);
});

test("menu cart completes a table and dishes simulation without sending an order", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await configureTestApi(page);
  const content = await mockRestaurantContent();
  content.client.settings.featureFlags.enableReservations = false;
  content.client.reservations.enabled = false;
  content.client.reservations.bookingTermsVersion = "demo-reservation-terms-v1";
  content.client.reservations.privacyNoticeVersion = "demo-privacy-notice-v1";
  const requests: string[] = [];
  await page.route("https://api.e2e.test/api/v1/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(`${request.method()} ${url.pathname}`);
    expect(request.method()).toBe("GET");
    if (url.pathname.endsWith("/content")) {
      return route.fulfill({ json: content });
    }
    expect(url.pathname).toBe("/api/v1/demo/availability");
    return route.fulfill({
      json: demoAvailability(url.searchParams.get("date")!, url.searchParams.get("time")!,
        Number(url.searchParams.get("partySize"))),
    });
  });

  await page.goto("/");
  await expect(page.getByText("Modalità test:", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Aggiungi", exact: true }).first().click();
  const cartTrigger = page.getByRole("button", { name: "Ordine (1)" });
  await cartTrigger.click();
  const cart = page.getByRole("dialog", { name: "Ordine" });
  const dish = (await cart.locator(".cart-entry strong").first().innerText()).trim();
  await expect(cart.getByRole("link", { name: "Invia ordine su WhatsApp" })).toHaveAttribute("target", "_blank");
  await cart.getByRole("button", { name: "Simula prenotazione dal portale" }).click();
  const dialog = page.getByRole("dialog", { name: "Simula prenotazione dal portale" });
  const confirm = dialog.getByRole("button", { name: "Conferma simulazione" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Data", { exact: true }).fill("2099-12-31");
  await dialog.getByLabel("Ora", { exact: true }).fill("20:00");
  await dialog.getByRole("button", { name: "Verifica disponibilità", exact: true }).click();
  await expect(dialog.getByText("T3: Occupato")).toBeVisible();
  await dialog.getByRole("button", { name: /^T2,/ }).click();
  await dialog.getByRole("group", { name: "Scegli una combinazione di tavoli" })
    .getByRole("button", { name: /T1, T2/ }).click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog.getByText("Simulazione completata")).toBeVisible();
  await expect(dialog.getByText("non ha prenotato un tavolo", { exact: false })).toBeVisible();
  await expect(dialog.getByText(dish, { exact: false })).toBeVisible();
  await expect(dialog.getByText("T1, T2", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Nome", { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel("Telefono", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await expect(cartTrigger).toBeFocused();
  await cartTrigger.click();
  await expect(page.getByRole("dialog", { name: "Ordine" }).locator(".cart-entry")).toHaveCount(1);
  expect(requests).toEqual([
    "GET /api/v1/restaurants/pizzeria-vesuvio/content",
    "GET /api/v1/demo/availability",
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto("/r/pizzeria-vesuvio");
  await page.getByRole("button", { name: "Ordine (1)" }).click();
  await expect(page.getByRole("button", { name: "Simula prenotazione dal portale" })).toBeVisible();
  content.client.reservations.bookingTermsVersion = "approved-terms-v1";
  await page.reload();
  await page.getByRole("button", { name: "Ordine (1)" }).click();
  await expect(page.getByRole("button", { name: "Simula prenotazione dal portale" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Invia ordine su WhatsApp" })).toBeVisible();
});
