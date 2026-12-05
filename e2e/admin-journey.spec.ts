import { expect, test } from "@playwright/test";

test("owner signs in, saves and publishes content, then signs out", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/runtime-config.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.menuSmartQrRuntime = Object.freeze({
        apiBaseUrl: "https://api.e2e.test", supabaseUrl: "https://auth.e2e.test",
        supabasePublishableKey: "test-public-key"
      });`,
    }),
  );
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    email: "owner@example.test",
    aud: "authenticated",
    role: "authenticated",
    created_at: "2026-01-01T00:00:00Z",
    app_metadata: {},
    user_metadata: {},
  };
  await page.route("https://auth.e2e.test/auth/v1/**", (route) => {
    if (route.request().url().includes("/logout")) {
      return route.fulfill({ json: {} });
    }
    if (route.request().postDataJSON()?.password === "wrong-password") {
      return route.fulfill({
        status: 400,
        json: {
          error: "invalid_grant",
          error_description: "Invalid login credentials",
        },
      });
    }
    return route.fulfill({
      json: {
        access_token: "test-access-token",
        refresh_token: "test-refresh-token",
        expires_in: 3600,
        token_type: "bearer",
        user,
      },
    });
  });
  let content = {
    revision: 1,
    status: "published",
    clientData: { name: "Locale test" },
    allergens: [],
    menuIndex: { categories: [] },
    menuCategories: {},
  };
  let floorPlan = {
    version: "a".repeat(64),
    areas: [{
      id: "00000000-0000-4000-8000-000000000002",
      name: "Sala", onlineBookable: true,
      tables: [{
        id: "00000000-0000-4000-8000-000000000003",
        name: "T1", shape: "square", x: 0.1, y: 0.1, width: 0.2, height: 0.2,
        rotation: 0, minCapacity: 1, standardCapacity: 2, maxCapacity: 4,
        combinable: false, onlineBookable: true, active: true,
      }],
    }],
  };
  let savedFloorPlan: typeof floorPlan | undefined;
  await page.route("https://api.e2e.test/api/v1/**", (route) => {
    const request = route.request();
    expect(request.headers()["authorization"]).toBe("Bearer test-access-token");
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/me/restaurants")) {
      return route.fulfill({
        json: {
          restaurants: [
            {
              restaurantId: "test-restaurant",
              name: "Locale test",
              timeZone: "Europe/Rome",
              role: "owner",
            },
          ],
        },
      });
    }
    if (path.endsWith("/content/publish")) {
      expect(request.postDataJSON()).toEqual({ revision: 2 });
      content = { ...content, status: "published" };
      return route.fulfill({ json: { revision: 2 } });
    }
    if (path.endsWith("/content")) {
      if (request.method() === "PUT") {
        content = { ...request.postDataJSON(), revision: 2, status: "draft" };
        return route.fulfill({ json: { revision: 2 } });
      }
      return route.fulfill({ json: content });
    }
    if (path.endsWith("/memberships")) {
      return route.fulfill({
        json: { memberships: [{ userId: user.id, role: "owner" }] },
      });
    }
    if (path.endsWith("/floor-plan")) {
      if (request.method() === "PUT") {
        savedFloorPlan = request.postDataJSON();
        floorPlan = {
          ...savedFloorPlan!, version: "b".repeat(64),
          areas: savedFloorPlan!.areas.map((area) => ({
            ...area,
            id: area.id || "00000000-0000-4000-8000-000000000004",
            tables: area.tables.map((table) => ({
              ...table, id: table.id || "00000000-0000-4000-8000-000000000005",
            })),
          })),
        };
      }
      return route.fulfill({ json: floorPlan });
    }
    if (path.endsWith("/tables")) {
      return route.fulfill({ json: { tables: [] } });
    }
    if (path.endsWith("/availability-exceptions")) {
      return route.fulfill({ json: { exceptions: [] } });
    }
    if (path.endsWith("/reservations")) {
      return route.fulfill({
        json: {
          restaurantId: "test-restaurant",
          date: "2026-12-01",
          reservations: [],
          hasMore: false,
        },
      });
    }
    return route.fulfill({
      status: 404,
      json: { error: "Unexpected test endpoint" },
    });
  });

  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Accesso non riuscito.");
  await page
    .getByLabel("Password", { exact: true })
    .fill("synthetic-test-password");
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.getByText("Revisione 1", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Aree e tavoli" })).toBeVisible();
  await page.getByRole("button", { name: "Aggiungi area" }).click();
  const newArea = page.locator("section.area").nth(1);
  await newArea.getByLabel("Nome area").fill("Terrazza");
  await newArea.getByRole("button", { name: "Aggiungi tavolo" }).click();
  await newArea.getByLabel("Nome", { exact: true }).fill("T2");
  await newArea.getByLabel("Posizione X").fill("0.9");
  await page.getByRole("button", { name: "Salva planimetria" }).click();
  await expect(page.getByText("Geometria non valida", { exact: false })).toBeVisible();
  expect(savedFloorPlan).toBeUndefined();
  await newArea.getByLabel("Posizione X").fill("0.4");
  await page.getByRole("button", { name: "Salva planimetria" }).click();
  await expect(page.getByText("Planimetria salvata.", { exact: true })).toBeVisible();
  expect(savedFloorPlan?.version).toBe("a".repeat(64));
  expect(savedFloorPlan?.areas[0].tables[0].id).toBe("00000000-0000-4000-8000-000000000003");
  expect(savedFloorPlan?.areas[1]).toMatchObject({
    name: "Terrazza", tables: [{ name: "T2", x: 0.4 }],
  });
  const editor = page.getByLabel("JSON pubblicabile");
  const draft = JSON.parse(await editor.inputValue());
  draft.clientData.name = "Locale aggiornato";
  await editor.fill(JSON.stringify(draft));
  await page.getByRole("button", { name: "Salva bozza", exact: true }).click();
  await expect(
    page.getByText("Bozza contenuto salvata", { exact: false }),
  ).toBeVisible();
  await expect(editor).toHaveValue(/Locale aggiornato/);
  await page
    .getByRole("button", { name: "Pubblica revisione", exact: true })
    .click();
  await expect(
    page.getByText("Contenuto pubblicato.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Revisione 2 · Stato published", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Accedi", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
