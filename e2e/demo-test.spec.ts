import { expect, test } from "@playwright/test";
import { demoAvailability } from "../server/src/demo-availability";
import { configureTestApi } from "./support/restaurant-content";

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
  await expect(dialog.getByRole("button", { name: /^T1,/ })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: /^T2,/ })).toHaveAttribute("aria-pressed", "true");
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
