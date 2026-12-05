import { expect, test } from "@playwright/test";
import { serveRestaurant } from "./support/restaurant-content";

test("guest books, retrieves and cancels the confirmed reservation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveRestaurant(page);
  const code = "test_confirmation_12345678";
  let confirmed = false;
  let cancelled = false;
  await page.route("https://api.e2e.test/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith("/availability")) {
      await route.fulfill({
        json: {
          date: "2099-12-31",
          time: "20:00",
          partySize: 2,
          durationMinutes: 120,
          available: true,
          tableSets: [
            {
              id: "table-set",
              tableIds: ["table-1"],
              tableNames: ["Tavolo test"],
              minCapacity: 1,
              standardCapacity: 2,
              maxCapacity: 4,
            },
          ],
        },
      });
    } else if (url.pathname.endsWith("/reservation-holds")) {
      expect(request.postDataJSON()).toMatchObject({
        date: "2099-12-31",
        partySize: 2,
      });
      expect(request.headers()["idempotency-key"]).toBeTruthy();
      await route.fulfill({
        json: {
          holdToken: "test-hold",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          tableIds: ["table-1"],
          tableNames: ["Tavolo test"],
        },
      });
    } else if (url.pathname.endsWith("/reservations")) {
      expect(request.postDataJSON()).toMatchObject({
        holdToken: "test-hold",
        guest: { name: "Ospite Test", phone: "+390000000000" },
        acceptTerms: true,
        acceptPrivacy: true,
      });
      confirmed = true;
      await route.fulfill({
        json: { confirmationCode: code, status: "confirmed" },
      });
    } else if (url.pathname.endsWith(`/${code}/cancellation`)) {
      expect(confirmed).toBe(true);
      cancelled = true;
      await route.fulfill({
        json: { status: "cancelled_by_guest", late: false },
      });
    } else if (url.pathname.endsWith(`/${code}`)) {
      expect(confirmed).toBe(true);
      await route.fulfill({
        json: {
          status: cancelled ? "cancelled_by_guest" : "confirmed",
          startsAt: "2099-12-31T19:00:00Z",
          endsAt: "2099-12-31T21:00:00Z",
          partySize: 2,
          tables: ["Tavolo test"],
        },
      });
    } else if (url.pathname.endsWith("/missing_confirmation_1234")) {
      await route.fulfill({
        status: 404,
        json: { error: "Reservation not found" },
      });
    } else {
      await route.fallback();
    }
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Prenota un tavolo", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Data", { exact: true }).fill("2099-12-31");
  await dialog.getByLabel("Ora", { exact: true }).fill("20:00");
  await dialog
    .getByRole("button", { name: "Verifica disponibilità", exact: true })
    .click();
  await expect(
    dialog.getByText("Disponibilità trovata.", { exact: false }),
  ).toBeVisible();
  await dialog.getByLabel("Nome", { exact: true }).fill("Ospite Test");
  await dialog.getByLabel("Telefono", { exact: true }).fill("+390000000000");
  await dialog.getByRole("checkbox", { name: "Accetto i termini" }).check();
  await dialog.getByRole("checkbox", { name: "Ho letto" }).check();
  await dialog
    .getByRole("button", { name: "Continua con la prenotazione online" })
    .click();
  await expect(dialog.getByText("Tavolo test", { exact: false })).toBeVisible();
  await dialog
    .getByRole("button", { name: "Conferma prenotazione", exact: true })
    .click();
  await expect(dialog.getByText(code, { exact: true })).toBeVisible();
  await dialog
    .getByRole("button", { name: "Gestisci prenotazione", exact: true })
    .click();
  await expect(dialog.getByLabel("Codice di conferma")).toHaveValue(code);
  await dialog
    .getByLabel("Codice di conferma")
    .fill("missing_confirmation_1234");
  await dialog
    .getByRole("button", { name: "Recupera prenotazione", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Nessuna prenotazione trovata",
  );
  await dialog.getByLabel("Codice di conferma").fill(code);
  await dialog
    .getByRole("button", { name: "Recupera prenotazione", exact: true })
    .click();
  await expect(
    dialog.getByRole("heading", { name: "Dettagli della prenotazione" }),
  ).toBeVisible();
  await dialog
    .getByLabel("Codice di conferma")
    .fill("another_confirmation_1234");
  await expect(
    dialog.getByRole("button", { name: "Cancella prenotazione", exact: true }),
  ).toHaveCount(0);
  await dialog.getByLabel("Codice di conferma").fill(code);
  await dialog
    .getByRole("button", { name: "Cancella prenotazione", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Conferma cancellazione", exact: true })
    .click();
  await expect(
    dialog.getByText("Prenotazione cancellata.", { exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Recupera prenotazione", exact: true })
    .click();
  await expect(
    dialog.getByText("Cancellata dal cliente", { exact: true }),
  ).toBeVisible();
  expect(cancelled).toBe(true);
  expect(errors).toEqual([]);
});

test("guest picks a table combination on the floor plan and the hold uses it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await serveRestaurant(page);
  const set = (id: string, name: string) => ({
    id: `set-${id}`,
    tableIds: [id],
    tableNames: [name],
    minCapacity: 1,
    standardCapacity: 2,
    maxCapacity: 4,
  });
  const table = (id: string, name: string, x: number, setId: string | null) => ({
    id,
    name,
    areaId: "area-1",
    shape: "square",
    x,
    y: 0.2,
    width: 0.2,
    height: 0.2,
    rotation: 0,
    minCapacity: 1,
    maxCapacity: 4,
    tableSetId: setId,
  });
  let holdBody: unknown;
  await page.route("https://api.e2e.test/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/availability")) {
      await route.fulfill({
        json: {
          date: "2099-12-31",
          time: "20:00",
          partySize: 2,
          durationMinutes: 120,
          available: true,
          tableSets: [
            set("t1", "T1"),
            set("t2", "T2"),
            { id: "pair", tableIds: ["t1", "t2"], tableNames: ["T1", "T2"], minCapacity: 2, standardCapacity: 4, maxCapacity: 8 },
          ],
          floorPlan: {
            areas: [{ id: "area-1", name: "Sala" }],
            tables: [
              table("t1", "T1", 0.1, "set-t1"),
              table("t2", "T2", 0.4, "set-t2"),
              { ...table("t3", "T3", 0.7, null), status: "blocked" },
            ],
          },
        },
      });
    } else if (url.pathname.endsWith("/reservation-holds")) {
      holdBody = route.request().postDataJSON();
      await route.fulfill({
        json: {
          holdToken: "test-hold",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          tableIds: ["t1", "t2"],
          tableNames: ["T1", "T2"],
        },
      });
    } else {
      await route.fallback();
    }
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Prenota un tavolo", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Data", { exact: true }).fill("2099-12-31");
  await dialog.getByLabel("Ora", { exact: true }).fill("20:00");
  await dialog
    .getByRole("button", { name: "Verifica disponibilità", exact: true })
    .click();
  await dialog.getByLabel("Scelgo il tavolo").check();
  await expect(dialog.getByRole("img", { name: /^T3,.*Bloccato/ })).toBeVisible();
  await expect(dialog.getByText("T3: Bloccato")).toBeVisible();
  const t2 = dialog.getByRole("button", { name: /^T2,/ });
  await t2.focus();
  await page.keyboard.press("Enter");
  await dialog.getByRole("group", { name: "Scegli una combinazione di tavoli" })
    .getByRole("button", { name: /T1, T2/ }).click();
  await expect(t2).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("button", { name: /^T1,/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByLabel("Nome", { exact: true }).fill("Ospite Test");
  await dialog.getByLabel("Telefono", { exact: true }).fill("+390000000000");
  await dialog.getByRole("checkbox", { name: "Accetto i termini" }).check();
  await dialog.getByRole("checkbox", { name: "Ho letto" }).check();
  await dialog
    .getByRole("button", { name: "Continua con la prenotazione online" })
    .click();
  await expect(dialog.getByText("T2", { exact: false }).first()).toBeVisible();
  expect(holdBody).toMatchObject({
    allocationMode: "guest_selected",
    tableIds: ["t1", "t2"],
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("shows the reason on a read-only plan when no table is available", async ({ page }) => {
  await serveRestaurant(page);
  await page.route("https://api.e2e.test/api/v1/**/availability?*", (route) =>
    route.fulfill({
      json: {
        date: "2099-12-31", time: "20:00", partySize: 2, durationMinutes: 120,
        available: false, tableSets: [],
        floorPlan: {
          areas: [{ id: "area", name: "Sala" }],
          tables: [{
            id: "t1", name: "T1", areaId: "area", shape: "square",
            x: 0.1, y: 0.1, width: 0.2, height: 0.2, rotation: 0,
            minCapacity: 1, maxCapacity: 4, tableSetId: null, status: "occupied",
          }],
        },
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Prenota un tavolo", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Data", { exact: true }).fill("2099-12-31");
  await dialog.getByLabel("Ora", { exact: true }).fill("20:00");
  await dialog.getByRole("button", { name: "Verifica disponibilità", exact: true }).click();
  await expect(dialog.getByText("T1: Occupato")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^T1,/ })).toHaveCount(0);
});
